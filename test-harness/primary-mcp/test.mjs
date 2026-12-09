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

async function rpc(base, body, sessionId, accept = 'application/json, text/event-stream') {
	const headers = { 'content-type': 'application/json', accept };
	if (sessionId) headers['mcp-session-id'] = sessionId;
	const res = await fetch(`${base}/primaryMCP`, { method: 'POST', headers, body: JSON.stringify(body) });
	const text = await res.text();
	let json = null;
	try { json = text ? JSON.parse(text) : null; } catch { json = null; }
	return { status: res.status, session: res.headers.get('mcp-session-id'), json, text };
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
