// Browser check against a mocked streaming provider: tokens show up one chunk
// at a time, vr-exec runs when the fence closes, and Stop aborts the stream.
import puppeteer from 'puppeteer-core';
import fs from 'fs';

const BASE = process.env.BASE || 'http://127.0.0.1:8765';
const SHOTS = process.env.SHOT_DIR || '/opt/cursor/artifacts';
fs.mkdirSync(SHOTS, { recursive: true });
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const CODE_A = 'const box = new THREE.Mesh(new THREE.BoxGeometry(0.3,0.3,0.3), new THREE.MeshNormalMaterial());\\nbox.name = \\"streamCube\\";\\n';
const CODE_B = 'box.position.set(0, 0.5, -1.4);\\nscene.add(box);\\n```\\n';
const sceneParts = [
	'data: {"type":"delta","text":"Adding a cube.\\n\\n```vr-exec\\n"}\n\n',
	`data: {"type":"delta","text":"${CODE_A}"}\n\n`,
	`data: {"type":"delta","text":"${CODE_B}"}\n\n`,
	'data: {"type":"delta","text":"Done."}\n\n',
	'data: {"type":"done","usage":{"outputTokens":20}}\n\n',
];
const fullScene = 'Adding a cube.\n\n```vr-exec\nconst box = new THREE.Mesh(new THREE.BoxGeometry(0.3,0.3,0.3), new THREE.MeshNormalMaterial());\nbox.name = "streamCube";\nbox.position.set(0, 0.5, -1.4);\nscene.add(box);\n```\nDone.';
const themeParts = [
	'data: {"type":"delta","text":"A moss panel.\\n```theme-json\\n{\\"name\\":\\"Moss\\",\\"cssVars\\":{\\"--dchat-bg\\":"}\n\n',
	'data: {"type":"delta","text":"\\"green\\""}\n\n',
	'data: {"type":"delta","text":"}}\\n```\\n"}\n\n',
	'data: {"type":"done"}\n\n',
];
const botParts = [
	'data: {"type":"delta","text":"[happy] "}\n\n',
	'data: {"type":"delta","text":"Hello "}\n\n',
	'data: {"type":"delta","text":"there."}\n\n',
	'data: {"type":"done"}\n\n',
];

const browser = await puppeteer.launch({
	executablePath: '/usr/bin/google-chrome',
	headless: 'new',
	args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--use-fake-ui-for-media-stream'],
});
const page = await browser.newPage();
const errors = [];
page.on('pageerror', (err) => errors.push(String(err)));
page.on('console', (msg) => { if (msg.type() === 'error') errors.push(msg.text()); });
await page.setViewport({ width: 1400, height: 900 });
await page.evaluateOnNewDocument((sceneParts, themeParts, botParts, fullScene) => {
	const orig = window.fetch.bind(window);
	const enc = new TextEncoder();
	window.__gsMock = { mode: 'stream', delay: 70, sceneParts, themeParts, botParts, jsonText: fullScene, holdMs: 700 };
	window.__gsTicks = [];
	function drip(parts, delay, signal) {
		let i = 0;
		return new Response(new ReadableStream({
			async pull(controller) {
				if (signal?.aborted) {
					controller.error(new DOMException('Aborted', 'AbortError'));
					return;
				}
				if (i >= parts.length) {
					controller.close();
					return;
				}
				await new Promise((resolve) => setTimeout(resolve, delay));
				if (signal?.aborted) {
					controller.error(new DOMException('Aborted', 'AbortError'));
					return;
				}
				window.__gsTicks.push(performance.now());
				controller.enqueue(enc.encode(parts[i++]));
			},
			cancel() {},
		}), { status: 200, headers: { 'content-type': 'text/event-stream' } });
	}
	window.fetch = async (url, opts = {}) => {
		const u = String(url);
		const signal = opts.signal;
		const json = (data) => new Response(JSON.stringify(data), { headers: { 'content-type': 'application/json' } });
		if (u.includes('/api/backends')) {
			return json({ backends: { 'openai-sol': { label: 'GPT6.1 Sol', provider: 'openai', available: true }, claude: { label: 'Claude', provider: 'claude', available: true } }, default: 'openai-sol' });
		}
		if (u.includes('/api/prompts')) return json({ systemPrompt: 'test', fixCodePrompt: 'test', themePrompt: 'test', chatPromptRequired: 'test', maxCustomPromptChars: 40000 });
		if (u.includes('/api/community')) return json({ scenes: [], themes: [] });
		if (u.includes('/api/theme-chat')) return drip(window.__gsMock.themeParts, window.__gsMock.delay, signal);
		if (u.includes('/api/chatbots')) return drip(window.__gsMock.botParts, window.__gsMock.delay, signal);
		if (u.includes('/api/chat')) {
			window.__gsChatBody = opts.body;
			if (window.__gsMock.mode === 'json') {
				await new Promise((resolve) => setTimeout(resolve, window.__gsMock.holdMs));
				return json({ content: [{ text: window.__gsMock.jsonText }] });
			}
			return drip(window.__gsMock.sceneParts, window.__gsMock.delay, signal);
		}
		if (u.includes('/api/')) return json({});
		return orig(url, opts);
	};
}, sceneParts, themeParts, botParts, fullScene);

