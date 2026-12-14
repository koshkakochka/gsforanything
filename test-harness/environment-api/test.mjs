// Mocked chat calls GS.environment.setColor / setHDRI. The Environment tab
// and the scene background follow, save/reload restores them, and a scene
// that does not set an atmosphere returns to the defaults.
//
//   node test.mjs
import fs from 'fs';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import puppeteer from 'puppeteer-core';

const PORT = Number(process.env.PORT || 3777);
const SHOT_DIR = process.env.SHOT_DIR || '/opt/cursor/artifacts/environment-api';
fs.mkdirSync(SHOT_DIR, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let pass = 0, fail = 0;
const check = (n, ok, d = '') => {
	ok ? pass++ : fail++;
	console.log(`${ok ? 'PASS' : 'FAIL'} ${n}${!ok && d !== '' ? '  — ' + (typeof d === 'string' ? d : JSON.stringify(d)) : ''}`);
};

function tinyHdr(r, g, b) {
	const header = Buffer.from('#?RADIANCE\nFORMAT=32-bit_rle_rgbe\n\n-Y 2 +X 4\n', 'ascii');
	const pix = Buffer.from([r, g, b, 128]);
	const body = Buffer.concat(Array.from({ length: 8 }, () => pix));
	return Buffer.concat([header, body]);
}
function hdrForUrl(url) {
	const night = /dikhololo|blaubeuren|night/i.test(url);
	return night ? tinyHdr(6, 10, 28) : tinyHdr(200, 220, 255);
}

process.env.VERCEL = '1';
process.env.CLAUDE_API_KEY = 'test';
process.env.OPENAI_API_KEY = 'test';
process.env.XAI_API_KEY = 'test';
const { default: app } = await import('../../site-source/server.js');
const server = http.createServer(app);
await new Promise((resolve) => server.listen(PORT, '127.0.0.1', resolve));
const BASE = `http://127.0.0.1:${PORT}`;

const NIGHT_CODE = `
GS.environment.setColor('#0b1530');
GS.environment.setLights({ ambient: 0.08, sun: 0.12, exposure: 0.5 });
GS.environment.setFog({ color: '#0b1530', near: 6, far: 40 });
await GS.environment.setHDRI('night', { intensity: 0.35, rotation: 15, background: true });
const cube = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.6, 0.6), new THREE.MeshStandardMaterial({ color: 0xdddddd, roughness: 0.4, metalness: 0.1 }));
cube.name = 'nightCube';
cube.position.set(0, 0.6, -2);
scene.add(cube);
`;
const NIGHT_REPLY = 'Night scene.\n```vr-exec\n' + NIGHT_CODE + '\n```';

const browser = await puppeteer.launch({
	executablePath: '/usr/bin/google-chrome',
	headless: 'new',
	args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader']
});

async function openPage() {
	const p = await browser.newPage();
	const errors = [];
	p.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
	p.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push('console: ' + m.text()); });
	await p.setViewport({ width: 1280, height: 800 });
	await p.setRequestInterception(true);
	p.on('request', (req) => {
		const u = new URL(req.url());
		if (u.hostname === 'dl.polyhaven.org' || /\.hdr($|\?)/i.test(u.pathname)) {
			return req.respond({
				status: 200,
				contentType: 'application/octet-stream',
				headers: { 'access-control-allow-origin': '*' },
				body: hdrForUrl(u.href)
			});
		}
		if (u.pathname.startsWith('/api/')) {
			if (u.pathname === '/api/save-scene' || u.pathname === '/api/load-scene' || u.pathname === '/api/prompts') return req.continue();
			if (u.pathname === '/api/chat') {
				return req.respond({ status: 200, contentType: 'application/json', body: JSON.stringify({ content: [{ type: 'text', text: NIGHT_REPLY }] }) });
			}
			const body = u.pathname === '/api/backends'
				? '{"backends":{"claude":{"label":"Claude","provider":"claude","available":true}},"default":"claude"}'
				: (u.pathname.startsWith('/api/community-scenes') ? '{"scenes":[]}' : '{}');
			return req.respond({ status: 200, contentType: 'application/json', body });
		}
		req.continue();
	});
	await p.goto(BASE + '/', { waitUntil: 'networkidle2', timeout: 60000 });
	await p.waitForFunction(() => window.GS && window.GS.environment && window.renderer && document.getElementById('desktop-send-button'));
	await sleep(400);
	p._errors = errors;
	return p;
}

async function openEnv(p) {
	await p.evaluate(() => {
		const chat = document.getElementById('desktop-chat');
		if (!chat?.classList.contains('gs-tab-menu-open')) document.getElementById('gs-menu-hamburger')?.click();
	});
	await sleep(200);
	await p.evaluate(() => document.querySelector('.dchat-tab[data-tab="env"]')?.click());
	await sleep(250);
	await p.evaluate(() => document.getElementById('dchat-hdri')?.scrollIntoView({ block: 'center' }));
	await sleep(100);
}

