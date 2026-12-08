// The dev site's buttons died because main.js imports sceneRevision.js and the
// Worker asset copy left that file out (404, so the module never ran).
// This serves worker/public the way sync-public.sh builds it, then clicks the
// menu tabs, Publish as new, Update existing upload, and Update with current scene.
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { readFileSync, existsSync } from 'node:fs';
import { dirname, join, extname } from 'node:path';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';

const dir = dirname(fileURLToPath(import.meta.url));
const repoRoot = join(dir, '../..');
const publicDir = join(repoRoot, 'worker/public');
const port = Number(process.env.BTN_PORT || 3657);

let fails = 0, n = 0;
const ok = (name, cond, extra = '') => {
	n++; if (!cond) fails++;
	console.log(`${cond ? 'PASS' : 'FAIL'} ${name}${extra ? ' — ' + extra : ''}`);
};

const mainSrc = readFileSync(join(repoRoot, 'site-source/main.js'), 'utf8');
const syncText = readFileSync(join(repoRoot, 'worker/sync-public.sh'), 'utf8');
const vercelText = readFileSync(join(repoRoot, 'vercel.json'), 'utf8');
for (const spec of mainSrc.matchAll(/(?:from|import)\s+'\.\/([^']+)'/g)) {
	const file = spec[1];
	if (file.startsWith('threejsAddons/')) {
		ok(`${file} shipped`, syncText.includes('threejsAddons') && vercelText.includes('threejsAddons'));
		continue;
	}
	ok(`${file} is in the Worker asset copy`, syncText.includes(file), file);
	ok(`${file} is in the Vercel include list`, vercelText.includes(file), file);
}

const sync = spawn('./sync-public.sh', { cwd: join(repoRoot, 'worker'), stdio: 'inherit' });
const syncCode = await new Promise((resolve) => sync.on('exit', resolve));
ok('sync-public.sh exits 0', syncCode === 0, String(syncCode));
ok('synced client includes sceneRevision.js', existsSync(join(publicDir, 'sceneRevision.js')));
const vercel = readFileSync(join(repoRoot, 'vercel.json'), 'utf8');
ok('Vercel include list has sceneRevision.js', vercel.includes('site-source/sceneRevision.js'));

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.json': 'application/json', '.css': 'text/css', '.svg': 'image/svg+xml', '.wasm': 'application/wasm', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp' };
const server = createServer((req, res) => {
	const path = decodeURIComponent(new URL(req.url, 'http://127.0.0.1').pathname);
	const file = join(publicDir, path === '/' ? 'index.html' : path);
	if (!file.startsWith(publicDir) || !existsSync(file)) { res.writeHead(404); res.end('not found'); return; }
	res.writeHead(200, { 'content-type': TYPES[extname(file)] || 'application/octet-stream' });
	res.end(readFileSync(file));
});
await new Promise((resolve) => server.listen(port, '127.0.0.1', resolve));
const base = `http://127.0.0.1:${port}`;

const scenes = new Map();
let seq = 0;
function sceneId() { seq += 1; return `btnscene${seq}`; }
function listBody() {
	return { scenes: [...scenes.values()].map((s) => ({ id: s.id, name: s.name, version: s.version, allowExport: s.allowExport !== false, description: s.description || '', genre: s.genre || '', subGenre: s.subGenre || '', updatedAt: s.updatedAt, createdAt: s.createdAt, hasThumbnail: false, thumbUrl: null })) };
}

const browser = await puppeteer.launch({
	executablePath: process.env.CHROME || '/usr/local/bin/google-chrome',
	headless: 'new',
	args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});
