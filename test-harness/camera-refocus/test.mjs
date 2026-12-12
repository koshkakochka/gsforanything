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
	const phoneErrors = phone._errors.filter((e) => !/WebGL|swiftshader/i.test(e));
	ok('phone has no page errors', phoneErrors.length === 0, phoneErrors.slice(0, 3).join(' | '));
	await phone.close();
} finally {
	await browser.close();
	child.kill();
}
console.log(`\n${n - fails}/${n} passed`);
process.exit(fails ? 1 : 0);
