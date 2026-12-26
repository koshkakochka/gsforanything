// Show UI hold-and-drag (desktop mouse + phone touch).
//   BASE=https://localhost:3488 node test.mjs
import puppeteer from 'puppeteer-core';
import fs from 'fs';

const BASE = process.env.BASE || 'https://localhost:3488';
const SHOT_DIR = process.env.SHOT_DIR || '/tmp/gs-show-ui-drag-shots';
fs.mkdirSync(SHOT_DIR, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const results = [];
const ok = (n, c, e = '') => {
  results.push(`${c ? 'PASS' : 'FAIL'} ${n}${c || !e ? '' : '  — ' + (typeof e === 'string' ? e : JSON.stringify(e))}`);
  console.log(results.at(-1));
};
const near = (a, b, tol = 3) => Math.abs(a - b) <= tol;
const ANDROID = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Mobile Safari/537.36';

const browser = await puppeteer.launch({
  executablePath: '/usr/bin/google-chrome',
  headless: 'new',
  args: ['--ignore-certificate-errors', '--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader']
});

async function open({ w, h, touch = false } = {}) {
  const p = await browser.newPage();
  p._errs = [];
  p.on('pageerror', (e) => p._errs.push('pageerror ' + e.message));
  p.on('console', (m) => {
    if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) p._errs.push(m.text().slice(0, 200));
  });
  if (touch) await p.setUserAgent(ANDROID);
  await p.setViewport({ width: w, height: h, isMobile: !!touch, hasTouch: !!touch, deviceScaleFactor: touch ? 2 : 1 });
  await p.setRequestInterception(true);
  p.on('request', (req) => {
    const u = req.url();
    if (u.includes('/api/community-scenes') && req.method() === 'POST') return req.respond({ status: 503, body: 'blocked' });
    if (u.endsWith('/api/chat')) return req.respond({ status: 200, contentType: 'application/json', body: JSON.stringify({ content: [{ type: 'text', text: 'Mock reply.' }] }) });
    req.continue();
  });
  await p.goto(BASE + '/', { waitUntil: 'networkidle2' });
  await p.evaluate(() => localStorage.removeItem('gs.uiTogglePos'));
  await p.reload({ waitUntil: 'networkidle2' });
  await sleep(2000);
  p._cdp = await p.createCDPSession();
  return p;
}

const shot = (p, name) => p.screenshot({ path: `${SHOT_DIR}/${name}.png` });

const uiState = (p) => p.evaluate(() => {
  const chat = document.getElementById('desktop-chat');
  const btn = document.getElementById('ui-toggle');
  const cs = btn && getComputedStyle(btn);
  const r = btn && btn.getBoundingClientRect();
  const stored = (() => { try { return JSON.parse(localStorage.getItem('gs.uiTogglePos')); } catch { return null; } })();
  return {
    chatHidden: !!(chat && (chat.classList.contains('hidden') || getComputedStyle(chat).display === 'none')),
    chatShown: !!(chat && !chat.classList.contains('hidden') && getComputedStyle(chat).display !== 'none'),
    showShown: !!(btn && !btn.hidden && cs.display !== 'none' && r.width > 0),
    left: r ? r.left : 0,
    top: r ? r.top : 0,
    right: r ? r.right : 0,
    bottom: r ? r.bottom : 0,
    w: r ? r.width : 0,
    h: r ? r.height : 0,
    stored,
    dragging: !!(btn && btn.classList.contains('dragging')),
    scrollX: window.scrollX,
    scrollY: window.scrollY
  };
});

const camPose = (p) => p.evaluate(() => [...camera.position.toArray(), ...camera.quaternion.toArray()].map((v) => +v.toFixed(4)).join(','));

async function minimize(p) {
  await p.click('#desktop-chat-minimize');
  await sleep(250);
}

async function btnCenter(p) {
  return p.evaluate(() => {
    const r = document.getElementById('ui-toggle').getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  });
}