const page = await browser.newPage();
const pageErrors = [];
const failedUrls = [];
page.on('pageerror', (err) => pageErrors.push(String(err)));
page.on('requestfailed', (req) => { if (req.url().includes('sceneRevision')) failedUrls.push(req.url()); });
await page.setRequestInterception(true);
page.on('request', (req) => {
	const u = new URL(req.url());
	if (!u.pathname.startsWith('/api/')) return req.continue();
	const send = (status, body) => req.respond({ status, contentType: 'application/json', body: JSON.stringify(body) });
	const idMatch = u.pathname.match(/^\/api\/community-scenes\/([^/]+)$/);
	if (u.pathname === '/api/community-scenes' && req.method() === 'GET') return send(200, listBody());
	if (u.pathname === '/api/community-scenes' && req.method() === 'POST') {
		const body = JSON.parse(req.postData() || '{}');
		const id = sceneId();
		const now = new Date().toISOString();
		const scene = { id, name: body.name || 'My Scene', version: 1, allowExport: body.allowExport !== false, description: body.description || '', genre: body.genre || '', subGenre: body.subGenre || '', codeBlocks: body.codeBlocks || [], createdAt: now, updatedAt: now };
		scenes.set(id, scene);
		return send(200, { ok: true, id, ownerKey: 'ab'.repeat(24), allowExport: scene.allowExport, editorUrl: `${base}/e/${id}`, viewUrl: `${base}/s/${id}`, scene });
	}
	if (idMatch && req.method() === 'PUT') {
		const id = idMatch[1];
		const prev = scenes.get(id);
		if (!prev) return send(404, { error: 'Scene not found' });
		const body = JSON.parse(req.postData() || '{}');
		const next = { ...prev, name: body.name || prev.name, codeBlocks: body.codeBlocks || prev.codeBlocks, version: prev.version + 1, updatedAt: new Date().toISOString(), allowExport: body.allowExport !== false };
		scenes.set(id, next);
		return send(200, { ok: true, id, version: next.version, allowExport: next.allowExport, editorUrl: `${base}/e/${id}`, viewUrl: `${base}/s/${id}`, scene: next });
	}
	if (idMatch && req.method() === 'GET') {
		const scene = scenes.get(idMatch[1]);
		return scene ? send(200, scene) : send(404, { error: 'Scene not found' });
	}
	if (u.pathname === '/api/community-themes' && req.method() === 'GET') return send(200, { themes: [] });
	if (u.pathname === '/api/backends') return send(200, { backends: {}, default: 'claude' });
	if (u.pathname === '/api/prompts') return send(200, { systemPrompt: 'test', fixCodePrompt: 'test', themePrompt: 'test' });
	return send(200, {});
});

