// Browser autosave for the current GS scene.
//
// The stored document is the same scene format as Save .vrscene.json
// (code, imported-model ids, environment, view). Model and splat bytes stay
// in the existing IndexedDB (`gs-imported-models`) and come back when the
// autosave is loaded, the same way a saved scene restores them.
//
// A plain load of `/` still opens on the default scene. If an autosave
// exists and has not been dismissed, a compact Restore prompt is shown.
// Dismiss hides that prompt for this autosave and leaves the Scenes tab
// entry in place so the work can still be loaded.

export const AUTOSAVE_DB = 'gs-scene-autosave';
export const AUTOSAVE_STORE = 'autosave';
export const AUTOSAVE_KEY = 'current';
export const AUTOSAVE_LOCAL_KEY = 'gs.autosave.v1';
export const AUTOSAVE_PROMPT_ID = 'gs-autosave-restore';
export const AUTOSAVE_ENTRY_ID = 'dchat-autosave-entry';
export const AUTOSAVE_LOAD_ID = 'dchat-autosave-load';

const LOCAL_MAX_CHARS = 4_000_000;
const DEBOUNCE_MS = 1200;
const POLL_MS = 800;
const PERIODIC_MS = 15000;

export function shareSceneIdFromLocation(loc = globalThis.location) {
	if (!loc) return '';
	const path = String(loc.pathname || '/').replace(/\/+$/, '') || '/';
	const pathMatch = path.match(/^\/(s|e)\/([A-Za-z0-9_-]+)$/);
	if (pathMatch) return pathMatch[2];
	try {
		return new URLSearchParams(loc.search || '').get('scene') || '';
	} catch {
		return '';
	}
}

export function sceneDocumentWorthSaving(scene) {
	if (!scene || typeof scene !== 'object') return false;
	if (Array.isArray(scene.codeBlocks) && scene.codeBlocks.some((block) => String(block || '').trim())) return true;
	if (Array.isArray(scene.importedModels) && scene.importedModels.length) return true;
	if (scene.environment && typeof scene.environment === 'object') return true;
	if (scene.environmentHdri) return true;
	return false;
}

export function shouldOfferRestorePrompt({ record, shareSceneId = '', displayOnly = false } = {}) {
	if (shareSceneId || displayOnly) return false;
	if (!record || record.dismissed) return false;
	return sceneDocumentWorthSaving(record.scene);
}

export function formatAutosaveWhen(iso) {
	const t = Date.parse(iso);
	if (!Number.isFinite(t)) return '';
	try {
		return new Date(t).toLocaleString(undefined, {
			month: 'short',
			day: 'numeric',
			hour: 'numeric',
			minute: '2-digit',
		});
	} catch {
		return new Date(t).toISOString();
	}
}

export function newerAutosaveRecord(a, b) {
	if (!a) return b || null;
	if (!b) return a;
	const ta = Date.parse(a.savedAt) || 0;
	const tb = Date.parse(b.savedAt) || 0;
	return tb > ta ? b : a;
}

function storageGet(key) {
	try { return localStorage.getItem(key); } catch { return null; }
}

function storageSet(key, value) {
	try { localStorage.setItem(key, value); return true; } catch { return false; }
}

function storageRemove(key) {
	try { localStorage.removeItem(key); } catch { /* storage blocked */ }
}

function readLocalRecord() {
	const raw = storageGet(AUTOSAVE_LOCAL_KEY);
	if (!raw) return null;
	try {
		const parsed = JSON.parse(raw);
		return parsed && typeof parsed === 'object' ? parsed : null;
	} catch {
		return null;
	}
}

function writeLocalRecord(record) {
	if (!record) {
		storageRemove(AUTOSAVE_LOCAL_KEY);
		return true;
	}
	let json;
	try { json = JSON.stringify(record); } catch { return false; }
	if (json.length > LOCAL_MAX_CHARS) return false;
	return storageSet(AUTOSAVE_LOCAL_KEY, json);
}

function openAutosaveDb() {
	return new Promise((resolve) => {
		if (typeof indexedDB === 'undefined') { resolve(null); return; }
		let req;
		try { req = indexedDB.open(AUTOSAVE_DB, 1); } catch { resolve(null); return; }
		req.onupgradeneeded = () => {
			const db = req.result;
			if (!db.objectStoreNames.contains(AUTOSAVE_STORE)) db.createObjectStore(AUTOSAVE_STORE);
		};
		req.onsuccess = () => resolve(req.result);
		req.onerror = () => resolve(null);
	});
}

async function readIdbRecord() {
	const db = await openAutosaveDb();
	if (!db) return null;
	try {
		return await new Promise((resolve, reject) => {
			const tx = db.transaction(AUTOSAVE_STORE, 'readonly');
			const req = tx.objectStore(AUTOSAVE_STORE).get(AUTOSAVE_KEY);
			req.onsuccess = () => resolve(req.result || null);
			req.onerror = () => reject(req.error);
		});
	} catch {
		return null;
	} finally {
		try { db.close(); } catch { /* ignore */ }
	}
}

