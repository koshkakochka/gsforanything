// Three different scenes, written the way the 2.5D prompt tells a model to write them.
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const require = createRequire('/tmp/package.json');
const { webkit, devices } = require('playwright-core');
const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '../..');
const port = Number(process.env.SIM_PORT || 3686);
const origin = `http://127.0.0.1:${port}`;
const shots = '/opt/cursor/artifacts';
mkdirSync(shots, { recursive: true });
let fails = 0, n = 0;
const ok = (name, cond, extra = '') => { n++; if (!cond) fails++; console.log(`${cond ? 'PASS' : 'FAIL'} ${name}${extra ? ' — ' + extra : ''}`); };

const scenes = {
	ttt: `
		const d = gs['2.5d'];
		const w = 420, h = 520;
		d.setSize(w, h);
		window.gs25dHit = '';
		d.raisedText({ x: 24, y: 16, text: 'Tic tac toe', size: 32, w: 372, h: 48 });
		for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) {
			const id = r + ',' + c;
			d.raisedBox({ id, x: 40 + c * 116, y: 90 + r * 116, w: 100, h: 100, color: (r + c) % 2 ? '#f2c14e' : '#f7f4ea', label: id, onTap() { window.gs25dHit = id; } });
		}
		d.raisedButton({ id: 'reset', x: 40, y: 450, w: 340, h: 52, label: 'Reset', onTap() { window.gs25dHit = 'reset'; } });
	`,
	platform: `
		const d = gs['2.5d'];
		d.setSize(640, 360);
		window.gs25dHit = '';
		d.layer({ id: 'sky', x: 0, y: 0, w: 640, h: 360, color: '#8ecae6', distance: 0.62 });
		d.layer({ id: 'hills', x: -30, y: 140, w: 700, h: 230, color: '#95d5b2', distance: 0.34 });
		d.layer({ id: 'ridge', x: 0, y: 200, w: 640, h: 170, color: '#40916c', distance: 0.16 });
		const ground = d.raisedBox({ id: 'ground', x: 0, y: 280, w: 640, h: 80, color: '#2a9d8f', label: '' });
		d.raisedBox({ id: 'plat', x: 180, y: 180, w: 140, h: 28, color: '#e9c46a', elevate: ground.depth * 0.35 });
		d.raisedBox({ id: 'plat2', x: 400, y: 120, w: 120, h: 28, color: '#e9c46a', elevate: ground.depth * 0.35 });
		d.raisedBox({ id: 'player', x: 48, y: 200, w: 48, h: 72, color: '#e76f51', label: 'P', elevate: ground.depth, onTap() { window.gs25dHit = 'player'; } });
		d.token({ id: 'coin', x: 250, y: 150, r: 14, color: '#ffd166', elevate: ground.depth });
	`,
	menu: `
		const d = gs['2.5d'];
		d.setSize(480, 640);
		window.gs25dHit = '';
		const table = d.raisedPanel({ id: 'table', x: 16, y: 16, w: 448, h: 608, color: '#1b4332' });
		d.raisedText({ x: 40, y: 36, text: 'Card table', size: 32, w: 400, h: 48, color: '#d8f3dc', elevate: table.depth });
		for (let i = 0; i < 3; i++) {
			d.raisedBox({ id: 'card' + i, x: 48 + i * 130, y: 140, w: 110, h: 160, color: i === 1 ? '#f4f1e8' : '#ee6c4d', label: 'A' + (i + 1), elevate: table.depth, onTap() { window.gs25dHit = 'card' + i; } });
		}
		d.token({ id: 'chip', x: 240, y: 420, r: 28, color: '#ffd60a', elevate: table.depth });
		d.raisedButton({ id: 'deal', x: 48, y: 520, w: 384, h: 56, label: 'Deal', elevate: table.depth, onTap() { window.gs25dHit = 'deal'; } });
	`,
};

const sim = spawn(process.execPath, [join(repoRoot, 'test-harness/community-grid/vercel-sim.mjs')], {
	cwd: repoRoot, env: { ...process.env, SIM_PORT: String(port) }, stdio: ['ignore', 'pipe', 'pipe'],
});
let simLog = '';
await new Promise((resolve, reject) => {
	const timer = setTimeout(() => reject(new Error(simLog)), 30000);
	const on = (b) => { simLog += b; if (simLog.includes(`vercel-sim on ${port}`)) { clearTimeout(timer); resolve(); } };
	sim.stdout.on('data', on); sim.stderr.on('data', on);
});

