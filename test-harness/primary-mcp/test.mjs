// Streamable HTTP MCP: initialize, tools/list, pairing required, and a mirrored scene line.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { createAgentHub } from '../../site-source/agentHub.js';
import { attachPrimaryMcp } from '../../site-source/primaryMcpNode.js';
import { MCP_TOOLS } from '../../site-source/primaryMcp.js';
import { TOOLS } from '../../skills/gsforanything/scripts/gs-agent.mjs';

test('hosted tools match the stdio server schemas', () => {
	assert.deepEqual(MCP_TOOLS, TOOLS);
});

async function listen(hub) {
	const app = express();
	app.use(express.json({ limit: '1mb' }));
	attachPrimaryMcp(app, hub, {
		prompts: () => ({ systemPrompt: 'scene rules', fixCodePrompt: 'fix', themePrompt: 'theme', chatPromptRequired: 'required', maxCustomPromptChars: 40000 }),
	});
	const server = app.listen(0, '127.0.0.1');
	await new Promise((resolve) => server.once('listening', resolve));
	const base = `http://127.0.0.1:${server.address().port}`;
	return { server, base };
}

async function rpc(base, body, sessionId, accept = 'application/json, text/event-stream', extraHeaders = {}, path = '/primaryMCP') {
	const headers = { 'content-type': 'application/json', accept, ...extraHeaders };
	if (sessionId) headers['mcp-session-id'] = sessionId;
	const res = await fetch(`${base}${path}`, { method: 'POST', headers, body: JSON.stringify(body) });
	const text = await res.text();
	let json = null;
	try { json = text ? JSON.parse(text) : null; } catch { json = null; }
	return { status: res.status, session: res.headers.get('mcp-session-id'), json, text, contentType: res.headers.get('content-type') };
}

test('initialize, tools/list, and scene calls require a pairing code', async () => {
	const hub = createAgentHub();
	const { server, base } = await listen(hub);
	try {
		const html = await fetch(`${base}/primaryMCP`, { headers: { accept: 'text/html' } });
		const page = await html.text();
		assert.equal(html.status, 200);
		assert.match(html.headers.get('content-type'), /text\/html/);
		assert.match(page, /GS primary MCP/);
		assert.match(page, /https:\/\/gsforanything\.com\/primaryMCP/);
		assert.match(html.headers.get('access-control-allow-origin'), /\*/);

		const manifest = await fetch(`${base}/primaryMCP/manifest.json`);
		const card = await manifest.json();
		assert.equal(card.name, 'gsforanything');
		assert.equal(card.transport, 'streamable-http');
		assert.equal(card.version, '1.0.0');
		assert.match(card.url, /\/primaryMCP$/);
		assert.ok(card.tools.some((tool) => tool.name === 'gs_pair'));

		const files = await fetch(`${base}/primaryMCP/files/`);
		const index = await files.text();
		assert.match(index, /gs-agent\.mjs/);
		assert.match(index, /gsforanything-mcp\.zip/);
		const source = await fetch(`${base}/primaryMCP/files/gs-agent.mjs`);
		assert.equal(source.status, 200);
		assert.match(await source.text(), /gs_pair/);
		const zip = Buffer.from(await (await fetch(`${base}/primaryMCP/files/gsforanything-mcp.zip`)).arrayBuffer());
		assert.equal(zip.subarray(0, 2).toString(), 'PK');
		assert.ok(zip.includes(Buffer.from('gs-agent.mjs')));

		const missing = await rpc(base, { jsonrpc: '2.0', id: 9, method: 'tools/list' });
		assert.equal(missing.status, 400);

		const init = await rpc(base, {
			jsonrpc: '2.0', id: 1, method: 'initialize',
			params: { protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 'test', version: '0' } },
		});
		assert.equal(init.status, 200);
		assert.match(init.session, /^mcp_[a-f0-9]{32}$/);
		assert.equal(init.json.result.serverInfo.name, 'gsforanything');
		assert.equal(init.json.result.protocolVersion, '2025-03-26');
		await rpc(base, { jsonrpc: '2.0', method: 'notifications/initialized' }, init.session);

		const listed = await rpc(base, { jsonrpc: '2.0', id: 2, method: 'tools/list' }, init.session);
		const names = listed.json.result.tools.map((tool) => tool.name);
		for (const name of ['gs_pair', 'gs_send', 'gs_mirror', 'gs_status', 'gs_wait', 'gs_reply', 'gs_scene', 'gs_prompts', 'gs_transcript', 'gs_disconnect']) {
			assert.ok(names.includes(name), names.join(','));
		}
		assert.deepEqual(listed.json.result.tools, TOOLS);

		const blocked = await rpc(base, { jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'gs_scene', arguments: {} } }, init.session);
		assert.equal(blocked.status, 200);
		assert.equal(blocked.json.result.isError, true);
		assert.match(blocked.json.result.content[0].text, /Not paired/);

		const bad = await rpc(base, { jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name: 'gs_pair', arguments: { pairingCode: 'ZZZZ-ZZZZ' } } }, init.session);
		assert.equal(bad.json.result.isError, true);

		const created = hub.createSession('127.0.0.1');
		const paired = await rpc(base, {
			jsonrpc: '2.0', id: 5, method: 'tools/call',
			params: { name: 'gs_pair', arguments: { pairingCode: created.pairingCode, agentName: 'MCP test' } },
		}, init.session);
		assert.equal(paired.json.result.isError, false, paired.json.result.content?.[0]?.text);
		const pairBody = JSON.parse(paired.json.result.content[0].text);
		assert.equal(pairBody.paired, true);
		assert.equal(pairBody.sessionId, created.sessionId);
		assert.equal(pairBody.agentToken, undefined);

		const sent = await rpc(base, {
			jsonrpc: '2.0', id: 6, method: 'tools/call',
			params: { name: 'gs_send', arguments: { text: 'hello from primary MCP' } },
		}, init.session);
		assert.equal(sent.json.result.isError, false, sent.json.result.content?.[0]?.text);

		const mirror = await rpc(base, {
			jsonrpc: '2.0', id: 7, method: 'tools/call',
			params: { name: 'gs_mirror', arguments: { replyText: '```vr-exec javascript\nmarker.position.set(0, 1, -2);\n```' } },
		}, init.session);
		assert.equal(mirror.json.result.isError, false, mirror.json.result.content?.[0]?.text);
		const mirrored = JSON.parse(mirror.json.result.content[0].text);
		assert.equal(mirrored.posted, 1);
		assert.match(mirrored.results[0].message.text, /```vr-exec\n/);

		const events = await hub.getEvents(created.sessionId, created.browserToken, 0, 0, '', null, '');
		const texts = events.events.filter((ev) => ev.type === 'message').map((ev) => ev.message.text);
		assert.ok(texts.some((text) => text.includes('hello from primary MCP')));
		assert.ok(texts.some((text) => text.includes('```vr-exec\n')));

		const other = await rpc(base, {
			jsonrpc: '2.0', id: 1, method: 'initialize',
			params: { protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 'other', version: '0' } },
		});
		const sneaky = await rpc(base, {
			jsonrpc: '2.0', id: 8, method: 'tools/call',
			params: { name: 'gs_send', arguments: { text: 'should not land' } },
		}, other.session);
		assert.equal(sneaky.json.result.isError, true);
		const after = await hub.getEvents(created.sessionId, created.browserToken, 0, 0, '', null, '');
		assert.equal(after.events.filter((ev) => ev.message?.text === 'should not land').length, 0);

		const ac = new AbortController();
		const sse = await fetch(`${base}/primaryMCP`, { headers: { accept: 'text/event-stream', 'mcp-session-id': init.session }, signal: ac.signal });
		assert.equal(sse.status, 200);
		assert.match(sse.headers.get('content-type'), /text\/event-stream/);
		ac.abort();
	} finally {
		server.closeAllConnections?.();
		server.close();
	}
});

