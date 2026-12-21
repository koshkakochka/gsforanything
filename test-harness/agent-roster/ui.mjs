// Chatbots tab: separate pairing controls, default assignment, and per-bot agent.
//   node test-harness/agent-roster/ui.mjs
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

test('chatbots tab can pair a separate agent and assign bots', { timeout: 120000 }, async () => {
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
		await page.waitForFunction(() => window.GS?.chatbots && window.gsAgentRoster && window.gsSelectTab, { timeout: 60000 });
		await page.evaluate(() => window.gsSelectTab('chatbots'));
		await page.evaluate(() => document.getElementById('gs-chatbots-agent-toggle')?.click());
		const labels = await page.evaluate(() => ({
			pair: document.getElementById('gs-chatbots-pair')?.textContent || '',
			help: document.querySelector('.gs-chatbots-agent-help')?.textContent || '',
			mainPair: document.getElementById('desktop-agent-connect')?.textContent || '',
			defaultValue: document.getElementById('gs-chatbots-default-agent')?.value || '',
		}));
		assert.equal(labels.pair, 'Pair chatbot agent');
		assert.match(labels.help, /main chat agent stays/i);
		assert.match(labels.mainPair, /Pair an agent/);
		assert.equal(labels.defaultValue, 'main');

		await page.evaluate(() => {
			window.GS.chatbots.create({ name: 'Pete', systemPrompt: 'pirate' });
			window.GS.chatbots.create({ name: 'Mira', systemPrompt: 'guide' });
		});
		await page.waitForSelector('#gs-chatbots-bot-agent');
		const before = await page.evaluate(() => window.GS.chatbots.list());
		assert.equal(before.length, 2);
		assert.equal(before[0].agent, 'main');

		await page.evaluate(() => document.getElementById('gs-chatbots-pair')?.click());
		await page.waitForFunction(() => (document.getElementById('gs-chatbots-pair-code')?.textContent || '').length >= 8, { timeout: 15000 });
		const code = await page.$eval('#gs-chatbots-pair-code', (el) => el.textContent.trim());
		assert.match(code, /^[A-Z2-9]{4}-[A-Z2-9]{4}$/);
		const paired = await fetch(`${base}/api/agent/pair`, {
			method: 'POST',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify({ pairingCode: code, agentName: 'Bot agent' }),
		});
		assert.equal(paired.status, 200);
		await page.waitForFunction(() => (window.gsAgentRoster.listAgents() || []).some((row) => row.agentName === 'Bot agent' && row.paired), { timeout: 25000 });

		const extra = await page.evaluate(() => window.gsAgentRoster.listAgents().find((row) => row.agentName === 'Bot agent'));
		await page.evaluate((id) => {
			window.GS.chatbots.defaultAgent(id);
			window.GS.chatbots.assignAgent('Pete', id);
			window.GS.chatbots.assignAgent('Mira', 'main');
		}, extra.id);
		const after = await page.evaluate(() => ({
			list: window.GS.chatbots.list(),
			pete: window.GS.chatbots.get('Pete').agent,
			mira: window.GS.chatbots.get('Mira').agent,
			agents: window.GS.chatbots.agents(),
		}));
		assert.equal(after.pete, extra.id);
		assert.equal(after.mira, 'main');
		assert.equal(after.list.find((row) => row.name === 'Pete').agent, extra.id);
		assert.ok(after.agents.some((row) => row.id === 'main'));
		assert.ok(after.agents.some((row) => row.id === extra.id && row.paired));

		await page.evaluate(() => {
			const tab = [...document.querySelectorAll('#gs-chatbots-subtabs .dchat-subtab')].find((btn) => btn.textContent === 'Pete');
			tab?.click();
		});
		const botSelect = await page.$eval('#gs-chatbots-bot-agent', (el) => ({ hidden: el.closest('label')?.hidden, value: el.value }));
		assert.equal(botSelect.hidden, false);
		assert.equal(botSelect.value, extra.id);

		const fatal = errors.filter((text) => !/favicon|WebGL|swiftshader|Failed to load/i.test(text));
		assert.deepEqual(fatal, []);
	} finally {
		await browser.close();
		await new Promise((resolve) => server.close(resolve));
	}
});
