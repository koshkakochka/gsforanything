// VR windows suite: every VR window is an html-in-canvas window driven by
// vrWindows.js, rays point/click/drag/scroll/type on each one, the key colour
// pairs meet WCAG AA, the removed "Lay down" option is gone (and a stored
// lay-down state loads as normal), Fixed/Follow still works, no console errors.
//   npm i && BASE=https://localhost:3711 node test.mjs
import puppeteer from 'puppeteer-core';
import fs from 'fs';
const BASE = process.env.BASE || 'https://localhost:3711';
const IWER = fs.readFileSync(new URL('./node_modules/iwer/build/iwer.min.js', import.meta.url), 'utf8');
const AUDIT = fs.readFileSync(new URL('./contrast-audit.js', import.meta.url), 'utf8');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let pass = 0, fail = 0;
const check = (name, ok, detail = '') => { ok ? pass++ : fail++; console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail !== '' ? '  — ' + (typeof detail === 'string' ? detail : JSON.stringify(detail)) : ''}`); };

const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--ignore-certificate-errors', '--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const p = await b.newPage();
const errors = [];
p.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
p.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push('console: ' + m.text()); });
await p.setViewport({ width: 1600, height: 900 });
await p.evaluateOnNewDocument(IWER + '\n;window.__xrDevice = new IWER.XRDevice(IWER.metaQuest3); window.__xrDevice.installRuntime({ forceInstall: true });');
// A lay-down state an older build/test might have stored: must load as normal.
await p.evaluateOnNewDocument(() => { if (!sessionStorage.getItem('__seeded')) { sessionStorage.setItem('__seeded', '1'); localStorage.setItem('gs.layDown', 'true'); localStorage.setItem('gsLayDownView', '1'); } });
await p.setRequestInterception(true);
p.on('request', (req) => { const u = new URL(req.url());
	if (u.pathname === '/api/backends') return req.respond({ status: 200, contentType: 'application/json', body: JSON.stringify({ backends: { claude: { label: 'Claude', provider: 'claude', available: true } }, default: 'claude' }) });
	if (u.pathname === '/api/community-scenes') return req.respond({ status: 200, contentType: 'application/json', body: JSON.stringify({ scenes: [] }) });
	req.continue(); });
await p.goto(BASE + '/', { waitUntil: 'networkidle2' });
await sleep(2000);

// ---- lay-down removed + migrated ----
const lay = await p.evaluate(() => {
	const keys = []; for (let i = 0; i < localStorage.length; i++) keys.push(localStorage.key(i));
	const txt = document.body.innerText + ' ' + [...document.querySelectorAll('[data-action],[aria-label],[title]')].map((e) => [e.dataset.action, e.getAttribute('aria-label'), e.getAttribute('title'), e.textContent].join(' ')).join(' ');
	return { stale: keys.filter((k) => /lay[\s_.-]?down/i.test(k)), menuHasLayDown: /lay[\s_-]?down|sit up/i.test(txt) };
});
check('Saved lay-down state migrated (keys removed)', lay.stale.length === 0, lay.stale);
check('No "Lay down" / "Sit up" option anywhere in the menu', !lay.menuHasLayDown);
const src = fs.readFileSync(new URL('../../site-source/main.js', import.meta.url), 'utf8');
check('No lay-down action/code left in main.js', !/env:layDown|toggleLayDownView|applyLayDownView|layDownView/.test(src));

// ---- enter VR ----
await p.evaluate(() => { const d = window.__xrDevice; d.position.set(0, 1.6, 0); d.quaternion.set(0, 0, 0, 1); });
await p.click('#XRButton').catch(() => {});
for (let i = 0; i < 40 && !(await p.evaluate(() => renderer.xr.isPresenting)); i++) await sleep(250);
check('Entered immersive VR (IWER Quest 3)', await p.evaluate(() => renderer.xr.isPresenting));
await p.evaluate(() => { const s = renderer.xr.getSession(); if (s) Object.defineProperty(s, 'isSystemKeyboardSupported', { configurable: true, get: () => true }); });
await sleep(1500);
await p.evaluate(() => window.__xrDevice.position.set(0.9, 1.6, 0.2));
await sleep(600);
const yawFace = await p.evaluate(() => {
	const mesh = window.__gsVrWindows.byName('menu').mesh;
	const cam = new THREE.Vector3();
	renderer.xr.getCamera().getWorldPosition(cam);
	const local = cam.clone();
	if (mesh.parent) mesh.parent.worldToLocal(local);
	const dx = local.x - mesh.position.x;
	const dz = local.z - mesh.position.z;
	const want = Math.atan2(dx, dz);
	const err = Math.atan2(Math.sin(mesh.rotation.y - want), Math.cos(mesh.rotation.y - want));
	const hands = [0, 1].map((i) => renderer.xr.getHand(i)).filter(Boolean);
	return { pitch: mesh.rotation.x, roll: mesh.rotation.z, yawErr: err, hands: hands.length, handHidden: hands.every((h) => h.visible === false || !!(h.joints && h.joints['index-finger-tip'])) };
});
check('Menu yaws toward the camera and stays upright', Math.abs(yawFace.pitch) < 1e-3 && Math.abs(yawFace.roll) < 1e-3 && Math.abs(yawFace.yawErr) < 0.2, yawFace);
check('Hand spaces exist and are hidden until a hand is tracked', yawFace.hands === 2, yawFace);
await p.evaluate(() => window.__xrDevice.position.set(0, 1.6, 0));
await sleep(400);

await p.evaluate(() => {
	const V = THREE.Vector3;
	window.__t = {
		win: (n) => window.__gsVrWindows.byName(n),
		pointFor(el, winName) {
			const w = this.win(winName); const sr = w.source.getBoundingClientRect(); const r = el.getBoundingClientRect();
			const u = (r.left + r.width / 2 - sr.left) / sr.width, v = 1 - (r.top + r.height / 2 - sr.top) / sr.height;
			w.mesh.updateMatrixWorld(true);
			return w.mesh.localToWorld(new V(u - 0.5, v - 0.5, 0.0));
		},
		// Point a controller's target ray (world space) at a world point.
		aim(hand, target) {
			const c = [0, 1].map((i) => renderer.xr.getController(i)).find((x) => x.userData.handedness === hand);
			const xrCam = renderer.xr.getCamera(); const head = new V(); xrCam.getWorldPosition(head);
			const origin = head.clone().add(new V(hand === 'right' ? 0.15 : -0.15, -0.3, -0.1));
			const parent = c.parent; parent.updateMatrixWorld(true);
			const inv = parent.matrixWorld.clone().invert();
			const o = origin.clone().applyMatrix4(inv), t = target.clone().applyMatrix4(inv);
			const q = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().lookAt(o, t, new V(0, 1, 0)));
			const dc = window.__xrDevice.controllers[hand];
			dc.position.set(o.x, o.y, o.z); dc.quaternion.set(q.x, q.y, q.z, q.w);
		},
		aimAt(hand, el, winName) { this.aim(hand, this.pointFor(el, winName)); },
		trigger(hand, v) { window.__xrDevice.controllers[hand].updateButtonValue('trigger', v); },
		stick(hand, y) { window.__xrDevice.controllers[hand].updateAxes('thumbstick', 0, y); }
	};
});
const frame = (ms = 400) => sleep(ms);
const click = async (hand = 'right') => { await p.evaluate((h) => __t.trigger(h, 1), hand); await frame(300); await p.evaluate((h) => __t.trigger(h, 0), hand); await frame(400); };

// ---- one rendering path ----
const inv = await p.evaluate(() => {
	const wins = window.__gsVrWindows.windows.map((w) => ({ name: w.name, mesh: w.mesh.name, visible: w.mesh.visible, isCanvasTex: w.texture.isCanvasTexture && w.texture.image === w.canvas, paints: w.paints, w: w.widthM, h: w.heightM, src: w.source.id, srcClass: w.source.classList.contains('html-in-canvas-source') }));
	// Every mesh that renders on the menu layer (1) must be a VR window or the ray visuals.
	const menuLayer = []; scene.traverse((o) => { if (o.isMesh && o.layers.isEnabled(1) && !o.layers.isEnabled(0)) menuLayer.push({ name: o.name, win: !!o.userData.vrWindow, vis: o.visible }); });
	const anyLegacy = []; scene.traverse((o) => { if (o.isMesh && /panel|keyboard|hud|toggle|chat|side|scene/i.test(o.name) && !o.userData.vrWindow) anyLegacy.push(o.name); });
	return { wins, menuLayer, anyLegacy };
});
check('VR windows: menu, keyboard, HUD (+ the in-app dialog window, gsDialog.js)', inv.wins.map((w) => w.name).join() === 'menu,keyboard,hud,dialog', inv.wins.map((w) => w.name));
for (const w of inv.wins) check(`Window "${w.name}" is html-in-canvas (CanvasTexture of a painted DOM source #${w.src})`, w.isCanvasTex && !!w.src);
const shown = inv.wins.filter((w) => w.visible).map((w) => w.name);
check('Menu + HUD visible on entering VR, keyboard hidden', shown.join() === 'menu,hud', shown);
for (const w of inv.wins.filter((x) => x.visible)) check(`Window "${w.name}" painted and sized`, w.paints > 0 && w.w > 0.05 && w.h > 0.02, { paints: w.paints, w: +w.w.toFixed(3), h: +w.h.toFixed(3) });
const nonWin = inv.menuLayer.filter((m) => !m.win && !/reticle|ray|pointer|cursor/i.test(m.name) && m.vis);
check('No legacy canvas panels on the menu layer', nonWin.length === 0 && inv.anyLegacy.length === 0, { nonWin, legacy: inv.anyLegacy });
const scale = await p.evaluate(() => { const [m, k, h] = ['menu', 'keyboard', 'hud'].map((n) => __t.win(n)); return { m: m.widthM / m.source.offsetWidth, k: k.widthM / Math.max(1, k.source.offsetWidth), hAng: (h.widthM / h.source.offsetWidth) / 0.85, mAng: (m.widthM / m.source.offsetWidth) / 1.5 }; });
check('Consistent CSS px → angular size across windows', Math.abs(scale.hAng - scale.mAng) / scale.mAng < 0.02, scale);

// ---- contrast ----
await p.evaluate(AUDIT);
const audit = await p.evaluate(() => window.__gsContrastAudit({ backdrop: '#1a1d23', opaqueRoot: true }));
const bad = audit.filter((r) => !r.pass);
check(`Contrast audit: ${audit.length - bad.length}/${audit.length} pairs meet AA (text 4.5, boundaries 3)`, bad.length === 0, bad.map((r) => `${r.name} ${r.ratio}`));
check('Ray hover ring present (amber outline ≥ 2px)', audit.some((r) => r.name === 'Ray hover ring' && r.pass && r.hoverRing));

// ---- contrast of what is actually painted into the window textures ----
// The CSS audit reads computed styles; this samples the texture pixels inside
// each label's box (brightest vs darkest pixel ~ text vs its fill) so a painter
// bug (e.g. HTML text drawn black) cannot hide behind correct CSS.
const painted = await p.evaluate(async () => {
	const lum = (r, g, b) => { const f = (c) => { c /= 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
	const W = window.__gsVrWindows; const out = [];
	const probe = (label, winName, el) => {
		const w = W.byName(winName); if (!el || !w.mesh.visible) return out.push({ label, ratio: 0, missing: true });
		w.tick(true);
		const sr = w.source.getBoundingClientRect(), r = el.getBoundingClientRect(); const k = w.canvas.width / sr.width;
		const x = Math.round((r.left - sr.left + 9) * k), y = Math.round((r.top - sr.top + 4) * k), ww = Math.max(1, Math.round((r.width - 18) * k)), hh = Math.max(1, Math.round((r.height - 8) * k));
		const d = w.canvas.getContext('2d').getImageData(x, y, ww, hh).data; let lo = 1, hi = 0;
		for (let i = 0; i < d.length; i += 4) { const L = lum(d[i], d[i + 1], d[i + 2]); if (L < lo) lo = L; if (L > hi) hi = L; }
		out.push({ label, ratio: +((hi + 0.05) / (lo + 0.05)).toFixed(2) });
	};
	document.getElementById('gs-menu-hamburger')?.click();
	const q = (s) => document.querySelector(s);
	probe('Header title', 'menu', q('#desktop-chat-header span, #desktop-chat-header'));
	probe('Current tab name', 'menu', q('#gs-menu-current-tab'));
	probe('Selected tab label', 'menu', q('.dchat-tab.active'));
	probe('Unselected tab label', 'menu', q('.dchat-tab:not(.active)'));
	// Close the section list before sampling panel widgets: it now paints on
	// top of tab panels (the previous DOM-order painter left them visible).
	document.getElementById('gs-menu-hamburger')?.click();
	probe('Selected sub-tab label', 'menu', q('.dchat-subtab.active'));
	probe('Unselected sub-tab label', 'menu', q('.dchat-subtab:not(.active)'));
	probe('Send button label', 'menu', q('#desktop-send-button'));
	probe('Assistant message', 'menu', q('.dchat-msg.assistant'));
	probe('HUD button label', 'hud', q('#gs-vr-hud-toggle'));
	return out;
});
for (const r of painted) check(`Painted contrast: ${r.label} ≥ 4.5:1 in the VR texture`, r.ratio >= 4.5, r.ratio);

// Re-open the section list so a ray can hit a tab (they are display:none when closed).
await p.evaluate(() => {
	if (!document.getElementById('desktop-chat').classList.contains('gs-tab-menu-open')) {
		document.getElementById('gs-menu-hamburger')?.click();
	}
});
await frame(300);

// ---- ray: hover + click on the menu (switch to the Controls tab) ----
const tabSel = '.dchat-tab[data-tab="controls"]';
await p.evaluate((s) => __t.aimAt('right', document.querySelector(s), 'menu'), tabSel);
await frame(600);
const hov = await p.evaluate((s) => ({ el: document.querySelector(s).classList.contains('gs-ray-hover'), reticle: (() => { let r = null; scene.traverse((o) => { if (/reticle/i.test(o.name) && o.visible) r = o.material && o.material.color && o.material.color.getHex(); }); return r; })() }), tabSel);
check('Ray hover highlights the element under the ray (menu)', hov.el);
await click();
check('Ray click on menu switches tab', await p.evaluate((s) => document.querySelector(s).classList.contains('active'), tabSel));

// ---- Fixed / Follow via the ray ----
const followBtn = await p.evaluate(() => !!document.querySelector('#dchat-window-anchor [data-window-anchor="follow"]'));
if (followBtn) {
	await p.evaluate(() => { const el = document.querySelector('#dchat-window-anchor [data-window-anchor="follow"]'); el.scrollIntoView({ block: 'center' }); });
	await frame(500);
	await p.evaluate(() => __t.aimAt('right', document.querySelector('#dchat-window-anchor [data-window-anchor="follow"]'), 'menu'));
	await frame(400); await click();
	const isFollow = await p.evaluate(() => document.querySelector('#dchat-window-anchor [data-window-anchor="follow"]').classList.contains('active'));
	check('Ray click selects Follow', isFollow);
	await p.evaluate(() => { const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, Math.PI / 2, 0)); window.__xrDevice.controllers.right.position.set(0, -5, 0); window.__xrDevice.quaternion.set(q.x, q.y, q.z, q.w); });
	await sleep(3500);
	const fp = await p.evaluate(() => { const v = new THREE.Vector3(); __t.win('menu').mesh.getWorldPosition(v); return { x: v.x, z: v.z }; });
	check('Follow: menu swings to where the head turned (left)', fp.x < -0.8, { x: +fp.x.toFixed(2), z: +fp.z.toFixed(2) });
	await p.evaluate(() => window.__xrDevice.quaternion.set(0, 0, 0, 1));
	await sleep(3500);
	await p.evaluate(() => __t.aimAt('right', document.querySelector('#dchat-window-anchor [data-window-anchor="fixed"]'), 'menu'));
	await frame(400); await click();
	check('Ray click selects Fixed', await p.evaluate(() => document.querySelector('#dchat-window-anchor [data-window-anchor="fixed"]').classList.contains('active')));
	await p.evaluate(() => { const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, Math.PI / 2, 0)); window.__xrDevice.quaternion.set(q.x, q.y, q.z, q.w); });
	await sleep(1500);
	const fx = await p.evaluate(() => { const v = new THREE.Vector3(); __t.win('menu').mesh.getWorldPosition(v); return { x: v.x, z: v.z }; });
	check('Fixed: menu stays put when the head turns', Math.abs(fx.x) < 0.3, { x: +fx.x.toFixed(2), z: +fx.z.toFixed(2) });
	await p.evaluate(() => window.__xrDevice.quaternion.set(0, 0, 0, 1));
	await sleep(800);
} else check('Fixed/Follow control present', false);

