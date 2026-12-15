// Theme tab uses a paired agent even when Scene's model is still a cloud provider.
//   node test-harness/theme-agent/test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { createAgentHub } from '../../site-source/agentHub.js';
import { serveAgentHttp } from '../../site-source/agentApi.js';

function loadPuppeteer() {
	const bundled = '/tmp/pw-agent/node_modules/puppeteer-core/package.json';
	if (fs.existsSync(bundled)) return createRequire(bundled)('puppeteer-core');
	return createRequire(import.meta.url)('puppeteer-core');
}
const puppeteer = loadPuppeteer();

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../site-source');
const themeJson = (name, bg) => `Here is ${name}.\n\`\`\`theme-json\n${JSON.stringify({ name, cssVars: { '--dchat-bg': bg } })}\n\`\`\`\n`;

function contentType(file) {
	const ext = path.extname(file);
	if (ext === '.js' || ext === '.mjs') return 'text/javascript; charset=utf-8';
	if (ext === '.html') return 'text/html; charset=utf-8';
	if (ext === '.css') return 'text/css; charset=utf-8';
	if (ext === '.json') return 'application/json; charset=utf-8';
	if (ext === '.svg') return 'image/svg+xml';
	if (ext === '.png') return 'image/png';
	if (ext === '.wasm') return 'application/wasm';
	return 'application/octet-stream';
}

