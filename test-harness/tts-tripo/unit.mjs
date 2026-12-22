// GS.tts engine choice and GS.tripo proxy behaviour. No browser, no real Tripo key.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createTts, mespeakOptions } from '../../site-source/tts.js';
import { createTripoApi } from '../../site-source/tripoScene.js';
import { createMemoryStore, createModelGen } from '../../worker/modelGenerators/registry.js';
import { handleModelGenRequest } from '../../worker/modelGenerators/http.js';
import { tripoProvider } from '../../worker/modelGenerators/tripo.js';

let pass = 0;
const ok = (name, cond) => {
	assert.equal(!!cond, true, name);
	pass += 1;
	console.log('PASS', name);
};

function webSynth() {
	const spoken = [];
	return {
		spoken,
		cancelled: 0,
		getVoices: () => [{ name: 'Samantha', lang: 'en-US' }],
		resume() {},
		cancel() { this.cancelled += 1; },
		speak(utterance) {
			spoken.push(utterance);
			queueMicrotask(() => utterance.onend?.());
		},
	};
}

class FakeUtterance {
	constructor(text) { this.text = text; this.rate = 1; this.voice = null; this.lang = ''; }
}

function libraryDouble() {
	const calls = [];
	return {
		calls,
		loadVoice(_id, cb) { cb(true, 'en/en-us'); },
		speak(text, opts, cb) {
			calls.push({ text, opts });
			queueMicrotask(() => cb(true));
			return calls.length;
		},
		stop() { calls.push('stop'); },
	};
}

// --- TTS ---
{
	const synth = webSynth();
	const lib = libraryDouble();
	let loads = 0;
	const events = [];
	const tts = createTts({
		speechSynthesis: synth,
		Utterance: FakeUtterance,
		loadLibrary: async () => { loads += 1; return lib; },
		onStart: () => events.push('start'),
		onEnd: () => events.push('end'),
	});
	const web = await tts.speak('Hello there', { rate: 1.5, voice: 'en-US' });
	ok('speechSynthesis is used when it exists and TTS is not forced', web.engine === 'web' && web.spoken && loads === 0 && synth.spoken.length === 1, web);
	ok('rate is passed to the utterance', synth.spoken[0].rate === 1.5 && synth.spoken[0].lang === 'en-US');
	ok('voice input hooks bracket the utterance', events.join(',') === 'start,end', events);
	await tts.speak('');
	ok('blank text does not speak or pause', synth.spoken.length === 1 && events.length === 2);
}

{
	const synth = webSynth();
	const lib = libraryDouble();
	const tts = createTts({
		speechSynthesis: synth,
		Utterance: FakeUtterance,
		forced: () => true,
		loadLibrary: async () => lib,
	});
	const heard = await tts.speak('Forced', { voice: 'f2', rate: 1 });
	ok('Dependencies TTS forces meSpeak even when speechSynthesis exists', heard.engine === 'library' && synth.spoken.length === 0 && lib.calls[0].opts.variant === 'f2' && lib.calls[0].opts.speed === 175);
	ok('meSpeak speed follows rate', mespeakOptions({ rate: 2, voice: 'male' }).speed === 350 && mespeakOptions({ rate: 2, voice: 'male' }).variant === 'm3');
}

{
	const lib = libraryDouble();
	let started = 0;
	let ended = 0;
	const tts = createTts({
		speechSynthesis: null,
		loadLibrary: async () => lib,
		onStart: () => { started += 1; },
		onEnd: () => { ended += 1; },
	});
	const heard = await tts.speak('No web voice');
	ok('missing speechSynthesis loads the library once', heard.engine === 'library' && heard.spoken && lib.calls.length === 1 && started === 1 && ended === 1);
	let release = () => {};
	const hung = createTts({
		speechSynthesis: null,
		loadLibrary: async () => ({
			speak(_text, _opts, cb) { release = cb; return 7; },
			stop() { release(); },
		}),
	});
	const pending = hung.speak('wait');
	await new Promise((r) => setTimeout(r, 20));
	ok('speaking is true until stop', hung.speaking === true);
	hung.stop();
	await pending;
	ok('stop resolves the speak promise', hung.speaking === false);
}