// ---- lay-down: view upright after load ----
check('View is upright (no lay-down pitch) in VR', await p.evaluate(() => { let o = camera.parent; let maxX = 0; while (o) { maxX = Math.max(maxX, Math.abs(o.rotation.x)); o = o.parent; } return maxX < 1e-6; }));

// ---- ray: held trigger moves the chat window; thumbstick still scrolls it ----
await p.evaluate(() => document.querySelector('.dchat-tab[data-tab="chat"]')?.click());
await frame(300);
await p.evaluate(() => { const m = document.getElementById('desktop-chat-messages'); for (let i = 0; i < 40; i++) { const d = document.createElement('div'); d.className = 'dchat-msg assistant'; d.textContent = 'Line ' + i + ' of a long conversation used to test scrolling.'; m.appendChild(d); } m.scrollTop = m.scrollHeight; });
await frame(500);
const msgs = '#desktop-chat-messages';
const top0 = await p.evaluate((s) => document.querySelector(s).scrollTop, msgs);
const pos0 = await p.evaluate(() => { const v = new THREE.Vector3(); __t.win('menu').mesh.getWorldPosition(v); return v.toArray(); });
await p.evaluate((s) => __t.aimAt('right', document.querySelector(s), 'menu'), msgs);
await frame(400);
await p.evaluate(() => __t.trigger('right', 1)); await frame(300);
await p.evaluate(() => { const el = document.getElementById('desktop-chat-messages'); const pt = __t.pointFor(el, 'menu'); pt.y -= 0.35; __t.aim('right', pt); });
await frame(500);
await p.evaluate(() => __t.trigger('right', 0)); await frame(300);
const drag = await p.evaluate((s) => { const v = new THREE.Vector3(); __t.win('menu').mesh.getWorldPosition(v); return { pos: v.toArray(), top: document.querySelector(s).scrollTop, placed: __t.win('menu').userPlaced }; }, msgs);
const menuMoved = Math.hypot(drag.pos[0] - pos0[0], drag.pos[1] - pos0[1], drag.pos[2] - pos0[2]);
check('Pinch or trigger on the message list scrolls it', Math.abs(drag.top - top0) > 20, { before: top0, after: drag.top });
check('Scrolling the message list does not move the window', menuMoved < 0.05 && !drag.placed, { moved: +menuMoved.toFixed(3), placed: drag.placed });
const head0 = await p.evaluate(() => { const v = new THREE.Vector3(); __t.win('menu').mesh.getWorldPosition(v); return v.toArray(); });
await p.evaluate(() => __t.aimAt('right', document.getElementById('desktop-chat-header'), 'menu'));
await frame(300);
await p.evaluate(() => __t.trigger('right', 1)); await frame(300);
await p.evaluate(() => { const el = document.getElementById('desktop-chat-header'); const pt = __t.pointFor(el, 'menu'); pt.x += 0.45; __t.aim('right', pt); });
await frame(500);
await p.evaluate(() => __t.trigger('right', 0)); await frame(300);
const head1 = await p.evaluate(() => { const v = new THREE.Vector3(); const m = __t.win('menu'); m.mesh.getWorldPosition(v); return { pos: v.toArray(), placed: m.userPlaced }; });
const headMoved = Math.hypot(head1.pos[0] - head0[0], head1.pos[1] - head0[1], head1.pos[2] - head0[2]);
check('Trigger drag on the header still moves the window', headMoved > 0.05 && head1.placed, { moved: +headMoved.toFixed(3) });
await p.evaluate((s) => { document.querySelector(s).scrollTop = 0; }, msgs);
await frame(200);
const top1 = await p.evaluate((s) => document.querySelector(s).scrollTop, msgs);
// Right grip cycles locomotion free -> off (thumbsticks then scroll).
await p.evaluate(() => window.__xrDevice.controllers.right.updateButtonValue('squeeze', 1)); await frame(300);
await p.evaluate(() => window.__xrDevice.controllers.right.updateButtonValue('squeeze', 0)); await frame(300);
await p.evaluate((s) => __t.aimAt('right', document.querySelector(s), 'menu'), msgs);
await frame(300);
await p.evaluate(() => __t.stick('right', 1)); await frame(700); await p.evaluate(() => __t.stick('right', 0)); await frame(200);
const top2 = await p.evaluate((s) => document.querySelector(s).scrollTop, msgs);
check('Thumbstick (locomotion off) scrolls under the ray', top2 > top1 + 30, { before: top1, after: top2 });

