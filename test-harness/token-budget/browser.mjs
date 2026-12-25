// Token pill shows API-reported remaining amounts. A rate-limit remainder is
// labeled as such, and a provider that reports nothing says not reported.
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

function budgetBody(openai) {
	return {
		providers: {
			anthropic: { label: 'Anthropic', remaining: 80000, remainingKind: 'rate-limit', remainingUnit: 'tokens', remainingWindow: 'period', remainingChecked: true },
			openai: { label: 'OpenAI', remaining: openai.remaining, remainingKind: openai.remaining == null ? null : 'rate-limit', remainingUnit: openai.remaining == null ? null : 'tokens', remainingWindow: openai.remaining == null ? null : 'minute', remainingChecked: true },
			xai: { label: 'xAI', remaining: 12.5, remainingKind: 'account-credit', remainingUnit: 'usd', remainingChecked: true },
			google: { label: 'Google', remaining: null, remainingChecked: true },
		},
		models: {
			'openai-sol': { provider: 'openai', label: 'OpenAI', remaining: openai.remaining, remainingKind: 'rate-limit', remainingUnit: 'tokens', remainingWindow: 'minute', remainingChecked: true },
			agent: undefined,
		},
	};
}

async function listen(openai) {
	const server = http.createServer((req, res) => {
		const url = new URL(req.url || '/', 'http://127.0.0.1');
		if (url.pathname.startsWith('/api/')) {
			res.writeHead(200, { 'content-type': 'application/json' });
			const body = url.pathname === '/api/backends'
				? {
					backends: {
						agent: { label: 'External agent', provider: 'agent', available: true },
						'openai-sol': { label: 'GPT6.1 Sol', provider: 'openai', available: true },
						claude: { label: 'Claude', provider: 'claude', available: true },
					},
					default: 'openai-sol',
				}
				: url.pathname === '/api/prompts'
					? { systemPrompt: 's', fixCodePrompt: 'f', themePrompt: 't', chatPromptRequired: 'c', maxCustomPromptChars: 40000 }
					: url.pathname === '/api/token-budget'
						? budgetBody(openai)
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

async function openChat(openai) {
	const { server, base } = await listen(openai);
	const browser = await puppeteer.launch({
		executablePath: process.env.CHROME || '/usr/bin/google-chrome',
		headless: 'new',
		args: ['--no-sandbox', '--disable-dev-shm-usage', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
	});
	const page = await browser.newPage();
	const errors = [];
	page.on('pageerror', (err) => errors.push(String(err)));
	await page.setViewport({ width: 1400, height: 900 });
	await page.goto(base + '/', { waitUntil: 'domcontentloaded', timeout: 90000 });
	await page.waitForFunction(() => document.getElementById('desktop-model-select')?.options.length > 0, { timeout: 60000 });
	await page.select('#desktop-model-select', 'openai-sol');
	await page.waitForFunction(() => {
		const text = document.getElementById('gs-token-pill')?.textContent || '';
		return text.startsWith('OpenAI:');
	}, { timeout: 15000 });
	return { server, browser, page, errors };
}

async function readUi(page) {
	await page.click('#gs-token-pill');
	return page.evaluate(() => ({
		pill: document.getElementById('gs-token-pill')?.textContent || '',
		state: document.getElementById('gs-token-pill')?.dataset.state || '',
		group: [...document.querySelectorAll('#desktop-model-select optgroup')].map((g) => g.label),
		rows: [...document.querySelectorAll('#gs-token-list li')].map((li) => [...li.children].map((el) => el.textContent.trim()).join(' ')),
		block: typeof window.gsTokenBlockMessage === 'function' ? window.gsTokenBlockMessage('openai-sol') : '',
		popup: document.getElementById('gs-token-pop')?.textContent || '',
	}));
}

test('ChatGPT remaining rate-limit tokens show on the pill, popup, and model group', { timeout: 120000 }, async () => {
	const { server, browser, page, errors } = await openChat({ remaining: 149984 });
	try {
		const ui = await readUi(page);
		assert.equal(ui.pill, 'OpenAI: 150k left/min');
		assert.equal(ui.state, '');
		assert.ok(ui.group.includes('OpenAI · 150k left/min'), ui.group.join(' | '));
		assert.ok(ui.rows.includes('OpenAI 150k left/min'), ui.rows.join(' | '));
		assert.ok(ui.rows.includes('Anthropic 80k left in window'), ui.rows.join(' | '));
		assert.ok(ui.rows.includes('xAI $12.50 left'), ui.rows.join(' | '));
		assert.ok(ui.rows.includes('Google not reported'), ui.rows.join(' | '));
		assert.equal(ui.pill.includes('used'), false);
		assert.equal(ui.block, '');
		assert.deepEqual(errors, []);
	} finally {
		await browser.close();
		server.close();
	}
});

test('a provider that reports no remaining amount says not reported', { timeout: 120000 }, async () => {
	const { server, browser, page, errors } = await openChat({ remaining: null });
	try {
		const ui = await readUi(page);
		assert.equal(ui.pill, 'OpenAI: not reported');
		assert.equal(ui.state, '');
		assert.ok(ui.rows.includes('OpenAI not reported'), ui.rows.join(' | '));
		assert.equal(ui.pill.includes('used'), false);
		assert.equal(ui.pill.includes('out of credits'), false);
		assert.equal(ui.popup.includes('account balance'), true);
		assert.equal(ui.block, '');
		assert.deepEqual(errors, []);
	} finally {
		await browser.close();
		server.close();
	}
});
