// Headless clicks for sign-in, comments, delete, profiles, and the Users tab
// against the Vercel sim with the test Google user map.
import { spawn } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '../..');
const port = Number(process.env.SIM_PORT || 3663);
const base = `http://127.0.0.1:${port}`;
let fails = 0, n = 0;
const ok = (name, cond, extra = '') => { n++; if (!cond) fails++; console.log(`${cond ? 'PASS' : 'FAIL'} ${name}${extra ? ' — ' + extra : ''}`); };

const child = spawn(process.execPath, [join(repoRoot, 'test-harness/community-grid/vercel-sim.mjs')], {
	cwd: repoRoot,
	env: {
		...process.env,
		SIM_PORT: String(port),
		GOOGLE_CLIENT_ID: 'test-client',
		SESSION_SECRET: 'test-secret-test-secret-test-secret',
		GOOGLE_TEST_USERS: JSON.stringify({
			ada: { sub: 'user-ada', email: 'ada@example.com', email_verified: true, name: 'Ada Lovelace', picture: 'https://lh3.googleusercontent.com/a/ada' },
		}),
	},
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
const page = await browser.newPage();
const pageErrors = [];
page.on('pageerror', (err) => pageErrors.push(String(err)));
const click = (selector) => page.evaluate((sel) => document.querySelector(sel).click(), selector);
try {
	await page.goto(base + '/', { waitUntil: 'domcontentloaded', timeout: 60000 });
	await page.waitForFunction(() => typeof window.gsSelectTab === 'function' && window.gsAuth, { timeout: 20000 });
	await page.waitForFunction(() => (document.getElementById('gs-auth')?.textContent || '').includes('Sign in'), { timeout: 8000 });
	ok('Sign in button is shown when Google is configured', true);
	await page.evaluate(() => window.gsAuth.signInWithCredential('ada'));
	await page.waitForFunction(() => (document.getElementById('gs-auth')?.textContent || '').includes('Ada'), { timeout: 8000 });
	ok('signed in as Ada', true);

	await page.evaluate(() => window.gsSessionCode.add('/* ada scene */'));
	await click('.dchat-tab[data-tab="community"]');
	await click('#dchat-community-buttons [data-action="community:upload"]');
	await page.waitForSelector('#gs-ctx-publish-btn', { timeout: 8000 });
	await page.$eval('#gs-ctx-publish-name', (el) => { el.value = 'Ada live scene'; });
	await click('#gs-ctx-publish-btn');
	await page.waitForSelector('#share-close-btn', { timeout: 15000 });
	await click('#share-close-btn');
	await page.waitForFunction(() => [...document.querySelectorAll('.dchat-community-scene')].some((row) => (row.textContent || '').includes('Ada live scene') && row.querySelector('button') && [...row.querySelectorAll('button')].some((b) => b.textContent === 'Delete')), { timeout: 10000 });
	ok('own upload has a Delete button', true);

	const rowSel = () => [...document.querySelectorAll('.dchat-community-scene')].find((row) => (row.textContent || '').includes('Ada live scene'));
	await page.evaluate(() => {
		const row = [...document.querySelectorAll('.dchat-community-scene')].find((el) => (el.textContent || '').includes('Ada live scene'));
		[...row.querySelectorAll('button')].find((b) => b.textContent === 'Comments').click();
	});
	await page.waitForSelector('#gs-comments-modal.visible, #gs-comments-modal', { timeout: 8000 });
	await page.waitForSelector('#gs-comments-modal textarea, .gs-modal-body textarea', { timeout: 8000 });
	await page.evaluate(() => {
		const box = document.querySelector('#gs-comments-modal textarea, .gs-modal-body textarea');
		box.value = 'Hello from Ada';
		[...document.querySelectorAll('button')].find((b) => b.textContent === 'Post comment').click();
	});
	await page.waitForFunction(() => (document.body.textContent || '').includes('Hello from Ada'), { timeout: 8000 });
	ok('comment shows the author name', (await page.evaluate(() => document.body.textContent.includes('Ada Lovelace') && document.body.textContent.includes('Hello from Ada'))));
	await page.evaluate(() => [...document.querySelectorAll('button')].find((b) => b.textContent === 'Close' && b.id === 'gs-comments-close')?.click());

	await click('.dchat-tab[data-tab="users"]');
	await page.waitForFunction(() => (document.getElementById('dchat-users-list')?.textContent || '').includes('Ada'), { timeout: 8000 });
	ok('Users tab lists Ada', true);
	await page.evaluate(() => document.querySelector('#dchat-users-buttons button').click());
	await page.waitForFunction(() => [...document.querySelectorAll('#dchat-users-list button')].some((b) => (b.textContent || '').includes('Ada')), { timeout: 8000 });
	await page.evaluate(() => {
		const btn = [...document.querySelectorAll('#dchat-users-list button')].find((b) => (b.textContent || '').includes('Ada'));
		btn.click();
	});
	await page.waitForFunction(() => (document.body.textContent || '').includes('Joined'), { timeout: 8000 });
	ok('clicking a name opens the profile', true);

	await page.evaluate(() => [...document.querySelectorAll('button')].find((b) => b.id === 'gs-profile-close')?.click());
	await page.evaluate(() => {
		const row = [...document.querySelectorAll('.dchat-community-scene')].find((el) => (el.textContent || '').includes('Ada live scene'));
		[...row.querySelectorAll('button')].find((b) => b.textContent === 'Delete').click();
	});
	await page.waitForSelector('#gs-dialog [data-gs-dialog="ok"]', { timeout: 8000 });
	await page.click('#gs-dialog [data-gs-dialog="cancel"]').catch(() => page.evaluate(() => document.querySelector('#gs-dialog [data-gs-dialog="cancel"]').click()));
	ok('delete confirm can be cancelled', await page.evaluate(() => [...document.querySelectorAll('.dchat-community-scene')].some((row) => (row.textContent || '').includes('Ada live scene'))));
	await page.evaluate(() => {
		const row = [...document.querySelectorAll('.dchat-community-scene')].find((el) => (el.textContent || '').includes('Ada live scene'));
		[...row.querySelectorAll('button')].find((b) => b.textContent === 'Delete').click();
	});
	await page.waitForSelector('#gs-dialog [data-gs-dialog="ok"]', { timeout: 8000 });
	await page.evaluate(() => document.querySelector('#gs-dialog [data-gs-dialog="ok"]').click());
	await page.waitForFunction(() => ![...document.querySelectorAll('.dchat-community-scene')].some((row) => (row.textContent || '').includes('Ada live scene')), { timeout: 8000 });
	ok('confirmed delete removes the upload', true);

	const realErrors = pageErrors.filter((e) => !/WebGL|swiftshader|Google/i.test(e));
	ok('no page errors', realErrors.length === 0, realErrors.slice(0, 3).join(' | '));
	void rowSel;
} finally {
	await browser.close();
	child.kill();
}
console.log(`\n${n - fails}/${n} passed`);
process.exit(fails ? 1 : 0);
