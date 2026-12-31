// Model menu has no token pill, popup, or remaining-amount labels.
//   node test-harness/token-budget/browser.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

function loadPuppeteer() {
	const here = path.dirname(fileURLToPath(import.meta.url));
	const local = path.join(here, 'node_modules/puppeteer-core/package.json');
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
						'openai-astra': { label: 'GPT6.3 Astra', provider: 'openai', available: true },
						agent: { label: 'External agent', provider: 'agent', available: true },
					},
					default: 'openai-sol',
				}
				: url.pathname === '/api/prompts'
					? { systemPrompt: 's', fixCodePrompt: 'f', themePrompt: 't', chatPromptRequired: 'c', maxCustomPromptChars: 40000 }
					: url.pathname === '/api/token-budget'
						? { providers: { openai: { label: 'OpenAI', remaining: 149984, remainingKind: 'rate-limit', remainingUnit: 'tokens', remainingWindow: 'minute', remainingChecked: true } }, models: {} }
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

test('model menu has no token badge, popup, or remaining-token labels', { timeout: 120000 }, async () => {
	const { server, base } = await listen();
	const browser = await puppeteer.launch({
		executablePath: process.env.CHROME || '/usr/bin/google-chrome',
		headless: 'new',
		args: ['--no-sandbox', '--disable-dev-shm-usage', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
	});
	const page = await browser.newPage();
	const errors = [];
	page.on('pageerror', (err) => errors.push(String(err)));
	try {
		await page.setViewport({ width: 1400, height: 900 });
		await page.goto(base + '/', { waitUntil: 'domcontentloaded', timeout: 90000 });
		await page.waitForFunction(() => document.getElementById('desktop-model-select')?.options.length > 0, { timeout: 60000 });
		await page.select('#desktop-model-select', 'openai-sol');
		const ui = await page.evaluate(() => {
			const row = document.getElementById('desktop-model-row');
			const groups = [...document.querySelectorAll('#desktop-model-select optgroup, #gs-chatbots-model optgroup')].map((g) => g.label);
			const options = [...document.querySelectorAll('#desktop-model-select option, #gs-chatbots-model option')].map((opt) => opt.textContent);
			return {
				pill: !!document.getElementById('gs-token-pill'),
				pop: !!document.getElementById('gs-token-pop'),
				wrap: !!document.getElementById('gs-token-wrap'),
				rowText: row?.textContent || '',
				groups,
				options,
				values: [...document.getElementById('desktop-model-select').options].map((opt) => opt.value),
			};
		});
		assert.equal(ui.pill, false);
		assert.equal(ui.pop, false);
		assert.equal(ui.wrap, false);
		assert.equal(/tokens|left\/min|not reported|left in window/i.test(ui.rowText), false, ui.rowText);
		assert.ok(ui.groups.every((label) => !/left|not reported|tokens/i.test(label)), ui.groups.join(' | '));
		assert.ok(ui.options.every((label) => !/left\/min|not reported/i.test(label)), ui.options.join(' | '));
		assert.deepEqual(ui.values.filter((id) => id !== 'agent'), ['openai-sol', 'openai-astra']);
		assert.equal(ui.values.includes('claude'), false);
		assert.equal(ui.values.includes('grok'), false);
		assert.equal(ui.values.includes('gemini-flash'), false);
		assert.deepEqual(errors, []);
	} finally {
		await browser.close();
		server.close();
	}
});
