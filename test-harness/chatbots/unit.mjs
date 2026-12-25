import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { groupTranscript, splitEmotion, uniqueBotName } from '../../site-source/chatbots.js';
import { handleChatbotTurn } from '../../worker/chatbots.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

test('an emotion tag is stripped and anything else stays neutral', () => {
	assert.deepEqual(splitEmotion('[happy] Hello there'), { emotion: 'happy', text: 'Hello there' });
	assert.deepEqual(splitEmotion('  [SAD] oh no'), { emotion: 'sad', text: 'oh no' });
	assert.equal(splitEmotion('just words').emotion, 'neutral');
});

test('names are kept and blanks get a generated name', () => {
	assert.equal(uniqueBotName('Pirate Pete', []), 'Pirate Pete');
	assert.equal(uniqueBotName('Pirate Pete', ['Pirate Pete']), 'Pirate Pete 2');
	const generated = uniqueBotName('', ['Nova']);
	assert.notEqual(generated, 'Nova');
	assert.ok(generated.length > 0);
});

test('group view is chronological across bots', () => {
	const rows = groupTranscript([
		{ id: 'a', name: 'Pete', color: '#f472b6', messages: [{ role: 'user', text: 'ahoy', ts: 2 }, { role: 'assistant', text: 'aye', ts: 4 }] },
		{ id: 'b', name: 'Mira', color: '#38bdf8', messages: [{ role: 'user', text: 'hi', ts: 1 }, { role: 'assistant', text: 'hello', ts: 3 }] },
	]);
	assert.deepEqual(rows.map((row) => row.text), ['hi', 'ahoy', 'hello', 'aye']);
	assert.equal(rows[2].botName, 'Mira');
});

test('a chatbot turn with no model uses GPT 6.1 Sol, not the scene default', async () => {
	let seen = null;
	const result = await handleChatbotTurn({ LLM_BACKEND: 'claude-haiku-55' }, {
		systemPrompt: 'Be brief.',
		messages: [{ role: 'user', content: 'Say pear.' }],
	}, '1.2.3.4', async (_env, _system, _messages, _max, backend) => {
		seen = backend;
		return { data: { content: [{ text: 'Pear.' }] } };
	});
	assert.equal(result.status, 200);
	assert.equal(seen, 'openai-sol');
	assert.equal(result.body.model, 'openai-sol');
});

test('a chatbot turn uses the server model and not a secret', async () => {
	let seen = null;
	const result = await handleChatbotTurn({ LLM_BACKEND: 'openai-sol' }, {
		systemPrompt: 'Be brief.',
		model: 'openai-sol',
		messages: [{ role: 'user', content: 'Say pear.' }],
	}, '1.2.3.4', async (_env, system, messages, _max, backend) => {
		seen = { system, messages, backend };
		return { data: { content: [{ text: 'Pear.' }] } };
	});
	assert.equal(result.status, 200);
	assert.equal(result.body.text, 'Pear.');
	assert.equal(result.body.model, 'openai-sol');
	assert.equal(seen.backend, 'openai-sol');
	assert.equal(seen.system, 'Be brief.');
	assert.equal(JSON.stringify(result).includes('sk-'), false);
});

test('a chatbot turn with a saved Claude model uses GPT 6.1 Sol', async () => {
	let seen = null;
	const result = await handleChatbotTurn({ LLM_BACKEND: 'openai-sol' }, {
		systemPrompt: 'Be brief.',
		model: 'claude-sonnet-55',
		messages: [{ role: 'user', content: 'Say pear.' }],
	}, '1.2.3.4', async (_env, _system, _messages, _max, backend) => {
		seen = backend;
		return { data: { content: [{ text: 'Pear.' }] } };
	});
	assert.equal(result.status, 200);
	assert.equal(seen, 'openai-sol');
	assert.equal(result.body.model, 'openai-sol');
});

test('external agent mode does not call a cloud chatbot model', async () => {
	let called = false;
	const result = await handleChatbotTurn({ LLM_BACKEND: 'openai-sol' }, {
		systemPrompt: 'Be brief.',
		model: 'agent',
		messages: [{ role: 'user', content: 'Say pear.' }],
	}, '1.2.3.4', async () => {
		called = true;
		return { data: { content: [{ text: 'Pear.' }] } };
	});
	assert.equal(called, false);
	assert.equal(result.status, 400);
	assert.match(result.body.error, /external agent/i);
});

test('the Chatbots window pairs one agent and has no multi-agent assignment controls', async () => {
	const html = await readFile(path.join(root, 'site-source/index.html'), 'utf8');
	const chatbots = await readFile(path.join(root, 'site-source/chatbots.js'), 'utf8');
	const main = await readFile(path.join(root, 'site-source/main.js'), 'utf8');
	assert.match(html, /id="gs-chatbots-pair">Pair agent</);
	assert.equal(html.includes('Pair another agent'), false);
	assert.equal(html.includes('gs-chatbots-bot-agent'), false);
	assert.equal(html.includes('gs-chatbots-default-agent'), false);
	assert.equal(html.includes('gs-chatbots-main-agent'), false);
	assert.equal(html.includes('desktop-main-chat-agent'), false);
	assert.equal(html.includes('gs-chatbots-agent-list'), false);
	assert.equal(chatbots.includes('getRoster'), false);
	assert.equal(chatbots.includes('setAgent'), false);
	assert.equal(main.includes('agentRoster'), false);
	assert.equal(main.includes('createAgentRoster'), false);
});

