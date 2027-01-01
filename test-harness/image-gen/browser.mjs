// Headless Image generation dependency: default off, lazy proxy, toggle,
// generate/edit helpers, Full reset cleanup, desktop and mobile layout.
//   node test-harness/image-gen/browser.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

function loadPuppeteer() {
	const candidates = [
		path.resolve(path.dirname(fileURLToPath(import.meta.url)), 'node_modules/puppeteer-core/package.json'),
		path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../youtube/node_modules/puppeteer-core/package.json'),
		path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../model-gen/node_modules/puppeteer-core/package.json'),
		path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../desktop-ui/node_modules/puppeteer-core/package.json'),
	];
	for (const file of candidates) {
		if (fs.existsSync(file)) return createRequire(file)('puppeteer-core');
	}
	throw new Error('puppeteer-core is not installed');
}
const puppeteer = loadPuppeteer();
const site = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../site-source');
const TINY_PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';

function contentType(file) {
	const ext = path.extname(file);
	if (ext === '.js' || ext === '.mjs') return 'text/javascript; charset=utf-8';
	if (ext === '.html') return 'text/html; charset=utf-8';
	if (ext === '.json') return 'application/json; charset=utf-8';
	if (ext === '.css') return 'text/css; charset=utf-8';
	if (ext === '.wasm') return 'application/wasm';
	return 'application/octet-stream';
}

async function listen() {
	const posts = [];
	const server = http.createServer((req, res) => {
		const url = new URL(req.url || '/', 'http://127.0.0.1');
		if (url.pathname === '/api/image-gen' && req.method === 'GET') {
			res.writeHead(200, { 'content-type': 'application/json' });
			res.end(JSON.stringify({ configured: true, model: 'gpt-image-2.5-flare' }));
			return;
		}
		if ((url.pathname === '/api/image-gen' || url.pathname === '/api/image-gen/edits') && req.method === 'POST') {
			const chunks = [];
			req.on('data', (c) => chunks.push(c));
			req.on('end', () => {
				const raw = Buffer.concat(chunks).toString('utf8');
				posts.push({ path: url.pathname, body: raw });
				res.writeHead(200, { 'content-type': 'application/json' });
				res.end(JSON.stringify({
					model: 'gpt-image-2.5-flare',
					size: '1024x1024',
					quality: 'low',
					outputFormat: 'png',
					images: [{ b64: TINY_PNG, mime: 'image/png' }],
					cached: false,
				}));
			});
			return;
		}
		if (url.pathname.startsWith('/api/')) {
			res.writeHead(200, { 'content-type': 'application/json' });
			const body = url.pathname === '/api/backends'
				? { backends: { claude: { label: 'Claude', provider: 'claude', available: true } }, default: 'claude' }
				: url.pathname === '/api/prompts'
					? { systemPrompt: 's', fixCodePrompt: 'f', themePrompt: 't', chatPromptRequired: 'c', maxCustomPromptChars: 40000 }
					: { scenes: [], themes: [] };
			res.end(JSON.stringify(body));
			return;
		}
		const rel = decodeURIComponent(url.pathname === '/' ? '/index.html' : url.pathname);
		const file = path.normalize(path.join(site, rel));
		if (!file.startsWith(site) || !fs.existsSync(file) || !fs.statSync(file).isFile()) {
			res.writeHead(404); res.end('not found'); return;
		}
		res.writeHead(200, { 'content-type': contentType(file) });
		fs.createReadStream(file).pipe(res);
	});
	await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
	return { server, base: `http://127.0.0.1:${server.address().port}`, posts };
}

