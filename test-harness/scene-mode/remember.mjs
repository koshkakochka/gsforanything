// Saved scenes restore 2D / 2.5D / 3D (and Flat page / In 3D) without
// writing the viewer's global Environment default. Older files, which have
// no sceneModeChosen, still auto-open a mesh scene In 3D.
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '../..');
const port = Number(process.env.SIM_PORT || 3688);
const base = `http://127.0.0.1:${port}`;
const shots = process.env.SHOT_DIR || '';
if (shots) mkdirSync(shots, { recursive: true });
let fails = 0, n = 0;
const ok = (name, cond, extra = '') => { n++; if (!cond) fails++; console.log(`${cond ? 'PASS' : 'FAIL'} ${name}${extra ? ' — ' + extra : ''}`); };

const BOX = `
const box = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.7, 0.7), new THREE.MeshStandardMaterial({ color: 0x33aaff }));
box.name = 'mode-box';
box.position.set(0, 0.7, -2);
scene.add(box);
`;
const PAINT = `
const g = gs['2d'];
g.ctx.fillStyle = '#ff2244';
g.ctx.fillRect(0, 0, 48, 48);
`;
const SLAB = `
const d = gs['2.5d'];
d.setSize(480, 320);
d.raisedBox({ id: 'slab', x: 40, y: 40, w: 180, h: 80, color: '#e85d04' });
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
	executablePath: process.env.CHROME || '/usr/local/bin/google-chrome',
	headless: 'new',
	args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});

function stubApis(page) {
	return page.setRequestInterception(true).then(() => {
		page.on('request', (req) => {
			const u = new URL(req.url());
			if (u.pathname === '/api/chat') {
				return req.respond({
					status: 200,
					contentType: 'application/json',
					body: JSON.stringify({ content: [{ type: 'text', text: '{"safe":true,"findings":[]}' }] }),
				});
			}
			if (u.pathname === '/api/backends') {
				return req.respond({
					status: 200,
					contentType: 'application/json',
					body: JSON.stringify({ backends: { claude: { label: 'Claude', provider: 'claude', available: true } }, default: 'claude' }),
				});
			}
			return req.continue();
		});
	});
}

async function openPage(path = '/') {
	const page = await browser.newPage();
	page.on('pageerror', (err) => page._errors.push(String(err)));
	page._errors = [];
	await page.setViewport({ width: 1280, height: 800 });
	await stubApis(page);
	await page.goto(base + path, { waitUntil: 'domcontentloaded', timeout: 60000 });
	await page.waitForFunction(() => window.gsSceneMode && window.gsSessionCode, { timeout: 20000 });
	return page;
}

async function shot(page, name) {
	if (!shots) return;
	await page.screenshot({ path: join(shots, `${name}.png`) });
}

function pageState() {
	return {
		playing: window.gsSceneMode.playing(),
		preference: window.gsSceneMode.preference(),
		view: window.gsSceneMode.view(),
		chosen: window.gsSceneMode.chosen(),
		remembered: window.gsSceneMode.remembered(),
		flat: document.getElementById('gs-2d-root').classList.contains('gs-2d-flat'),
		dim: document.querySelector('#dchat-dim-mode [aria-checked="true"]')?.dataset.dim || '',
		presentation: document.querySelector('#dchat-2d-view [aria-checked="true"]')?.dataset.view || '',
		storedPref: localStorage.getItem('gs.sceneModePreference'),
		storedView: localStorage.getItem('gs.scene2dView.v2'),
		fov: camera.fov,
		box: !!scene.getObjectByName('mode-box'),
		slab: !!scene.getObjectByName('gs-25d-root'),
	};
}

const page = await openPage('/');
try {
	const cases = [
		{
			name: '2D flat',
			file: '2d-flat',
			setup: () => { window.gsSceneMode.setPreference('2d'); window.gsSceneMode.setView('flat'); },
			code: PAINT,
			expect: { playing: '2d', preference: '2d', view: 'flat', chosen: true },
		},
		{
			name: '2D in 3D',
			file: '2d-window',
			setup: () => { window.gsSceneMode.setPreference('2d'); window.gsSceneMode.setView('window'); },
			code: PAINT,
			expect: { playing: '2d', preference: '2d', view: 'window', chosen: true },
		},
		{
			name: '2.5D',
			file: '25d',
			setup: () => { window.gsSceneMode.setView('flat'); window.gsSceneMode.setPreference('2.5d'); },
			code: SLAB,
			expect: { playing: '2.5d', preference: '2.5d', view: 'flat', chosen: true },
		},
		{
			name: '3D',
			file: '3d',
			setup: () => { window.gsSceneMode.setView('flat'); window.gsSceneMode.setPreference('3d'); },
			code: BOX,
			expect: { playing: '3d', preference: '3d', view: 'flat', chosen: true },
		},
		{
			name: 'Auto playing 3D',
			file: 'auto',
			setup: () => { window.gsSceneMode.setView('flat'); window.gsSceneMode.setPreference('3d'); window.gsSceneMode.setPreference('auto'); },
			code: BOX,
			expect: { playing: '3d', preference: 'auto', view: 'flat', chosen: true },
		},
	];

	// Default page is 2D flat and the person has not picked a mode.
	const unlocked = await page.evaluate((code) => {
		const data = window.gsSceneMode.capture();
		data.codeBlocks = [code];
		data.name = 'Unlocked 2D';
		return data;
	}, BOX);
	ok('an unchosen 2D scene still records the view and chosen:false', unlocked.sceneMode === '2d' && unlocked.sceneModePreference === '2d' && unlocked.scene2dView === 'flat' && unlocked.sceneModeChosen === false, JSON.stringify({ sceneMode: unlocked.sceneMode, preference: unlocked.sceneModePreference, view: unlocked.scene2dView, chosen: unlocked.sceneModeChosen }));

	const saved = {};
	for (const item of cases) {
		await page.evaluate(item.setup);
		const snap = await page.evaluate((code) => {
			const data = window.gsSceneMode.capture();
			data.codeBlocks = [code];
			data.name = 'Remembered';
			return data;
		}, item.code);
		saved[item.file] = snap;
		const match = snap.sceneMode === item.expect.playing
			&& snap.sceneModePreference === item.expect.preference
			&& snap.scene2dView === item.expect.view
			&& snap.sceneModeChosen === true;
		ok(`${item.name} is stored on the scene`, match, JSON.stringify({
			sceneMode: snap.sceneMode,
			sceneModePreference: snap.sceneModePreference,
			scene2dView: snap.scene2dView,
			sceneModeChosen: snap.sceneModeChosen,
		}));
	}

	// Global default is 3D + In 3D. Loading must not write that.
	await page.evaluate(() => {
		window.gsSceneMode.setPreference('3d');
		localStorage.setItem('gs.scene2dView.v2', 'window');
	});

	for (const item of cases) {
		const loaded = await page.evaluate(async (data) => window.gsSceneMode.load(data), saved[item.file]);
		if (item.expect.playing === '2.5d') {
			await page.waitForFunction(() => window.gsSceneMode.playing() === '2.5d' && camera.fov <= 25, { timeout: 4000 }).catch(() => {});
		}
		const state = await page.evaluate(pageState);
		const good = state.playing === item.expect.playing
			&& state.preference === item.expect.preference
			&& state.view === item.expect.view
			&& state.chosen === true
			&& state.remembered === true
			&& state.dim === item.expect.preference
			&& state.storedPref === '3d'
			&& state.storedView === 'window'
			&& (item.expect.playing !== '2d' || state.flat === (item.expect.view === 'flat'))
			&& (item.expect.playing !== '2.5d' || state.fov <= 25);
		ok(`${item.name} reloads without changing the global default`, good, JSON.stringify({ loaded, state }));
		await page.evaluate(() => window.gsSelectTab('env'));
		await shot(page, `reload-${item.file}-env`);
		await page.evaluate(() => document.getElementById('desktop-chat')?.classList.add('hidden'));
		await shot(page, `reload-${item.file}-scene`);
		await page.evaluate(() => document.getElementById('desktop-chat')?.classList.remove('hidden'));
	}

	const unlockedLoad = await page.evaluate(async (data) => window.gsSceneMode.load(data), unlocked);
	const unlockedState = await page.evaluate(pageState);
	ok('unchosen 2D flat beats the mesh auto-open', unlockedLoad.playing === '2d' && unlockedLoad.view === 'flat' && unlockedLoad.chosen === false && unlockedLoad.remembered === true && unlockedState.flat === true && unlockedState.box === true && unlockedState.storedPref === '3d' && unlockedState.storedView === 'window', JSON.stringify(unlockedState));

	const released = await page.evaluate(() => window.gsSceneMode.release());
	const afterRelease = await page.evaluate(pageState);
	ok('leaving the scene restores the global default', released.playing === '3d' && released.view === 'window' && afterRelease.storedPref === '3d' && afterRelease.storedView === 'window' && afterRelease.remembered === false, JSON.stringify({ released, afterRelease }));

	// Same box, saved before this feature: auto-open In 3D, global untouched.
	const old = await page.evaluate(async (code) => {
		localStorage.setItem('gs.sceneModePreference', '2d');
		localStorage.setItem('gs.scene2dView.v2', 'flat');
		window.gsSceneMode.release();
		window.gsSceneMode.setPreference('2d');
		window.gsSceneMode.setView('flat');
		const state = await window.gsSceneMode.load({
			name: 'Old mesh',
			codeBlocks: [code],
			sceneMode: '2d',
			sceneModePreference: '2d',
			scene2dView: 'flat',
		});
		return {
			state,
			storedPref: localStorage.getItem('gs.sceneModePreference'),
			storedView: localStorage.getItem('gs.scene2dView.v2'),
			flat: document.getElementById('gs-2d-root').classList.contains('gs-2d-flat'),
			box: !!scene.getObjectByName('mode-box'),
		};
	}, BOX);
	ok('a scene saved before this still auto-opens In 3D', old.state.playing === '2d' && old.state.view === 'window' && old.state.remembered === false && old.flat === false && old.box === true && old.storedPref === '2d' && old.storedView === 'flat', JSON.stringify(old));

	// Explicit 3D stays 3D even when the code reads gs['2d'].
	const locked3d = await page.evaluate(async (code) => {
		window.gsSceneMode.setPreference('3d');
		const data = window.gsSceneMode.capture();
		data.codeBlocks = [code];
		data.name = 'Locked 3D';
		localStorage.setItem('gs.sceneModePreference', '2d');
		localStorage.setItem('gs.scene2dView.v2', 'flat');
		const state = await window.gsSceneMode.load(data);
		return {
			state,
			flat: document.getElementById('gs-2d-root').classList.contains('gs-2d-flat'),
			storedPref: localStorage.getItem('gs.sceneModePreference'),
		};
	}, PAINT);
	ok('an explicit 3D save beats gs 2d auto-switch', locked3d.state.playing === '3d' && locked3d.state.chosen === true && locked3d.flat === false && locked3d.storedPref === '2d', JSON.stringify(locked3d));

	// A click, not a loaded lock, still lets gs['2d'] open the flat page.
	await page.evaluate(() => window.gsSceneMode.release());
	await page.evaluate(() => window.gsSceneMode.setPreference('3d'));
	await page.evaluate((code) => window.gsSessionCode.add(code), PAINT);
	await page.waitForFunction(() => window.gsSceneMode.playing() === '2d' && document.getElementById('gs-2d-root').classList.contains('gs-2d-flat'), { timeout: 4000 });
	ok('clicking 3D still lets new gs 2d code open the flat page', true);

	// Server slot and community keep the fields. Share links restore them.
	await page.evaluate(() => { window.gsSceneMode.release(); window.gsSceneMode.setPreference('2d'); window.gsSceneMode.setView('window'); });
	const exportBody = await page.evaluate((code) => {
		const data = window.gsSceneMode.capture();
		data.codeBlocks = [code];
		data.name = 'Window share';
		return data;
	}, PAINT);
	const savedSlot = await fetch(`${base}/api/save-scene`, {
		method: 'POST',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify(exportBody),
	}).then((r) => r.json());
	const loadedSlot = await fetch(`${base}/api/load-scene`).then((r) => r.json());
	ok('export slot keeps the view settings', savedSlot.ok === true && loadedSlot.sceneMode === '2d' && loadedSlot.scene2dView === 'window' && loadedSlot.sceneModeChosen === true, JSON.stringify({ savedSlot, mode: loadedSlot.sceneMode, view: loadedSlot.scene2dView, chosen: loadedSlot.sceneModeChosen }));

	const fromSlot = await page.evaluate(async () => {
		localStorage.setItem('gs.sceneModePreference', '3d');
		localStorage.setItem('gs.scene2dView.v2', 'flat');
		window.gsSceneMode.setPreference('3d');
		const res = await fetch('/api/load-scene');
		const data = await res.json();
		const state = await window.gsSceneMode.load(data);
		return { state, storedPref: localStorage.getItem('gs.sceneModePreference'), storedView: localStorage.getItem('gs.scene2dView.v2') };
	});
	ok('loading the export slot restores In 3D', fromSlot.state.playing === '2d' && fromSlot.state.view === 'window' && fromSlot.state.chosen === true && fromSlot.storedPref === '3d' && fromSlot.storedView === 'flat', JSON.stringify(fromSlot));

	const uploaded = await fetch(`${base}/api/community-scenes`, {
		method: 'POST',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify({ ...exportBody, allowExport: true }),
	}).then((r) => r.json());
	const record = await fetch(`${base}/api/community-scenes/${uploaded.id}`).then((r) => r.json());
	ok('community upload keeps the view settings', record.sceneMode === '2d' && record.scene2dView === 'window' && record.sceneModePreference === '2d' && record.sceneModeChosen === true, JSON.stringify({ id: uploaded.id, sceneMode: record.sceneMode, view: record.scene2dView, chosen: record.sceneModeChosen, error: uploaded.error || record.error }));

	const mainErrors = page._errors.filter((e) => !/WebGL|swiftshader/i.test(e));
	ok('no page errors', mainErrors.length === 0, mainErrors.slice(0, 4).join(' | '));
	await page.close();

	for (const [label, path] of [['editor link', `/e/${uploaded.id}`], ['view link', `/s/${uploaded.id}`]]) {
		const shared = await browser.newPage();
		shared._errors = [];
		shared.on('pageerror', (err) => shared._errors.push(String(err)));
		await shared.setViewport({ width: 1280, height: 800 });
		await shared.evaluateOnNewDocument(() => {
			localStorage.setItem('gs.sceneModePreference', '3d');
			localStorage.setItem('gs.scene2dView.v2', 'flat');
		});
		await stubApis(shared);
		await shared.goto(base + path, { waitUntil: 'domcontentloaded', timeout: 60000 });
		await shared.waitForFunction(() => window.gsSceneMode && window.gsSceneMode.playing() === '2d' && window.gsSceneMode.view() === 'window' && window.gsSceneMode.remembered(), { timeout: 20000 });
		const state = await shared.evaluate(pageState);
		ok(`${label} restores In 3D and leaves the global default`, state.playing === '2d' && state.view === 'window' && state.preference === '2d' && state.chosen === true && state.storedPref === '3d' && state.storedView === 'flat', JSON.stringify(state));
		await shot(shared, label === 'editor link' ? 'share-editor' : 'share-view');
		const realErrors = shared._errors.filter((e) => !/WebGL|swiftshader/i.test(e));
		ok(`${label} has no page errors`, realErrors.length === 0, realErrors.slice(0, 3).join(' | '));
		await shared.close();
	}
} finally {
	await browser.close();
	child.kill();
}
console.log(`\n${n - fails}/${n} passed`);
process.exit(fails ? 1 : 0);
