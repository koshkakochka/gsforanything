// Current scene source (Code tab) shared with chat models and the agent API.
//   node test-harness/scene-source/test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fitSceneCodeBlocks, formatSceneSourceNote } from '../../site-source/sceneSource.js';
import { createAgentHub } from '../../site-source/agentHub.js';
import { handleAgentHttp } from '../../site-source/agentApi.js';

function req(method, urlPath, { token, body } = {}) {
	const url = new URL(urlPath, 'https://gs.test');
	return {
		method,
		path: url.pathname,
		origin: 'https://gs.test',
		searchParams: url.searchParams,
		headers: token ? { authorization: `Bearer ${token}` } : {},
		body: body === undefined ? {} : body,
		signal: new AbortController().signal,
		ip: '203.0.113.9',
	};
}

test('a loaded community scene is named in the model note, not treated as blank', () => {
	const note = formatSceneSourceNote({
		name: 'Pond',
		source: 'community',
		communityId: 'pond1',
		codeBlocks: ['const water = 1;\nscene.add(water);'],
	});
	assert.match(note, /GS current scene source/);
	assert.match(note, /loaded community scene "Pond"/);
	assert.match(note, /id pond1/);
	assert.match(note, /const water = 1;/);
	assert.match(note, /Do not start from a blank scene/);
	assert.doesNotMatch(note, /previous session you cannot see\.\s*$/);
});

test('an empty Code tab is described as empty', () => {
	const note = formatSceneSourceNote({ name: '', source: 'blank', codeBlocks: [] });
	assert.match(note, /Code tab has no blocks/);
});

test('fit keeps earlier blocks and reports how many were omitted', () => {
	const fitted = fitSceneCodeBlocks(['aaaa', 'bbbb', 'cccc'], { maxBlocks: 2, maxEach: 10, maxTotal: 100 });
	assert.deepEqual(fitted.codeBlocks, ['aaaa', 'bbbb']);
	assert.equal(fitted.omittedBlocks, 1);
	assert.equal(fitted.truncated, true);
});

test('loading a scene publishes its code, and a later edit stays on top', async () => {
	const hub = createAgentHub();
	const created = (await handleAgentHttp(hub, req('POST', '/api/agent/sessions'))).body;
	const agent = (await handleAgentHttp(hub, req('POST', '/api/agent/pair', {
		body: { pairingCode: created.pairingCode, agentName: 'GSForAnything Agent' },
	}))).body;
	const loaded = await handleAgentHttp(hub, req('PUT', `/api/agent/sessions/${created.sessionId}/scene`, {
		token: created.browserToken,
		body: {
			revision: 1,
			summary: '1 scene object, 2 code blocks',
			name: 'Pond',
			source: 'community',
			communityId: 'pond1',
			loaded: true,
			codeBlocks: ['scene.add(water);', 'const duck = 1;'],
			objects: [{ name: 'water', type: 'Mesh', position: [0, 0, 0] }],
		},
	}));
	assert.equal(loaded.status, 200);
	const first = await handleAgentHttp(hub, req('GET', `/api/agent/sessions/${created.sessionId}/events?after=0`, {
		token: agent.agentToken,
	}));
	const sceneEvent = first.body.events.find((ev) => ev.type === 'scene');
	assert.equal(sceneEvent.scene.loaded, true);
	assert.equal(sceneEvent.scene.source, 'community');
	assert.deepEqual(sceneEvent.scene.codeBlocks, ['scene.add(water);', 'const duck = 1;']);
	const read = await handleAgentHttp(hub, req('GET', `/api/agent/sessions/${created.sessionId}/scene`, {
		token: agent.agentToken,
	}));
	assert.deepEqual(read.body.scene.codeBlocks, ['scene.add(water);', 'const duck = 1;']);
	const edited = await handleAgentHttp(hub, req('PUT', `/api/agent/sessions/${created.sessionId}/scene`, {
		token: created.browserToken,
		body: {
			revision: 2,
			name: 'Pond',
			source: 'community',
			communityId: 'pond1',
			loaded: false,
			codeBlocks: ['scene.add(water);', 'const duck = 1;', 'duck.scale = 2;'],
		},
	}));
	assert.equal(edited.status, 200);
	const second = await handleAgentHttp(hub, req('GET', `/api/agent/sessions/${created.sessionId}/events?after=${first.body.cursor}`, {
		token: agent.agentToken,
	}));
	const follow = second.body.events.find((ev) => ev.type === 'scene');
	assert.equal(follow.scene.loaded, false);
	assert.equal(follow.scene.codeBlocks, undefined);
	const after = await handleAgentHttp(hub, req('GET', `/api/agent/sessions/${created.sessionId}/scene`, {
		token: agent.agentToken,
	}));
	assert.deepEqual(after.body.scene.codeBlocks, ['scene.add(water);', 'const duck = 1;', 'duck.scale = 2;']);
});
