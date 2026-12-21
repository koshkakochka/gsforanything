// Live two-way check for a full external-agent session.
//   BASE=https://dev.gsforanything.com node examples/chatbot-agent/test-live.mjs
import puppeteer from '../../test-harness/desktop-ui/node_modules/puppeteer-core/lib/esm/puppeteer/puppeteer-core.js';

const BASE = (process.env.BASE || 'https://dev.gsforanything.com').replace(/\/$/, '');
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
let failed = 0;
const check = (name, ok, detail = '') => {
	if (!ok) failed++;
	console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ' — ' + detail : ''}`);
};

async function api(path, { method = 'GET', token, body } = {}) {
	const res = await fetch(BASE + path, {
		method,
		headers: {
			...(token ? { authorization: `Bearer ${token}` } : {}),
			...(body ? { 'content-type': 'application/json' } : {}),
		},
		body: body ? JSON.stringify(body) : undefined,
	});
	const data = await res.json().catch(() => ({}));
	if (!res.ok) throw new Error(data.error || `${method} ${path} -> ${res.status}`);
	return data;
}

async function localInbox() {
	const http = await import('node:http');
	const bodies = [];
	const server = http.createServer((req, res) => {
		const chunks = [];
		req.on('data', (chunk) => chunks.push(chunk));
		req.on('end', () => {
			bodies.push(Buffer.concat(chunks).toString('utf8'));
			res.writeHead(200, { 'content-type': 'application/json' });
			res.end('{"ok":true}');
		});
	});
	await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
	const { port } = server.address();
	return {
		url: `http://127.0.0.1:${port}/gs-chat`,
		async texts() { return bodies.slice(); },
		close() { server.close(); },
	};
}

async function publicInbox() {
	if (process.env.WEBHOOK_URL) {
		return {
			url: process.env.WEBHOOK_URL,
			async texts() { return []; },
		};
	}
	if (BASE.includes('localhost') || BASE.includes('127.0.0.1')) return localInbox();
	let created = null;
	for (let attempt = 0; attempt < 3 && !created?.uuid; attempt++) {
		const res = await fetch('https://webhook.site/token', { method: 'POST', headers: { accept: 'application/json' } });
		created = await res.json().catch(() => null);
		if (!created?.uuid) await sleep(1000);
	}
	if (!created?.uuid) throw new Error('Could not create a public webhook inbox');
	return {
		url: `https://webhook.site/${created.uuid}`,
		async texts() {
			const data = await fetch(`https://webhook.site/token/${created.uuid}/requests?sorting=newest`).then((res) => res.json());
			return (data.data || []).map((row) => row.content || '');
		},
	};
}

async function pairCode(code, name) {
	return api('/api/agent/pair', { method: 'POST', body: { pairingCode: code, agentName: name } });
}

const browser = await puppeteer.launch({
	executablePath: process.env.CHROME || '/usr/bin/google-chrome',
	headless: 'new',
	args: ['--no-sandbox', '--disable-gpu', '--ignore-certificate-errors'],
});
const page = await browser.newPage();
await page.setViewport({ width: 1280, height: 900 });
await page.goto(BASE + '/?v=' + Date.now(), { waitUntil: 'networkidle2', timeout: 60000 });
await page.waitForFunction(() => window.GS?.chatbots && window.gsAgentRoster);

const ui = await page.evaluate(() => ({
	pair: document.getElementById('gs-chatbots-pair')?.textContent || '',
	help: document.querySelector('.gs-chatbots-agent-help')?.textContent || '',
	botLabel: document.getElementById('gs-chatbots-bot-agent-label')?.childNodes?.[0]?.textContent || '',
}));
check('Chatbots pairing is a full extra agent, not a chatbot-only session', ui.pair === 'Pair another agent' && /full session/i.test(ui.help), JSON.stringify(ui));

await page.evaluate(() => {
	document.getElementById('desktop-agent-toggle')?.click();
	document.getElementById('desktop-agent-connect')?.click();
});
await page.waitForFunction(() => (document.getElementById('desktop-agent-code-value')?.textContent || '').length >= 8, { timeout: 15000 });
const mainCode = await page.$eval('#desktop-agent-code-value', (el) => el.textContent.trim());
const mainPaired = await pairCode(mainCode, 'sceneagent');
await page.waitForFunction(() => window.gsAgentRoster.listAgents().some((row) => row.id === 'main' && row.paired), { timeout: 25000 });
check('Chat tab pairing is connected', !!mainPaired.sessionId && !!mainPaired.agentToken);

