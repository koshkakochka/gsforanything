// MCP tools in scene chat: a mock Streamable HTTP server, a mocked model that
// emits one tool call, and the production SSRF guard.
//   node test-harness/mcp-chat/test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { handleMcpProxy, mcpSsrfReason } from '../../site-source/mcpChat.js';

function loadPuppeteer() {
	const candidates = [
		'/tmp/gs-qcheck/node_modules/puppeteer-core/package.json',
		path.join(path.dirname(fileURLToPath(import.meta.url)), 'node_modules/puppeteer-core/package.json'),
	];
	for (const file of candidates) {
		if (fs.existsSync(file)) return createRequire(file)('puppeteer-core');
	}
	return createRequire(import.meta.url)('puppeteer-core');
}

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../site-source');

function contentType(file) {
	const ext = path.extname(file);
	if (ext === '.js' || ext === '.mjs') return 'text/javascript; charset=utf-8';
	if (ext === '.html') return 'text/html; charset=utf-8';
	if (ext === '.css') return 'text/css; charset=utf-8';
	if (ext === '.json') return 'application/json; charset=utf-8';
	if (ext === '.svg') return 'image/svg+xml';
	if (ext === '.wasm') return 'application/wasm';
	return 'application/octet-stream';
}

function readBody(req) {
	return new Promise((resolve, reject) => {
		let body = '';
		req.on('data', (chunk) => { body += chunk; });
		req.on('end', () => {
			try { resolve(body ? JSON.parse(body) : {}); } catch (err) { reject(err); }
		});
	});
}

function mcpResult(id, result) {
	return JSON.stringify({ jsonrpc: '2.0', id, result });
}

async function listen(handler) {
	const server = http.createServer(handler);
	await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
	return { server, port: server.address().port };
}

test('production MCP proxy rejects localhost and private addresses', async () => {
	assert.match(mcpSsrfReason('http://127.0.0.1:9/mcp', { production: true }), /blocked/i);
	assert.match(mcpSsrfReason('http://localhost/mcp', { production: true }), /blocked/i);
	assert.match(mcpSsrfReason('http://192.168.1.20/mcp', { production: true }), /blocked/i);
	assert.equal(mcpSsrfReason('https://example.com/mcp', { production: true }), '');
	const blocked = await handleMcpProxy({
		url: 'http://127.0.0.1:9/mcp',
		rpc: { jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} },
	}, { production: true, resolveAddresses: async () => ['127.0.0.1'] });
	assert.equal(blocked.status, 400);
	assert.match(blocked.json.error, /blocked/i);
	assert.equal(JSON.stringify(blocked).includes('secret-token'), false);
});

