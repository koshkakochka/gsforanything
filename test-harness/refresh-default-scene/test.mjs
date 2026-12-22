// A refresh with no share URL must show only the default scene. Share
// links (/e/:id, /s/:id, ?scene=) still load the named scene.
//   SIM_PORT=3601 node ../creation-context/vercel-sim.mjs &
//   BASE=http://localhost:3601 node test.mjs
import fs from 'fs';
import path from 'path';
import puppeteer from 'puppeteer-core';

const BASE = (process.env.BASE || 'http://localhost:3601').replace(/\/+$/, '');
const CHROME = process.env.CHROME || '/usr/bin/google-chrome';
const REPO = path.join(path.dirname(new URL(import.meta.url).pathname), '../..');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let pass = 0, fail = 0;
const check = (n, ok, d = '') => {
	ok ? pass++ : fail++;
	console.log(`${ok ? 'PASS' : 'FAIL'} ${n}${!ok && d !== '' ? '  — ' + (typeof d === 'string' ? d : JSON.stringify(d)) : ''}`);
};

const mainSrc = fs.readFileSync(path.join(REPO, 'site-source/main.js'), 'utf8');
const importSrc = fs.readFileSync(path.join(REPO, 'site-source/modelImport.js'), 'utf8');
check(
	'startup does not restore every stored model into an empty scene',
	!/restoreStored\?\.\(\)/.test(mainSrc) && !/restoreStored\(\)/.test(mainSrc)
);
check(
	'loading a saved scene still restores that scene\'s stored models by id',
	/restoreStored\(storedIds\)/.test(mainSrc)
);
check(
	'restoreStored ignores a call with no scene model ids',
	/if \(!Array\.isArray\(ids\) \|\| !ids\.length\) return;/.test(importSrc)
);

const b = await puppeteer.launch({
	executablePath: CHROME,
	headless: 'new',
	args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader']
});

async function openPage(url) {
	const p = await b.newPage();
	const errors = [];
	p.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
	p.on('console', (m) => {
		if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push('console: ' + m.text());
	});
	await p.setViewport({ width: 1280, height: 860 });
	await p.goto(url, { waitUntil: 'networkidle2', timeout: 90000 });
	await p.waitForFunction(() => window.gsImportModel && window.gsModelImport && window.scene && window.gsSessionCode, { timeout: 30000 });
	await sleep(600);
	p._errors = errors;
	return p;
}

async function viewportState(p) {
	return p.evaluate(() => {
		const names = [];
		window.scene.traverse((o) => { if (o.name) names.push(o.name); });
		return {
			url: location.pathname + location.search,
			models: (window.gsImportModel.list() || []).map((h) => ({ id: h.id, name: h.name, inScene: h.inScene })),
			importRoots: names.filter((n) => n.startsWith('gs-import:')),
			hasRefreshBox: names.includes('refreshSceneBox'),
			hasShareBox: names.includes('shareBox'),
			hasRepro: names.includes('refreshImportBox'),
			sceneCard: document.getElementById('dchat-current-scene')?.textContent || '',
			code: (window.gsSessionCode.all() || []).join('\n')
		};
	});
}

async function importBox(p, id, meshName) {
	return p.evaluate(async (id, meshName) => {
		const mesh = new THREE.Mesh(
			new THREE.BoxGeometry(0.35, 0.35, 0.35),
			new THREE.MeshStandardMaterial({ color: 0xff3355 })
		);
		mesh.name = meshName;
		window.scene.add(mesh);
		const exported = await window.gsSceneExport.exportGLB();
		window.scene.remove(mesh);
		const buf = new Uint8Array(await exported.blob.arrayBuffer());
		let bin = '';
		for (let i = 0; i < buf.length; i++) bin += String.fromCharCode(buf[i]);
		const b64 = btoa(bin);
		await window.gsSessionCode.add(
			`await gsImportModel({ id: ${JSON.stringify(id)}, name: "refresh.glb", format: "glb", data: { name: "refresh.glb", mime: "model/gltf-binary", base64: ${JSON.stringify(b64)} }, transform: { position: [0, 1.1, -2], quaternion: [0,0,0,1], scale: [1,1,1] } });`
		);
		return {
			listed: (window.gsImportModel.list() || []).some((h) => h.id === id && h.inScene),
			root: !!window.scene.getObjectByName('gs-import:refresh.glb')
		};
	}, id, meshName);
}

async function waitForShareBox(p) {
	await p.waitForFunction(() => !!window.scene?.getObjectByName('shareBox'), { timeout: 20000 });
}

const home = await openPage(BASE + '/');
const fresh = await viewportState(home);
check('fresh load has no imported models', fresh.models.length === 0 && fresh.importRoots.length === 0, fresh);

const imported = await importBox(home, 'imp_refresh_box', 'refreshImportBox');
check('imported model is in the viewport', imported.listed && imported.root, imported);
await sleep(400);

await home.reload({ waitUntil: 'networkidle2', timeout: 90000 });
await home.waitForFunction(() => window.gsImportModel && window.scene, { timeout: 30000 });
await sleep(1800);
const afterImportRefresh = await viewportState(home);
check(
	'refresh after importing a model shows only the default scene',
	afterImportRefresh.models.length === 0 && afterImportRefresh.importRoots.length === 0 && !afterImportRefresh.hasRepro,
	afterImportRefresh
);