const created = await page.evaluate(async () => {
	document.querySelector('[data-tab="chatbots"]')?.click();
	const bot = await window.GS.chatbots.create({ name: 'Elena', systemPrompt: 'You are Elena.', speak: false });
	window.__elenaReplies = [];
	bot.on('reply', (detail) => window.__elenaReplies.push(detail.text));
	const agent = await window.gsAgentRoster.pairNew();
	return { botId: bot.id, agentId: agent.id, code: agent.pairingCode };
});
check('Elena and an extra pairing code are ready', !!created.botId && !!created.code, JSON.stringify(created));

const extraPaired = await pairCode(created.code, 'chatbottest');
await page.evaluate((agentId, botId) => {
	window.gsAgentRoster.assignMain(agentId);
	window.gsAgentRoster.assignBot({ id: botId, name: 'Elena' }, agentId);
	window.GS.chatbots.get('Elena')?.setAgent(agentId);
	const model = document.getElementById('desktop-model-select');
	if (model) {
		model.value = 'agent';
		model.dispatchEvent(new Event('change', { bubbles: true }));
	}
}, created.agentId, created.botId);
await sleep(800);
const assigned = await page.evaluate(() => ({
	elena: window.GS.chatbots.get('Elena')?.agent,
	main: window.gsAgentRoster.mainAgentId(),
}));
check('Elena and main chat share the extra full session', assigned.elena === created.agentId && assigned.main === created.agentId, JSON.stringify(assigned));

const session = extraPaired;
const beforeParallel = await api(`/api/agent/sessions/${session.sessionId}/events?after=0`, { token: session.agentToken });
const sceneWait = api(`/api/agent/sessions/${session.sessionId}/events?after=${beforeParallel.cursor}&waitMs=20000&waitFor=user&channel=scene`, { token: session.agentToken });
const botWait = api(`/api/agent/sessions/${session.sessionId}/events?after=${beforeParallel.cursor}&waitMs=20000&waitFor=user&channel=chatbot`, { token: session.agentToken });

await page.evaluate(() => window.gsSelectTab?.('chat') || document.querySelector('[data-tab="chat"]')?.click());
await page.waitForSelector('#desktop-chat-input', { visible: true });
await page.click('#desktop-chat-input', { clickCount: 3 });
await page.type('#desktop-chat-input', 'Main chat ping');
await page.click('#desktop-send-button');

await page.evaluate(() => {
	document.querySelector('[data-tab="chatbots"]')?.click();
	[...document.querySelectorAll('#gs-chatbots-subtabs button')].find((btn) => btn.textContent === 'Elena')?.click();
});
await page.type('#gs-chatbots-input', 'What is your name?');
await page.click('#gs-chatbots-send');

const [sceneTurn, botTurn] = await Promise.all([sceneWait, botWait]);
const sceneMsg = (sceneTurn.events || []).find((ev) => ev.message?.role === 'user' && String(ev.message.text || '').includes('Main chat ping'));
const chatTurn = (botTurn.events || []).find((ev) => ev.message?.role === 'user' && String(ev.message.text || '').includes('GS_CHATBOT_TURN'));
check('scene wait sees the main chat message', !!sceneMsg, JSON.stringify((sceneTurn.events || []).map((ev) => ev.message?.channel)));
check('chatbot wait sees the chatbot turn', !!chatTurn, JSON.stringify((botTurn.events || []).map((ev) => ev.message?.channel)));
check('scene wait does not steal the chatbot turn', !(sceneTurn.events || []).some((ev) => String(ev.message?.text || '').includes('GS_CHATBOT_TURN')));

await api(`/api/agent/sessions/${session.sessionId}/messages`, {
	method: 'POST',
	token: session.agentToken,
	body: { role: 'assistant', text: 'Main chat pong.' },
});
await api(`/api/agent/sessions/${session.sessionId}/messages`, {
	method: 'POST',
	token: session.agentToken,
	body: { role: 'assistant', text: 'I am Elena.', channel: 'chatbot', botId: created.botId, botName: 'Elena' },
});
await page.waitForFunction(() => {
	const scene = [...document.querySelectorAll('#desktop-chat-messages .dchat-msg, #desktop-chat-messages *')].map((el) => el.textContent).join('\n');
	const bots = [...document.querySelectorAll('#gs-chatbots-log .gs-chatbot-text')].map((el) => el.textContent);
	return scene.includes('Main chat pong.') && bots.includes('I am Elena.');
}, { timeout: 15000 }).catch(() => {});
const parallel = await page.evaluate(() => ({
	scene: document.getElementById('desktop-chat-messages')?.innerText || '',
	bots: [...document.querySelectorAll('#gs-chatbots-log .gs-chatbot-text')].map((el) => el.textContent),
}));
check('scene reply returns to main chat', parallel.scene.includes('Main chat pong.'), parallel.scene.slice(-240));
check('chatbot reply returns to Elena', parallel.bots.includes('I am Elena.'), parallel.bots.join(' | '));
check('scene reply did not land in Elena chat', !parallel.bots.includes('Main chat pong.'), parallel.bots.join(' | '));
check('chatbot reply did not land in main chat', !parallel.scene.includes('I am Elena.'), parallel.scene.slice(-240));

