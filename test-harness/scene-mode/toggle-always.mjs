// The 2D / 2.5D / 3D buttons stay enabled. Empty scenes switch at once.
// A 3D scene asks the selected model, including an external agent, to rebuild.
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const require = createRequire('/tmp/package.json');
const { chromium, webkit, devices } = require('playwright-core');
const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '../..');
const port = Number(process.env.SIM_PORT || 3689);
const origin = `http://127.0.0.1:${port}`;
const shots = '/opt/cursor/artifacts';
mkdirSync(shots, { recursive: true });
const home = '/tmp/gs-agent-toggle-always';
const agent = join(repoRoot, 'skills/gsforanything/scripts/gs-agent.mjs');

let fails = 0, n = 0;
const ok = (name, cond, extra = '') => { n++; if (!cond) fails++; console.log(`${cond ? 'PASS' : 'FAIL'} ${name}${extra ? ' — ' + extra : ''}`); };

function runAgent(args, label) {
	return new Promise((resolve, reject) => {
		const child = spawn(process.execPath, [agent, ...args], {
			env: { ...process.env, GS_AGENT_HOME: home + '-' + label, GS_BASE_URL: origin },
			stdio: ['ignore', 'pipe', 'pipe'],
		});
		let out = '', err = '';
		child.stdout.on('data', (b) => { out += b; });
		child.stderr.on('data', (b) => { err += b; });
		child.on('exit', (code) => code === 0 ? resolve(out) : reject(new Error(out + err)));
	});
}

const sim = spawn(process.execPath, [join(repoRoot, 'test-harness/community-grid/vercel-sim.mjs')], {
	cwd: repoRoot, env: { ...process.env, SIM_PORT: String(port) }, stdio: ['ignore', 'pipe', 'pipe'],
});
let simLog = '';
await new Promise((resolve, reject) => {
	const timer = setTimeout(() => reject(new Error(simLog)), 30000);
	const on = (b) => { simLog += b; if (simLog.includes(`vercel-sim on ${port}`)) { clearTimeout(timer); resolve(); } };
	sim.stdout.on('data', on); sim.stderr.on('data', on);
});

async function clickMode(page, id, touch) {
	const loc = page.locator(`#gs-scene-view [data-scene-view="${id}"]`);
	await loc.scrollIntoViewIfNeeded();
	if (touch) await loc.tap();
	else await loc.click();
	await page.waitForTimeout(250);
}

async function useBackend(page, id) {
	await page.evaluate((backend) => {
		const sel = document.getElementById('desktop-model-select');
		let opt = [...sel.options].find((o) => o.value === backend);
		if (!opt) {
			opt = document.createElement('option');
			opt.value = backend;
			opt.textContent = backend;
			sel.appendChild(opt);
		}
		opt.disabled = false;
		sel.value = backend;
		sel.dispatchEvent(new Event('change', { bubbles: true }));
	}, id);
}

