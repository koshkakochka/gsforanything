// Normalized model streaming. Providers speak different SSE / NDJSON dialects.
// This module turns them into one event shape and knows when a fenced block
// is finished, so the client can paint tokens and run code only after the
// closing fence. A partial fence is never reported as complete.
//
// Events: {type:'delta', text} | {type:'tool_call', id, name, arguments}
//       | {type:'done', usage} | {type:'error', message}
//
// Providers that stream here: OpenAI (including GPT 6.1 Sol), xAI (OpenAI-compatible),
// Anthropic, Gemini, Ollama NDJSON, and Cloudflare Workers AI. The non-streaming
// JSON reply stays a fallback: iterateNormalizedSse turns it into one delta plus done.

export function encodeSseEvent(event) {
	return `data: ${JSON.stringify(event)}\n\n`;
}

export function sseHeaders() {
	return {
		'content-type': 'text/event-stream; charset=utf-8',
		'cache-control': 'no-cache, no-transform',
		'x-accel-buffering': 'no',
	};
}

function abortError() {
	const err = new Error('Aborted');
	err.name = 'AbortError';
	return err;
}

function usageFromOpenAI(usage) {
	if (!usage || typeof usage !== 'object') return null;
	return {
		inputTokens: usage.prompt_tokens ?? usage.input_tokens ?? null,
		outputTokens: usage.completion_tokens ?? usage.output_tokens ?? null,
	};
}

function parseToolArgs(raw) {
	if (raw && typeof raw === 'object' && !Array.isArray(raw)) return raw;
	const text = String(raw || '').trim();
	if (!text) return {};
	try {
		const parsed = JSON.parse(text);
		if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed;
	} catch { /* still streaming or invalid */ }
	return null;
}

export function createOpenAIReducer() {
	const tools = new Map();
	let usage = null;
	let finished = false;
	const flushTools = () => {
		const events = [];
		for (const [index, call] of tools) {
			if (call.emitted || !call.name) continue;
			call.emitted = true;
			const args = parseToolArgs(call.arguments);
			if (!args) continue;
			events.push({ type: 'tool_call', id: call.id || `tool_${index}`, name: call.name, arguments: args });
		}
		return events;
	};
	return {
		push(dataStr) {
			const events = [];
			if (dataStr === '[DONE]') {
				if (!finished) {
					finished = true;
					events.push(...flushTools(), { type: 'done', usage });
				}
				return events;
			}
			let json;
			try { json = JSON.parse(dataStr); } catch { return events; }
			if (json.error) {
				const message = json.error.message || json.error || 'The model returned an error.';
				events.push({ type: 'error', message: String(message).slice(0, 300) });
				return events;
			}
			const choice = json.choices?.[0];
			const delta = choice?.delta || {};
			if (typeof delta.content === 'string' && delta.content) events.push({ type: 'delta', text: delta.content });
			else if (typeof choice?.text === 'string' && choice.text) events.push({ type: 'delta', text: choice.text });
			if (Array.isArray(delta.tool_calls)) {
				for (const call of delta.tool_calls) {
					const index = Number.isInteger(call.index) ? call.index : 0;
					const cur = tools.get(index) || { id: '', name: '', arguments: '', emitted: false };
					if (call.id) cur.id = call.id;
					const fn = call.function || {};
					if (fn.name) cur.name += fn.name;
					if (typeof fn.arguments === 'string') cur.arguments += fn.arguments;
					else if (fn.arguments && typeof fn.arguments === 'object') cur.arguments = JSON.stringify(fn.arguments);
					tools.set(index, cur);
				}
			}
			if (json.usage) usage = usageFromOpenAI(json.usage);
			return events;
		},
		finish() {
			if (finished) return [];
			finished = true;
			return [...flushTools(), { type: 'done', usage }];
		},
	};
}

