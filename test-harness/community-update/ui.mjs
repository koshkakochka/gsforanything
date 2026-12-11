// Browser check: an owned community scene can be updated in place.
// Starts the in-memory Vercel sim, opens the app, and clicks through the
// publish dialog and the community row action.
import { spawn } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';

const dir = dirname(fileURLToPath(import.meta.url));
const repoRoot = join(dir, '../..');
const port = Number(process.env.SIM_PORT || 3645);
const base = `http://127.0.0.1:${port}`;

let fails = 0, n = 0;
const ok = (name, cond, extra = '') => {
	n++; if (!cond) fails++;
	console.log(`${cond ? 'PASS' : 'FAIL'} ${name}${extra ? ' — ' + extra : ''}`);
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const child = spawn(process.execPath, [join(repoRoot, 'test-harness/community-grid/vercel-sim.mjs')], {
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

const seeded = await fetch(base + '/api/community-scenes', {
	method: 'POST',
	headers: { 'content-type': 'application/json' },
	body: JSON.stringify({ name: 'Owned original', codeBlocks: ['/* owned-v1 */'], allowExport: false, genre: 'games', subGenre: 'puzzle', description: 'Keep this blurb' }),
}).then((r) => r.json());
ok('seeded an owned scene', seeded.ok && seeded.ownerKey && seeded.id);

const browser = await puppeteer.launch({
	executablePath: process.env.CHROME || '/usr/local/bin/google-chrome',
	headless: 'new',
	args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});

async function openApp(withKey) {
	const page = await browser.newPage();
	page.on('pageerror', (e) => page._errs.push(String(e)));
	page._errs = [];
	await page.setViewport({ width: 1280, height: 900 });
	await page.goto(base + '/', { waitUntil: 'domcontentloaded', timeout: 60000 });
	await page.waitForFunction(() => typeof window.gsSelectTab === 'function', { timeout: 30000 });
	if (withKey) {
		await page.evaluate((id, key) => {
			localStorage.setItem('gs.ownedScenes', JSON.stringify({ [id]: key }));
		}, seeded.id, seeded.ownerKey);
	}
	await page.evaluate(() => window.gsSelectTab('community'));
	await page.waitForFunction((id) => {
		const row = document.querySelector(`.dchat-community-scene[data-scene-id="${id}"]`);
		return row && /v1 · updated/.test(row.textContent || '');
	}, { timeout: 15000 }, seeded.id);
	return page;
}

try {
	const guest = await openApp(false);
	const guestRow = await guest.evaluate((id) => {
		const row = document.querySelector(`.dchat-community-scene[data-scene-id="${id}"]`);
		return { text: row ? row.textContent : '', update: !!row?.querySelector('.dchat-community-update-btn') };
	}, seeded.id);
	ok('guest tile shows v1 · updated', /v1 · updated/.test(guestRow.text), guestRow.text.replace(/\s+/g, ' ').slice(0, 180));
	ok('guest tile has no update action', guestRow.update === false);
	await guest.close();

	const page = await openApp(true);
	const ownedRow = await page.evaluate((id) => {
		const row = document.querySelector(`.dchat-community-scene[data-scene-id="${id}"]`);
		const btn = row?.querySelector('.dchat-community-update-btn');
		return { label: btn ? btn.textContent : '', text: row ? row.textContent : '' };
	}, seeded.id);
	ok('owned tile offers Update with current scene', ownedRow.label === 'Update with current scene', ownedRow.label);

	await page.evaluate((id) => {
		const row = document.querySelector(`.dchat-community-scene[data-scene-id="${id}"]`);
		[...row.querySelectorAll('button')].find((b) => b.textContent === 'Play').click();
	}, seeded.id);
	await page.waitForFunction((id) => {
		const row = document.querySelector(`.dchat-community-scene[data-scene-id="${id}"]`);
		return row && row.classList.contains('active');
	}, { timeout: 20000 }, seeded.id);
	await page.evaluate(() => window.gsSessionCode.add('/* owned-v2 */'));
	await sleep(300);

	await page.evaluate(() => document.querySelector('#dchat-community-buttons [data-action="community:upload"]').click());
	await page.waitForSelector('#gs-ctx-publish.visible', { timeout: 8000 });
	const publish = await page.evaluate(() => ({
		update: document.getElementById('gs-ctx-update-btn')?.textContent || '',
		publish: document.getElementById('gs-ctx-publish-btn')?.textContent || '',
		note: document.getElementById('gs-ctx-update-note')?.textContent || '',
		allow: document.getElementById('dchat-upload-allow-export')?.checked,
	}));
	ok('publish dialog offers Update existing upload', publish.update === 'Update existing upload', publish.update);
	ok('publish dialog offers Publish as new beside it', publish.publish === 'Publish as new', publish.publish);
	ok('publish note names the upload', /Owned original/.test(publish.note) && /v1/.test(publish.note), publish.note);
	ok('export checkbox starts from the upload', publish.allow === false);

	await page.click('#gs-ctx-update-btn');
	await page.waitForFunction(() => /Replace "Owned original"/.test(document.getElementById('gs-dialog-message')?.textContent || ''), { timeout: 8000 });
	const confirmText = await page.$eval('#gs-dialog-message', (el) => el.textContent);
	ok('overwrite confirm names the upload and the share link', /share link stays the same/.test(confirmText), confirmText);
	await page.click('#gs-dialog [data-gs-dialog="cancel"]');
	await sleep(400);
	const unchanged = await fetch(`${base}/api/community-scenes/${seeded.id}`).then((r) => r.json());
	ok('cancelling the confirm does not change the upload', unchanged.version === 1 && unchanged.codeBlocks?.[0] === '/* owned-v1 */');

	await page.evaluate(() => document.querySelector('#dchat-community-buttons [data-action="community:upload"]').click());
	await page.waitForSelector('#gs-ctx-update-btn', { timeout: 8000 });
	await page.$eval('#gs-ctx-publish-name', (el) => { el.value = 'Owned revised'; });
	const putWait = page.waitForResponse((r) => r.request().method() === 'PUT' && r.url().includes('/api/community-scenes/'), { timeout: 15000 });
	await page.click('#gs-ctx-update-btn');
	await page.waitForSelector('#gs-dialog [data-gs-dialog="ok"]', { timeout: 8000 });
	await page.click('#gs-dialog [data-gs-dialog="ok"]');
	const putRes = await putWait;
	const putJson = await putRes.json();
	ok('confirm sends PUT and keeps the id', putRes.ok() && putJson.version === 2 && putJson.id === seeded.id && putJson.editorUrl === seeded.editorUrl, JSON.stringify({ status: putRes.status(), version: putJson.version, id: putJson.id }));
	const after = await fetch(`${base}/api/community-scenes/${seeded.id}`).then((r) => r.json());
	ok('stored scene has the new code and title', after.name === 'Owned revised' && after.codeBlocks.includes('/* owned-v2 */') && after.version === 2 && after.description === 'Keep this blurb' && after.allowExport === false && after.genre === 'games');

	await page.waitForFunction((id) => {
		const row = document.querySelector(`.dchat-community-scene[data-scene-id="${id}"] .dchat-scene-dates`);
		return row && /v2 · updated/.test(row.textContent || '');
	}, { timeout: 10000 }, seeded.id);
	ok('tile shows v2 · updated', true);

	await page.evaluate((id) => {
		document.querySelector('#share-close-btn')?.click();
		const row = document.querySelector(`.dchat-community-scene[data-scene-id="${id}"]`);
		row.querySelector('.dchat-community-update-btn').click();
	}, seeded.id);
	await page.waitForSelector('#gs-ctx-update-btn', { timeout: 8000 });
	const rowDialog = await page.evaluate(() => ({
		update: document.getElementById('gs-ctx-update-btn')?.textContent || '',
		publish: document.getElementById('gs-ctx-publish-btn')?.textContent || '',
		note: document.getElementById('gs-ctx-update-note')?.textContent || '',
	}));
	ok('row action is update-only', rowDialog.update === 'Update existing upload' && rowDialog.publish === '' && /v2/.test(rowDialog.note), JSON.stringify(rowDialog));
	await page.click('#gs-ctx-cancel-btn');

	const errs = page._errs.filter((e) => !/WebGL|swiftshader/i.test(e));
	ok('no page errors', errs.length === 0, errs.slice(0, 3).join(' | '));
	await page.close();
} finally {
	await browser.close();
	child.kill();
}

console.log(`\n${n - fails}/${n} passed`);
process.exit(fails ? 1 : 0);
