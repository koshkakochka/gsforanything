// One turn of an in-scene chatbot. The browser sends the bot's system prompt
// and the recent messages. The key stays on the worker.
import { createRateLimiter, clientIpFromHeaders } from "../site-source/sceneDescription.js";

const chatbotLimit = createRateLimiter({ windowMs: 60_000, max: 20 });
const FALLBACK_BACKEND = "openai-sol";

export function chatbotClientIp(request) {
	const headers = {};
	request.headers.forEach((value, key) => { headers[key.toLowerCase()] = value; });
	return clientIpFromHeaders(headers);
}

function clip(value, max) {
	const text = String(value || "").replace(/\u0000/g, "").trim();
	return text.length > max ? text.slice(0, max) : text;
}

function cleanMessages(input) {
	if (!Array.isArray(input)) return [];
	const out = [];
	for (const item of input.slice(-16)) {
		if (!item || (item.role !== "user" && item.role !== "assistant")) continue;
		const content = clip(item.content, 2000);
		if (!content) continue;
		out.push({ role: item.role, content });
	}
	return out;
}

function replyText(data) {
	if (!data) return "";
	if (typeof data === "string") return data;
	const block = Array.isArray(data.content) ? data.content.find((part) => part && part.text) : null;
	if (block && block.text) return String(block.text);
	if (typeof data.response === "string") return data.response;
	if (typeof data.result?.response === "string") return data.result.response;
	return "";
}

export async function handleChatbotTurn(env, body, ip, callLLM) {
	if (!chatbotLimit(ip || "unknown")) {
		return { status: 429, body: { error: "Too many chatbot messages. Wait a minute and try again." } };
	}
	const systemPrompt = clip(body?.systemPrompt, 4000) || "You are a character in a GS scene. Answer in a few sentences.";
	const messages = cleanMessages(body?.messages);
	if (!messages.length || messages[messages.length - 1].role !== "user") {
		return { status: 400, body: { error: "Send a user message for the chatbot to answer." } };
	}
	const requested = clip(body?.model, 80);
	if (requested.startsWith("@cf/") && env?.AI && typeof env.AI.run === "function") {
		try {
			const out = await env.AI.run(requested, {
				messages: [{ role: "system", content: systemPrompt }, ...messages],
				max_tokens: 400,
				temperature: 0.6,
			});
			const text = replyText(out).trim();
			if (!text) return { status: 502, body: { error: "The chatbot model returned nothing." } };
			return { status: 200, body: { text: text.slice(0, 4000), model: requested } };
		} catch (err) {
			return { status: 502, body: { error: err?.message || "The chatbot model failed." } };
		}
	}
	let backend = (requested || env?.LLM_BACKEND || FALLBACK_BACKEND).toLowerCase();
	if (backend === "agent" || backend === "ollama") backend = (env?.LLM_BACKEND || FALLBACK_BACKEND).toLowerCase();
	if (backend === "agent" || backend === "ollama") backend = FALLBACK_BACKEND;
	if (typeof callLLM !== "function") {
		return { status: 503, body: { error: "Chatbots are not available on this server." } };
	}
	let result;
	try {
		result = await callLLM(env, systemPrompt, messages, 600, backend);
	} catch (err) {
		return { status: 502, body: { error: err?.message || "The chatbot model failed." } };
	}
	if (result?.error) {
		const message = result.data?.error?.message || "The chatbot model failed.";
		return { status: result.status || 502, body: { error: String(message).slice(0, 300) } };
	}
	const text = replyText(result?.data).trim();
	if (!text) return { status: 502, body: { error: "The chatbot model returned nothing." } };
	return { status: 200, body: { text: text.slice(0, 4000), model: backend } };
}