try {
	await page.goto(base + '/', { waitUntil: 'domcontentloaded', timeout: 60000 });
	await page.waitForFunction(() => typeof window.gsSelectTab === 'function', { timeout: 20000 });
	const rev = await page.evaluate(async () => (await fetch('/sceneRevision.js')).status);
	ok('page loaded sceneRevision.js', rev === 200, String(rev));
	ok('no module failure for sceneRevision.js', failedUrls.length === 0, failedUrls.join(' '));

	const click = (selector) => page.evaluate((sel) => {
		const el = document.querySelector(sel);
		if (!el) throw new Error('missing ' + sel);
		el.click();
	}, selector);
	for (const tab of ['env', 'scenes', 'community', 'share', 'chat']) {
		await click(`.dchat-tab[data-tab="${tab}"]`);
		const active = await page.$eval('.dchat-tab.active', (el) => el.dataset.tab);
		ok(`tab button ${tab} switches the panel`, active === tab, active);
	}

	await page.evaluate(() => window.gsSessionCode.add('/* button-test */'));
	await click('#dchat-community-buttons [data-action="community:upload"]');
	await page.waitForSelector('#gs-ctx-publish-btn', { timeout: 8000 });
	const first = await page.$eval('#gs-ctx-publish-btn', (el) => el.textContent);
	ok('first publish button still says Publish', first === 'Publish', first);
	await click('#gs-ctx-publish-btn');
	await page.waitForSelector('#share-close-btn', { timeout: 15000 });
	await click('#share-close-btn');
	ok('Publish stored an owner key', await page.evaluate(() => {
		const all = JSON.parse(localStorage.getItem('gs.ownedScenes') || '{}');
		return Object.keys(all).length === 1;
	}));

	await click('.dchat-tab[data-tab="community"]');
	await page.waitForSelector('.dchat-community-update-btn', { timeout: 8000 });
	const rowLabel = await page.$eval('.dchat-community-update-btn', (el) => el.textContent);
	ok('community row shows Update with current scene', rowLabel === 'Update with current scene', rowLabel);
	await page.evaluate(() => {
		const row = document.querySelector('.dchat-community-scene');
		[...row.querySelectorAll('button')].find((b) => b.textContent === 'Load').click();
	});
	await page.waitForFunction(() => document.querySelector('.dchat-community-scene')?.classList.contains('active'), { timeout: 15000 });

	await click('#dchat-community-buttons [data-action="community:upload"]');
	await page.waitForSelector('#gs-ctx-publish-btn', { timeout: 8000 });
	const second = await page.evaluate(() => ({
		publish: document.getElementById('gs-ctx-publish-btn')?.textContent || '',
		update: document.getElementById('gs-ctx-update-btn')?.textContent || '',
	}));
	ok('owned scene offers Publish as new', second.publish === 'Publish as new', second.publish);
	ok('owned scene offers Update existing upload', second.update === 'Update existing upload', second.update);
	await click('#gs-ctx-update-btn');
	await page.waitForSelector('#gs-dialog [data-gs-dialog="ok"]', { timeout: 8000 });
	await click('#gs-dialog [data-gs-dialog="ok"]');
	await page.waitForFunction(() => [...document.querySelectorAll('.dchat-scene-dates')].some((el) => /v2 · updated/.test(el.textContent || '')), { timeout: 10000 });
	ok('Update existing upload bumped the upload to v2', [...scenes.values()].some((s) => s.version === 2));
	await click('#share-close-btn');

	await click('#dchat-community-buttons [data-action="community:upload"]');
	await page.waitForSelector('#gs-ctx-publish-btn', { timeout: 8000 });
	const postBefore = seq;
	await click('#gs-ctx-publish-btn');
	await page.waitForSelector('#share-close-btn', { timeout: 15000 });
	await click('#share-close-btn');
	ok('Publish as new created another upload', seq === postBefore + 1, `seq ${postBefore} -> ${seq}`);

	await click('.dchat-community-update-btn');
	await page.waitForSelector('#gs-ctx-update-btn', { timeout: 8000 });
	const rowDialog = await page.evaluate(() => ({
		update: document.getElementById('gs-ctx-update-btn')?.textContent || '',
		publish: document.getElementById('gs-ctx-publish-btn')?.textContent || '',
	}));
	ok('row action opens the update dialog', rowDialog.update === 'Update existing upload' && rowDialog.publish === '', JSON.stringify(rowDialog));
	await click('#gs-ctx-update-btn');
	await page.waitForSelector('#gs-dialog [data-gs-dialog="ok"]', { timeout: 8000 });
	await click('#gs-dialog [data-gs-dialog="ok"]');
	await page.waitForFunction(() => [...document.querySelectorAll('.dchat-scene-dates')].some((el) => /v3 · updated/.test(el.textContent || '')), { timeout: 10000 });
	ok('Update with current scene bumped that upload to v3', [...scenes.values()].some((s) => s.version === 3));

	await page.waitForFunction(() => (document.getElementById('gs-auth')?.textContent || '').includes('Sign-in not configured'), { timeout: 8000 });
	ok('sign-in is hidden when Google is not configured', true);
	await click('.dchat-tab[data-tab="users"]');
	ok('Users tab opens', await page.$eval('.dchat-tab.active', (el) => el.dataset.tab) === 'users');

	const realErrors = pageErrors.filter((e) => !/WebGL|swiftshader/i.test(e));
	ok('no page errors', realErrors.length === 0, realErrors.slice(0, 3).join(' | '));
} finally {
	await browser.close();
	server.close();
}

console.log(`\n${n - fails}/${n} passed`);
process.exit(fails ? 1 : 0);