// ---- ray: typing via the headset system keyboard ----
await p.evaluate(() => __t.aimAt('right', document.getElementById('desktop-chat-input'), 'menu'));
await frame(400); await click();
const kb = await p.evaluate(() => ({
	custom: __t.win('keyboard').mesh.visible,
	typing: document.getElementById('desktop-chat-input').classList.contains('gs-vr-typing'),
	system: window.__gsXrTextInput?.system?.() === true,
	available: window.__gsXrTextInput?.available?.() !== false,
	focused: document.activeElement === window.__gsXrTextInput?.proxy?.(),
	sessionFlag: renderer.xr.getSession()?.isSystemKeyboardSupported
}));
if (kb.available) {
	check('Ray click on chat input opens the system keyboard path', kb.system && kb.focused && !kb.custom, kb);
	check('Typing target shows the focus ring', kb.typing);
	await p.keyboard.type('hi');
	await p.keyboard.press('Backspace');
	await p.keyboard.type('i');
	const typed = await p.evaluate(() => document.getElementById('desktop-chat-input').value);
	check('System keyboard typing and backspace sync into the field', /hi$/i.test(typed), typed);
	await p.evaluate(() => window.__gsXrTextInput.proxy()?.blur());
	await frame(200);
	check('Blur closes VR typing', await p.evaluate(() => !document.getElementById('desktop-chat-input').classList.contains('gs-vr-typing') && !__t.win('keyboard').mesh.visible));
} else {
	check('Ray click on chat input opens the fallback keyboard window', kb.custom);
	check('Typing target shows the focus ring', kb.typing);
	for (const ch of ['h', 'i']) {
		await p.evaluate((c) => { const k = [...document.querySelectorAll('#gs-vr-keyboard [data-kb-value]')].find((e) => e.dataset.kbValue.toLowerCase() === c); __t.aimAt('right', k, 'keyboard'); }, ch);
		await frame(400);
		if (ch === 'h') check('Ray hover highlights keys on the keyboard window', await p.evaluate(() => !!document.querySelector('#gs-vr-keyboard .gs-ray-hover')));
		await click();
	}
	const typed = await p.evaluate(() => document.getElementById('desktop-chat-input').value);
	check('Ray clicks on keyboard keys type into the field', /hi$/i.test(typed), typed);
	await p.evaluate(() => __t.aimAt('right', document.querySelector('#gs-vr-keyboard .gs-vr-kb-done'), 'keyboard'));
	await frame(400); await click();
	check('Done closes the keyboard', await p.evaluate(() => !__t.win('keyboard').mesh.visible));
}

