// Tripo rig-check, auto-rig, and retarget. No browser and no real API key.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createTripoApi } from '../../site-source/tripoScene.js';
import { createMemoryStore, createModelGen } from '../../worker/modelGenerators/registry.js';
import { handleModelGenRequest } from '../../worker/modelGenerators/http.js';
import { normalizeAnimation, tripoProvider } from '../../worker/modelGenerators/tripo.js';

let pass = 0;
const ok = (name, cond) => {
	assert.equal(!!cond, true, name);
	pass += 1;
	console.log('PASS', name);
};

ok('biped walk is preset:walk and a quadruped walk is namespaced', normalizeAnimation('walk', 'biped') === 'preset:walk' && normalizeAnimation('walk', 'quadruped') === 'preset:quadruped:walk' && normalizeAnimation('walk', 'serpentine') === 'preset:serpentine:march' && normalizeAnimation('preset:biped:idle') === 'preset:biped:idle');

function json(body, status = 200) {
	return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
}

function clip(name) {
	return { name, clone() { return { name: this.name }; } };
}

function group() {
	return {
		name: '',
		userData: {},
		animations: [clip('Take 001')],
		clone() { return { name: '', userData: {}, animations: [] }; },
	};
}

{
	const posts = [];
	const fetchImpl = async (url, init) => {
		if (init?.method === 'POST') {
			const body = JSON.parse(init.body);
			posts.push(body);
			const id = 'mg_' + String(posts.length).padStart(2, '0');
			body._id = id;
			return json({ id, status: 'queued', progress: 0, kind: body.kind || 'generate', glbUrl: null });
		}
		const id = String(url).split('/').pop();
		const body = posts.find((item) => item._id === id) || {};
		if (body.kind === 'rig-check') return json({ id, status: 'success', progress: 100, noFile: true, riggable: true, rigType: 'biped', glbUrl: null });
		return json({ id, status: 'success', progress: 100, glbUrl: '/api/model-gen/files/' + id, rigType: 'biped' });
	};
	let loads = 0;
	const api = createTripoApi({
		fetchImpl,
		isEnabled: () => true,
		sleep: async () => {},
		loadGltf: async () => { loads += 1; return group(); },
	});
	const rigged = await api.rig({ userData: { tripo: { taskId: 'mg_source' } } }, { spec: 'mixamo' });
	ok('rig runs a rig-check and then animate_rig through the worker', posts.map((p) => p.kind).join(',') === 'rig-check,rig' && posts[1].sourceTaskId === 'mg_source' && posts[1].opts.spec === 'mixamo' && !JSON.stringify(posts).includes('apiKey'));
	ok('the rigged group has a clip for AnimationMixer', rigged.userData.tripo.taskId === 'mg_02' && rigged.animations.length === 1 && rigged.animations[0].name === 'Take 001' && loads === 1);
	const walking = await api.animate(rigged, 'walk');
	ok('animate retargets preset walk onto the rig task', posts[2].kind === 'animate' && posts[2].sourceTaskId === 'mg_02' && posts[2].opts.animation === 'walk' && walking.animations[0].name === 'walk' && walking.userData.glbUrl === '/api/model-gen/files/mg_03');
	const again = await api.animate(rigged, 'walk');
	ok('a repeated animation is cached on the client', again.userData.tripo.cached === true && posts.length === 3);
	const person = await api.textTo3D('a person', { rig: true, animation: 'walk' });
	ok('textTo3D can rig and animate in one call', person.animations[0].name === 'walk' && posts.some((p) => p.prompt === 'a person'));
}

