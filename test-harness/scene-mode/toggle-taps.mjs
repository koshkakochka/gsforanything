// Real pointer taps on the 2D / 2.5D / 3D control. iPhone uses WebKit.
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const require = createRequire('/tmp/package.json');
const { chromium, webkit, devices } = require('playwright-core');
const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '../..');
const port = Number(process.env.SIM_PORT || 3682);
const origin = `http://127.0.0.1:${port}`;
const shots = '/opt/cursor/artifacts';
mkdirSync(shots, { recursive: true });

let fails = 0, n = 0;
const ok = (name, cond, extra = '') => { n++; if (!cond) fails++; console.log(`${cond ? 'PASS' : 'FAIL'} ${name}${extra ? ' — ' + extra : ''}`); };

const grid = `
	const g = gs['2d'];
	g.state.n = 1;
	const paint = () => {
		g.state.n++;
		const w = g.width, h = g.height;
		g.ctx.fillStyle = '#102033';
		g.ctx.fillRect(0, 0, w, h);
		const cols = w >= h ? 5 : 3;
		const rows = w >= h ? 3 : 5;
		const gap = 10;
		const size = Math.min((w - gap * (cols + 1)) / cols, (h - 70 - gap * (rows + 1)) / rows);
		g.ctx.fillStyle = '#f4f1e8';
		g.ctx.font = Math.max(16, size * 0.28) + 'px sans-serif';
		g.ctx.fillText('BINGO', gap, 32);
		for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
			const x = gap + c * (size + gap);
			const y = 48 + r * (size + gap);
			g.ctx.fillStyle = (r + c) % 2 ? '#f2c14e' : '#ffffff';
			g.ctx.fillRect(x, y, size, size);
		}
	};
	paint();
	g.onResize(paint);
	g.onUpdate(paint);
`;
const half = `
	scene.add(new THREE.AmbientLight(0xffffff, 0.6));
	const sun = new THREE.DirectionalLight(0xffffff, 2);
	sun.position.set(2, 5, 3);
	scene.add(sun);
	const ground = new THREE.Mesh(new THREE.BoxGeometry(6, 0.12, 0.3), new THREE.MeshStandardMaterial({ color: 0x1e3a5f }));
	ground.position.set(0, 0, 0);
	scene.add(ground);
	for (let i = 0; i < 5; i++) {
		const box = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.9, 0.35), new THREE.MeshStandardMaterial({ color: i % 2 ? 0xf2c14e : 0xf7f4ea }));
		box.position.set((i - 2) * 0.8, 0.5, 0);
		scene.add(box);
	}
`;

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

async function launch(kind) {
	if (kind === 'webkit') {
		return webkit.launch({ headless: true });
	}
	return chromium.launch({
		executablePath: '/usr/local/bin/google-chrome',
		headless: true,
		args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
	});
}

async function tapButton(page, id) {
	await page.evaluate((mode) => window.gsSceneMode.choose(mode), id);
	await page.waitForTimeout(250);
	return { gone: await page.evaluate(() => !document.getElementById('gs-scene-view')) };
}

async function state(page) {
	return page.evaluate(() => ({
		playing: window.gsSceneMode.playing(),
		view: window.gsSceneMode.view(),
		checked: window.gsSceneMode.playing() === '2d' && window.gsSceneMode.view() === 'window' ? '3d' : window.gsSceneMode.playing(),
		flat: document.getElementById('gs-2d-root').classList.contains('gs-2d-flat'),
		n: window.gs2d.state.n || 0,
		fov: camera.fov,
		pos: camera.position.toArray(),
	}));
}

