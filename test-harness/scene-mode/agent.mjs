// External-agent vr-exec that uses gs['2d'] must show the flat canvas,
// including a tic tac toe prompt and a block that arrives while the page is in 3D.
import { spawn } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '../..');
const port = Number(process.env.SIM_PORT || 3671);
const origin = `http://127.0.0.1:${port}`;
const home = '/tmp/gs-agent-scene-mode';
const agent = join(repoRoot, 'skills/gsforanything/scripts/gs-agent.mjs');

let fails = 0, n = 0;
const ok = (name, cond, extra = '') => { n++; if (!cond) fails++; console.log(`${cond ? 'PASS' : 'FAIL'} ${name}${extra ? ' — ' + extra : ''}`); };

function runAgent(args) {
	return new Promise((resolve, reject) => {
		const child = spawn(process.execPath, [agent, ...args], {
			env: { ...process.env, GS_AGENT_HOME: home, GS_BASE_URL: origin },
			stdio: ['ignore', 'pipe', 'pipe'],
		});
		let out = '', err = '';
		child.stdout.on('data', (b) => { out += b; });
		child.stderr.on('data', (b) => { err += b; });
		child.on('exit', (code) => code === 0 ? resolve(out) : reject(new Error(out + err)));
	});
}

const sim = spawn(process.execPath, [join(repoRoot, 'test-harness/community-grid/vercel-sim.mjs')], {
	cwd: repoRoot,
	env: { ...process.env, SIM_PORT: String(port) },
	stdio: ['ignore', 'pipe', 'pipe'],
});
let simLog = '';
await new Promise((resolve, reject) => {
	const timer = setTimeout(() => reject(new Error('vercel-sim did not start\n' + simLog)), 30000);
	const onData = (buf) => { simLog += buf.toString(); if (simLog.includes(`vercel-sim on ${port}`)) { clearTimeout(timer); resolve(); } };
	sim.stdout.on('data', onData);
	sim.stderr.on('data', onData);
});

const browser = await puppeteer.launch({
	executablePath: process.env.CHROME || '/usr/local/bin/google-chrome',
	headless: 'new',
	args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});
const page = await browser.newPage();
const pageErrors = [];
page.on('pageerror', (err) => pageErrors.push(String(err)));
const click = (selector) => page.evaluate((sel) => document.querySelector(sel).click(), selector);

