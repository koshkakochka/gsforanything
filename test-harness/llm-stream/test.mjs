// Mocked provider streams: tokens arrive incrementally, vr-exec runs only when
// the fence closes, and abort stops the reader. No network.
import assert from 'node:assert/strict';
import {
	closedThemeBlocks,
	closedVrExecBodies,
	createAnthropicReducer,
	createResponsesReducer,
	normalizeResponsesStream,
	createOpenAIReducer,
	createOllamaReducer,
	createVrExecQueue,
	encodeSseEvent,
	eventsFromLegacyChat,
	isAbortError,
	iterateNormalizedSse,
	liveSceneDisplay,
	normalizeAnthropicStream,
	normalizeOpenAIStream,
	normalizeOllamaStream,
	openVrExecPreview,
} from '../../site-source/llmStream.js';

function streamFrom(chunks, { gapMs = 0 } = {}) {
	let i = 0;
	return new ReadableStream({
		async pull(controller) {
			if (i >= chunks.length) {
				controller.close();
				return;
			}
			if (gapMs) await new Promise((resolve) => setTimeout(resolve, gapMs));
			controller.enqueue(new TextEncoder().encode(chunks[i++]));
		},
	});
}

async function collect(gen) {
	const out = [];
	for await (const event of gen) out.push(event);
	return out;
}

const openai = [
	'data: {"choices":[{"delta":{"content":"Hello"}}]}\n',
	'\ndata: {"choices":[{"delta":{"content":" there"}}]}\n\n',
	'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"id":"call_1","function":{"name":"look","arguments":""}}]}}]}\n\n',
	'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"function":{"arguments":"{\\"dir\\":"}}]}}]}\n\n',
	'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"function":{"arguments":"\\"up\\"}"}}]}}]}\n\n',
	'data: {"choices":[{"finish_reason":"tool_calls"}],"usage":{"prompt_tokens":3,"completion_tokens":4}}\n\n',
	'data: [DONE]\n\n',
];

{
	const events = [];
	const reducer = createOpenAIReducer();
	let buf = '';
	for (const chunk of openai) {
		buf += chunk;
		let nl;
		while ((nl = buf.indexOf('\n')) >= 0) {
			const line = buf.slice(0, nl).replace(/\r$/, '');
			buf = buf.slice(nl + 1);
			if (!line.startsWith('data:')) continue;
			events.push(...reducer.push(line.slice(5).trimStart()));
		}
	}
	events.push(...reducer.finish());
	assert.deepEqual(events.map((event) => event.type), ['delta', 'delta', 'tool_call', 'done']);
	assert.equal(events[0].text, 'Hello');
	assert.equal(events[1].text, ' there');
	assert.equal(events[2].name, 'look');
	assert.deepEqual(events[2].arguments, { dir: 'up' });
	assert.equal(events[3].usage.inputTokens, 3);
	assert.equal(events[3].usage.outputTokens, 4);
	const toolAt = events.findIndex((event) => event.type === 'tool_call');
	assert.ok(toolAt > 1, 'tool call waits until the argument JSON is complete');
}

{
	const events = await collect(normalizeOpenAIStream(streamFrom(openai, { gapMs: 5 })));
	assert.deepEqual(events.filter((event) => event.type === 'delta').map((event) => event.text), ['Hello', ' there']);
}

{
	const reducer = createResponsesReducer();
	const events = [];
	for (const data of [
		'{"type":"response.output_text.delta","delta":"Hi"}',
		'{"type":"response.output_item.added","output_index":1,"item":{"type":"function_call","id":"fc_1","call_id":"call_9","name":"look"}}',
		'{"type":"response.function_call_arguments.delta","item_id":"fc_1","delta":"{\\"n\\":"}',
		'{"type":"response.function_call_arguments.done","item_id":"fc_1","arguments":"{\\"n\\":1}"}',
		'{"type":"response.completed","response":{"usage":{"input_tokens":2,"output_tokens":3}}}',
	]) events.push(...reducer.push(data));
	assert.deepEqual(events.map((event) => event.type), ['delta', 'tool_call', 'done']);
	assert.equal(events[0].text, 'Hi');
	assert.equal(events[1].name, 'look');
	assert.deepEqual(events[1].arguments, { n: 1 });
	assert.equal(events[1].id, 'call_9');
	const streamed = await collect(normalizeResponsesStream(streamFrom(['data: {"type":"response.output_text.delta","delta":"Yo"}\n\n', 'data: {"type":"response.completed","response":{}}\n\n'])));
	assert.equal(streamed[0].text, 'Yo');
	assert.equal(streamed.at(-1).type, 'done');
}

