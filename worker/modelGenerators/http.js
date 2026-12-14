// HTTP adapter for /api/model-gen/*. Returns a plain result the Worker and
// Express each turn into their own response. The API key never leaves the server.

import { createRateLimiter } from '../../site-source/sceneDescription.js';
import { builtinProviders } from './providers.js';
import { createModelGen } from './registry.js';

// New (uncached) generations only. A repeated prompt is served from the store
// and does not count. One isolate; a burst on one machine is still capped.
const newTaskLimit = createRateLimiter({ windowMs: 10 * 60 * 1000, max: 4 });

const CORS = {
	'access-control-allow-origin': '*',
	'access-control-allow-methods': 'GET, POST, OPTIONS',
	'access-control-allow-headers': 'content-type',
	'cache-control': 'no-store',
};

function jsonResult(body, status = 200) {
	return { status, headers: { ...CORS, 'content-type': 'application/json; charset=utf-8' }, json: body };
}

export async function handleModelGenRequest({ method, path, body, origin, env, fetchImpl, providers, store, clientIp } = {}) {
	const verb = String(method || 'GET').toUpperCase();
	const clean = String(path || '/').replace(/\/+$/, '') || '/';
	if (verb === 'OPTIONS') return jsonResult({ ok: true }, 204);
	const api = createModelGen({
		env: env || {},
		fetchImpl: fetchImpl || fetch,
		providers: providers || builtinProviders(),
		origin: origin || '',
		store,
		allowNewTask: () => newTaskLimit(clientIp || 'unknown'),
	});

	if (verb === 'GET' && clean === '/api/model-gen/providers') {
		return jsonResult(api.listProviders());
	}
	if (verb === 'POST' && clean === '/api/model-gen/tasks') {
		if (body == null || typeof body !== 'object') return jsonResult({ error: 'Invalid JSON' }, 400);
		const created = await api.createTask(body);
		if (created.error) return jsonResult({ error: created.error, code: created.code || null, provider: created.provider || null }, created.status || 400);
		return jsonResult(created.task, 201);
	}
	const taskMatch = clean.match(/^\/api\/model-gen\/tasks\/([A-Za-z0-9_-]+)$/);
	if (verb === 'GET' && taskMatch) {
		const got = await api.getTask(taskMatch[1]);
		if (got.error) return jsonResult({ error: got.error }, got.status || 404);
		return jsonResult(got.task);
	}
	const fileMatch = clean.match(/^\/api\/model-gen\/files\/([A-Za-z0-9_-]+)$/);
	if (verb === 'GET' && fileMatch) {
		const got = await api.getFile(fileMatch[1]);
		if (got.error) return jsonResult({ error: got.error }, got.status || 404);
		return {
			status: 200,
			headers: {
				...CORS,
				'content-type': got.file.contentType || 'model/gltf-binary',
				'cache-control': 'public, max-age=86400',
			},
			bytes: got.file.bytes,
		};
	}
	return jsonResult({ error: 'Not found' }, 404);
}