await api(`/api/agent/sessions/${session.sessionId}/messages`, {
	method: 'POST',
	token: session.agentToken,
	body: { role: 'user', text: 'Hi from the agent.' },
});
await api(`/api/agent/sessions/${session.sessionId}/messages`, {
	method: 'POST',
	token: session.agentToken,
	body: { role: 'assistant', text: 'Agent speaking in main chat.' },
});
await page.waitForFunction(() => (document.getElementById('desktop-chat-messages')?.innerText || '').includes('Agent speaking in main chat.'), { timeout: 10000 }).catch(() => {});
const agentToGs = await page.evaluate(() => document.getElementById('desktop-chat-messages')?.innerText || '');
check('agent-initiated scene messages appear in main chat', agentToGs.includes('Agent speaking in main chat.'), agentToGs.slice(-240));

await page.evaluate(() => {
	[...document.querySelectorAll('#gs-chatbots-subtabs button')].find((btn) => btn.textContent === 'Group')?.click();
});
const beforeGroup = await api(`/api/agent/sessions/${session.sessionId}/events?after=0`, { token: session.agentToken });
const groupWait = api(`/api/agent/sessions/${session.sessionId}/events?after=${beforeGroup.cursor}&waitMs=15000&waitFor=user&channel=chatbot`, { token: session.agentToken });
await page.type('#gs-chatbots-input', 'Group hello');
await page.click('#gs-chatbots-send');
const groupTurn = await groupWait;
const groupMsg = (groupTurn.events || []).find((ev) => String(ev.message?.text || '').includes('GS_CHATBOT_TURN'));
check('Group chat delivers a chatbot turn to the agent', !!groupMsg);
await api(`/api/agent/sessions/${session.sessionId}/messages`, {
	method: 'POST',
	token: session.agentToken,
	body: { role: 'assistant', text: 'Hello from the group.', channel: 'chatbot', botId: groupMsg?.message?.botId || created.botId },
});
await page.waitForFunction(() => [...document.querySelectorAll('#gs-chatbots-log .gs-chatbot-text')].some((el) => el.textContent === 'Hello from the group.'), { timeout: 10000 }).catch(() => {});
const groupTexts = await page.evaluate(() => [...document.querySelectorAll('#gs-chatbots-log .gs-chatbot-text')].map((el) => el.textContent));
check('Group chat shows the agent reply', groupTexts.includes('Hello from the group.'), groupTexts.join(' | '));

await page.evaluate(() => {
	window.gsAgentRoster.assignMain('main');
	window.gsAgentRoster.assignBot({ name: 'Elena' }, 'main');
	window.GS.chatbots.get('Elena')?.setAgent('main');
});
await sleep(500);
const beforeSplit = await api(`/api/agent/sessions/${mainPaired.sessionId}/events?after=0`, { token: mainPaired.agentToken });
const splitScene = api(`/api/agent/sessions/${mainPaired.sessionId}/events?after=${beforeSplit.cursor}&waitMs=15000&waitFor=user&channel=scene`, { token: mainPaired.agentToken });
await page.evaluate(() => window.gsSelectTab?.('chat') || document.querySelector('[data-tab="chat"]')?.click());
await page.waitForSelector('#desktop-chat-input', { visible: true });
await page.waitForFunction(() => !document.getElementById('desktop-send-button')?.disabled, { timeout: 10000 }).catch(() => {});
await page.click('#desktop-chat-input', { clickCount: 3 });
await page.type('#desktop-chat-input', 'Split main ping');
await page.click('#desktop-send-button');
const splitSceneTurn = await splitScene;
check('main chat can use the Chat tab pairing while another agent exists', (splitSceneTurn.events || []).some((ev) => String(ev.message?.text || '').includes('Split main ping')), JSON.stringify((splitSceneTurn.events || []).map((ev) => ({ channel: ev.message?.channel, text: ev.message?.text }))));
await api(`/api/agent/sessions/${mainPaired.sessionId}/messages`, {
	method: 'POST',
	token: mainPaired.agentToken,
	body: { role: 'assistant', text: 'Split main pong.' },
});
await page.waitForFunction(() => (document.getElementById('desktop-chat-messages')?.innerText || '').includes('Split main pong.'), { timeout: 10000 }).catch(() => {});
const splitSceneText = await page.evaluate(() => document.getElementById('desktop-chat-messages')?.innerText || '');
check('Chat tab pairing reply returns to main chat', splitSceneText.includes('Split main pong.'), splitSceneText.slice(-200));

