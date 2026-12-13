// A scene must show as soon as its code runs, without a second click on
// Environment → 2D / 3D / Flat page.
import { spawn } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '../..');
const port = Number(process.env.SIM_PORT || 3694);
const base = `http://127.0.0.1:${port}`;
let fails = 0, n = 0;
const ok = (name, cond, extra = '') => { n++; if (!cond) fails++; console.log(`${cond ? 'PASS' : 'FAIL'} ${name}${extra ? ' — ' + extra : ''}`); };

const PAINT = `
const g = gs['2d'];
const paint = () => { g.ctx.fillStyle = '#e11d48'; g.ctx.fillRect(0, 0, g.width, g.height); };
paint();
g.onResize(paint);
`;
const BOX = `
const mesh = new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.8, 0.8), new THREE.MeshStandardMaterial({ color: 0x2f80ed }));
mesh.name = 'shown-box';
mesh.position.set(0, 0.5, -2);
scene.add(mesh);
`;

const child = spawn(process.execPath, [join(repoRoot, 'test-harness/community-grid/vercel-sim.mjs')], {
	cwd: repoRoot,
	env: { ...process.env, SIM_PORT: String(port) },
	stdio: ['ignore', 'pipe', 'pipe'],
});
let simLog = '';
await new Promise((resolve, reject) => {
	const timer = setTimeout(() => reject(new Error('vercel-sim did not start\n' + simLog)), 30000);
	const onData = (buf) => { simLog += buf.toString(); if (simLog.includes(`vercel-sim on ${port}`)) { clearTimeout(timer); resolve(); } };
	child.stdout.on('data', onData);
	child.stderr.on('data', onData);
	child.on('exit', (code) => { if (!simLog.includes(`vercel-sim on ${port}`)) { clearTimeout(timer); reject(new Error(`vercel-sim exited ${code}\n` + simLog)); } });
});

const browser = await puppeteer.launch({
	executablePath: process.env.CHROME || '/usr/bin/google-chrome',
	headless: 'new',
	args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});
const page = await browser.newPage();
page._errors = [];
page.on('pageerror', (err) => page._errors.push(String(err)));
await page.setViewport({ width: 1280, height: 800 });
await page.goto(base + '/', { waitUntil: 'domcontentloaded', timeout: 60000 });
await page.waitForFunction(() => window.gsSceneMode && window.gsSessionCode && window.gs2d, { timeout: 20000 });

function viewState() {
	const canvas = renderer.domElement;
	const c = document.getElementById('gs-2d-canvas');
	const d = c.getContext('2d').getImageData(8, 8, 1, 1).data;
	return {
		playing: window.gsSceneMode.playing(),
		view: window.gsSceneMode.view(),
		flat: document.getElementById('gs-2d-root').classList.contains('gs-2d-flat'),
		parked: canvas.classList.contains('gs-webgl-parked'),
		width: canvas.width,
		box: !!scene.getObjectByName('shown-box'),
		pixel: [d[0], d[1], d[2], d[3]],
	};
}

