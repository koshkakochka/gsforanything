// Browser check: Delete appears only on a scene this browser uploaded.
import { spawn } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';

const dir = dirname(fileURLToPath(import.meta.url));
const repoRoot = join(dir, '../..');
const port = Number(process.env.SIM_PORT || 3665);
const base = `http://127.0.0.1:${port}`;

let fails = 0, n = 0;
const ok = (name, cond, extra = '') => {
	n++; if (!cond) fails++;
	console.log(`${cond ? 'PASS' : 'FAIL'} ${name}${extra ? ' — ' + extra : ''}`);
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const child = spawn(process.execPath, [join(dir, 'vercel-sim.mjs')], {
	cwd: repoRoot,
	env: { ...process.env, SIM_PORT: String(port), VERCEL: '1', BLOB_READ_WRITE_TOKEN: 'test-token' },
	stdio: ['ignore', 'pipe', 'pipe'],
});
let simLog = '';
await new Promise((resolve, reject) => {
	const timer = setTimeout(() => reject(new Error('vercel-sim did not start\n' + simLog)), 30000);
	const onData = (buf) => {
		simLog += buf.toString();
		if (simLog.includes(`vercel-sim on ${port}`)) { clearTimeout(timer); resolve(); }
	};
	child.stdout.on('data', onData);
	child.stderr.on('data', onData);
	child.on('exit', (code) => { if (!simLog.includes(`vercel-sim on ${port}`)) { clearTimeout(timer); reject(new Error(`vercel-sim exited ${code}\n` + simLog)); } });
});

const owned = await fetch(base + '/api/community-scenes', {
	method: 'POST',
	headers: { 'content-type': 'application/json' },
	body: JSON.stringify({ name: 'Owned delete scene', codeBlocks: ['/* owned */'] }),
}).then((r) => r.json());
const other = await fetch(base + '/api/community-scenes', {
	method: 'POST',
	headers: { 'content-type': 'application/json' },
	body: JSON.stringify({ name: 'Someone else scene', codeBlocks: ['/* other */'] }),
}).then((r) => r.json());
ok('seeded owned and other scenes', owned.ok && owned.ownerKey && other.ok && other.id);

const browser = await puppeteer.launch({
	executablePath: process.env.CHROME || '/usr/bin/google-chrome',
	headless: 'new',
	args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});

async function openCommunity(keys) {
	const page = await browser.newPage();
	page._errs = [];
	page.on('pageerror', (e) => page._errs.push(String(e)));
	await page.setViewport({ width: 1280, height: 900 });
	await page.goto(base + '/', { waitUntil: 'domcontentloaded', timeout: 60000 });
	await page.waitForFunction(() => typeof window.gsSelectTab === 'function', { timeout: 30000 });
	if (keys) {
		await page.evaluate((ownedKeys) => {
			localStorage.setItem('gs.ownedScenes', JSON.stringify(ownedKeys));
		}, keys);
	}
	await page.evaluate(() => window.gsSelectTab('community'));
	await page.waitForSelector('.gs-store-tile, .gs-store-hero', { timeout: 15000 });
	return page;
}

async function openScene(page, id) {
	await page.evaluate((sceneId) => {
		if (typeof window.__gsCommunityShowScene === 'function') window.__gsCommunityShowScene(sceneId);
	}, id);
	await page.waitForSelector(`[data-community-delete="${id}"], .gs-store-detail`, { timeout: 10000 });
}

try {
	const guest = await openCommunity(null);
	await openScene(guest, owned.id);
	const guestDelete = await guest.$(`[data-community-delete="${owned.id}"]`);
	ok('guest does not see Delete on another user\'s scene', !guestDelete);
	ok('guest does not see Rename on another user\'s scene', !(await guest.$(`[data-community-rename="${owned.id}"]`)));
	await guest.close();

	const page = await openCommunity({ [owned.id]: owned.ownerKey });
	await openScene(page, other.id);
	ok('owner does not see Delete on someone else\'s scene', !(await page.$(`[data-community-delete="${other.id}"]`)));
	ok('owner does not see Rename on someone else\'s scene', !(await page.$(`[data-community-rename="${other.id}"]`)));

	await openScene(page, owned.id);
	ok('owner sees Rename on their scene', !!(await page.$(`[data-community-rename="${owned.id}"]`)));
	await page.click(`[data-community-rename="${owned.id}"]`);
	await page.waitForSelector('#rename-name', { timeout: 8000 });
	await page.$eval('#rename-name', (el) => { el.value = 'Owned renamed scene'; });
	const renameWait = page.waitForResponse((r) => r.request().method() === 'PATCH' && r.url().includes(`/api/community-scenes/${owned.id}`), { timeout: 15000 });
	await page.keyboard.press('Enter');
	const renameRes = await renameWait;
	const renameJson = await renameRes.json();
	ok('owner rename sends PATCH with the owner key', renameRes.ok() && renameRes.request().headers()['x-gs-owner-key'] === owned.ownerKey && renameJson.scene?.name === 'Owned renamed scene', JSON.stringify({ status: renameRes.status(), name: renameJson.scene?.name }));
	ok('renamed title is stored', (await fetch(`${base}/api/community-scenes/${owned.id}`).then((r) => r.json())).name === 'Owned renamed scene');
	await openScene(page, owned.id);
	const delBtn = await page.$(`[data-community-delete="${owned.id}"]`);
	ok('owner sees Delete on their scene', !!delBtn);
	await delBtn.click();
	await page.waitForSelector('#gs-dialog [data-gs-dialog="ok"]', { timeout: 8000 });
	const confirmText = await page.$eval('#gs-dialog-message', (el) => el.textContent);
	ok('delete asks for confirmation', /Delete "Owned renamed scene"/.test(confirmText), confirmText);
	await page.click('#gs-dialog [data-gs-dialog="cancel"]');
	await sleep(300);
	ok('cancel leaves the scene listed', (await fetch(`${base}/api/community-scenes/${owned.id}`)).status === 200);

	await page.click(`[data-community-delete="${owned.id}"]`);
	await page.waitForSelector('#gs-dialog [data-gs-dialog="ok"]', { timeout: 8000 });
	const delWait = page.waitForResponse((r) => r.request().method() === 'DELETE' && r.url().includes(`/api/community-scenes/${owned.id}`), { timeout: 15000 });
	await page.click('#gs-dialog [data-gs-dialog="ok"]');
	const delRes = await delWait;
	ok('confirm sends DELETE with the owner key', delRes.ok() && delRes.request().headers()['x-gs-owner-key'] === owned.ownerKey, String(delRes.status()));
	await page.waitForFunction((id) => !document.querySelector(`.gs-store-tile[data-scene-id="${id}"]`) && !document.querySelector(`[data-community-delete="${id}"]`), { timeout: 10000 }, owned.id);
	ok('Community list drops the deleted scene', true);
	ok('deleted scene is gone from the API', (await fetch(`${base}/api/community-scenes/${owned.id}`)).status === 404);
	ok('the other scene is still listed', (await fetch(`${base}/api/community-scenes/${other.id}`)).status === 200);
	const leftoverKey = await page.evaluate((id) => JSON.parse(localStorage.getItem('gs.ownedScenes') || '{}')[id] || null, owned.id);
	ok('owner key is forgotten after delete', leftoverKey == null);

	// Accounts live on the Worker. The Vercel sim has no /api/auth/me, so the
	// account bootstrap reports a 404 that is unrelated to Community delete.
	const errs = page._errs.filter((e) => !/WebGL|swiftshader/i.test(e) && !/userAccountUi\.js/.test(e));
	ok('no page errors', errs.length === 0, errs.slice(0, 3).join(' | '));
	await page.close();
} finally {
	await browser.close();
	child.kill();
}

console.log(`\n${n - fails}/${n} passed`);
process.exit(fails ? 1 : 0);
