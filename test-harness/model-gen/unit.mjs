// Model generators: mocked Tripo (create, poll, success, failure, timeout, model id)
// and the agent session route (toggle on/off, model passed through).
//   node test-harness/model-gen/unit.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { builtinProviders } from '../../worker/modelGenerators/providers.js';
import { createMemoryStore, createModelGen, waitForTask } from '../../worker/modelGenerators/registry.js';
import { TRIPO_MODELS } from '../../worker/modelGenerators/tripo.js';
import { createAgentHub } from '../../site-source/agentHub.js';
import { handleAgentHttp } from '../../site-source/agentApi.js';

const OFFICIAL = ['v3.1-20260211', 'v3.0-20250812', 'P2-20260801', 'P1-20260311'];

function jsonResponse(body, status = 200) {
	return {
		ok: status < 400,
		status,
		headers: { get: () => null },
		text: async () => JSON.stringify(body),
		json: async () => body,
		arrayBuffer: async () => new ArrayBuffer(0),
	};
}

function glbResponse(bytes) {
	return {
		ok: true,
		status: 200,
		headers: { get: (name) => name === 'content-length' ? String(bytes.byteLength) : null },
		arrayBuffer: async () => bytes,
		text: async () => '',
	};
}

function mockTripo({ mode = 'success', glb = new Uint8Array([1, 2, 3, 4]).buffer } = {}) {
	const calls = [];
	let polls = 0;
	const fetchImpl = async (url, opts = {}) => {
		calls.push({ url, body: opts.body ? JSON.parse(opts.body) : null, auth: opts.headers?.Authorization || opts.headers?.authorization || '' });
		if (String(url).endsWith('/generation/text-to-model') || String(url).endsWith('/generation/image-to-model')) {
			return jsonResponse({ code: 0, data: { task_id: 'tripo-task-1' } });
		}
		if (String(url).includes('/tasks/')) {
			polls += 1;
			if (mode === 'fail') return jsonResponse({ code: 0, data: { task_id: 'tripo-task-1', status: 'failed', progress: 12, error_message: 'rejected' } });
			if (mode === 'slow' || polls < 2) return jsonResponse({ code: 0, data: { task_id: 'tripo-task-1', status: 'running', progress: 40 } });
			return jsonResponse({ code: 0, data: { task_id: 'tripo-task-1', status: 'success', progress: 100, output: { model_url: 'https://cdn.example/model.glb', rendered_image_url: 'https://cdn.example/preview.png' } } });
		}
		if (url === 'https://cdn.example/model.glb') return glbResponse(glb);
		return jsonResponse({ message: 'missing' }, 404);
	};
	return { fetchImpl, calls };
}

function api(mock) {
	return createModelGen({
		env: { TRIPO_API_KEY: 'secret-key' },
		fetchImpl: mock.fetchImpl,
		providers: builtinProviders(),
		origin: 'https://gs.test',
		store: createMemoryStore(),
	});
}

test('providers publish the live Tripo model list and a default', () => {
	const tripo = builtinProviders().find((p) => p.id === 'tripo');
	assert.deepEqual(TRIPO_MODELS.map((m) => m.id), OFFICIAL);
	assert.equal(tripo.defaultModel, 'v3.1-20260211');
	assert.equal(tripo.models.find((m) => m.default).id, 'v3.1-20260211');
	const listed = api(mockTripo()).listProviders().providers.find((p) => p.id === 'tripo');
	assert.deepEqual(listed.models.map((m) => m.id), OFFICIAL);
	assert.equal(listed.configured, true);
	assert.equal(listed.models.find((m) => m.id === 'P1-20260311').note.includes('Low-poly'), true);
});

test('create sends the requested model and the default when omitted', async () => {
	const mock = mockTripo();
	const gen = api(mock);
	const picked = await gen.createTask({ prompt: 'a chest', provider: 'tripo', model: 'P1-20260311' });
	assert.equal(picked.task.model, 'P1-20260311');
	assert.equal(picked.task.status, 'queued');
	assert.equal(mock.calls[0].body.model, 'P1-20260311');
	assert.equal(mock.calls[0].body.face_limit <= 20000, true);
	assert.equal(mock.calls[0].auth.includes('secret-key'), true);
	assert.equal(JSON.stringify(picked).includes('secret-key'), false);

	const again = api(mockTripo());
	const def = await again.createTask({ prompt: 'a rock', provider: 'tripo' });
	assert.equal(def.task.model, 'v3.1-20260211');
});