const beforeElenaMain = await api(`/api/agent/sessions/${mainPaired.sessionId}/events?after=0`, { token: mainPaired.agentToken });
const elenaMainWait = api(`/api/agent/sessions/${mainPaired.sessionId}/events?after=${beforeElenaMain.cursor}&waitMs=15000&waitFor=user&channel=chatbot`, { token: mainPaired.agentToken });
await page.evaluate(() => {
	document.querySelector('[data-tab="chatbots"]')?.click();
	[...document.querySelectorAll('#gs-chatbots-subtabs button')].find((btn) => btn.textContent === 'Elena')?.click();
});
await page.type('#gs-chatbots-input', 'Elena on main pairing');
await page.click('#gs-chatbots-send');
const elenaMainTurn = await elenaMainWait;
check('same Chat tab pairing also receives chatbot turns', (elenaMainTurn.events || []).some((ev) => String(ev.message?.text || '').includes('GS_CHATBOT_TURN')));
await api(`/api/agent/sessions/${mainPaired.sessionId}/messages`, {
	method: 'POST',
	token: mainPaired.agentToken,
	body: { role: 'assistant', text: 'Elena answered on the main pairing.', channel: 'chatbot', botId: created.botId },
});
await page.waitForFunction(() => [...document.querySelectorAll('#gs-chatbots-log .gs-chatbot-text')].some((el) => el.textContent === 'Elena answered on the main pairing.'), { timeout: 10000 }).catch(() => {});
const elenaMainTexts = await page.evaluate(() => [...document.querySelectorAll('#gs-chatbots-log .gs-chatbot-text')].map((el) => el.textContent));
check('chatbot reply on the Chat tab pairing returns to Elena', elenaMainTexts.includes('Elena answered on the main pairing.'), elenaMainTexts.join(' | '));

try {
	const inbox = await publicInbox();
	await api(`/api/agent/sessions/${mainPaired.sessionId}/chat-webhook`, {
		method: 'POST',
		token: mainPaired.agentToken,
		body: { url: inbox.url },
	});
	await page.evaluate(() => {
		[...document.querySelectorAll('#gs-chatbots-subtabs button')].find((btn) => btn.textContent === 'Elena')?.click();
	});
	await page.type('#gs-chatbots-input', 'Wake up');
	await page.click('#gs-chatbots-send');
	const started = Date.now();
	let bodies = [];
	while (Date.now() - started < 20000) {
		bodies = await inbox.texts();
		if (bodies.some((text) => text.includes('GS_CHATBOT_TURN'))) break;
		await sleep(500);
	}
	check('chat webhook receives the chatbot turn', bodies.some((text) => text.includes('GS_CHATBOT_TURN')), bodies[0]?.slice(0, 180) || 'no webhook delivery');
	await sleep(2500);
	await api(`/api/agent/sessions/${mainPaired.sessionId}/messages`, {
		method: 'POST',
		token: mainPaired.agentToken,
		body: { role: 'assistant', text: 'I woke up and answered.', channel: 'chatbot', botId: created.botId },
	});
	await page.waitForFunction(() => [...document.querySelectorAll('#gs-chatbots-log .gs-chatbot-text')].some((el) => el.textContent === 'I woke up and answered.'), { timeout: 10000 }).catch(() => {});
	const woke = await page.evaluate(() => [...document.querySelectorAll('#gs-chatbots-log .gs-chatbot-text')].map((el) => el.textContent));
	check('webhook reply lands in Elena chat', woke.includes('I woke up and answered.'), woke.join(' | '));
} catch (err) {
	check('chat webhook wakes the agent', false, err.message);
}

await browser.close();
console.log(failed ? `\n${failed} failed` : '\nall passed');
process.exit(failed ? 1 : 0);