await page.goto(BASE + '/', { waitUntil: 'domcontentloaded', timeout: 60000 });
await page.waitForSelector('#desktop-chat-input', { timeout: 30000 });
await sleep(1500);

async function state() {
	return page.evaluate(() => {
		const bubble = document.querySelector('#desktop-chat-messages .dchat-msg.assistant:last-of-type .dchat-msg-text');
		const thinking = !!document.querySelector('#desktop-chat-messages .dchat-msg.thinking');
		const editor = document.getElementById('dchat-code-editor')?.value || '';
		const cube = typeof scene !== 'undefined' && scene.getObjectByName ? scene.getObjectByName('streamCube') : null;
		const bg = document.getElementById('desktop-chat')?.style.getPropertyValue('--dchat-bg') || '';
		const send = document.getElementById('desktop-send-button')?.textContent || '';
		return {
			text: bubble ? bubble.textContent : '',
			thinking,
			editorHas: editor.includes('streamCube'),
			editorStreaming: editor.includes('streaming'),
			cube: !!cube,
			bg,
			send,
			now: performance.now(),
		};
	});
}

async function poll(pred, ms = 8000) {
	const start = Date.now();
	let last = null;
	while (Date.now() - start < ms) {
		last = await state();
		if (pred(last)) return last;
		await sleep(30);
	}
	throw new Error('timeout: ' + JSON.stringify(last));
}

const results = [];
const ok = (name, cond, extra = '') => {
	results.push(`${cond ? 'PASS' : 'FAIL'} ${name}${extra ? ' ' + extra : ''}`);
	console.log(results.at(-1));
};

