// Refocus frames the subject after the camera has been moved away, on a
// desktop window and a phone window, without covering the chat controls.
import { spawn } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '../..');
const port = Number(process.env.SIM_PORT || 3692);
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

function overlap(a, b) {
	if (!a || !b || a.width < 1 || b.width < 1) return false;
	return a.left < b.right - 1 && a.right > b.left + 1 && a.top < b.bottom - 1 && a.bottom > b.top + 1;
}

const browser = await puppeteer.launch({
	executablePath: process.env.CHROME || '/usr/bin/google-chrome',
	headless: 'new',
	args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});

async function open(viewport) {
	const page = await browser.newPage();
	page._errors = [];
	page.on('pageerror', (err) => page._errors.push(String(err)));
	await page.setViewport(viewport);
	await page.goto(base + '/', { waitUntil: 'domcontentloaded', timeout: 60000 });
	await page.waitForFunction(() => window.GS && window.GS.camera && document.getElementById('gs-refocus'), { timeout: 20000 });
	return page;
}

async function show3d(page) {
	await page.evaluate(() => document.querySelector('#dchat-dim-mode [data-dim="3d"]')?.click());
	await page.waitForFunction(() => renderer.domElement.width > 2 && renderer.domElement.height > 2, { timeout: 8000 });
}

async function plantAndLose(page) {
	return page.evaluate(() => {
		const old = scene.getObjectByName('focus-box');
		if (old) old.removeFromParent();
		const mesh = new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.8, 0.8), new THREE.MeshStandardMaterial({ color: 0x33aaff }));
		mesh.name = 'focus-box';
		mesh.position.set(0, 0.4, -2);
		scene.add(mesh);
		const far = scene.getObjectByName('far-marker');
		if (far) far.removeFromParent();
		camera.position.set(18, 9, 24);
		camera.lookAt(18, 0, 24);
		const controls = window.gsControls.controls;
		if (controls && controls.target) {
			controls.target.set(18, 0, 24);
			controls.update();
		}
		return { x: camera.position.x, z: camera.position.z };
	});
}

