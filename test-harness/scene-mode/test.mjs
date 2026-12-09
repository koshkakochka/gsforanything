// Flat 2D, the same scene in a 3D window, and an unchanged 3D load.
import { spawn } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '../..');
const port = Number(process.env.SIM_PORT || 3665);
const base = `http://127.0.0.1:${port}`;
let fails = 0, n = 0;
const ok = (name, cond, extra = '') => { n++; if (!cond) fails++; console.log(`${cond ? 'PASS' : 'FAIL'} ${name}${extra ? ' — ' + extra : ''}`); };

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
	executablePath: process.env.CHROME || '/usr/local/bin/google-chrome',
	headless: 'new',
	args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});
const page = await browser.newPage();
const pageErrors = [];
page.on('pageerror', (err) => pageErrors.push(String(err)));
try {
	await page.goto(base + '/', { waitUntil: 'domcontentloaded', timeout: 60000 });
	await page.waitForFunction(() => window.gsSceneMode && window.gs2d && window.gsSessionCode, { timeout: 20000 });
	ok('mode toggle defaults to Auto', await page.evaluate(() => window.gsSceneMode.preference() === 'auto' && window.gsSceneMode.playing() === '3d'));

	await page.evaluate(() => window.gsSceneMode.setPreference('2d'));
	await page.evaluate(() => window.gsSceneMode.setView('flat'));
	ok('flat 2D page is showing', await page.evaluate(() => document.getElementById('gs-2d-root').classList.contains('gs-2d-flat')));
	await page.evaluate(() => window.gsSessionCode.add(`
		const g = gs['2d'];
		g.state.n = 1;
		g.ctx.fillStyle = '#ff0000';
		g.ctx.fillRect(0, 0, 30, 30);
		g.onUpdate(() => { g.state.n += 1; });
	`));
	await page.waitForFunction(() => window.gs2d.state.n > 3, { timeout: 3000 });
	const pixel = await page.evaluate(() => {
		const c = document.getElementById('gs-2d-canvas');
		return Array.from(c.getContext('2d').getImageData(4, 4, 1, 1).data);
	});
	ok('flat 2D canvas painted red', pixel[0] > 200 && pixel[3] > 200, pixel.join(','));
	const n1 = await page.evaluate(() => window.gs2d.state.n);
	await page.evaluate(() => window.gsSceneMode.setView('window'));
	await page.waitForFunction((start) => window.gs2d.state.n > start + 1, { timeout: 3000 }, n1);
	const windowed = await page.evaluate(() => {
		const c = document.getElementById('gs-2d-canvas');
		const px = Array.from(c.getContext('2d').getImageData(4, 4, 1, 1).data);
		const mesh = scene.getObjectByName('gs-2d-window');
		return {
			red: px[0] > 200,
			visible: !!(mesh && mesh.visible),
			flat: document.getElementById('gs-2d-root').classList.contains('gs-2d-flat'),
			n: window.gs2d.state.n,
		};
	});
	ok('windowed 2D keeps the canvas and shows the plane', windowed.red && windowed.visible && !windowed.flat && windowed.n > n1, JSON.stringify(windowed));
	await page.evaluate(() => window.gsSceneMode.setView('flat'));
	ok('back to flat without resetting the counter', await page.evaluate((start) => window.gs2d.state.n > start && document.getElementById('gs-2d-root').classList.contains('gs-2d-flat'), windowed.n));

	await page.evaluate(() => { if (document.activeElement) document.activeElement.blur(); });
	await page.keyboard.down('ArrowRight');
	await page.waitForFunction(() => window.gs2d.input.isDown('ArrowRight'), { timeout: 2000 });
	ok('flat page hears the keyboard', true);
	await page.keyboard.up('ArrowRight');

	const touch = await page.evaluate(() => {
		const c = document.getElementById('gs-2d-canvas');
		const r = c.getBoundingClientRect();
		c.dispatchEvent(new PointerEvent('pointerdown', {
			clientX: r.left + r.width * 0.25, clientY: r.top + r.height * 0.4,
			pointerId: 3, pointerType: 'touch', bubbles: true, buttons: 1,
		}));
		return { x: window.gs2d.input.pointer.x, y: window.gs2d.input.pointer.y, down: window.gs2d.input.pointer.down };
	});
	ok('touch lands on canvas pixels', touch.down && touch.x > 250 && touch.x < 400 && touch.y > 200 && touch.y < 400, JSON.stringify(touch));

	await page.evaluate(() => window.gsSceneMode.setView('window'));
	const aim = await page.evaluate(() => {
		const mesh = scene.getObjectByName('gs-2d-window');
		camera.updateMatrixWorld(true);
		mesh.updateWorldMatrix(true, true);
		const r = renderer.domElement.getBoundingClientRect();
		const toScreen = (local) => {
			const p = mesh.localToWorld(local).project(camera);
			return {
				x: r.left + (p.x * 0.5 + 0.5) * r.width,
				y: r.top + (-p.y * 0.5 + 0.5) * r.height,
				inFront: p.z > -1 && p.z < 1,
			};
		};
		const center = toScreen(new THREE.Vector3());
		let click = null;
		for (const x of [0.32, 0.2, 0.4, -0.32, 0]) {
			const pt = toScreen(new THREE.Vector3(x, 0, 0));
			if (document.elementFromPoint(pt.x, pt.y) !== renderer.domElement) continue;
			const ndc = new THREE.Vector2((pt.x / r.width) * 2 - 1, -(pt.y / r.height) * 2 + 1);
			const rc = new THREE.Raycaster();
			rc.setFromCamera(ndc, camera);
			const hit = rc.intersectObject(mesh, false)[0];
			if (!hit) continue;
			click = { ...pt, u: hit.uv.x, v: hit.uv.y };
			break;
		}
		return { center, click, visible: mesh.visible };
	});
	ok('2D window is in front of the camera', aim.visible && aim.center.inFront && !!aim.click, JSON.stringify(aim));
	await page.evaluate(() => {
		window.gs2d.input.pointer.x = -1;
		window.gs2d.input.pointer.down = false;
	});
	await page.mouse.click(aim.click.x, aim.click.y);
	const ray = await page.evaluate(() => ({ ...window.gs2d.input.pointer }));
	const expectedX = aim.click.u * 1280;
	const expectedY = (1 - aim.click.v) * 720;
	ok('3D raycast click maps onto the 2D canvas', Math.abs(ray.x - expectedX) < 40 && Math.abs(ray.y - expectedY) < 40, JSON.stringify({ ray, expectedX, expectedY }));

	await page.evaluate(() => {
		navigator.getGamepads = () => [{
			connected: true,
			axes: [0.4, -0.2, 0, 0],
			buttons: [{ pressed: true, value: 1 }],
		}];
	});
	await page.waitForFunction(() => window.gs2d.input.gamepad.connected && window.gs2d.input.gamepad.buttons.A > 0, { timeout: 2000 });
	ok('gamepad poll reaches gs 2d input', await page.evaluate(() => window.gs2d.input.gamepad.axes[0] === 0.4));

	await page.evaluate(() => window.gsSceneMode.applyRecord({ name: 'Old scene' }));
	ok('a scene with no mode plays as 3D', await page.evaluate(() => window.gsSceneMode.playing() === '3d' && !document.getElementById('gs-2d-root').classList.contains('gs-2d-flat')));
	await page.evaluate(() => window.gsSessionCode.add(`
		const box = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.3, 0.3), new THREE.MeshStandardMaterial({ color: 0x33cc66 }));
		box.name = 'kept3d';
		scene.add(box);
	`));
	ok('existing 3D scene code still adds a mesh', await page.evaluate(() => !!scene.getObjectByName('kept3d')));
	const realErrors = pageErrors.filter((e) => !/WebGL|swiftshader/i.test(e));
	ok('no page errors', realErrors.length === 0, realErrors.slice(0, 4).join(' | '));
} finally {
	await browser.close();
	child.kill();
}
console.log(`\n${n - fails}/${n} passed`);
process.exit(fails ? 1 : 0);