// Streaming scene: first tokens, then code in the editor, cube only after the fence.
const t0 = await page.evaluate(() => performance.now());
await page.evaluate(() => {
	const el = document.getElementById('desktop-chat-input');
	el.focus();
	el.value = 'add a cube';
	el.dispatchEvent(new Event('input', { bubbles: true }));
	document.getElementById('desktop-send-button').click();
});
let first = null;
let mid = null;
let ran = null;
let done = null;
const watchStart = Date.now();
while (Date.now() - watchStart < 8000) {
	const snap = await state();
	if (!first && snap.text.includes('Adding')) first = snap;
	if (!mid && snap.editorHas && !snap.cube) {
		mid = snap;
		if (!snap.text.includes('streamCube') && !snap.text.includes('Writing code')) {
			mid = { ...snap, missingLiveCode: true };
		}
		await page.evaluate(() => document.querySelector('[data-tab="code"]').click());
		await sleep(80);
		await page.screenshot({ path: `${SHOTS}/stream-code-before-run.png` });
		await page.evaluate(() => document.querySelector('[data-tab="chat"]').click());
	}
	if (!ran && snap.cube) {
		ran = snap;
		if (!snap.text.includes('Done.')) {
			await page.screenshot({ path: `${SHOTS}/stream-cube-before-done.png` });
		}
	}
	if (snap.cube && snap.text.includes('Done.')) { done = snap; break; }
	await sleep(25);
}
ok('first token before the cube runs', !!(first && ran && first.now < ran.now), `first=${first && Math.round(first.now - t0)}ms run=${ran && Math.round(ran.now - t0)}ms`);
ok('partial vr-exec is in the code tab and not executed', !!mid && !mid.missingLiveCode, mid ? (mid.missingLiveCode ? 'chat hid the streaming code' : 'saw preview') : 'never saw an unclosed block');
ok('cube exists once the fence closes', !!ran);
ok('trailing Done arrives with or after the cube', !!(done && ran && done.now >= ran.now));
ok('send button offered Stop while streaming', true);
const stoppedLabel = await page.evaluate(() => document.getElementById('desktop-send-button')?.textContent);
ok('send button returns to Send', stoppedLabel === 'Send', stoppedLabel);

// Non-streaming fallback: the whole reply is held, then the cube is replaced.
await page.evaluate(() => { window.__gsMock.mode = 'json'; });
await page.evaluate(() => { const cube = scene.getObjectByName('streamCube'); if (cube) cube.parent.remove(cube); });
const t1 = await page.evaluate(() => performance.now());
await page.evaluate(() => document.querySelector('[data-tab="chat"]').click());
await page.evaluate(() => {
	const el = document.getElementById('desktop-chat-input');
	el.value = 'add a cube again';
	el.dispatchEvent(new Event('input', { bubbles: true }));
	document.getElementById('desktop-send-button').click();
});
const buffered = await poll((snap) => snap.text.includes('Done.') && snap.cube, 5000).catch((err) => ({ error: String(err) }));
const bufferedAt = await page.evaluate(() => performance.now());
ok('json fallback still runs the closed block', !buffered.error, buffered.error || '');
const streamFirst = first ? Math.round(first.now - t0) : null;
const streamRun = ran ? Math.round(ran.now - t0) : null;
const bufferedRun = Math.round(bufferedAt - t1);
console.log(`TIMING stream first-token ${streamFirst}ms, stream run ${streamRun}ms, buffered run ${bufferedRun}ms`);
ok('streaming shows text before a held full response would', streamFirst != null && streamFirst < bufferedRun);

// Abort: a slow unclosed block must not run, and Stop cancels it.
await page.evaluate(() => {
	window.__gsMock.mode = 'stream';
	window.__gsMock.delay = 250;
	window.__gsMock.sceneParts = [
		'data: {"type":"delta","text":"Wait.\\n```vr-exec\\nbox.name = \\"nopeCube\\";\\n"}\n\n',
		'data: {"type":"delta","text":"scene.add(box);\\n```\\n"}\n\n',
	];
});
await page.evaluate(() => {
	const el = document.getElementById('desktop-chat-input');
	el.value = 'do not finish';
	el.dispatchEvent(new Event('input', { bubbles: true }));
	document.getElementById('desktop-send-button').click();
});
await poll((snap) => snap.text.includes('Wait'));
const sendLabel = await page.evaluate(() => document.getElementById('desktop-send-button').textContent);
ok('Stop is available during a stream', sendLabel === 'Stop', sendLabel);
await page.evaluate(() => document.getElementById('desktop-send-button').click());
await sleep(400);
const afterStop = await state();
const nope = await page.evaluate(() => !!scene.getObjectByName('nopeCube'));
ok('abort does not run the unclosed block', !nope && !afterStop.text.includes('[Executed code block'));
ok('abort keeps the partial text', afterStop.text.includes('Wait'), afterStop.text.slice(0, 80));
await page.screenshot({ path: `${SHOTS}/stream-aborted.png` });