async function writeIdbRecord(record) {
	const db = await openAutosaveDb();
	if (!db) return false;
	try {
		await new Promise((resolve, reject) => {
			const tx = db.transaction(AUTOSAVE_STORE, 'readwrite');
			if (record) tx.objectStore(AUTOSAVE_STORE).put(record, AUTOSAVE_KEY);
			else tx.objectStore(AUTOSAVE_STORE).delete(AUTOSAVE_KEY);
			tx.oncomplete = () => resolve();
			tx.onerror = () => reject(tx.error);
		});
		return true;
	} catch {
		return false;
	} finally {
		try { db.close(); } catch { /* ignore */ }
	}
}

export async function readAutosaveRecord() {
	const [idb, local] = await Promise.all([readIdbRecord(), Promise.resolve(readLocalRecord())]);
	return newerAutosaveRecord(idb, local);
}

export async function writeAutosaveRecord(record, { syncLocal = false } = {}) {
	if (!record || !sceneDocumentWorthSaving(record.scene)) return false;
	const next = {
		id: AUTOSAVE_KEY,
		savedAt: record.savedAt || new Date().toISOString(),
		dismissed: !!record.dismissed,
		scene: record.scene,
	};
	writeLocalRecord(next);
	if (syncLocal) {
		void writeIdbRecord(next);
		return true;
	}
	const idbOk = await writeIdbRecord(next);
	return idbOk || !!readLocalRecord();
}

export async function dismissAutosaveRecord() {
	const current = await readAutosaveRecord();
	if (!current || !sceneDocumentWorthSaving(current.scene)) return current;
	const next = { ...current, dismissed: true };
	writeLocalRecord(next);
	await writeIdbRecord(next);
	return next;
}

function promptHost() {
	return typeof document === 'undefined' ? null : document.getElementById(AUTOSAVE_PROMPT_ID);
}

export function hideAutosavePrompt() {
	const host = promptHost();
	if (host) host.hidden = true;
}

export function autosavePromptVisible() {
	const host = promptHost();
	return !!(host && !host.hidden);
}

function ensurePrompt() {
	if (typeof document === 'undefined') return null;
	let host = promptHost();
	if (host) return host;
	host = document.createElement('div');
	host.id = AUTOSAVE_PROMPT_ID;
	host.hidden = true;
	host.setAttribute('role', 'status');
	host.setAttribute('aria-live', 'polite');
	const label = document.createElement('span');
	label.className = 'gs-autosave-restore-label';
	label.textContent = 'Restore autosave?';
	const restore = document.createElement('button');
	restore.type = 'button';
	restore.id = 'gs-autosave-restore-btn';
	restore.textContent = 'Restore';
	const dismiss = document.createElement('button');
	dismiss.type = 'button';
	dismiss.id = 'gs-autosave-dismiss';
	dismiss.className = 'gs-autosave-dismiss';
	dismiss.textContent = 'Dismiss';
	host.append(label, restore, dismiss);
	document.body.appendChild(host);
	return host;
}

export function showAutosavePrompt({ onRestore, onDismiss } = {}) {
	const host = ensurePrompt();
	if (!host) return;
	host.hidden = false;
	const restore = host.querySelector('#gs-autosave-restore-btn');
	const dismiss = host.querySelector('#gs-autosave-dismiss');
	if (restore) restore.onclick = () => { onRestore?.(); };
	if (dismiss) dismiss.onclick = () => { onDismiss?.(); };
}

export function appendAutosaveScenesEntry(host, record, { onLoad } = {}) {
	if (!host) return null;
	host.querySelector(`#${AUTOSAVE_ENTRY_ID}`)?.remove();
	if (!record || !sceneDocumentWorthSaving(record.scene)) return null;
	const item = document.createElement('button');
	item.type = 'button';
	item.id = AUTOSAVE_ENTRY_ID;
	item.className = 'dchat-scene-item dchat-autosave-item';
	item.setAttribute('aria-label', 'Load autosave');
	const thumb = document.createElement('div');
	thumb.className = 'dchat-scene-thumb dchat-autosave-thumb';
	thumb.setAttribute('aria-hidden', 'true');
	thumb.textContent = 'A';
	const info = document.createElement('div');
	info.className = 'dchat-scene-info';
	const name = document.createElement('div');
	name.className = 'dchat-scene-name';
	name.id = AUTOSAVE_LOAD_ID;
	name.textContent = record.scene?.name ? `Autosave · ${record.scene.name}` : 'Autosave';
	name.title = name.textContent;
	const meta = document.createElement('div');
	meta.className = 'dchat-scene-dates';
	const when = formatAutosaveWhen(record.savedAt);
	meta.textContent = when ? `Saved ${when} · click to load` : 'Click to load';
	info.append(name, meta);
	item.append(thumb, info);
	item.addEventListener('click', () => { onLoad?.(); });
	host.appendChild(item);
	return item;
}

