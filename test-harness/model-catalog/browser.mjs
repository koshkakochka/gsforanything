// Scene, Chatbots, and Themes model menus show GPT 6.1 Sol and GPT 6.3 Astra.
// A saved Claude/Grok/Gemini/other OpenAI chatbot model falls back to Sol.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

function loadPuppeteer() {
	const here = path.dirname(fileURLToPath(import.meta.url));
	const local = path.join(here, '../token-budget/node_modules/puppeteer-core/package.json');
	if (fs.existsSync(local)) return createRequire(local)('puppeteer-core');
	const desktop = path.join(here, '../desktop-ui/node_modules/puppeteer-core/package.json');
	if (fs.existsSync(desktop)) return createRequire(desktop)('puppeteer-core');
	return createRequire(import.meta.url)('puppeteer-core');
}

const puppeteer = loadPuppeteer();
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../site-source');

function contentType(file) {
	const ext = path.extname(file);
	if (ext === '.js' || ext === '.mjs') return 'text/javascript; charset=utf-8';
	if (ext === '.html') return 'text/html; charset=utf-8';
	if (ext === '.json') return 'application/json; charset=utf-8';
	return 'application/octet-stream';
}

async function listen() {
	const server = http.createServer((req, res) => {
		const url = new URL(req.url || '/', 'http://127.0.0.1');
		if (url.pathname.startsWith('/api/')) {
			res.writeHead(200, { 'content-type': 'application/json' });
			const body = url.pathname === '/api/backends'
				? {
					backends: {
						'openai-sol': { label: 'GPT6.1 Sol', provider: 'openai', available: true },
						'openai-astra': { label: 'GPT6.3 Astra', provider: 'openai', available: true, audio: true, video: true },
						agent: { label: 'External agent', provider: 'agent', available: true },
					},
					default: 'openai-sol',
				}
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

test('model menus list GPT 6.1 Sol and GPT 6.3 Astra and a stale chatbot model falls back', { timeout: 120000 }, async () => {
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
		await page.goto(base + '/', { waitUntil: 'domcontentloaded', timeout: 90000 });
		await page.evaluate(() => {
			localStorage.setItem('gs.chatbots.model', 'claude-sonnet-55');
			localStorage.setItem('gs.chatbots.useAgent', '0');
		});
		await page.reload({ waitUntil: 'domcontentloaded', timeout: 90000 });
		await page.waitForFunction(() => document.getElementById('desktop-model-select')?.options.length > 0, { timeout: 60000 });
		await page.waitForFunction(() => document.getElementById('gs-chatbots-model')?.options.length > 0, { timeout: 60000 });
		const ui = await page.evaluate(() => ({
			scene: [...document.getElementById('desktop-model-select').options].map((opt) => ({ value: opt.value, label: opt.dataset.gsLabel || opt.textContent })),
			bots: [...document.getElementById('gs-chatbots-model').options].map((opt) => ({ value: opt.value, label: opt.dataset.gsLabel || opt.textContent })),
			botValue: document.getElementById('gs-chatbots-model').value,
			saved: localStorage.getItem('gs.chatbots.model'),
			pill: !!document.getElementById('gs-token-pill'),
			groups: [...document.querySelectorAll('#desktop-model-select optgroup, #gs-chatbots-model optgroup')].map((g) => g.label),
		}));
		const sceneIds = ui.scene.map((row) => row.value);
		assert.deepEqual(sceneIds.filter((id) => id !== 'agent'), ['openai-sol', 'openai-astra']);
		assert.equal(ui.scene.some((row) => /claude|grok|gemini|luna/i.test(row.label + row.value)), false, JSON.stringify(ui.scene));
		assert.equal(ui.scene.some((row) => row.value === 'openai-astra' && /GPT6\.3 Astra/.test(row.label)), true, JSON.stringify(ui.scene));
		assert.deepEqual(ui.bots.map((row) => row.value).filter((id) => id !== 'agent'), ['openai-sol', 'openai-astra']);
		assert.equal(ui.botValue, 'openai-sol');
		assert.equal(ui.saved, 'openai-sol');
		assert.equal(ui.pill, false);
		assert.ok(ui.groups.every((label) => label === 'OpenAI'), ui.groups.join(' | '));
		assert.deepEqual(errors.filter((text) => !/favicon|WebGL|swiftshader|Failed to load/i.test(text)), []);
	} finally {
		await browser.close();
		server.close();
	}
});
