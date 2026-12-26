// Browser check: Community → Upload Current Scene → Publish shows a
// "Publishing..." modal until the share modal appears, and the same modal
// closes on upload failure so the error dialog is usable.
//   node browser.mjs
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';

const dir = dirname(fileURLToPath(import.meta.url));
const repoRoot = join(dir, '../..');
const port = Number(process.env.SIM_PORT || 3657);
const base = `http://127.0.0.1:${port}`;
const shots = process.env.SHOTS || '/opt/cursor/artifacts';
mkdirSync(shots, { recursive: true });

const CODE = "const m = new THREE.Mesh(new THREE.BoxGeometry(0.4,0.4,0.4), new THREE.MeshStandardMaterial({color:0x44aa88})); m.name='publishBox'; m.position.set(0,1.2,-2); scene.add(m);";

let fails = 0, n = 0;
const ok = (name, cond, extra = '') => {
	n++;
	if (!cond) fails++;
	const detail = !cond && extra ? ' — ' + (typeof extra === 'string' ? extra : JSON.stringify(extra)) : '';
	console.log(`${cond ? 'PASS' : 'FAIL'} ${name}${detail}`);
};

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
	child.on('exit', (code) => {
		if (!simLog.includes(`vercel-sim on ${port}`)) {
			clearTimeout(timer);
			reject(new Error(`vercel-sim exited ${code}\n` + simLog));
		}
	});
});

const browser = await puppeteer.launch({
	executablePath: process.env.CHROME || '/usr/bin/google-chrome',
	headless: 'new',
	args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});

async function openPage(viewport) {
	const page = await browser.newPage();
	page._errs = [];
	page.on('pageerror', (e) => page._errs.push(String(e)));
	await page.setViewport(viewport);
	await page.evaluateOnNewDocument(() => {
		const orig = window.fetch.bind(window);
		window.__uploadHits = 0;
		window.__releaseUpload = null;
		window.fetch = async (url, opts) => {
			const method = (opts && opts.method) || 'GET';
			const path = String(url).split('?')[0];
			const sceneWrite = (method === 'POST' || method === 'PUT') && /\/api\/community-scenes\/?$/.test(path);
			if (sceneWrite) {
				window.__uploadHits += 1;
				if (window.__holdUpload) {
					await new Promise((resolve) => { window.__releaseUpload = resolve; });
				}
				const stub = window.__uploadStub;
				if (stub) {
					if (stub.network) throw new TypeError(stub.network);
					const headers = { 'Content-Type': stub.type || 'application/json' };
					return new Response(stub.body == null ? '' : stub.body, { status: stub.status || 500, headers });
				}
			}
			return orig(url, opts);
		};
	});
	await page.goto(base + '/', { waitUntil: 'domcontentloaded', timeout: 60000 });
	await page.waitForFunction(() => typeof window.gsSelectTab === 'function', { timeout: 30000 });
	return page;
}

async function shot(page, name) {
	await page.screenshot({ path: join(shots, name) });
}

function uiState() {
	const vis = (el) => !!(el && el.classList.contains('visible') && !el.hidden);
	const publishing = document.getElementById('community-publishing-modal');
	const share = document.getElementById('share-modal');
	const publish = document.getElementById('gs-ctx-publish');
	const alertRoot = document.getElementById('gs-dialog-root');
	const card = document.getElementById('community-publishing-modal-inner');
	const box = card ? card.getBoundingClientRect() : null;
	return {
		publishingVisible: vis(publishing),
		publishingTitle: document.getElementById('community-publishing-modal-title')?.textContent || '',
		publishingBody: publishing?.querySelector('.gs-modal-body')?.textContent || '',
		publishingClose: !!publishing?.querySelector('.gs-modal-close:not([hidden])'),
		publishingBusy: card?.getAttribute('aria-busy') === 'true',
		publishingActions: publishing?.querySelectorAll('.gs-modal-actions button').length || 0,
		shareVisible: vis(share),
		publishVisible: vis(publish),
		alertVisible: vis(alertRoot),
		alertTitle: document.getElementById('gs-dialog-title')?.textContent || '',
		alertMessage: document.getElementById('gs-dialog-message')?.textContent || '',
		hits: window.__uploadHits || 0,
		card: box ? { w: box.width, h: box.height, right: box.right, bottom: box.bottom, left: box.left } : null,
		innerW: window.innerWidth,
		innerH: window.innerHeight,
		xrClass: !!publishing?.classList.contains('gs-modal-xr'),
	};
}