async function mouseHoldDrag(p, x0, y0, x1, y1, { holdMs = 220, steps = 10 } = {}) {
  await p.mouse.move(x0, y0);
  await p.mouse.down();
  await sleep(holdMs);
  for (let i = 1; i <= steps; i++) {
    const f = i / steps;
    await p.mouse.move(x0 + (x1 - x0) * f, y0 + (y1 - y0) * f);
    await sleep(16);
  }
  await p.mouse.up();
  await sleep(200);
}

async function touchHoldDrag(p, x0, y0, x1, y1, { holdMs = 220, steps = 10 } = {}) {
  const c = p._cdp;
  await c.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: x0, y: y0, id: 1 }] });
  await sleep(holdMs);
  for (let i = 1; i <= steps; i++) {
    const f = i / steps;
    await c.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x0 + (x1 - x0) * f, y: y0 + (y1 - y0) * f, id: 1 }] });
    await sleep(16);
  }
  await c.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await sleep(250);
}

async function touchTap(p, x, y) {
  await p._cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y, id: 1 }] });
  await sleep(40);
  await p._cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await sleep(250);
}

function insideViewport(s, vp, margin = 0) {
  return s.left >= margin - 1 && s.top >= margin - 1 && s.right <= vp.w - margin + 1 && s.bottom <= vp.h - margin + 1;
}

async function desktopSuite() {
  const T = '[desktop 1280x800]';
  const vp = { w: 1280, h: 800 };
  const p = await open({ w: vp.w, h: vp.h });
  await minimize(p);
  let s = await uiState(p);
  ok(`${T} minimize shows Show UI`, s.chatHidden && s.showShown, s);
  const def = { left: s.left, top: s.top };
  ok(`${T} default sits near the top-left`, def.left < 40 && def.top < 40, def);
  await shot(p, 'desktop-1-default');

  await p.click('#ui-toggle');
  await sleep(250);
  s = await uiState(p);
  ok(`${T} quick click restores the menu and hides Show UI`, s.chatShown && !s.showShown, s);

  await minimize(p);
  s = await uiState(p);
  ok(`${T} Show UI returns after minimize`, s.showShown, s);
  const cam0 = await camPose(p);
  const c0 = await btnCenter(p);
  await mouseHoldDrag(p, c0.x, c0.y, c0.x + 220, c0.y + 160);
  s = await uiState(p);
  const cam1 = await camPose(p);
  ok(`${T} hold-and-drag moves the button`, s.left > def.left + 150 && s.top > def.top + 100, { def, s });
  ok(`${T} drag keeps the grab offset`, near(s.left, def.left + 220, 8) && near(s.top, def.top + 160, 8), { def, s });
  ok(`${T} release after drag does not restore the menu`, s.chatHidden && s.showShown, s);
  ok(`${T} drag does not orbit the scene camera`, cam0 === cam1, { cam0, cam1 });
  ok(`${T} drop is saved`, s.stored && near(s.stored.left, s.left, 4) && near(s.stored.top, s.top, 4), s);
  await shot(p, 'desktop-2-dragged');
  const placed = { left: s.left, top: s.top };

  await p.click('#ui-toggle');
  await sleep(250);
  s = await uiState(p);
  ok(`${T} click after a previous drag still restores the menu`, s.chatShown && !s.showShown, s);
  await minimize(p);
  s = await uiState(p);
  ok(`${T} hide/show keeps the placed spot`, near(s.left, placed.left) && near(s.top, placed.top), { placed, s });

  const c1 = await btnCenter(p);
  await mouseHoldDrag(p, c1.x, c1.y, 4000, 4000, { steps: 14 });
  s = await uiState(p);
  ok(`${T} dragged far off-screen is clamped inside the viewport`, insideViewport(s, vp, 4) && s.chatHidden, s);

  await p.reload({ waitUntil: 'networkidle2' });
  await sleep(2000);
  p._cdp = await p.createCDPSession();
  await minimize(p);
  s = await uiState(p);
  ok(`${T} reload restores the clamped placed spot`, s.showShown && insideViewport(s, vp, 4) && s.stored, s);
  const afterReload = { left: s.left, top: s.top };

  await p.setViewport({ width: 640, height: 420 });
  await sleep(500);
  s = await uiState(p);
  ok(`${T} shrinking the window re-clamps Show UI on screen`, s.showShown && insideViewport(s, { w: 640, h: 420 }, 4), s);
  await shot(p, 'desktop-3-reclamped');
  ok(`${T} no page errors`, p._errs.length === 0, p._errs);
  void afterReload;
  await p.close();
}

