// Desktop helper for generated 3D assets. Scene code calls
// `core.assets.generate3D({ prompt, provider?, model?, image?, position, scale, onProgress })`
// (also `gs.assets` inside a vr-exec block). The editor toggle lives in
// localStorage. When it is off, or the selected provider has no key, this
// adds a primitive instead of calling the generator.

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

function applyPose(root, opts) {
	const p = opts.position;
	if (Array.isArray(p)) root.position.set(p[0] || 0, p[1] || 0, p[2] || 0);
	else if (p && typeof p.x === 'number') root.position.set(p.x, p.y || 0, p.z || 0);
	const s = opts.scale;
	if (typeof s === 'number') root.scale.setScalar(s);
	else if (Array.isArray(s)) root.scale.set(s[0] || 1, s[1] || 1, s[2] || 1);
	else if (s && typeof s.x === 'number') root.scale.set(s.x, s.y || 1, s.z || 1);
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
		root.userData.gsGenerated = { prompt, provider, model, fallback: !enabled };
		applyPose(root, opts);
		const box = placeholder(THREE);
		box.name = root.name + 'Placeholder';
		root.add(box);
		parent.add(root);

		const rt = opts._rt || currentRt();
		const job = new AbortController();
		jobs.add(job);
		if (rt && Array.isArray(rt.disposers)) rt.disposers.push(() => job.abort());

		const finishFallback = (reason, message) => {
			if (job.signal.aborted || !root.parent) return { mesh: root, fallback: true, reason, cancelled: !root.parent };
			replaceContents(root, primitive(THREE, reason));
			root.userData.gsGenerated = { prompt, provider, model, fallback: true, reason };
			if (message && ui) {
				const toast = ui().toast?.({ text: message, kind: reason === 'not_configured' ? 'warn' : 'info', duration: 3600 });
				if (!toast) ui().banner?.({ text: message });
			}
			return { mesh: root, fallback: true, reason, error: message || null };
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
				body: JSON.stringify({ prompt, image, provider, model, opts: opts.opts || {} }),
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
			replaceContents(root, loaded);
			root.userData.gsGenerated = { prompt, provider, model: task.model || model, fallback: false, taskId: task.id };
			note?.remove?.();
			return { mesh: root, task, fallback: false };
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
