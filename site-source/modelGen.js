// Desktop helper for generated 3D assets. Scene code calls
// `core.assets.generate3D({ prompt, name?, targetSize?, axis?, position?, scale?, provider?, model?, image?, onProgress })`
// (also `gs.assets` inside a vr-exec block). `targetSize` is meters along
// `axis` ('height' | 'width' | 'depth' | 'max'). The loaded GLB is scaled
// uniformly to that size and its base is placed on `position` (y 0 is the
// floor). The returned object has `dimensions` { width, height, depth } and
// `scale`, and the same dimensions are on `mesh.userData.dimensions`.
// Omit `targetSize` and the size is guessed from the name or prompt
// (a person 1.7 m tall, a chair 0.9 m tall, a car 4.5 m on its longest side),
// or 1 m. `scale` is an extra multiplier. The editor toggle lives in
// localStorage. When it is off, or the selected provider has no key, this
// adds a primitive of that same size instead of calling the generator.

import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

export const MODEL_GEN_KEY = 'gs.modelGen.v1';
const POLL_MS = 2000;
const TIMEOUT_MS = 5 * 60 * 1000;

export function readModelGenSettings(storage) {
	const store = storage || (typeof localStorage !== 'undefined' ? localStorage : null);
	let saved = {};
	try { saved = JSON.parse(store?.getItem(MODEL_GEN_KEY) || '{}') || {}; } catch { saved = {}; }
	return {
		enabled: saved.enabled === true,
		provider: typeof saved.provider === 'string' && saved.provider ? saved.provider : 'tripo',
		model: typeof saved.model === 'string' ? saved.model : '',
	};
}

export function writeModelGenSettings(next, storage) {
	const store = storage || localStorage;
	const value = {
		enabled: next?.enabled === true,
		provider: typeof next?.provider === 'string' && next.provider ? next.provider : 'tripo',
		model: typeof next?.model === 'string' ? next.model : '',
	};
	try { store.setItem(MODEL_GEN_KEY, JSON.stringify(value)); } catch { /* storage blocked */ }
	return value;
}

const SIZE_HINTS = [
	[/\b(people|person|human|man|woman|child|character|npc|player|hero)\b/i, 1.7, 'height'],
	[/\b(chairs|chair|stool|seat)\b/i, 0.9, 'height'],
	[/\b(cars|car|automobile|sedan)\b/i, 4.5, 'max'],
];

export function normalizeSizeAxis(axis) {
	const a = String(axis || '').toLowerCase();
	if (a === 'y' || a === 'height' || a === 'tall' || a === 'h') return 'height';
	if (a === 'x' || a === 'width' || a === 'wide' || a === 'w') return 'width';
	if (a === 'z' || a === 'depth' || a === 'length' || a === 'long' || a === 'd') return 'depth';
	if (a === 'max' || a === 'largest' || a === 'longest') return 'max';
	return '';
}

function hintFrom(text) {
	for (const [re, size, axis] of SIZE_HINTS) {
		if (re.test(text || '')) return { size, axis };
	}
	return null;
}

export function resolveAssetSize(opts = {}) {
	const hinted = hintFrom(opts.name) || hintFrom(opts.prompt);
	let axis = normalizeSizeAxis(opts.axis || opts.sizeAxis);
	let size = null;
	const t = opts.targetSize;
	if (typeof t === 'number' && t > 0) size = t;
	else if (t && typeof t === 'object') {
		if (Number(t.size) > 0) size = Number(t.size);
		else if (Number(t.meters) > 0) size = Number(t.meters);
		else if (Number(t.height) > 0) { size = Number(t.height); axis = axis || 'height'; }
		else if (Number(t.width) > 0) { size = Number(t.width); axis = axis || 'width'; }
		else if (Number(t.depth) > 0 || Number(t.length) > 0) { size = Number(t.depth || t.length); axis = axis || 'depth'; }
		if (t.axis) axis = normalizeSizeAxis(t.axis) || axis;
	}
	if (!axis) axis = hinted?.axis || 'max';
	if (!(size > 0)) size = hinted?.size || 1;
	return { size, axis };
}

function applyPosition(root, opts) {
	const p = opts.position;
	if (Array.isArray(p)) root.position.set(Number(p[0]) || 0, Number(p[1]) || 0, Number(p[2]) || 0);
	else if (p && typeof p.x === 'number') root.position.set(p.x, Number(p.y) || 0, Number(p.z) || 0);
}

