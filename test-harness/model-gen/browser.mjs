// Headless scene test: a mocked generator returns a GLB, the scene loads it,
// the editor toggle skips the network when off, and Full reset removes the mesh.
//   node test-harness/model-gen/browser.mjs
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
		path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../desktop-ui/node_modules/puppeteer-core/package.json'),
	];
	for (const file of candidates) {
		if (fs.existsSync(file)) return createRequire(file)('puppeteer-core');
	}
	throw new Error('puppeteer-core is not installed');
}
const puppeteer = loadPuppeteer();
const site = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../site-source');

function minimalGlb() {
	const json = JSON.stringify({
		asset: { version: '2.0' },
		scene: 0,
		scenes: [{ nodes: [0] }],
		nodes: [{ mesh: 0 }],
		meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }],
		accessors: [{ bufferView: 0, componentType: 5126, count: 3, type: 'VEC3', max: [1, 1, 0], min: [0, 0, 0] }],
		bufferViews: [{ buffer: 0, byteOffset: 0, byteLength: 36, target: 34962 }],
		buffers: [{ byteLength: 36 }],
	});
	let jsonBuf = Buffer.from(json);
	while (jsonBuf.length % 4) jsonBuf = Buffer.concat([jsonBuf, Buffer.from(' ')]);
	const bin = Buffer.alloc(36);
	bin.writeFloatLE(0, 0); bin.writeFloatLE(0, 4); bin.writeFloatLE(0, 8);
	bin.writeFloatLE(1, 12); bin.writeFloatLE(0, 16); bin.writeFloatLE(0, 20);
	bin.writeFloatLE(0, 24); bin.writeFloatLE(1, 28); bin.writeFloatLE(0, 32);
	const jsonChunk = Buffer.alloc(8 + jsonBuf.length);
	jsonChunk.writeUInt32LE(jsonBuf.length, 0);
	jsonChunk.writeUInt32LE(0x4E4F534A, 4);
	jsonBuf.copy(jsonChunk, 8);
	const binChunk = Buffer.alloc(8 + bin.length);
	binChunk.writeUInt32LE(bin.length, 0);
	binChunk.writeUInt32LE(0x004E4942, 4);
	bin.copy(binChunk, 8);
	const body = Buffer.concat([jsonChunk, binChunk]);
	const header = Buffer.alloc(12);
	header.writeUInt32LE(0x46546C67, 0);
	header.writeUInt32LE(2, 4);
	header.writeUInt32LE(12 + body.length, 8);
	return Buffer.concat([header, body]);
}

const GLB = minimalGlb();
const posts = [];

function contentType(file) {
	const ext = path.extname(file);
	if (ext === '.js' || ext === '.mjs') return 'text/javascript; charset=utf-8';
	if (ext === '.html') return 'text/html; charset=utf-8';
	if (ext === '.json') return 'application/json; charset=utf-8';
	return 'application/octet-stream';
}

async function listen() {
	const providers = {
		providers: [{
			id: 'tripo',
			label: 'Tripo AI',
			configured: true,
			defaultModel: 'v3.1-20260211',
			capabilities: { textTo3D: true, imageTo3D: true },
			models: [
				{ id: 'v3.1-20260211', label: 'H3.1', note: 'Latest', default: true },
				{ id: 'P1-20260311', label: 'P1', note: 'Low-poly' },
			],
		}],
	};
	const server = http.createServer((req, res) => {
		const url = new URL(req.url || '/', 'http://127.0.0.1');
		if (url.pathname === '/api/model-gen/providers') {
			res.writeHead(200, { 'content-type': 'application/json' });
			res.end(JSON.stringify(providers));
			return;
		}
		if (url.pathname === '/api/model-gen/tasks' && req.method === 'POST') {
			const chunks = [];
			req.on('data', (c) => chunks.push(c));
			req.on('end', () => {
				const body = JSON.parse(Buffer.concat(chunks).toString() || '{}');
				posts.push(body);
				res.writeHead(201, { 'content-type': 'application/json' });
				res.end(JSON.stringify({ id: 'mg_test', provider: 'tripo', status: 'success', progress: 100, model: body.model, prompt: body.prompt, glbUrl: '/api/model-gen/files/mg_test', previewUrl: null, error: null }));
			});
			return;
		}
		if (url.pathname === '/api/model-gen/tasks/mg_test') {
			res.writeHead(200, { 'content-type': 'application/json' });
			res.end(JSON.stringify({ id: 'mg_test', status: 'success', progress: 100, model: posts.at(-1)?.model || '', glbUrl: '/api/model-gen/files/mg_test', error: null }));
			return;
		}
		if (url.pathname === '/api/model-gen/files/mg_test') {
			res.writeHead(200, { 'content-type': 'model/gltf-binary' });
			res.end(GLB);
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
	return { server, base: `http://127.0.0.1:${server.address().port}` };
}

test('scene loads a generated GLB and clears it', { timeout: 120000 }, async () => {
	posts.length = 0;
	const { server, base } = await listen();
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
		await page.waitForFunction(() => window.core?.assets && window.gsSessionCode, { timeout: 30000 });

		const off = await page.evaluate(async () => {
			core.assets.writeSettings({ enabled: false, provider: 'tripo', model: 'P1-20260311' });
			const result = await core.assets.generate3D({ prompt: 'a chest', name: 'offChest', position: [0, 0.2, -2] });
			return { fallback: result.fallback, reason: result.reason, name: result.mesh?.name || '' };
		});
		assert.equal(off.fallback, true);
		assert.equal(off.reason, 'off');
		assert.equal(posts.length, 0);

		const on = await page.evaluate(async () => {
			core.assets.writeSettings({ enabled: true, provider: 'tripo', model: 'v3.1-20260211' });
			const result = await core.assets.generate3D({
				prompt: 'a wooden chest',
				name: 'onChest',
				model: 'P1-20260311',
				position: [0.5, 0.2, -2],
			});
			const mesh = result.mesh;
			return {
				fallback: result.fallback,
				reason: result.reason || '',
				error: result.error || '',
				model: result.task?.model || '',
				child: mesh?.children?.[0]?.name || '',
				inScene: !!mesh?.parent,
			};
		});
		assert.equal(on.fallback, false, JSON.stringify(on));
		assert.equal(on.model, 'P1-20260311');
		assert.equal(on.child, 'onChestModel');
		assert.equal(on.inScene, true);
		assert.equal(posts.at(-1).model, 'P1-20260311');
		assert.equal(posts.at(-1).prompt, 'a wooden chest');

		await page.evaluate(() => {
			const ed = document.getElementById('dchat-code-editor');
			ed.value = '';
			ed.dispatchEvent(new Event('input', { bubbles: true }));
			document.getElementById('dchat-code-reset').click();
		});
		await page.waitForFunction(() => !scene.getObjectByName('onChest') && !scene.getObjectByName('offChest'));
		const gone = await page.evaluate(() => ({
			on: !!scene.getObjectByName('onChest'),
			off: !!scene.getObjectByName('offChest'),
		}));
		assert.deepEqual(gone, { on: false, off: false });
		assert.deepEqual(errors, []);
	} finally {
		await browser.close();
		await new Promise((resolve) => server.close(resolve));
	}
});