test('a target size is sent as a Tripo prompt hint and auto_size', async () => {
	const mock = mockTripo();
	const gen = api(mock);
	await gen.createTask({ prompt: 'a wooden chair', provider: 'tripo', opts: { targetMeters: 0.9, sizeAxis: 'height' } });
	assert.match(mock.calls[0].body.prompt, /Intended size: 0\.9 meters tall/);
	assert.equal(mock.calls[0].body.auto_size, true);
	assert.equal(mock.calls[0].body.targetMeters, undefined);
});

test('unknown model is rejected before Tripo is called', async () => {
	const mock = mockTripo();
	const gen = api(mock);
	const bad = await gen.createTask({ prompt: 'a chest', provider: 'tripo', model: 'v2.5-20250123' });
	assert.equal(bad.status, 400);
	assert.equal(mock.calls.length, 0);
});

test('poll succeeds, fails, and times out', async () => {
	const ok = api(mockTripo({ mode: 'success' }));
	const created = await ok.createTask({ prompt: 'a lamp', provider: 'tripo', model: 'v3.0-20250812' });
	const done = await waitForTask(ok, created.task.id, { intervalMs: 1, timeoutMs: 5000, sleep: async () => {} });
	assert.equal(done.status, 'success');
	assert.equal(done.model, 'v3.0-20250812');
	assert.match(done.glbUrl, /\/api\/model-gen\/files\//);
	const file = await ok.getFile(created.task.id);
	assert.equal(file.file.bytes.byteLength, 4);

	const bad = api(mockTripo({ mode: 'fail' }));
	const failedTask = await bad.createTask({ prompt: 'a lamp', provider: 'tripo' });
	const failed = await waitForTask(bad, failedTask.task.id, { intervalMs: 1, timeoutMs: 5000, sleep: async () => {} });
	assert.equal(failed.status, 'failed');
	assert.match(failed.error, /rejected/);

	const slow = api(mockTripo({ mode: 'slow' }));
	const pending = await slow.createTask({ prompt: 'a lamp', provider: 'tripo' });
	const timed = await waitForTask(slow, pending.task.id, { intervalMs: 5, timeoutMs: 12, sleep: (ms) => new Promise((r) => setTimeout(r, ms)) });
	assert.equal(timed.status, 'failed');
	assert.match(timed.error, /Timed out/);
});

test('agent route respects the toggle and passes model', async () => {
	const hub = createAgentHub();
	const session = hub.createSession('127.0.0.1');
	const mock = mockTripo();
	const modelGen = createModelGen({
		env: { TRIPO_API_KEY: 'secret-key' },
		fetchImpl: mock.fetchImpl,
		providers: builtinProviders(),
		origin: 'https://gs.test',
		store: createMemoryStore(),
	});
	hub.putScene(session.sessionId, session.browserToken, { revision: 1, modelGen: { enabled: false, provider: 'tripo', model: 'P1-20260311' } });
	const off = await handleAgentHttp(hub, {
		method: 'POST',
		path: `/api/agent/sessions/${session.sessionId}/model-gen`,
		headers: { authorization: `Bearer ${session.browserToken}` },
		body: { prompt: 'a sword', model: 'P2-20260801' },
		modelGen,
	});
	assert.equal(off.body.fallback, true);
	assert.equal(off.body.reason, 'off');
	assert.equal(mock.calls.length, 0);

	hub.putScene(session.sessionId, session.browserToken, {
		revision: 2,
		modelGen: {
			enabled: true,
			provider: 'tripo',
			model: 'v3.1-20260211',
			providers: modelGen.listProviders().providers,
		},
	});
	const on = await handleAgentHttp(hub, {
		method: 'POST',
		path: `/api/agent/sessions/${session.sessionId}/model-gen`,
		headers: { authorization: `Bearer ${session.browserToken}` },
		body: { prompt: 'a sword', model: 'P1-20260311' },
		modelGen,
	});
	assert.equal(on.status, 201);
	assert.equal(on.body.model, 'P1-20260311');
	assert.equal(mock.calls[0].body.model, 'P1-20260311');
	const scene = hub.getScene(session.sessionId, session.browserToken);
	assert.equal(scene.scene.modelGen.enabled, true);
	assert.equal(scene.scene.modelGen.providers.find((p) => p.id === 'tripo').models.some((m) => m.id === 'P2-20260801'), true);

	const mismatch = await handleAgentHttp(hub, {
		method: 'POST',
		path: `/api/agent/sessions/${session.sessionId}/model-gen`,
		headers: { authorization: `Bearer ${session.browserToken}` },
		body: { prompt: 'a sword', provider: 'meshy' },
		modelGen,
	});
	assert.equal(mismatch.status, 400);
});