{
	const raw = [
		'event: content_block_start\n',
		'data: {"type":"content_block_start","index":0,"content_block":{"type":"text","text":""}}\n\n',
		'event: content_block_delta\n',
		'data: {"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"Hi"}}\n\n',
		'event: content_block_delta\n',
		'data: {"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"!"}}\n\n',
		'event: content_block_stop\n',
		'data: {"type":"content_block_stop","index":0}\n\n',
		'event: content_block_start\n',
		'data: {"type":"content_block_start","index":1,"content_block":{"type":"tool_use","id":"toolu_1","name":"ping","input":{}}}\n\n',
		'event: content_block_delta\n',
		'data: {"type":"content_block_delta","index":1,"delta":{"type":"input_json_delta","partial_json":"{\\"ok\\":"}}\n\n',
		'event: content_block_delta\n',
		'data: {"type":"content_block_delta","index":1,"delta":{"type":"input_json_delta","partial_json":"true}"}}\n\n',
		'event: content_block_stop\n',
		'data: {"type":"content_block_stop","index":1}\n\n',
		'event: message_delta\n',
		'data: {"type":"message_delta","delta":{"stop_reason":"tool_use"},"usage":{"output_tokens":6}}\n\n',
		'event: message_stop\n',
		'data: {"type":"message_stop"}\n\n',
	].join('');
	const reducer = createAnthropicReducer();
	const events = [];
	for (const line of raw.split('\n')) {
		if (line.startsWith('data:')) events.push(...reducer.push(line.slice(5).trimStart()));
	}
	assert.deepEqual(events.map((event) => event.type), ['delta', 'delta', 'tool_call', 'done']);
	assert.equal(events[0].text + events[1].text, 'Hi!');
	assert.equal(events[2].name, 'ping');
	assert.deepEqual(events[2].arguments, { ok: true });
	assert.equal(events[3].usage.outputTokens, 6);
	assert.equal(events[3].stopReason, 'tool_use');
	const streamed = await collect(normalizeAnthropicStream(streamFrom([raw.slice(0, 80), raw.slice(80)])));
	assert.equal(streamed.filter((event) => event.type === 'delta').map((event) => event.text).join(''), 'Hi!');
}

{
	const lines = [
		'{"message":{"content":"A"},"done":false}\n',
		'{"message":{"content":" cube"},"done":false}\n',
		'{"message":{"content":"","tool_calls":[{"function":{"name":"add","arguments":{"n":1}}}]},"done":true,"prompt_eval_count":2,"eval_count":5}\n',
	];
	const reducer = createOllamaReducer();
	const events = lines.flatMap((line) => reducer.pushLine(line));
	assert.deepEqual(events.map((event) => event.type), ['delta', 'delta', 'tool_call', 'done']);
	assert.equal(events[2].name, 'add');
	assert.deepEqual(events[2].arguments, { n: 1 });
	const streamed = await collect(normalizeOllamaStream(streamFrom(lines.map((line) => line.slice(0, 8)).concat([lines.join('').slice(8)]))));
	assert.ok(streamed.some((event) => event.type === 'delta'));
	assert.ok(streamed.some((event) => event.type === 'done'));
}

