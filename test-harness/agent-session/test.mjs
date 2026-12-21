// External-agent session API. No browser and no Cloudflare deploy.
//   node test-harness/agent-session/test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { spawn } from 'node:child_process';
import { mkdtemp, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createAgentHub } from '../../site-source/agentHub.js';
import { handleAgentHttp, serveAgentHttp } from '../../site-source/agentApi.js';
import { describeAgentRow, mcpClientConfig } from '../../site-source/agentLink.js';
import { localMcpConfig, personalizeMcpServer } from '../../site-source/mcpBundle.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const script = path.join(root, 'skills/gsforanything/scripts/gs-agent.mjs');

function req(method, urlPath, { token, body, origin = 'https://gs.test' } = {}) {
	const url = new URL(urlPath, origin);
	return {
		method,
		path: url.pathname,
		origin,
		searchParams: url.searchParams,
		headers: token ? { authorization: `Bearer ${token}` } : {},
		body: body === undefined ? {} : body,
		signal: new AbortController().signal,
		ip: '203.0.113.5',
	};
}

async function listen(hub) {
	const server = http.createServer((rq, rs) => {
		serveAgentHttp(hub, rq, rs).catch((err) => {
			rs.writeHead(500, { 'content-type': 'application/json' });
			rs.end(JSON.stringify({ error: err.message }));
		});
	});
	await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
	const { port } = server.address();
	return { server, base: `http://127.0.0.1:${port}` };
}

test('pairing, transcript, scene, and auth', async () => {
	const hub = createAgentHub({ storeLabel: 'memory' });
	const created = await handleAgentHttp(hub, req('POST', '/api/agent/sessions'));
	assert.equal(created.status, 200);
	assert.match(created.body.pairingCode, /^[A-Z2-9]{4}-[A-Z2-9]{4}$/);
	assert.equal(created.body.browserToken.length, 64);
	const browser = created.body.browserToken;
	const id = created.body.sessionId;

	const stranger = await handleAgentHttp(hub, req('GET', `/api/agent/sessions/${id}`));
	assert.equal(stranger.status, 401);

	const paired = await handleAgentHttp(hub, req('POST', '/api/agent/pair', {
		body: { pairingCode: created.body.pairingCode.toLowerCase(), agentName: 'Claude Code' },
	}));
	assert.equal(paired.status, 200);
	assert.equal(paired.body.agentName, 'Claude Code');
	const agent = paired.body.agentToken;

	const again = await handleAgentHttp(hub, req('POST', '/api/agent/pair', { body: { pairingCode: created.body.pairingCode } }));
	assert.equal(again.status, 404);

	const user = await handleAgentHttp(hub, req('POST', `/api/agent/sessions/${id}/messages`, {
		token: browser,
		body: { role: 'user', text: 'add a red box', clientId: 'c1' },
	}));
	assert.equal(user.body.message.source, 'browser');
	const dup = await handleAgentHttp(hub, req('POST', `/api/agent/sessions/${id}/messages`, {
		token: browser,
		body: { role: 'user', text: 'add a red box', clientId: 'c1' },
	}));
	assert.equal(dup.body.duplicate, true);
	assert.equal(dup.body.message.id, user.body.message.id);

	const reply = await handleAgentHttp(hub, req('POST', `/api/agent/sessions/${id}/messages`, {
		token: agent,
		body: { role: 'assistant', text: '```vr-exec\nscene.add(box);\n```' },
	}));
	assert.equal(reply.body.message.source, 'agent');

	const events = await handleAgentHttp(hub, req('GET', `/api/agent/sessions/${id}/events?after=0`, { token: agent }));
	assert.equal(events.body.events.filter((ev) => ev.type === 'message').length, 2);

	const sceneDenied = await handleAgentHttp(hub, req('PUT', `/api/agent/sessions/${id}/scene`, {
		token: agent,
		body: { summary: 'nope' },
	}));
	assert.equal(sceneDenied.status, 403);
	const scene = await handleAgentHttp(hub, req('PUT', `/api/agent/sessions/${id}/scene`, {
		token: browser,
		body: { revision: 3, summary: '1 mesh', objects: [{ name: 'box', type: 'Mesh', position: [0, 1, -2] }], codeBlocks: ['scene.add(box)'] },
	}));
	assert.equal(scene.status, 200);
	const read = await handleAgentHttp(hub, req('GET', `/api/agent/sessions/${id}/scene`, { token: agent }));
	assert.equal(read.body.scene.objects[0].name, 'box');

	const ended = await handleAgentHttp(hub, req('DELETE', `/api/agent/sessions/${id}`, { token: agent }));
	assert.equal(ended.status, 403);
	const gone = await handleAgentHttp(hub, req('DELETE', `/api/agent/sessions/${id}`, { token: browser }));
	assert.equal(gone.body.deleted, true);
});

test('long-poll returns a message posted while waiting', async () => {
	const hub = createAgentHub();
	const created = (await handleAgentHttp(hub, req('POST', '/api/agent/sessions'))).body;
	const paired = (await handleAgentHttp(hub, req('POST', '/api/agent/pair', {
		body: { pairingCode: created.pairingCode, agentName: 'Grok Build' },
	}))).body;
	const pending = handleAgentHttp(hub, req('GET', `/api/agent/sessions/${created.sessionId}/events?after=0&waitMs=2000&waitFor=user`, {
		token: paired.agentToken,
	}));
	await new Promise((resolve) => setTimeout(resolve, 30));
	await handleAgentHttp(hub, req('POST', `/api/agent/sessions/${created.sessionId}/messages`, {
		token: created.browserToken,
		body: { role: 'user', text: 'hello from the headset' },
	}));
	const got = await pending;
	assert.equal(got.body.timedOut, false);
	assert.equal(got.body.events.at(-1).message.text, 'hello from the headset');
});

test('reply can wait for the next user line', async () => {
	const hub = createAgentHub();
	const created = (await handleAgentHttp(hub, req('POST', '/api/agent/sessions'))).body;
	const paired = (await handleAgentHttp(hub, req('POST', '/api/agent/pair', {
		body: { pairingCode: created.pairingCode },
	}))).body;
	const pending = handleAgentHttp(hub, req('POST', `/api/agent/sessions/${created.sessionId}/messages`, {
		token: paired.agentToken,
		body: { role: 'assistant', text: 'done', waitFor: 'user', waitMs: 2000 },
	}));
	await new Promise((resolve) => setTimeout(resolve, 20));
	await handleAgentHttp(hub, req('POST', `/api/agent/sessions/${created.sessionId}/messages`, {
		token: created.browserToken,
		body: { role: 'user', text: 'thanks' },
	}));
	const got = await pending;
	assert.equal(got.body.timedOut, false);
	assert.equal(got.body.events[0].message.text, 'thanks');
});

test('expired pairing code and create rate limit', async () => {
	let now = 1_000_000;
	const hub = createAgentHub({
		now: () => now,
		limits: { pairingTtlMs: 1000, createPerIp: 2, createWindowMs: 60_000 },
	});
	const created = (await handleAgentHttp(hub, req('POST', '/api/agent/sessions'))).body;
	now += 5000;
	const late = await handleAgentHttp(hub, req('POST', '/api/agent/pair', { body: { pairingCode: created.pairingCode } }));
	assert.equal(late.status, 404);

	const fresh = createAgentHub({ limits: { createPerIp: 1, createWindowMs: 60_000 } });
	assert.equal((await handleAgentHttp(fresh, req('POST', '/api/agent/sessions'))).status, 200);
	assert.equal((await handleAgentHttp(fresh, req('POST', '/api/agent/sessions'))).status, 429);
});

