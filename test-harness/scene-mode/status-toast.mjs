// The building status stays fully on screen: chat open, hidden, and on a phone.
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const require = createRequire('/tmp/package.json');
const { chromium, webkit, devices } = require('playwright-core');
const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '../..');
const port = Number(process.env.SIM_PORT || 3691);
const origin = `http://127.0.0.1:${port}`;
const shots = '/opt/cursor/artifacts';
mkdirSync(shots, { recursive: true });
let fails = 0, n = 0;
const ok = (name, cond, extra = '') => { n++; if (!cond) fails++; console.log(`${cond ? 'PASS' : 'FAIL'} ${name}${extra ? ' — ' + extra : ''}`); };

const sim = spawn(process.execPath, [join(repoRoot, 'test-harness/community-grid/vercel-sim.mjs')], {
	cwd: repoRoot, env: { ...process.env, SIM_PORT: String(port) }, stdio: ['ignore', 'pipe', 'pipe'],
});
let simLog = '';
await new Promise((resolve, reject) => {
	const timer = setTimeout(() => reject(new Error(simLog)), 30000);
	const on = (b) => { simLog += b; if (simLog.includes(`vercel-sim on ${port}`)) { clearTimeout(timer); resolve(); } };
	sim.stdout.on('data', on); sim.stderr.on('data', on);
});

async function show(page, text) {
	await page.evaluate((label) => window.gsSceneMode.setStatus(label), text);
	await page.waitForTimeout(80);
	return page.evaluate(() => {
		const el = document.getElementById('gs-scene-view-status');
		const r = el.getBoundingClientRect();
		const header = document.getElementById('desktop-chat-header').getBoundingClientRect();
		const chatHidden = document.getElementById('desktop-chat').classList.contains('hidden');
		return {
			text: el.textContent,
			top: r.top, bottom: r.bottom, left: r.left, right: r.right, height: r.height, width: r.width,
			vh: window.innerHeight, vw: window.innerWidth,
			headerBottom: header.bottom,
			chatHidden,
			parent: el.parentElement === document.body,
			coversChat: (() => {
				const chat = document.getElementById('desktop-chat').getBoundingClientRect();
				return r.left < chat.right - 4 && r.right > chat.left + 4 && r.top < chat.bottom - 4 && r.bottom > chat.top + 4;
			})(),
		};
	});
}

function onScreen(box) {
	return box.parent && box.top >= -0.5 && box.left >= -0.5 && box.bottom <= box.vh + 0.5 && box.right <= box.vw + 0.5 && box.height >= 18 && box.text.length > 8;
}

async function run(page, label) {
	await page.goto(origin + '/', { waitUntil: 'domcontentloaded', timeout: 60000 });
	await page.waitForFunction(() => window.gsSceneMode?.setStatus, { timeout: 25000 });
	await page.evaluate(() => { const c = document.getElementById('desktop-chat'); c.style.height = '220px'; c.style.top = '8px'; });
	for (const text of ['Building 2D…', 'Building 2.5D…', 'Building 3D…']) {
		const box = await show(page, text);
		const below = box.chatHidden || box.top >= box.headerBottom - 1;
		ok(`${label} ${text} fully visible`, onScreen(box) && below && !box.coversChat, JSON.stringify(box));
		await page.screenshot({ path: join(shots, `status-${text.replace(/[^a-z0-9]+/gi, '-').toLowerCase()}-${label}.png`) });
	}
	await page.evaluate(() => document.getElementById('desktop-chat').classList.add('hidden'));
	const hidden = await show(page, 'Building 2.5D…');
	ok(`${label} status stays up when the chat is hidden`, onScreen(hidden) && hidden.chatHidden, JSON.stringify(hidden));
}

const chrome = await chromium.launch({ executablePath: '/usr/local/bin/google-chrome', headless: true, args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
try {
	const desk = await chrome.newContext({ viewport: { width: 1280, height: 800 } });
	await run(await desk.newPage(), 'desktop');
	await desk.close();
	const phone = await webkit.launch({ headless: true });
	try {
		const ctx = await phone.newContext({ ...devices['iPhone 13'] });
		await run(await ctx.newPage(), 'iphone');
		await ctx.close();
	} finally { await phone.close(); }
} finally { await chrome.close(); sim.kill(); }
console.log(`\n${n - fails}/${n} passed`);
process.exit(fails ? 1 : 0);
