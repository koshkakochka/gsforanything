// Token pill shows ChatGPT/OpenAI usage reported by the API. A large used
// count is not treated as a local cap, and chat is not locked.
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
		total: openai.used,
		providers: {
			anthropic: { label: 'Anthropic', used: 0 },
			openai: { label: 'OpenAI', used: openai.used },
			xai: { label: 'xAI', used: 0 },
			google: { label: 'Google', used: 0 },
		},
		models: {
			'openai-sol': { provider: 'openai', label: 'OpenAI', used: openai.used },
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

test('ChatGPT used tokens show on the pill, popup, and model group', { timeout: 120000 }, async () => {
	const { server, browser, page, errors } = await openChat({ used: 555669 });
	try {
		const ui = await readUi(page);
		assert.equal(ui.pill, 'OpenAI: 556k used');
		assert.equal(ui.state, '');
		assert.ok(ui.group.includes('OpenAI · 556k used'), ui.group.join(' | '));
		assert.ok(ui.rows.includes('OpenAI 556k used'), ui.rows.join(' | '));
		assert.equal(ui.pill.includes('left'), false);
		assert.equal(ui.block, '');
		assert.deepEqual(errors, []);
	} finally {
		await browser.close();
		server.close();
	}
});

test('a large used count is shown as usage, not a spent local cap', { timeout: 120000 }, async () => {
	const { server, browser, page, errors } = await openChat({ used: 1_182_504 });
	try {
		const ui = await readUi(page);
		assert.equal(ui.pill, 'OpenAI: 1.2M used');
		assert.equal(ui.state, '');
		assert.ok(ui.group.includes('OpenAI · 1.2M used'), ui.group.join(' | '));
		assert.ok(ui.rows.includes('OpenAI 1.2M used'), ui.rows.join(' | '));
		assert.equal(ui.pill.includes('0 left'), false);
		assert.equal(ui.pill.includes('out of credits'), false);
		assert.equal(ui.popup.includes('token pool'), false);
		assert.equal(ui.block, '');
		assert.deepEqual(errors, []);
	} finally {
		await browser.close();
		server.close();
	}
});
