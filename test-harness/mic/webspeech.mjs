// Web Speech always-on mic. A mock SpeechRecognition stands in for Chrome/Safari.
// A second page deletes the API and must disable the controls (Firefox).
// No Whisper, no transformers.js, no audio upload.
import { spawn } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const require = createRequire('/tmp/node_modules/playwright/package.json');
const { chromium } = require('playwright');
const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '../..');
const port = 3691;
const base = `http://127.0.0.1:${port}/`;

const MOCK = `(() => {
  window.__mockRecs = [];
  class MockSpeechRecognition {
    constructor() {
      this.continuous = false;
      this.interimResults = false;
      this.lang = '';
      this.onstart = null;
      this.onresult = null;
      this.onerror = null;
      this.onend = null;
      this.starts = 0;
      this.stops = 0;
      window.__mockRecs.push(this);
    }
    start() {
      if (this._on) { const e = new Error('already'); e.name = 'InvalidStateError'; throw e; }
      this._on = true;
      this.starts++;
      queueMicrotask(() => { if (this.onstart) this.onstart(); });
    }
    stop() {
      this.stops++;
      this._on = false;
      queueMicrotask(() => { if (this.onend) this.onend(); });
    }
    emit(text, isFinal) {
      const row = [{ transcript: text }];
      row.isFinal = isFinal;
      if (this.onresult) this.onresult({ resultIndex: 0, results: [row] });
    }
    fail(error) {
      if (this.onerror) this.onerror({ error });
      this.stop();
    }
  }
  window.SpeechRecognition = MockSpeechRecognition;
  window.webkitSpeechRecognition = MockSpeechRecognition;
})();`;

const STRIP = `(() => {
  Object.defineProperty(window, 'SpeechRecognition', { configurable: true, writable: true, value: undefined });
  Object.defineProperty(window, 'webkitSpeechRecognition', { configurable: true, writable: true, value: undefined });
})();`;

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

const browser = await chromium.launch({
  executablePath: '/usr/local/bin/google-chrome',
  headless: true,
  args: ['--no-sandbox', '--disable-dev-shm-usage'],
});