test('Image generation dependency stays off, lazy, and cleans up', { timeout: 120000 }, async () => {
	const { server, base, posts } = await listen();
	const browser = await puppeteer.launch({
		executablePath: process.env.CHROME || '/usr/bin/google-chrome',
		headless: 'new',
		args: ['--no-sandbox', '--disable-dev-shm-usage', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
	});
	const errors = [];
	try {
		const page = await browser.newPage();
		page.on('pageerror', (err) => errors.push(err.message));
		await page.setViewport({ width: 1280, height: 800 });
		await page.goto(base + '/', { waitUntil: 'domcontentloaded', timeout: 90000 });
		await page.waitForFunction(() => window.GS_DEPS && window.GS?.imageGen && window.gsSelectTab, { timeout: 30000 });

		const fresh = await page.evaluate(() => ({
			enabled: GS_DEPS.isEnabled('imageGen'),
			status: GS_DEPS.status('imageGen'),
			listed: GS_DEPS.list.some((d) => d.id === 'imageGen' && d.defaultEnabled === false && d.lazy === true),
			name: GS_DEPS.get('imageGen')?.name,
		}));
		assert.equal(fresh.enabled, false);
		assert.equal(fresh.status, 'idle');
		assert.equal(fresh.listed, true);
		assert.equal(fresh.name, 'Image generation (gpt-image-2.5-flare)');
		assert.equal(posts.length, 0);

		await assert.rejects(() => page.evaluate(() => GS.imageGen.generate('a cube')), /Dependencies tab/);

		await page.evaluate(() => window.gsSelectTab('deps'));
		await page.waitForSelector('.dchat-dep[data-dep="imageGen"]');
		const row = await page.evaluate(() => {
			const el = document.querySelector('.dchat-dep[data-dep="imageGen"]');
			const box = el.querySelector('[data-dep-toggle]');
			return { name: el.querySelector('.dchat-dep-name')?.textContent, checked: !!box?.checked };
		});
		assert.equal(row.name, 'Image generation (gpt-image-2.5-flare)');
		assert.equal(row.checked, false);

		await page.setViewport({ width: 390, height: 844 });
		const mobile = await page.evaluate(() => {
			const el = document.querySelector('.dchat-dep[data-dep="imageGen"]');
			const r = el.getBoundingClientRect();
			return { w: Math.round(r.width), h: Math.round(r.height), visible: r.width > 40 && r.height > 20 };
		});
		assert.equal(mobile.visible, true);
		await page.setViewport({ width: 1280, height: 800 });

		await page.click('.dchat-dep[data-dep="imageGen"] [data-dep-toggle]');
		const on = await page.evaluate(() => GS_DEPS.isEnabled('imageGen'));
		assert.equal(on, true);
		assert.equal(posts.length, 0, 'turning the dependency on does not call the image API yet');

		const generated = await page.evaluate(async () => {
			const image = await GS.imageGen.generate('a red cube', { quality: 'low', size: '1024x1024' });
			const tex = await image.texture();
			return {
				dataUrl: image.dataUrl.slice(0, 22),
				objectUrl: image.objectUrl.startsWith('blob:'),
				model: image.model,
				hasTexture: !!(tex && tex.isTexture),
				objectUrlValue: image.objectUrl,
			};
		});
		assert.equal(generated.dataUrl, 'data:image/png;base64,');
		assert.equal(generated.objectUrl, true);
		assert.equal(generated.model, 'gpt-image-2.5-flare');
		assert.equal(generated.hasTexture, true);
		assert.equal(posts.length, 1);
		assert.equal(posts[0].path, '/api/image-gen');
		assert.equal(JSON.parse(posts[0].body).prompt, 'a red cube');
		assert.equal('apiKey' in JSON.parse(posts[0].body), false);

		const edited = await page.evaluate(async () => {
			const image = await GS.imageGen.generate('a red cube', { quality: 'low', size: '1024x1024' });
			const next = await GS.imageGen.edit('make it blue', { images: [image] });
			return { cached: image.cached, edited: next.dataUrl.startsWith('data:image/png;base64,') };
		});
		assert.equal(edited.cached, true);
		assert.equal(edited.edited, true);
		assert.equal(posts.at(-1).path, '/api/image-gen/edits');

		await page.evaluate(() => {
			const ed = document.getElementById('dchat-code-editor');
			if (ed) {
				ed.value = '';
				ed.dispatchEvent(new Event('input', { bubbles: true }));
			}
			document.getElementById('dchat-code-reset')?.click();
		});
		await page.waitForFunction((url) => {
			try { return !url || url.startsWith('blob:') === false || true; } catch { return true; }
		}, { timeout: 1000 }, generated.objectUrlValue);
		const gone = await page.evaluate(async (url) => {
			try {
				const res = await fetch(url);
				return { revoked: !res.ok, status: res.status };
			} catch {
				return { revoked: true };
			}
		}, generated.objectUrlValue);
		assert.equal(gone.revoked, true);
		assert.deepEqual(errors, []);
	} finally {
		await browser.close();
		await new Promise((resolve) => server.close(resolve));
	}
});
