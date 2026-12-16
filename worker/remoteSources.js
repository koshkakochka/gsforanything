// Scripts and modules a community scene loads at runtime. The review fetches
// them (https only, bounded, no private addresses) and judges that code with
// the same rules as the scene. A file that cannot be fetched is noted, not
// rejected on its own. Keys are never logged.

export const REMOTE_LIMITS = {
	timeoutMs: 5000,
	maxFileBytes: 500 * 1024,
	maxTotalBytes: 2 * 1024 * 1024,
	maxFiles: 15,
};

const BLOCKED_HOST = /^(localhost|.*\.localhost|.*\.local|metadata\.google\.internal|metadata\.internal)$/i;

function stripFullLineComments(source) {
	return String(source || '').split('\n').map((line) => (line.trim().startsWith('//') ? '' : line)).join('\n');
}

function unquote(raw) {
	const s = String(raw || '').trim();
	const q = s[0];
	if ((q !== '"' && q !== "'" && q !== '`') || !s.endsWith(q) || s.length < 2) return null;
	const body = s.slice(1, -1);
	if (q === '`' && body.includes('${')) return null;
	return body.replace(/\\n/g, '\n').replace(/\\(['"`\\])/g, '$1');
}

function resolveExpr(expr, consts) {
	const s = String(expr || '').trim().replace(/\/\*[\s\S]*?\*\//g, '').trim();
	if (!s) return null;
	const lit = unquote(s);
	if (lit != null) return lit;
	if (/^[A-Za-z_$][\w$]*$/.test(s)) return consts.has(s) ? consts.get(s) : null;
	const plus = s.split(/\s*\+\s*/);
	if (plus.length > 1) {
		let out = '';
		for (const part of plus) {
			const bit = resolveExpr(part, consts);
			if (bit == null) return null;
			out += bit;
		}
		return out;
	}
	if (s.startsWith('`') && s.endsWith('`')) {
		let ok = true;
		const replaced = s.slice(1, -1).replace(/\$\{([A-Za-z_$][\w$]*)\}/g, (_, name) => {
			if (!consts.has(name)) ok = false;
			return consts.get(name) || '';
		});
		if (!ok || replaced.includes('${')) return null;
		return replaced;
	}
	return null;
}

function collectConsts(source) {
	const consts = new Map();
	const assigns = [];
	const decl = /(?:^|[^.\w$])(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*([^;\n]+)/g;
	let match;
	while ((match = decl.exec(source))) assigns.push([match[1], match[2].trim()]);
	for (let pass = 0; pass < 4; pass++) {
		for (const [name, expr] of assigns) {
			const value = resolveExpr(expr, consts);
			if (value != null) consts.set(name, value);
		}
	}
	return consts;
}

export function blockedHostname(hostname) {
	const host = String(hostname || '').replace(/^\[|\]$/g, '').toLowerCase();
	if (!host || BLOCKED_HOST.test(host)) return true;
	return isPrivateAddress(host);
}

export function isPrivateAddress(ip) {
	const host = String(ip || '').replace(/^\[|\]$/g, '').toLowerCase();
	const v4 = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
	if (v4) {
		const n = v4.slice(1).map((part) => Number(part));
		if (n.some((part) => part > 255)) return true;
		const [a, b] = n;
		if (a === 0 || a === 10 || a === 127) return true;
		if (a === 169 && b === 254) return true;
		if (a === 172 && b >= 16 && b <= 31) return true;
		if (a === 192 && b === 168) return true;
		if (a === 100 && b >= 64 && b <= 127) return true;
		if (a >= 224) return true;
		return false;
	}
	if (host.includes(':')) {
		if (host === '::1' || host === '::') return true;
		if (/^f[cd]/i.test(host) || host.startsWith('fe80')) return true;
		if (host.startsWith('::ffff:')) return isPrivateAddress(host.slice('::ffff:'.length));
		return false;
	}
	return false;
}

function absoluteUrl(raw, base) {
	const value = String(raw || '').trim();
	if (!value) return '';
	try {
		if (/^https?:\/\//i.test(value)) return new URL(value).href;
		if (base && (value.startsWith('./') || value.startsWith('../') || value.startsWith('/'))) return new URL(value, base).href;
	} catch { /* ignore bad urls */ }
	return '';
}

function addUrl(found, raw, base) {
	const abs = absoluteUrl(raw, base);
	if (!abs) return;
	let url;
	try { url = new URL(abs); } catch { return; }
	if (url.username || url.password) return;
	found.add(url.href);
}

function scriptish(url) {
	try {
		const path = new URL(url).pathname;
		return /\.m?js$/i.test(path);
	} catch { return false; }
}

/**
 * https and http URLs the source loads as code. Relative imports are resolved
 * only when base is the URL of an already fetched module.
 */
export function collectLoadUrls(source, base) {
	const text = stripFullLineComments(source).replace(/\/\*[\s\S]*?\*\//g, ' ');
	const consts = collectConsts(text);
	const found = new Set();
	const take = (expr) => {
		const resolved = resolveExpr(expr, consts);
		if (resolved) addUrl(found, resolved, base);
	};
	const patterns = [
		/\bimport\s+(?![\s\S]{0,40}\()(?:[\w*{}\s,$]+\s+from\s+)?(['"`][^'"`]+['"`])/g,
		/\bimport\s*\(\s*([^)]+?)\s*\)/g,
		/\bimportScripts\s*\(\s*([^)]+?)\s*\)/g,
		/\bnew\s+(?:Shared)?Worker\s*\(\s*([^,)]+)/g,
		/<script\b[^>]*\bsrc\s*=\s*(['"][^'"]+['"])/gi,
		/\bfetch\s*\(\s*([^)]+?)\s*\)/g,
		/\.src\s*=\s*(['"][^'"]+['"])/g,
	];
	const scriptOnly = new Set([patterns[5], patterns[6]]);
	for (const pattern of patterns) {
		pattern.lastIndex = 0;
		let match;
		while ((match = pattern.exec(text))) {
			const expr = match[1];
			const isFetch = scriptOnly.has(pattern);
			if (expr.includes(',')) {
				for (const part of expr.split(',')) {
					const resolved = resolveExpr(part, consts);
					if (!resolved) continue;
					const abs = absoluteUrl(resolved, base);
					if (abs && (!isFetch || scriptish(abs))) addUrl(found, resolved, base);
				}
				continue;
			}
			const resolved = resolveExpr(expr, consts);
			if (!resolved) continue;
			const abs = absoluteUrl(resolved, base);
			if (!abs) continue;
			if (isFetch && !scriptish(abs)) continue;
			take(expr);
		}
	}
	return [...found];
}

function urlLabel(url) {
	try {
		const parsed = new URL(url);
		return `${parsed.host}${parsed.pathname}`;
	} catch { return 'invalid-url'; }
}

function noteFor(url, why) {
	return `${urlLabel(url)} was not fetched (${why}). This is not by itself a reason to reject.`;
}

async function readLimited(res, maxBytes) {
	const reader = res.body && typeof res.body.getReader === 'function' ? res.body.getReader() : null;
	if (!reader) {
		const text = await res.text();
		if (text.length > maxBytes) return { tooBig: true };
		return { text };
	}
	const chunks = [];
	let size = 0;
	while (true) {
		const step = await reader.read();
		if (step.done) break;
		size += step.value.byteLength;
		if (size > maxBytes) {
			try { await reader.cancel(); } catch { /* already closed */ }
			return { tooBig: true };
		}
		chunks.push(step.value);
	}
	const buf = new Uint8Array(size);
	let offset = 0;
	for (const chunk of chunks) {
		buf.set(chunk, offset);
		offset += chunk.byteLength;
	}
	return { text: new TextDecoder().decode(buf) };
}

async function fetchOne(url, deps, limits, redirects) {
	let parsed;
	try { parsed = new URL(url); } catch { return { note: noteFor(url, 'invalid URL') }; }
	if (parsed.protocol !== 'https:') return { note: noteFor(url, 'only https is fetched') };
	if (blockedHostname(parsed.hostname)) return { note: noteFor(url, 'private or local address') };
	let ips = [];
	try {
		ips = await deps.lookup(parsed.hostname);
	} catch {
		return { note: noteFor(url, 'could not resolve') };
	}
	if (!Array.isArray(ips) || !ips.length) return { note: noteFor(url, 'could not resolve') };
	if (ips.some((ip) => isPrivateAddress(ip))) return { note: noteFor(url, 'private or local address') };
	let res;
	try {
		res = await deps.fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(limits.timeoutMs) });
	} catch (err) {
		const why = err?.name === 'TimeoutError' || /timeout/i.test(err?.message || '') ? 'timed out' : 'request failed';
		return { note: noteFor(url, why) };
	}
	if (res.status >= 300 && res.status < 400) {
		const next = res.headers.get('location');
		if (!next || redirects >= 2) return { note: noteFor(url, 'redirect') };
		let resolved;
		try { resolved = new URL(next, url).href; } catch { return { note: noteFor(url, 'redirect') }; }
		return fetchOne(resolved, deps, limits, redirects + 1);
	}
	if (!res.ok) return { note: noteFor(url, `HTTP ${res.status}`) };
	const type = String(res.headers.get('content-type') || '').toLowerCase();
	if (type.includes('text/html')) return { note: noteFor(url, 'response was HTML') };
	const body = await readLimited(res, limits.maxFileBytes);
	if (body.tooBig) return { note: noteFor(url, 'larger than 500KB') };
	return { text: body.text || '' };
}

export function formatRemoteReview(remote) {
	const parts = [];
	let budget = 8000;
	for (const file of remote?.files || []) {
		const body = file.text.length > 4000 ? `${file.text.slice(0, 4000)}\n/* truncated for review */` : file.text;
		const block = `Loaded code from ${file.url}:\n${body}`;
		if (block.length > budget) {
			parts.push(noteFor(file.url, 'review size budget'));
			continue;
		}
		parts.push(block);
		budget -= block.length;
	}
	for (const line of remote?.notes || []) parts.push(line);
	return parts.join('\n\n');
}

async function defaultLookup(hostname, fetchImpl) {
	if (blockedHostname(hostname) || isPrivateAddress(hostname)) return [hostname];
	if (/^\d{1,3}(\.\d{1,3}){3}$/.test(hostname) || hostname.includes(':')) return [hostname];
	const ips = [];
	for (const type of ['A', 'AAAA']) {
		const res = await fetchImpl(`https://cloudflare-dns.com/dns-query?name=${encodeURIComponent(hostname)}&type=${type}`, {
			headers: { accept: 'application/dns-json' },
			signal: AbortSignal.timeout(REMOTE_LIMITS.timeoutMs),
		});
		if (!res.ok) continue;
		const data = await res.json();
		for (const ans of data?.Answer || []) {
			if ((ans.type === 1 || ans.type === 28) && ans.data) ips.push(String(ans.data));
		}
	}
	return ips;
}

export async function loadRemoteSources(source, options = {}) {
	const limits = { ...REMOTE_LIMITS, ...(options.limits || {}) };
	const fetchImpl = options.fetch || globalThis.fetch;
	const lookup = options.lookup || ((hostname) => defaultLookup(hostname, fetchImpl));
	const deps = { fetch: fetchImpl, lookup };
	const notes = [];
	const files = [];
	let total = 0;
	const seen = new Set();
	const queue = collectLoadUrls(source, null).map((url) => ({ url, depth: 0 }));
	while (queue.length) {
		const item = queue.shift();
		if (!item || seen.has(item.url)) continue;
		seen.add(item.url);
		if (files.length >= limits.maxFiles || total >= limits.maxTotalBytes) {
			notes.push(noteFor(item.url, 'review size budget'));
			continue;
		}
		const loaded = await fetchOne(item.url, deps, limits, 0);
		if (loaded.note) {
			notes.push(loaded.note);
			console.log(`security-review remote host=${safeHost(item.url)} result=skip`);
			continue;
		}
		const text = loaded.text || '';
		if (total + text.length > limits.maxTotalBytes) {
			notes.push(noteFor(item.url, 'review size budget'));
			console.log(`security-review remote host=${safeHost(item.url)} result=skip`);
			continue;
		}
		files.push({ url: item.url, text });
		total += text.length;
		console.log(`security-review remote host=${safeHost(item.url)} result=fetched bytes=${text.length}`);
		if (item.depth < 1) {
			for (const next of collectLoadUrls(text, item.url)) {
				if (!seen.has(next)) queue.push({ url: next, depth: item.depth + 1 });
			}
		}
	}
	return { files, notes };
}

function safeHost(url) {
	try { return new URL(url).host; } catch { return 'invalid'; }
}