test('discovery and oversized message', async () => {
	const hub = createAgentHub();
	const info = await handleAgentHttp(hub, req('GET', '/api/agent'));
	assert.equal(info.body.name, 'gsforanything agent session');
	assert.ok(info.body.routes.some((r) => r.path === '/api/agent/pair'));
	const created = (await handleAgentHttp(hub, req('POST', '/api/agent/sessions'))).body;
	await handleAgentHttp(hub, req('POST', '/api/agent/pair', { body: { pairingCode: created.pairingCode } }));
	const huge = await handleAgentHttp(hub, req('POST', `/api/agent/sessions/${created.sessionId}/messages`, {
		token: created.browserToken,
		body: { role: 'user', text: 'x'.repeat(60_000) },
	}));
	assert.equal(huge.status, 413);
});

test('worker routes /api/agent to the Durable Object when bound, else memory', async () => {
	const worker = (await import('../../worker/index.js')).default;
	const memory = await worker.fetch(new Request('https://gs.example/api/agent/sessions', {
		method: 'POST',
		headers: { 'content-type': 'application/json' },
		body: '{}',
	}), {});
	const memoryBody = await memory.json();
	assert.equal(memory.status, 200);
	assert.ok(memoryBody.warning);
	assert.match(memoryBody.pairingCode, /^[A-Z2-9]{4}-[A-Z2-9]{4}$/);

	const memoryDiscovery = await worker.fetch(new Request('https://gs.example/api/agent'), {});
	const memoryDoc = await memoryDiscovery.json();
	assert.equal(memoryDoc.store, 'memory');
	assert.ok(memoryDoc.warning);
	assert.match(memoryDoc.channels.theme, /theme-json/);
	assert.match(memoryDoc.channels.scene, /vr-exec/);

	let forwarded = '';
	const env = {
		AGENT_HUB: {
			idFromName(name) { forwarded = name; return 'id-1'; },
			get() {
				return { fetch: (request) => new Response(JSON.stringify({ forwarded: request.url }), { status: 200, headers: { 'content-type': 'application/json' } }) };
			},
		},
	};
	const viaWorker = await worker.fetch(new Request('https://gs.example/api/agent'), env);
	const doc = await viaWorker.json();
	assert.equal(forwarded, '');
	assert.equal(doc.store, 'durable-object');
	assert.equal(doc.warning, undefined);
	assert.match(doc.channels.theme, /theme-json/);
	assert.match(doc.routes.find((route) => String(route.path).includes('/events')).path, /channel/);

	const viaDo = await worker.fetch(new Request('https://gs.example/api/agent/sessions', {
		method: 'POST',
		headers: { 'content-type': 'application/json' },
		body: '{}',
	}), env);
	assert.equal(forwarded, 'gs-agent-hub');
	assert.match((await viaDo.json()).forwarded, /\/api\/agent\/sessions$/);
});

test('Durable Object storage reloads a paired session', async () => {
	const { AgentHub } = await import('../../worker/agentHubObject.js');
	const storage = new Map();
	function ctx() {
		return {
			storage: {
				get: async (key) => storage.get(key),
				put: async (key, value) => { storage.set(key, value); },
				delete: async (key) => { storage.delete(key); },
			},
			blockConcurrencyWhile: (fn) => fn(),
			waitUntil: (p) => p,
		};
	}
	const first = new AgentHub(ctx(), {});
	const created = await (await first.fetch(new Request('https://gs.example/api/agent/sessions', { method: 'POST', body: '{}' }))).json();
	await first.fetch(new Request('https://gs.example/api/agent/pair', {
		method: 'POST',
		headers: { 'content-type': 'application/json' },
		body: JSON.stringify({ pairingCode: created.pairingCode, agentName: 'GrokBot' }),
	}));
	for (let i = 0; i < 50; i++) {
		const ids = storage.get('agent-index') || [];
		const row = ids[0] && storage.get(`agent-session:${ids[0]}`);
		if (row?.agentName === 'GrokBot') break;
		await new Promise((resolve) => setTimeout(resolve, 10));
	}
	const second = new AgentHub(ctx(), {});
	const view = await (await second.fetch(new Request('https://gs.example/api/agent/sessions/' + created.sessionId, {
		headers: { authorization: `Bearer ${created.browserToken}` },
	}))).json();
	assert.equal(view.paired, true);
	assert.equal(view.agentName, 'GrokBot');
	assert.equal(view.store, 'durable-object');
});

test('worker AgentHub filters theme events and discovery lists channels', async () => {
	const { AgentHub } = await import('../../worker/agentHubObject.js');
	const storage = new Map();
	function ctx() {
		return {
			storage: {
				get: async (key) => storage.get(key),
				put: async (key, value) => { storage.set(key, value); },
				delete: async (key) => { storage.delete(key); },
			},
			blockConcurrencyWhile: (fn) => fn(),
			waitUntil: (p) => p,
		};
	}
	const hub = new AgentHub(ctx(), {});
	const origin = 'https://gs.example';
	const created = await (await hub.fetch(new Request(`${origin}/api/agent/sessions`, { method: 'POST', body: '{}' }))).json();
	const paired = await (await hub.fetch(new Request(`${origin}/api/agent/pair`, {
		method: 'POST',
		headers: { 'content-type': 'application/json' },
		body: JSON.stringify({ pairingCode: created.pairingCode, agentName: 'Theme' }),
	}))).json();
	const info = await (await hub.fetch(new Request(`${origin}/api/agent`))).json();
	assert.match(info.channels.theme, /theme-json/);
	assert.equal(info.store, 'durable-object');

	const post = (token, body) => hub.fetch(new Request(`${origin}/api/agent/sessions/${created.sessionId}/messages`, {
		method: 'POST',
		headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
		body: JSON.stringify(body),
	}));
	const scene = await post(created.browserToken, { role: 'user', text: 'scene line' });
	assert.equal((await scene.json()).message.channel, 'scene');
	const theme = await post(created.browserToken, { role: 'user', text: 'theme line', channel: 'theme' });
	assert.equal((await theme.json()).message.channel, 'theme');
	const bad = await post(paired.agentToken, { role: 'assistant', text: 'nope', channel: 'prompt' });
	assert.equal(bad.status, 400);

	const eventsRes = await hub.fetch(new Request(`${origin}/api/agent/sessions/${created.sessionId}/events?after=0&channel=theme`, {
		headers: { authorization: `Bearer ${paired.agentToken}` },
	}));
	assert.equal(eventsRes.status, 200);
	const events = await eventsRes.json();
	assert.deepEqual(events.events.map((ev) => ev.message.text), ['theme line']);
	assert.equal(events.events[0].message.channel, 'theme');
});

test('CLI pairs, replies, and reads the scene', async () => {
	const hub = createAgentHub();
	const { server, base } = await listen(hub);
	const home = await mkdtemp(path.join(tmpdir(), 'gs-agent-'));
	const created = await (await fetch(base + '/api/agent/sessions', { method: 'POST', body: '{}' })).json();
	const run = (args) => new Promise((resolve, reject) => {
		const child = spawn(process.execPath, [script, ...args], {
			env: { ...process.env, GS_AGENT_HOME: home, GS_BASE_URL: base },
		});
		let out = '';
		let err = '';
		child.stdout.on('data', (chunk) => { out += chunk; });
		child.stderr.on('data', (chunk) => { err += chunk; });
		child.on('close', (code) => (code === 0 ? resolve(out) : reject(new Error(err || out || `exit ${code}`))));
	});
	const paired = JSON.parse(await run(['pair', created.pairingCode, '--base', base, '--name', 'Claude Code']));
	assert.equal(paired.paired, true);
	const saved = JSON.parse(await readFile(path.join(home, 'agent-session.json'), 'utf8'));
	assert.equal(saved.agentToken.length, 64);
	await fetch(`${base}/api/agent/sessions/${paired.sessionId}/messages`, {
		method: 'POST',
		headers: { 'content-type': 'application/json', authorization: `Bearer ${created.browserToken}` },
		body: JSON.stringify({ role: 'user', text: 'make it blue' }),
	});
	const transcript = JSON.parse(await run(['transcript', '--after', '0']));
	assert.ok(transcript.events.some((ev) => ev.message?.text === 'make it blue'));
	const reply = JSON.parse(await run(['reply', '--text', '```vr-exec\nbox.material.color.set(0x0000ff);\n```']));
	assert.equal(reply.message.role, 'assistant');
	await fetch(`${base}/api/agent/sessions/${paired.sessionId}/scene`, {
		method: 'PUT',
		headers: { 'content-type': 'application/json', authorization: `Bearer ${created.browserToken}` },
		body: JSON.stringify({ summary: 'blue box', objects: [{ name: 'box', type: 'Mesh', position: [1, 2, 3] }] }),
	});
	const scene = JSON.parse(await run(['scene']));
	assert.equal(scene.scene.objects[0].name, 'box');
	server.close();
});