const sceneModel = await importBox(home, 'imp_refresh_scene', 'refreshImportBox');
check('prepared a GLB for the scene file', sceneModel.listed && sceneModel.root, sceneModel);
const sceneBlocks = await home.evaluate(() => window.gsSessionCode.all());
const sceneFile = '/tmp/gs-refresh-scene.vrscene.json';
fs.writeFileSync(sceneFile, JSON.stringify({
	version: 1,
	name: 'Refresh Scene',
	importedModels: [{ id: 'imp_refresh_scene', name: 'refresh.glb', format: 'glb' }],
	codeBlocks: [
		...sceneBlocks,
		`const g = new THREE.Mesh(new THREE.BoxGeometry(0.3,0.3,0.3), new THREE.MeshStandardMaterial({ color: 0x33aaff })); g.name='refreshSceneBox'; g.position.set(0,0.4,-2); scene.add(g);`
	]
}));
await home.reload({ waitUntil: 'networkidle2', timeout: 90000 });
await home.waitForFunction(() => window.gsImportModel && window.scene, { timeout: 30000 });
await sleep(1200);
await home.evaluate(() => window.gsSelectTab('scenes'));
await (await home.$('#scene-file-input')).uploadFile(sceneFile);
await home.waitForFunction(() => !!window.scene.getObjectByName('refreshSceneBox') && (window.gsImportModel.list() || []).some((h) => h.id === 'imp_refresh_scene'), { timeout: 20000 });
const loadedFile = await viewportState(home);
check('loaded .vrscene.json puts its model in the viewport', loadedFile.hasRefreshBox && loadedFile.models.some((h) => h.id === 'imp_refresh_scene'), loadedFile);

await home.reload({ waitUntil: 'networkidle2', timeout: 90000 });
await home.waitForFunction(() => window.gsImportModel && window.scene, { timeout: 30000 });
await sleep(1800);
const afterFileRefresh = await viewportState(home);
check(
	'refresh after loading a scene file shows only the default scene',
	!afterFileRefresh.hasRefreshBox && afterFileRefresh.models.length === 0 && afterFileRefresh.importRoots.length === 0 && !afterFileRefresh.hasRepro,
	afterFileRefresh
);

const posted = await fetch(BASE + '/api/community-scenes', {
	method: 'POST',
	headers: { 'content-type': 'application/json' },
	body: JSON.stringify({
		name: 'Refresh Share',
		codeBlocks: [
			`const m = new THREE.Mesh(new THREE.BoxGeometry(0.3,0.3,0.3), new THREE.MeshStandardMaterial({ color: 0x22cc88 })); m.name='shareBox'; m.position.set(0,0.4,-2); scene.add(m);`
		]
	})
}).then((r) => r.json());
check('published a share scene', !!posted.id, posted);

await home.evaluate(() => window.gsSelectTab('community'));
await sleep(800);
let played = false;
for (let i = 0; i < 40 && !played; i++) {
	played = await home.evaluate((id) => {
		window.__gsCommunityShowScene?.(id);
		const play = [...document.querySelectorAll('button')].find((x) => x.textContent.trim() === 'Play');
		if (play) play.click();
		return !!play;
	}, posted.id);
	if (!played) await sleep(150);
}
check('Community Play loads the shared scene', played);
await waitForShareBox(home);
const loadedShare = await viewportState(home);
check('loaded community/share scene is in the viewport', loadedShare.hasShareBox, loadedShare);
check('loading from the app does not rewrite the homepage URL', loadedShare.url === '/' || loadedShare.url === '', loadedShare.url);

await home.reload({ waitUntil: 'networkidle2', timeout: 90000 });
await home.waitForFunction(() => window.gsImportModel && window.scene, { timeout: 30000 });
await sleep(1800);
const afterShareHomeRefresh = await viewportState(home);
check(
	'refresh after loading a community scene on / shows only the default scene',
	!afterShareHomeRefresh.hasShareBox && afterShareHomeRefresh.models.length === 0,
	afterShareHomeRefresh
);

const editor = await openPage(`${BASE}/e/${posted.id}`);
await waitForShareBox(editor);
const editorLoaded = await viewportState(editor);
check('direct /e/:id link loads the shared scene', editorLoaded.hasShareBox, editorLoaded);
await editor.reload({ waitUntil: 'networkidle2', timeout: 90000 });
await editor.waitForFunction(() => window.scene, { timeout: 30000 });
await waitForShareBox(editor);
const editorRefresh = await viewportState(editor);
check('refreshing /e/:id still loads the shared scene', editorRefresh.hasShareBox, editorRefresh);

const view = await openPage(`${BASE}/s/${posted.id}`);
await waitForShareBox(view);
check('direct /s/:id link loads the shared scene', (await viewportState(view)).hasShareBox);

const query = await openPage(`${BASE}/?scene=${posted.id}`);
await waitForShareBox(query);
check('?scene= link loads the shared scene', (await viewportState(query)).hasShareBox);
await query.reload({ waitUntil: 'networkidle2', timeout: 90000 });
await query.waitForFunction(() => window.scene, { timeout: 30000 });
await waitForShareBox(query);
check('refreshing ?scene= still loads the shared scene', (await viewportState(query)).hasShareBox);

const homeAgain = await openPage(BASE + '/');
await sleep(1200);
const homeAfterShares = await viewportState(homeAgain);
check(
	'opening / after visiting share links still shows only the default scene',
	!homeAfterShares.hasShareBox && homeAfterShares.models.length === 0 && homeAfterShares.importRoots.length === 0,
	homeAfterShares
);

const fatal = [...home._errors, ...editor._errors, ...view._errors, ...query._errors, ...homeAgain._errors]
	.filter((e) => !/Failed to load|WebGL|context/i.test(e));
check('no unexpected page errors', fatal.length === 0, fatal.slice(0, 6));

await b.close();
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