async function boot(init) {
  const context = await browser.newContext();
  if (init) await context.addInitScript(init);
  const page = await context.newPage();
  const chats = [];
  const banned = [];
  page.on('request', (req) => {
    const url = req.url();
    if (url.includes('/api/chat') && req.method() === 'POST') chats.push(req.postData() || '');
    if (/whisper|huggingface|transformers@3/i.test(url)) banned.push(url);
  });
  await page.route('**/api/chat', (route) => route.fulfill({
    status: 200, contentType: 'application/json', body: JSON.stringify({ content: [{ text: 'ok' }] }),
  }));
  await page.goto(base, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForFunction(() => window.__gsMic && window.gsPerf, null, { timeout: 20000 });
  return { context, page, chats, banned };
}

try {
  const web = await boot(MOCK);
  const engine = await web.page.evaluate(() => window.gsPerf.state().voice);
  ok('engine is web-speech and logged on gsPerf', engine === 'web-speech', engine);
  await web.page.evaluate(() => document.getElementById('desktop-mic-button').click());
  await web.page.waitForFunction(() => window.__gsMic.state().micListening, null, { timeout: 3000 });
  const live = await web.page.evaluate(() => {
    const rec = window.__mockRecs[0];
    return {
      continuous: rec.continuous,
      interim: rec.interimResults,
      lang: rec.lang,
      mode: window.__gsMic.state().micMode,
      listeningClass: document.getElementById('desktop-mic-button').classList.contains('listening'),
    };
  });
  ok('always-on is continuous with interim results', live.continuous && live.interim && live.mode === 'always' && live.listeningClass, JSON.stringify(live));
  ok('language follows navigator.language', live.lang === (await web.page.evaluate(() => navigator.language || 'en-US')));
	await web.page.screenshot({ path: '/opt/cursor/artifacts/voice-listening-desktop.png' });
	await web.page.setViewportSize({ width: 390, height: 844 });
	await web.page.evaluate(() => document.documentElement.classList.add('gs-phone'));
	await web.page.screenshot({ path: '/opt/cursor/artifacts/voice-listening-phone.png' });
	await web.page.setViewportSize({ width: 1280, height: 800 });
  await web.page.evaluate(() => window.__mockRecs[0].emit('hello there', false));
  const interim = await web.page.evaluate(() => window.__gsMic.state());
  ok('interim text is shown and not sent', /Hearing/.test(interim.status) && interim.interim === 'hello there' && true);
  ok('interim did not post to chat', web.chats.length === 0, String(web.chats.length));
	await web.page.evaluate(() => window.__mockRecs[0].emit('add a red cube', true));
	await web.page.waitForTimeout(300);
	const posted = await web.page.evaluate(() => document.getElementById('desktop-chat-messages')?.innerText || '');
	ok('final transcript is sent to chat', /add a red cube/i.test(posted) || web.chats.some((c) => /add a red cube/i.test(c)), posted.slice(0, 180));
  const startsBefore = await web.page.evaluate(() => window.__mockRecs[0].starts);
  await web.page.evaluate(() => window.__mockRecs[0].fail('no-speech'));
  await web.page.waitForFunction((n0) => window.__mockRecs[0].starts > n0, startsBefore, { timeout: 3000 });
  const afterNoSpeech = await web.page.evaluate(() => window.__gsMic.state());
  ok('no-speech restarts and stays in always-on', afterNoSpeech.micMode === 'always' && afterNoSpeech.micListening, JSON.stringify(afterNoSpeech));
  await web.page.evaluate(() => window.__mockRecs[0].fail('not-allowed'));
  await web.page.waitForTimeout(400);
  const blocked = await web.page.evaluate(() => ({ ...window.__gsMic.state(), starts: window.__mockRecs[0].starts }));
  ok('not-allowed stops cleanly', blocked.micMode === 'off' && !blocked.micListening && /blocked/i.test(blocked.status), JSON.stringify(blocked));
  await web.page.waitForTimeout(800);
  const startsAfter = await web.page.evaluate(() => window.__mockRecs[0].starts);
  ok('not-allowed does not restart', startsAfter === blocked.starts, `${startsAfter} vs ${blocked.starts}`);
  ok('no Whisper or model download', web.banned.length === 0, web.banned.join(' '));
  await web.context.close();

  const fox = await boot(STRIP);
  const unsupported = await fox.page.evaluate(() => ({
    voice: window.gsPerf.state().voice,
    disabled: document.getElementById('desktop-mic-button').disabled,
    title: document.getElementById('desktop-mic-button').title,
    status: document.getElementById('gs-mic-status').textContent,
    tech: document.getElementById('gs-voice-engine').textContent,
  }));
	ok('missing API selects the Whisper fallback without downloading it', unsupported.voice === 'whisper' && unsupported.disabled === false && /Whisper/.test(unsupported.tech), JSON.stringify(unsupported));
	ok('Whisper note replaces the unsupported message', /Whisper/.test(unsupported.tech) && !/isn't supported/.test(unsupported.status), unsupported.tech);
	await fox.page.screenshot({ path: '/opt/cursor/artifacts/voice-whisper-fallback-desktop.png' });
  await fox.page.setViewportSize({ width: 390, height: 844 });
  await fox.page.evaluate(() => document.documentElement.classList.add('gs-phone'));
	await fox.page.screenshot({ path: '/opt/cursor/artifacts/voice-whisper-fallback-phone.png' });
  ok('unsupported page made no Whisper requests', fox.banned.length === 0, fox.banned.join(' '));
  await fox.context.close();
} finally {
  await browser.close();
  sim.kill();
}
console.log(`\n${n - fails}/${n} passed`);
process.exit(fails ? 1 : 0);