async function run(page, label, touch) {
	await page.goto(origin + '/', { waitUntil: 'domcontentloaded', timeout: 60000 });
	await page.waitForFunction(() => window.gsSceneMode && document.getElementById('gs-scene-view'), { timeout: 25000 });
	await page.evaluate(() => { localStorage.removeItem('gs.sceneModePreference'); });
	await page.reload({ waitUntil: 'domcontentloaded' });
	await page.waitForFunction(() => window.gsSceneMode, { timeout: 25000 });
	await page.evaluate(() => {
		const chat = document.getElementById('desktop-chat');
		chat.style.height = '180px';
		chat.style.top = '8px';
	});
	const enabled = await page.evaluate(() => [...document.querySelectorAll('#gs-scene-view button')].every((b) => !b.disabled));
	ok(`${label} all three buttons are enabled`, enabled);
	await clickMode(page, '2d', touch);
	const flat = await page.evaluate(() => ({
		playing: window.gsSceneMode.playing(),
		pref: window.gsSceneMode.preference(),
		flat: document.getElementById('gs-2d-root').classList.contains('gs-2d-flat'),
		hint: document.getElementById('gs-mode-hint'),
		ask: /Ask for a 2D game|Ask for a 2\.5D game|Ask for a 3D game/.test(document.body.innerText),
		stored: localStorage.getItem('gs.sceneModePreference'),
		checked: document.querySelector('#gs-scene-view [aria-checked="true"]')?.dataset.sceneView,
	}));
	ok(`${label} empty 2D is the flat page`, flat.playing === '2d' && flat.pref === '2d' && flat.flat && !flat.hint && !flat.ask && flat.stored === '2d' && flat.checked === '2d', JSON.stringify(flat));
	if (label === 'desktop') await page.screenshot({ path: join(shots, 'toggle-empty-2d-desktop.png') });
	await clickMode(page, '2.5d', touch);
	await page.waitForTimeout(300);
	const half = await page.evaluate(() => ({
		playing: window.gsSceneMode.playing(),
		pref: window.gsSceneMode.preference(),
		hint: document.getElementById('gs-mode-hint'),
		ask: /Ask for a 2D game|Ask for a 2\.5D game|Ask for a 3D game/.test(document.body.innerText),
		stage: !!scene.getObjectByName('gs-25d-root')?.visible,
		checked: document.querySelector('#gs-scene-view [aria-checked="true"]')?.dataset.sceneView,
	}));
	ok(`${label} empty 2.5D is the oblique stage`, half.playing === '2.5d' && half.pref === '2.5d' && !half.hint && !half.ask && half.stage && half.checked === '2.5d', JSON.stringify(half));
	if (label === 'desktop') await page.screenshot({ path: join(shots, 'toggle-empty-25d-desktop.png') });
	await clickMode(page, '3d', touch);
	const back = await page.evaluate(() => ({
		playing: window.gsSceneMode.playing(),
		pref: window.gsSceneMode.preference(),
		hint: !document.getElementById('gs-mode-hint'),
		flat: document.getElementById('gs-2d-root').classList.contains('gs-2d-flat'),
	}));
	ok(`${label} 3D returns to the world`, back.playing === '3d' && back.pref === '3d' && back.hint && !back.flat, JSON.stringify(back));

	await page.evaluate(async () => {
		await window.gsSessionCode.add(`
			const mesh = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial({ color: 0x44aaff }));
			mesh.name = 'conv-box';
			scene.add(mesh);
		`);
	});
	await useBackend(page, 'claude');
	const chatWait = page.waitForRequest((r) => r.url().includes('/api/chat') && r.method() === 'POST', { timeout: 8000 });
	await page.route('**/api/chat', (route) => route.fulfill({
		status: 200, contentType: 'application/json', body: JSON.stringify({ content: [{ text: 'Noted.' }] }),
	}));
	await clickMode(page, '2d', touch);
	const chatReq = await chatWait.catch(() => null);
	const chatBody = chatReq ? chatReq.postData() || '' : '';
	ok(`${label} 3D scene asks the model to rebuild as 2D`, /gs\['2d'\]/.test(chatBody) && /vr-exec/.test(chatBody), `len ${chatBody.length}`);
	await page.waitForFunction(() => {
		const button = document.getElementById('send-button');
		return button && !button.disabled;
	}, { timeout: 15000 });

	await useBackend(page, 'agent');
	await page.evaluate(() => document.getElementById('desktop-agent-connect').click());
	await page.waitForFunction(() => (document.getElementById('desktop-agent-code-value')?.textContent || '').trim().length > 3, { timeout: 15000 });
	const code = await page.$eval('#desktop-agent-code-value', (el) => el.textContent.trim());
	await runAgent(['pair', code, '--base', origin, '--name', 'External agent'], label);
	await page.waitForFunction(() => (document.getElementById('desktop-agent-status')?.textContent || '').includes('Connected'), { timeout: 15000 });
	const posted = page.waitForRequest((r) => r.url().includes('/api/agent/sessions/') && r.url().includes('/messages') && r.method() === 'POST', { timeout: 8000 });
	await clickMode(page, '2.5d', touch);
	const agentReq = await posted.catch(() => null);
	const agentBody = agentReq ? agentReq.postData() || '' : '';
	const after = agentBody ? '' : await page.evaluate(() => JSON.stringify({ playing: window.gsSceneMode.playing(), live: document.body.className }));
	ok(`${label} external agent receives the 2.5D rebuild`, /gs\['2\.5d'\]/.test(agentBody) && /vr-exec/.test(agentBody), agentBody ? 'posted' : after);
}

const chrome = await chromium.launch({
	executablePath: '/usr/local/bin/google-chrome', headless: true,
	args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});
try {
	const desk = await chrome.newContext({ viewport: { width: 1280, height: 800 } });
	await run(await desk.newPage(), 'desktop', false);
	await desk.close();
	const phone = await webkit.launch({ headless: true });
	try {
		const ctx = await phone.newContext({ ...devices['iPhone 13'] });
		await run(await ctx.newPage(), 'iphone', true);
		await ctx.close();
	} finally { await phone.close(); }
} finally {
	await chrome.close();
	sim.kill();
}
console.log(`\n${n - fails}/${n} passed`);
process.exit(fails ? 1 : 0);
