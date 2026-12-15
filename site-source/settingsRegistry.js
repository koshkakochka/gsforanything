// Central registry for every user-facing GS setting and menu action.
//
// Every new setting or menu action must be registered here (registerSetting /
// registerAction, usually from gsSettings.js) in the same change that adds
// the control. Scene chat calls this registry through the gs_setting tool and
// through a gs-setting block. The register entry's get/set/run is what
// persists the value and updates the UI control — do not add a second store
// or a second apply path for chat. See AGENTS.md.

const settings = new Map();
const actions = new Map();
const dynamicProviders = [];

export function clearRegistry() {
	settings.clear();
	actions.clear();
	dynamicProviders.length = 0;
}

export function registerSetting(def) {
	if (!def || !def.id) throw new Error('A setting needs an id');
	settings.set(def.id, { kind: 'setting', prompt: 'full', type: 'string', ...def });
	return def.id;
}

export function registerAction(def) {
	if (!def || !def.id) throw new Error('An action needs an id');
	actions.set(def.id, { kind: 'action', prompt: 'full', ...def });
	return def.id;
}

/** provider() returns extra settings/actions that exist only some of the time (MCP servers, custom controls). */
export function registerDynamic(provider) {
	if (typeof provider === 'function') dynamicProviders.push(provider);
}

export function phraseNorm(value) {
	return String(value ?? '').toLowerCase().replace(/[^a-z0-9.+-]+/g, ' ').replace(/\s+/g, ' ').trim();
}

function hasPhrase(hay, needle) {
	if (!needle) return false;
	return ` ${hay} `.includes(` ${needle} `);
}

function allEntries() {
	const out = [...settings.values(), ...actions.values()];
	const seen = new Set(out.map((entry) => entry.id));
	for (const provider of dynamicProviders) {
		let extra = [];
		try { extra = provider() || []; } catch { extra = []; }
		for (const entry of extra) {
			if (!entry || !entry.id || seen.has(entry.id)) continue;
			seen.add(entry.id);
			out.push(entry.kind === 'action' ? { prompt: 'full', ...entry } : { kind: 'setting', prompt: 'full', type: 'string', ...entry });
		}
	}
	return out;
}

export function listEntries() {
	return allEntries();
}

function rank(query, kind) {
	const q = phraseNorm(query);
	const rows = [];
	if (!q) return rows;
	for (const entry of allEntries()) {
		if (kind && entry.kind !== kind) continue;
		const idNorm = phraseNorm(entry.id);
		const idSpaced = phraseNorm(String(entry.id).replace(/\./g, ' '));
		let score = 0;
		if (q === idNorm || q === idSpaced) score = 100;
		else if ((entry.aliases || []).some((alias) => phraseNorm(alias) === q)) score = 96;
		else if (phraseNorm(entry.label) === q) score = 94;
		else {
			const hay = phraseNorm([String(entry.id).replace(/\./g, ' '), entry.label, entry.group, ...(entry.aliases || [])].join(' '));
			const parts = q.split(' ').filter((word) => word.length > 1);
			if (parts.length && parts.every((word) => hasPhrase(hay, word))) score = 60 + Math.min(30, parts.join(' ').length);
		}
		if (score) rows.push({ entry, score });
	}
	rows.sort((a, b) => b.score - a.score || a.entry.id.localeCompare(b.entry.id));
	return rows;
}

function namesOf(rows) {
	return rows.slice(0, 8).map((row) => `${row.entry.label} (${row.entry.id})`).join(', ');
}

export function resolveEntry(query, kind) {
	const q = String(query || '').trim();
	if (!q) return { kind: 'none', ok: false, message: 'Say which setting you mean.' };
	const rows = rank(q, kind);
	if (!rows.length) {
		const any = rank(q, null);
		const close = any.length ? ` Close names: ${namesOf(any)}.` : '';
		return { kind: 'none', ok: false, message: `No GS setting is named “${q}”.${close}` };
	}
	const top = rows[0].score;
	const tied = rows.filter((row) => top - row.score < 4 && row.score >= 60);
	if (tied.length > 1 && top < 100) {
		return {
			kind: 'many',
			ok: false,
			ambiguous: true,
			matches: tied.map((row) => row.entry),
			message: `Several settings match “${q}”: ${namesOf(tied)}. Which one should be changed?`,
		};
	}
	return { kind: 'one', entry: rows[0].entry };
}