try {
	const desk = await open({ width: 1280, height: 800 });
	await desk.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
	const deskLevel = await desk.evaluate(() => {
		const q = camera.getWorldQuaternion(new THREE.Quaternion());
		const up = new THREE.Vector3(0, 1, 0).applyQuaternion(q);
		const right = new THREE.Vector3(1, 0, 0).applyQuaternion(q);
		return { roll: THREE.MathUtils.radToDeg(Math.atan2(right.y, up.y)), up: camera.up.toArray(), mode: gsControls.mode };
	});
	ok('desktop load keeps the camera level', Math.abs(deskLevel.roll) < 0.5 && deskLevel.up[1] > 0.99, JSON.stringify(deskLevel));
	const before = await plantAndLose(desk);
	ok('desktop camera starts far from the box', before.x > 10, JSON.stringify(before));
	const layout = await desk.evaluate(() => {
		const box = (el) => {
			if (!el) return null;
			const r = el.getBoundingClientRect();
			return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, width: r.width, height: r.height };
		};
		return {
			btn: box(document.getElementById('gs-refocus')),
			min: box(document.getElementById('desktop-chat-minimize')),
			burger: box(document.getElementById('gs-menu-hamburger')),
			chat: box(document.getElementById('desktop-chat')),
			text: document.getElementById('gs-refocus').textContent,
		};
	});
	ok('desktop Refocus is visible and misses the chat controls', layout.text === 'Refocus' && layout.btn.width > 40 && layout.btn.height >= 32 && !overlap(layout.btn, layout.min) && !overlap(layout.btn, layout.burger) && !overlap(layout.btn, layout.chat), JSON.stringify(layout));
	await desk.click('#gs-refocus');
	await desk.waitForFunction(() => {
		const box = scene.getObjectByName('focus-box');
		if (!box) return false;
		const c = box.getWorldPosition(new THREE.Vector3());
		return camera.position.distanceTo(c) < 8 && camera.position.distanceTo(c) > 0.5;
	}, { timeout: 4000 });
	const after = await desk.evaluate(() => {
		const box = scene.getObjectByName('focus-box').getWorldPosition(new THREE.Vector3());
		const target = window.gsControls.controls && window.gsControls.controls.target;
		return {
			dist: camera.position.distanceTo(box),
			target: target ? [target.x, target.y, target.z] : null,
		};
	});
	ok('desktop Refocus frames the box', after.dist < 8 && after.target && Math.hypot(after.target[0], after.target[2] + 2) < 3, JSON.stringify(after));

	await desk.evaluate(() => {
		scene.getObjectByName('focus-box').removeFromParent();
		const marked = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.4, 0.4), new THREE.MeshStandardMaterial({ color: 0xff8800 }));
		marked.name = 'marked';
		marked.position.set(4, 0.2, 1);
		marked.userData.gsFocus = true;
		scene.add(marked);
		const other = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.4, 0.4), new THREE.MeshStandardMaterial({ color: 0x22cc66 }));
		other.name = 'other';
		other.position.set(-4, 0.2, 1);
		scene.add(other);
		camera.position.set(0, 1.6, 8);
		camera.lookAt(0, 0, 0);
		if (window.gsControls.controls && window.gsControls.controls.target) {
			window.gsControls.controls.target.set(0, 0, 0);
			window.gsControls.controls.update();
		}
	});
	await desk.evaluate(() => window.GS.camera.refocus());
	await desk.waitForFunction(() => {
		const marked = scene.getObjectByName('marked').getWorldPosition(new THREE.Vector3());
		const other = scene.getObjectByName('other').getWorldPosition(new THREE.Vector3());
		return camera.position.distanceTo(marked) + 0.4 < camera.position.distanceTo(other);
	}, { timeout: 4000 });
	ok('a gsFocus object is framed ahead of the rest', true);

	await desk.evaluate(() => {
		for (const name of ['marked', 'other']) scene.getObjectByName(name)?.removeFromParent();
		window.GS.camera.clearFocus();
		camera.position.set(12, 4, 12);
	});
	await desk.evaluate(() => window.GS.camera.refocus());
	await desk.waitForFunction(() => Math.hypot(camera.position.x, camera.position.z - 4) < 1.2 && Math.abs(camera.position.y - 1.6) < 0.4, { timeout: 4000 });
	ok('an empty scene returns to the default view', true);

	await desk.keyboard.press('KeyF');
	ok('F does not throw', true);
	const real = desk._errors.filter((e) => !/WebGL|swiftshader/i.test(e));
	ok('desktop has no page errors', real.length === 0, real.slice(0, 3).join(' | '));
	await desk.close();

	const phone = await open({ width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
	await phone.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
	await plantAndLose(phone);
	const phoneLayout = await phone.evaluate(() => {
		const box = (el) => {
			if (!el) return null;
			const r = el.getBoundingClientRect();
			return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, width: r.width, height: r.height };
		};
		const btn = box(document.getElementById('gs-refocus'));
		return {
			phone: document.documentElement.classList.contains('gs-phone'),
			btn,
			min: box(document.getElementById('desktop-chat-minimize')),
			burger: box(document.getElementById('gs-menu-hamburger')),
			chat: box(document.getElementById('desktop-chat')),
			inView: btn.top >= 0 && btn.left >= 0 && btn.bottom <= window.innerHeight + 1 && btn.right <= window.innerWidth + 1,
		};
	});
	ok('phone Refocus is on screen and misses the chat', phoneLayout.phone && phoneLayout.inView && phoneLayout.btn.height >= 40 && !overlap(phoneLayout.btn, phoneLayout.min) && !overlap(phoneLayout.btn, phoneLayout.burger) && !overlap(phoneLayout.btn, phoneLayout.chat), JSON.stringify(phoneLayout));
	await phone.tap('#gs-refocus');
	await phone.waitForFunction(() => {
		const box = scene.getObjectByName('focus-box');
		const c = box.getWorldPosition(new THREE.Vector3());
		return camera.position.distanceTo(c) < 8;
	}, { timeout: 4000 });
	ok('phone Refocus frames the box', true);
	await show3d(phone);

	const phoneLevel = await phone.evaluate(() => {
		const q = camera.getWorldQuaternion(new THREE.Quaternion());
		const up = new THREE.Vector3(0, 1, 0).applyQuaternion(q);
		const right = new THREE.Vector3(1, 0, 0).applyQuaternion(q);
		return { roll: THREE.MathUtils.radToDeg(Math.atan2(right.y, up.y)), up: camera.up.toArray() };
	});
	ok('phone camera stays level after Refocus', Math.abs(phoneLevel.roll) < 0.5 && phoneLevel.up[1] > 0.99, JSON.stringify(phoneLevel));

	await phone.evaluate(() => {
		camera.up.set(0.5, 0.85, 0);
		camera.quaternion.setFromEuler(new THREE.Euler(0.2, 0.4, 0.5, 'YXZ'));
		gsRequestFrames(1500);
	});
	await phone.waitForFunction(() => {
		const q = camera.getWorldQuaternion(new THREE.Quaternion());
		const up = new THREE.Vector3(0, 1, 0).applyQuaternion(q);
		const right = new THREE.Vector3(1, 0, 0).applyQuaternion(q);
		return Math.abs(THREE.MathUtils.radToDeg(Math.atan2(right.y, up.y))) < 0.8 && camera.up.y > 0.99;
	}, { timeout: 3000 });
	ok('phone recovers from a rolled camera without Refocus', true);

	await phone.setViewport({ width: 844, height: 390, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
	await phone.evaluate(() => {
		camera.up.set(0.45, 0.89, 0);
		window.dispatchEvent(new Event('orientationchange'));
		window.dispatchEvent(new Event('resize'));
		gsRequestFrames(1500);
	});
	await phone.waitForFunction(() => camera.up.y > 0.99 && Math.abs(camera.aspect - (844 / 390)) < 0.08, { timeout: 4000 });
	const afterTurn = await phone.evaluate(() => {
		const q = camera.getWorldQuaternion(new THREE.Quaternion());
		const up = new THREE.Vector3(0, 1, 0).applyQuaternion(q);
		const right = new THREE.Vector3(1, 0, 0).applyQuaternion(q);
		return { roll: THREE.MathUtils.radToDeg(Math.atan2(right.y, up.y)), aspect: camera.aspect, up: camera.up.toArray() };
	});
	ok('orientation change keeps the camera level', Math.abs(afterTurn.roll) < 0.8 && afterTurn.up[1] > 0.99, JSON.stringify(afterTurn));

	await phone.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
	await phone.evaluate(() => {
		window.dispatchEvent(new Event('resize'));
		for (const name of ['focus-box', 'nested-root', 'fake-splat']) scene.getObjectByName(name)?.removeFromParent();
		const root = new THREE.Group();
		root.name = 'nested-root';
		root.position.set(-5, 0, 3);
		const disc = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 0.9, 0.2, 16), new THREE.MeshStandardMaterial({ color: 0x228833 }));
		disc.position.y = 0.1;
		root.add(disc);
		scene.add(root);
		const splat = new THREE.Object3D();
		splat.name = 'fake-splat';
		splat.position.set(-5, 1.1, 3);
		splat.getBoundingBox = () => new THREE.Box3(new THREE.Vector3(-0.3, -0.3, -0.3), new THREE.Vector3(0.3, 0.3, 0.3));
		scene.add(splat);
		camera.position.set(0, 1.6, 4);
		camera.up.set(0.4, 0.9, 0);
		camera.lookAt(0, 0, 0);
		if (gsControls.controls?.target) {
			gsControls.controls.target.set(0, 0, 0);
			gsControls.controls.update();
		}
		gsRequestFrames(3000);
	});
	await phone.evaluate(() => window.GS.camera.refocus());
	await phone.waitForFunction(() => {
		const root = scene.getObjectByName('nested-root');
		const c = root.getWorldPosition(new THREE.Vector3());
		const ndc = c.clone().project(camera);
		return camera.position.distanceTo(c) < 10 && Math.abs(ndc.x) < 0.35 && Math.abs(ndc.y) < 0.45 && camera.position.z > c.z + 0.4;
	}, { timeout: 4000 });
	const nested = await phone.evaluate(() => {
		const root = scene.getObjectByName('nested-root');
		const c = root.getWorldPosition(new THREE.Vector3());
		const ndc = c.clone().project(camera);
		const q = camera.getWorldQuaternion(new THREE.Quaternion());
		const up = new THREE.Vector3(0, 1, 0).applyQuaternion(q);
		const right = new THREE.Vector3(1, 0, 0).applyQuaternion(q);
		return {
			ndc: [ndc.x, ndc.y, ndc.z],
			target: gsControls.controls?.target?.toArray(),
			roll: THREE.MathUtils.radToDeg(Math.atan2(right.y, up.y)),
			pos: camera.position.toArray(),
		};
	});
	ok('portrait Refocus frames a nested off-center group and a splat, and levels a rolled camera', Math.abs(nested.ndc[0]) < 0.35 && nested.target && Math.hypot(nested.target[0] + 5, nested.target[2] - 3) < 1.2 && Math.abs(nested.roll) < 0.8, JSON.stringify(nested));

	const phoneErrors = phone._errors.filter((e) => !/WebGL|swiftshader/i.test(e));
	ok('phone has no page errors', phoneErrors.length === 0, phoneErrors.slice(0, 3).join(' | '));
	await phone.close();
} finally {
	await browser.close();
	child.kill();
}
console.log(`\n${n - fails}/${n} passed`);
process.exit(fails ? 1 : 0);
