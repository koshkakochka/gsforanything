import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
	GEMINI_FLASH_MODEL,
	geminiErrorMessage,
	geminiRequestBody,
	sanitizeGeminiSchema,
	geminiUrl,
	normalizeGeminiResponse,
} from '../../site-source/geminiChat.js';
import { createGeminiReducer, normalizeGeminiStream } from '../../site-source/llmStream.js';

test('Gemini Flash uses the current Flash model id', () => {
	assert.equal(GEMINI_FLASH_MODEL, 'gemini-3.8-flash');
	assert.match(geminiUrl(GEMINI_FLASH_MODEL, false), /models\/gemini-3\.8-flash:generateContent$/);
	assert.match(geminiUrl(GEMINI_FLASH_MODEL, true), /streamGenerateContent\?alt=sse$/);
});

test('a Gemini request carries the system prompt, turns, images, and tools', () => {
	const body = geminiRequestBody('You write scenes.', [
		{ role: 'user', content: [{ text: 'look' }, { inlineData: { mimeType: 'image/png', data: 'abc' } }] },
		{ role: 'assistant', content: 'ok', toolCalls: [{ id: 'c1', name: 'gs_setting', arguments: { op: 'get' }, thoughtSignature: 'sig' }] },
		{ role: 'tool', toolCallId: 'c1', name: 'gs_setting', content: 'night' },
	], 1024, [{ name: 'gs_setting', description: 'Change a setting', parameters: { type: 'object' } }]);
	assert.equal(body.systemInstruction.parts[0].text, 'You write scenes.');
	assert.equal(body.contents[0].role, 'user');
	assert.equal(body.contents[0].parts[1].inlineData.data, 'abc');
	assert.equal(body.contents[1].role, 'model');
	assert.equal(body.contents[1].parts[1].functionCall.name, 'gs_setting');
	assert.equal(body.contents[1].parts[1].thoughtSignature, 'sig');
	assert.equal(body.contents[2].parts[0].functionResponse.response.result, 'night');
	assert.equal(body.tools[0].functionDeclarations[0].name, 'gs_setting');
	assert.equal(body.generationConfig.maxOutputTokens, 1024);
});

test('a Gemini reply keeps visible text, tool calls, and token counts', () => {
	const normalized = normalizeGeminiResponse({
		candidates: [{
			content: {
				parts: [
					{ text: 'hidden plan', thought: true },
					{ text: 'Here is the cube.' },
					{ functionCall: { id: 'c1', name: 'gs_setting', args: { op: 'set' } }, thoughtSignature: 'sig' },
				],
			},
		}],
		usageMetadata: { promptTokenCount: 11, candidatesTokenCount: 7, thoughtsTokenCount: 3 },
	});
	assert.equal(normalized.content[0].text, 'Here is the cube.');
	assert.equal(normalized.toolCalls[0].name, 'gs_setting');
	assert.equal(normalized.toolCalls[0].thoughtSignature, 'sig');
	assert.equal(normalized.usage.input_tokens, 11);
	assert.equal(normalized.usage.output_tokens, 10);
});

test('Gemini tool schemas drop fields the API rejects', () => {
	const cleaned = sanitizeGeminiSchema({
		$schema: 'https://json-schema.org/draft/2020-12/schema',
		type: 'object',
		additionalProperties: true,
		default: {},
		properties: {
			name: { type: ['string', 'null'], default: 'x' },
			tags: { type: 'array', items: { type: 'string', additionalProperties: false } },
			args: { type: 'object', additionalProperties: true, properties: { url: { type: 'string', $schema: 'nope' } } },
			value: { anyOf: [{ type: 'string' }, { type: 'number' }, { type: 'boolean' }], additionalProperties: true },
		},
		required: ['name'],
	});
	assert.equal(cleaned.additionalProperties, undefined);
	assert.equal(cleaned.$schema, undefined);
	assert.equal(cleaned.default, undefined);
	assert.deepEqual(cleaned.properties.name, { type: 'string', nullable: true });
	assert.equal(cleaned.properties.tags.items.additionalProperties, undefined);
	assert.equal(cleaned.properties.args.additionalProperties, undefined);
	assert.equal(cleaned.properties.args.properties.url.$schema, undefined);
	assert.equal(cleaned.properties.value.anyOf.length, 3);
	assert.equal(cleaned.properties.value.additionalProperties, undefined);
	const body = geminiRequestBody('sys', [{ role: 'user', content: 'hi' }], 32, [{
		name: 'gs_setting',
		parameters: { type: 'object', additionalProperties: true, properties: { op: { type: 'string' } } },
	}]);
	assert.equal(body.tools[0].functionDeclarations[0].parameters.additionalProperties, undefined);
	assert.equal(body.tools[0].functionDeclarations[0].parameters.properties.op.type, 'string');
});

test('a Gemini error body becomes a short message', () => {
	assert.equal(geminiErrorMessage({ error: { message: 'API key not valid' } }), 'API key not valid');
	assert.equal(geminiErrorMessage([{ error: { message: 'quota' } }]), 'quota');
});

test('a Gemini stream emits text deltas and finishes', async () => {
	const reducer = createGeminiReducer();
	const first = reducer.push(JSON.stringify({ candidates: [{ content: { parts: [{ text: 'Hel' }] } }] }));
	const second = reducer.push(JSON.stringify({
		candidates: [{ content: { parts: [{ text: 'lo' }] }, finishReason: 'STOP' }],
		usageMetadata: { promptTokenCount: 4, candidatesTokenCount: 2 },
	}));
	assert.deepEqual(first, [{ type: 'delta', text: 'Hel' }]);
	assert.equal(second[0].text, 'lo');
	assert.equal(second[1].type, 'done');
	assert.equal(second[1].usage.outputTokens, 2);

	const chunks = [
		'data: {"candidates":[{"content":{"parts":[{"text":"A"}]}}]}\n\n',
		'data: {"candidates":[{"content":{"parts":[{"text":"B"}]},"finishReason":"STOP"}]}\n\n',
	];
	let i = 0;
	const stream = new ReadableStream({
		pull(controller) {
			if (i >= chunks.length) controller.close();
			else controller.enqueue(new TextEncoder().encode(chunks[i++]));
		},
	});
	const events = [];
	for await (const event of normalizeGeminiStream(stream)) events.push(event);
	assert.deepEqual(events.map((event) => event.type), ['delta', 'delta', 'done']);
	assert.equal(events[0].text + events[1].text, 'AB');
});
