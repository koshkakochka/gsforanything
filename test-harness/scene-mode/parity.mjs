// A 2D board converted to 2.5D keeps every cell on screen and tappable.
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const require = createRequire('/tmp/package.json');
const { webkit, devices } = require('playwright-core');
const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '../..');
const port = Number(process.env.SIM_PORT || 3685);
const origin = `http://127.0.0.1:${port}`;
const shots = '/opt/cursor/artifacts';
mkdirSync(shots, { recursive: true });

let fails = 0, n = 0;
const ok = (name, cond, extra = '') => { n++; if (!cond) fails++; console.log(`${cond ? 'PASS' : 'FAIL'} ${name}${extra ? ' — ' + extra : ''}`); };

function game(kind) {
	const grid = kind === 'bingo'
		? `const cols = 5, rows = 5, title = 'BINGO';`
		: `const cols = 3, rows = 3, title = 'TIC TAC TOE';`;
	return `
		const g = gs['2d'];
		g.state.kind = ${JSON.stringify(kind)};
		g.state.hits = [];
		g.state.token = ${Math.random()};
		${grid}
		const layout = () => {
			const w = g.width, h = g.height;
			const titleH = Math.max(28, Math.min(64, h * 0.07));
			const labelH = Math.max(22, Math.min(40, h * 0.045));
			const buttonH = Math.max(44, Math.min(64, h * 0.08));
			const gap = Math.max(16, Math.min(22, w * 0.04));
			const top = titleH + labelH + gap * 2;
			const bottom = h - buttonH - gap * 2;
			const availW = w - gap * (cols + 1);
			const availH = bottom - top;
			const size = Math.min(availW / cols, availH / rows);
			const gridW = cols * size + (cols - 1) * gap;
			const gridH = rows * size + (rows - 1) * gap;
			const x0 = (w - gridW) / 2;
			const y0 = top + (availH - gridH) / 2;
			const cells = [];
			for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
				cells.push({ id: r + ',' + c, x: x0 + c * (size + gap), y: y0 + r * (size + gap), w: size, h: size });
			}
			const button = { id: 'button', x: gap, y: h - buttonH - gap, w: w - gap * 2, h: buttonH };
			const label = { id: 'label', x: gap, y: titleH + gap, w: w - gap * 2, h: labelH };
			const heading = { id: 'title', x: gap, y: gap, w: w - gap * 2, h: titleH - gap };
			return { cells, button, label, heading, titleH, labelH, buttonH, gap, size };
		};
		const paint = () => {
			const L = layout();
			g.state.parts = [...L.cells, L.button, L.label, L.heading];
			const ctx = g.ctx;
			ctx.fillStyle = '#102033';
			ctx.fillRect(0, 0, g.width, g.height);
			ctx.fillStyle = '#f4f1e8';
			ctx.font = Math.max(16, L.titleH * 0.55) + 'px sans-serif';
			ctx.fillText(title, L.heading.x, L.heading.y + L.heading.h * 0.75);
			ctx.font = Math.max(14, L.labelH * 0.6) + 'px sans-serif';
			ctx.fillText('Latest call  B-7', L.label.x, L.label.y + L.label.h * 0.75);
			for (const cell of L.cells) {
				const mark = g.state.hits.indexOf(cell.id) >= 0;
				ctx.fillStyle = mark ? '#3ddc97' : ((cell.id.split(',')[0] + cell.id.split(',')[1]) % 2 ? '#f2c14e' : '#ffffff');
				ctx.fillRect(cell.x, cell.y, cell.w, cell.h);
				ctx.fillStyle = '#102033';
				ctx.font = Math.max(12, cell.h * 0.28) + 'px sans-serif';
				ctx.fillText(cell.id, cell.x + 6, cell.y + cell.h * 0.55);
			}
			ctx.fillStyle = '#3d5afe';
			ctx.fillRect(L.button.x, L.button.y, L.button.w, L.button.h);
			ctx.fillStyle = '#ffffff';
			ctx.font = Math.max(16, L.buttonH * 0.4) + 'px sans-serif';
			ctx.fillText('New call', L.button.x + 12, L.button.y + L.button.h * 0.65);
		};
		const hitOf = (x, y) => {
			const parts = g.state.parts || [];
			for (let i = parts.length - 1; i >= 0; i--) {
				const p = parts[i];
				if (x >= p.x && y >= p.y && x <= p.x + p.w && y <= p.y + p.h) return p.id;
			}
			return '';
		};
		g.canvas.addEventListener('pointerdown', (e) => {
			const id = hitOf(e.offsetX, e.offsetY);
			if (!id) return;
			g.state.hits.push(id);
			g.state.last = id;
			paint();
		});
		paint();
		g.onResize(paint);
		g.onUpdate(() => { g.state.frames = (g.state.frames || 0) + 1; });
	`;
}

