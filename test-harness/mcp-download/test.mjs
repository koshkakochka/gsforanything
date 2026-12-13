// The downloaded stdio server lists the hosted tools and posts scene changes
// to the GS session API. No browser.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { spawn } from 'node:child_process';
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { MCP_TOOLS } from '../../site-source/primaryMcp.js';
import { personalizeMcpServer, mcpbManifest, mcpbZip } from '../../site-source/mcpBundle.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const templatePath = path.join(root, 'site-source/mcp-download/gsforanything-mcp.template.mjs');

function listen(handler) {
	const server = http.createServer(handler);
	return new Promise((resolve) => {
		server.listen(0, '127.0.0.1', () => resolve({ server, port: server.address().port }));
	});
}

test('bundled server lists every hosted tool and posts an environment change', async () => {
	const template = await readFile(templatePath, 'utf8');
	assert.match(template, /claude_desktop_config\.json/);
	assert.match(template, /__GS_HOST__/);
	for (const tool of MCP_TOOLS) assert.match(template, new RegExp(`"name": "${tool.name}"`));
	const source = personalizeMcpServer(template, {
		host: 'http://127.0.0.1:9',
		token: 'baked-token',
		sessionId: 's_baked',
	});
	assert.equal(source.includes('__GS_TOKEN__'), false);
	assert.match(source, /baked-token/);

	const seen = [];
	const { server, port } = await listen((req, res) => {
		const chunks = [];
		req.on('data', (chunk) => chunks.push(chunk));
		req.on('end', () => {
			const raw = Buffer.concat(chunks).toString('utf8');
			seen.push({ method: req.method, url: req.url, auth: req.headers.authorization || '', body: raw });
			res.setHeader('content-type', 'application/json');
			if (req.url.startsWith('/api/agent/sessions/s_live') && req.method === 'GET' && !req.url.includes('/scene') && !req.url.includes('/events')) {
				res.end(JSON.stringify({ sessionId: 's_live', paired: false, you: 'agent', agentName: 'MCP download' }));
				return;
			}
			if (req.method === 'POST' && req.url === '/api/agent/sessions/s_live/messages') {
				res.end(JSON.stringify({ ok: true, message: { text: JSON.parse(raw).text } }));
				return;
			}
			res.statusCode = 404;
			res.end(JSON.stringify({ error: 'nope' }));
		});
	});

	const dir = await mkdtemp(path.join(tmpdir(), 'gs-mcp-'));
	const file = path.join(dir, 'gsforanything-mcp.mjs');
	await writeFile(file, personalizeMcpServer(template, {
		host: `http://127.0.0.1:${port}`,
		token: 'should-be-overridden',
		sessionId: 's_baked',
	}));

	const child = spawn(process.execPath, [file], {
		stdio: ['pipe', 'pipe', 'pipe'],
		env: { ...process.env, GS_TOKEN: 'live-token', GS_SESSION: 's_live' },
	});
	let stderr = '';
	child.stderr.on('data', (chunk) => { stderr += chunk; });
	let out = '';
	const replies = [];
	child.stdout.on('data', (chunk) => {
		out += chunk;
		let nl;
		while ((nl = out.indexOf('\n')) >= 0) {
			const line = out.slice(0, nl).trim();
			out = out.slice(nl + 1);
			if (line) replies.push(JSON.parse(line));
		}
	});
	const send = (msg) => child.stdin.write(JSON.stringify(msg) + '\n');
	const waitFor = async (id) => {
		const deadline = Date.now() + 5000;
		while (Date.now() < deadline) {
			const hit = replies.find((row) => row.id === id);
			if (hit) return hit;
			await new Promise((resolve) => setTimeout(resolve, 20));
		}
		throw new Error(`no reply ${id}; stderr ${stderr}`);
	};

	try {
		send({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-11-25', capabilities: {}, clientInfo: { name: 'test', version: '0' } } });
		const init = await waitFor(1);
		assert.equal(init.result.serverInfo.name, 'gsforanything');
		assert.equal(init.result.protocolVersion, '2025-11-25');
		send({ jsonrpc: '2.0', method: 'notifications/initialized' });
		send({ jsonrpc: '2.0', id: 2, method: 'tools/list' });
		const listed = await waitFor(2);
		assert.deepEqual(listed.result.tools.map((tool) => tool.name), MCP_TOOLS.map((tool) => tool.name));
		send({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'gs_status', arguments: {} } });
		const status = await waitFor(3);
		assert.equal(status.result.isError, false);
		const statusBody = JSON.parse(status.result.content[0].text);
		assert.equal(statusBody.you, 'agent');
		assert.equal(statusBody.sessionId, 's_live');
		send({ jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name: 'gs_environment', arguments: { color: '#0b1530' } } });
		const env = await waitFor(4);
		assert.equal(env.result.isError, false, env.result.content?.[0]?.text);
		const posted = seen.find((row) => row.url === '/api/agent/sessions/s_live/messages');
		assert.ok(posted, 'environment tool did not post');
		assert.equal(posted.auth, 'Bearer live-token');
		assert.match(JSON.parse(posted.body).text, /GS\.environment\.setColor\("#0b1530"\)/);
		assert.equal(stderr.includes('live-token'), false);
	} finally {
		child.kill();
		server.close();
	}

	const zip = mcpbZip(source);
	assert.equal(Buffer.from(zip.buffer, zip.byteOffset, 2).toString(), 'PK');
	assert.ok(Buffer.from(zip).includes(Buffer.from('manifest.json')));
	assert.equal(mcpbManifest().server.entry_point, 'server/gsforanything-mcp.mjs');
});