function optionList(entry) {
	const options = typeof entry.options === 'function' ? entry.options() : entry.options;
	return Array.isArray(options) ? options : [];
}

function parseBoolean(raw) {
	if (typeof raw === 'boolean') return raw;
	if (typeof raw === 'number') return raw !== 0;
	const text = phraseNorm(raw);
	if (['1', 'true', 'yes', 'on', 'enable', 'enabled'].includes(text)) return true;
	if (['0', 'false', 'no', 'off', 'disable', 'disabled'].includes(text)) return false;
	return null;
}

function parseNumber(raw) {
	if (typeof raw === 'number' && Number.isFinite(raw)) return raw;
	const text = String(raw ?? '').trim().toLowerCase().replace(/,/g, '.');
	const match = text.match(/^(-?\d*\.?\d+)\s*(?:degrees|degree|deg|°|m|metres|meters)?$/);
	if (!match) return null;
	const n = Number(match[1]);
	return Number.isFinite(n) ? n : null;
}

function matchOption(entry, raw) {
	const options = optionList(entry);
	const q = phraseNorm(raw);
	if (!q) return { ok: false, message: `${entry.label} needs a value.` };
	const exact = options.filter((opt) => phraseNorm(opt.id) === q || phraseNorm(String(opt.id).replace(/-/g, ' ')) === q || phraseNorm(opt.label) === q || (opt.aliases || []).some((alias) => phraseNorm(alias) === q));
	if (exact.length === 1) return { ok: true, value: exact[0].id, label: exact[0].label };
	if (exact.length > 1) {
		return { ok: false, ambiguous: true, message: `“${raw}” matches more than one ${entry.label} choice: ${exact.map((opt) => opt.label).join(', ')}.` };
	}
	const scored = options.map((opt) => {
		const hay = phraseNorm([opt.id, opt.label, ...(opt.aliases || [])].join(' '));
		const parts = q.split(' ').filter((word) => word.length > 1);
		const score = parts.length && parts.every((word) => hasPhrase(hay, word)) ? parts.join(' ').length : 0;
		return { opt, score };
	}).filter((row) => row.score).sort((a, b) => b.score - a.score);
	if (scored.length === 1 || (scored.length > 1 && scored[0].score > scored[1].score)) {
		return { ok: true, value: scored[0].opt.id, label: scored[0].opt.label, fuzzy: true };
	}
	if (scored.length > 1) {
		return { ok: false, ambiguous: true, message: `“${raw}” matches more than one ${entry.label} choice: ${scored.slice(0, 6).map((row) => row.opt.label).join(', ')}.` };
	}
	const known = options.map((opt) => opt.label || opt.id).join(', ');
	return { ok: false, message: `${entry.label} has no choice “${raw}”. Choices: ${known}.` };
}