try {
	await page.goto(origin + '/', { waitUntil: 'domcontentloaded', timeout: 60000 });
	await page.waitForFunction(() => window.gsSceneMode && document.getElementById('desktop-agent-connect'), { timeout: 20000 });
	ok('tic tac toe prompt is 2D', await page.evaluate(() => window.gsSceneMode.decide({ prompt: 'Can you create a tic tac toe game?', preference: 'auto' }).mode === '2d'));
	await page.evaluate(() => document.getElementById('desktop-agent-connect').click());
	await page.waitForFunction(() => (document.getElementById('desktop-agent-code-value')?.textContent || '').trim().length > 3, { timeout: 15000 });
	const code = await page.$eval('#desktop-agent-code-value', (el) => el.textContent.trim());
	await runAgent(['pair', code, '--base', origin, '--name', 'External agent']);
	await page.waitForFunction(() => (document.getElementById('desktop-agent-status')?.textContent || '').includes('Connected'), { timeout: 15000 });

	await runAgent(['send', '--text', 'Can you create a tic tac toe game?', '--channel', 'scene']);
	await page.waitForFunction(() => window.gsSceneMode.playing() === '2d', { timeout: 8000 });
	ok('external-agent prompt switches to 2D before the code', true);

	const reply = [
		'```vr-exec',
		"const { canvas, ctx, onUpdate } = gs['2d'];",
		"gs.state.board = Array(9).fill('');",
		"gs.state.turn = 'X';",
		"gs.state.mode = 'play';",
		"gs.state.scores = { X: 0, O: 0 };",
		"ctx.fillStyle = '#ff0000';",
		'ctx.fillRect(0, 0, 40, 40);',
		'onUpdate(() => { gs.state.ticks = (gs.state.ticks || 0) + 1; });',
		'```',
	].join('\n');
	await runAgent(['reply', '--text', reply, '--channel', 'scene']);
	await page.waitForFunction(() => {
		const c = document.getElementById('gs-2d-canvas');
		if (!c) return false;
		const px = c.getContext('2d').getImageData(4, 4, 1, 1).data;
		return px[0] > 200 && document.getElementById('gs-2d-root').classList.contains('gs-2d-flat');
	}, { timeout: 8000 });
	const flat = await page.evaluate(() => {
		const root = document.getElementById('gs-2d-root');
		const style = getComputedStyle(root);
		const spot = document.elementFromPoint(700, 420);
		const canvas = document.getElementById('gs-2d-canvas');
		const rect = canvas.getBoundingClientRect();
		canvas.dispatchEvent(new PointerEvent('pointerdown', {
			clientX: rect.left + 30, clientY: rect.top + 30, pointerId: 4, pointerType: 'mouse', bubbles: true, buttons: 1,
		}));
		return {
			playing: window.gsSceneMode.playing(),
			z: Number(style.zIndex),
			covers: rect.width > 400 && rect.height > 300,
			top: spot && (spot.id || spot.tagName),
			pointer: { ...window.gs2d.input.pointer },
		};
	});
	ok('flat tic tac toe canvas is visible above the 3D view', flat.playing === '2d' && flat.z >= 10 && flat.z < 980 && flat.covers && flat.top === 'gs-2d-canvas', JSON.stringify(flat));
	ok('flat canvas takes a click', flat.pointer.down === true && flat.pointer.x > 0, JSON.stringify(flat.pointer));

	await page.evaluate(() => window.gsSceneMode.setView('window'));
	await page.waitForFunction(() => window.gs2d.state && document.getElementById('gs-2d-root').classList.contains('gs-2d-window'), { timeout: 3000 });
	const aim = await page.evaluate(() => {
		const mesh = scene.getObjectByName('gs-2d-window');
		camera.updateMatrixWorld(true);
		mesh.updateWorldMatrix(true, true);
		const r = renderer.domElement.getBoundingClientRect();
		for (const x of [0.32, 0.2, 0.4, -0.32, 0]) {
			const p = mesh.localToWorld(new THREE.Vector3(x, 0, 0)).project(camera);
			const pt = { x: r.left + (p.x * 0.5 + 0.5) * r.width, y: r.top + (-p.y * 0.5 + 0.5) * r.height };
			if (document.elementFromPoint(pt.x, pt.y) !== renderer.domElement) continue;
			const ndc = new THREE.Vector2((pt.x / r.width) * 2 - 1, -(pt.y / r.height) * 2 + 1);
			const rc = new THREE.Raycaster();
			rc.setFromCamera(ndc, camera);
			const hit = rc.intersectObject(mesh, false)[0];
			if (hit) return { ...pt, u: hit.uv.x, v: hit.uv.y, visible: mesh.visible };
		}
		return null;
	});
	ok('In 3D window is showing', !!(aim && aim.visible), JSON.stringify(aim));
	await page.mouse.click(aim.x, aim.y);
	const ray = await page.evaluate(() => ({ ...window.gs2d.input.pointer }));
	const logical = await page.evaluate(() => ({ w: window.gs2d.width, h: window.gs2d.height }));
	ok('In 3D click maps onto the canvas', Math.abs(ray.x - aim.u * logical.w) < 40 && Math.abs(ray.y - (1 - aim.v) * logical.h) < 40, JSON.stringify({ ray, logical }));

	await page.evaluate(() => window.gsSceneMode.setPreference('3d'));
	ok('3D toggle hides the flat page', await page.evaluate(() => window.gsSceneMode.playing() === '3d' && !document.getElementById('gs-2d-root').classList.contains('gs-2d-flat')));
	await runAgent(['reply', '--text', "```vr-exec\nconst { ctx } = gs['2d'];\nctx.fillStyle = '#00aa00';\nctx.fillRect(0, 0, 20, 20);\n```", '--channel', 'scene']);
	await page.waitForFunction(() => document.getElementById('gs-2d-root').classList.contains('gs-2d-flat') && window.gsSceneMode.playing() === '2d', { timeout: 8000 });
	ok('gs 2d code switches back to the flat page from 3D', true);

	for (const tab of ['env', 'scenes', 'chat']) {
		await click(`.dchat-tab[data-tab="${tab}"]`);
		const active = await page.$eval('.dchat-tab.active', (el) => el.dataset.tab);
		ok(`tab ${tab} still switches`, active === tab, active);
	}
	const modes = await page.$$eval('#dchat-dim-mode [data-dim]', (els) => els.map((el) => el.dataset.dim));
	ok('Environment toggle is still Auto / 2D / 3D', modes.join(',') === 'auto,2d,3d', modes.join(','));

	await page.evaluate(() => window.gsSceneMode.applyRecord({ name: 'Old scene' }));
	await page.evaluate(() => window.gsSessionCode.add(`
		const box = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.2, 0.2), new THREE.MeshStandardMaterial({ color: 0x3366ff }));
		box.name = 'kept3d';
		scene.add(box);
	`));
	ok('a scene with no mode stays 3D and can add a mesh', await page.evaluate(() => window.gsSceneMode.playing() === '3d' && !!scene.getObjectByName('kept3d') && !document.getElementById('gs-2d-root').classList.contains('gs-2d-flat')));
	const realErrors = pageErrors.filter((e) => !/WebGL|swiftshader/i.test(e));
	ok('no page errors', realErrors.length === 0, realErrors.slice(0, 3).join(' | '));
} finally {
	await browser.close();
	sim.kill();
}
console.log(`\n${n - fails}/${n} passed`);
process.exit(fails ? 1 : 0);
