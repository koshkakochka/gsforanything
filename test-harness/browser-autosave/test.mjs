// Browser autosave: refresh keeps the default scene, offers Restore, and
// keeps a dismissed autosave loadable from the Scenes tab.
//   SIM_PORT=3601 node ../creation-context/vercel-sim.mjs &
//   BASE=http://localhost:3601 node test.mjs
import fs from 'fs';
import path from 'path';
import puppeteer from 'puppeteer-core';

const BASE = (process.env.BASE || 'http://localhost:3601').replace(/\/+$/, '');
const CHROME = process.env.CHROME || '/usr/bin/google-chrome';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let pass = 0, fail = 0;
const check = (n, ok, d = '') => {
	ok ? pass++ : fail++;
	console.log(`${ok ? 'PASS' : 'FAIL'} ${n}${!ok && d !== '' ? '  — ' + (typeof d === 'string' ? d : JSON.stringify(d)) : ''}`);
};

const b = await puppeteer.launch({
	executablePath: CHROME,
	headless: 'new',
	args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader']
});

async function openPage(url, viewport = { width: 1280, height: 860 }) {
	const p = await b.newPage();
	const errors = [];
	p.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
	p.on('console', (m) => {
		if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push('console: ' + m.text());
	});
	await p.setViewport(viewport);
	await p.goto(url, { waitUntil: 'networkidle2', timeout: 90000 });
	await p.waitForFunction(() => window.gsAutosave && window.gsImportModel && window.scene && window.gsSessionCode, { timeout: 30000 });
	await sleep(700);
	p._errors = errors;
	return p;
}

async function viewportState(p) {
	return p.evaluate(async () => {
		const names = [];
		window.scene.traverse((o) => { if (o.name) names.push(o.name); });
		const prompt = document.getElementById('gs-autosave-restore');
		const record = await window.gsAutosave.read();
		return {
			url: location.pathname + location.search,
			models: (window.gsImportModel.list() || []).map((h) => ({ id: h.id, name: h.name, inScene: h.inScene })),
			importRoots: names.filter((n) => n.startsWith('gs-import:')),
			hasCube: names.includes('autosaveCube'),
			hasShareBox: names.includes('shareBox'),
			promptVisible: !!(prompt && !prompt.hidden),
			promptText: prompt?.textContent || '',
			autosaveName: record?.scene?.name || '',
			autosaveBlocks: record?.scene?.codeBlocks?.length || 0,
			autosaveModels: record?.scene?.importedModels?.length || 0,
			dismissed: !!record?.dismissed,
			sceneCard: document.getElementById('dchat-current-scene')?.textContent || '',
			autosaveEntry: !!document.getElementById('dchat-autosave-entry'),
			autosaveEntryText: document.getElementById('dchat-autosave-entry')?.textContent || '',
		};
	});
}

async function addCube(p) {
	return p.evaluate(async () => {
		await window.gsSessionCode.add(
			`const g = new THREE.Mesh(new THREE.BoxGeometry(0.3,0.3,0.3), new THREE.MeshStandardMaterial({ color: 0x33aaff })); g.name='autosaveCube'; g.position.set(0,0.4,-2); scene.add(g);`
		);
		return !!window.scene.getObjectByName('autosaveCube');
	});
}

async function importBox(p, id) {
	return p.evaluate(async (id) => {
		const mesh = new THREE.Mesh(
			new THREE.BoxGeometry(0.35, 0.35, 0.35),
			new THREE.MeshStandardMaterial({ color: 0xff3355 })
		);
		mesh.name = 'autosaveImportBox';
		window.scene.add(mesh);
		const exported = await window.gsSceneExport.exportGLB();
		window.scene.remove(mesh);
		const buf = new Uint8Array(await exported.blob.arrayBuffer());
		let bin = '';
		for (let i = 0; i < buf.length; i++) bin += String.fromCharCode(buf[i]);
		const b64 = btoa(bin);
		await window.gsSessionCode.add(
			`await gsImportModel({ id: ${JSON.stringify(id)}, name: "autosave.glb", format: "glb", data: { name: "autosave.glb", mime: "model/gltf-binary", base64: ${JSON.stringify(b64)} }, transform: { position: [0, 1.1, -2], quaternion: [0,0,0,1], scale: [1,1,1] } });`
		);
		return (window.gsImportModel.list() || []).some((h) => h.id === id && h.inScene);
	}, id);
}

async function saveAndHide(p) {
	await p.evaluate(async () => {
		await window.gsAutosave.saveNow({ force: true });
		window.dispatchEvent(new Event('pagehide'));
		document.dispatchEvent(new Event('visibilitychange'));
	});
	await sleep(500);
}