async function listen() {
	const hub = createAgentHub({ storeLabel: 'memory' });
	const themeChatHits = [];
	const server = http.createServer((req, res) => {
		const url = new URL(req.url || '/', 'http://127.0.0.1');
		if (url.pathname === '/api/agent' || url.pathname.startsWith('/api/agent/')) {
			serveAgentHttp(hub, req, res).catch((err) => {
				res.writeHead(500, { 'content-type': 'application/json' });
				res.end(JSON.stringify({ error: err.message }));
			});
			return;
		}
		if (url.pathname === '/api/backends') {
			res.writeHead(200, { 'content-type': 'application/json' });
			res.end(JSON.stringify({
				backends: {
					'claude-sonnet-55': { label: 'Claude Sonnet 5.5', provider: 'claude', available: true },
					agent: { label: 'External agent (Claude Code, Grok, …)', provider: 'agent', available: true },
				},
				default: 'claude-sonnet-55',
			}));
			return;
		}
		if (url.pathname === '/api/prompts') {
			res.writeHead(200, { 'content-type': 'application/json' });
			res.end(JSON.stringify({
				systemPrompt: 'scene', fixCodePrompt: 'fix', themePrompt: 'theme',
				chatPromptRequired: 'required', maxCustomPromptChars: 40000,
			}));
			return;
		}
		if (url.pathname === '/api/theme-chat') {
			themeChatHits.push(req.method);
			res.writeHead(200, { 'content-type': 'application/json' });
			res.end(JSON.stringify({ content: [{ type: 'text', text: 'from the cloud' }] }));
			return;
		}
		if (url.pathname.startsWith('/api/')) {
			res.writeHead(200, { 'content-type': 'application/json' });
			res.end(JSON.stringify(url.pathname.includes('community') ? { scenes: [] } : {}));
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
	await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
	const { port } = server.address();
	return { server, base: `http://127.0.0.1:${port}`, themeChatHits };
}

function visible(page, id) {
	return page.evaluate((elementId) => {
		const el = document.getElementById(elementId);
		if (!el) return false;
		const box = el.getBoundingClientRect();
		const style = getComputedStyle(el);
		return box.width > 0 && box.height > 0 && style.display !== 'none' && style.visibility !== 'hidden';
	}, id);
}

test('theme tab shows pairing status and a paired agent answers it', { timeout: 120000 }, async () => {
	const { server, base, themeChatHits } = await listen();
	const browser = await puppeteer.launch({
		executablePath: process.env.CHROME || '/usr/bin/google-chrome',
		headless: 'new',
		args: ['--no-sandbox', '--disable-dev-shm-usage', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
	});
	let agentStop = false;
	let autoReply = false;
	const agentAbort = new AbortController();
	try {
		const page = await browser.newPage();
		page.setDefaultTimeout(20000);
		await page.goto(base + '/', { waitUntil: 'domcontentloaded', timeout: 90000 });
		await page.waitForFunction(() => {
			const select = document.getElementById('desktop-model-select');
			return select && select.options.length > 1 && select.value;
		}, { timeout: 30000 });
		await page.click('[data-chat-section="theme"]');
		await page.waitForFunction(() => document.getElementById('dchat-chat-section-theme')?.classList.contains('active'));

		assert.equal(await visible(page, 'desktop-model-select'), true);
		assert.equal(await visible(page, 'desktop-agent-status'), true);
		const before = await page.evaluate(() => ({
			model: document.getElementById('desktop-model-select').value,
			status: document.getElementById('desktop-agent-status').textContent,
			sceneHidden: !document.getElementById('dchat-chat-section-scene').classList.contains('active'),
		}));
		assert.equal(before.model, 'agent');
		await page.select('#desktop-model-select', 'claude-sonnet-55');
		assert.match(before.status, /not connected/);
		assert.equal(before.sceneHidden, true);

		await page.evaluate(() => {
			const input = document.getElementById('dchat-theme-chat-input');
			input.value = 'cloud please';
			input.dispatchEvent(new Event('input', { bubbles: true }));
			document.getElementById('dchat-theme-chat-send').click();
		});
		await page.waitForFunction(() => document.getElementById('dchat-theme-chat-messages').textContent.includes('from the cloud'));
		assert.equal(themeChatHits.length, 1);

		await page.evaluate(() => {
			const row = document.getElementById('desktop-agent-row');
			if (row && !row.classList.contains('is-open')) document.getElementById('desktop-agent-toggle')?.click();
		});
		await page.click('#desktop-agent-connect');
		await page.waitForFunction(() => /^[A-Z2-9]{4}-[A-Z2-9]{4}$/.test(document.getElementById('desktop-agent-code-value')?.textContent || ''));
		const code = await page.evaluate(() => document.getElementById('desktop-agent-code-value').textContent);
		const paired = await (await fetch(base + '/api/agent/pair', {
			method: 'POST',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify({ pairingCode: code, agentName: 'GSForAnything Agent' }),
		})).json();
		assert.ok(paired.agentToken);
		await page.waitForFunction(() => document.getElementById('desktop-agent-status').textContent === 'Connected: GSForAnything Agent');
		const note = await page.evaluate(() => document.getElementById('dchat-theme-agent-note').textContent);
		assert.match(note, /answered by GSForAnything Agent/);
		assert.match(note, /Scene chat still uses Claude Sonnet 5\.5/);
		assert.equal(await page.evaluate(() => document.getElementById('desktop-model-select').value), 'claude-sonnet-55');

		autoReply = true;
		const agentLoop = (async () => {
			let after = 0;
			while (!agentStop) {
				let data;
				try {
					const res = await fetch(`${base}/api/agent/sessions/${paired.sessionId}/events?after=${after}&waitMs=4000&waitFor=user&channel=theme`, {
						headers: { authorization: `Bearer ${paired.agentToken}` },
						signal: agentAbort.signal,
					});
					data = await res.json();
				} catch {
					break;
				}
				after = data.cursor ?? after;
				const user = (data.events || []).find((ev) => ev.message?.role === 'user');
				if (!user || !autoReply) continue;
				await new Promise((resolve) => setTimeout(resolve, 350));
				if (!autoReply || agentStop) continue;
				await fetch(`${base}/api/agent/sessions/${paired.sessionId}/messages`, {
					method: 'POST',
					headers: { 'content-type': 'application/json', authorization: `Bearer ${paired.agentToken}` },
					body: JSON.stringify({ role: 'assistant', channel: 'theme', text: themeJson('Warm paper', '#f6f1e7') }),
				});
			}
		})();

		await page.evaluate(() => {
			const input = document.getElementById('dchat-theme-chat-input');
			input.value = 'make it warm paper';
			input.dispatchEvent(new Event('input', { bubbles: true }));
			document.getElementById('dchat-theme-chat-send').click();
		});
		await page.waitForFunction(() => document.getElementById('dchat-theme-chat-messages').textContent.includes('Waiting for GSForAnything Agent'));
		await page.waitForFunction(() => {
			const bg = document.getElementById('desktop-chat').style.getPropertyValue('--dchat-bg').trim();
			return bg === '#f6f1e7' && document.getElementById('dchat-theme-chat-messages').textContent.includes('Applied theme "Warm paper"');
		});
		assert.equal(themeChatHits.length, 1);

		autoReply = false;
		await fetch(`${base}/api/agent/sessions/${paired.sessionId}/messages`, {
			method: 'POST',
			headers: { 'content-type': 'application/json', authorization: `Bearer ${paired.agentToken}` },
			body: JSON.stringify({ role: 'user', channel: 'theme', text: 'from the agent' }),
		});
		await fetch(`${base}/api/agent/sessions/${paired.sessionId}/messages`, {
			method: 'POST',
			headers: { 'content-type': 'application/json', authorization: `Bearer ${paired.agentToken}` },
			body: JSON.stringify({ role: 'assistant', channel: 'theme', text: themeJson('Night', '#101018') }),
		});
		await page.waitForFunction(() => {
			const theme = document.getElementById('dchat-theme-chat-messages').textContent;
			const scene = document.getElementById('desktop-chat-messages').textContent;
			const bg = document.getElementById('desktop-chat').style.getPropertyValue('--dchat-bg').trim();
			return theme.includes('from the agent') && theme.includes('Applied theme "Night"') && bg === '#101018' && !scene.includes('from the agent');
		});

		await page.evaluate(() => { window.__gsThemeAgentWaitMs = 2000; });
		await page.evaluate(() => {
			const input = document.getElementById('dchat-theme-chat-input');
			input.value = 'do not answer';
			input.dispatchEvent(new Event('input', { bubbles: true }));
			document.getElementById('dchat-theme-chat-send').click();
		});
		await page.waitForFunction(() => /did not reply within 2 seconds/.test(document.getElementById('dchat-theme-chat-messages').textContent)
			&& /theme was not changed/.test(document.getElementById('dchat-theme-chat-messages').textContent));
		assert.equal(themeChatHits.length, 1);
		assert.equal(await page.evaluate(() => document.getElementById('desktop-chat').style.getPropertyValue('--dchat-bg').trim()), '#101018');

		agentStop = true;
		agentAbort.abort();
		await agentLoop;
	} finally {
		agentStop = true;
		agentAbort.abort();
		await browser.close();
		await new Promise((resolve) => server.close(resolve));
	}
});
