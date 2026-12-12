// Shared 3D model-generator registry. Used by the Cloudflare Worker and by
// site-source/server.js. Provider modules implement one shape:
//
//   {
//     id, label,
//     capabilities: { textTo3D: boolean, imageTo3D: boolean },
//     configured(env) => boolean,          // key present; never return the key
//     createTask({ prompt, image, opts }, { env, fetch }) => Promise<{ providerTaskId }>,
//     getTask(providerTaskId, { env, fetch }) => Promise<{
//       status: 'queued'|'running'|'success'|'failed'|'cancelled',
//       progress: number,                  // 0..100
//       glbUrl?: string,                   // upstream download URL
//       previewUrl?: string,
//       error?: string
//     }>
//   }
//
// Keys stay on `env` (Worker secrets). This module never puts them in a
// response. GLB bytes are cached in the store (KV when SCENES is bound, else
// memory) and served from /api/model-gen/files/:id so short-lived provider
// URLs and CORS do not leak into the scene.

const FILE_LIMIT = 20 * 1024 * 1024;
const PROMPT_LIMIT = 1024;

export function createMemoryStore() {
	const tasks = new Map();
	const files = new Map();
	const cache = new Map();
	return {
		async getTask(id) { return tasks.has(id) ? structuredClone(tasks.get(id)) : null; },
		async putTask(task) { tasks.set(task.id, structuredClone(task)); },
		async getFile(id) { return files.get(id) || null; },
		async putFile(id, bytes, contentType) { files.set(id, { bytes, contentType }); },
		async getCache(key) { return cache.get(key) || null; },
		async putCache(key, taskId) { cache.set(key, taskId); },
	};
}

export function createKvStore(kv) {
	const memory = createMemoryStore();
	return {
		async getTask(id) {
			const hit = await memory.getTask(id);
			if (hit) return hit;
			const raw = await kv.get(`mg-task:${id}`, 'json');
			if (raw) await memory.putTask(raw);
			return raw || null;
		},
		async putTask(task) {
			await memory.putTask(task);
			await kv.put(`mg-task:${task.id}`, JSON.stringify(task));
		},
		async getFile(id) {
			const hit = await memory.getFile(id);
			if (hit) return hit;
			const got = await kv.getWithMetadata(`mg-file:${id}`, 'arrayBuffer');
			if (!got || !got.value) return null;
			const file = { bytes: got.value, contentType: got.metadata?.contentType || 'model/gltf-binary' };
			await memory.putFile(id, file.bytes, file.contentType);
			return file;
		},
		async putFile(id, bytes, contentType) {
			await memory.putFile(id, bytes, contentType);
			await kv.put(`mg-file:${id}`, bytes, { metadata: { contentType } });
		},
		async getCache(key) {
			const hit = await memory.getCache(key);
			if (hit) return hit;
			const raw = await kv.get(`mg-cache:${key}`);
			if (raw) await memory.putCache(key, raw);
			return raw || null;
		},
		async putCache(key, taskId) {
			await memory.putCache(key, taskId);
			await kv.put(`mg-cache:${key}`, taskId);
		},
	};
}

function scrubSecrets(message, env) {
	let text = String(message || '').slice(0, 400);
	if (env && typeof env === 'object') {
		for (const value of Object.values(env)) {
			if (typeof value === 'string' && value.length >= 8) text = text.split(value).join('***');
		}
	}
	return text.replace(/Bearer\s+\S+/gi, 'Bearer ***');
}