function coerce(entry, raw) {
	if (entry.readOnly) return { ok: false, message: `${entry.label} cannot be changed.` };
	if (typeof entry.coerce === 'function') {
		const value = entry.coerce(raw);
		if (value == null && entry.type !== 'raw') return { ok: false, message: `${entry.label} did not accept “${raw}”.` };
		return { ok: true, value: value == null ? raw : value };
	}
	if (entry.type === 'raw') return { ok: true, value: raw };
	if (entry.type === 'boolean') {
		const value = parseBoolean(raw);
		if (value == null) return { ok: false, message: `${entry.label} needs on or off.` };
		return { ok: true, value };
	}
	if (entry.type === 'number') {
		const n = parseNumber(raw);
		if (n == null) return { ok: false, message: `${entry.label} needs a number.` };
		if (entry.min != null && entry.max != null && entry.clamp !== false && (n < entry.min || n > entry.max)) {
			const value = Math.min(entry.max, Math.max(entry.min, n));
			return { ok: true, value, clamped: true, requested: n };
		}
		return { ok: true, value: n };
	}
	if (entry.type === 'enum' || (entry.options && entry.type !== 'string' && entry.type !== 'url')) {
		return matchOption(entry, raw);
	}
	if (entry.type === 'url' || entry.id === 'env.hdri') {
		const text = String(raw ?? '').trim();
		if (/^https?:\/\//i.test(text)) return { ok: true, value: text, label: text };
		if (optionList(entry).length) return matchOption(entry, raw);
	}
	const text = raw == null ? '' : String(raw);
	return { ok: true, value: text };
}

export function formatValue(entry, value) {
	if (entry?.type === 'boolean') return value ? 'on' : 'off';
	if (value == null || value === '') return 'none';
	const hit = optionList(entry).find((opt) => opt.id === value);
	if (hit) return hit.label || hit.id;
	return String(value);
}

function confirmSet(entry, applied) {
	const shown = applied.label || formatValue(entry, applied.value);
	let message = `Set ${entry.label} to ${shown}.`;
	if (applied.clamped) {
		const requested = applied.requested != null ? applied.requested : applied.value;
		const range = entry.min != null && entry.max != null ? `${entry.min}–${entry.max}` : '';
		const atEdge = entry.min != null && (applied.value === entry.min || applied.value === entry.max);
		message = atEdge
			? `Set ${entry.label} to ${shown}. ${requested} is outside ${range}, so it was clamped.`
			: `Set ${entry.label} to ${shown}. ${requested} is outside ${range}, so the control uses ${shown}.`;
	} else if (applied.fuzzy) {
		message = `Set ${entry.label} to ${shown}.`;
	}
	if (applied.note) message += ` ${applied.note}`;
	return message;
}

function unwrap(entry, requested, coerced, returned) {
	if (returned && typeof returned === 'object' && returned.ok === false) {
		return { ok: false, id: entry.id, message: returned.error || returned.message || `${entry.label} was not changed.` };
	}
	let value = coerced.value;
	let label = coerced.label;
	let clamped = !!coerced.clamped;
	let requestedShown = coerced.requested != null ? coerced.requested : requested;
	let note = '';
	let fuzzy = !!coerced.fuzzy;
	if (returned && typeof returned === 'object' && ('value' in returned || 'message' in returned)) {
		if ('value' in returned) value = returned.value;
		if (returned.label) label = returned.label;
		if (returned.clamped) clamped = true;
		if (returned.requested != null) requestedShown = returned.requested;
		if (returned.note) note = returned.note;
		if (returned.fuzzy) fuzzy = true;
		if (returned.message && returned.ok !== false && !('value' in returned)) {
			return { ok: true, id: entry.id, message: returned.message, value };
		}
	} else if (returned !== undefined && (typeof returned !== 'object' || returned === null)) {
		value = returned;
	}
	if (!clamped && requestedShown != null && typeof value === 'number' && typeof requestedShown === 'number' && Math.abs(value - requestedShown) > 0.001) {
		clamped = true;
	}
	const message = confirmSet(entry, { value, label, clamped, requested: requestedShown, note, fuzzy });
	return { ok: true, id: entry.id, value, clamped, message };
}

export async function setSetting(query, raw) {
	const hit = resolveEntry(query, 'setting');
	if (hit.kind !== 'one') return hit;
	const entry = hit.entry;
	const coerced = coerce(entry, raw);
	if (!coerced.ok) return { ok: false, id: entry.id, ambiguous: !!coerced.ambiguous, message: coerced.message };
	let returned;
	try { returned = await entry.set(coerced.value, coerced); }
	catch (err) { return { ok: false, id: entry.id, message: err?.message || `${entry.label} was not changed.` }; }
	return unwrap(entry, raw, coerced, returned);
}

export async function getSetting(query) {
	const hit = resolveEntry(query, 'setting');
	if (hit.kind !== 'one') return hit;
	let value;
	try { value = await hit.entry.get(); }
	catch (err) { return { ok: false, id: hit.entry.id, message: err?.message || `Could not read ${hit.entry.label}.` }; }
	return { ok: true, id: hit.entry.id, value, message: `${hit.entry.label} is ${formatValue(hit.entry, value)}.` };
}

export async function runAction(query, args) {
	const hit = resolveEntry(query, 'action');
	if (hit.kind !== 'one') return hit;
	let result;
	try { result = await hit.entry.run(args || {}); }
	catch (err) { return { ok: false, id: hit.entry.id, message: err?.message || `${hit.entry.label} failed.` }; }
	if (result && result.ok === false) return { ok: false, id: hit.entry.id, message: result.error || result.message || `${hit.entry.label} did not run.` };
	const message = typeof result === 'string' ? result : (result?.message || `Ran ${hit.entry.label}.`);
	return { ok: true, id: hit.entry.id, message, value: result?.value };
}

function catalogLine(entry) {
	const bits = [`${entry.id} — ${entry.label}`];
	if (entry.type === 'boolean') bits.push('on/off');
	else if (entry.type === 'number' && entry.min != null) bits.push(`${entry.min}–${entry.max}${entry.unit ? ' ' + entry.unit : ''}`);
	else if (entry.type === 'enum' || entry.options) {
		const opts = optionList(entry).slice(0, 12).map((opt) => opt.label || opt.id);
		if (opts.length) bits.push(opts.join(', '));
	} else if (entry.description) bits.push(entry.description);
	return bits.join(' — ');
}

export function catalogText() {
	const entries = allEntries();
	const lines = [];
	for (const entry of entries) {
		if (entry.prompt === 'index') continue;
		lines.push(catalogLine(entry));
	}
	const groups = new Map();
	for (const entry of entries) {
		if (entry.prompt !== 'index') continue;
		const group = entry.group || 'Other';
		if (!groups.has(group)) groups.set(group, []);
		groups.get(group).push(entry.id);
	}
	for (const [group, ids] of groups) lines.push(`${group}: ${ids.join(', ')}`);
	return lines.join('\n');
}

export function formatList(query) {
	if (!query) {
		const lines = [catalogText(), '', 'Current values:'];
		for (const entry of allEntries()) {
			if (entry.kind !== 'setting' || entry.prompt === 'index' || entry.catalogValue === false) continue;
			try { lines.push(`${entry.id} = ${formatValue(entry, entry.get())}`); }
			catch { /* a control that is not on the page yet */ }
		}
		return lines.join('\n');
	}
	const rows = rank(query, null).filter((row) => row.score > 0);
	if (!rows.length) return resolveEntry(query).message;
	return rows.slice(0, 40).map((row) => {
		const entry = row.entry;
		if (entry.kind === 'action') return `${entry.id} — action — ${entry.label}`;
		try { return `${entry.id} = ${formatValue(entry, entry.get())} — ${entry.label}`; }
		catch { return `${entry.id} — ${entry.label}`; }
	}).join('\n');
}

function numberIn(text) {
	const raw = String(text ?? '');
	const withUnit = raw.match(/(-?\d+(?:\.\d+)?)\s*(?:degrees|degree|deg|°)/i);
	const match = withUnit || raw.match(/(-?\d+(?:\.\d+)?)/);
	return match ? Number(match[1]) : null;
}

/** When the model passes a whole sentence instead of an id, pick the setting it names. */
export function suggestFromPhrase(text) {
	const raw = String(text || '');
	const phrase = phraseNorm(raw);
	if (!phrase) return null;
	const url = raw.match(/https?:\/\/[^\s)]+/i);
	let best = null;
	for (const entry of allEntries()) {
		const names = [entry.label, ...(entry.aliases || [])];
		for (const name of names) {
			const n = phraseNorm(name);
			if (n.length < 4) continue;
			if (!hasPhrase(phrase, n)) continue;
			if (!best || n.length > best.len) best = { entry, len: n.length };
		}
	}
	if (!best) return null;
	const entry = best.entry;
	if (entry.kind === 'action') {
		const args = {};
		if (url) args.url = url[0].replace(/[.,)]+$/, '');
		const format = phrase.match(/\b(fbx|gltf|glb|obj|blender)\b/);
		if (format) args.format = format[1];
		const name = raw.match(/named\s+["']?([^"'\n]+)["']?/i);
		if (name) args.name = name[1].trim();
		return { op: 'action', id: entry.id, args };
	}
	let value;
	let label;
	let optBest = null;
	for (const opt of optionList(entry)) {
		for (const name of [opt.id, String(opt.id).replace(/-/g, ' '), opt.label, ...(opt.aliases || [])]) {
			const n = phraseNorm(name);
			if (n.length < 2 || !hasPhrase(phrase, n)) continue;
			if (!optBest || n.length > optBest.len) optBest = { id: opt.id, label: opt.label, len: n.length };
		}
	}
	if (optBest) { value = optBest.id; label = optBest.label; }
	if (value == null && url && (entry.type === 'url' || entry.type === 'string' || entry.id === 'env.hdri')) {
		value = url[0].replace(/[.,)]+$/, '');
	}
	if (value == null && (entry.type === 'number' || entry.type === 'raw')) {
		const n = numberIn(raw);
		if (n != null) value = n;
	}
	if (value == null && entry.type === 'boolean') {
		value = !/\b(off|disable|disabled)\b/.test(phrase);
	}
	if (value == null) return { op: 'get', id: entry.id };
	return { op: 'set', id: entry.id, value, label };
}