async function phoneSuite() {
  const T = '[phone 390x844]';
  const vp = { w: 390, h: 844 };
  const p = await open({ w: vp.w, h: vp.h, touch: true });
  await minimize(p);
  let s = await uiState(p);
  ok(`${T} minimize shows Show UI`, s.chatHidden && s.showShown, s);
  ok(`${T} Show UI is at least 44px`, s.w >= 44 && s.h >= 44, s);
  const def = { left: s.left, top: s.top };
  await shot(p, 'phone-1-default');

  let c = await btnCenter(p);
  await touchTap(p, c.x, c.y);
  s = await uiState(p);
  ok(`${T} quick tap restores the menu`, s.chatShown && !s.showShown, s);

  await minimize(p);
  const cam0 = await camPose(p);
  c = await btnCenter(p);
  await touchHoldDrag(p, c.x, c.y, c.x + 140, c.y + 220);
  s = await uiState(p);
  const cam1 = await camPose(p);
  ok(`${T} hold-and-drag moves the button`, s.left > def.left + 80 && s.top > def.top + 140, { def, s });
  ok(`${T} drag keeps the grab offset`, near(s.left, def.left + 140, 10) && near(s.top, def.top + 220, 10), { def, s });
  ok(`${T} release after drag does not restore the menu`, s.chatHidden && s.showShown, s);
  ok(`${T} drag does not orbit the scene camera`, cam0 === cam1, { cam0, cam1 });
  ok(`${T} drag does not scroll the page`, s.scrollX === 0 && s.scrollY === 0, s);
  await shot(p, 'phone-2-dragged');
  const placed = { left: s.left, top: s.top };

  c = await btnCenter(p);
  await touchTap(p, c.x, c.y);
  s = await uiState(p);
  ok(`${T} tap after a previous drag still restores the menu`, s.chatShown && !s.showShown, s);
  await minimize(p);
  s = await uiState(p);
  ok(`${T} hide/show keeps the placed spot`, near(s.left, placed.left) && near(s.top, placed.top), { placed, s });

  c = await btnCenter(p);
  await touchHoldDrag(p, c.x, c.y, 2000, 3000, { steps: 14 });
  s = await uiState(p);
  ok(`${T} dragged far off-screen is clamped inside the viewport`, insideViewport(s, vp, 4) && s.chatHidden, s);

  await p.reload({ waitUntil: 'networkidle2' });
  await sleep(2000);
  p._cdp = await p.createCDPSession();
  await minimize(p);
  s = await uiState(p);
  ok(`${T} reload restores the placed spot`, s.showShown && insideViewport(s, vp, 4) && s.stored, s);

  await p.setViewport({ width: 844, height: 390, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
  await sleep(500);
  s = await uiState(p);
  ok(`${T} orientation change re-clamps Show UI on screen`, s.showShown && insideViewport(s, { w: 844, h: 390 }, 4), s);
  await shot(p, 'phone-3-landscape');
  ok(`${T} no page errors`, p._errs.length === 0, p._errs);
  await p.close();
}

try {
  await desktopSuite();
  await phoneSuite();
} finally {
  await browser.close();
}

const failed = results.filter((r) => r.startsWith('FAIL'));
console.log(`\n${results.length - failed.length}/${results.length} passed`);
if (failed.length) process.exit(1);
