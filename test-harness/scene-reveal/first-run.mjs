// First chat execution versus Re-run. The reply is injected through the
// same streamed /api/chat path sendMessage uses.
import { spawn } from 'node:child_process';
import { join } from 'node:path';
import puppeteer from 'puppeteer-core';

const repoRoot = '/agent/repos/gsforanything';
const port = 3696;
const base = `http://127.0.0.1:${port}`;

const child = spawn(process.execPath, [join(repoRoot, 'test-harness/community-grid/vercel-sim.mjs')], {
	cwd: repoRoot,
	env: { ...process.env, SIM_PORT: String(port) },
	stdio: ['ignore', 'pipe', 'pipe'],
});
let simLog = '';
await new Promise((resolve, reject) => {
	const timer = setTimeout(() => reject(new Error('sim\n' + simLog)), 30000);
	const onData = (buf) => { simLog += buf.toString(); if (simLog.includes(`vercel-sim on ${port}`)) { clearTimeout(timer); resolve(); } };
	child.stdout.on('data', onData);
	child.stderr.on('data', onData);
});

const browser = await puppeteer.launch({
	executablePath: process.env.CHROME || '/usr/bin/google-chrome',
	headless: 'new',
	args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});

function fence(code) {
	return 'Here it is.\n\n```vr-exec\n' + code.trim() + '\n```\nDone.';
}

const cases = [
	{
		name: 'explicit-3d-cube',
		prompt: 'make a 3D spinning cube',
		code: `
const cube = new THREE.Mesh(new THREE.BoxGeometry(1.2, 1.2, 1.2), new THREE.MeshStandardMaterial({ color: 0x2f80ed }));
cube.name = 'shown-box';
cube.position.set(0, 1, -2);
scene.add(cube);
gs.onUpdate(() => { cube.rotation.y += 0.02; });
`,
		see: (s) => s.box && s.playing === '3d' && !s.parked && s.width > 100,
	},
	{
		name: '2d-pong',
		prompt: 'make a 2D pong game',
		code: `
const g = gs['2d'];
g.onUpdate(() => {
  g.ctx.fillStyle = '#111827';
  g.ctx.fillRect(0, 0, g.width, g.height);
  g.ctx.fillStyle = '#e11d48';
  g.ctx.fillRect(40, g.height / 2 - 30, 28, 90);
  g.ctx.fillRect(g.width - 70, g.height / 2 - 30, 28, 90);
  g.ctx.beginPath();
  g.ctx.arc(g.width / 2, g.height / 2, 16, 0, Math.PI * 2);
  g.ctx.fill();
});
`,
		see: (s) => s.playing === '2d' && s.flat && s.pixel[0] + s.pixel[1] + s.pixel[2] > 40,
	},
	{
		name: '25d-without-the-word',
		prompt: 'make a little cabinet scene',
		code: `
const d = gs['2.5d'];
d.setSize(640, 400);
d.raisedBox({ id: 'slab', x: 80, y: 70, w: 280, h: 110, color: '#e85d04', label: 'cabinet' });
`,
		see: (s) => s.playing === '2.5d' && s.slab && !s.parked && s.width > 100,
	},
	{
		name: '25d-slab',
		prompt: 'make a 2.5D scene',
		code: `
const d = gs['2.5d'];
d.setSize(640, 400);
d.raisedBox({ id: 'slab', x: 80, y: 70, w: 280, h: 110, color: '#e85d04', label: '2.5D' });
`,
		see: (s) => s.playing === '2.5d' && s.slab && !s.parked && s.width > 100 && s.fov <= 25,
	},
	{
		name: 'cube-no-word-3d',
		prompt: 'make a spinning cube',
		code: `
const cube = new THREE.Mesh(new THREE.BoxGeometry(1.2, 1.2, 1.2), new THREE.MeshStandardMaterial({ color: 0xf59e0b }));
cube.name = 'shown-box';
cube.position.set(0, 1, -2);
scene.add(cube);
gs.onUpdate(() => { cube.rotation.y += 0.02; });
`,
		see: (s) => s.box && !s.parked && s.width > 100 && !s.flat,
	},
	{
		name: 'settimeout-2d',
		prompt: 'make a 2D scene',
		code: `
const g = gs['2d'];
gs.setTimeout(() => {
  g.ctx.fillStyle = '#16a34a';
  g.ctx.fillRect(0, 0, g.width, g.height);
}, 40);
`,
		see: (s) => s.flat && s.pixel[1] > 80,
	},
	{
		name: 'async-add',
		prompt: 'make a 3D scene',
		code: `
await new Promise((r) => gs.setTimeout(r, 50));
const cube = new THREE.Mesh(new THREE.BoxGeometry(1.2, 1.2, 1.2), new THREE.MeshStandardMaterial({ color: 0xa855f7 }));
cube.name = 'shown-box';
cube.position.set(0, 1, -2);
scene.add(cube);
`,
		see: (s) => s.box && s.playing === '3d' && !s.parked && s.width > 100,
	},
	{
		name: 'own-canvas',
		prompt: 'make a 2D game',
		code: `
const c = document.createElement('canvas');
c.id = 'own-canvas';
c.width = 400; c.height = 300;
c.style.cssText = 'position:fixed;left:480px;top:140px;z-index:5000;';
document.body.appendChild(c);
const x = c.getContext('2d');
x.fillStyle = '#facc15';
x.fillRect(0, 0, 400, 300);
`,
		see: (s) => s.ownPixel && s.ownPixel[0] > 200 && s.ownPixel[1] > 180,
	},
	{
		name: 'p5-surface',
		prompt: 'make a 2D pong game with p5',
		code: `
await gsCreateP5Surface((p) => {
  p.setup = () => { p.createCanvas(640, 360); };
  p.draw = () => { p.background(220, 40, 60); p.fill(255); p.rect(80, 80, 160, 100); };
});
`,
		see: (s) => s.playing === '2d' && s.view === 'flat' && s.flat && s.p5Red,
	},
];