{
	const partial = 'Sure.\n```vr-exec\nconst box = new THREE.Mesh();\nbox.name = "streamCube";\n';
	assert.deepEqual(closedVrExecBodies(partial), []);
	assert.equal(openVrExecPreview(partial).includes('streamCube'), true);
	assert.equal(liveSceneDisplay(partial).includes('```vr-exec'), true);
	assert.equal(liveSceneDisplay(partial).includes('streamCube'), true);
	assert.equal(liveSceneDisplay(partial).includes('Writing code'), false);
	const queue = createVrExecQueue();
	assert.deepEqual(queue.fresh(partial), []);
	const closed = `${partial}scene.add(box);\n\`\`\`\nDone.`;
	const fresh = queue.fresh(closed);
	assert.deepEqual(fresh, ['const box = new THREE.Mesh();\nbox.name = "streamCube";\nscene.add(box);']);
	assert.deepEqual(queue.fresh(closed + ' more'), []);
	assert.equal(liveSceneDisplay(closed).includes('[Executed code block 1]'), true);
	assert.equal(closedVrExecBodies('```vr-exec\nconst a = 1;\n``').length, 0, 'two backticks do not close a fence');
}

{
	const partialJson = 'Look:\n```theme-json\n{"name":"Moss","cssVars":{"--dchat-bg":"green"';
	assert.deepEqual(closedThemeBlocks(partialJson), []);
	const closedJson = `${partialJson}}\n}\n\`\`\`\n`;
	const themes = closedThemeBlocks(closedJson);
	assert.equal(themes.length, 1);
	assert.equal(themes[0].cssVars['--dchat-bg'], 'green');
	assert.deepEqual(closedThemeBlocks('```theme-json\n{not json\n```'), []);
	const css = closedThemeBlocks('```theme-css\n#desktop-chat { color: red; }\n```');
	assert.equal(css[0].cssOnly, true);
	assert.match(css[0].customCSS, /color: red/);
}

{
	const legacy = eventsFromLegacyChat({ content: [{ text: 'all at once' }], toolCalls: [{ id: 'c', name: 'x', arguments: { a: 1 } }] });
	assert.deepEqual(legacy.map((event) => event.type), ['delta', 'tool_call', 'done']);
	const response = new Response(JSON.stringify({ content: [{ text: 'fallback' }] }), {
		status: 200,
		headers: { 'content-type': 'application/json' },
	});
	const events = await collect(iterateNormalizedSse(response));
	assert.equal(events[0].text, 'fallback');
	assert.equal(events.at(-1).type, 'done');
}

{
	const chunks = ['data: {"type":"delta","text":"One"}\n\n', 'data: {"type":"delta","text":" two"}\n\n'];
	let pulls = 0;
	let cancelled = false;
	const hanging = new ReadableStream({
		async pull(controller) {
			pulls += 1;
			if (pulls === 1) {
				controller.enqueue(new TextEncoder().encode(chunks[0]));
				return;
			}
			await new Promise((resolve) => {
				const timer = setInterval(() => {
					if (cancelled) {
						clearInterval(timer);
						resolve();
					}
				}, 5);
			});
			controller.close();
		},
		cancel() { cancelled = true; },
	});
	const response = new Response(hanging, { headers: { 'content-type': 'text/event-stream' } });
	const abort = new AbortController();
	const seen = [];
	let caught = null;
	const task = (async () => {
		try {
			for await (const event of iterateNormalizedSse(response, abort.signal)) {
				seen.push(event);
				if (seen.length === 1) abort.abort();
			}
		} catch (err) {
			caught = err;
		}
	})();
	await task;
	assert.equal(seen.length, 1);
	assert.equal(seen[0].text, 'One');
	assert.equal(isAbortError(caught), true);
	assert.equal(encodeSseEvent({ type: 'delta', text: 'Hi' }), 'data: {"type":"delta","text":"Hi"}\n\n');
}

{
	const chunks = [];
	const upstream = [
		'data: {"choices":[{"delta":{"content":"Hello"}}]}\n\n',
		'data: {"choices":[{"delta":{"content":" there"}}]}\n\n',
		'data: [DONE]\n\n',
	];
	for await (const event of normalizeOpenAIStream(streamFrom(upstream))) chunks.push(encodeSseEvent(event));
	const back = await collect(iterateNormalizedSse(new Response(streamFrom(chunks), { headers: { 'content-type': 'text/event-stream' } })));
	assert.equal(back.filter((event) => event.type === 'delta').map((event) => event.text).join(''), 'Hello there');
	assert.equal(back.at(-1).type, 'done');
}

console.log('llm-stream unit tests passed');