function extraScale(scale) {
	if (typeof scale === 'number' && Number.isFinite(scale) && scale > 0) return [scale, scale, scale];
	if (Array.isArray(scale)) return [Number(scale[0]) || 1, Number(scale[1]) || 1, Number(scale[2]) || 1];
	if (scale && typeof scale.x === 'number') return [Number(scale.x) || 1, Number(scale.y) || 1, Number(scale.z) || 1];
	return [1, 1, 1];
}

function axisLength(size, axis) {
	if (axis === 'width') return size.x;
	if (axis === 'height') return size.y;
	if (axis === 'depth') return size.z;
	return Math.max(size.x, size.y, size.z);
}

// Uniformly scale `object` so `spec.axis` is `spec.size` meters, then move it
// so its bounding-box base is at local y = 0 and it is centered on x/z.
// Measurement ignores the parent, so a root position is the world placement.
export function fitToRealSize(THREE, object, spec, scaleOpt) {
	const parent = object.parent;
	const holder = new THREE.Group();
	holder.add(object);
	object.updateMatrixWorld(true);
	const nativeBox = new THREE.Box3().setFromObject(object);
	const empty = { dimensions: { width: 0, height: 0, depth: 0 }, scale: 1, targetSize: spec.size, axis: spec.axis };
	if (nativeBox.isEmpty()) {
		if (parent) parent.add(object);
		else holder.remove(object);
		return empty;
	}
	const native = nativeBox.getSize(new THREE.Vector3());
	let along = axisLength(native, spec.axis);
	if (!(along > 1e-8)) along = Math.max(native.x, native.y, native.z);
	const factor = along > 1e-8 ? spec.size / along : 1;
	const [sx, sy, sz] = extraScale(scaleOpt);
	object.scale.multiply(new THREE.Vector3(factor * sx, factor * sy, factor * sz));
	object.updateMatrixWorld(true);
	const fitted = new THREE.Box3().setFromObject(object);
	const center = fitted.getCenter(new THREE.Vector3());
	object.position.x -= center.x;
	object.position.y -= fitted.min.y;
	object.position.z -= center.z;
	object.updateMatrixWorld(true);
	const finalBox = new THREE.Box3().setFromObject(object);
	const finalSize = finalBox.getSize(new THREE.Vector3());
	if (parent) parent.add(object);
	else holder.remove(object);
	const uniform = sx === sy && sy === sz ? factor * sx : factor;
	return {
		dimensions: { width: finalSize.x, height: finalSize.y, depth: finalSize.z },
		scale: uniform,
		targetSize: spec.size,
		axis: spec.axis,
	};
}

function rememberSize(root, object, fitted, meta) {
	root.userData.dimensions = fitted.dimensions;
	if (object && object !== root) object.userData.dimensions = fitted.dimensions;
	root.userData.gsGenerated = { ...(root.userData.gsGenerated || {}), ...meta, scale: fitted.scale, targetSize: fitted.targetSize, axis: fitted.axis };
	return { dimensions: fitted.dimensions, scale: fitted.scale };
}

function primitive(THREE, reason) {
	const mesh = new THREE.Mesh(
		new THREE.BoxGeometry(0.4, 0.4, 0.4),
		new THREE.MeshStandardMaterial({ color: reason === 'not_configured' ? 0xb45309 : 0x94a3b8, roughness: 0.7 })
	);
	mesh.name = 'generatedPrimitive';
	mesh.castShadow = true;
	mesh.receiveShadow = true;
	return mesh;
}