async function openScenesTab(p) {
	await p.evaluate(() => window.gsSelectTab('scenes'));
	await sleep(300);
}

const home = await openPage(BASE + '/');
const fresh = await viewportState(home);
check('fresh load has no restore prompt', !fresh.promptVisible && !fresh.hasCube, fresh);

check('added a cube to the scene', await addCube(home));
check('imported a model into the scene', await importBox(home, 'imp_autosave_box'));
await saveAndHide(home);
const saved = await viewportState(home);
check('autosave stored the edited scene and imported model', saved.autosaveBlocks > 0 && saved.autosaveModels > 0, saved);

await home.reload({ waitUntil: 'networkidle2', timeout: 90000 });
await home.waitForFunction(() => window.gsAutosave && window.scene, { timeout: 30000 });
await sleep(1600);
const afterRefresh = await viewportState(home);
check(
	'refresh of / opens on the default scene',
	!afterRefresh.hasCube && afterRefresh.models.length === 0 && afterRefresh.importRoots.length === 0,
	afterRefresh
);
check('refresh of / shows the Restore autosave prompt', afterRefresh.promptVisible && /Restore autosave\?/.test(afterRefresh.promptText), afterRefresh);

await home.click('#gs-autosave-restore-btn');
await home.waitForFunction(() => !!window.scene.getObjectByName('autosaveCube'), { timeout: 20000 });
await home.waitForFunction(() => (window.gsImportModel.list() || []).some((h) => h.id === 'imp_autosave_box' && h.inScene), { timeout: 20000 });
const restored = await viewportState(home);
check('Restore loads the autosaved cube and imported model', restored.hasCube && restored.models.some((h) => h.id === 'imp_autosave_box'), restored);
check('Restore hides the prompt', !restored.promptVisible, restored);

await home.reload({ waitUntil: 'networkidle2', timeout: 90000 });
await home.waitForFunction(() => window.gsAutosave && window.scene, { timeout: 30000 });
await sleep(1600);
const afterRestoreRefresh = await viewportState(home);
check(
	'refresh after Restore still opens on the default scene with the prompt',
	!afterRestoreRefresh.hasCube && afterRestoreRefresh.promptVisible,
	afterRestoreRefresh
);
await home.click('#gs-autosave-restore-btn');
await home.waitForFunction(() => !!window.scene.getObjectByName('autosaveCube'), { timeout: 20000 });
await saveAndHide(home);
await home.reload({ waitUntil: 'networkidle2', timeout: 90000 });
await home.waitForFunction(() => window.gsAutosave && window.scene, { timeout: 30000 });
await sleep(1600);
const beforeDismiss = await viewportState(home);
check('prompt returns after more work and another refresh', beforeDismiss.promptVisible && !beforeDismiss.hasCube, beforeDismiss);
await home.click('#gs-autosave-dismiss');
await sleep(400);
const dismissed = await viewportState(home);
check('Dismiss hides the prompt', !dismissed.promptVisible, dismissed);
check('Dismiss keeps the autosave record', dismissed.autosaveBlocks > 0, dismissed);

await home.reload({ waitUntil: 'networkidle2', timeout: 90000 });
await home.waitForFunction(() => window.gsAutosave && window.scene, { timeout: 30000 });
await sleep(1600);
const afterDismissRefresh = await viewportState(home);
check('dismissed prompt stays hidden on the next refresh', !afterDismissRefresh.promptVisible && !afterDismissRefresh.hasCube, afterDismissRefresh);
await openScenesTab(home);
const scenesTab = await viewportState(home);
check('Scenes tab still lists the dismissed autosave', scenesTab.autosaveEntry && /Autosave/.test(scenesTab.autosaveEntryText) && /Saved/.test(scenesTab.autosaveEntryText), scenesTab);
await home.click('#dchat-autosave-entry');
await home.waitForFunction(() => !!window.scene.getObjectByName('autosaveCube'), { timeout: 20000 });
await home.waitForFunction(() => (window.gsImportModel.list() || []).some((h) => h.id === 'imp_autosave_box' && h.inScene), { timeout: 20000 });
const recovered = await viewportState(home);
check('Scenes tab autosave loads the cube and imported model', recovered.hasCube && recovered.models.some((h) => h.id === 'imp_autosave_box'), recovered);

await home.evaluate(async () => {
	const btn = document.getElementById('dchat-clear-scene-btn');
	btn?.click();
});
await home.waitForSelector('#gs-dialog [data-gs-dialog="ok"]', { timeout: 5000 });
await home.click('#gs-dialog [data-gs-dialog="ok"]');
await sleep(800);
await home.reload({ waitUntil: 'networkidle2', timeout: 90000 });
await home.waitForFunction(() => window.gsAutosave && window.scene, { timeout: 30000 });
await sleep(1600);
const afterClear = await viewportState(home);
check('intentional clear does not nag with the restore prompt', !afterClear.promptVisible && !afterClear.hasCube, afterClear);
await openScenesTab(home);
const afterClearTab = await viewportState(home);
check('cleared work is still recoverable from the Scenes tab', afterClearTab.autosaveEntry, afterClearTab);

