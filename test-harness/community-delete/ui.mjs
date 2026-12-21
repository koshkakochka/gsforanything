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
	ok('owner key does not show Delete on someone else\'s scene', !(await page.$(`[data-community-delete="${other.id}"]`)));
	ok('owner key does not show Rename on someone else\'s scene', !(await page.$(`[data-community-rename="${other.id}"]`)));

	await openScene(page, owned.id);
	ok('owner key does not show Rename on an anonymous scene', !(await page.$(`[data-community-rename="${owned.id}"]`)));
	ok('owner key does not show Delete on an anonymous scene', !(await page.$(`[data-community-delete="${owned.id}"]`)));
	ok('owner key does not show Update on an anonymous scene', !(await page.$('.dchat-community-update-btn')));
	const editHidden = await page.$eval('.dchat-community-desc-edit', (el) => el.hidden || getComputedStyle(el).display === 'none').catch(() => true);
	ok('owner key does not show description Edit on an anonymous scene', editHidden);
	ok('owner key does not show a genre editor on an anonymous scene', !(await page.$('.gs-genre-select')));
	const byline = await page.$eval('.gs-store-byline', (el) => el.textContent);
	ok('anonymous scene detail shows by Anonymous', /^by Anonymous\b/.test(byline || ''), byline);
	ok('anonymous scene stays listed', (await fetch(`${base}/api/community-scenes/${owned.id}`)).status === 200);
	ok('the other scene is still listed', (await fetch(`${base}/api/community-scenes/${other.id}`)).status === 200);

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
