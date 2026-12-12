// Scene API for the Tripo AI dependency. GS.tripo.textTo3D / imageTo3D call
// /api/model-gen on this site. The API key stays on the server. Results are
// remembered here and on the server, so the same prompt does not start
// another Tripo job.

const POLL_MS = 1500;
const TIMEOUT_MS = 5 * 60 * 1000;

function cacheKey(kind, input, model) {
	return JSON.stringify({
		kind,
		input: String(input || '').trim(),
		model: String(model || '').trim(),
	});
}

function safeOpts(opts) {
	if (!opts || typeof opts !== 'object') return undefined;
	const extra = { ...opts };
	delete extra.apiKey;
	delete extra.api_key;
	delete extra.key;
	delete extra.token;
	delete extra.authorization;
	return extra;
}

export function createTripoApi({
	fetchImpl = globalThis.fetch,
	loadGltf,
	isEnabled = () => true,
	sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
	now = () => Date.now(),
	timeoutMs = TIMEOUT_MS,
	pollMs = POLL_MS,
} = {}) {
	const memory = new Map();
	const inflight = new Map();

	function decorate(object, entry, cached) {
		if (!object || typeof object !== 'object') return object;
		const userData = { ...(object.userData || {}) };
		userData.glbUrl = entry.url;
		userData.tripo = {
			url: entry.url,
			taskId: entry.taskId || null,
			model: entry.model || null,
			prompt: entry.prompt || '',
			cached: !!cached,
			kind: entry.kind || 'generate',
			rigType: entry.rigType || null,
			animation: entry.animation || null,
			riggable: typeof entry.riggable === 'boolean' ? entry.riggable : null,
		};
		object.userData = userData;
		if (!object.name) object.name = 'tripoModel';
		return object;
	}

	function copyOf(entry, opts, cached) {
		if (opts.urlOnly) return entry.url;
		const source = entry.object;
		if (!source) throw new Error('The model did not load.');
		const object = typeof source.clone === 'function' ? source.clone(true) : source;
		if (Array.isArray(source.animations)) {
			object.animations = source.animations.map((clip) => (typeof clip.clone === 'function' ? clip.clone() : clip));
		}
		const clipName = opts.clipName || entry.clipName;
		if (clipName && object.animations?.length === 1 && object.animations[0]) object.animations[0].name = clipName;
		if (opts.name) object.name = String(opts.name).slice(0, 64);
		return decorate(object, entry, cached);
	}

	function note(opts, progress, status, cached) {
		try { opts.onProgress?.({ progress, status, cached: !!cached }); } catch { /* a scene callback must not abort the job */ }
	}

	async function readJson(res) {
		try { return await res.json(); } catch { return {}; }
	}

	async function poll(task, opts) {
		const started = now();
		let current = task;
		while (current.status !== 'success' && current.status !== 'failed' && current.status !== 'cancelled') {
			if (now() - started >= timeoutMs) throw new Error('Timed out waiting for Tripo.');
			await sleep(pollMs);
			const res = await fetchImpl('/api/model-gen/tasks/' + encodeURIComponent(current.id));
			const body = await readJson(res);
			if (!res.ok) throw new Error(body.error || 'Could not read Tripo status.');
			current = body;
			note(opts, Number(current.progress) || 0, current.status || 'running', current.cached);
		}
		if (current.status === 'failed' || current.status === 'cancelled') throw new Error(current.error || 'Tripo generation failed.');
		if (current.status === 'success' && (current.glbUrl || current.noFile || typeof current.riggable === 'boolean')) return current;
		if (current.status === 'success') throw new Error(current.error || 'Tripo did not return a model.');
	}

	async function run(kind, input, opts = {}) {
		if (!isEnabled()) {
			const err = new Error('Tripo AI is off. Turn it on in the Dependencies tab.');
			err.code = 'disabled';
			throw err;
		}
		const prompt = kind === 'text' ? String(input || '').trim() : '';
		const image = kind === 'image' ? String(input || '').trim() : '';
		if (kind === 'text' && !prompt) throw new Error('A prompt is required.');
		if (kind === 'image' && !image) throw new Error('An image URL is required.');
		if (kind === 'image' && !/^https?:\/\//i.test(image) && !/^data:image\//i.test(image)) {
			throw new Error('imageTo3D expects an https image URL or a data URL.');
		}
		const model = typeof opts.model === 'string' ? opts.model.trim() : '';
		const key = cacheKey(kind, kind === 'text' ? prompt : image, model);
		const remembered = opts.cache === false ? null : memory.get(key);
		if (remembered && (opts.urlOnly || remembered.object)) {
			note(opts, 100, 'success', true);
			return copyOf(remembered, opts, true);
		}
		if (remembered && remembered.url && !opts.urlOnly && !remembered.object) {
			if (typeof loadGltf !== 'function') throw new Error('No GLB loader is available.');
			remembered.object = await loadGltf(remembered.url);
			note(opts, 100, 'success', true);
			return copyOf(remembered, opts, true);
		}
		if (inflight.has(key)) {
			const pending = await inflight.get(key);
			return copyOf(pending.entry, opts, true);
		}

		const job = (async () => {
			const res = await fetchImpl('/api/model-gen/tasks', {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({
					provider: 'tripo',
					prompt,
					image,
					model,
					opts: safeOpts(opts.opts),
				}),
			});
			const created = await readJson(res);
			if (res.status === 429 || created.code === 'rate_limited') {
				const err = new Error(created.error || 'Too many Tripo generations. Wait a few minutes and try again.');
				err.code = 'rate_limited';
				throw err;
			}
			if (!res.ok) throw new Error(created.error || 'Could not start Tripo generation.');
			note(opts, Number(created.progress) || 0, created.status || 'queued', created.cached);
			const task = created.status === 'success' && created.glbUrl ? created : await poll(created, opts);
			const entry = {
				url: task.glbUrl,
				taskId: task.id,
				model: task.model || model,
				prompt,
				kind: 'generate',
				object: null,
			};
			if (!opts.urlOnly) {
				if (typeof loadGltf !== 'function') throw new Error('No GLB loader is available.');
				entry.object = await loadGltf(task.glbUrl);
				if (!entry.object) throw new Error('The GLB did not contain a scene.');
			}
			memory.set(key, entry);
			return { entry, cached: !!task.cached };
		})();
		inflight.set(key, job);
		try {
			const done = await job;
			return copyOf(done.entry, opts, done.cached);
		} finally {
			inflight.delete(key);
		}
	}

	function taskIdOf(value) {
		if (typeof value === 'string' && value.trim()) return value.trim();
		const id = value?.userData?.tripo?.taskId || value?.taskId;
		if (!id) throw new Error('Pass a model from GS.tripo, or its task id.');
		return String(id);
	}

	function clipName(animation) {
		const parts = String(animation || '').split(':').filter(Boolean);
		return parts[parts.length - 1] || '';
	}

	async function postTask(body, opts) {
		const res = await fetchImpl('/api/model-gen/tasks', {
			method: 'POST',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify(body),
		});
		const created = await readJson(res);
		if (res.status === 429 || created.code === 'rate_limited') {
			const err = new Error(created.error || 'Too many Tripo generations. Wait a few minutes and try again.');
			err.code = 'rate_limited';
			throw err;
		}
		if (!res.ok) throw new Error(created.error || 'Could not start the Tripo task.');
		note(opts, Number(created.progress) || 0, created.status || 'queued', created.cached);
		if (created.status === 'success' && (created.glbUrl || created.noFile || typeof created.riggable === 'boolean')) return created;
		return poll(created, opts);
	}

	async function followOn(kind, source, fields, opts) {
		if (!isEnabled()) {
			const err = new Error('Tripo AI is off. Turn it on in the Dependencies tab.');
			err.code = 'disabled';
			throw err;
		}
		const sourceTaskId = taskIdOf(source);
		const key = cacheKey(kind, JSON.stringify({ sourceTaskId, ...fields }), '');
		const remembered = opts.cache === false ? null : memory.get(key);
		if (remembered && (opts.urlOnly || remembered.object || remembered.noFile)) {
			note(opts, 100, 'success', true);
			if (remembered.noFile) return remembered.result;
			return copyOf(remembered, { ...opts, clipName: remembered.clipName }, true);
		}
		if (inflight.has(key)) {
			const pending = await inflight.get(key);
			if (pending.noFile) return pending.result;
			return copyOf(pending.entry, { ...opts, clipName: pending.entry.clipName }, true);
		}
		const job = (async () => {
			const task = await postTask({
				provider: 'tripo',
				kind,
				sourceTaskId,
				opts: safeOpts(fields),
			}, opts);
			if (task.noFile || typeof task.riggable === 'boolean') {
				const result = {
					taskId: task.id,
					riggable: task.riggable,
					rigType: task.rigType || null,
					cached: !!task.cached,
				};
				const entry = { noFile: true, result, taskId: task.id };
				memory.set(key, entry);
				return { noFile: true, result };
			}
			if (!task.glbUrl) throw new Error(task.error || 'Tripo did not return a model.');
			if (typeof loadGltf !== 'function') throw new Error('No GLB loader is available.');
			const object = await loadGltf(task.glbUrl);
			if (!object) throw new Error('The GLB did not contain a scene.');
			const entry = {
				url: task.glbUrl,
				taskId: task.id,
				model: task.model || null,
				prompt: '',
				kind,
				rigType: task.rigType || fields.rigType || null,
				animation: fields.animation || null,
				clipName: clipName(fields.animation),
				object,
			};
			memory.set(key, entry);
			return { entry, cached: !!task.cached };
		})();
		inflight.set(key, job);
		try {
			const done = await job;
			if (done.noFile) return done.result;
			return copyOf(done.entry, { ...opts, clipName: done.entry.clipName }, done.cached);
		} finally {
			inflight.delete(key);
		}
	}

	async function rig(modelOrTaskId, opts = {}) {
		let rigType = typeof opts.rigType === 'string' ? opts.rigType.trim() : '';
		if (opts.check !== false) {
			const check = await followOn('rig-check', modelOrTaskId, {}, opts);
			if (check.riggable === false) throw new Error('Tripo cannot rig this model.');
			if (!rigType && check.rigType) rigType = check.rigType;
		}
		return followOn('rig', modelOrTaskId, {
			rigType,
			spec: opts.spec,
			rigModel: opts.rigModel,
		}, opts);
	}

	function animate(rigged, animationName, opts = {}) {
		const animation = typeof animationName === 'string' ? animationName : opts.animation;
		return followOn('animate', rigged, {
			animation,
			rigType: opts.rigType || rigged?.userData?.tripo?.rigType,
			inPlace: opts.inPlace,
		}, opts);
	}

	async function withRig(model, opts) {
		if (opts.rig !== true && !opts.animation) return model;
		const rigOpts = { ...opts, urlOnly: false };
		const rigged = await rig(model, rigOpts);
		const final = opts.animation ? await animate(rigged, opts.animation, rigOpts) : rigged;
		return opts.urlOnly ? final.userData.glbUrl : final;
	}

	return {
		textTo3D(prompt, opts = {}) {
			const character = opts.rig === true || !!opts.animation;
			return run('text', prompt, character ? { ...opts, urlOnly: false } : opts).then((model) => withRig(model, opts));
		},
		imageTo3D(url, opts = {}) {
			const character = opts.rig === true || !!opts.animation;
			return run('image', url, character ? { ...opts, urlOnly: false } : opts).then((model) => withRig(model, opts));
		},
		rig,
		animate,
		check(modelOrTaskId, opts) { return followOn('rig-check', modelOrTaskId, {}, opts || {}); },
		clearCache() { memory.clear(); },
	};
}

export function installTripo({ loadGltf, isEnabled } = {}) {
	if (typeof window === 'undefined') return null;
	const api = createTripoApi({
		loadGltf,
		isEnabled: isEnabled || (() => !!window.GS_DEPS?.isEnabled?.('tripo')),
	});
	window.GS = window.GS || {};
	window.GS.tripo = api;
	window.__gsProvideDep = window.__gsProvideDep || {};
	window.__gsProvideDep.tripo = () => api;
	return api;
}
