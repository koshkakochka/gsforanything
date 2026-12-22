// Desktop viewport UI (site-source/desktopUi.js): the overlay sits above the
// WebGL canvas, widgets take clicks, the chat can be open or minimized, and
// scene reset / new code removes what the block created.
//   node test-harness/desktop-ui/test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

function loadPuppeteer() {
	const bundled = '/tmp/pw-agent/node_modules/puppeteer-core/package.json';
	if (fs.existsSync(bundled)) return createRequire(bundled)('puppeteer-core');
	return createRequire(import.meta.url)('puppeteer-core');
}
const puppeteer = loadPuppeteer();
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../site-source');

function contentType(file) {
	const ext = path.extname(file);
	if (ext === '.js' || ext === '.mjs') return 'text/javascript; charset=utf-8';
	if (ext === '.html') return 'text/html; charset=utf-8';
	if (ext === '.json') return 'application/json; charset=utf-8';
	return 'application/octet-stream';
}

async function listen() {
	const server = http.createServer((req, res) => {
		const url = new URL(req.url || '/', 'http://127.0.0.1');
		if (url.pathname.startsWith('/api/')) {
			res.writeHead(200, { 'content-type': 'application/json' });
			const body = url.pathname === '/api/backends'
				? { backends: { claude: { label: 'Claude', provider: 'claude', available: true } }, default: 'claude' }
				: url.pathname === '/api/prompts'
					? { systemPrompt: 's', fixCodePrompt: 'f', themePrompt: 't', chatPromptRequired: 'c', maxCustomPromptChars: 40000 }
					: { scenes: [], themes: [] };
			res.end(JSON.stringify(body));
			return;
		}
		const rel = decodeURIComponent(url.pathname === '/' ? '/index.html' : url.pathname);
		const file = path.normalize(path.join(root, rel));
		if (!file.startsWith(root) || !fs.existsSync(file) || !fs.statSync(file).isFile()) {
			res.writeHead(404); res.end('not found'); return;
		}
		res.writeHead(200, { 'content-type': contentType(file) });
		fs.createReadStream(file).pipe(res);
	});
	await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
	return { server, base: `http://127.0.0.1:${server.address().port}` };
}

test('prompts tell the model to use core.ui', () => {
	const server = fs.readFileSync(path.join(root, 'server.js'), 'utf8');
	const prompts = fs.readFileSync(path.resolve(root, '../worker/prompts.js'), 'utf8');
	const skill = fs.readFileSync(path.resolve(root, '../skills/gsforanything/SKILL.md'), 'utf8');
	for (const [name, text] of [['server.js', server], ['prompts.js', prompts]]) {
		assert.ok(text.includes('core.ui.dialogue'), name);
		assert.ok(text.includes('core.ui.hud'), name);
		assert.ok(text.includes('core.ui.panel'), name);
		assert.ok(text.includes('core.ui.thumbstick'), name);
		assert.ok(text.includes('384 CSS px'), name);
		assert.ok(text.includes('Screen UI uses'), name);
	}
	assert.match(skill, /core\.ui\.dialogue/);
	assert.match(skill, /core\.ui\.thumbstick/);
	assert.match(skill, /384 CSS px/);
	assert.match(skill, /Do not append a `position:fixed` div/);
});