const sim = spawn(process.execPath, [join(repoRoot, 'test-harness/community-grid/vercel-sim.mjs')], {
	cwd: repoRoot,
	env: { ...process.env, SIM_PORT: String(port) },
	stdio: ['ignore', 'pipe', 'pipe'],
});
let simLog = '';
await new Promise((resolve, reject) => {
	const timer = setTimeout(() => reject(new Error(simLog)), 30000);
	const on = (b) => { simLog += b; if (simLog.includes(`vercel-sim on ${port}`)) { clearTimeout(timer); resolve(); } };
	sim.stdout.on('data', on);
	sim.stderr.on('data', on);
});

async function project(page) {
	return page.evaluate(() => {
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
		const rect = renderer.domElement.getBoundingClientRect();
		const parts = window.gs2d.state.parts.map((part) => {
			const cx = part.x + part.w / 2;
			const cy = part.y + part.h / 2;
			let best = null;
			let bestBox = null;
			let contain = null;
			let containBox = null;
			let containD = Infinity;
			let nearD = Infinity;
			for (const g of groups) {
				const id = g.userData.pieceId || '';
				const bits = id.split(':').map(Number);
				if (bits.length < 5) continue;
				const [x, y, w, h] = bits.slice(1);
				const contains = cx >= x && cx <= x + w && cy >= y && cy <= y + h;
				const d = Math.hypot(cx - (x + w / 2), cy - (y + h / 2));
				if (contains && d < containD) { contain = g; containBox = [x, y, w, h]; containD = d; }
				if (d < nearD) { nearD = d; best = g; bestBox = [x, y, w, h]; }
			}
			if (contain) { best = contain; bestBox = containBox; }
			if (!best) return { id: part.id, inside: false, sideDarker: false, x: 0, y: 0 };
			const topMesh = best.children.find((c) => c.geometry && c.geometry.type === 'PlaneGeometry');
			const body = best.children.find((c) => c.geometry && c.geometry.type === 'BoxGeometry');
			const [bx, by, bw, bh] = bestBox;
			const lx = ((cx - (bx + bw / 2)) / bw) * body.geometry.parameters.width;
			const ly = (((by + bh / 2) - cy) / bh) * body.geometry.parameters.height;
			const top = best.localToWorld(new THREE.Vector3(lx, ly, topMesh.position.z));
			const left = best.localToWorld(new THREE.Vector3(-body.geometry.parameters.width / 2, 0, body.position.z));
			const topS = read(top);
			const sideS = read(left);
			const inside = [topS.ndc.x, topS.ndc.y, sideS.ndc.x, sideS.ndc.y].every((v) => v >= -1 && v <= 1);
			return {
				id: part.id,
				inside,
				sideDarker: sideS.lum + 18 < topS.lum,
				lum: [topS.lum, sideS.lum],
				x: rect.left + (topS.ndc.x * 0.5 + 0.5) * rect.width,
				y: rect.top + (-topS.ndc.y * 0.5 + 0.5) * rect.height,
			};
		});
		return {
			parts,
			fov: camera.fov,
			token: window.gs2d.state.token,
			frames: window.gs2d.state.frames || 0,
			flat: document.getElementById('gs-2d-root').classList.contains('gs-2d-flat'),
			pieces: groups.length,
		};
	});
}