async function inspect(page, id) {
	return page.evaluate((id) => {
		const root = scene.getObjectByName('gs-25d-root');
		root.updateMatrixWorld(true);
		const gl = renderer.getContext();
		const read = (world) => {
			const ndc = world.clone().project(camera);
			const x = Math.max(0, Math.min(gl.drawingBufferWidth - 1, Math.round((ndc.x * 0.5 + 0.5) * (gl.drawingBufferWidth - 1))));
			const y = Math.max(0, Math.min(gl.drawingBufferHeight - 1, Math.round((ndc.y * 0.5 + 0.5) * (gl.drawingBufferHeight - 1))));
			const buf = new Uint8Array(4);
			gl.readPixels(x, y, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, buf);
			return { ndc, lum: buf[0] + buf[1] + buf[2] };
		};
		const groups = [];
		root.traverse((obj) => { if (obj.name === 'gs-25d-piece') groups.push(obj); });
		let inside = true;
		let sides = 0;
		let target = null;
		const rect = renderer.domElement.getBoundingClientRect();
		for (const g of groups) {
			const top = g.children.find((c) => c.geometry && (c.geometry.type === 'PlaneGeometry' || c.geometry.type === 'CircleGeometry'));
			const body = g.children.find((c) => c.geometry && (c.geometry.type === 'BoxGeometry' || c.geometry.type === 'CylinderGeometry' || c.geometry.type === 'CapsuleGeometry'));
			if (!top || !body) continue;
			const topW = top.getWorldPosition(new THREE.Vector3());
			const width = body.geometry.parameters.width || ((body.geometry.parameters.radius || body.geometry.parameters.radiusTop || 0.05) * 2);
			const left = g.localToWorld(new THREE.Vector3(-width / 2, 0, body.position.z || 0));
			const a = read(topW);
			const b = read(left);
			if ([a.ndc.x, a.ndc.y, b.ndc.x, b.ndc.y].some((v) => v < -1 || v > 1)) inside = false;
			if (b.lum + 12 < a.lum) sides++;
			if (g.userData.pieceId === id) {
				target = {
					x: rect.left + (a.ndc.x * 0.5 + 0.5) * rect.width,
					y: rect.top + (-a.ndc.y * 0.5 + 0.5) * rect.height,
					scaleZ: g.scale.z,
				};
			}
		}
		return { inside, sides, pieces: groups.length, target, playing: window.gsSceneMode.playing() };
	}, id);
}

async function run(page, name, label, tapId) {
	await page.goto(origin + '/', { waitUntil: 'domcontentloaded', timeout: 60000 });
	await page.waitForFunction(() => window.gsSessionCode, { timeout: 25000 });
	await page.evaluate(() => { document.getElementById('desktop-chat').style.display = 'none'; });
	await page.evaluate(async (code) => { await window.gsSessionCode.add(code); }, scenes[name]);
	await page.waitForFunction(() => window.gsSceneMode.playing() === '2.5d' && scene.getObjectByName('gs-25d-root')?.visible, { timeout: 4000 });
	await page.waitForTimeout(350);
	await page.screenshot({ path: join(shots, `oblique-${name}-${label}.png`) });
	const view = await inspect(page, tapId);
	ok(`${label} ${name} fits and shows side walls`, view.playing === '2.5d' && view.inside && view.sides >= 2 && view.pieces >= 3, JSON.stringify(view));
	if (view.target) {
		if (label === 'iphone') await page.touchscreen.tap(view.target.x, view.target.y);
		else await page.mouse.click(view.target.x, view.target.y);
		await page.waitForTimeout(120);
	}
	const hit = await page.evaluate(() => window.gs25dHit);
	ok(`${label} ${name} tap hits the piece`, hit === tapId, JSON.stringify(hit));
}

const browser = await webkit.launch({ headless: true });
try {
	for (const [label, opts] of [['desktop', { viewport: { width: 1280, height: 800 } }], ['iphone', devices['iPhone 13']]]) {
		const ctx = await browser.newContext(opts);
		const page = await ctx.newPage();
		await run(page, 'ttt', label, '1,1');
		await run(page, 'platform', label, 'player');
		await run(page, 'menu', label, 'deal');
		await ctx.close();
	}
} finally {
	await browser.close();
	sim.kill();
}
console.log(`\n${n - fails}/${n} passed`);
process.exit(fails ? 1 : 0);