test('streamable HTTP negotiates protocol, batches, and auth headers', async () => {
	const hub = createAgentHub();
	const { server, base } = await listen(hub);
	try {
		const latest = await rpc(base, {
			jsonrpc: '2.0', id: 1, method: 'initialize',
			params: { protocolVersion: '2025-11-25', capabilities: {}, clientInfo: { name: 'inspector', version: '0' } },
		});
		assert.equal(latest.status, 200);
		assert.equal(latest.json.result.protocolVersion, '2025-11-25');
		assert.equal(latest.json.result.serverInfo.name, 'gsforanything');
		assert.ok(latest.json.result.instructions);
		await rpc(base, { jsonrpc: '2.0', method: 'notifications/initialized' }, latest.session);

		const offered = await rpc(base, {
			jsonrpc: '2.0', id: 1, method: 'initialize',
			params: { protocolVersion: '1999-01-01', capabilities: {}, clientInfo: { name: 'old', version: '0' } },
		});
		assert.equal(offered.status, 200);
		assert.equal(offered.json.result.protocolVersion, '2025-11-25');

		const badHeader = await rpc(base, { jsonrpc: '2.0', id: 2, method: 'ping' }, latest.session, 'application/json, text/event-stream', {
			'mcp-protocol-version': '1999-01-01',
		});
		assert.equal(badHeader.status, 400);
		assert.equal(badHeader.json.error.code, -32602);

		const ping = await rpc(base, { jsonrpc: '2.0', id: 2, method: 'ping' }, latest.session, 'application/json, text/event-stream', {
			'mcp-protocol-version': '2025-11-25',
		});
		assert.equal(ping.status, 200);
		assert.deepEqual(ping.json.result, {});

		const batchRejected = await rpc(base, [
			{ jsonrpc: '2.0', id: 3, method: 'ping' },
			{ jsonrpc: '2.0', id: 4, method: 'ping' },
		], latest.session);
		assert.equal(batchRejected.status, 400);
		assert.equal(batchRejected.json.error.code, -32600);

		const march = await rpc(base, {
			jsonrpc: '2.0', id: 1, method: 'initialize',
			params: { protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 'batch', version: '0' } },
		});
		const batchOk = await rpc(base, [
			{ jsonrpc: '2.0', id: 8, method: 'ping' },
			{ jsonrpc: '2.0', id: 9, method: 'tools/list' },
		], march.session, 'application/json');
		assert.equal(batchOk.status, 200);
		assert.ok(Array.isArray(batchOk.json));
		assert.equal(batchOk.json[0].id, 8);
		assert.ok(batchOk.json[1].result.tools.length > 0);

		const sseOnly = await rpc(base, { jsonrpc: '2.0', id: 5, method: 'ping' }, latest.session, 'text/event-stream');
		assert.equal(sseOnly.status, 200);
		assert.match(sseOnly.contentType, /text\/event-stream/);
		assert.match(sseOnly.text, /event: message/);
		assert.match(sseOnly.text, /"id":5/);

		const unacceptable = await rpc(base, { jsonrpc: '2.0', id: 6, method: 'ping' }, latest.session, 'text/plain');
		assert.equal(unacceptable.status, 406);

		const badOrigin = await fetch(`${base}/primaryMCP`, {
			method: 'POST',
			headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', origin: 'not a url' },
			body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'ping' }),
		});
		assert.equal(badOrigin.status, 403);
		const browserOrigin = await rpc(base, {
			jsonrpc: '2.0', id: 1, method: 'initialize',
			params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'browser', version: '0' } },
		}, null, 'application/json, text/event-stream', { origin: 'https://example.com' });
		assert.equal(browserOrigin.status, 200);
		assert.equal(browserOrigin.json.result.protocolVersion, '2025-06-18');

		const resources = await rpc(base, { jsonrpc: '2.0', id: 7, method: 'resources/list' }, latest.session);
		assert.deepEqual(resources.json.result, { resources: [] });
		const prompts = await rpc(base, { jsonrpc: '2.0', id: 8, method: 'prompts/list' }, latest.session);
		assert.deepEqual(prompts.json.result, { prompts: [] });
		const harmless = await rpc(base, { jsonrpc: '2.0', id: 9, method: 'tools/call', params: { name: 'gs_prompts', arguments: {} } }, latest.session);
		assert.equal(harmless.json.result.isError, false, harmless.json.result?.content?.[0]?.text);
		assert.match(harmless.json.result.content[0].text, /scene rules/);

		const removed = await fetch(`${base}/primaryMCP`, { method: 'DELETE', headers: { 'mcp-session-id': latest.session } });
		assert.equal(removed.status, 204);
		const gone = await rpc(base, { jsonrpc: '2.0', id: 10, method: 'ping' }, latest.session);
		assert.equal(gone.status, 404);
		assert.equal(gone.json.error.code, -32001);

		const created = hub.createSession('127.0.0.1');
		const paired = hub.pair(created.pairingCode, 'token client', '127.0.0.1');
		assert.equal(paired.ok, true);
		const tokenInit = await rpc(base, {
			jsonrpc: '2.0', id: 1, method: 'initialize',
			params: { protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 'token', version: '0' } },
		}, null, 'application/json, text/event-stream', {
			authorization: `Bearer ${paired.agentToken}`,
			'x-gs-session-id': paired.sessionId,
		});
		const status = await rpc(base, { jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'gs_status', arguments: {} } }, tokenInit.session);
		assert.equal(status.json.result.isError, false, status.json.result?.content?.[0]?.text);
		assert.match(status.json.result.content[0].text, /token client/);

		const sseRes = await fetch(`${base}/primaryMCP/sse`, { headers: { accept: 'text/event-stream' } });
		assert.equal(sseRes.status, 200);
		const reader = sseRes.body.getReader();
		const decoder = new TextDecoder();
		let buf = '';
		const deadline = Date.now() + 3000;
		while (!buf.includes('event: endpoint') && Date.now() < deadline) {
			const chunk = await reader.read();
			if (chunk.done) break;
			buf += decoder.decode(chunk.value, { stream: true });
		}
		const endpoint = buf.split('\n').map((line) => line.trim()).find((line) => line.startsWith('data:'))?.slice(5).trim();
		assert.match(endpoint, /\/primaryMCP\/message\?sessionId=mcp_/);
		const legacyInit = await fetch(endpoint, {
			method: 'POST',
			headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
			body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 'legacy', version: '0' } } }),
		});
		assert.equal(legacyInit.status, 202);
		let rest = '';
		const deadline2 = Date.now() + 3000;
		while (!rest.includes('"protocolVersion"') && Date.now() < deadline2) {
			const chunk = await reader.read();
			if (chunk.done) break;
			rest += decoder.decode(chunk.value, { stream: true });
		}
		assert.match(rest, /event: message/);
		assert.match(rest, /"protocolVersion":"2025-03-26"/);
		await reader.cancel();
	} finally {
		server.closeAllConnections?.();
		server.close();
	}
});