async function boot(page) {
	await page.evaluateOnNewDocument(() => {
		const orig = window.fetch.bind(window);
		const json = (data) => new Response(JSON.stringify(data), { headers: { 'content-type': 'application/json' } });
		window.fetch = async (url, opts = {}) => {
			const u = String(url);
			if (u.includes('/api/backends')) {
				return json({ backends: { claude: { label: 'Claude', provider: 'claude', available: true } }, default: 'claude' });
			}
			if (u.includes('/api/chat')) {
				const text = window.__gsReply || '';
				const body = `data: ${JSON.stringify({ type: 'delta', text })}\n\ndata: ${JSON.stringify({ type: 'done' })}\n\n`;
				return new Response(body, { status: 200, headers: { 'content-type': 'text/event-stream' } });
			}
			if (u.includes('/api/')) return json({});
			return orig(url, opts);
		};
	});
	await page.goto(base + '/', { waitUntil: 'domcontentloaded', timeout: 60000 });
	await page.waitForFunction(() => window.gsSceneMode && document.getElementById('desktop-send-button'), { timeout: 20000 });
}

function sampleSrc() {
	const canvas = renderer.domElement;
	const c = document.getElementById('gs-2d-canvas');
	const d = c.getContext('2d').getImageData(60, Math.floor(c.height / 4), 1, 1).data;
	const own = document.getElementById('own-canvas');
	let ownPixel = null;
	if (own) {
		try {
			const od = own.getContext('2d').getImageData(8, 8, 1, 1).data;
			ownPixel = [od[0], od[1], od[2]];
		} catch { ownPixel = 'tainted'; }
	}
	let slab = false;
	scene.traverse((o) => { if (o.userData && o.userData.pieceId === 'slab') slab = true; });
	let p5Red = false;
	for (const el of document.querySelectorAll('#gs-2d-root .gs-p5-host canvas, .gs-p5-host canvas')) {
		try {
			const ctx = el.getContext('2d');
			if (!ctx) continue;
			const px = ctx.getImageData(4, 4, 1, 1).data;
			if (px[0] > 150 && px[1] < 90) p5Red = true;
		} catch { /* canvas not readable */ }
	}
	const p5 = p5Red || [...document.querySelectorAll('canvas')].some((el) => el.id !== 'gs-2d-canvas' && el !== renderer.domElement && el.width > 100);
	return {
		playing: window.gsSceneMode.playing(),
		pref: window.gsSceneMode.preference(),
		view: window.gsSceneMode.view(),
		flat: document.getElementById('gs-2d-root').classList.contains('gs-2d-flat'),
		parked: canvas.classList.contains('gs-webgl-parked'),
		width: canvas.width,
		fov: Math.round(camera.fov),
		box: !!scene.getObjectByName('shown-box'),
		slab,
		p5,
		p5Red,
		pixel: [d[0], d[1], d[2]],
		ownPixel,
		loop: window.gsPerf.state().loop,
		rendered: window.gsPerf.state().rendered,
		editor: (document.getElementById('dchat-code-editor')?.value || '').slice(0, 80),
	};
}