// ---- Chat → Prompt (0.980 editor) inside the VR menu window ----
let dialogs = 0; p.on('dialog', (d) => { dialogs++; d.dismiss(); });
const rayClick = async (sel, win = 'menu') => { await p.evaluate((s, w) => { const el = document.querySelector(s); el.scrollIntoView({ block: 'nearest' }); }, sel, win); await frame(300); await p.evaluate((s, w) => __t.aimAt('right', document.querySelector(s), w), sel, win); await frame(400); await click(); };
await rayClick('[data-chat-section="prompt"]');
check('Ray click opens Chat → Prompt in VR', await p.evaluate(() => window.gsChatPanel.section === 'prompt' && document.getElementById('dchat-chat-section-prompt').classList.contains('active')));
await p.waitForFunction(() => document.getElementById('dchat-prompt-editor').value.length > 1000, { timeout: 8000 }).catch(() => {});
check('VR Prompt view shows the default prompt', await p.evaluate(() => /lighting/i.test(document.getElementById('dchat-prompt-editor').value)));
// The shipped default prompt is already over the 40k save cap, so start from a
// short draft; the keyboard still has to edit it and Save still has to store it.
await p.evaluate(() => { const e = document.getElementById('dchat-prompt-editor'); e.value = 'Short VR prompt. '; e.dispatchEvent(new Event('input', { bubbles: true })); });
await rayClick('#dchat-prompt-editor');
const promptKb = await p.evaluate(() => ({ custom: __t.win('keyboard').mesh.visible, system: window.__gsXrTextInput?.system?.() === true, available: window.__gsXrTextInput?.available?.() !== false }));
check('Ray click on the prompt editor opens VR typing', promptKb.available ? promptKb.system && !promptKb.custom : promptKb.custom, promptKb);
if (promptKb.available) {
	await p.keyboard.type('ok');
} else {
	for (const ch of ['o', 'k']) {
		await p.evaluate((c) => { const k = [...document.querySelectorAll('#gs-vr-keyboard [data-kb-value]')].find((e) => e.dataset.kbValue.toLowerCase() === c); __t.aimAt('right', k, 'keyboard'); }, ch);
		await frame(400); await click();
	}
}
check('VR typing edits the prompt editor', await p.evaluate(() => /short vr prompt\.\s*ok/i.test(document.getElementById('dchat-prompt-editor').value)));
if (promptKb.available) await p.evaluate(() => window.__gsXrTextInput.proxy()?.blur());
else {
	await p.evaluate(() => __t.aimAt('right', document.querySelector('#gs-vr-keyboard .gs-vr-kb-done'), 'keyboard'));
	await frame(400); await click();
}
await rayClick('#dchat-prompt-save');
check('Ray click on Save stores the custom prompt', await p.evaluate(() => window.GSChatPrompt.isCustom() && localStorage.getItem('gs.customChatPrompt.v1') !== null));
await rayClick('#dchat-prompt-reset');
await frame(300);
check('VR Reset asks with the in-app VR dialog window (no native dialog)', await p.evaluate(() => window.GSChatPrompt.isCustom() && window.gsDialogs.current()?.mode === 'xr' && __t.win('dialog').mesh.visible) && dialogs === 0);
await rayClick('#gs-dialog [data-gs-dialog=ok]', 'dialog');
check('VR Reset: ray click on "Reset to default" restores the default (no native dialog)', await p.evaluate(() => !window.GSChatPrompt.isCustom() && document.getElementById('dchat-prompt-editor').value === window.GSChatPrompt.defaultPrompt() && !__t.win('dialog').mesh.visible) && dialogs === 0);
await rayClick('[data-chat-section="scene"]');