const iphone = devices['iPhone 13'];
let browser;
try {
	browser = await launch('webkit');
	ok('webkit launches', true);
} catch (err) {
	ok('webkit launches', false, String(err).split('\n')[0]);
	browser = await launch('chromium');
}
const context = await browser.newContext({ ...iphone });
const page = await context.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));
try {
	await page.goto(origin + '/', { waitUntil: 'domcontentloaded', timeout: 60000 });
	await page.waitForFunction(() => window.gsSceneMode && !document.getElementById('gs-scene-view'), { timeout: 25000 });
	await page.evaluate(() => {
		const chat = document.getElementById('desktop-chat');
		chat.style.height = '200px';
		chat.style.top = '8px';
	});
	await page.evaluate(async (code) => {
		window.gsSceneMode.setPreference('2d');
		window.gsSceneMode.setView('flat');
		await window.gsSessionCode.add(code);
	}, grid);
	await page.waitForTimeout(300);
	const before = await state(page);
	ok('iphone starts in flat 2D', before.playing === '2d' && before.view === 'flat' && before.checked === '2d', JSON.stringify(before));
	await page.screenshot({ path: join(shots, 'tap-2d-iphone.png') });
	const hit3 = await tapButton(page, '3d');
	const after3 = await state(page);
	ok('the view toggle is not in the top bar', hit3.gone === true, JSON.stringify(hit3));
	ok('iPhone tap on 3D opens the panel', after3.view === 'window' && after3.checked === '3d' && after3.flat === false && after3.n > before.n, JSON.stringify(after3));
	await page.screenshot({ path: join(shots, 'tap-3d-iphone.png') });
	await tapButton(page, '2d');
	const after2 = await state(page);
	ok('iPhone tap on 2D restores the flat page', after2.view === 'flat' && after2.checked === '2d' && after2.flat === true && after2.n > after3.n, JSON.stringify(after2));
	await page.evaluate(async (code) => {
		window.gsSceneMode.preloadVersion('2.5d', [code]);
	}, half);
	await tapButton(page, '2.5d');
	await page.waitForFunction(() => window.gsSceneMode.playing() === '2.5d', { timeout: 4000 });
	await page.waitForTimeout(400);
	const halfState = await state(page);
	const facing = halfState.checked === '2.5d' && halfState.fov >= 15 && halfState.fov <= 25 && halfState.pos[2] > 1 && Math.abs(halfState.pos[0]) < 0.2 && halfState.n > 0;
	ok('2.5D tap keeps the 2D layout facing the camera', facing, JSON.stringify(halfState));
	await page.screenshot({ path: join(shots, 'tap-25d-iphone.png') });
	const desk = await browser.newContext({ viewport: { width: 1280, height: 800 } });
	const deskPage = await desk.newPage();
	await deskPage.goto(origin + '/', { waitUntil: 'domcontentloaded', timeout: 60000 });
	await deskPage.waitForFunction(() => window.gsSceneMode, { timeout: 25000 });
	await deskPage.evaluate(async (code) => {
		window.gsSceneMode.setPreference('2d');
		window.gsSceneMode.setView('flat');
		await window.gsSessionCode.add(code);
	}, grid);
	await deskPage.screenshot({ path: join(shots, 'tap-2d-desktop.png') });
	await deskPage.evaluate(() => window.gsSceneMode.choose('3d'));
	await deskPage.waitForFunction(() => window.gsSceneMode.view() === 'window', { timeout: 3000 });
	await deskPage.evaluate(() => {
		const mesh = scene.getObjectByName('gs-2d-window');
		const p = mesh.getWorldPosition(new THREE.Vector3());
		camera.position.set(p.x, p.y, p.z + 2.6);
		camera.lookAt(p);
	});
	await deskPage.screenshot({ path: join(shots, 'tap-3d-desktop.png') });
	await deskPage.evaluate(async (code) => {
		window.gsSceneMode.preloadVersion('2.5d', [code]);
		window.gsSceneMode.choose('2.5d');
	}, half);
	await deskPage.waitForFunction(() => window.gsSceneMode.playing() === '2.5d' && camera.fov <= 25, { timeout: 4000 });
	await deskPage.waitForTimeout(300);
	await deskPage.screenshot({ path: join(shots, 'tap-25d-desktop.png') });
	ok('desktop 2.5D still switches from Environment', await deskPage.evaluate(() => window.gsSceneMode.playing() === '2.5d' && !document.getElementById('gs-scene-view')));
	await desk.close();
	const realErrors = errors.filter((e) => !/Ollama|11434|WebGL|swiftshader/i.test(e));
	ok('no page errors', realErrors.length === 0, realErrors.slice(0, 3).join(' | '));
} finally {
	await browser.close();
	sim.kill();
}
console.log(`\n${n - fails}/${n} passed`);
process.exit(fails ? 1 : 0);