try {
	const started = await page.evaluate(viewState);
	ok('a fresh page in Flat 2D has the page up', started.playing === '2d' && started.view === 'flat' && started.flat, JSON.stringify(started));

	await page.evaluate((code) => window.gsSessionCode.add(code), PAINT);
	await page.waitForFunction(() => {
		const c = document.getElementById('gs-2d-canvas');
		const d = c.getContext('2d').getImageData(8, 8, 1, 1).data;
		return d[0] > 180 && document.getElementById('gs-2d-root').classList.contains('gs-2d-flat');
	}, { timeout: 3000 });
	ok('2D code shows the flat page without an Environment click', true);

	await page.evaluate(() => window.gsSceneMode.setPreference('3d'));
	await page.evaluate(() => {
		const canvas = renderer.domElement;
		canvas.classList.add('gs-webgl-parked');
		renderer.setSize(1, 1, false);
	});
	const parked = await page.evaluate(viewState);
	ok('WebGL can be stuck parked at 1px while the mode is already 3D', parked.playing === '3d' && parked.parked && parked.width <= 2, JSON.stringify(parked));
	await page.evaluate((code) => window.gsSessionCode.add(code), BOX);
	await page.waitForFunction(() => {
		const canvas = renderer.domElement;
		return !canvas.classList.contains('gs-webgl-parked') && canvas.width > 100 && !!scene.getObjectByName('shown-box');
	}, { timeout: 3000 });
	ok('3D code unparks and sizes the canvas without an Environment click', true);

	const loaded2d = await page.evaluate(async (code) => window.gsSceneMode.load({
		name: 'Flat game',
		codeBlocks: [code],
		sceneMode: '2d',
		sceneModePreference: '2d',
		scene2dView: 'flat',
		sceneModeChosen: true,
	}), PAINT);
	await page.waitForFunction(() => {
		const c = document.getElementById('gs-2d-canvas');
		const d = c.getContext('2d').getImageData(8, 8, 1, 1).data;
		return window.gsSceneMode.playing() === '2d' && window.gsSceneMode.view() === 'flat' && d[0] > 180;
	}, { timeout: 3000 });
	ok('a saved flat scene displays on load', loaded2d.playing === '2d' && loaded2d.view === 'flat', JSON.stringify(loaded2d));

	await page.evaluate(async (code) => window.gsSceneMode.load({
		name: 'Box world',
		codeBlocks: [code],
		sceneMode: '3d',
		sceneModePreference: '3d',
		scene2dView: 'flat',
		sceneModeChosen: true,
	}), BOX);
	await page.waitForFunction(() => window.gsSceneMode.playing() === '3d' && !renderer.domElement.classList.contains('gs-webgl-parked') && renderer.domElement.width > 100 && !!scene.getObjectByName('shown-box'), { timeout: 3000 });
	ok('switching to a saved 3D scene leaves Flat page and shows the mesh', true);

	await page.evaluate(() => document.querySelector('.dchat-tab[data-tab="code"]')?.click());
	await page.waitForSelector('#dchat-code-editor', { timeout: 3000 });
	await page.evaluate(() => {
		const canvas = renderer.domElement;
		canvas.classList.add('gs-webgl-parked');
		renderer.setSize(1, 1, false);
		scene.getObjectByName('shown-box')?.removeFromParent();
	});
	await page.click('#dchat-code-reset');
	await page.waitForFunction(() => window.gsSceneMode.playing() === '3d' && !renderer.domElement.classList.contains('gs-webgl-parked') && renderer.domElement.width > 100 && !!scene.getObjectByName('shown-box'), { timeout: 4000 });
	ok('Code panel Full reset shows the 3D scene without an Environment click', true);

	await page.evaluate(() => {
		const canvas = renderer.domElement;
		canvas.classList.add('gs-webgl-parked');
		renderer.setSize(1, 1, false);
	});
	await page.click('#gs-rerun-btn');
	await page.waitForFunction(() => window.gsSceneMode.playing() === '3d' && !renderer.domElement.classList.contains('gs-webgl-parked') && renderer.domElement.width > 100 && !!scene.getObjectByName('shown-box'), { timeout: 4000 });
	ok('Re-run shows the 3D scene without an Environment click', true);

	await page.evaluate(() => {
		const ed = document.getElementById('dchat-code-editor');
		ed.value = ed.value.replace('0x2f80ed', '0xe11d48').replace("name = 'shown-box'", "name = 'applied-box'");
		ed.dispatchEvent(new Event('input', { bubbles: true }));
		const canvas = renderer.domElement;
		canvas.classList.add('gs-webgl-parked');
		renderer.setSize(1, 1, false);
	});
	await page.click('#dchat-code-apply');
	await page.waitForFunction(() => window.gsSceneMode.playing() === '3d' && !renderer.domElement.classList.contains('gs-webgl-parked') && renderer.domElement.width > 100 && !!scene.getObjectByName('applied-box'), { timeout: 4000 });
	ok('Code panel Apply shows the edited scene without an Environment click', true);

	await page.evaluate(async () => window.gsSceneMode.load({
		name: 'Slab',
		codeBlocks: [`
const d = gs['2.5d'];
d.setSize(800, 600);
d.raisedBox({ id: 'slab', x: 200, y: 200, w: 240, h: 140, color: '#f59e0b' });
`],
		sceneMode: '2.5d',
		sceneModePreference: '2.5d',
		scene2dView: 'flat',
		sceneModeChosen: true,
	}));
	await page.waitForFunction(() => window.gsSceneMode.playing() === '2.5d' && camera.fov <= 25 && !renderer.domElement.classList.contains('gs-webgl-parked') && renderer.domElement.width > 100, { timeout: 4000 });
	ok('a saved 2.5D scene frames itself without an Environment click', true);

	await page.evaluate(() => window.gsSceneMode.setPreference('3d'));
	await page.waitForFunction(() => window.gsPerf.state().loop === false, { timeout: 4000 }).catch(() => {});
	const beforeIdle = await page.evaluate(() => window.gsPerf.state().rendered);
	await page.evaluate(() => window.gsSessionCode.add(`
		const mesh = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.6, 0.6), new THREE.MeshStandardMaterial({ color: 0x22c55e }));
		mesh.name = 'late-box';
		mesh.position.set(1.2, 0.4, -2);
		scene.add(mesh);
	`));
	await page.waitForFunction((n) => window.gsPerf.state().rendered > n && !!scene.getObjectByName('late-box'), { timeout: 3000 }, beforeIdle);
	ok('code that adds a mesh after the loop went idle still draws a frame', true);

	const real = page._errors.filter((e) => !/WebGL|swiftshader/i.test(e));
	ok('no page errors', real.length === 0, real.slice(0, 4).join(' | '));
} finally {
	await browser.close();
	child.kill();
}
console.log(`\n${n - fails}/${n} passed`);
process.exit(fails ? 1 : 0);
