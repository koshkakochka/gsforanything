// One turn of an in-scene chatbot. The browser sends the bot's system prompt
// and the recent messages. The key stays on the worker.
import { createRateLimiter, clientIpFromHeaders } from "../site-source/sceneDescription.js";
import { DEFAULT_CLOUD_BACKEND, resolvePublicBackend } from "../site-source/llmBackends.js";
import { applyAvToMessages, cleanAvAttachments, rejectAvIfUnsupported } from "../site-source/chatMedia.js";

const chatbotLimit = createRateLimiter({ windowMs: 60_000, max: 20 });
const FALLBACK_BACKEND = DEFAULT_CLOUD_BACKEND;

export function chatbotClientIp(request) {
	const headers = {};
	request.headers.forEach((value, key) => { headers[key.toLowerCase()] = value; });
	return clientIpFromHeaders(headers);
}

function clip(value, max) {
	const text = String(value || "").replace(/\u0000/g, "").trim();
	return text.length > max ? text.slice(0, max) : text;
}

function cleanToolCalls(input) {
	if (!Array.isArray(input)) return [];
	const out = [];
	for (const call of input.slice(0, 8)) {
		const name = clip(call?.name, 80);
		if (!name) continue;
		const args = call.arguments && typeof call.arguments === "object" ? call.arguments : {};
		out.push({ id: clip(call.id, 80) || name, name, arguments: args });
	}
	return out;
}

function cleanMessages(input) {
	if (!Array.isArray(input)) return [];
	const out = [];
	for (const item of input.slice(-24)) {
		if (!item) continue;
		if (item.role === "tool") {
			const content = clip(item.content, 2000);
			if (!item.toolCallId) continue;
			out.push({ role: "tool", toolCallId: clip(item.toolCallId, 80), name: clip(item.name, 80), content, isError: !!item.isError });
			continue;
		}
		if (item.role !== "user" && item.role !== "assistant") continue;
		const attachments = item.role === "user" ? cleanAvAttachments(item.attachments).concat(
			(Array.isArray(item.attachments) ? item.attachments : []).filter((att) => att?.kind === "image" && att.base64).slice(0, 4).map((att) => ({
				kind: "image",
				name: String(att.name || "image").slice(0, 180),
				mediaType: String(att.mediaType || "image/png").slice(0, 80),
				base64: String(att.base64).slice(0, 8_000_000),
			}))
		) : [];
		const content = clip(typeof item.content === "string" ? item.content : "", 2000);
		const toolCalls = item.role === "assistant" ? cleanToolCalls(item.toolCalls) : [];
		if (!content && !toolCalls.length && !attachments.length) continue;
		out.push({ role: item.role, content: content || (attachments.length ? "(see attached recording)" : ""), ...(toolCalls.length ? { toolCalls } : {}), ...(attachments.length ? { attachments } : {}) });
	}
	return out;
}

export function chatbotModelText(data) {
	if (!data) return "";
	if (typeof data === "string") return data;
	const block = Array.isArray(data.content) ? data.content.find((part) => part && part.text) : null;
	if (block && block.text) return String(block.text);
	if (typeof data.response === "string") return data.response;
	if (typeof data.result?.response === "string") return data.result.response;
	return "";
}

export function prepareChatbotTurn(env, body, ip) {
	if (!chatbotLimit(ip || "unknown")) {
		return { error: { status: 429, body: { error: "Too many chatbot messages. Wait a minute and try again." } } };
	}
	const systemPrompt = clip(body?.systemPrompt, 4000) || "You are a character in a GS scene. Answer in a few sentences.";
	const messages = cleanMessages(body?.messages);
	const last = messages[messages.length - 1];
	if (!messages.length || (last.role !== "user" && last.role !== "tool")) {
		return { error: { status: 400, body: { error: "Send a user message for the chatbot to answer." } } };
	}
	const requested = clip(body?.model, 80);
	let backend = (requested || FALLBACK_BACKEND).toLowerCase();
	if (backend === "agent") {
		return { error: { status: 400, body: { error: "External agent mode does not call a cloud model. Pair an external agent on the Chatbots tab." } } };
	}
	if (backend === "ollama") backend = (env?.LLM_BACKEND || FALLBACK_BACKEND).toLowerCase();
	if (backend === "agent" || backend === "ollama") backend = FALLBACK_BACKEND;
	backend = resolvePublicBackend(backend, FALLBACK_BACKEND);
	if (backend === "agent") backend = FALLBACK_BACKEND;
	const avError = rejectAvIfUnsupported(backend, messages);
	if (avError) return { error: { status: 400, body: { error: avError } } };
	const withImages = messages.map((message) => {
		const images = (message.attachments || []).filter((att) => att.kind === "image" && att.base64);
		if (!images.length) return message;
		const text = typeof message.content === "string" ? message.content : "";
		const parts = [{ type: "text", text: text || "(see attached image)" }];
		for (const att of images) parts.push({ type: "image_url", image_url: { url: `data:${att.mediaType};base64,${att.base64}` } });
		return { ...message, content: parts };
	});
	return {
		systemPrompt,
		messages: applyAvToMessages(withImages),
		backend,
		tools: body?.tools,
		workersModel: requested.startsWith("@cf/") ? requested : "",
	};
}

export async function completePreparedChatbot(env, prepared, callLLM) {
	if (prepared.workersModel && env?.AI && typeof env.AI.run === "function") {
		try {
			const out = await env.AI.run(prepared.workersModel, {
				messages: [{ role: "system", content: prepared.systemPrompt }, ...prepared.messages],
				max_tokens: 400,
				temperature: 0.6,
			});
			const text = chatbotModelText(out).trim();
			if (!text) return { status: 502, body: { error: "The chatbot model returned nothing." } };
			return { status: 200, body: { text: text.slice(0, 4000), model: prepared.workersModel } };
		} catch (err) {
			return { status: 502, body: { error: err?.message || "The chatbot model failed." } };
		}
	}
	if (typeof callLLM !== "function") {
		return { status: 503, body: { error: "Chatbots are not available on this server." } };
	}
	let result;
	try {
		const maxTokens = (prepared.messages || []).some((message) => Array.isArray(message.content) && message.content.some((part) => part?.type === "input_audio" || part?.type === "input_video_reference")) ? 4096 : 600;
		result = await callLLM(env, prepared.systemPrompt, prepared.messages, maxTokens, prepared.backend, prepared.tools);
	} catch (err) {
		return { status: 502, body: { error: err?.message || "The chatbot model failed." } };
	}
	if (result?.error) {
		const message = result.data?.error?.message || "The chatbot model failed.";
		return { status: result.status || 502, body: { error: String(message).slice(0, 300) }, headers: result.headers };
	}
	const text = chatbotModelText(result?.data).trim();
	const toolCalls = Array.isArray(result?.data?.toolCalls) ? result.data.toolCalls.slice(0, 8) : [];
	if (!text && !toolCalls.length) return { status: 502, body: { error: "The chatbot model returned nothing." }, headers: result.headers };
	return { status: 200, body: { text: text.slice(0, 4000), model: prepared.backend, ...(result.data?.usage ? { usage: result.data.usage } : {}), ...(toolCalls.length ? { toolCalls } : {}) }, headers: result.headers };
}

export async function handleChatbotTurn(env, body, ip, callLLM) {
	const prepared = prepareChatbotTurn(env, body, ip);
	if (prepared.error) return prepared.error;
	return completePreparedChatbot(env, prepared, callLLM);
}
