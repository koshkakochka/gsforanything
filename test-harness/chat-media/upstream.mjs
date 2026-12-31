// /api/chat-media validation and Astra/Sol routing on server.js and the Worker.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

process.env.NODE_TLS_REJECT_UNAUTHORIZED = '0';
const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../..');
const results = [];
const ok = (name, cond, extra = '') => {
	results.push(`${cond ? 'PASS' : 'FAIL'} ${name}${extra && !cond ? ' — ' + extra : ''}`);
	console.log(results.at(-1));
};
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const wav = fs.readFileSync(path.join(ROOT, 'test-harness/chat-files/fixtures/tone.wav'));

async function scenario(label, base) {
	const bad = await fetch(base + '/api/chat-media', {
		method: 'POST',
		headers: { 'content-type': 'audio/aac', 'x-gs-filename': 'clip.aac', 'x-gs-media-kind': 'audio' },
		body: wav,
	});
	const badJson = await bad.json().catch(() => ({}));
	ok(`${label} rejects unsupported audio`, bad.status === 400 && /supported audio/i.test(badJson.error || ''), `${bad.status} ${JSON.stringify(badJson)}`);

	const uploaded = await fetch(base + '/api/chat-media', {
		method: 'POST',
		headers: { 'content-type': 'audio/wav', 'x-gs-filename': 'tone.wav', 'x-gs-media-kind': 'audio' },
		body: wav,
	});
	const upJson = await uploaded.json().catch(() => ({}));
	ok(`${label} uploads wav and returns a file id`, uploaded.status === 200 && /^file/.test(upJson.fileId || ''), `${uploaded.status} ${JSON.stringify(upJson)}`);

	const sol = await fetch(base + '/api/chat', {
		method: 'POST',
		headers: { 'content-type': 'application/json' },
		body: JSON.stringify({
			backend: 'openai-sol',
			messages: [{ role: 'user', content: [{ type: 'input_audio', file_id: upJson.fileId || 'file-abc123' }, { type: 'text', text: 'listen' }] }],
		}),
	});
	const solJson = await sol.json().catch(() => ({}));
	ok(`${label} Sol chat rejects audio`, sol.status === 400 && /GPT 6.3 Astra/.test(solJson.error || ''), `${sol.status} ${JSON.stringify(solJson)}`);
}

{
	const port = 4500 + Math.floor(Math.random() * 400);
	const child = spawn(process.execPath, ['--import', pathToFileURL(path.join(HERE, 'mock-openai-fetch.mjs')).href, 'server.js'], {
		cwd: path.join(ROOT, 'site-source'),
		env: { ...process.env, PORT: String(port), OPENAI_API_KEY: 'fake-openai' },
		stdio: ['ignore', 'pipe', 'pipe'],
	});
	let log = '';
	child.stdout.on('data', (d) => { log += d; });
	child.stderr.on('data', (d) => { log += d; });
	const base = `https://127.0.0.1:${port}`;
	for (let i = 0; i < 60; i++) { try { await fetch(base + '/api/prompts'); break; } catch { await sleep(250); } }
	const realFetch = globalThis.fetch;
	globalThis.fetch = async (input, init) => {
		const req = new Request(input, init);
		if (new URL(req.url).hostname === 'api.openai.com' && new URL(req.url).pathname === '/v1/files') {
			return new Response(JSON.stringify({ id: 'file-serverwav1', bytes: wav.length }), { headers: { 'content-type': 'application/json' } });
		}
		return realFetch(req);
	};
	try {
		await scenario('[server.js]', base);
	} catch (err) {
		ok('[server.js] scenario ran', false, err.stack + '\n' + log.slice(-800));
	}
	globalThis.fetch = realFetch;
	child.kill();
}

{
	const realFetch = globalThis.fetch;
	globalThis.fetch = async (input, init) => {
		const req = new Request(input, init);
		const u = new URL(req.url);
		if (u.hostname === 'api.openai.com' && u.pathname === '/v1/files') {
			return new Response(JSON.stringify({ id: 'file-workerwav1', bytes: wav.length }), { headers: { 'content-type': 'application/json' } });
		}
		if (u.hostname === 'gs.test') throw new Error('scenario fetch should be routed');
		return realFetch(req);
	};
	const kv = new Map();
	const env = {
		OPENAI_API_KEY: 'fake-openai',
		SCENES: { get: async (k, t) => { const v = kv.get(k); return v == null ? null : t === 'json' ? JSON.parse(v) : v; }, put: async (k, v) => { kv.set(k, v); }, list: async () => ({ keys: [...kv.keys()].map((name) => ({ name })), list_complete: true }), delete: async (k) => { kv.delete(k); } },
		ASSETS: { fetch: async () => new Response('asset', { status: 200 }) },
	};
	const worker = (await import(pathToFileURL(path.join(ROOT, 'worker/index.js')).href)).default;
	const base = 'https://gs.test';
	const upstream = globalThis.fetch;
	globalThis.fetch = async (input, init) => {
		const req = new Request(input, init);
		if (new URL(req.url).hostname === 'gs.test') return worker.fetch(req, env, { waitUntil() {}, passThroughOnException() {} });
		return upstream(req);
	};
	try {
		await scenario('[worker]', base);
	} catch (err) {
		ok('[worker] scenario ran', false, err.stack);
	}
	globalThis.fetch = realFetch;
}

const fail = results.filter((row) => row.startsWith('FAIL')).length;
console.log(`\n${results.length - fail}/${results.length} passed`);
process.exit(fail ? 1 : 0);