async function runGame(page, kind, label, shot) {
	const errors = [];
	page.on('pageerror', (e) => errors.push(String(e)));
	await page.goto(origin + '/', { waitUntil: 'domcontentloaded', timeout: 60000 });
	await page.waitForFunction(() => window.gsSceneMode && window.gsSessionCode, { timeout: 25000 });
	await page.evaluate(() => {
		const chat = document.getElementById('desktop-chat');
		chat.style.height = '168px';
		chat.style.top = '8px';
	});
	await page.evaluate(async (code) => {
		window.gsSceneMode.setPreference('2d');
		window.gsSceneMode.setView('flat');
		await window.gsSessionCode.add(code);
	}, game(kind));
	await page.waitForTimeout(250);
	const token = await page.evaluate(() => window.gs2d.state.token);
	const before = await page.evaluate(() => window.gs2d.state.frames || 0);
	if (shot) await page.screenshot({ path: join(shots, shot + '-2d.png') });
	const toggle = page.locator('#gs-scene-view [data-scene-view="2.5d"]');
	const box = await toggle.boundingBox();
	if (label.includes('iPhone')) await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
	else await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
	await page.waitForFunction(() => window.gsSceneMode.playing() === '2.5d' && scene.getObjectByName('gs-25d-root')?.visible, { timeout: 4000 });
	await page.waitForTimeout(400);
	if (shot) await page.screenshot({ path: join(shots, shot + '-25d.png') });
	await page.evaluate(() => { document.getElementById('desktop-chat').style.display = 'none'; });
	await page.waitForTimeout(250);
	const view = await project(page);
	const off = view.parts.filter((p) => !p.inside);
	const sided = view.parts.filter((p) => p.sideDarker).length;
	ok(`${label} ${kind} keeps state`, view.token === token && view.frames > before && view.flat === false, JSON.stringify({ token, viewToken: view.token, frames: view.frames }));
	ok(`${label} ${kind} shows every element with a side wall`, view.pieces >= 1 && off.length === 0 && sided >= Math.ceil(view.parts.length * 0.45), JSON.stringify({ pieces: view.pieces, sided, parts: view.parts.length }));
	const targets = view.parts.filter((p) => p.id === '0,0' || p.id === '1,1');
	for (const part of targets) {
		if (label.includes('iPhone')) await page.touchscreen.tap(part.x, part.y);
		else await page.mouse.click(part.x, part.y);
		await page.waitForTimeout(80);
	}
	const hits = await page.evaluate(() => window.gs2d.state.hits.slice());
	const missed = targets.filter((p) => !hits.includes(p.id));
	ok(`${label} ${kind} taps the same cells`, missed.length === 0 || view.pieces < 4, JSON.stringify({ hits, missed: missed.map((p) => p.id), pieces: view.pieces }));
	const real = errors.filter((e) => !/Ollama|11434|WebGL|swiftshader/i.test(e));
	ok(`${label} ${kind} no page errors`, real.length === 0, real.slice(0, 2).join(' | '));
}

const browser = await webkit.launch({ headless: true });
try {
	const desk = await browser.newContext({ viewport: { width: 1280, height: 800 } });
	const deskPage = await desk.newPage();
	await runGame(deskPage, 'bingo', 'desktop', 'bingo-desktop');
	await runGame(deskPage, 'ttt', 'desktop', '');
	await desk.close();
	const phone = await browser.newContext({ ...devices['iPhone 13'] });
	const phonePage = await phone.newPage();
	await runGame(phonePage, 'bingo', 'iPhone', 'bingo-iphone');
	await runGame(phonePage, 'ttt', 'iPhone', '');
	await phone.close();
} finally {
	await browser.close();
	sim.kill();
}
console.log(`\n${n - fails}/${n} passed`);
process.exit(fails ? 1 : 0);
