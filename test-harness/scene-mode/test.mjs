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
	ok('mode toggle defaults to 2D flat page', await page.evaluate(() => window.gsSceneMode.preference() === '2d' && window.gsSceneMode.playing() === '2d' && window.gsSceneMode.view() === 'flat' && document.getElementById('gs-2d-root').classList.contains('gs-2d-flat') && document.querySelector('#dchat-dim-mode [data-dim="2d"]').getAttribute('aria-checked') === 'true' && document.querySelector('#dchat-2d-view [data-view="flat"]').getAttribute('aria-checked') === 'true'));
	ok('top bar shows 2D and keeps 2.5D and 3D clickable', await page.evaluate(() => {
		const bar = document.getElementById('gs-scene-view');
		const buttons = [...bar.querySelectorAll('button')];
		const two = bar.querySelector('[data-scene-view="2d"]');
		const r = bar.getBoundingClientRect();
		return document.getElementById('gs-dock').contains(bar) && r.width > 20 && buttons.every((b) => !b.disabled) && two.getAttribute('aria-checked') === 'true';
	}));

	await page.evaluate(() => window.gsSceneMode.setPreference('2d'));
	await page.evaluate(() => window.gsSceneMode.setView('flat'));
	ok('flat 2D page is showing', await page.evaluate(() => document.getElementById('gs-2d-root').classList.contains('gs-2d-flat')));
	await page.evaluate(() => document.querySelector('#gs-scene-view [data-scene-view="3d"]').click());
	ok('a blank 2D screen stays hidden in 3D', await page.evaluate(() => {
		const mesh = scene.getObjectByName('gs-2d-window');
		return window.gsSceneMode.view() === 'window' && window.gs2d.hasContent === false && (!mesh || mesh.visible === false);
	}));
	await page.evaluate(() => {
		window.gs2d.ctx.fillStyle = '#00ff00';
		window.gs2d.ctx.fillRect(0, 0, 8, 8);
	});
	ok('drawing on the 2D screen shows the plane', await page.evaluate(() => {
		const mesh = scene.getObjectByName('gs-2d-window');
		return window.gs2d.hasContent === true && !!(mesh && mesh.visible);
	}));
	await page.evaluate(() => window.gs2d.ctx.clearRect(0, 0, window.gs2d.width, window.gs2d.height));
	ok('clearing the 2D screen hides the plane', await page.evaluate(() => {
		const mesh = scene.getObjectByName('gs-2d-window');
		return window.gs2d.hasContent === false && (!mesh || mesh.visible === false);
	}));
	const domPlane = await page.evaluate(async () => {
		const el = document.createElement('div');
		document.getElementById('gs-2d-root').appendChild(el);
		await new Promise((resolve) => requestAnimationFrame(resolve));
		const shown = window.gs2d.hasContent === true && scene.getObjectByName('gs-2d-window')?.visible === true;
		el.remove();
		await new Promise((resolve) => requestAnimationFrame(resolve));
		const hidden = window.gs2d.hasContent === false && scene.getObjectByName('gs-2d-window')?.visible !== true;
		return { shown, hidden };
	});
	ok('a DOM node on the 2D screen shows the plane until it is removed', domPlane.shown && domPlane.hidden, JSON.stringify(domPlane));
	await page.evaluate(() => document.querySelector('#gs-scene-view [data-scene-view="2d"]').click());
	await page.evaluate(() => window.gsSessionCode.add(`
		const g = gs['2d'];
		g.state.n = 1;
		const paint = () => { g.ctx.fillStyle = '#ff0000'; g.ctx.fillRect(0, 0, 30, 30); };
		paint();
		g.onResize(paint);
		g.onUpdate(() => { g.state.n += 1; paint(); });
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
		const aspect = mesh ? mesh.scale.y / mesh.scale.x : 0;
		return {
			red: px[0] > 200,
			visible: !!(mesh && mesh.visible),
			flat: document.getElementById('gs-2d-root').classList.contains('gs-2d-flat'),
			n: window.gs2d.state.n,
			aspect,
			logical: window.gs2d.height / window.gs2d.width,
		};
	});
	ok('windowed 2D keeps the canvas and shows the plane', windowed.red && windowed.visible && !windowed.flat && windowed.n > n1 && Math.abs(windowed.aspect - windowed.logical) < 0.02, JSON.stringify(windowed));
	await page.evaluate(() => window.gsSceneMode.setView('flat'));
	ok('back to flat without resetting the counter', await page.evaluate((start) => window.gs2d.state.n > start && document.getElementById('gs-2d-root').classList.contains('gs-2d-flat'), windowed.n));
	const beforeToggle = await page.evaluate(() => window.gs2d.state.n);
	await page.evaluate(() => document.querySelector('#gs-scene-view [data-scene-view="3d"]').click());
	const toggled = await page.evaluate(() => ({
		n: window.gs2d.state.n,
		view: window.gsSceneMode.view(),
		checked: document.querySelector('#gs-scene-view [aria-checked="true"]')?.dataset.sceneView,
	}));
	ok('top bar 3D shows the panel without resetting', toggled.view === 'window' && toggled.checked === '3d' && toggled.n >= beforeToggle, JSON.stringify(toggled));
	await page.evaluate(() => document.querySelector('#gs-scene-view [data-scene-view="2d"]').click());
	ok('top bar 2D restores the flat page', await page.evaluate((start) => window.gsSceneMode.view() === 'flat' && window.gs2d.state.n >= start && document.querySelector('#gs-scene-view [aria-checked="true"]')?.dataset.sceneView === '2d', toggled.n));
	ok('top bar has 2D, 2.5D and 3D', await page.evaluate(() => [...document.querySelectorAll('#gs-scene-view button')].map((b) => b.dataset.sceneView).join(',') === '2d,2.5d,3d'));
	const chats = [];
	page.on('request', (req) => { if (req.url().includes('/api/chat')) chats.push(req.url()); });
	await page.evaluate(() => window.gsSceneMode.preloadVersion('2.5d', [`
		const box = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.4, 0.4), new THREE.MeshStandardMaterial({ color: 0x44aaff }));
		box.name = 'iso-box';
		box.position.set(0, 0.4, -2);
		scene.add(box);
	`]));
	const beforeHalf = await page.evaluate(() => window.gs2d.state.n);
	await page.evaluate(() => document.querySelector('#gs-scene-view [data-scene-view="2.5d"]').click());
	await page.waitForFunction(() => window.gsSceneMode.playing() === '2.5d' && camera.fov <= 25, { timeout: 4000 });
	const half = await page.evaluate((start) => ({
		checked: document.querySelector('#gs-scene-view [aria-checked="true"]')?.dataset.sceneView,
		n: window.gs2d.state.n,
		same: window.gs2d.state.n > start,
		iso: !!scene.getObjectByName('iso-box'),
		fov: camera.fov,
	}), beforeHalf);
	ok('2.5D keeps the 2D game on a facing board and does not ask the model', chats.length === 0 && half.checked === '2.5d' && half.same && !half.iso && half.fov <= 25, JSON.stringify(half));
	await page.evaluate(() => document.querySelector('#gs-scene-view [data-scene-view="2d"]').click());
	await page.waitForFunction(() => window.gsSceneMode.playing() === '2d' && window.gsSceneMode.view() === 'flat' && window.gs2d.state.n > 0, { timeout: 4000 });
	ok('switching back to 2D restores the flat page without resetting', await page.evaluate((start) => window.gsSceneMode.view() === 'flat' && window.gs2d.state.n >= start, half.n));

	await page.evaluate(() => { if (document.activeElement) document.activeElement.blur(); });
	await page.keyboard.down('ArrowRight');
	await page.waitForFunction(() => window.gs2d.input.isDown('ArrowRight'), { timeout: 2000 });
	ok('flat page hears the keyboard', true);
	await page.keyboard.up('ArrowRight');

	const touch = await page.evaluate(() => {
		const c = document.getElementById('gs-2d-canvas');
		const r = c.getBoundingClientRect();
		const expectedX = (r.width * 0.25 / r.width) * window.gs2d.width;
		const expectedY = (r.height * 0.4 / r.height) * window.gs2d.height;
		c.dispatchEvent(new PointerEvent('pointerdown', {
			clientX: r.left + r.width * 0.25, clientY: r.top + r.height * 0.4,
			pointerId: 3, pointerType: 'touch', bubbles: true, buttons: 1,
		}));
		const p = window.gs2d.input.pointer;
		return { x: p.x, y: p.y, down: p.down, expectedX, expectedY, width: window.gs2d.width, height: window.gs2d.height };
	});
	ok('touch lands on canvas pixels', touch.down && Math.abs(touch.x - touch.expectedX) < 2 && Math.abs(touch.y - touch.expectedY) < 2, JSON.stringify(touch));

	await page.evaluate(() => {
		window.gsSceneMode.setView('window');
		const mesh = scene.getObjectByName('gs-2d-window');
		const at = mesh.getWorldPosition(new THREE.Vector3());
		camera.position.set(at.x, at.y, at.z + 2.4);
		camera.lookAt(at);
		camera.updateProjectionMatrix();
	});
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
	const logical = await page.evaluate(() => ({ w: window.gs2d.width, h: window.gs2d.height }));
	const expectedX = aim.click.u * logical.w;
	const expectedY = (1 - aim.click.v) * logical.h;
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

	await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
	await page.evaluate(() => {
		window.gsSceneMode.setPreference('2d');
		window.gsSceneMode.setView('flat');
		window.gs2d.setResolution();
	});
	await page.waitForFunction(() => window.gs2d.height > window.gs2d.width && window.gs2d.width > 200 && window.gs2d.width < 500, { timeout: 3000 });
	const portrait = await page.evaluate(() => {
		const root = document.getElementById('gs-2d-root').getBoundingClientRect();
		const canvas = document.getElementById('gs-2d-canvas').getBoundingClientRect();
		const ctx = window.gs2d.ctx;
		const t = ctx.getTransform();
		const dpr = t.a;
		ctx.fillStyle = '#00ff00';
		ctx.fillRect(2, 2, 40, 40);
		const side = Math.round(20 * dpr);
		const img = ctx.getImageData(Math.round(12 * dpr), Math.round(12 * dpr), side, side);
		let green = 0;
		for (let i = 1; i < img.data.length; i += 4) if (img.data[i] > 200 && img.data[i - 1] < 40) green++;
		return {
			width: window.gs2d.width, height: window.gs2d.height,
			bufW: window.gs2d.canvas.width, bufH: window.gs2d.canvas.height, dpr,
			rootW: root.width, rootH: root.height, canvasW: canvas.width, canvasH: canvas.height,
			green, samples: side * side,
		};
	});
	ok('portrait canvas matches the screen without stretching', Math.abs(portrait.canvasW - portrait.rootW) < 2 && Math.abs(portrait.canvasH - portrait.rootH) < 2 && portrait.height > portrait.width, JSON.stringify(portrait));
	ok('backing store uses css pixels times dpr', Math.abs(portrait.bufW / portrait.width - portrait.dpr) < 0.05 && Math.abs(portrait.bufH / portrait.height - portrait.dpr) < 0.05, JSON.stringify(portrait));
	ok('a CSS square stays square', portrait.green === portrait.samples, JSON.stringify(portrait));
	const letter = await page.evaluate(() => {
		window.gs2d.setResolution(1280, 720);
		const root = document.getElementById('gs-2d-root').getBoundingClientRect();
		const canvas = document.getElementById('gs-2d-canvas').getBoundingClientRect();
		return { rootW: root.width, rootH: root.height, canvasW: canvas.width, canvasH: canvas.height, w: window.gs2d.width, h: window.gs2d.height };
	});
	ok('setResolution letterboxes 1280x720', letter.w === 1280 && letter.h === 720 && Math.abs(letter.canvasW / letter.canvasH - 1280 / 720) < 0.03 && letter.canvasH < letter.rootH - 20, JSON.stringify(letter));
	await page.evaluate(() => {
		window.gs2d.setResolution();
		window.__resized = null;
		window.gs2d.onResize((w, h) => { window.__resized = { w, h }; });
	});
	await page.setViewport({ width: 420, height: 800, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
	await page.waitForFunction(() => window.__resized && window.__resized.h > window.__resized.w && Math.abs(window.__resized.w - window.gs2d.width) < 2, { timeout: 3000 });
	ok('onResize reports the new css size', await page.evaluate(() => window.__resized.h > 700));

	const realErrors = pageErrors.filter((e) => !/WebGL|swiftshader/i.test(e));
	ok('no page errors', realErrors.length === 0, realErrors.slice(0, 4).join(' | '));
} finally {
	await browser.close();
	child.kill();
}
console.log(`\n${n - fails}/${n} passed`);
process.exit(fails ? 1 : 0);