export function createAnthropicReducer() {
	const blocks = new Map();
	let usage = null;
	let stopReason = null;
	let finished = false;
	return {
		push(dataStr) {
			const events = [];
			let json;
			try { json = JSON.parse(dataStr); } catch { return events; }
			if (json.type === 'error' || json.error) {
				const message = json.error?.message || json.error || 'The model returned an error.';
				events.push({ type: 'error', message: String(message).slice(0, 300) });
				return events;
			}
			if (json.type === 'message_start' && json.message?.usage) {
				usage = {
					inputTokens: json.message.usage.input_tokens ?? null,
					outputTokens: json.message.usage.output_tokens ?? null,
				};
			}
			if (json.type === 'content_block_start') {
				const block = json.content_block || {};
				blocks.set(json.index, { type: block.type || 'text', id: block.id || '', name: block.name || '', json: '' });
				if (block.type === 'text' && block.text) events.push({ type: 'delta', text: block.text });
			}
			if (json.type === 'content_block_delta') {
				const cur = blocks.get(json.index) || { type: 'text', id: '', name: '', json: '' };
				const delta = json.delta || {};
				if (delta.type === 'text_delta' && delta.text) events.push({ type: 'delta', text: delta.text });
				if (delta.type === 'input_json_delta' && delta.partial_json) cur.json += delta.partial_json;
				blocks.set(json.index, cur);
			}
			if (json.type === 'content_block_stop') {
				const cur = blocks.get(json.index);
				if (cur && cur.type === 'tool_use' && cur.name) {
					const args = parseToolArgs(cur.json);
					if (args) events.push({ type: 'tool_call', id: cur.id || `tool_${json.index}`, name: cur.name, arguments: args });
				}
			}
			if (json.type === 'message_delta') {
				if (json.delta?.stop_reason) stopReason = json.delta.stop_reason;
				if (json.usage) {
					usage = usage || { inputTokens: null, outputTokens: null };
					if (json.usage.output_tokens != null) usage.outputTokens = json.usage.output_tokens;
					if (json.usage.input_tokens != null) usage.inputTokens = json.usage.input_tokens;
				}
			}
			if (json.type === 'message_stop') {
				finished = true;
				events.push({ type: 'done', usage, ...(stopReason ? { stopReason } : {}) });
			}
			return events;
		},
		finish() {
			if (finished) return [];
			finished = true;
			return [{ type: 'done', usage, ...(stopReason ? { stopReason } : {}) }];
		},
	};
}

// Gemini streamGenerateContent sends one GenerateContentResponse per SSE
// event. Text parts are incremental. Thought parts are not shown.
export function createGeminiReducer() {
	let usage = null;
	let finished = false;
	const seenCalls = new Set();
	return {
		push(dataStr) {
			const events = [];
			let json;
			try { json = JSON.parse(dataStr); } catch { return events; }
			if (Array.isArray(json)) json = json[0] || {};
			if (json.error) {
				const message = json.error.message || json.error || 'The model returned an error.';
				events.push({ type: 'error', message: String(message).slice(0, 300) });
				return events;
			}
			const usageMeta = json.usageMetadata;
			if (usageMeta && typeof usageMeta === 'object') {
				usage = {
					inputTokens: usageMeta.promptTokenCount ?? null,
					outputTokens: (usageMeta.candidatesTokenCount ?? 0) + (usageMeta.thoughtsTokenCount ?? 0),
				};
			}
			const parts = json.candidates?.[0]?.content?.parts;
			if (Array.isArray(parts)) {
				for (const part of parts) {
					if (part?.thought) continue;
					if (typeof part?.text === 'string' && part.text) events.push({ type: 'delta', text: part.text });
					const call = part?.functionCall;
					if (call?.name) {
						const id = String(call.id || call.name);
						if (!seenCalls.has(id)) {
							seenCalls.add(id);
							const args = call.args && typeof call.args === 'object' && !Array.isArray(call.args) ? call.args : {};
							events.push({
								type: 'tool_call',
								id,
								name: String(call.name),
								arguments: args,
								...(part.thoughtSignature ? { thoughtSignature: part.thoughtSignature } : {}),
							});
						}
					}
				}
			}
			const reason = json.candidates?.[0]?.finishReason;
			if (reason && reason !== 'FINISH_REASON_UNSPECIFIED') {
				finished = true;
				events.push({ type: 'done', usage });
			}
			return events;
		},
		finish() {
			if (finished) return [];
			finished = true;
			return [{ type: 'done', usage }];
		},
	};
}

