// Live /api/backends and stale-backend chat fallback on server.js and the Worker.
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
const msgs = [{ role: 'user', content: 'a red cube' }];

function listedPublicModels(listed) {
	const ids = Object.keys(listed?.backends || {});
	return ids.length === 3
		&& ids.includes('openai-sol')
		&& ids.includes('openai-astra')
		&& ids.includes('agent')
		&& listed.backends['openai-sol']?.label === 'GPT6.1 Sol'
		&& listed.backends['openai-astra']?.label === 'GPT6.3 Astra'
		&& listed.default === 'openai-sol'
		&& !ids.some((id) => /claude|grok|gemini|luna|fable/i.test(id) || id === 'openai');
}

async function scenario(label, base, captured) {
	const listed = await (await fetch(base + '/api/backends')).json();
	ok(`${label} /api/backends lists GPT 6.1 Sol, GPT 6.3 Astra, and External agent`, listedPublicModels(listed), JSON.stringify(listed));
	const budget = await (await fetch(base + '/api/token-budget')).json();
	ok(`${label} /api/token-budget providers are OpenAI only`,
		budget?.providers && Object.keys(budget.providers).every((id) => id === 'openai') && !budget.providers.anthropic && !budget.providers.xai && !budget.providers.google,
		JSON.stringify(budget?.providers));

	let n = captured().length;
	let res = await fetch(base + '/api/chat', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ messages: msgs, backend: 'openai-sol' }) });
	let json = await res.json().catch(() => null);
	let calls = captured().slice(n);
	ok(`${label} openai-sol chat uses api.openai.com gpt-6.1-sol`,
		res.status === 200 && calls.length === 1 && calls[0].host === 'api.openai.com' && calls[0].body.model === 'gpt-6.1-sol',
		`${res.status} ${JSON.stringify(json).slice(0, 120)} ${JSON.stringify(calls[0] && { host: calls[0].host, model: calls[0].body?.model })}`);

	n = captured().length;
	res = await fetch(base + '/api/chat', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ messages: msgs, backend: 'openai-astra' }) });
	json = await res.json().catch(() => null);
	calls = captured().slice(n);
	ok(`${label} openai-astra chat uses api.openai.com gpt-6.3-astra`,
		res.status === 200 && calls.length === 1 && calls[0].host === 'api.openai.com' && calls[0].body.model === 'gpt-6.3-astra',
		`${res.status} ${JSON.stringify(json).slice(0, 120)} ${JSON.stringify(calls[0] && { host: calls[0].host, model: calls[0].body?.model })}`);

	for (const backend of ['claude', 'claude-sonnet-55', 'grok', 'gemini-flash', 'openai', 'openai-luna']) {
		n = captured().length;
		res = await fetch(base + '/api/chat', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ messages: msgs, backend }) });
		json = await res.json().catch(() => null);
		calls = captured().slice(n);
		ok(`${label} stale backend ${backend} falls back to GPT 6.1 Sol`,
			res.status === 200 && calls.length === 1 && calls[0].host === 'api.openai.com' && calls[0].body.model === 'gpt-6.1-sol',
			`${res.status} ${JSON.stringify(calls[0] && { host: calls[0].host, model: calls[0].body?.model })}`);
	}
}

{
	const CAP = `/tmp/gs-model-catalog-${process.pid}.jsonl`;
	fs.writeFileSync(CAP, '');
	const port = 4500 + Math.floor(Math.random() * 400);
	const child = spawn(process.execPath, ['--import', pathToFileURL(path.join(ROOT, 'test-harness/chat-prompt/mock-llm-https.mjs')).href, 'server.js'], {
		cwd: path.join(ROOT, 'site-source'),
		env: { ...process.env, PORT: String(port), CLAUDE_API_KEY: 'fake-claude', OPENAI_API_KEY: 'fake-openai', XAI_API_KEY: 'fake-xai', GEMINI_API_KEY: 'fake-gemini', GS_LLM_CAPTURE: CAP },
		stdio: ['ignore', 'pipe', 'pipe'],
	});
	let log = '';
	child.stdout.on('data', (d) => { log += d; });
	child.stderr.on('data', (d) => { log += d; });
	const base = `https://127.0.0.1:${port}`;
	for (let i = 0; i < 60; i++) { try { await fetch(base + '/api/prompts'); break; } catch { await sleep(250); } }
	try {
		await scenario('[server.js]', base, () => fs.readFileSync(CAP, 'utf8').split('\n').filter(Boolean).map((line) => JSON.parse(line)));
	} catch (err) {
		ok('[server.js] scenario ran', false, err.stack + '\n' + log.slice(-800));
	}
	child.kill();
	fs.rmSync(CAP, { force: true });
}

{
	const cap = [];
	const realFetch = globalThis.fetch;
	globalThis.fetch = async (input, init) => {
		const req = new Request(input, init);
		const u = new URL(req.url);
		if (u.hostname === 'api.openai.com' || u.hostname === 'api.anthropic.com' || u.hostname === 'api.x.ai' || u.hostname === 'generativelanguage.googleapis.com') {
			cap.push({ host: u.hostname, path: u.pathname, body: await req.json().catch(() => ({})) });
			const reply = u.hostname === 'api.openai.com' ? { choices: [{ message: { content: 'mock openai reply' } }] } : { content: [{ type: 'text', text: 'mock other reply' }] };
			return new Response(JSON.stringify(reply), { headers: { 'content-type': 'application/json' } });
		}
		if (u.hostname === 'gs.test') throw new Error('scenario fetch should be routed');
		return realFetch(req);
	};
	const kv = new Map();
	const env = {
		CLAUDE_API_KEY: 'fake-claude', OPENAI_API_KEY: 'fake-openai', XAI_API_KEY: 'fake-xai', GEMINI_API_KEY: 'fake-gemini',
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
		await scenario('[worker]', base, () => cap);
	} catch (err) {
		ok('[worker] scenario ran', false, err.stack);
	}
	globalThis.fetch = realFetch;
}

const fail = results.filter((row) => row.startsWith('FAIL')).length;
console.log(`\n${results.length - fail}/${results.length} passed`);
process.exit(fail ? 1 : 0);
