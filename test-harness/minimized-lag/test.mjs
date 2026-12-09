// Minimizing the chat window must not stall the frame after scene code has
// filled the Code tab. The origin gizmo used to read offsetParent every frame;
// on a display:none window that walks the whole highlighted source.
//   node test-harness/minimized-lag/test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

function loadPuppeteer() {
	const bundled = '/tmp/pw-agent/node_modules/puppeteer-core/package.json';
	if (fs.existsSync(bundled)) return createRequire(bundled)('puppeteer-core');
	return createRequire(import.meta.url)('puppeteer-core');
}
const puppeteer = loadPuppeteer();
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../site-source');

function contentType(file) {
	const ext = path.extname(file);
	if (ext === '.js' || ext === '.mjs') return 'text/javascript; charset=utf-8';
	if (ext === '.html') return 'text/html; charset=utf-8';
	return 'application/octet-stream';
}

async function listen() {
	const server = http.createServer((req, res) => {
		const url = new URL(req.url || '/', 'http://127.0.0.1');
		if (url.pathname.startsWith('/api/')) {
			res.writeHead(200, { 'content-type': 'application/json' });
			const body = url.pathname === '/api/backends'
				? { backends: { claude: { label: 'Claude', provider: 'claude', available: true } }, default: 'claude' }
				: url.pathname === '/api/prompts'
					? { systemPrompt: 's', fixCodePrompt: 'f', themePrompt: 't', chatPromptRequired: 'c', maxCustomPromptChars: 40000 }
					: { scenes: [] };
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

test('minimized chat stays as fast as the open panel after scene code runs', { timeout: 120000 }, async () => {
	const { server, base } = await listen();
	const browser = await puppeteer.launch({
		executablePath: process.env.CHROME || '/usr/bin/google-chrome',
		headless: 'new',
		args: ['--no-sandbox', '--disable-dev-shm-usage', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
	});
	try {
		const page = await browser.newPage();
		page.on('pageerror', (err) => console.log('PAGE', err.message));
		await page.setViewport({ width: 1400, height: 900 });
		await page.evaluateOnNewDocument(() => {
			const parentDesc = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetParent');
			const widthDesc = Object.getOwnPropertyDescriptor(Element.prototype, 'clientWidth');
			window.__gizmoOffsetParent = 0;
			window.__gizmoClientWidth = 0;
			Object.defineProperty(HTMLElement.prototype, 'offsetParent', {
				configurable: true,
				get() {
					if (this.id === 'dchat-origin-gizmo') window.__gizmoOffsetParent++;
					return parentDesc.get.call(this);
				},
			});
			if (widthDesc && widthDesc.get) {
				Object.defineProperty(Element.prototype, 'clientWidth', {
					configurable: true,
					get() {
						if (this.id === 'dchat-origin-gizmo') window.__gizmoClientWidth++;
						return widthDesc.get.call(this);
					},
				});
			}
		});
		await page.goto(base + '/', { waitUntil: 'domcontentloaded', timeout: 90000 });
		await page.waitForFunction(() => window.gsPerf && window.gsPerf.frames > 3, { timeout: 30000 });
		await page.evaluate(() => {
			const pieces = [];
			for (let i = 0; i < 80; i++) {
				pieces.push(`const m${i} = new THREE.Mesh(new THREE.BoxGeometry(0.05,0.05,0.05), new THREE.MeshStandardMaterial({ color: 0x3366cc }));`);
				pieces.push(`m${i}.name = "b${i}";`);
				pieces.push(`m${i}.position.set(${(i % 10) - 5}, 0.2, ${-2 - Math.floor(i / 10)});`);
				pieces.push(`scene.add(m${i});`);
			}
			pieces.push('window._vrAnimations.push((t) => { for (let i = 0; i < 80; i++) { const o = scene.getObjectByName("b" + i); if (o) o.rotation.y = t * 0.001; } });');
			const filler = Array.from({ length: 3500 }, (_, i) => `function kept${i}(x){ return x + ${i}; }`).join('\n');
			const src = filler + '\n' + pieces.join('\n');
			document.querySelector('[data-tab="code"]').click();
			const ed = document.getElementById('dchat-code-editor');
			Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(ed, src);
			ed.dispatchEvent(new Event('input', { bubbles: true }));
			document.getElementById('dchat-code-apply').click();
		});
		await page.waitForFunction(() => (window._vrAnimations || []).length > 0 && (document.getElementById('dchat-code-highlight')?.textContent || '').length > 10000, { timeout: 20000 });
		await new Promise((r) => setTimeout(r, 400));

		async function sample() {
			await page.evaluate(() => { window.__gizmoOffsetParent = 0; window.__gizmoClientWidth = 0; window.gsPerf.reset(); });
			await new Promise((r) => setTimeout(r, 800));
			return page.evaluate(() => {
				const s = window.gsPerf.stats();
				return {
					frames: window.gsPerf.frames,
					cpu: s.avg,
					p95: s.p95,
					offsetParent: window.__gizmoOffsetParent,
					clientWidth: window.__gizmoClientWidth,
					hidden: document.getElementById('desktop-chat').classList.contains('hidden'),
				};
			});
		}

		const open = await sample();
		await page.evaluate(() => document.getElementById('desktop-chat-minimize').click());
		await page.waitForFunction(() => document.getElementById('desktop-chat').classList.contains('hidden'));
		const minimized = await sample();
		console.log(JSON.stringify({ open, minimized }));

		assert.equal(open.hidden, false);
		assert.equal(minimized.hidden, true);
		assert.equal(minimized.offsetParent, 0, 'gizmo must not read offsetParent while the chat window is minimized');
		assert.equal(minimized.clientWidth, 0, 'gizmo must not measure itself while the chat window is minimized');
		assert.ok(minimized.frames >= open.frames * 0.85, `minimized frames ${minimized.frames} vs open ${open.frames}`);
		assert.ok(minimized.cpu <= open.cpu + 1.5, `minimized cpu ${minimized.cpu.toFixed(2)}ms vs open ${open.cpu.toFixed(2)}ms`);

		await page.evaluate(() => document.getElementById('ui-toggle').click());
		await page.waitForFunction(() => !document.getElementById('desktop-chat').classList.contains('hidden'));
		await page.evaluate(() => document.querySelector('[data-tab="env"]').click());
		const env = await sample();
		assert.equal(env.hidden, false);
		assert.ok(env.clientWidth > 0, 'gizmo still tracks the view while the Environment tab is showing');
	} finally {
		await browser.close();
		await new Promise((resolve) => server.close(resolve));
	}
});