export function createOllamaReducer() {
	let usage = null;
	let finished = false;
	return {
		pushLine(line) {
			const events = [];
			const trimmed = String(line || '').trim();
			if (!trimmed) return events;
			let json;
			try { json = JSON.parse(trimmed); } catch { return events; }
			if (json.error) {
				const message = typeof json.error === 'string' ? json.error : (json.error.message || 'Ollama error');
				events.push({ type: 'error', message: String(message).slice(0, 300) });
				return events;
			}
			const content = json.message?.content;
			if (typeof content === 'string' && content) events.push({ type: 'delta', text: content });
			const calls = json.message?.tool_calls;
			if (Array.isArray(calls)) {
				for (const call of calls) {
					const name = call.function?.name || call.name;
					if (!name) continue;
					const args = parseToolArgs(call.function?.arguments ?? call.arguments ?? {});
					if (!args) continue;
					events.push({ type: 'tool_call', id: call.id || name, name, arguments: args });
				}
			}
			if (json.done) {
				finished = true;
				usage = {
					inputTokens: json.prompt_eval_count ?? null,
					outputTokens: json.eval_count ?? null,
				};
				events.push({ type: 'done', usage });
			}
			return events;
		},
		finish() {
			if (finished) return [];
			finished = true;
			return [{ type: 'done', usage }];
		},
	};
}

export function createWorkersAiReducer() {
	let usage = null;
	let finished = false;
	return {
		push(dataStr) {
			const events = [];
			if (dataStr === '[DONE]') {
				if (!finished) {
					finished = true;
					events.push({ type: 'done', usage });
				}
				return events;
			}
			let json;
			try { json = JSON.parse(dataStr); } catch { return events; }
			const text = typeof json.response === 'string' ? json.response : (typeof json.token === 'string' ? json.token : '');
			if (text) events.push({ type: 'delta', text });
			if (json.usage) usage = usageFromOpenAI(json.usage);
			return events;
		},
		finish() {
			if (finished) return [];
			finished = true;
			return [{ type: 'done', usage }];
		},
	};
}

function readOrAbort(reader, signal) {
	if (!signal) return reader.read();
	if (signal.aborted) {
		reader.cancel().catch(() => {});
		return Promise.reject(abortError());
	}
	return new Promise((resolve, reject) => {
		const onAbort = () => {
			reader.cancel().catch(() => {});
			reject(abortError());
		};
		signal.addEventListener('abort', onAbort, { once: true });
		reader.read().then((result) => {
			signal.removeEventListener('abort', onAbort);
			resolve(result);
		}, (err) => {
			signal.removeEventListener('abort', onAbort);
			reject(err);
		});
	});
}

async function* readChunks(readable, signal) {
	const reader = readable.getReader();
	const decoder = new TextDecoder();
	try {
		while (true) {
			if (signal?.aborted) throw abortError();
			const { value, done } = await readOrAbort(reader, signal);
			if (done) break;
			yield decoder.decode(value, { stream: true });
		}
	} finally {
		try {
			if (signal?.aborted) await reader.cancel();
		} catch { /* already cancelled */ }
		try { reader.releaseLock(); } catch { /* already released */ }
	}
}

async function* linesFrom(readable, signal) {
	let buf = '';
	for await (const chunk of readChunks(readable, signal)) {
		buf += chunk;
		let nl;
		while ((nl = buf.indexOf('\n')) >= 0) {
			yield buf.slice(0, nl).replace(/\r$/, '');
			buf = buf.slice(nl + 1);
		}
	}
	if (buf) yield buf.replace(/\r$/, '');
}

export function createResponsesReducer() {
	const calls = new Map();
	let usage = null;
	let finished = false;
	const flush = () => {
		const events = [];
		for (const [key, call] of calls) {
			if (call.emitted || !call.name) continue;
			call.emitted = true;
			const args = parseToolArgs(call.arguments);
			if (!args) continue;
			events.push({ type: 'tool_call', id: call.id || String(key), name: call.name, arguments: args });
		}
		return events;
	};
	return {
		push(dataStr) {
			const events = [];
			let json;
			try { json = JSON.parse(dataStr); } catch { return events; }
			if (json.type === 'error' || json.error) {
				const message = json.error?.message || json.message || 'The model returned an error.';
				events.push({ type: 'error', message: String(message).slice(0, 300) });
				return events;
			}
			if (json.type === 'response.output_text.delta' && json.delta) events.push({ type: 'delta', text: json.delta });
			if (json.type === 'response.output_item.added' && json.item?.type === 'function_call') {
				const id = json.item.call_id || json.item.id || `tool_${json.output_index || 0}`;
				calls.set(json.item.id || id, { id, name: json.item.name || '', arguments: json.item.arguments || '', emitted: false });
			}
			if (json.type === 'response.function_call_arguments.delta' || json.type === 'response.function_call_arguments.done') {
				const key = json.item_id || json.output_index || 0;
				const cur = calls.get(key) || { id: json.item_id || `tool_${key}`, name: json.name || '', arguments: '', emitted: false };
				if (json.type === 'response.function_call_arguments.done' && json.arguments) cur.arguments = json.arguments;
				else if (json.delta) cur.arguments += json.delta;
				if (json.name) cur.name = json.name;
				calls.set(key, cur);
			}
			const usageBlock = json.response?.usage || json.usage;
			if (usageBlock && (json.type === 'response.completed' || json.type === 'response.done')) {
				usage = { inputTokens: usageBlock.input_tokens ?? null, outputTokens: usageBlock.output_tokens ?? null };
			}
			if (json.type === 'response.completed' || json.type === 'response.done') {
				finished = true;
				events.push(...flush(), { type: 'done', usage });
			}
			return events;
		},
		finish() {
			if (finished) return [];
			finished = true;
			return [...flush(), { type: 'done', usage }];
		},
	};
}