const posted = await fetch(BASE + '/api/community-scenes', {
	method: 'POST',
	headers: { 'content-type': 'application/json' },
	body: JSON.stringify({
		name: 'Autosave Share',
		codeBlocks: [
			`const m = new THREE.Mesh(new THREE.BoxGeometry(0.3,0.3,0.3), new THREE.MeshStandardMaterial({ color: 0x22cc88 })); m.name='shareBox'; m.position.set(0,0.4,-2); scene.add(m);`
		]
	})
}).then((r) => r.json());
check('published a share scene', !!posted.id, posted);

const editor = await openPage(`${BASE}/e/${posted.id}`);
await editor.waitForFunction(() => !!window.scene?.getObjectByName('shareBox'), { timeout: 20000 });
const editorState = await viewportState(editor);
check('share editor link loads the shared scene', editorState.hasShareBox, editorState);
check('share editor link does not show the restore prompt', !editorState.promptVisible, editorState);

const view = await openPage(`${BASE}/s/${posted.id}`);
await view.waitForFunction(() => !!window.scene?.getObjectByName('shareBox'), { timeout: 20000 });
check('share view link does not show the restore prompt', !(await viewportState(view)).promptVisible);

const query = await openPage(`${BASE}/?scene=${posted.id}`);
await query.waitForFunction(() => !!window.scene?.getObjectByName('shareBox'), { timeout: 20000 });
check('?scene= link does not show the restore prompt', !(await viewportState(query)).promptVisible);

const revive = await openPage(BASE + '/');
await openScenesTab(revive);
await revive.click('#dchat-autosave-entry');
await revive.waitForFunction(() => !!window.scene.getObjectByName('autosaveCube'), { timeout: 20000 });
await saveAndHide(revive);
await revive.close();

const phone = await openPage(BASE + '/', { width: 390, height: 844 });
await phone.evaluate(() => document.documentElement.classList.add('gs-phone'));
const phoneFresh = await viewportState(phone);
check('mobile portrait refresh still opens on the default scene', !phoneFresh.hasCube && phoneFresh.models.length === 0, phoneFresh);
check('mobile portrait shows the Restore autosave prompt', phoneFresh.promptVisible, phoneFresh);
const phonePrompt = await phone.evaluate(() => {
	const host = document.getElementById('gs-autosave-restore');
	const restore = document.getElementById('gs-autosave-restore-btn');
	const dismiss = document.getElementById('gs-autosave-dismiss');
	const header = document.getElementById('desktop-chat-header')?.getBoundingClientRect();
	const hr = host?.getBoundingClientRect();
	const rr = restore?.getBoundingClientRect();
	const dr = dismiss?.getBoundingClientRect();
	const overlapsHeader = !!(hr && header && !(hr.bottom <= header.top + 1 || hr.top >= header.bottom - 1));
	return {
		fits: !!(hr && hr.left >= 0 && hr.right <= window.innerWidth + 1 && hr.bottom <= window.innerHeight + 1),
		overlapsHeader,
		restoreH: rr?.height || 0,
		dismissH: dr?.height || 0,
	};
});
check('mobile prompt stays on screen with tappable actions', phonePrompt.fits && !phonePrompt.overlapsHeader && phonePrompt.restoreH >= 44 && phonePrompt.dismissH >= 44, phonePrompt);

const emptyHome = await openPage(BASE + '/');
await emptyHome.reload({ waitUntil: 'networkidle2', timeout: 90000 });
await emptyHome.waitForFunction(() => window.gsAutosave && window.scene, { timeout: 30000 });
await sleep(1200);
const afterEmptyRefresh = await emptyHome.evaluate(async () => {
	const record = await window.gsAutosave.read();
	return { blocks: record?.scene?.codeBlocks?.length || 0, models: record?.scene?.importedModels?.length || 0 };
});
check('refreshing the default scene does not overwrite a good autosave', afterEmptyRefresh.blocks > 0 && afterEmptyRefresh.models > 0, afterEmptyRefresh);

const fatal = [...home._errors, ...editor._errors, ...view._errors, ...query._errors, ...phone._errors, ...emptyHome._errors]
	.filter((e) => !/Failed to load|WebGL|context/i.test(e));
check('no unexpected page errors', fatal.length === 0, fatal.slice(0, 6));

await b.close();
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