test('MCP stdio answers initialize and tools/list as newline-delimited JSON', async () => {
	const child = spawn(process.execPath, [script, 'mcp'], { stdio: ['pipe', 'pipe', 'pipe'] });
	const messages = [];
	let raw = '';
	child.stdout.on('data', (chunk) => {
		raw += chunk.toString('utf8');
		let nl;
		let buf = raw;
		messages.length = 0;
		while ((nl = buf.indexOf('\n')) >= 0) {
			const line = buf.slice(0, nl).trim();
			buf = buf.slice(nl + 1);
			if (!line) continue;
			assert.equal(line.startsWith('Content-Length:'), false, line.slice(0, 40));
			messages.push(JSON.parse(line));
		}
	});
	const send = (obj) => child.stdin.write(`${JSON.stringify(obj)}\n`);
	send({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2024-11-05', capabilities: {}, clientInfo: { name: 'test', version: '0' } } });
	send({ jsonrpc: '2.0', method: 'notifications/initialized' });
	send({ jsonrpc: '2.0', id: 2, method: 'tools/list' });
	const ping = { jsonrpc: '2.0', id: 3, method: 'ping' };
	const framed = JSON.stringify(ping);
	child.stdin.write(`Content-Length: ${Buffer.byteLength(framed)}\r\n\r\n${framed}`);
	const deadline = Date.now() + 5000;
	while (Date.now() < deadline && messages.filter((m) => m.id === 1 || m.id === 2 || m.id === 3).length < 3) {
		await new Promise((resolve) => setTimeout(resolve, 20));
	}
	child.kill();
	const init = messages.find((m) => m.id === 1);
	const listed = messages.find((m) => m.id === 2);
	const pong = messages.find((m) => m.id === 3);
	assert.equal(init?.result?.serverInfo?.name, 'gsforanything');
	assert.equal(init?.result?.protocolVersion, '2024-11-05');
	const names = (listed?.result?.tools || []).map((t) => t.name);
	for (const name of ['gs_pair', 'gs_wait', 'gs_reply', 'gs_scene', 'gs_mirror']) assert.ok(names.includes(name), names.join(','));
	assert.deepEqual(pong?.result, {});
});

test('MCP callTool forwards chatbotId, chatbotName, and replyTo', async () => {
	const hub = createAgentHub();
	const { server, base } = await listen(hub);
	const home = await mkdtemp(path.join(tmpdir(), 'gs-agent-mcp-'));
	const created = await (await fetch(base + '/api/agent/sessions', { method: 'POST', body: '{}' })).json();
	const paired = await (await fetch(base + '/api/agent/pair', {
		method: 'POST',
		headers: { 'content-type': 'application/json' },
		body: JSON.stringify({ pairingCode: created.pairingCode, agentName: 'mcp-forward' }),
	})).json();
	const { writeFile } = await import('node:fs/promises');
	await writeFile(path.join(home, 'agent-session.json'), JSON.stringify({
		sessionId: paired.sessionId,
		agentToken: paired.agentToken,
		baseUrl: base,
	}));
	const child = spawn(process.execPath, [script, 'mcp'], {
		stdio: ['pipe', 'pipe', 'pipe'],
		env: { ...process.env, GS_AGENT_HOME: home, GS_BASE_URL: base },
	});
	const messages = [];
	let raw = '';
	child.stdout.on('data', (chunk) => {
		raw += chunk.toString('utf8');
		let nl;
		while ((nl = raw.indexOf('\n')) >= 0) {
			const line = raw.slice(0, nl).trim();
			raw = raw.slice(nl + 1);
			if (line) messages.push(JSON.parse(line));
		}
	});
	const send = (obj) => child.stdin.write(`${JSON.stringify(obj)}\n`);
	const waitFor = async (id) => {
		const deadline = Date.now() + 8000;
		while (Date.now() < deadline) {
			const found = messages.find((m) => m.id === id);
			if (found) return found;
			await new Promise((resolve) => setTimeout(resolve, 20));
		}
		throw new Error(`MCP response ${id} timed out`);
	};
	send({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2024-11-05', capabilities: {}, clientInfo: { name: 'test', version: '0' } } });
	await waitFor(1);
	send({ jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'gs_mirror', arguments: { userText: 'hello elena', replyText: 'hi from elena', channel: 'chatbot', chatbotId: 'bot_elena', chatbotName: 'Elena', replyTo: 'm_prompt1' } } });
	const mirrored = await waitFor(2);
	assert.equal(mirrored.error, undefined, JSON.stringify(mirrored));
	send({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'gs_reply', arguments: { text: 'reply line', channel: 'chatbot', chatbotId: 'bot_elena', chatbotName: 'Elena', replyTo: 'm_prompt1' } } });
	await waitFor(3);
	send({ jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name: 'gs_send', arguments: { text: 'send line', channel: 'chatbot', chatbotId: 'bot_elena', chatbotName: 'Elena', replyTo: 'm_prompt1' } } });
	await waitFor(4);
	await fetch(`${base}/api/agent/sessions/${paired.sessionId}/messages`, {
		method: 'POST',
		headers: { 'content-type': 'application/json', authorization: `Bearer ${created.browserToken}` },
		body: JSON.stringify({ role: 'user', text: 'other bot', channel: 'chatbot', chatbotId: 'bot_other', chatbotName: 'Other' }),
	});
	await fetch(`${base}/api/agent/sessions/${paired.sessionId}/messages`, {
		method: 'POST',
		headers: { 'content-type': 'application/json', authorization: `Bearer ${created.browserToken}` },
		body: JSON.stringify({ role: 'user', text: 'elena wait line', channel: 'chatbot', chatbotId: 'bot_elena', chatbotName: 'Elena' }),
	});
	send({ jsonrpc: '2.0', id: 5, method: 'tools/call', params: { name: 'gs_wait', arguments: { after: 0, waitFor: 'user', timeoutMs: 2000, channel: 'chatbot', chatbotId: 'bot_elena', chatbotName: 'Elena' } } });
	const waited = await waitFor(5);
	child.kill();
	const events = await (await fetch(`${base}/api/agent/sessions/${paired.sessionId}/events?after=0&channel=chatbot`, {
		headers: { authorization: `Bearer ${paired.agentToken}` },
	})).json();
	server.close();
	const posted = (events.events || []).map((ev) => ev.message).filter((m) => m && ['hello elena', 'hi from elena', 'reply line', 'send line'].includes(m.text));
	assert.equal(posted.length, 4);
	for (const message of posted) {
		assert.equal(message.botId, 'bot_elena');
		assert.equal(message.botName, 'Elena');
		assert.equal(message.replyTo, 'm_prompt1');
		assert.equal(message.channel, 'chatbot');
	}
	const waitBody = JSON.parse(waited.result.content[0].text);
	assert.equal(waitBody.events.some((ev) => ev.message?.text === 'elena wait line'), true);
	assert.equal(waitBody.events.some((ev) => ev.message?.text === 'other bot'), false);
});

test('new pairing code while connected does not drop the current agent', async () => {
	const hub = createAgentHub();
	const created = (await handleAgentHttp(hub, req('POST', '/api/agent/sessions'))).body;
	const first = (await handleAgentHttp(hub, req('POST', '/api/agent/pair', {
		body: { pairingCode: created.pairingCode, agentName: 'First agent' },
	}))).body;
	const minted = await handleAgentHttp(hub, req('POST', `/api/agent/sessions/${created.sessionId}/pairing`, {
		token: created.browserToken,
		body: {},
	}));
	assert.equal(minted.status, 200);
	assert.match(minted.body.pairingCode, /^[A-Z2-9]{4}-[A-Z2-9]{4}$/);
	assert.notEqual(minted.body.pairingCode, created.pairingCode);
	assert.equal(minted.body.paired, true);
	assert.ok(minted.body.pairingExpiresAt);
	const oldCode = await handleAgentHttp(hub, req('POST', '/api/agent/pair', { body: { pairingCode: created.pairingCode } }));
	assert.equal(oldCode.status, 404);
	const still = await handleAgentHttp(hub, req('POST', `/api/agent/sessions/${created.sessionId}/messages`, {
		token: first.agentToken,
		body: { role: 'assistant', text: 'still here' },
	}));
	assert.equal(still.status, 200);
	assert.equal(still.body.message.text, 'still here');
	const browserView = await handleAgentHttp(hub, req('GET', `/api/agent/sessions/${created.sessionId}`, { token: created.browserToken }));
	assert.equal(browserView.body.pairingCode, minted.body.pairingCode);
	assert.equal(browserView.body.paired, true);
	const agentView = await handleAgentHttp(hub, req('GET', `/api/agent/sessions/${created.sessionId}`, { token: first.agentToken }));
	assert.equal(agentView.body.pairingCode, undefined);
	const second = await handleAgentHttp(hub, req('POST', '/api/agent/pair', {
		body: { pairingCode: minted.body.pairingCode, agentName: 'Second agent' },
	}));
	assert.equal(second.status, 200);
	assert.equal(second.body.agentName, 'Second agent');
	const kicked = await handleAgentHttp(hub, req('POST', `/api/agent/sessions/${created.sessionId}/messages`, {
		token: first.agentToken,
		body: { role: 'assistant', text: 'nope' },
	}));
	assert.equal(kicked.status, 401);
	const next = await handleAgentHttp(hub, req('POST', `/api/agent/sessions/${created.sessionId}/messages`, {
		token: second.body.agentToken,
		body: { role: 'assistant', text: 'replaced' },
	}));
	assert.equal(next.status, 200);
	const after = await handleAgentHttp(hub, req('GET', `/api/agent/sessions/${created.sessionId}`, { token: created.browserToken }));
	assert.equal(after.body.pairingCode, undefined);
	assert.equal(after.body.agentName, 'Second agent');
});

test('new code is also issued when nobody is connected', async () => {
	const hub = createAgentHub();
	const created = (await handleAgentHttp(hub, req('POST', '/api/agent/sessions'))).body;
	const minted = await handleAgentHttp(hub, req('POST', `/api/agent/sessions/${created.sessionId}/pairing`, {
		token: created.browserToken,
		body: {},
	}));
	assert.equal(minted.status, 200);
	assert.equal(minted.body.paired, false);
	assert.notEqual(minted.body.pairingCode, created.pairingCode);
	const paired = await handleAgentHttp(hub, req('POST', '/api/agent/pair', {
		body: { pairingCode: minted.body.pairingCode, agentName: 'Late agent' },
	}));
	assert.equal(paired.status, 200);
	const stale = await handleAgentHttp(hub, req('POST', '/api/agent/pair', { body: { pairingCode: created.pairingCode } }));
	assert.equal(stale.status, 404);
});

test('pairing row keeps a new code visible while an agent is connected', () => {
	const now = Date.parse('2026-11-28T18:00:00.000Z');
	const expires = new Date(now + 15 * 60 * 1000).toISOString();
	const connected = describeAgentRow({
		session: true, paired: true, agentName: 'GSForAnything Agent', pairingCode: '', backend: 'claude',
	}, now);
	assert.equal(connected.showCode, false);
	assert.equal(connected.status, 'Connected: GSForAnything Agent');
	assert.match(connected.help, /Select External agent/);
	const fresh = describeAgentRow({
		session: true, paired: true, agentName: 'GSForAnything Agent', pairingCode: 'ABCD-EFGH', pairingExpiresAt: expires, backend: 'claude',
	}, now);
	assert.equal(fresh.showCode, true);
	assert.equal(fresh.showCopy, true);
	assert.equal(fresh.showDisconnect, true);
	assert.equal(fresh.code, 'ABCD-EFGH');
	assert.equal(fresh.expiry, 'Expires in 15 min');
	assert.match(fresh.help, /keeps working/);
	const waiting = describeAgentRow({ session: true, paired: false, pairingCode: 'WXYZ-2345', pairingExpiresAt: expires }, now);
	assert.equal(waiting.showCode, true);
	assert.match(waiting.status, /Waiting/);
	const failed = describeAgentRow({ session: true, paired: true, agentName: 'GSForAnything Agent', error: 'Could not create a pairing code.' }, now);
	assert.equal(failed.status, 'Could not create a pairing code.');
	assert.equal(failed.help, 'Could not create a pairing code.');
	assert.equal(waiting.showMcp, true);
	assert.equal(describeAgentRow({ session: false }, now).showMcp, false);
});

test('downloaded MCP token outlives the pairing code and does not take the chat slot', async () => {
	const hub = createAgentHub();
	const created = (await handleAgentHttp(hub, req('POST', '/api/agent/sessions'))).body;
	const first = await handleAgentHttp(hub, req('POST', `/api/agent/sessions/${created.sessionId}/mcp`, {
		token: created.browserToken,
		body: {},
	}));
	assert.equal(first.status, 200);
	assert.equal(first.body.sessionId, created.sessionId);
	assert.match(first.body.token, /^[0-9a-f]{64}$/);
	const again = await handleAgentHttp(hub, req('POST', `/api/agent/sessions/${created.sessionId}/mcp`, {
		token: created.browserToken,
		body: {},
	}));
	assert.equal(again.body.token, first.body.token);
	const view = await handleAgentHttp(hub, req('GET', `/api/agent/sessions/${created.sessionId}`, { token: created.browserToken }));
	assert.equal(view.body.paired, false);
	assert.equal(view.body.pairingCode, created.pairingCode);
	assert.equal(view.body.token, undefined);
	const posted = await handleAgentHttp(hub, req('POST', `/api/agent/sessions/${created.sessionId}/messages`, {
		token: first.body.token,
		body: { role: 'assistant', text: 'from the downloaded config' },
	}));
	assert.equal(posted.status, 200);
	const denied = await handleAgentHttp(hub, req('POST', `/api/agent/sessions/${created.sessionId}/mcp`, {
		token: first.body.token,
		body: {},
	}));
	assert.equal(denied.status, 403);
	const paired = await handleAgentHttp(hub, req('POST', '/api/agent/pair', {
		body: { pairingCode: created.pairingCode, agentName: 'Still works' },
	}));
	assert.equal(paired.status, 200);
	const still = await handleAgentHttp(hub, req('GET', `/api/agent/sessions/${created.sessionId}`, { token: first.body.token }));
	assert.equal(still.status, 200);
	assert.equal(still.body.you, 'agent');
	const restored = createAgentHub({ snapshot: hub.exportSnapshot() });
	const after = await handleAgentHttp(restored, req('GET', `/api/agent/sessions/${created.sessionId}`, { token: first.body.token }));
	assert.equal(after.status, 200);
	await handleAgentHttp(restored, req('POST', `/api/agent/sessions/${created.sessionId}/disconnect`, {
		token: created.browserToken,
		body: {},
	}));
	const dead = await handleAgentHttp(restored, req('GET', `/api/agent/sessions/${created.sessionId}`, { token: first.body.token }));
	assert.equal(dead.status, 401);

	const config = mcpClientConfig('https://dev.gsforanything.com', { token: 'config-token', sessionId: created.sessionId });
	assert.equal(config.mcpServers.gsforanything.url, 'https://dev.gsforanything.com/primaryMCP');
	assert.equal(config.mcpServers.gsforanything.headers['X-GS-Session-Id'], created.sessionId);
	assert.equal(JSON.stringify(config).includes(created.pairingCode), false);
	const local = localMcpConfig();
	assert.equal(local.mcpServers.gsforanything.command, 'node');
	assert.match(local.mcpServers.gsforanything.args[0], /gsforanything-mcp\.mjs$/);
	const personalized = personalizeMcpServer('const host = "__GS_HOST__";\nconst token = "__GS_TOKEN__";\nconst sessionId = "__GS_SESSION__";\n', {
		host: 'https://dev.gsforanything.com',
		token: 'config-token',
		sessionId: created.sessionId,
	});
	assert.match(personalized, /https:\/\/dev\.gsforanything\.com/);
	assert.match(personalized, /config-token/);
	assert.equal(personalized.includes('__GS_TOKEN__'), false);
	assert.equal(personalized.includes(created.pairingCode), false);
});

test('theme channel is optional, filterable, and does not satisfy a scene wait', async () => {
	const hub = createAgentHub();
	const created = (await handleAgentHttp(hub, req('POST', '/api/agent/sessions'))).body;
	const paired = (await handleAgentHttp(hub, req('POST', '/api/agent/pair', {
		body: { pairingCode: created.pairingCode, agentName: 'Theme agent' },
	}))).body;
	const id = created.sessionId;
	const sceneMsg = await handleAgentHttp(hub, req('POST', `/api/agent/sessions/${id}/messages`, {
		token: created.browserToken,
		body: { role: 'user', text: 'red box' },
	}));
	assert.equal(sceneMsg.body.message.channel, 'scene');
	const bad = await handleAgentHttp(hub, req('POST', `/api/agent/sessions/${id}/messages`, {
		token: paired.agentToken,
		body: { role: 'assistant', text: 'nope', channel: 'prompt' },
	}));
	assert.equal(bad.status, 400);
	assert.match(bad.body.error, /channel/);

	const themeMsg = await handleAgentHttp(hub, req('POST', `/api/agent/sessions/${id}/messages`, {
		token: created.browserToken,
		body: { role: 'user', text: 'make it warm', channel: 'theme' },
	}));
	assert.equal(themeMsg.body.message.channel, 'theme');
	assert.equal(themeMsg.body.message.source, 'browser');

	const themeEvents = await handleAgentHttp(hub, req('GET', `/api/agent/sessions/${id}/events?after=0&channel=theme`, {
		token: paired.agentToken,
	}));
	assert.deepEqual(themeEvents.body.events.map((ev) => ev.message.text), ['make it warm']);
	assert.ok(themeEvents.body.cursor >= themeMsg.body.cursor);

	const sceneEvents = await handleAgentHttp(hub, req('GET', `/api/agent/sessions/${id}/events?after=0&channel=scene`, {
		token: paired.agentToken,
	}));
	assert.ok(sceneEvents.body.events.some((ev) => ev.message.text === 'red box'));
	assert.equal(sceneEvents.body.events.some((ev) => ev.message.channel === 'theme'), false);

	const all = await handleAgentHttp(hub, req('GET', `/api/agent/sessions/${id}/events?after=0`, { token: paired.agentToken }));
	assert.equal(all.body.events.filter((ev) => ev.type === 'message').length, 2);

	const pending = handleAgentHttp(hub, req('GET', `/api/agent/sessions/${id}/events?after=${themeEvents.body.cursor}&waitMs=2000&waitFor=user&channel=theme`, {
		token: paired.agentToken,
	}));
	await new Promise((resolve) => setTimeout(resolve, 30));
	await handleAgentHttp(hub, req('POST', `/api/agent/sessions/${id}/messages`, {
		token: created.browserToken,
		body: { role: 'user', text: 'scene noise' },
	}));
	await new Promise((resolve) => setTimeout(resolve, 40));
	await handleAgentHttp(hub, req('POST', `/api/agent/sessions/${id}/messages`, {
		token: created.browserToken,
		body: { role: 'user', text: 'theme please', channel: 'theme' },
	}));
	const got = await pending;
	assert.equal(got.body.timedOut, false);
	assert.deepEqual(got.body.events.map((ev) => ev.message.text), ['theme please']);
	assert.equal(got.body.events[0].message.channel, 'theme');

	const replyWait = handleAgentHttp(hub, req('POST', `/api/agent/sessions/${id}/messages`, {
		token: paired.agentToken,
		body: { role: 'assistant', text: 'theme applied', channel: 'theme', waitFor: 'user', waitMs: 300 },
	}));
	await new Promise((resolve) => setTimeout(resolve, 20));
	await handleAgentHttp(hub, req('POST', `/api/agent/sessions/${id}/messages`, {
		token: created.browserToken,
		body: { role: 'user', text: 'still the scene chat' },
	}));
	const ignored = await replyWait;
	assert.equal(ignored.body.timedOut, true);

	const put = await handleAgentHttp(hub, req('PUT', `/api/agent/sessions/${id}/scene`, {
		token: created.browserToken,
		body: {
			revision: 4,
			summary: 'box plus theme',
			codeBlocks: ['scene.add(box)'],
			loaded: false,
			theme: {
				name: 'Warm paper',
				cssVars: { '--dchat-bg': '#f6f1e7', color: 'nope', '--ok': 'yes' },
				customCSS: '#desktop-chat { color: red }',
			},
		},
	}));
	assert.equal(put.status, 200);
	assert.equal(put.body.scene.theme.name, 'Warm paper');
	const read = await handleAgentHttp(hub, req('GET', `/api/agent/sessions/${id}/scene`, { token: paired.agentToken }));
	assert.equal(read.body.scene.theme.cssVars['--dchat-bg'], '#f6f1e7');
	assert.equal(read.body.scene.theme.cssVars['--ok'], 'yes');
	assert.equal(read.body.scene.theme.cssVars.color, undefined);
	assert.equal(read.body.scene.theme.customCSS, '#desktop-chat { color: red }');
	assert.deepEqual(read.body.scene.codeBlocks, ['scene.add(box)']);
	const sceneEvent = (await handleAgentHttp(hub, req('GET', `/api/agent/sessions/${id}/events?after=${got.body.cursor}`, {
		token: paired.agentToken,
	}))).body.events.find((ev) => ev.type === 'scene');
	assert.equal(sceneEvent.scene.theme.name, 'Warm paper');
	assert.equal(sceneEvent.scene.codeBlocks, undefined);

	const info = await handleAgentHttp(hub, req('GET', '/api/agent'));
	assert.match(info.body.channels.theme, /theme-json/);
	assert.match(info.body.routes.find((route) => String(route.path).includes('/events')).path, /channel/);
});

test('mirror posts user then assistant, normalizes vr-exec fences, and appends a log line', async () => {
	const hub = createAgentHub();
	const { server, base } = await listen(hub);
	const home = await mkdtemp(path.join(tmpdir(), 'gs-mirror-'));
	const created = await (await fetch(base + '/api/agent/sessions', { method: 'POST', body: '{}' })).json();
	const run = (args) => new Promise((resolve, reject) => {
		const child = spawn(process.execPath, [script, ...args], {
			env: { ...process.env, GS_AGENT_HOME: home, GS_BASE_URL: base },
		});
		let out = '';
		let err = '';
		child.stdout.on('data', (chunk) => { out += chunk; });
		child.stderr.on('data', (chunk) => { err += chunk; });
		child.on('close', (code) => (code === 0 ? resolve(out) : reject(new Error(err || out || `exit ${code}`))));
	});
	await run(['pair', created.pairingCode, '--base', base, '--name', 'Mirror']);
	const reply = '```vr-exec javascript\nscene.add(box);\n```\n';
	const mirrored = JSON.parse(await run(['mirror', '--user-text', 'add a box', '--reply-text', reply, '--channel', 'theme']));
	assert.equal(mirrored.ok, true);
	assert.equal(mirrored.channel, 'theme');
	assert.equal(mirrored.posted, 2);
	const events = await (await fetch(`${base}/api/agent/sessions/${created.sessionId}/events?after=0&channel=theme`, {
		headers: { authorization: `Bearer ${created.browserToken}` },
	})).json();
	assert.equal(events.events[0].message.role, 'user');
	assert.equal(events.events[0].message.text, 'add a box');
	assert.equal(events.events[0].message.channel, 'theme');
	assert.equal(events.events[1].message.role, 'assistant');
	assert.equal(events.events[1].message.text, '```vr-exec\nscene.add(box);\n```\n');
	const log = await readFile(path.join(home, 'mirror-log.jsonl'), 'utf8');
	const line = JSON.parse(log.trim().split('\n').at(-1));
	assert.equal(line.channel, 'theme');
	assert.equal(line.userText, 'add a box');
	assert.equal(line.replyText, '```vr-exec\nscene.add(box);\n```\n');
	assert.equal(line.sessionId, created.sessionId);
	const sceneOnly = JSON.parse(await run(['mirror', '--reply-text', '```vr-exec python\npass\n```']));
	assert.equal(sceneOnly.channel, 'scene');
	assert.equal(sceneOnly.posted, 1);
	server.close();
});

test('chat webhook fires for a browser message and pending lists it until gs_reply', async () => {
	const posts = [];
	const hub = createAgentHub({
		fetchImpl: async (url, init) => {
			posts.push({ url, headers: init.headers, body: JSON.parse(init.body) });
			return { ok: true, status: 204 };
		},
	});
	const created = await handleAgentHttp(hub, req('POST', '/api/agent/sessions'));
	const browser = created.body.browserToken;
	const id = created.body.sessionId;
	const paired = await handleAgentHttp(hub, req('POST', '/api/agent/pair', {
		body: { pairingCode: created.body.pairingCode, agentName: 'Gamebot1' },
	}));
	const agent = paired.body.agentToken;
	const saved = await handleAgentHttp(hub, req('POST', `/api/agent/sessions/${id}/chat-webhook`, {
		token: agent,
		body: { url: 'https://hooks.example/gs' },
	}));
	assert.equal(saved.status, 200);
	assert.equal(saved.body.url, 'https://hooks.example/gs');
	assert.equal(saved.body.chatWebhookHasSecret, false);
	assert.equal(saved.body.secret, undefined);
	const user = await handleAgentHttp(hub, req('POST', `/api/agent/sessions/${id}/messages`, {
		token: browser,
		body: { role: 'user', text: 'make a blue cube' },
	}));
	assert.equal(user.status, 200);
	assert.equal(posts.length, 1);
	assert.equal(posts[0].url, 'https://hooks.example/gs');
	assert.equal(posts[0].headers.authorization, undefined);
	assert.equal(posts[0].body.text, 'make a blue cube');
	assert.equal(posts[0].body.messageId, user.body.message.id);
	assert.equal(posts[0].body.pairing.sessionId, id);
	assert.equal(posts[0].body.pairing.agentName, 'Gamebot1');
	const pending = await handleAgentHttp(hub, req('GET', `/api/agent/sessions/${id}/chat-pending`, { token: agent }));
	assert.equal(pending.body.messages.length, 1);
	assert.equal(pending.body.messages[0].text, 'make a blue cube');
	await handleAgentHttp(hub, req('POST', `/api/agent/sessions/${id}/messages`, {
		token: agent,
		body: { role: 'assistant', text: 'Added a blue cube.' },
	}));
	const after = await handleAgentHttp(hub, req('GET', `/api/agent/sessions/${id}/chat-pending`, { token: agent }));
	assert.equal(after.body.messages.length, 0);
	const bad = await handleAgentHttp(hub, req('POST', `/api/agent/sessions/${id}/chat-webhook`, {
		token: agent,
		body: { url: 'ftp://example.com/hook' },
	}));
	assert.equal(bad.status, 400);
});

function assertNoSecretLeak(value, secret) {
	const text = JSON.stringify(value);
	assert.equal(text.includes(secret), false, 'secret leaked in API payload');
	assert.equal(Object.prototype.hasOwnProperty.call(value || {}, 'secret'), false);
	assert.equal(Object.prototype.hasOwnProperty.call(value || {}, 'chatWebhookSecret'), false);
}

test('chat webhook secret is stored, sent as Bearer, and never echoed', async () => {
	const secret = 'cursor-hook-key-do-not-leak';
	const posts = [];
	const hub = createAgentHub({
		fetchImpl: async (url, init) => {
			posts.push({ url, headers: { ...init.headers }, body: JSON.parse(init.body) });
			return { ok: true, status: 204 };
		},
	});
	const created = await handleAgentHttp(hub, req('POST', '/api/agent/sessions'));
	const browser = created.body.browserToken;
	const id = created.body.sessionId;
	const paired = await handleAgentHttp(hub, req('POST', '/api/agent/pair', {
		body: { pairingCode: created.body.pairingCode, agentName: 'Hookbot' },
	}));
	const agent = paired.body.agentToken;

	const saved = await handleAgentHttp(hub, req('POST', `/api/agent/sessions/${id}/chat-webhook`, {
		token: agent,
		body: { url: 'https://hooks.example/secure', secret },
	}));
	assert.equal(saved.status, 200);
	assert.equal(saved.body.url, 'https://hooks.example/secure');
	assert.equal(saved.body.chatWebhookHasSecret, true);
	assertNoSecretLeak(saved.body, secret);

	const session = await handleAgentHttp(hub, req('GET', `/api/agent/sessions/${id}`, { token: browser }));
	assert.equal(session.body.chatWebhook, 'https://hooks.example/secure');
	assert.equal(session.body.chatWebhookHasSecret, true);
	assertNoSecretLeak(session.body, secret);

	const sceneMsg = await handleAgentHttp(hub, req('POST', `/api/agent/sessions/${id}/messages`, {
		token: browser,
		body: { role: 'user', text: 'wake the agent', channel: 'scene' },
	}));
	assert.equal(sceneMsg.status, 200);
	assert.equal(posts.length, 1);
	assert.equal(posts[0].headers.authorization, `Bearer ${secret}`);
	assert.equal(posts[0].body.channel, 'scene');
	assertNoSecretLeak(sceneMsg.body, secret);

	const botMsg = await handleAgentHttp(hub, req('POST', `/api/agent/sessions/${id}/messages`, {
		token: browser,
		body: { role: 'user', text: 'GS_CHATBOT_TURN pete', channel: 'chatbot', botId: 'bot_1', botName: 'Pete' },
	}));
	assert.equal(botMsg.status, 200);
	assert.equal(posts.length, 2);
	assert.equal(posts[1].headers.authorization, `Bearer ${secret}`);
	assert.equal(posts[1].body.channel, 'chatbot');
	assertNoSecretLeak(botMsg.body, secret);

	const events = await handleAgentHttp(hub, req('GET', `/api/agent/sessions/${id}/events?after=0`, { token: agent }));
	assertNoSecretLeak(events.body, secret);

	const urlOnly = await handleAgentHttp(hub, req('POST', `/api/agent/sessions/${id}/chat-webhook`, {
		token: agent,
		body: { url: 'https://hooks.example/secure-2' },
	}));
	assert.equal(urlOnly.status, 200);
	assert.equal(urlOnly.body.url, 'https://hooks.example/secure-2');
	assert.equal(urlOnly.body.chatWebhookHasSecret, true);
	assertNoSecretLeak(urlOnly.body, secret);

	await handleAgentHttp(hub, req('POST', `/api/agent/sessions/${id}/messages`, {
		token: browser,
		body: { role: 'user', text: 'still signed' },
	}));
	assert.equal(posts.at(-1).url, 'https://hooks.example/secure-2');
	assert.equal(posts.at(-1).headers.authorization, `Bearer ${secret}`);

	const restored = createAgentHub({
		snapshot: hub.exportSnapshot(),
		fetchImpl: async (url, init) => {
			posts.push({ url, headers: { ...init.headers }, body: JSON.parse(init.body) });
			return { ok: true, status: 204 };
		},
	});
	const restoredView = await handleAgentHttp(restored, req('GET', `/api/agent/sessions/${id}`, { token: agent }));
	assert.equal(restoredView.body.chatWebhookHasSecret, true);
	assertNoSecretLeak(restoredView.body, secret);
	await handleAgentHttp(restored, req('POST', `/api/agent/sessions/${id}/messages`, {
		token: browser,
		body: { role: 'user', text: 'after restore' },
	}));
	assert.equal(posts.at(-1).headers.authorization, `Bearer ${secret}`);

	const clearedSecret = await handleAgentHttp(hub, req('POST', `/api/agent/sessions/${id}/chat-webhook`, {
		token: agent,
		body: { url: 'https://hooks.example/secure-2', secret: '' },
	}));
	assert.equal(clearedSecret.status, 200);
	assert.equal(clearedSecret.body.chatWebhookHasSecret, false);
	assertNoSecretLeak(clearedSecret.body, secret);
	await handleAgentHttp(hub, req('POST', `/api/agent/sessions/${id}/messages`, {
		token: browser,
		body: { role: 'user', text: 'unsigned now' },
	}));
	assert.equal(posts.at(-1).headers.authorization, undefined);

	await handleAgentHttp(hub, req('POST', `/api/agent/sessions/${id}/chat-webhook`, {
		token: agent,
		body: { url: 'https://hooks.example/secure-2', secret },
	}));
	const cleared = await handleAgentHttp(hub, req('POST', `/api/agent/sessions/${id}/chat-webhook`, {
		token: agent,
		body: { url: '' },
	}));
	assert.equal(cleared.status, 200);
	assert.equal(cleared.body.url, '');
	assert.equal(cleared.body.chatWebhookHasSecret, false);
	assertNoSecretLeak(cleared.body, secret);
	const afterClear = await handleAgentHttp(hub, req('GET', `/api/agent/sessions/${id}`, { token: agent }));
	assert.equal(afterClear.body.chatWebhook, '');
	assert.equal(afterClear.body.chatWebhookHasSecret, false);
	assertNoSecretLeak(afterClear.body, secret);

	const badSecret = await handleAgentHttp(hub, req('POST', `/api/agent/sessions/${id}/chat-webhook`, {
		token: agent,
		body: { url: 'https://hooks.example/secure', secret: 12 },
	}));
	assert.equal(badSecret.status, 400);

	const info = await handleAgentHttp(hub, req('GET', '/api/agent'));
	const route = info.body.routes.find((row) => row.path === '/api/agent/sessions/:id/chat-webhook');
	assert.equal(route.body.secret, 'optional-bearer-key');
	assert.match(route.note, /Authorization: Bearer/);
	assert.match(route.note, /chatWebhookHasSecret/);
	assertNoSecretLeak(info.body, secret);
});

test('theme tab sends external-agent replies through the theme applier', async () => {
	const main = await readFile(path.join(root, 'site-source/main.js'), 'utf8');
	const link = await readFile(path.join(root, 'site-source/agentLink.js'), 'utf8');
	assert.equal(main.includes('Theme chat still uses a cloud model'), false);
	assert.match(main, /themeAnswersWithAgent\(\)/);
	assert.match(main, /sceneAgent\(\)\.waitForAssistant\('user', userContent \|\| '\(attached files\)', themeAgentWaitMs\(\), \{ channel: 'theme' \}\)/);
	assert.match(main, /onThemeAssistant: \(text\) => \{\s*applyThemeReply\(text\);/);
	assert.match(main, /function applyThemeReply\(raw/);
	assert.match(link, /if \(channel === "theme"\)/);
	assert.match(link, /hooks\.onThemeAssistant\?\.\(message\.text/);
	assert.equal(link.includes('executeVrCode'), false);
});

test('two sessions stay independent and chatbot turns keep botId', async () => {
	const hub = createAgentHub({ storeLabel: 'memory' });
	const main = (await handleAgentHttp(hub, req('POST', '/api/agent/sessions'))).body;
	const bots = (await handleAgentHttp(hub, req('POST', '/api/agent/sessions'))).body;
	assert.notEqual(main.sessionId, bots.sessionId);
	const mainAgent = (await handleAgentHttp(hub, req('POST', '/api/agent/pair', {
		body: { pairingCode: main.pairingCode, agentName: 'Scene agent' },
	}))).body;
	const botAgent = (await handleAgentHttp(hub, req('POST', '/api/agent/pair', {
		body: { pairingCode: bots.pairingCode, agentName: 'Bot agent' },
	}))).body;

	await handleAgentHttp(hub, req('POST', `/api/agent/sessions/${main.sessionId}/messages`, {
		token: main.browserToken,
		body: { role: 'user', text: 'add a red box' },
	}));
	const pete = await handleAgentHttp(hub, req('POST', `/api/agent/sessions/${bots.sessionId}/messages`, {
		token: bots.browserToken,
		body: { role: 'user', text: 'GS_CHATBOT_TURN pete', channel: 'chatbot', botId: 'bot_1', botName: 'Pete' },
	}));
	assert.equal(pete.status, 200);
	assert.equal(pete.body.message.botId, 'bot_1');
	assert.equal(pete.body.message.botName, 'Pete');
	const mira = await handleAgentHttp(hub, req('POST', `/api/agent/sessions/${bots.sessionId}/messages`, {
		token: bots.browserToken,
		body: { role: 'user', text: 'GS_CHATBOT_TURN mira', channel: 'chatbot', botId: 'bot_2', botName: 'Mira' },
	}));
	assert.equal(mira.body.message.botId, 'bot_2');

	const mainEvents = await handleAgentHttp(hub, req('GET', `/api/agent/sessions/${main.sessionId}/events?after=0`, {
		token: mainAgent.agentToken,
	}));
	assert.equal(mainEvents.body.events.some((ev) => ev.message?.channel === 'chatbot'), false);

	const shared = (await handleAgentHttp(hub, req('POST', '/api/agent/sessions', { body: {} }))).body;
	assert.equal(shared.chatbotOnly, undefined);
	const sharedAgent = (await handleAgentHttp(hub, req('POST', '/api/agent/pair', {
		body: { pairingCode: shared.pairingCode, agentName: 'chatbottest' },
	}))).body;
	await handleAgentHttp(hub, req('POST', `/api/agent/sessions/${shared.sessionId}/messages`, {
		token: shared.browserToken,
		body: { role: 'user', text: 'add a green sphere' },
	}));
	await handleAgentHttp(hub, req('POST', `/api/agent/sessions/${shared.sessionId}/messages`, {
		token: shared.browserToken,
		body: { role: 'user', text: 'GS_CHATBOT_TURN elena', channel: 'chatbot', botId: 'bot_1', botName: 'Elena' },
	}));
	const sceneWait = await handleAgentHttp(hub, req('GET', `/api/agent/sessions/${shared.sessionId}/events?after=0&channel=scene&waitFor=user`, {
		token: sharedAgent.agentToken,
	}));
	assert.equal(sceneWait.body.events.some((ev) => ev.message?.text === 'add a green sphere'), true);
	assert.equal(sceneWait.body.events.some((ev) => String(ev.message?.text || '').startsWith('GS_CHATBOT_TURN')), false);
	const chatbotWait = await handleAgentHttp(hub, req('GET', `/api/agent/sessions/${shared.sessionId}/events?after=0&channel=chatbot&waitFor=user`, {
		token: sharedAgent.agentToken,
	}));
	assert.equal(chatbotWait.body.events.some((ev) => String(ev.message?.text || '').startsWith('GS_CHATBOT_TURN')), true);
	const scenePending = await handleAgentHttp(hub, req('GET', `/api/agent/sessions/${shared.sessionId}/chat-pending?channel=scene`, {
		token: sharedAgent.agentToken,
	}));
	assert.equal(scenePending.body.messages.length, 1);
	assert.equal(scenePending.body.messages[0].text, 'add a green sphere');
	const chatbotPending = await handleAgentHttp(hub, req('GET', `/api/agent/sessions/${shared.sessionId}/chat-pending?channel=chatbot`, {
		token: sharedAgent.agentToken,
	}));
	assert.equal(chatbotPending.body.messages.length, 1);
	const sceneReply = await handleAgentHttp(hub, req('POST', `/api/agent/sessions/${shared.sessionId}/messages`, {
		token: sharedAgent.agentToken,
		body: { role: 'assistant', text: 'Added a green sphere.' },
	}));
	assert.equal(sceneReply.body.message.channel, 'scene');
	const chatbotStill = await handleAgentHttp(hub, req('GET', `/api/agent/sessions/${shared.sessionId}/chat-pending?channel=chatbot`, {
		token: sharedAgent.agentToken,
	}));
	assert.equal(chatbotStill.body.messages.length, 1);
	const chatbotReply = await handleAgentHttp(hub, req('POST', `/api/agent/sessions/${shared.sessionId}/messages`, {
		token: sharedAgent.agentToken,
		body: { role: 'assistant', text: 'Hey! What are we building?', channel: 'chatbot', botId: 'bot_1', botName: 'Elena' },
	}));
	assert.equal(chatbotReply.body.message.channel, 'chatbot');
	const sceneCleared = await handleAgentHttp(hub, req('GET', `/api/agent/sessions/${shared.sessionId}/chat-pending?channel=scene`, {
		token: sharedAgent.agentToken,
	}));
	assert.equal(sceneCleared.body.messages.length, 0);
	const chatbotCleared = await handleAgentHttp(hub, req('GET', `/api/agent/sessions/${shared.sessionId}/chat-pending?channel=chatbot`, {
		token: sharedAgent.agentToken,
	}));
	assert.equal(chatbotCleared.body.messages.length, 0);
	assert.equal(mainEvents.body.events.some((ev) => ev.message?.text === 'add a red box'), true);

	const pending = await handleAgentHttp(hub, req('GET', `/api/agent/sessions/${bots.sessionId}/chat-pending?channel=chatbot`, {
		token: botAgent.agentToken,
	}));
	assert.deepEqual(pending.body.messages.map((row) => row.botId), ['bot_1', 'bot_2']);

	await handleAgentHttp(hub, req('POST', `/api/agent/sessions/${bots.sessionId}/messages`, {
		token: botAgent.agentToken,
		body: { role: 'assistant', text: 'Aye.', channel: 'chatbot', botId: 'bot_1', botName: 'Pete' },
	}));
	const still = await handleAgentHttp(hub, req('GET', `/api/agent/sessions/${bots.sessionId}/chat-pending?channel=chatbot`, {
		token: botAgent.agentToken,
	}));
	assert.deepEqual(still.body.messages.map((row) => row.botId), ['bot_2']);

	const bad = await handleAgentHttp(hub, req('POST', `/api/agent/sessions/${bots.sessionId}/messages`, {
		token: bots.browserToken,
		body: { role: 'user', text: 'nope', channel: 'chatbot', botId: 'bad id' },
	}));
	assert.equal(bad.status, 400);

	const gone = await handleAgentHttp(hub, req('DELETE', `/api/agent/sessions/${bots.sessionId}`, { token: bots.browserToken }));
	assert.equal(gone.body.deleted, true);
	const missing = await handleAgentHttp(hub, req('GET', `/api/agent/sessions/${bots.sessionId}`, { token: bots.browserToken }));
	assert.equal(missing.status, 404);
	const stillMain = await handleAgentHttp(hub, req('GET', `/api/agent/sessions/${main.sessionId}`, { token: main.browserToken }));
	assert.equal(stillMain.status, 200);
	assert.equal(stillMain.body.paired, true);
});

test('chatbot mirror aliases land on the chatbot channel with the bot id', async () => {
	const hub = createAgentHub();
	const created = hub.createSession('203.0.113.9');
	const paired = hub.pair(created.pairingCode, 'mirror-bot', '203.0.113.9');
	const posted = await handleAgentHttp(hub, req('POST', `/api/agent/sessions/${created.sessionId}/messages`, {
		token: paired.agentToken,
		body: { role: 'user', text: 'hello from grok', channel: 'chatbot', chatbotId: 'bot_elena', chatbotName: 'Elena' },
	}));
	assert.equal(posted.status, 200);
	assert.equal(posted.body.message.channel, 'chatbot');
	assert.equal(posted.body.message.botId, 'bot_elena');
	assert.equal(posted.body.message.chatbotId, 'bot_elena');
	assert.equal(posted.body.message.chatbotName, 'Elena');
	const reply = await handleAgentHttp(hub, req('POST', `/api/agent/sessions/${created.sessionId}/messages`, {
		token: paired.agentToken,
		body: { role: 'assistant', text: 'Hi, I am Elena.', channel: 'chatbot', chatbotName: 'Elena', replyTo: posted.body.message.id },
	}));
	assert.equal(reply.body.message.replyTo, posted.body.message.id);
	const scene = await handleAgentHttp(hub, req('GET', `/api/agent/sessions/${created.sessionId}/events?after=0&channel=scene`, {
		token: created.browserToken,
	}));
	assert.equal(scene.body.events.some((ev) => ev.message?.text === 'hello from grok'), false);
	const bots = await handleAgentHttp(hub, req('GET', `/api/agent/sessions/${created.sessionId}/events?after=0&channel=chatbot&chatbotName=Elena`, {
		token: created.browserToken,
	}));
	assert.equal(bots.body.events.filter((ev) => ev.message?.channel === 'chatbot').length, 2);
});

test('worker memory hub can create two agent sessions', async () => {
	const worker = (await import('../../worker/index.js')).default;
	const first = await worker.fetch(new Request('https://gs.example/api/agent/sessions', {
		method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}',
	}), {});
	const second = await worker.fetch(new Request('https://gs.example/api/agent/sessions', {
		method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}',
	}), {});
	const a = await first.json();
	const b = await second.json();
	assert.equal(first.status, 200);
	assert.equal(second.status, 200);
	assert.notEqual(a.sessionId, b.sessionId);
	const discovery = await worker.fetch(new Request('https://gs.example/api/agent'), {});
	const doc = await discovery.json();
	assert.match(doc.channels.chatbot, /botId/);
});