test('desktop overlay stays visible, clickable, and clears with the scene', { timeout: 120000 }, async () => {
	const { server, base } = await listen();
	const browser = await puppeteer.launch({
		executablePath: process.env.CHROME || '/usr/bin/google-chrome',
		headless: 'new',
		args: ['--no-sandbox', '--disable-dev-shm-usage', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
	});
	const errors = [];
	try {
		const page = await browser.newPage();
		page.on('pageerror', (err) => errors.push(err.message));
		await page.setViewport({ width: 1400, height: 900 });
		await page.goto(base + '/', { waitUntil: 'domcontentloaded', timeout: 90000 });
		await page.waitForFunction(() => window.core && window.core.ui && window.gsSessionCode, { timeout: 30000 });

		const layer = await page.evaluate(() => {
			const root = document.getElementById('gs-desktop-ui');
			const canvas = document.querySelector('#app > canvas');
			const chat = document.getElementById('desktop-chat');
			const rs = getComputedStyle(root);
			return {
				root: !!root,
				inChat: !!root.closest('#desktop-chat'),
				pe: rs.pointerEvents,
				z: rs.zIndex,
				canvasZ: getComputedStyle(canvas).zIndex,
				chatHidden: chat.classList.contains('hidden'),
			};
		});
		assert.equal(layer.root, true);
		assert.equal(layer.inChat, false);
		assert.equal(layer.pe, 'none');
		assert.equal(layer.z, '980');
		assert.equal(layer.chatHidden, false);
		assert.ok(Number(layer.z) > (layer.canvasZ === 'auto' ? 0 : Number(layer.canvasZ)));

		await page.evaluate(() => {
			window.__clicks = 0;
			core.ui.hud({
				id: 'vis-hud',
				items: [{ id: 'hp', label: 'HP', value: 20 }, { id: 'gold', label: 'Gold', value: 5 }],
			});
			core.ui.panel({
				id: 'act-panel',
				title: 'Actions',
				position: 'top-right',
				text: 'Ready',
				buttons: [{
					id: 'go',
					label: 'Go',
					onClick() {
						window.__clicks += 1;
						document.querySelector('#act-panel .gs-ui-panel-body').textContent = 'Clicked';
					},
				}],
			});
		});

		async function hudHit() {
			return page.evaluate(() => {
				const hud = document.getElementById('vis-hud');
				const chat = document.getElementById('desktop-chat');
				const rect = hud.getBoundingClientRect();
				const hit = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
				const canvasHit = document.elementFromPoint(80, 820);
				return {
					hidden: chat.classList.contains('hidden'),
					w: rect.width,
					h: rect.height,
					onUi: !!hit && !!hit.closest('#gs-desktop-ui'),
					pe: getComputedStyle(hud).pointerEvents,
					canvas: canvasHit && (canvasHit.tagName === 'CANVAS' || !!canvasHit.closest('#app > canvas, canvas')),
					parent: hud.parentElement && hud.parentElement.id,
				};
			});
		}

		const open = await hudHit();
		assert.equal(open.hidden, false);
		assert.ok(open.w > 40 && open.h > 16, JSON.stringify(open));
		assert.equal(open.onUi, true);
		assert.equal(open.pe, 'auto');
		assert.equal(open.parent, 'gs-desktop-ui');
		assert.equal(open.canvas, true);

		const sticks = await page.evaluate(() => {
			const left = core.ui.thumbstick({ id: 'ui-stick-left', side: 'left', label: 'Move' });
			const right = core.ui.thumbstick({ id: 'ui-stick-right', side: 'right', label: 'Look' });
			window.__uiSticks = [left, right];
			const box = (id) => {
				const el = document.getElementById(id);
				const r = el.getBoundingClientRect();
				return { w: r.width, h: r.height, l: r.left, t: r.top, r: r.right, b: r.bottom };
			};
			const chat = document.getElementById('desktop-chat').getBoundingClientRect();
			return {
				left: box('ui-stick-left'),
				right: box('ui-stick-right'),
				value: left.value(),
				chat: { l: chat.left, t: chat.top, r: chat.right, b: chat.bottom },
				vw: innerWidth,
				vh: innerHeight,
				api: typeof right.value,
			};
		});
		assert.ok(sticks.left.w >= 300 && sticks.left.w <= 384, JSON.stringify(sticks.left));
		assert.ok(Math.abs(sticks.left.w - sticks.left.h) < 1);
		assert.ok(sticks.left.l >= 0 && sticks.left.r <= sticks.vw && sticks.left.b <= sticks.vh);
		assert.ok(sticks.right.l >= 0 && sticks.right.r <= sticks.vw && sticks.right.b <= sticks.vh);
		assert.ok(sticks.left.r <= sticks.right.l);
		const overlap = (a, c) => a.l < c.r && a.r > c.l && a.t < c.b && a.b > c.t;
		assert.equal(overlap(sticks.left, sticks.chat), false, JSON.stringify(sticks));
		assert.equal(overlap(sticks.right, sticks.chat), false, JSON.stringify(sticks));
		assert.deepEqual(sticks.value, { x: 0, y: 0 });
		await page.evaluate(() => { for (const s of window.__uiSticks || []) s.remove(); });

		await page.evaluate(() => document.getElementById('desktop-chat-minimize').click());
		await page.waitForFunction(() => document.getElementById('desktop-chat').classList.contains('hidden'));
		const minimized = await hudHit();
		assert.equal(minimized.hidden, true);
		assert.equal(minimized.onUi, true, 'HUD must stay on screen while the chat is minimized');
		assert.equal(minimized.canvas, true, 'empty overlay space must still reach the canvas');

		await page.evaluate(() => document.getElementById('ui-toggle').click());
		await page.waitForFunction(() => !document.getElementById('desktop-chat').classList.contains('hidden'));

		const clicked = await page.evaluate(() => {
			const btn = document.querySelector('#act-panel .gs-ui-btn');
			const rect = btn.getBoundingClientRect();
			const hit = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
			btn.click();
			return {
				hit: hit && (hit === btn || btn.contains(hit)),
				clicks: window.__clicks,
				text: document.querySelector('#act-panel .gs-ui-panel-body').textContent,
			};
		});
		assert.equal(clicked.hit, true);
		assert.equal(clicked.clicks, 1);
		assert.equal(clicked.text, 'Clicked');

		await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'no-preference' }]);
		const typed = await page.evaluate(async () => {
			const line = 'The north road is watched tonight.';
			const dlg = core.ui.dialogue({
				id: 'mira',
				start: 'greet',
				nodes: {
					greet: {
						speaker: 'Mira', tag: 'Merchant', portrait: 'M',
						text: line,
						choices: [
							{ label: 'I will go', next: 'go', set: { quest: 'north' } },
							{ label: 'Not now', close: true },
						],
					},
					go: { speaker: 'Mira', portrait: 'M', text: 'Take this lantern.', next: null },
				},
			}, { flags: (window.__flags = {}) });
			const textEl = document.querySelector('#mira .gs-ui-dlg-text');
			const early = textEl.textContent.length;
			document.querySelector('#mira .gs-ui-dlg-text').click();
			await new Promise((r) => setTimeout(r, 30));
			const choice = [...document.querySelectorAll('#mira .gs-ui-choice')].find((b) => b.textContent.includes('I will go'));
			const choiceRect = choice.getBoundingClientRect();
			const choiceHit = document.elementFromPoint(choiceRect.left + 8, choiceRect.top + 8);
			choice.click();
			document.querySelector('#mira .gs-ui-dlg-text').click();
			await new Promise((r) => setTimeout(r, 30));
			return {
				early,
				full: line.length,
				after: textEl.textContent,
				speaker: document.querySelector('#mira .gs-ui-speaker').textContent,
				portrait: document.querySelector('#mira .gs-ui-portrait').textContent,
				choiceHit: !!(choiceHit && choiceHit.closest('.gs-ui-choice')),
				flag: window.__flags.quest,
				node: dlg.nodeId,
			};
		});
		assert.ok(typed.early < typed.full, `typewriter should start incomplete, was ${typed.early}/${typed.full}`);
		assert.equal(typed.speaker, 'Mira');
		assert.equal(typed.portrait, 'M');
		assert.equal(typed.choiceHit, true);
		assert.equal(typed.flag, 'north');
		assert.equal(typed.node, 'go');
		assert.match(typed.after, /lantern/);

		await page.evaluate(() => document.querySelector('#mira .gs-ui-continue').click());
		const closed = await page.evaluate(() => document.getElementById('mira').hidden);
		assert.equal(closed, true);

		const adhoc = await page.evaluate(async () => {
			const el = document.createElement('div');
			el.id = 'adhoc-box';
			el.textContent = 'Ad hoc';
			el.style.cssText = 'position:fixed;top:220px;left:640px;padding:10px 14px;background:#9a3412;color:#fff;';
			document.body.appendChild(el);
			await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
			const rect = el.getBoundingClientRect();
			const hit = document.elementFromPoint(rect.left + 6, rect.top + 6);
			return { parent: el.parentElement && el.parentElement.id, w: rect.width, onUi: !!(hit && hit.closest('#adhoc-box')) };
		});
		assert.equal(adhoc.parent, 'gs-desktop-ui');
		assert.ok(adhoc.w > 20);
		assert.equal(adhoc.onUi, true);

		await page.evaluate(() => core.ui.clear());
		await page.evaluate(async () => {
			await window.gsSessionCode.add("core.ui.hud({ id: 'cleanup-hud', items: [{ id: 'hp', label: 'HP', value: 1 }] });");
		});
		await page.waitForSelector('#cleanup-hud');
		await page.evaluate(() => {
			const ed = document.getElementById('dchat-code-editor');
			ed.value = '';
			ed.dispatchEvent(new Event('input', { bubbles: true }));
			document.getElementById('dchat-code-reset').click();
		});
		await page.waitForFunction(() => !document.getElementById('cleanup-hud'));
		const afterReset = await page.evaluate(() => document.querySelectorAll('#gs-desktop-ui .gs-ui-widget').length);
		assert.equal(afterReset, 0);

		await page.evaluate(async () => {
			await window.gsSessionCode.add("core.ui.panel({ id: 'hot-panel', title: 'Hot', text: 'before' });");
		});
		await page.waitForSelector('#hot-panel');
		await page.evaluate(() => {
			const ed = document.getElementById('dchat-code-editor');
			ed.value = "// --- block 0 ---\ncore.ui.banner({ id: 'hot-toast', text: 'after' });";
			ed.dispatchEvent(new Event('input', { bubbles: true }));
			document.getElementById('dchat-code-apply').click();
		});
		await page.waitForSelector('#hot-toast');
		const swapped = await page.evaluate(() => ({
			panel: !!document.getElementById('hot-panel'),
			toast: document.getElementById('hot-toast')?.textContent || '',
		}));
		assert.equal(swapped.panel, false);
		assert.match(swapped.toast, /after/);
		assert.deepEqual(errors, []);
	} finally {
		await browser.close();
		await new Promise((resolve) => server.close(resolve));
	}
});