async function openUpload(page) {
	await page.evaluate(() => window.gsSelectTab('community'));
	await page.evaluate(() => document.querySelector('#dchat-community-buttons [data-action="community:upload"]').click());
}

async function holdUploads(page) {
	await page.evaluate(() => {
		window.__holdUpload = true;
		window.__uploadHits = 0;
		window.__uploadStub = null;
		window.__releaseUpload = null;
	});
}

async function releaseUpload(page) {
	await page.evaluate(() => {
		window.__holdUpload = false;
		window.__releaseUpload?.();
		window.__releaseUpload = null;
	});
}

try {
	const page = await openPage({ width: 1280, height: 860 });
	await page.evaluate((code) => window.gsSessionCode.add(code), CODE);

	await openUpload(page);
	await page.waitForSelector('#gs-ctx-publish.visible', { timeout: 8000 });
	await page.keyboard.press('Escape');
	await page.waitForFunction(() => !document.getElementById('gs-ctx-publish')?.classList.contains('visible'), { timeout: 4000 });
	let d = await page.evaluate(uiState);
	ok('cancelling Publish does not open the Publishing modal', !d.publishingVisible && !d.shareVisible && d.hits === 0, d);

	await holdUploads(page);
	await openUpload(page);
	await page.waitForSelector('#gs-ctx-publish.visible', { timeout: 8000 });
	await page.evaluate(() => {
		const btn = document.getElementById('gs-ctx-publish-btn');
		btn?.click();
		btn?.click();
	});
	await page.waitForSelector('#community-publishing-modal.visible', { timeout: 8000 });
	d = await page.evaluate(uiState);
	ok('Publish opens a Publishing modal while the upload is in flight', d.publishingVisible && d.publishingTitle === 'Publishing...' && /Uploading this scene to Community/.test(d.publishingBody) && !d.shareVisible && !d.publishVisible && !d.alertVisible, d);
	ok('Publishing modal is uncluttered: no close button or action row, marked busy', !d.publishingClose && d.publishingActions === 0 && d.publishingBusy, d);
	ok('Publishing card fits the desktop viewport', d.card && d.card.left >= 0 && d.card.right <= d.innerW + 1 && d.card.bottom <= d.innerH + 1, d);
	ok('desktop Publishing modal is a page overlay, not an XR shell', !d.xrClass, d);
	await shot(page, 'community-publishing-desktop.png');

	await page.keyboard.press('Escape');
	await page.evaluate(() => document.querySelector('#dchat-community-buttons [data-action="community:upload"]')?.click());
	d = await page.evaluate(uiState);
	ok('Escape and a second Upload click do not dismiss Publishing or start another upload', d.publishingVisible && d.hits === 1 && !d.shareVisible, d);

	await releaseUpload(page);
	await page.waitForSelector('#share-modal.visible', { timeout: 20000 });
	d = await page.evaluate(uiState);
	ok('Publishing closes when the share link modal appears', d.shareVisible && !d.publishingVisible && !d.alertVisible, d);
	await shot(page, 'community-publishing-share.png');
	await page.evaluate(() => document.getElementById('share-close-btn')?.click());
	await page.waitForFunction(() => !document.getElementById('share-modal')?.classList.contains('visible'), { timeout: 4000 });

	await holdUploads(page);
	await page.evaluate(() => {
		window.__uploadStub = { status: 500, body: 'upstream down', type: 'text/plain' };
	});
	await openUpload(page);
	await page.waitForSelector('#gs-ctx-publish.visible', { timeout: 8000 });
	await page.click('#gs-ctx-publish-btn');
	await page.waitForSelector('#community-publishing-modal.visible', { timeout: 8000 });
	d = await page.evaluate(uiState);
	ok('a failing upload still shows Publishing first', d.publishingVisible && !d.alertVisible, d);
	await releaseUpload(page);
	await page.waitForFunction(() => document.getElementById('gs-dialog-title')?.textContent === 'Upload failed', { timeout: 8000 });
	d = await page.evaluate(uiState);
	ok('Publishing closes on upload error and the existing error dialog is usable', !d.publishingVisible && d.alertVisible && d.alertTitle === 'Upload failed' && /upstream down/.test(d.alertMessage) && !d.shareVisible, d);
	await shot(page, 'community-publishing-error.png');
	await page.evaluate(() => document.querySelector('#gs-dialog [data-gs-dialog="ok"]')?.click());
	await page.waitForFunction(() => !document.getElementById('gs-dialog-root')?.classList.contains('visible'), { timeout: 4000 });

	await page.evaluate(() => { window.__uploadStub = { network: 'Failed to fetch' }; window.__holdUpload = false; window.__uploadHits = 0; });
	await openUpload(page);
	await page.waitForSelector('#gs-ctx-publish.visible', { timeout: 8000 });
	await page.click('#gs-ctx-publish-btn');
	await page.waitForFunction(() => /Could not reach the server/.test(document.getElementById('gs-dialog-message')?.textContent || ''), { timeout: 8000 });
	d = await page.evaluate(uiState);
	ok('a network error also dismisses Publishing and leaves the form retryable', !d.publishingVisible && d.alertVisible && /Failed to fetch/.test(d.alertMessage), d);
	await page.evaluate(() => document.querySelector('#gs-dialog [data-gs-dialog="ok"]')?.click());
	await page.waitForFunction(() => !document.getElementById('gs-dialog-root')?.classList.contains('visible'), { timeout: 4000 });
	await openUpload(page);
	await page.waitForSelector('#gs-ctx-publish.visible', { timeout: 8000 });
	d = await page.evaluate(uiState);
	ok('after an error the publish form can be opened again', d.publishVisible && !d.publishingVisible, d);
	await page.evaluate(() => document.getElementById('gs-ctx-cancel-btn')?.click());

	const errs = page._errs.filter((e) => !/WebGL|swiftshader/i.test(e));
	ok('no page errors on desktop', errs.length === 0, errs.slice(0, 4).join(' | '));
	await page.close();

	const phone = await openPage({ width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
	await phone.evaluate((code) => window.gsSessionCode.add(code), CODE);
	await holdUploads(phone);
	await openUpload(phone);
	await phone.waitForSelector('#gs-ctx-publish.visible', { timeout: 8000 });
	await phone.tap('#gs-ctx-publish-btn');
	await phone.waitForSelector('#community-publishing-modal.visible', { timeout: 8000 });
	d = await phone.evaluate(uiState);
	ok('phone: Publishing modal fits the screen', d.publishingVisible && d.publishingTitle === 'Publishing...' && d.card && d.card.left >= 0 && d.card.right <= d.innerW + 1 && d.card.bottom <= d.innerH + 1 && !d.xrClass, d);
	await shot(phone, 'community-publishing-phone.png');
	await releaseUpload(phone);
	await phone.waitForSelector('#share-modal.visible', { timeout: 20000 });
	d = await phone.evaluate(uiState);
	ok('phone: Publishing closes when the share modal appears', d.shareVisible && !d.publishingVisible, d);
	const phoneErrs = phone._errs.filter((e) => !/WebGL|swiftshader/i.test(e));
	ok('no page errors on phone', phoneErrs.length === 0, phoneErrs.slice(0, 4).join(' | '));
	await phone.close();
} finally {
	await browser.close();
	child.kill();
}

console.log(`\n${n - fails}/${n} passed`);
process.exit(fails ? 1 : 0);
