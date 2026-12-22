// Chatbots tab: one pairing shared with the Chat tab, no extra agents.
//   node test-harness/chatbots/ui.mjs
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
	const local = path.join(path.dirname(fileURLToPath(import.meta.url)), 'node_modules/puppeteer-core/package.json');
	if (fs.existsSync(local)) return createRequire(local)('puppeteer-core');
	const desktop = path.join(path.dirname(fileURLToPath(import.meta.url)), '../desktop-ui/node_modules/puppeteer-core/package.json');
	if (fs.existsSync(desktop)) return createRequire(desktop)('puppeteer-core');
	const bundled = '/tmp/pw-agent/node_modules/puppeteer-core/package.json';
	if (fs.existsSync(bundled)) return createRequire(bundled)('puppeteer-core');
	return createRequire(import.meta.url)('puppeteer-core');
}

const puppeteer = loadPuppeteer();
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../site-source');
const hub = createAgentHub({ storeLabel: 'memory' });

function contentType(file) {
	const ext = path.extname(file);
	if (ext === '.js' || ext === '.mjs') return 'text/javascript; charset=utf-8';
	if (ext === '.html') return 'text/html; charset=utf-8';
	if (ext === '.css') return 'text/css; charset=utf-8';
	if (ext === '.json') return 'application/json; charset=utf-8';
	if (ext === '.wasm') return 'application/wasm';
	if (ext === '.svg') return 'image/svg+xml';
	if (ext === '.png') return 'image/png';
	return 'application/octet-stream';
}

async function listen() {
	const server = http.createServer((req, res) => {
		const url = new URL(req.url || '/', 'http://127.0.0.1');
		if (url.pathname === '/api/agent' || url.pathname.startsWith('/api/agent/')) {
			serveAgentHttp(hub, req, res).catch((err) => {
				res.writeHead(500, { 'content-type': 'application/json' });
				res.end(JSON.stringify({ error: err.message }));
			});
			return;
		}
		if (url.pathname.startsWith('/api/')) {
			res.writeHead(200, { 'content-type': 'application/json' });
			const body = url.pathname === '/api/backends'
				? { backends: { agent: { label: 'External agent', provider: 'agent', available: true }, 'openai-sol': { label: 'GPT', provider: 'openai', available: true } }, default: 'openai-sol' }
				: url.pathname === '/api/prompts'
					? { systemPrompt: 's', fixCodePrompt: 'f', themePrompt: 't', chatPromptRequired: 'c', maxCustomPromptChars: 40000 }
					: { scenes: [], themes: [] };
			res.end(JSON.stringify(body));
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
	return { server, base: `http://127.0.0.1:${server.address().port}` };
}

test('chatbots tab uses one pairing and keeps in-scene bots', { timeout: 120000 }, async () => {
	const { server, base } = await listen();
	const browser = await puppeteer.launch({
		executablePath: process.env.CHROME || '/usr/bin/google-chrome',
		headless: 'new',
		args: ['--no-sandbox', '--disable-dev-shm-usage', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
	});
	try {
		const page = await browser.newPage();
		const errors = [];
		page.on('pageerror', (err) => errors.push(String(err)));
		await page.setViewport({ width: 1400, height: 900 });
		await page.goto(base, { waitUntil: 'domcontentloaded', timeout: 60000 });
		await page.waitForFunction(() => window.GS?.chatbots && window.gsSelectTab, { timeout: 60000 });
		await page.evaluate(() => window.gsSelectTab('chatbots'));
		await page.evaluate(() => document.getElementById('gs-chatbots-agent-toggle')?.click());
		const labels = await page.evaluate(() => ({
			pair: document.getElementById('gs-chatbots-pair')?.textContent || '',
			help: document.querySelector('.gs-chatbots-agent-help')?.textContent || '',
			mainPair: document.getElementById('desktop-agent-connect')?.textContent || '',
			botAgent: !!document.getElementById('gs-chatbots-bot-agent'),
			defaultAgent: !!document.getElementById('gs-chatbots-default-agent'),
			mainAgent: !!document.getElementById('gs-chatbots-main-agent') || !!document.getElementById('desktop-main-chat-agent'),
			agentList: !!document.getElementById('gs-chatbots-agent-list'),
			roster: !!window.gsAgentRoster,
		}));
		assert.ok(labels.pair === 'Pair agent' || labels.pair === 'New code', labels.pair);
		assert.match(labels.help, /same pairing/i);
		assert.match(labels.mainPair, /Pair an agent/);
		assert.equal(labels.botAgent, false);
		assert.equal(labels.defaultAgent, false);
		assert.equal(labels.mainAgent, false);
		assert.equal(labels.agentList, false);
		assert.equal(labels.roster, false);

		await page.evaluate(() => {
			window.GS.chatbots.create({ name: 'Pete', systemPrompt: 'pirate' });
			window.GS.chatbots.create({ name: 'Mira', systemPrompt: 'guide' });
		});
		const bots = await page.evaluate(() => ({
			list: window.GS.chatbots.list(),
			tabs: [...document.querySelectorAll('#gs-chatbots-subtabs .dchat-subtab')].map((btn) => btn.textContent),
			setAgent: typeof window.GS.chatbots.get('Pete')?.setAgent,
			assignAgent: typeof window.GS.chatbots.assignAgent,
		}));
		assert.equal(bots.list.length, 2);
		assert.deepEqual(bots.tabs, ['Group', 'Pete', 'Mira']);
		assert.equal(bots.setAgent, 'undefined');
		assert.equal(bots.assignAgent, 'undefined');

		await page.evaluate(() => document.getElementById('gs-chatbots-pair')?.click());
		await page.waitForFunction(() => (document.getElementById('gs-chatbots-pair-code')?.textContent || '').length >= 8, { timeout: 15000 });
		const code = await page.$eval('#gs-chatbots-pair-code', (el) => el.textContent.trim());
		assert.match(code, /^[A-Z2-9]{4}-[A-Z2-9]{4}$/);
		const chatCode = await page.$eval('#desktop-agent-code-value', (el) => el.textContent.trim());
		assert.equal(chatCode, code);
		const paired = await fetch(`${base}/api/agent/pair`, {
			method: 'POST',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify({ pairingCode: code, agentName: 'Scene agent' }),
		});
		assert.equal(paired.status, 200);
		await page.waitForFunction(() => (document.getElementById('gs-chatbots-agent-summary')?.textContent || '').includes('Connected'), { timeout: 25000 });
		const after = await page.evaluate(() => ({
			summary: document.getElementById('gs-chatbots-agent-summary')?.textContent || '',
			pair: document.getElementById('gs-chatbots-pair')?.textContent || '',
			chat: document.getElementById('desktop-agent-summary')?.textContent || '',
		}));
		assert.match(after.summary, /Connected/);
		assert.equal(after.pair, 'Paired');
		assert.match(after.chat, /Connected/);

		const fatal = errors.filter((text) => !/favicon|WebGL|swiftshader|Failed to load/i.test(text));
		assert.deepEqual(fatal, []);
	} finally {
		await browser.close();
		await new Promise((resolve) => server.close(resolve));
	}
});