// --- Tripo client ---
{
	const posts = [];
	let polls = 0;
	const fetchImpl = async (url, init) => {
		const path = String(url);
		if (init?.method === 'POST') {
			posts.push(JSON.parse(init.body));
			return json({ id: 'mg_1', provider: 'tripo', status: 'queued', progress: 0, glbUrl: null, cached: false });
		}
		polls += 1;
		if (polls < 2) return json({ id: 'mg_1', status: 'running', progress: 40, glbUrl: null });
		return json({ id: 'mg_1', status: 'success', progress: 100, glbUrl: '/api/model-gen/files/mg_1', model: 'P1-20260311', cached: false });
	};
	const loaded = [];
	const api = createTripoApi({
		fetchImpl,
		isEnabled: () => true,
		sleep: async () => {},
		loadGltf: async (url) => {
			loaded.push(url);
			return { name: '', clone() { return { name: '', userData: {} }; }, userData: {} };
		},
	});
	const progress = [];
	const model = await api.textTo3D('a tiny cube', {
		model: 'P1-20260311',
		onProgress: (info) => progress.push(info.progress),
	});
	ok('textTo3D returns a loaded object and reports progress', model.userData.glbUrl === '/api/model-gen/files/mg_1' && model.userData.tripo.cached === false && progress.includes(40) && progress.includes(100));
	ok('the request is proxied as tripo with no key field', posts.length === 1 && posts[0].provider === 'tripo' && posts[0].prompt === 'a tiny cube' && !('apiKey' in posts[0]) && !JSON.stringify(posts[0]).includes('TRIPO'));
	const again = await api.textTo3D('a tiny cube', { model: 'P1-20260311' });
	ok('a repeated prompt is cached in the browser and is a new object', again !== model && again.userData.tripo.cached === true && posts.length === 1 && loaded.length === 1);
	const url = await api.textTo3D('a tiny cube', { model: 'P1-20260311', urlOnly: true });
	ok('urlOnly returns the proxied GLB url', url === '/api/model-gen/files/mg_1');
	await assert.rejects(() => createTripoApi({ fetchImpl, isEnabled: () => false }).textTo3D('x'), /Dependencies tab/);
	const limited = createTripoApi({
		isEnabled: () => true,
		fetchImpl: async () => json({ error: 'Too many new 3D generations. Wait a few minutes and try again.', code: 'rate_limited' }, 429),
	});
	await assert.rejects(() => limited.imageTo3D('https://example.com/a.png'), (err) => err.code === 'rate_limited');
	ok('imageTo3D surfaces the server rate limit', true);
}

// --- server cache, rate limit, key scrub ---
{
	const secret = 'unit-test-tripo-key-value';
	let upstream = 0;
	const fetchImpl = async (url, init) => {
		const path = String(url);
		if (path.includes('/generation/')) {
			upstream += 1;
			const auth = init?.headers?.Authorization || '';
			if (auth !== `Bearer ${secret}`) throw new Error('auth header missing');
			return json({ code: 0, data: { task_id: 'tripo-task-1' } });
		}
		if (path.includes('/tasks/')) {
			return json({ code: 0, data: { task_id: 'tripo-task-1', status: 'success', progress: 100, output: { model_url: 'https://cdn.example/model.glb' } } });
		}
		if (path.includes('cdn.example')) return new Response(new Uint8Array([103, 108, 84, 70]), { status: 200 });
		throw new Error('unexpected ' + path);
	};
	let allows = 0;
	const api = createModelGen({
		env: { TRIPO_API_KEY: secret },
		fetchImpl,
		store: createMemoryStore(),
		providers: [tripoProvider],
		origin: 'https://gs.test',
		allowNewTask: () => { allows += 1; return true; },
	});
	const created = await api.createTask({ prompt: 'a pebble', provider: 'tripo', model: 'P1-20260311' });
	const done = await api.getTask(created.task.id);
	ok('generation finishes with a proxied file url', done.task.status === 'success' && done.task.glbUrl === 'https://gs.test/api/model-gen/files/' + created.task.id);
	const cached = await api.createTask({ prompt: 'a pebble', provider: 'tripo', model: 'P1-20260311' });
	ok('server cache does not start another Tripo job', cached.task.cached === true && upstream === 1 && allows === 1);
	const dumped = JSON.stringify(done) + JSON.stringify(cached);
	if (dumped.includes(secret)) throw new Error('key leaked in model-gen response');
	ok('responses do not contain the API key', true);
}