export function installSceneAutosave(hooks = {}) {
	const api = {
		record: null,
		armed: false,
		saving: false,
		baseline: '',
		timer: 0,
		poll: 0,
		periodic: 0,
	};

	const shareId = () => (typeof hooks.shareSceneId === 'function' ? hooks.shareSceneId() : shareSceneIdFromLocation());
	const displayOnly = () => !!(typeof hooks.isDisplayOnly === 'function' && hooks.isDisplayOnly());
	const fingerprint = () => (typeof hooks.getFingerprint === 'function' ? String(hooks.getFingerprint() || '') : '');
	const worthSaving = () => !!(typeof hooks.isWorthSaving === 'function' && hooks.isWorthSaving());

	function refreshList() {
		try { hooks.onRecordChanged?.(api.record); } catch { /* list may not be ready */ }
	}

	async function refreshRecord() {
		api.record = await readAutosaveRecord();
		refreshList();
		return api.record;
	}

	async function saveNow({ sync = false, force = false } = {}) {
		if (displayOnly()) return null;
		if (!force && !api.armed) return null;
		if (!worthSaving()) return null;
		if (api.saving && !sync) return api.record;
		api.saving = true;
		try {
			const scene = sync && typeof hooks.buildPayloadSync === 'function'
				? hooks.buildPayloadSync()
				: await hooks.buildPayload?.();
			if (!sceneDocumentWorthSaving(scene)) return null;
			const record = {
				savedAt: new Date().toISOString(),
				dismissed: false,
				scene,
			};
			await writeAutosaveRecord(record, { syncLocal: sync });
			api.record = record;
			refreshList();
			return record;
		} catch (err) {
			console.warn('Scene autosave failed:', err);
			return null;
		} finally {
			api.saving = false;
		}
	}

	function scheduleSave() {
		if (!api.armed || displayOnly()) return;
		if (api.timer) clearTimeout(api.timer);
		api.timer = setTimeout(() => {
			api.timer = 0;
			void saveNow();
		}, DEBOUNCE_MS);
	}

	function notePossibleEdit() {
		if (!api.armed || displayOnly()) return;
		const next = fingerprint();
		if (next === api.baseline) return;
		if (!worthSaving()) return;
		scheduleSave();
	}

	async function restore() {
		const record = api.record || await readAutosaveRecord();
		if (!record || !sceneDocumentWorthSaving(record.scene)) {
			hooks.notify?.('No autosave to restore', 'error');
			return null;
		}
		hideAutosavePrompt();
		const loaded = await hooks.loadScene?.(record.scene);
		api.baseline = fingerprint();
		refreshList();
		return loaded;
	}

	async function dismissPrompt() {
		hideAutosavePrompt();
		const next = await dismissAutosaveRecord();
		api.record = next;
		refreshList();
		return next;
	}

	function maybeOfferPrompt() {
		if (!shouldOfferRestorePrompt({
			record: api.record,
			shareSceneId: shareId(),
			displayOnly: displayOnly(),
		})) {
			hideAutosavePrompt();
			return false;
		}
		if (typeof hooks.isImmersive === 'function' && hooks.isImmersive()) {
			hideAutosavePrompt();
			return false;
		}
		showAutosavePrompt({
			onRestore: () => { void restore(); },
			onDismiss: () => { void dismissPrompt(); },
		});
		return true;
	}

	function onHide() {
		if (!api.armed) return;
		if (fingerprint() === api.baseline) return;
		if (!worthSaving()) return;
		void saveNow({ sync: true, force: true });
	}

	async function afterBoot() {
		await refreshRecord();
		// A share link loads its own scene. Treat that as the session start so
		// viewing it does not overwrite a previous autosave. On `/`, keep the
		// empty-scene baseline from install so edits made during boot still save.
		if (shareId()) api.baseline = fingerprint();
		else if (!api.baseline) api.baseline = fingerprint();
		api.armed = true;
		maybeOfferPrompt();
		refreshList();
	}

	function onClear() {
		hideAutosavePrompt();
		void dismissPrompt();
		api.baseline = fingerprint();
	}

	if (typeof window !== 'undefined') {
		window.addEventListener('pagehide', onHide);
		window.addEventListener('beforeunload', onHide);
		document.addEventListener('visibilitychange', () => {
			if (document.visibilityState === 'hidden') onHide();
		});
		api.poll = window.setInterval(notePossibleEdit, POLL_MS);
		api.periodic = window.setInterval(() => {
			if (!api.armed) return;
			if (fingerprint() === api.baseline) return;
			if (!worthSaving()) return;
			void saveNow();
		}, PERIODIC_MS);
	}

	const exposed = {
		afterBoot,
		saveNow,
		restore,
		dismissPrompt,
		onClear,
		refreshRecord,
		getRecord: () => api.record,
		promptVisible: autosavePromptVisible,
		appendScenesEntry: (host) => appendAutosaveScenesEntry(host, api.record, { onLoad: () => { void restore(); } }),
		read: readAutosaveRecord,
	};
	if (typeof window !== 'undefined') window.gsAutosave = exposed;
	api.baseline = fingerprint();
	void refreshRecord();
	return exposed;
}