const results = [];
try {
	for (const item of cases) {
		const page = await browser.newPage();
		const errors = [];
		page.on('pageerror', (err) => errors.push(String(err).slice(0, 220)));
		await page.setViewport({ width: 1280, height: 800 });
		await boot(page);
		await page.evaluate((reply) => { window.__gsReply = reply; }, fence(item.code));
		await page.evaluate((prompt) => {
			const el = document.getElementById('desktop-chat-input');
			el.value = prompt;
			el.dispatchEvent(new Event('input', { bubbles: true }));
			document.getElementById('desktop-send-button').click();
		}, item.prompt);
		let first = null;
		const start = Date.now();
		while (Date.now() - start < 2500) {
			first = await page.evaluate(sampleSrc);
			if (item.see(first)) break;
			await new Promise((r) => setTimeout(r, 80));
		}
		const firstOk = item.see(first);
		await page.evaluate(() => document.getElementById('desktop-chat')?.classList.add('hidden'));
		await page.screenshot({ path: `/tmp/first-${item.name}.png` });
		let second = null;
		let secondOk = false;
		if (!firstOk) {
			await page.evaluate(() => document.getElementById('desktop-chat')?.classList.remove('hidden'));
			const can = await page.evaluate(() => {
				const b = document.getElementById('gs-rerun-btn');
				return b && !b.disabled;
			});
			if (can) {
				await page.evaluate(() => document.getElementById('gs-rerun-btn').click());
				const t = Date.now();
				while (Date.now() - t < 2000) {
					second = await page.evaluate(sampleSrc);
					if (item.see(second)) break;
					await new Promise((r) => setTimeout(r, 80));
				}
				secondOk = item.see(second);
				await page.evaluate(() => document.getElementById('desktop-chat')?.classList.add('hidden'));
				await page.screenshot({ path: `/tmp/rerun-${item.name}.png` });
			} else second = { rerunDisabled: true };
		}
		const realErr = errors.filter((e) => !/404|favicon/i.test(e));
		console.log(`${firstOk ? 'PASS' : 'FAIL'} ${item.name} shows on the first chat run${firstOk ? '' : (secondOk ? ' (only after Re-run)' : '')}`);
		if (!firstOk) console.log('  first', JSON.stringify(first), second ? '\n  rerun ' + JSON.stringify(second) : '');
		if (realErr.length) console.log('  err', realErr.slice(0, 2));
		results.push(firstOk);
		await page.close();
	}
	const failed = results.filter((ok) => !ok).length;
	console.log(`\n${results.length - failed}/${results.length} first runs visible`);
	if (failed) process.exitCode = 1;
} finally {
	await browser.close();
	child.kill();
}