export async function* normalizeOpenAIStream(readable, signal) {
	const reducer = createOpenAIReducer();
	for await (const line of linesFrom(readable, signal)) {
		if (!line.startsWith('data:')) continue;
		const data = line.slice(5).trimStart();
		if (!data) continue;
		for (const event of reducer.push(data)) yield event;
	}
	for (const event of reducer.finish()) yield event;
}

export async function* normalizeResponsesStream(readable, signal) {
	const reducer = createResponsesReducer();
	for await (const line of linesFrom(readable, signal)) {
		if (!line.startsWith('data:')) continue;
		const data = line.slice(5).trimStart();
		if (!data || data === '[DONE]') continue;
		for (const event of reducer.push(data)) yield event;
	}
	for (const event of reducer.finish()) yield event;
}

export async function* normalizeGeminiStream(readable, signal) {
	const reducer = createGeminiReducer();
	for await (const line of linesFrom(readable, signal)) {
		if (!line.startsWith('data:')) continue;
		const data = line.slice(5).trimStart();
		if (!data) continue;
		for (const event of reducer.push(data)) yield event;
	}
	for (const event of reducer.finish()) yield event;
}

export async function* normalizeAnthropicStream(readable, signal) {
	const reducer = createAnthropicReducer();
	for await (const line of linesFrom(readable, signal)) {
		if (!line.startsWith('data:')) continue;
		const data = line.slice(5).trimStart();
		if (!data) continue;
		for (const event of reducer.push(data)) yield event;
	}
	for (const event of reducer.finish()) yield event;
}

export async function* normalizeOllamaStream(readable, signal) {
	const reducer = createOllamaReducer();
	for await (const line of linesFrom(readable, signal)) {
		for (const event of reducer.pushLine(line)) yield event;
	}
	for (const event of reducer.finish()) yield event;
}

export async function* normalizeWorkersAiStream(readable, signal) {
	const reducer = createWorkersAiReducer();
	for await (const line of linesFrom(readable, signal)) {
		if (!line.startsWith('data:')) continue;
		const data = line.slice(5).trimStart();
		if (!data) continue;
		for (const event of reducer.push(data)) yield event;
	}
	for (const event of reducer.finish()) yield event;
}

export function legacyChatText(data) {
	if (!data) return '';
	if (typeof data === 'string') return data;
	if (typeof data.text === 'string' && data.text) return data.text;
	if (typeof data.content === 'string') return data.content;
	const blocks = Array.isArray(data.content) ? data.content : [];
	const block = blocks.find((part) => part && typeof part.text === 'string' && part.text);
	return block ? block.text : '';
}

export function eventsFromLegacyChat(data) {
	const events = [];
	const text = legacyChatText(data);
	if (text) events.push({ type: 'delta', text });
	const calls = Array.isArray(data?.toolCalls) ? data.toolCalls : [];
	for (const call of calls) {
		if (!call?.name) continue;
		const args = parseToolArgs(call.arguments) || {};
		events.push({ type: 'tool_call', id: String(call.id || call.name), name: String(call.name), arguments: args });
	}
	const usage = data?.usage && typeof data.usage === 'object' ? data.usage : null;
	events.push({ type: 'done', usage });
	return events;
}