{
	const secret = 'unit-test-tripo-key-value';
	const calls = [];
	let allows = 0;
	const fetchImpl = async (url, init) => {
		const path = String(url);
		const body = init?.body && typeof init.body === 'string' ? JSON.parse(init.body) : null;
		calls.push({ path, body });
		if (path.includes('openapi.tripo3d.ai') && init?.headers?.Authorization !== `Bearer ${secret}`) throw new Error('auth header missing');
		if (path.endsWith('/generation/text-to-model')) return json({ code: 0, data: { task_id: 'gen-uuid' } });
		if (path.endsWith('/animations/rig-check')) return json({ code: 0, data: { task_id: 'check-uuid' } });
		if (path.endsWith('/animations/rig')) return json({ code: 0, data: { task_id: 'rig-uuid' } });
		if (path.endsWith('/animations/retarget')) return json({ code: 0, data: { task_id: 'anim-uuid' } });
		if (path.endsWith('/tasks/check-uuid')) return json({ code: 0, data: { task_id: 'check-uuid', status: 'success', progress: 100, type: 'animate_prerigcheck', output: { riggable: true, rig_type: 'quadruped' } } });
		if (path.includes('/tasks/')) return json({ code: 0, data: { status: 'success', progress: 100, type: 'animate_rig', output: { model_url: 'https://cdn.example/model.glb' } } });
		if (path.includes('cdn.example')) return new Response(new Uint8Array([103, 108, 84, 70]), { status: 200 });
		throw new Error('unexpected ' + path);
	};
	const api = createModelGen({
		env: { TRIPO_API_KEY: secret },
		fetchImpl,
		store: createMemoryStore(),
		providers: [tripoProvider],
		origin: 'https://gs.test',
		allowNewTask: () => { allows += 1; return allows <= 3; },
	});
	const created = await api.createTask({ prompt: 'a person', provider: 'tripo', model: 'P1-20260311' });
	const generated = await api.getTask(created.task.id);
	ok('generation still finishes before a rig', generated.task.status === 'success' && generated.task.glbUrl.startsWith('https://gs.test/'));
	const checked = await api.createTask({ provider: 'tripo', kind: 'rig-check', sourceTaskId: created.task.id });
	const check = await api.getTask(checked.task.id);
	ok('rig-check is free and does not spend a rate-limit slot', check.task.riggable === true && check.task.rigType === 'quadruped' && check.task.noFile === true && allows === 1);
	const rigged = await api.createTask({ provider: 'tripo', kind: 'rig', sourceTaskId: created.task.id, opts: { rigType: 'biped', spec: 'mixamo' } });
	const rig = await api.getTask(rigged.task.id);
	const rigCall = calls.find((call) => call.path.endsWith('/animations/rig'));
	ok('auto-rig sends the Tripo task id, biped model, and mixamo spec', rig.task.status === 'success' && rig.task.glbUrl && rigCall.body.input === 'gen-uuid' && rigCall.body.model === 'v3.0-20260909' && rigCall.body.rig_type === 'biped' && rigCall.body.spec === 'mixamo' && rigCall.body.out_format === 'glb');
	const animated = await api.createTask({ provider: 'tripo', kind: 'animate', sourceTaskId: rig.task.id, opts: { animation: 'walk', rigType: 'biped' } });
	await api.getTask(animated.task.id);
	const retarget = calls.find((call) => call.path.endsWith('/animations/retarget'));
	ok('retarget uses the rig task and preset:walk in place', retarget.body.input === 'rig-uuid' && retarget.body.animation === 'preset:walk' && retarget.body.animate_in_place === true && retarget.body.export_with_geometry === true);
	const again = await api.createTask({ provider: 'tripo', kind: 'rig', sourceTaskId: created.task.id, opts: { rigType: 'biped', spec: 'mixamo' } });
	ok('a repeated rig is cached and is not another Tripo job', again.task.cached === true && again.task.id === rig.task.id && calls.filter((call) => call.path.endsWith('/animations/rig')).length === 1);
	const dumped = JSON.stringify(rig) + JSON.stringify(animated);
	if (dumped.includes(secret)) throw new Error('key leaked in rig response');
	ok('rig responses do not contain the API key', true);
	const blocked = await api.createTask({ provider: 'tripo', kind: 'animate', sourceTaskId: rig.task.id, opts: { animation: 'run', rigType: 'biped' } });
	ok('animate shares the generation rate limit', blocked.status === 429 && blocked.code === 'rate_limited');
}

{
	const provider = {
		id: 'tripo',
		label: 'Tripo AI',
		capabilities: { textTo3D: true, imageTo3D: true },
		configured: () => true,
		defaultModel: 'v3.1-20260211',
		models: [{ id: 'v3.1-20260211', default: true }],
		async createTask() { return { providerTaskId: 'x' }; },
		async getTask() { return { status: 'queued', progress: 0 }; },
	};
	const store = createMemoryStore();
	await store.putTask({ id: 'mg_abc', provider: 'tripo', providerTaskId: 'gen-uuid', status: 'success', fileReady: true, prompt: 'a person' });
	const result = await handleModelGenRequest({
		method: 'POST',
		path: '/api/model-gen/tasks',
		body: { provider: 'tripo', kind: 'rig', sourceTaskId: 'not-ours' },
		origin: 'https://gs.test',
		env: {},
		clientIp: 'rig-unit',
		providers: [provider],
		store,
	});
	ok('a task id that is not ours is refused', result.status === 400);
}

{
	const server = fs.readFileSync(new URL('../../site-source/server.js', import.meta.url), 'utf8');
	const prompts = fs.readFileSync(new URL('../../worker/prompts.js', import.meta.url), 'utf8');
	ok('scene prompt, required section, and fix-code prompt document rig and animate', server.includes('GS.tripo.rig') && server.includes('GS.tripo.animate') && server.includes('animate_rig') && prompts.includes('GS.tripo.rig') && prompts.includes('AnimationMixer') && prompts.includes('GS.tripo.animate(rigged, animationName)'));
}

console.log(`\n${pass} passed`);