{
	const secret = 'unit-test-tripo-key-value';
	const fetchImpl = async () => json({ code: 401, message: `bad credential ${secret}` }, 401);
	const api = createModelGen({
		env: { TRIPO_API_KEY: secret },
		fetchImpl,
		store: createMemoryStore(),
		providers: [tripoProvider],
		origin: 'https://gs.test',
	});
	const failed = await api.createTask({ prompt: 'a pebble', provider: 'tripo' });
	if (String(failed.error || '').includes(secret)) throw new Error('key leaked in error');
	ok('Tripo errors are scrubbed', failed.status === 502 && failed.error.includes('***'));
}

{
	const calls = [];
	const provider = {
		id: 'tripo',
		label: 'Tripo AI',
		capabilities: { textTo3D: true, imageTo3D: false },
		defaultModel: 'v3.1-20260211',
		models: [{ id: 'v3.1-20260211', label: 'H3.1', default: true }],
		configured: () => true,
		async createTask({ prompt }) { calls.push(prompt); return { providerTaskId: 'x' }; },
		async getTask() { return { status: 'queued', progress: 0 }; },
	};
	const ip = 'rate-limit-unit';
	async function post(prompt) {
		return handleModelGenRequest({
			method: 'POST',
			path: '/api/model-gen/tasks',
			body: { provider: 'tripo', prompt },
			origin: 'https://gs.test',
			env: {},
			clientIp: ip,
			providers: [provider],
			store: sharedStore,
		});
	}
	const sharedStore = createMemoryStore();
	const results = [];
	for (const prompt of ['one', 'two', 'three', 'four', 'five']) results.push(await post(prompt));
	ok('four new Tripo jobs are allowed and the fifth is rate limited', results.slice(0, 4).every((r) => r.status === 201) && results[4].status === 429 && results[4].json.code === 'rate_limited' && calls.length === 4);
}

// --- docs and the robot example ---
{
	const server = fs.readFileSync(new URL('../../site-source/server.js', import.meta.url), 'utf8');
	const robot = fs.readFileSync(new URL('../../site-source/examples/talkingRobot.js', import.meta.url), 'utf8');
	const html = fs.readFileSync(new URL('../../site-source/index.html', import.meta.url), 'utf8');
	const prompts = fs.readFileSync(new URL('../../worker/prompts.js', import.meta.url), 'utf8');
	ok('system prompt documents GS.tts and GS.tripo', server.includes('GS.tts.speak') && server.includes('GS.tripo.textTo3D') && server.includes('GS.tripo.imageTo3D'));
	ok('worker prompts were regenerated from server.js', prompts.includes('GS.tts.speak') && prompts.includes('GS.tripo.textTo3D'));
	ok('talking robot speaks through GS.tts', robot.includes('GS.tts.speak') && robot.includes('GS.tts.stop'));
	ok('Dependencies tab lists TTS and Tripo AI', html.includes("id: 'tts'") && html.includes("name: 'Tripo AI'"));
	ok('Dependencies tab lists Grok Voice', html.includes("id: 'voice'") && html.includes("name: 'Grok Voice'"));
	const runtime = ['mespeak.js', 'mespeak-core.js', 'voices/en/en-us.json']
		.map((name) => fs.statSync(new URL('../../site-source/vendor_modules/mespeak/' + name, import.meta.url)).size)
		.reduce((a, b) => a + b, 0);
	ok('meSpeak runtime is about 1.6 MB', runtime === 1663165, runtime);
}

function json(body, status = 200) {
	return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
}

console.log(`\n${pass} passed`);