function looksLikeId(id) {
	return /^[a-z][a-z0-9_-]*(\.[a-z0-9_-]+)+$/i.test(String(id || ''));
}

export async function executeGsSetting(input) {
	const src = input && typeof input === 'object' ? { ...input } : {};
	let op = String(src.op || src.action || '').toLowerCase();
	let id = src.id != null ? String(src.id) : (src.name != null ? String(src.name) : '');
	let value = src.value;
	const args = src.args && typeof src.args === 'object' && !Array.isArray(src.args) ? { ...src.args } : {};
	if (src.format != null && args.format == null) args.format = src.format;
	if (src.url != null && args.url == null) args.url = src.url;
	if (src.name != null && args.name == null && src.name !== id) args.name = src.name;
	const sentence = !looksLikeId(id);
	// A whole sentence ("export the scene as an fbx") is not an id. Pull the
	// setting, value, and action arguments out of it.
	if (sentence && (value == null || value === '')) {
		const guess = suggestFromPhrase(id || src.text || src.query || '');
		if (guess) {
			if (!op || op === 'set' || op === 'action' || op === 'run') op = guess.op || op;
			id = guess.id;
			if (guess.value != null) value = guess.value;
			for (const [key, val] of Object.entries(guess.args || {})) if (args[key] == null) args[key] = val;
		}
	}
	if (op === 'list' || op === 'options') {
		return { text: formatList(id), isError: false };
	}
	if (!op) return { text: 'Say whether to list, get, set, or run an action.', isError: true };
	if ((op === 'set' || op === 'get' || op === 'action' || op === 'run') && !id) {
		return { text: 'Say which setting or action.', isError: true };
	}
	let result;
	if (op === 'get' || op === 'read') result = await getSetting(id);
	else if (op === 'action' || op === 'run') result = await runAction(id, { ...args, value });
	else if (op === 'set') {
		const asAction = resolveEntry(id, 'action');
		if (asAction.kind === 'one' && resolveEntry(id, 'setting').kind !== 'one') result = await runAction(id, { ...args, value });
		else result = await setSetting(id, value);
	} else return { text: `Unknown settings operation “${op}”. Use list, get, set, or action.`, isError: true };
	return { text: result.message || (result.ok ? 'Done.' : 'That did not change.'), isError: !result.ok };
}