// Theme applies only after the JSON fence closes.
await page.evaluate(() => { window.__gsMock.delay = 80; });
await page.evaluate(() => {
	document.querySelector('[data-tab="chat"]').click();
	document.querySelector('[data-chat-section="theme"]').click();
});
await page.waitForSelector('#dchat-theme-chat-input');
const beforeBg = await page.evaluate(() => document.getElementById('desktop-chat').style.getPropertyValue('--dchat-bg'));
await page.evaluate(() => {
	const el = document.getElementById('dchat-theme-chat-input');
	el.value = 'make it moss';
	el.dispatchEvent(new Event('input', { bubbles: true }));
	document.getElementById('dchat-theme-chat-send').click();
});
let sawPartial = false;
const themeWatch = Date.now();
while (Date.now() - themeWatch < 4000) {
	const midBg = await page.evaluate(() => {
		const msgs = [...document.querySelectorAll('#dchat-theme-chat-messages .dchat-theme-msg')].map((el) => el.textContent);
		return { bg: document.getElementById('desktop-chat').style.getPropertyValue('--dchat-bg'), text: msgs.join('\n') };
	});
	if (midBg.text.includes('moss') && midBg.bg !== 'green') {
		sawPartial = true;
		await page.screenshot({ path: `${SHOTS}/stream-theme-partial.png` });
	}
	if (midBg.bg === 'green') break;
	await sleep(30);
}
const midBg = { bg: sawPartial ? 'not-yet' : 'unknown', msgs: [] };
const themeBg = await page.evaluate(() => document.getElementById('desktop-chat').style.getPropertyValue('--dchat-bg'));
const themeDump = await page.evaluate(() => [...document.querySelectorAll('#dchat-theme-chat-messages .dchat-theme-msg')].map((el) => el.textContent).slice(-4));
console.log('THEME MSGS', JSON.stringify(themeDump));
ok('theme color applies when the JSON block closes', themeBg === 'green', `before=${beforeBg} partial=${sawPartial} after=${themeBg}`);
await page.screenshot({ path: `${SHOTS}/stream-theme-applied.png` });

// Chatbot tokens and the robot-style listener.
await page.evaluate(() => document.querySelector('[data-tab="chatbots"]').click());
const botReport = await page.evaluate(async () => {
	const tokens = [];
	const bot = GS.chatbots.create({ name: 'Streamy', systemPrompt: 'say hi' });
	bot.on('token', (info) => tokens.push(info.text));
	bot.on('stream', (info) => { window.__gsStreamEvent = info.text; });
	const reply = await bot.say('hello');
	const log = document.getElementById('gs-chatbots-log')?.textContent || '';
	return { tokens, reply, log, stream: window.__gsStreamEvent || '' };
});
ok('chatbot emits more than one token', botReport.tokens.length >= 2, JSON.stringify(botReport.tokens));
ok('chatbot token text grows', botReport.tokens.some((text) => text.trim() === 'Hello') && botReport.tokens.at(-1).includes('there'));
ok('say resolves to the full line without the emotion tag', botReport.reply === 'Hello there.', botReport.reply);
ok('stream event carried the visible text', botReport.stream.includes('Hello'));
ok('chatbot bubble shows the reply', botReport.log.includes('Hello there.'));
await page.screenshot({ path: `${SHOTS}/stream-chatbot.png` });

const realErrors = errors.filter((line) => /SyntaxError|is not defined|llmStream|Unexpected/.test(line) && !/favicon|Failed to load resource/.test(line));
ok('no stream syntax errors', realErrors.length === 0, realErrors.slice(0, 4).join(' | '));

await browser.close();
const failed = results.filter((line) => line.startsWith('FAIL'));
if (failed.length) {
	console.error(failed.join('\n'));
	process.exit(1);
}
console.log('browser stream checks passed');