export function createModelAssets({ THREE, getParent, ui, fetchImpl = fetch, timeoutMs = TIMEOUT_MS } = {}) {
	const jobs = new Set();
	const captureStack = [];

	function currentRt() {
		return captureStack.length ? captureStack[captureStack.length - 1] : null;
	}

	function placeholder(THREE) {
		return new THREE.Mesh(
			new THREE.BoxGeometry(0.35, 0.35, 0.35),
			new THREE.MeshStandardMaterial({ color: 0xcbd5e1, wireframe: true, transparent: true, opacity: 0.85 })
		);
	}

	function replaceContents(root, next) {
		for (const child of [...root.children]) {
			root.remove(child);
			child.traverse?.((obj) => {
				obj.geometry?.dispose?.();
				const mats = obj.material ? (Array.isArray(obj.material) ? obj.material : [obj.material]) : [];
				for (const m of mats) m.dispose?.();
			});
		}
		if (next) root.add(next);
	}

	async function generate3D(opts = {}) {
		if (!THREE) throw new Error('THREE is not available.');
		const settings = readModelGenSettings();
		const enabled = opts.enabled != null ? opts.enabled === true : settings.enabled;
		const provider = opts.provider || settings.provider || 'tripo';
		const model = opts.model || settings.model || '';
		const prompt = typeof opts.prompt === 'string' ? opts.prompt.trim() : '';
		const image = typeof opts.image === 'string' ? opts.image.trim() : '';
		const parent = (typeof getParent === 'function' ? getParent() : null) || null;
		if (!parent || typeof parent.add !== 'function') throw new Error('No scene to add the model to.');

		const root = new THREE.Group();
		root.name = opts.name || 'generatedAsset';
		const spec = resolveAssetSize(opts);
		root.userData.gsGenerated = { prompt, provider, model, fallback: !enabled, targetSize: spec.size, axis: spec.axis };
		applyPosition(root, opts);
		const box = placeholder(THREE);
		box.name = root.name + 'Placeholder';
		root.add(box);
		const waiting = fitToRealSize(THREE, box, spec, opts.scale);
		rememberSize(root, box, waiting, root.userData.gsGenerated);
		parent.add(root);

		const rt = opts._rt || currentRt();
		const job = new AbortController();
		jobs.add(job);
		if (rt && Array.isArray(rt.disposers)) rt.disposers.push(() => job.abort());

		const finishFallback = (reason, message) => {
			if (job.signal.aborted || !root.parent) return { mesh: root, fallback: true, reason, cancelled: !root.parent, dimensions: root.userData.dimensions || null, scale: root.userData.gsGenerated?.scale ?? null };
			const standIn = primitive(THREE, reason);
			const fitted = fitToRealSize(THREE, standIn, spec, opts.scale);
			replaceContents(root, standIn);
			const sized = rememberSize(root, standIn, fitted, { prompt, provider, model, fallback: true, reason });
			if (message && ui) {
				const toast = ui().toast?.({ text: message, kind: reason === 'not_configured' ? 'warn' : 'info', duration: 3600 });
				if (!toast) ui().banner?.({ text: message });
			}
			return { mesh: root, fallback: true, reason, error: message || null, ...sized };
		};

		if (!enabled) return finishFallback('off', '');
		if (!prompt && !image) return finishFallback('error', 'A prompt or an image is required to generate a 3D asset.');

		const note = ui?.().toast?.({ text: `Generating “${prompt.slice(0, 42) || 'model'}”…`, duration: 0 });
		const progress = (value, status) => {
			const pct = Math.max(0, Math.min(100, Math.round(value || 0)));
			note?.setText?.(`${status === 'running' ? 'Generating' : 'Waiting'}… ${pct}%`);
			try { opts.onProgress?.({ progress: pct, status }); } catch { /* ignore */ }
		};

		try {
			const listed = await fetchImpl('/api/model-gen/providers').then((r) => r.json());
			if (job.signal.aborted) return { mesh: root, cancelled: true, fallback: true, reason: 'cancelled' };
			const info = (listed.providers || []).find((p) => p.id === provider);
			if (!info) return finishFallback('not_configured', `No 3D generator named ${provider} is installed.`);
			if (!info.configured) return finishFallback('not_configured', `${info.label} is not configured.`);

			const createdRes = await fetchImpl('/api/model-gen/tasks', {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({
					prompt, image, provider, model,
					opts: { ...(opts.opts || {}), autoSize: opts.autoSize !== false, targetMeters: spec.size, sizeAxis: spec.axis },
				}),
			});
			const created = await createdRes.json();
			if (!createdRes.ok) throw new Error(created.error || 'Could not start 3D generation.');

			const started = Date.now();
			let task = created;
			while (task.status !== 'success' && task.status !== 'failed' && task.status !== 'cancelled') {
				if (job.signal.aborted || !root.parent) {
					note?.remove?.();
					return { mesh: root.parent ? root : null, cancelled: true, fallback: true, reason: 'cancelled' };
				}
				if (Date.now() - started >= timeoutMs) throw new Error('Timed out waiting for the model generator.');
				await new Promise((resolve) => setTimeout(resolve, POLL_MS));
				const polled = await fetchImpl(`/api/model-gen/tasks/${encodeURIComponent(task.id)}`);
				task = await polled.json();
				if (!polled.ok) throw new Error(task.error || 'Could not read generation status.');
				progress(task.progress, task.status);
			}
			if (task.status !== 'success' || !task.glbUrl) throw new Error(task.error || '3D generation failed.');
			if (job.signal.aborted || !root.parent) {
				note?.remove?.();
				return { mesh: root.parent ? root : null, cancelled: true, fallback: true, reason: 'cancelled' };
			}
			const gltf = await new GLTFLoader().loadAsync(task.glbUrl);
			if (job.signal.aborted || !root.parent) {
				note?.remove?.();
				return { mesh: null, cancelled: true, fallback: true, reason: 'cancelled' };
			}
			const loaded = gltf.scene || gltf.scenes?.[0];
			if (!loaded) throw new Error('The GLB did not contain a scene.');
			loaded.name = root.name + 'Model';
			loaded.traverse?.((obj) => { if (obj.isMesh) { obj.castShadow = true; obj.receiveShadow = true; } });
			const fitted = fitToRealSize(THREE, loaded, spec, opts.scale);
			replaceContents(root, loaded);
			const sized = rememberSize(root, loaded, fitted, { prompt, provider, model: task.model || model, fallback: false, taskId: task.id });
			note?.remove?.();
			return { mesh: root, task, fallback: false, ...sized };
		} catch (err) {
			note?.remove?.();
			if (job.signal.aborted) return { mesh: root.parent ? root : null, cancelled: true, fallback: true, reason: 'cancelled' };
			return finishFallback('error', err.message || '3D generation failed.');
		} finally {
			jobs.delete(job);
		}
	}

	const api = {
		generate3D,
		readSettings: () => readModelGenSettings(),
		writeSettings: (next) => writeModelGenSettings(next),
		beginCapture(rt) { if (rt) captureStack.push(rt); },
		endCapture(rt) {
			const i = captureStack.lastIndexOf(rt);
			if (i >= 0) captureStack.splice(i, 1);
		},
		clear() {
			for (const job of jobs) job.abort();
			jobs.clear();
		},
		bind(rt) {
			return { generate3D: (opts = {}) => generate3D({ ...opts, _rt: rt }) };
		},
	};
	return api;
}