function newId() {
	const bytes = new Uint8Array(8);
	crypto.getRandomValues(bytes);
	return 'mg_' + [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export async function cacheKey(provider, prompt, image, model) {
	const text = `${provider}\n${model || ''}\n${prompt || ''}\n${image ? String(image) : ''}`;
	const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
	return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

function publicTask(task, origin) {
	const ready = task.status === 'success' && task.fileReady;
	return {
		id: task.id,
		provider: task.provider,
		kind: task.kind || 'generate',
		status: task.status,
		progress: task.progress || 0,
		prompt: task.prompt || '',
		model: task.model || null,
		glbUrl: ready ? `${origin}/api/model-gen/files/${task.id}` : null,
		previewUrl: task.previewUrl || null,
		error: task.error || null,
		cached: !!task.cached,
		noFile: !!task.noFile,
		riggable: typeof task.riggable === 'boolean' ? task.riggable : null,
		rigType: task.rigType || null,
		animation: task.animation || null,
	};
}

function taskSucceeded(task) {
	return task && task.status === 'success' && (task.fileReady || task.noFile);
}

async function cacheUpstreamGlb(store, task, fetchImpl) {
	if (!task.remoteGlbUrl || task.fileReady) return task;
	const res = await fetchImpl(task.remoteGlbUrl);
	if (!res.ok) {
		task.status = 'failed';
		task.error = `Could not download the model (${res.status}).`;
		return task;
	}
	const len = Number(res.headers.get('content-length') || 0);
	if (len > FILE_LIMIT) {
		task.error = 'Model is larger than 20 MB and was not cached.';
		task.status = 'failed';
		return task;
	}
	const bytes = await res.arrayBuffer();
	if (bytes.byteLength > FILE_LIMIT) {
		task.status = 'failed';
		task.error = 'Model is larger than 20 MB and was not cached.';
		return task;
	}
	await store.putFile(task.id, bytes, 'model/gltf-binary');
	task.fileReady = true;
	task.remoteGlbUrl = '';
	return task;
}

let sharedMemory = null;

export function createModelGen({ env = {}, fetchImpl = fetch, store, providers = [], origin = '', allowNewTask } = {}) {
	const list = providers.filter(Boolean);
	if (!store) {
		if (env.SCENES) store = createKvStore(env.SCENES);
		else store = sharedMemory || (sharedMemory = createMemoryStore());
	}

	function providerById(id) {
		return list.find((p) => p.id === id) || null;
	}

	function describeModels(provider) {
		const models = Array.isArray(provider.models) ? provider.models : [];
		const fallback = provider.defaultModel || models.find((m) => m.default)?.id || models[0]?.id || null;
		return {
			defaultModel: fallback,
			models: models.map((m) => ({
				id: m.id,
				label: m.label || m.id,
				note: m.note || '',
				default: m.id === fallback,
				capabilities: m.capabilities || undefined,
			})),
		};
	}

	function resolveModel(provider, requested) {
		const described = describeModels(provider);
		const id = typeof requested === 'string' && requested.trim() ? requested.trim() : described.defaultModel;
		if (!id) return { id: null };
		if (described.models.length && !described.models.some((m) => m.id === id)) {
			return { error: `Unknown model "${id}" for ${provider.label}.`, status: 400 };
		}
		return { id };
	}

	function listProviders() {
		return {
			providers: list.map((p) => {
				const models = describeModels(p);
				return {
					id: p.id,
					label: p.label,
					capabilities: { textTo3D: !!p.capabilities?.textTo3D, imageTo3D: !!p.capabilities?.imageTo3D },
					configured: !!p.configured?.(env),
					defaultModel: models.defaultModel,
					models: models.models,
				};
			}),
		};
	}

	async function createTask(input = {}) {
		const providerId = String(input.provider || list[0]?.id || '').trim();
		const provider = providerById(providerId);
		if (!provider) return { error: `Unknown model generator "${providerId}".`, status: 404 };
		if (!provider.configured?.(env)) {
			return { error: `${provider.label} is not configured.`, status: 400, code: 'not_configured', provider: provider.id };
		}
		const kind = String(input.kind || 'generate').trim();
		if (kind === 'rig-check' || kind === 'rig' || kind === 'animate') {
			return createFollowOn(input, provider, kind);
		}
		const prompt = typeof input.prompt === 'string' ? input.prompt.trim() : '';
		const image = typeof input.image === 'string' ? input.image.trim() : '';
		if (!prompt && !image) return { error: 'A prompt or an image is required.', status: 400 };
		if (prompt.length > PROMPT_LIMIT) return { error: `Prompt is too long (max ${PROMPT_LIMIT} characters).`, status: 400 };
		if (image && !provider.capabilities?.imageTo3D) return { error: `${provider.label} does not accept images.`, status: 400 };
		if (!image && !provider.capabilities?.textTo3D) return { error: `${provider.label} does not accept text prompts.`, status: 400 };
		if (image.startsWith('data:') && image.length > 12_000_000) return { error: 'Image is too large.', status: 400 };
		const resolved = resolveModel(provider, input.model || input.opts?.model);
		if (resolved.error) return { error: resolved.error, status: resolved.status || 400 };
		const model = resolved.id;

		const key = await cacheKey(provider.id, prompt, image, model);
		const cachedId = await store.getCache(key);
		if (cachedId) {
			const cached = await store.getTask(cachedId);
			if (taskSucceeded(cached)) {
				return { task: publicTask({ ...cached, cached: true }, origin) };
			}
		}

		if (typeof allowNewTask === 'function' && allowNewTask() === false) {
			return { error: 'Too many new 3D generations. Wait a few minutes and try again.', status: 429, code: 'rate_limited' };
		}

		let created;
		try {
			created = await provider.createTask({ prompt, image, model, opts: { ...(input.opts || {}), model } }, { env, fetch: fetchImpl });
		} catch (err) {
			return { error: scrubSecrets(err.message || 'The model generator rejected the request.', env), status: 502 };
		}
		const task = {
			id: newId(),
			provider: provider.id,
			providerTaskId: created.providerTaskId,
			model,
			prompt,
			hasImage: !!image,
			cacheKey: key,
			status: 'queued',
			progress: 0,
			error: null,
			previewUrl: null,
			remoteGlbUrl: '',
			fileReady: false,
			createdAt: Date.now(),
		};
		await store.putTask(task);
		return { task: publicTask(task, origin) };
	}

	async function getTask(id) {
		const task = await store.getTask(id);
		if (!task) return { error: 'Task not found.', status: 404 };
		if (task.status === 'success' || task.status === 'failed' || task.status === 'cancelled') {
			return { task: publicTask(task, origin) };
		}
		const provider = providerById(task.provider);
		if (!provider) {
			task.status = 'failed';
			task.error = 'Generator is no longer registered.';
			await store.putTask(task);
			return { task: publicTask(task, origin) };
		}
		let remote;
		try {
			remote = await provider.getTask(task.providerTaskId, { env, fetch: fetchImpl });
		} catch (err) {
			return { error: err.message || 'Could not read the generator task.', status: 502 };
		}
		task.status = remote.status || task.status;
		task.progress = Number.isFinite(remote.progress) ? Math.max(0, Math.min(100, remote.progress)) : task.progress;
		task.error = remote.error ? scrubSecrets(remote.error, env) : null;
		task.previewUrl = remote.previewUrl || task.previewUrl;
		if (remote.noFile) task.noFile = true;
		if (typeof remote.riggable === 'boolean') task.riggable = remote.riggable;
		if (remote.rigType) task.rigType = remote.rigType;
		if (remote.glbUrl) task.remoteGlbUrl = remote.glbUrl;
		if (task.status === 'success' && task.remoteGlbUrl) await cacheUpstreamGlb(store, task, fetchImpl);
		if (task.status === 'success' && !task.fileReady && !task.noFile) {
			task.status = 'failed';
			task.error = task.error || 'Tripo did not return a model.';
		}
		if (taskSucceeded(task) && task.cacheKey) await store.putCache(task.cacheKey, task.id);
		await store.putTask(task);
		return { task: publicTask(task, origin) };
	}

	async function getFile(id) {
		const file = await store.getFile(id);
		if (!file) return { error: 'Model file not found.', status: 404 };
		return { file };
	}

	async function createFollowOn(input, provider, kind) {
		const sourceId = String(input.sourceTaskId || '').trim();
		if (!/^mg_[a-f0-9]+$/i.test(sourceId)) return { error: 'Rigging needs a model from GS.tripo.', status: 400 };
		const source = await store.getTask(sourceId);
		if (!source || source.provider !== provider.id || !source.providerTaskId) {
			return { error: 'That Tripo model is not on this server.', status: 404 };
		}
		const opts = input.opts && typeof input.opts === 'object' ? input.opts : {};
		const rigType = typeof opts.rigType === 'string' ? opts.rigType.trim() : '';
		const spec = typeof opts.spec === 'string' ? opts.spec.trim() : '';
		const rigModel = typeof opts.rigModel === 'string' ? opts.rigModel.trim() : '';
		const animation = typeof opts.animation === 'string' ? opts.animation.trim() : '';
		const inPlace = opts.inPlace !== false;
		if (kind === 'animate' && !animation) return { error: 'An animation name is required.', status: 400 };
		const key = await cacheKey(provider.id, [kind, source.providerTaskId, rigType, spec, rigModel, animation, inPlace ? '1' : '0'].join('\n'), '', kind);
		const cachedId = await store.getCache(key);
		if (cachedId) {
			const cached = await store.getTask(cachedId);
			if (taskSucceeded(cached)) return { task: publicTask({ ...cached, cached: true }, origin) };
		}
		if (kind !== 'rig-check' && typeof allowNewTask === 'function' && allowNewTask() === false) {
			return { error: 'Too many new 3D generations. Wait a few minutes and try again.', status: 429, code: 'rate_limited' };
		}
		let created;
		try {
			created = await provider.createTask({
				prompt: '',
				image: '',
				model: rigModel,
				opts: { kind, input: source.providerTaskId, rigType, spec, rigModel, animation, inPlace },
			}, { env, fetch: fetchImpl });
		} catch (err) {
			return { error: scrubSecrets(err.message || 'The model generator rejected the request.', env), status: 502 };
		}
		const task = {
			id: newId(),
			provider: provider.id,
			providerTaskId: created.providerTaskId,
			kind,
			model: rigModel || null,
			prompt: kind === 'animate' ? animation : (source.prompt || ''),
			hasImage: false,
			cacheKey: key,
			sourceId,
			rigType: rigType || null,
			animation: kind === 'animate' ? animation : null,
			noFile: kind === 'rig-check',
			status: 'queued',
			progress: 0,
			error: null,
			previewUrl: null,
			remoteGlbUrl: '',
			fileReady: false,
			createdAt: Date.now(),
		};
		await store.putTask(task);
		return { task: publicTask(task, origin) };
	}

	return { listProviders, createTask, getTask, getFile, store };
}

/** Poll until the task is terminal or `timeoutMs` elapses. `sleep` is injectable for tests. */
export async function waitForTask(api, id, { timeoutMs = 300000, intervalMs = 1500, sleep = (ms) => new Promise((r) => setTimeout(r, ms)), shouldStop = () => false } = {}) {
	const start = Date.now();
	let latest = null;
	while (true) {
		const result = await api.getTask(id);
		if (result.error && !result.task) return { status: 'failed', error: result.error, id };
		latest = result.task;
		if (latest.status === 'success' || latest.status === 'failed' || latest.status === 'cancelled') return latest;
		if (shouldStop()) return { ...latest, status: 'cancelled', error: 'Cancelled.' };
		if (Date.now() - start >= timeoutMs) return { ...latest, status: 'failed', error: 'Timed out waiting for the model generator.' };
		await sleep(intervalMs);
	}
}