export async function* iterateNormalizedSse(response, signal) {
	const ct = (response.headers.get('content-type') || '').toLowerCase();
	if (!ct.includes('text/event-stream')) {
		const text = await response.text();
		let data = {};
		try { data = text ? JSON.parse(text) : {}; } catch {
			throw new Error(`Server returned non-JSON (${response.status}): ${text.slice(0, 120)}`);
		}
		if (!response.ok) {
			const message = data?.error?.message || data?.error || `API error: ${response.status}`;
			throw new Error(typeof message === 'string' ? message : `API error: ${response.status}`);
		}
		yield* eventsFromLegacyChat(data);
		return;
	}
	if (!response.body) throw new Error(`API error: ${response.status}`);
	for await (const line of linesFrom(response.body, signal)) {
		if (!line.startsWith('data:')) continue;
		const data = line.slice(5).trimStart();
		if (!data || data === '[DONE]') continue;
		let event;
		try { event = JSON.parse(data); } catch { continue; }
		if (!event || typeof event !== 'object' || !event.type) continue;
		yield event;
		if (event.type === 'error' && !response.ok) throw new Error(event.message || `API error: ${response.status}`);
	}
}

// Fenced blocks. `complete` entries have a closing fence. `open` is the tail
// that has not closed yet (or a header that has not even reached its newline).
// Callers must run only `complete` bodies.
export function scanFences(text, acceptTag) {
	const source = String(text ?? '');
	const complete = [];
	let open = null;
	let i = 0;
	while (i < source.length) {
		const start = source.indexOf('```', i);
		if (start < 0) break;
		const after = start + 3;
		const nl = source.indexOf('\n', after);
		if (nl < 0) {
			open = { tag: source.slice(after).replace(/\r/g, '').trim(), body: '', header: true };
			break;
		}
		const tag = source.slice(after, nl).replace(/\r/g, '').trim();
		const close = source.indexOf('```', nl + 1);
		if (close < 0) {
			open = { tag, body: source.slice(nl + 1), header: false };
			break;
		}
		if (!acceptTag || acceptTag(tag)) complete.push({ tag, body: source.slice(nl + 1, close).replace(/\s+$/, '') });
		i = close + 3;
	}
	return { complete, open };
}

export function closedVrExecBodies(text) {
	return scanFences(text, (tag) => tag === 'vr-exec').complete.map((block) => block.body.trim()).filter(Boolean);
}

export function openVrExecPreview(text) {
	const { open } = scanFences(text, (tag) => tag === 'vr-exec');
	if (!open || open.header || open.tag !== 'vr-exec') return null;
	return open.body;
}

export function liveSceneDisplay(text) {
	const raw = String(text ?? '');
	const { open } = scanFences(raw, (tag) => tag === 'vr-exec');
	let body = raw;
	if (open && !open.header && open.tag === 'vr-exec') {
		const at = raw.lastIndexOf('```vr-exec');
		if (at >= 0) body = `${raw.slice(0, at)}[Writing code…]`;
	}
	let n = 0;
	body = body.replace(/```vr-exec\n([\s\S]*?)```/g, () => `[Executed code block ${++n}]`);
	return body.trim();
}

export function createVrExecQueue() {
	let ran = 0;
	return {
		fresh(text) {
			const blocks = scanFences(text, (tag) => tag === 'vr-exec').complete;
			const next = blocks.slice(ran);
			ran = blocks.length;
			return next.map((block) => block.body.trim()).filter(Boolean);
		},
	};
}

export function closedThemeBlocks(text) {
	const themes = [];
	for (const block of scanFences(text, (tag) => tag === 'theme-json').complete) {
		try {
			const obj = JSON.parse(block.body.trim());
			if (obj && obj.cssVars && typeof obj.cssVars === 'object' && !Array.isArray(obj.cssVars)) {
				themes.push({
					name: typeof obj.name === 'string' && obj.name ? obj.name : 'AI Theme',
					cssVars: obj.cssVars,
					customCSS: typeof obj.customCSS === 'string' ? obj.customCSS : '',
				});
			}
		} catch { /* closed fence with invalid JSON is not applied */ }
	}
	for (const block of scanFences(text, (tag) => tag === 'theme-css').complete) {
		themes.push({ cssOnly: true, customCSS: block.body.trim() });
	}
	return themes;
}

export function isAbortError(err) {
	return err?.name === 'AbortError';
}