test('a mocked model calls a mock MCP tool and the chat shows the result', { timeout: 120000 }, async () => {
	const calls = [];
	const mcp = await listen(async (req, res) => {
		res.setHeader('access-control-allow-origin', '*');
		res.setHeader('access-control-allow-headers', 'content-type, accept, mcp-protocol-version, mcp-session-id, authorization');
		res.setHeader('access-control-expose-headers', 'mcp-session-id');
		if (req.method === 'OPTIONS') { res.writeHead(204); res.end(); return; }
		const rpc = await readBody(req);
		calls.push(rpc.method);
		res.setHeader('content-type', 'application/json');
		res.setHeader('mcp-session-id', 'mock-session');
		if (rpc.method === 'initialize') {
			res.end(mcpResult(rpc.id, { protocolVersion: '2025-03-26', capabilities: { tools: {} }, serverInfo: { name: 'mock', version: '0' } }));
			return;
		}
		if (rpc.method === 'tools/list') {
			res.end(mcpResult(rpc.id, { tools: [{ name: 'echo', description: 'Echo text', inputSchema: { type: 'object', properties: { text: { type: 'string' } } } }] }));
			return;
		}
		if (rpc.method === 'tools/call') {
			const text = rpc.params?.arguments?.text || '';
			res.end(mcpResult(rpc.id, { content: [{ type: 'text', text: `echo:${text}` }] }));
			return;
		}
		res.writeHead(202);
		res.end();
	});

	const chats = [];
	const site = await listen(async (req, res) => {
		const url = new URL(req.url || '/', 'http://127.0.0.1');
		if (url.pathname === '/api/chat' && req.method === 'POST') {
			const body = await readBody(req);
			chats.push(body);
			const fed = (body.messages || []).some((message) => message.role === 'tool');
			res.setHeader('content-type', 'application/json');
			if (!fed) {
				res.end(JSON.stringify({
					content: [{ type: 'text', text: '' }],
					toolCalls: [{ id: 'call_1', name: 'desk__echo', arguments: { text: 'ping' } }],
				}));
				return;
			}
			const tool = (body.messages || []).find((message) => message.role === 'tool');
			res.end(JSON.stringify({ content: [{ type: 'text', text: `Heard ${tool?.content || 'nothing'}.` }] }));
			return;
		}
		if (url.pathname === '/api/backends') {
			res.setHeader('content-type', 'application/json');
			res.end(JSON.stringify({ backends: { 'openai-sol': { label: 'GPT6.1 Sol', provider: 'openai', available: true } }, default: 'openai-sol' }));
			return;
		}
		if (url.pathname === '/api/prompts') {
			res.setHeader('content-type', 'application/json');
			res.end(JSON.stringify({ systemPrompt: 'scene', fixCodePrompt: 'fix', themePrompt: 'theme', chatPromptRequired: 'required', maxCustomPromptChars: 40000 }));
			return;
		}
		if (url.pathname.startsWith('/api/')) {
			res.setHeader('content-type', 'application/json');
			res.end(JSON.stringify(url.pathname.includes('community') ? { scenes: [], themes: [] } : {}));
			return;
		}
		const rel = decodeURIComponent(url.pathname === '/' ? '/index.html' : url.pathname);
		const file = path.normalize(path.join(root, rel));
		if (!file.startsWith(root) || !fs.existsSync(file) || !fs.statSync(file).isFile()) {
			res.writeHead(404); res.end('not found'); return;
		}
		res.writeHead(200, { 'content-type': contentType(file) });
		fs.createReadStream(file).pipe(res);
	});

	const puppeteer = loadPuppeteer();
	const browser = await puppeteer.launch({
		executablePath: process.env.CHROME || '/usr/bin/google-chrome',
		headless: 'new',
		args: ['--no-sandbox', '--disable-dev-shm-usage', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
	});
	try {
		const page = await browser.newPage();
		const errors = [];
		page.on('pageerror', (err) => errors.push(err.message));
		await page.goto(`http://127.0.0.1:${site.port}/`, { waitUntil: 'domcontentloaded', timeout: 60000 });
		await page.waitForFunction(() => {
			const select = document.getElementById('desktop-model-select');
			return select && [...select.options].some((option) => option.value === 'openai-sol') && document.getElementById('gs-mcp-panel');
		}, { timeout: 30000 });
		await page.click('[data-chat-section="mcp"]');
		await page.evaluate((mcpUrl) => {
			const root = document.getElementById('gs-mcp-panel');
			root.querySelector('input[name="name"]').value = 'Desk';
			root.querySelector('input[name="url"]').value = mcpUrl;
			root.querySelector('form').requestSubmit();
		}, `http://127.0.0.1:${mcp.port}/mcp`);
		await page.waitForFunction(() => document.getElementById('gs-mcp-panel').innerText.includes('echo'), { timeout: 10000 });
		const listed = await page.evaluate(() => document.getElementById('gs-mcp-panel').innerText);
		assert.match(listed, /echo/);
		assert.ok(calls.includes('tools/list'));

		await page.click('[data-chat-section="scene"]');
		await page.evaluate(() => {
			const input = document.getElementById('desktop-chat-input');
			input.value = 'Please use the echo tool';
			input.dispatchEvent(new Event('input', { bubbles: true }));
			document.getElementById('desktop-send-button').click();
		});
		await page.waitForFunction(() => {
			const text = document.getElementById('desktop-chat-messages').innerText;
			return text.includes('desk__echo') && text.includes('echo:ping') && text.includes('Heard echo:ping');
		}, { timeout: 15000 });
		assert.ok(calls.includes('tools/call'));
		assert.equal(chats.length, 2);
		assert.equal(chats[0].tools.some((tool) => tool.name === 'desk__echo'), true);
		const toolMessage = chats[1].messages.find((message) => message.role === 'tool');
		assert.equal(toolMessage.content, 'echo:ping');
		assert.equal(errors.length, 0, errors.join('\n'));
	} finally {
		await browser.close();
		mcp.server.close();
		site.server.close();
	}
});
