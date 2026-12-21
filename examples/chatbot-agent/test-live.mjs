// Live two-way check for a chatbot external agent.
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

async function publicInbox() {
	if (process.env.WEBHOOK_URL) {
		return {
			url: process.env.WEBHOOK_URL,
			async texts() { return []; },
		};
	}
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

const browser = await puppeteer.launch({
	executablePath: process.env.CHROME || '/usr/bin/google-chrome',
	headless: 'new',
	args: ['--no-sandbox', '--disable-gpu', '--ignore-certificate-errors'],
});
const page = await browser.newPage();
await page.setViewport({ width: 1280, height: 900 });
await page.goto(BASE + '/?v=' + Date.now(), { waitUntil: 'networkidle2', timeout: 60000 });
await page.waitForFunction(() => window.GS?.chatbots && window.gsAgentRoster);

const created = await page.evaluate(async () => {
	document.querySelector('[data-tab="chatbots"]')?.click();
	const bot = await window.GS.chatbots.create({ name: 'Elena', systemPrompt: 'You are Elena.', speak: false });
	window.__elenaReplies = [];
	bot.on('reply', (detail) => window.__elenaReplies.push(detail.text));
	const agent = await window.gsAgentRoster.pairNew();
	return { botId: bot.id, agentId: agent.id, code: agent.pairingCode };
});
check('Elena and a chatbot pairing code are ready', !!created.botId && !!created.code, JSON.stringify(created));

const paired = await api('/api/agent/pair', { method: 'POST', body: { pairingCode: created.code, agentName: 'chatbottest' } });
await page.evaluate((agentId, botId) => {
	window.gsAgentRoster.assignBot(window.GS.chatbots.get('Elena') ? { id: botId, name: 'Elena' } : { name: 'Elena' }, agentId);
	window.GS.chatbots.get('Elena')?.setAgent(agentId);
}, created.agentId, created.botId);
await sleep(800);
const assigned = await page.evaluate(() => window.GS.chatbots.get('Elena')?.agent);
check('Elena is assigned to the paired chatbot agent', assigned === created.agentId, String(assigned));

await api(`/api/agent/sessions/${paired.sessionId}/messages`, {
	method: 'POST',
	token: paired.agentToken,
	body: { role: 'user', text: 'Hi!' },
});
await api(`/api/agent/sessions/${paired.sessionId}/messages`, {
	method: 'POST',
	token: paired.agentToken,
	body: { role: 'assistant', text: 'Hey! What are we building?' },
});
await page.waitForFunction(() => {
	const texts = [...document.querySelectorAll('#gs-chatbots-log .gs-chatbot-text')].map((el) => el.textContent);
	return texts.includes('Hi!') && texts.includes('Hey! What are we building?');
}, { timeout: 10000 }).catch(() => {});
const mirrored = await page.evaluate(() => ({
	texts: [...document.querySelectorAll('#gs-chatbots-log .gs-chatbot-text')].map((el) => el.textContent),
	replies: window.__elenaReplies || [],
}));
check('gs_mirror user and reply appear in Elena chat', mirrored.texts.includes('Hi!') && mirrored.texts.includes('Hey! What are we building?'), mirrored.texts.join(' | '));
check('mirrored reply fires the chatbot reply callback', mirrored.replies.includes('Hey! What are we building?'), mirrored.replies.join(' | '));

const beforeWait = await api(`/api/agent/sessions/${paired.sessionId}/events?after=0`, { token: paired.agentToken });
const waitPromise = api(`/api/agent/sessions/${paired.sessionId}/events?after=${beforeWait.cursor}&waitMs=15000&waitFor=user&channel=scene`, { token: paired.agentToken });
await page.evaluate(() => {
	[...document.querySelectorAll('#gs-chatbots-subtabs button')].find((btn) => btn.textContent === 'Elena')?.click();
});
await page.type('#gs-chatbots-input', 'What is your name?');
await page.click('#gs-chatbots-send');
const waited = await waitPromise;
const turn = (waited.events || []).find((ev) => ev.message?.role === 'user' && String(ev.message.text || '').includes('GS_CHATBOT_TURN'));
check('gs_wait on the default scene channel receives the chatbot turn', !!turn, JSON.stringify((waited.events || []).map((ev) => ev.message?.channel)));
await api(`/api/agent/sessions/${paired.sessionId}/messages`, {
	method: 'POST',
	token: paired.agentToken,
	body: { role: 'assistant', text: 'I am Elena.', botId: created.botId },
});
await page.waitForFunction(() => [...document.querySelectorAll('#gs-chatbots-log .gs-chatbot-text')].some((el) => el.textContent === 'I am Elena.'), { timeout: 10000 }).catch(() => {});
const answered = await page.evaluate(() => [...document.querySelectorAll('#gs-chatbots-log .gs-chatbot-text')].map((el) => el.textContent));
check('agent reply returns to Elena', answered.includes('I am Elena.'), answered.join(' | '));
check('GS-initiated reply is not duplicated', answered.filter((text) => text === 'I am Elena.').length === 1, answered.join(' | '));

await page.evaluate(() => {
	[...document.querySelectorAll('#gs-chatbots-subtabs button')].find((btn) => btn.textContent === 'Group')?.click();
});
const beforeGroup = await api(`/api/agent/sessions/${paired.sessionId}/events?after=0`, { token: paired.agentToken });
const groupWait = api(`/api/agent/sessions/${paired.sessionId}/events?after=${beforeGroup.cursor}&waitMs=15000&waitFor=user&channel=scene`, { token: paired.agentToken });
await page.type('#gs-chatbots-input', 'Group hello');
await page.click('#gs-chatbots-send');
const groupTurn = await groupWait;
const groupMsg = (groupTurn.events || []).find((ev) => String(ev.message?.text || '').includes('GS_CHATBOT_TURN'));
check('Group chat delivers a chatbot turn to the agent', !!groupMsg);
await api(`/api/agent/sessions/${paired.sessionId}/messages`, {
	method: 'POST',
	token: paired.agentToken,
	body: { role: 'assistant', text: 'Hello from the group.', botId: groupMsg?.message?.botId || created.botId },
});
await page.waitForFunction(() => [...document.querySelectorAll('#gs-chatbots-log .gs-chatbot-text')].some((el) => el.textContent === 'Hello from the group.'), { timeout: 10000 }).catch(() => {});
const groupTexts = await page.evaluate(() => [...document.querySelectorAll('#gs-chatbots-log .gs-chatbot-text')].map((el) => el.textContent));
check('Group chat shows the agent reply', groupTexts.includes('Hello from the group.'), groupTexts.join(' | '));

try {
	const inbox = await publicInbox();
	await api(`/api/agent/sessions/${paired.sessionId}/chat-webhook`, {
		method: 'POST',
		token: paired.agentToken,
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
	await api(`/api/agent/sessions/${paired.sessionId}/messages`, {
		method: 'POST',
		token: paired.agentToken,
		body: { role: 'assistant', text: 'I woke up and answered.', botId: created.botId },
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
