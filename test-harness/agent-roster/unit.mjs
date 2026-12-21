// Assignment, reply routing, and roster persistence helpers. No browser.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
	MAIN_AGENT_ID,
	botAssignKey,
	matchChatbotReply,
	migrateRosterState,
	readAssignments,
	resolveAssignedAgentId,
} from '../../site-source/agentRoster.js';
import { describeAgentRow } from '../../site-source/agentLink.js';

test('legacy pairing stays on the main chat agent', () => {
	const assignments = readAssignments(null);
	assert.equal(assignments.chatbotDefault, MAIN_AGENT_ID);
	assert.equal(assignments.mainChatAgent, MAIN_AGENT_ID);
	assert.equal(resolveAssignedAgentId({ id: 'bot_1', name: 'Pete' }, assignments, []), MAIN_AGENT_ID);
	const migrated = migrateRosterState(null, { sessionId: 's_abc', browserToken: 'tok' });
	assert.equal(migrated.extras.length, 0);
	assert.equal(migrated.legacyMain.sessionId, 's_abc');
});

test('a unique agent can be assigned to one chatbot', () => {
	const extras = [{ id: 'a_pete', agentName: 'Pete agent' }, { id: 'a_mira', agentName: 'Mira agent' }];
	const assignments = readAssignments({
		chatbotDefault: 'a_pete',
		bots: { mira: 'a_mira' },
	});
	assert.equal(resolveAssignedAgentId({ name: 'Pete' }, assignments, extras), 'a_pete');
	assert.equal(resolveAssignedAgentId({ name: 'Mira' }, assignments, extras), 'a_mira');
});

test('several chatbots can share one agent, including the main chat agent', () => {
	const extras = [{ id: 'a_shared', agentName: 'Shared' }];
	const shared = readAssignments({ chatbotDefault: 'a_shared', bots: { pete: 'default', mira: 'a_shared' } });
	assert.equal(resolveAssignedAgentId({ name: 'Pete' }, shared, extras), 'a_shared');
	assert.equal(resolveAssignedAgentId({ name: 'Mira' }, shared, extras), 'a_shared');
	const withMain = readAssignments({ chatbotDefault: 'main', bots: { pete: 'main' } });
	assert.equal(resolveAssignedAgentId({ name: 'Pete' }, withMain, extras), MAIN_AGENT_ID);
	assert.equal(botAssignKey({ name: 'Pirate Pete' }), 'pirate pete');
});

test('a missing extra agent falls back to the default', () => {
	const assignments = readAssignments({ chatbotDefault: 'a_gone', bots: { pete: 'a_gone' } });
	assert.equal(resolveAssignedAgentId({ name: 'Pete' }, assignments, []), MAIN_AGENT_ID);
});

test('shared-agent replies route by botId, or to the only waiting bot', () => {
	assert.equal(matchChatbotReply(['bot_1', 'bot_2'], { botId: 'bot_2', text: 'hi' }), 'bot_2');
	assert.equal(matchChatbotReply(['bot_1'], { text: 'legacy reply' }), 'bot_1');
	assert.equal(matchChatbotReply(['bot_1', 'bot_2'], { text: 'ambiguous' }), '');
	assert.equal(matchChatbotReply([], { botId: 'bot_1' }), '');
});

test('main chat agent assignment is stored with chatbot assignment', () => {
	const extras = [{ id: 'a_shared', agentName: 'Shared' }];
	const assignments = readAssignments({ mainChatAgent: 'a_shared', chatbotDefault: 'a_shared' });
	assert.equal(assignments.mainChatAgent, 'a_shared');
	assert.equal(resolveAssignedAgentId({ name: 'Pete' }, assignments, extras), 'a_shared');
});

test('pairing row copy still describes a disconnected or waiting agent', () => {
	const waiting = describeAgentRow({ session: true, paired: false, pairingCode: 'WXYZ-2345' });
	assert.match(waiting.status, /Waiting/);
	const gone = describeAgentRow({ session: false, error: 'Agent session ended. Pair again.' });
	assert.equal(gone.status, 'Agent session ended. Pair again.');
});