function readEnv(p) {
	return p.evaluate(() => {
		const env = GS.environment.get();
		const bg = scene.background;
		const picker = document.getElementById('dchat-color-picker');
		const nightBtn = document.querySelector('[data-hdri-preset="night"]');
		const dayBtn = document.querySelector('[data-hdri-preset="day"]');
		const root = document.getElementById('gs-2d-root');
		return {
			color: env.color,
			preset: env.hdri && env.hdri.preset,
			url: env.hdri && env.hdri.url,
			intensity: env.hdri && env.hdri.intensity,
			rotation: env.hdri && env.hdri.rotation,
			background: env.hdri && env.hdri.background,
			ambient: env.ambient,
			sun: env.sun,
			exposure: env.exposure,
			fog: env.fog,
			picker: picker && picker.value,
			pickerBg: document.getElementById('dchat-color-preview')?.style.background,
			nightPressed: nightBtn && nightBtn.getAttribute('aria-pressed'),
			dayPressed: dayBtn && dayBtn.getAttribute('aria-pressed'),
			urlField: document.getElementById('dchat-hdri-url')?.value || '',
			intensityField: document.getElementById('dchat-hdri-intensity')?.value,
			bgIsTexture: !!(bg && bg.isTexture),
			bgHex: bg && bg.isColor ? '#' + bg.getHexString() : null,
			pageColor: getComputedStyle(document.documentElement).getPropertyValue('--gs-env-color').trim(),
			flatBg: root ? getComputedStyle(root).backgroundColor : '',
			presetCount: document.querySelectorAll('[data-hdri-preset]').length
		};
	});
}

const prompts = await (await fetch(BASE + '/api/prompts')).json();
check('served prompt lists the night preset and setColor', /setColor\('#0b1530'\)/.test(prompts.systemPrompt) && /night-park/.test(prompts.systemPrompt) && /Dikhololo/.test(prompts.systemPrompt));
check('required section tells a custom prompt about GS.environment', /GS\.environment/.test(prompts.chatPromptRequired) && /night-park/.test(prompts.chatPromptRequired));

const p = await openPage();
const before = await readEnv(p);
check('starts on the default colour with no HDRI', before.color === '#5a5f68' && !before.bgIsTexture && before.presetCount === 4, before);

// Day, then night, so the screenshots show both.
await p.evaluate(async () => {
	GS.environment.setColor('#8ec5ff');
	GS.environment.setLights({ ambient: 0.6, sun: 0.8, exposure: 1 });
	await GS.environment.setHDRI('day', { intensity: 1, background: true });
	const sun = new THREE.Mesh(
		new THREE.SphereGeometry(0.35, 24, 16),
		new THREE.MeshStandardMaterial({ color: 0xffe08a, emissive: 0xffcc66, emissiveIntensity: 0.4, roughness: 0.35 })
	);
	sun.name = 'daySun';
	sun.position.set(0.4, 1.4, -2.2);
	scene.add(sun);
});
await p.waitForFunction(() => GS.environment.get().hdri && GS.environment.get().hdri.preset === 'day');
await sleep(200);
const day = await readEnv(p);
check('day preset sets a light colour, the day button, and a background texture', day.color === '#8ec5ff' && day.preset === 'day' && day.bgIsTexture && day.dayPressed === 'true' && day.picker === '#8ec5ff', day);
check('day page colour matches the Environment tab', day.pageColor.toLowerCase() === '#8ec5ff', day.pageColor);
await p.evaluate(() => document.getElementById('ui-toggle')?.click());
await sleep(200);
await p.screenshot({ path: path.join(SHOT_DIR, 'day-scene.png') });
await p.evaluate(() => document.getElementById('ui-toggle')?.click());
await sleep(200);
await openEnv(p);
await p.screenshot({ path: path.join(SHOT_DIR, 'day-environment-tab.png') });

await p.evaluate(() => {
	const i = document.getElementById('desktop-chat-input');
	i.value = 'make it night';
	i.dispatchEvent(new Event('input', { bubbles: true }));
	document.getElementById('desktop-send-button').click();
});
await p.waitForFunction(() => {
	const env = GS.environment.get();
	return env.color === '#0b1530' && env.hdri && env.hdri.preset === 'night' && scene.getObjectByName('nightCube');
}, { timeout: 20000 }).catch(() => {});
await sleep(300);
const night = await readEnv(p);
check('mocked reply set the night colour', night.color === '#0b1530' && night.picker === '#0b1530', night);
check('mocked reply loaded the night HDRI as the background', night.preset === 'night' && night.bgIsTexture && night.background === true && /dikhololo_night_1k\.hdr$/.test(night.url || ''), night);
check('Environment tab shows the night preset, URL, intensity, and rotation', night.nightPressed === 'true' && night.dayPressed === 'false' && /dikhololo_night/.test(night.urlField) && Number(night.intensityField) === 0.35 && night.rotation === 15, night);
check('night dims the default lights and exposure and adds fog', night.ambient === 0.08 && night.sun === 0.12 && night.exposure === 0.5 && night.fog && night.fog.color === '#0b1530', night);
check('flat page colour is the night colour', night.pageColor.toLowerCase() === '#0b1530', night.pageColor);