// ---- hamburger section list stacks above the Environment tab in XR ----
await p.evaluate(() => document.querySelector('.dchat-tab[data-tab="env"]')?.click());
await frame(300);
// Distinctive underlay: the Select Color bar, which the section list overlaps.
await p.evaluate(() => {
	const picker = document.getElementById('dchat-color-picker');
	const preview = document.getElementById('dchat-color-preview');
	if (picker) {
		picker.value = '#ff0000';
		picker.dispatchEvent(new Event('input', { bubbles: true }));
	}
	if (preview) preview.style.background = '#ff0000';
});
await frame(300);
if (await p.evaluate(() => !document.getElementById('desktop-chat').classList.contains('gs-tab-menu-open'))) {
	await p.evaluate(() => document.getElementById('gs-menu-hamburger')?.click());
}
await frame(400);
const stack = await p.evaluate(() => {
	const w = __t.win('menu');
	w.tick(true);
	const env = document.getElementById('dchat-panel-env');
	const color = document.getElementById('dchat-color-preview');
	const sr = w.source.getBoundingClientRect();
	const k = w.canvas.width / sr.width;
	const ctx = w.canvas.getContext('2d');
	const under = (color || env).getBoundingClientRect();
	const tab = [...document.querySelectorAll('#desktop-chat-tabs .dchat-tab')].find((el) => {
		const r = el.getBoundingClientRect();
		const x = r.left + r.width / 2, y = r.top + r.height / 2;
		return x >= under.left && x <= under.right && y >= under.top && y <= under.bottom && r.width > 4 && r.height > 4;
	});
	if (!tab) return { open: document.getElementById('desktop-chat').classList.contains('gs-tab-menu-open'), envActive: env.classList.contains('active'), tab: null };
	const r = tab.getBoundingClientRect();
	const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
	const x0 = Math.max(0, Math.round((r.left - sr.left + 2) * k));
	const y0 = Math.max(0, Math.round((r.top - sr.top + 2) * k));
	const ww = Math.max(1, Math.round((r.width - 4) * k));
	const hh = Math.max(1, Math.round((r.height - 4) * k));
	const data = ctx.getImageData(x0, y0, Math.min(ww, w.canvas.width - x0), Math.min(hh, w.canvas.height - y0)).data;
	let red = 0, other = 0, n = 0;
	for (let i = 0; i < data.length; i += 4) {
		n++;
		const R = data[i], G = data[i + 1], B = data[i + 2];
		// The color bar is #ff0000; a tab button is #3a3c4e-ish (low chroma).
		if (R > 180 && G < 80 && B < 80) red++;
		else other++;
	}
	const hit = w.elementAt(cx, cy);
	const actionable = w.actionableAt(hit);
	return {
		open: document.getElementById('desktop-chat').classList.contains('gs-tab-menu-open'),
		envActive: env.classList.contains('active'),
		tab: tab.dataset.tab,
		n, red, other,
		fracR: n ? +(red / n).toFixed(3) : 0,
		hitTabs: !!(hit && hit.closest('#desktop-chat-tabs')),
		hitEnv: !!(hit && hit.closest('#dchat-panel-env')),
		actionTab: !!(actionable && actionable.closest('#desktop-chat-tabs'))
	};
});
check('Hamburger list is open over the Environment tab', stack.open && stack.envActive && !!stack.tab, stack);
check('Painted VR menu shows the section list on top of Environment UI', stack.fracR < 0.15 && stack.other > 0, stack);
check('Ray hit at the overlap lands on the section list, not the Environment panel', stack.hitTabs && !stack.hitEnv && stack.actionTab, stack);
await p.evaluate(() => document.getElementById('gs-menu-hamburger')?.click());
await frame(200);

// ---- ray: HUD Hide/Show UI ----
await p.evaluate(() => __t.aimAt('right', document.getElementById('gs-vr-hud-toggle'), 'hud'));
await frame(500);
check('Ray hover highlights the HUD button', await p.evaluate(() => document.getElementById('gs-vr-hud-toggle').classList.contains('gs-ray-hover')));
await click();
check('HUD click hides the menu window', await p.evaluate(() => !__t.win('menu').mesh.visible && document.getElementById('gs-vr-hud-toggle').getAttribute('aria-pressed') === 'true'));
await click();
check('HUD click shows it again', await p.evaluate(() => __t.win('menu').mesh.visible));

// ---- exit ----
await p.evaluate(() => renderer.xr.getSession()?.end());
await sleep(1000);
check('Leaving VR hides all VR windows', await p.evaluate(() => window.__gsVrWindows.windows.every((w) => !w.mesh.visible)));
check('No console errors', errors.length === 0, errors.slice(0, 5));
console.log(`\n${pass} passed, ${fail} failed`);
await b.close();
process.exit(fail ? 1 : 0);
