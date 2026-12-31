// Public model catalog: GPT 6.1 Sol and GPT 6.3 Astra are exposed. Hidden
// provider keys still resolve for community review. Stale chat ids fall back to Sol.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
	DEFAULT_CLOUD_BACKEND,
	EXPOSED_BACKEND_IDS,
	exposedBackendEntries,
	isExposedBackend,
	resolvePublicBackend,
} from '../../site-source/llmBackends.js';
import { prepareChatbotTurn } from '../../worker/chatbots.js';
import { publicBudget } from '../../worker/tokenBudget.js';

test('GPT 6.1 Sol, GPT 6.3 Astra, and External agent are exposed', () => {
	assert.equal(DEFAULT_CLOUD_BACKEND, 'openai-sol');
	assert.deepEqual(EXPOSED_BACKEND_IDS, ['openai-sol', 'openai-astra', 'agent']);
	assert.equal(isExposedBackend('openai-sol'), true);
	assert.equal(isExposedBackend('openai-astra'), true);
	assert.equal(isExposedBackend('agent'), true);
	assert.equal(isExposedBackend('claude'), false);
	assert.equal(isExposedBackend('grok'), false);
	assert.equal(isExposedBackend('gemini-flash'), false);
	assert.equal(isExposedBackend('openai'), false);
	assert.equal(isExposedBackend('openai-luna'), false);
});

test('stale or hidden model ids fall back to GPT 6.1 Sol', () => {
	assert.equal(resolvePublicBackend('openai-sol'), 'openai-sol');
	assert.equal(resolvePublicBackend('openai-astra'), 'openai-astra');
	assert.equal(resolvePublicBackend('agent'), 'agent');
	assert.equal(resolvePublicBackend('claude'), 'openai-sol');
	assert.equal(resolvePublicBackend('claude-sonnet-55'), 'openai-sol');
	assert.equal(resolvePublicBackend('grok'), 'openai-sol');
	assert.equal(resolvePublicBackend('gemini-flash'), 'openai-sol');
	assert.equal(resolvePublicBackend('openai'), 'openai-sol');
	assert.equal(resolvePublicBackend('openai-6-sol'), 'openai-sol');
	assert.equal(resolvePublicBackend('openai-luna'), 'openai-sol');
	assert.equal(resolvePublicBackend(''), 'openai-sol');
	assert.equal(resolvePublicBackend('ollama'), 'openai-sol');
	assert.equal(resolvePublicBackend('claude', 'claude'), 'openai-sol');
});

test('exposedBackendEntries keeps catalog order and drops hidden keys', () => {
	const entries = exposedBackendEntries({
		claude: { label: 'Claude' },
		'openai-sol': { label: 'GPT6.1 Sol' },
		'openai-astra': { label: 'GPT6.3 Astra' },
		grok: { label: 'Grok' },
		agent: { label: 'External agent' },
	});
	assert.deepEqual(entries.map(([id]) => id), ['openai-sol', 'openai-astra', 'agent']);
});

test('a chatbot turn with a hidden model uses GPT 6.1 Sol', () => {
	for (const model of ['claude', 'claude-sonnet-55', 'grok', 'gemini-flash', 'openai', 'openai-luna']) {
		const prepared = prepareChatbotTurn({}, {
			systemPrompt: 'Be brief.',
			model,
			messages: [{ role: 'user', content: 'Hi' }],
		}, '1.2.3.4');
		assert.equal(prepared.backend, 'openai-sol', model);
	}
});

test('a chatbot turn can keep GPT 6.3 Astra', () => {
	const prepared = prepareChatbotTurn({}, {
		systemPrompt: 'Be brief.',
		model: 'openai-astra',
		messages: [{ role: 'user', content: 'Hi' }],
	}, '1.2.3.4');
	assert.equal(prepared.backend, 'openai-astra');
});

test('public token budget lists only providers behind exposed backends', async () => {
	const env = {
		SCENES: {
			get: async () => JSON.stringify({
				openai: { remaining: 10, remainingCheckedAt: 1 },
				anthropic: { remaining: 20, remainingCheckedAt: 1 },
			}),
			put: async () => {},
		},
	};
	const report = await publicBudget(env, null, {
		'openai-sol': { label: 'GPT6.1 Sol', provider: 'openai', available: true },
		'openai-astra': { label: 'GPT6.3 Astra', provider: 'openai', available: true },
		agent: { label: 'External agent', provider: 'agent', available: true },
	});
	assert.deepEqual(Object.keys(report.providers), ['openai']);
	assert.equal(report.models['openai-sol'].provider, 'openai');
	assert.equal(report.models['openai-astra'].provider, 'openai');
	assert.equal(report.models.claude, undefined);
	assert.equal(report.providers.anthropic, undefined);
});