await p.evaluate(() => document.querySelector('#dchat-dim-mode [data-dim="2d"]')?.click());
await sleep(200);
const flat = await p.evaluate(() => {
	const root = document.getElementById('gs-2d-root');
	const cs = root ? getComputedStyle(root).backgroundColor : '';
	return { cs, page: getComputedStyle(document.documentElement).getPropertyValue('--gs-env-color').trim() };
});
check('2D flat page background uses the environment colour', flat.page.toLowerCase() === '#0b1530' && /rgb\(\s*11\s*,\s*21\s*,\s*48\s*\)/.test(flat.cs), flat);
await p.evaluate(() => document.querySelector('#dchat-dim-mode [data-dim="3d"]')?.click());
await sleep(150);

await p.evaluate(() => document.getElementById('ui-toggle')?.click());
await sleep(200);
await p.screenshot({ path: path.join(SHOT_DIR, 'night-scene.png') });
await p.evaluate(() => document.getElementById('ui-toggle')?.click());
await sleep(150);
await openEnv(p);
await p.screenshot({ path: path.join(SHOT_DIR, 'night-environment-tab.png') });

await p.evaluate(() => window.gsChatPanel.action('scenes:export'));
await p.waitForSelector('#export-confirm-btn', { timeout: 5000 });
await p.click('#export-confirm-btn');
const savedPath = '/tmp/saved-scene.vrscene';
let saved = null;
for (let i = 0; i < 20; i++) {
	await sleep(150);
	if (fs.existsSync(savedPath)) {
		saved = JSON.parse(fs.readFileSync(savedPath, 'utf8'));
		if (saved.environment && saved.environment.color === '#0b1530') break;
	}
}
check('save stores the colour, preset, lights, and HDRI url', saved && saved.environment.color === '#0b1530' && saved.environment.preset === 'night' && saved.environment.ambient === 0.08 && saved.environmentHdri && /dikhololo_night_1k\.hdr$/.test(saved.environmentHdri.url), saved && { environment: saved.environment, hdri: saved.environmentHdri });

await p.reload({ waitUntil: 'networkidle2' });
await p.waitForFunction(() => window.GS && window.GS.environment && window.renderer);
await sleep(300);
const cleared = await readEnv(p);
check('a fresh load is back to the default colour', cleared.color === '#5a5f68' && !cleared.bgIsTexture, cleared);
await p.evaluate(() => window.gsChatPanel.action('scenes:loadSaved'));
await p.waitForFunction(() => {
	const env = GS.environment.get();
	return env.color === '#0b1530' && env.hdri && env.hdri.preset === 'night' && scene.getObjectByName('nightCube');
}, { timeout: 20000 }).catch(() => {});
await sleep(400);
const restored = await readEnv(p);
check('reload restores the night colour, HDRI, and lights', restored.color === '#0b1530' && restored.preset === 'night' && restored.bgIsTexture && restored.picker === '#0b1530' && restored.ambient === 0.08 && restored.nightPressed === 'true', restored);

const plain = path.join(SHOT_DIR, 'plain-scene.vrscene.json');
fs.writeFileSync(plain, JSON.stringify({
	version: 1,
	name: 'Plain day box',
	codeBlocks: ["const m = new THREE.Mesh(new THREE.BoxGeometry(0.5,0.5,0.5), new THREE.MeshStandardMaterial({color:0x66aaee})); m.name='plainBox'; m.position.set(0,0.8,-2); scene.add(m);"]
}));
const input = await p.$('#scene-file-input');
await input.uploadFile(plain);
await p.waitForFunction(() => scene.getObjectByName('plainBox') && !scene.getObjectByName('nightCube'), { timeout: 15000 }).catch(() => {});
await sleep(300);
const plainEnv = await readEnv(p);
check('a scene that does not set an atmosphere resets colour, lights, and HDRI', plainEnv.color === '#5a5f68' && !plainEnv.bgIsTexture && plainEnv.ambient === 0.6 && plainEnv.sun === 0.8 && Math.abs(plainEnv.exposure - 1) < 1e-6 && !plainEnv.fog, plainEnv);

check('no page errors', p._errors.length === 0, p._errors);
await browser.close();
await new Promise((resolve) => server.close(resolve));
if (fail) {
	console.log(`${pass} passed, ${fail} failed`);
	process.exit(1);
}
console.log(`${pass} passed`);