export async function initModelGenPanel({ onChange, fetchImpl = fetch } = {}) {
	const enabled = document.getElementById('dchat-model-gen-enabled');
	const providerSel = document.getElementById('dchat-model-gen-provider');
	const modelSel = document.getElementById('dchat-model-gen-model');
	const status = document.getElementById('dchat-model-gen-status');
	if (!enabled || !providerSel || !modelSel || !status) return;
	let providers = [];
	try {
		const data = await fetchImpl('/api/model-gen/providers').then((r) => r.json());
		providers = data.providers || [];
	} catch {
		providers = [];
	}
	const settings = readModelGenSettings();
	if (!providers.length) {
		providerSel.innerHTML = '<option value="">No generators</option>';
		modelSel.innerHTML = '<option value="">No models</option>';
		status.textContent = 'No 3D generators are installed on this server.';
		return;
	}
	providerSel.replaceChildren(...providers.map((p) => {
		const opt = document.createElement('option');
		opt.value = p.id;
		opt.textContent = p.label;
		return opt;
	}));
	if (!providers.some((p) => p.id === settings.provider)) settings.provider = providers[0].id;
	providerSel.value = settings.provider;

	function fillModels() {
		const provider = providers.find((p) => p.id === providerSel.value) || providers[0];
		const models = provider.models || [];
		modelSel.replaceChildren(...(models.length ? models : [{ id: '', label: 'Default' }]).map((m) => {
			const opt = document.createElement('option');
			opt.value = m.id;
			opt.textContent = m.note ? `${m.label} — ${m.note}` : m.label;
			return opt;
		}));
		const wanted = providerSel.value === settings.provider ? settings.model : '';
		const pick = models.some((m) => m.id === wanted) ? wanted : (provider.defaultModel || models[0]?.id || '');
		modelSel.value = pick;
		modelSel.disabled = models.length === 0;
	}
	function paintStatus() {
		const provider = providers.find((p) => p.id === providerSel.value);
		if (!enabled.checked) {
			status.textContent = 'Off. Scene code builds props from primitives.';
			return;
		}
		if (!provider?.configured) {
			status.textContent = `${provider?.label || 'This generator'} is not configured. Add its API key on the server.`;
			return;
		}
		status.textContent = `${provider.label} is ready.`;
	}
	function save() {
		const value = writeModelGenSettings({ enabled: enabled.checked, provider: providerSel.value, model: modelSel.value });
		settings.enabled = value.enabled;
		settings.provider = value.provider;
		settings.model = value.model;
		window.gsModelGenCatalog = providers.map((p) => ({
			id: p.id, label: p.label, configured: !!p.configured, defaultModel: p.defaultModel || '',
			models: (p.models || []).map((m) => ({ id: m.id, label: m.label, note: m.note || '' })),
		}));
		paintStatus();
		try { onChange?.(value); } catch { /* ignore */ }
	}
	enabled.checked = settings.enabled;
	fillModels();
	save();
	enabled.addEventListener('change', save);
	providerSel.addEventListener('change', () => { fillModels(); save(); });
	modelSel.addEventListener('change', save);
}
