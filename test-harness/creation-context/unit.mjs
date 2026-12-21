import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as GSContext from '../../site-source/creationContext.js';
import { buildMergeRequest } from '../../site-source/communityMerge.js';

function freshLog() {
	GSContext.resetSession();
}

test('a saved creation context keeps user and model turns in order', async () => {
	freshLog();
	GSContext.recordUserTurn({ text: 'make a red cube', backend: 'claude-sonnet-55', model: 'Claude Sonnet 5.5' });
	GSContext.recordAssistantTurn({
		raw: '```vr-exec\nscene.add(cube);\n```',
		display: 'Added a red cube.',
		backend: 'claude-sonnet-55',
		model: 'Claude Sonnet 5.5',
		userText: 'make a red cube'
	});
	GSContext.recordUserTurn({ text: 'now spin it', backend: 'claude-sonnet-55', model: 'Claude Sonnet 5.5' });
	GSContext.recordAssistantTurn({
		raw: 'spinning',
		display: 'The cube spins.',
		model: 'Claude Sonnet 5.5',
		userText: 'now spin it'
	});
	const packed = await GSContext.packContext({ sceneName: 'Cubes' });
	const roles = packed.payload.chat.filter((e) => e.kind !== 'note').map((e) => e.role);
	assert.deepEqual(roles, ['user', 'assistant', 'user', 'assistant']);
	assert.equal(packed.payload.chat[0].text, 'make a red cube');
	assert.equal(packed.payload.chat[1].display, 'Added a red cube.');
	assert.equal(packed.payload.chat[2].text, 'now spin it');
	assert.equal(packed.summary.userMessages, 2);
	assert.equal(packed.summary.messages, 4);
});

test('a model reply still stores the user line when that line was wiped', async () => {
	freshLog();
	GSContext.recordAssistantTurn({
		raw: '```vr-exec\nscene.add(cube);\n```',
		display: 'Added a red cube.',
		model: 'gsbot!',
		userText: 'attach a chatbot to the woman'
	});
	const packed = await GSContext.packContext({ sceneName: 'Woman' });
	const chat = packed.payload.chat.filter((e) => e.kind !== 'note');
	assert.deepEqual(chat.map((e) => e.role), ['user', 'assistant']);
	assert.equal(chat[0].text, 'attach a chatbot to the woman');
	assert.match(chat[1].display, /Added a red cube/);
});

test('history sent to a model includes both speakers, labeled in the preview', () => {
	const payload = {
		scene: { name: 'Cubes' },
		savedAt: '2026-12-21T00:00:00.000Z',
		chat: [
			{ role: 'user', kind: 'message', text: 'make a red cube', ts: '2026-12-21T00:00:01.000Z', model: 'Claude Sonnet 5.5' },
			{ role: 'assistant', kind: 'message', raw: '```vr-exec\nscene.add(cube);\n```', display: 'Added a red cube.', model: 'Claude Sonnet 5.5', ts: '2026-12-21T00:00:02.000Z' },
			{ role: 'user', kind: 'message', text: 'now spin it', ts: '2026-12-21T00:00:03.000Z' },
			{ role: 'assistant', kind: 'message', raw: 'spinning', display: 'The cube spins.', model: 'Claude Sonnet 5.5', ts: '2026-12-21T00:00:04.000Z' }
		]
	};
	const { api, display } = GSContext.historyToMessages(payload, { sceneName: 'Cubes' });
	assert.equal(api[0].role, 'user');
	assert.match(api[0].content, /make a red cube/);
	assert.ok(api.some((m) => m.role === 'assistant' && /scene\.add\(cube\)/.test(m.content)));
	assert.ok(api.some((m) => m.role === 'user' && /now spin it/.test(m.content)));
	assert.ok(api.some((m) => m.role === 'assistant' && /spinning/.test(m.content)));
	assert.deepEqual(display.map((m) => m.role), ['user', 'assistant', 'user', 'assistant']);
	assert.match(display[0].content, /make a red cube/);
	assert.equal(display[1].content, 'Added a red cube.');
	assert.equal(GSContext.speakerLabel(display[0], { history: true }), 'You (history)');
	assert.equal(GSContext.speakerLabel({ role: 'assistant', model: 'Claude Sonnet 5.5' }, { history: true }), 'Model (Claude Sonnet 5.5) (history)');
	const md = GSContext.payloadToMarkdown(payload);
	assert.match(md, /### You/);
	assert.match(md, /make a red cube/);
	assert.match(md, /### Model \(Claude Sonnet 5\.5\)/);
	assert.match(md, /Added a red cube\./);
	assert.match(md, /now spin it/);
	assert.match(md, /The cube spins\./);
	assert.doesNotMatch(md, /```vr-exec/);
	assert.equal(GSContext.messageText(payload.chat[1]), 'Added a red cube.');
	assert.match(GSContext.messageText(payload.chat[1], { forModel: true }), /scene\.add\(cube\)/);
});

test('a long model reply does not push the user out of the history budget', () => {
	const huge = 'CODE '.repeat(30000);
	const messages = [
		{ role: 'assistant', content: huge },
		{ role: 'user', content: 'add a door' },
		{ role: 'assistant', content: huge },
		{ role: 'user', content: 'make it blue' },
		{ role: 'assistant', content: `FINAL ${huge}` }
	];
	const fitted = GSContext.fitHistoryMessages(messages, 20000);
	assert.ok(fitted.messages.some((m) => m.role === 'user' && m.content.includes('make it blue')));
	assert.ok(fitted.messages.some((m) => m.role === 'assistant' && m.content.includes('FINAL')));
	const order = fitted.messages.map((m) => m.role);
	const lastUser = order.lastIndexOf('user');
	const lastAssistant = order.lastIndexOf('assistant');
	assert.ok(lastUser >= 0 && lastAssistant > lastUser);
	const payload = {
		chat: messages.map((m, i) => m.role === 'user'
			? { role: 'user', kind: 'message', text: m.content, ts: String(i) }
			: { role: 'assistant', kind: 'message', raw: m.content, display: m.content.slice(0, 40), ts: String(i), model: 'gsbot!' })
	};
	const { api } = GSContext.historyToMessages(payload, { sceneName: 'Door' });
	assert.ok(api.some((m) => m.role === 'user' && /make it blue|add a door/.test(m.content)));
	assert.ok(api.some((m) => m.role === 'assistant'));
});

test('a merge prompt sent to a model includes both speakers', () => {
	const payload = {
		models: ['Claude Sonnet 5.5'],
		settings: { environment: { dim: '3d', lib: 'three' }, dependencies: [] },
		chat: [
			{ role: 'user', kind: 'message', text: 'make a runner game with gamepad controls', model: 'Claude Sonnet 5.5' },
			{ role: 'assistant', kind: 'message', display: 'Here is a runner.', raw: '```vr-exec\nlong code\n```', model: 'Claude Sonnet 5.5' }
		]
	};
	const req = buildMergeRequest({
		sceneA: { label: 'A', id: 'a1', name: 'Runner', codeBlocks: ['const a = 1;'], context: { payload } },
		sceneB: { label: 'B', id: 'b1', name: 'Garden', codeBlocks: ['const b = 1;'] },
		prompt: 'keep both',
		picks: {}
	});
	assert.match(req.message, /User: make a runner game with gamepad controls/);
	assert.match(req.message, /Model \(Claude Sonnet 5\.5\): Here is a runner\./);
	assert.match(req.message, /Creation history: none saved/);
});
