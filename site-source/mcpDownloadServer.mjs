// Self-contained stdio MCP server for one GS window.
// esbuild bundles this with the tool list into one file. The download
// replaces the baked host, token, and session id. GS_HOST, GS_TOKEN, and
// GS_SESSION override those values. Nothing here is written to stdout
// except JSON-RPC, and the token is never logged.

import { environmentToolText } from "./sceneEnvironment.js";

const PROTOCOL_VERSIONS = ["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05", "2024-10-07"];
const PROTOCOL_LATEST = PROTOCOL_VERSIONS[0];

export function negotiateProtocol(requested) {
	if (requested && PROTOCOL_VERSIONS.includes(requested)) return requested;
	return PROTOCOL_LATEST;
}

export function createGsMcpState(bakedValues = {}) {
	return {
		host: String(process.env.GS_HOST || bakedValues.host || "").replace(/\/+$/, ""),
		token: process.env.GS_TOKEN || bakedValues.token || "",
		sessionId: process.env.GS_SESSION || bakedValues.sessionId || "",
	};
}

function toolText(value) {
	const text = typeof value === "string" ? value : JSON.stringify(value, null, 2);
	return { content: [{ type: "text", text }], isError: false };
}

function toolErr(message) {
	return { content: [{ type: "text", text: String(message || "Request failed") }], isError: true };
}

async function api(state, method, path, { body, search, token } = {}) {
	const url = new URL(path, state.host);
	if (search) {
		for (const [key, value] of Object.entries(search)) {
			if (value != null && value !== "") url.searchParams.set(key, String(value));
		}
	}
	const headers = { Accept: "application/json" };
	if (body !== undefined) headers["Content-Type"] = "application/json";
	const bearer = token === undefined ? state.token : token;
	if (bearer) headers.Authorization = `Bearer ${bearer}`;
	let res;
	try {
		res = await fetch(url, {
			method,
			headers,
			body: body === undefined ? undefined : JSON.stringify(body),
		});
	} catch {
		throw new Error(`Could not reach ${state.host}`);
	}
	const text = await res.text();
	let data = {};
	try { data = text ? JSON.parse(text) : {}; } catch {
		throw new Error(`Non-JSON response (${res.status})`);
	}
	if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
	return data;
}

function requireSession(state) {
	if (!state.token || !state.sessionId || state.token.includes("__GS_") || state.sessionId.includes("__GS_")) {
		throw new Error("Not paired. Download this file again from the GS window.");
	}
}

function channelOf(args) {
	const channel = args?.channel || "";
	if (!channel) return "";
	if (channel !== "scene" && channel !== "theme" && channel !== "chatbot") throw new Error("channel must be scene, theme, or chatbot");
	return channel;
}

function normalizeVrExec(text) {
	return String(text || "").replace(/```vr-exec[ \t]+[A-Za-z0-9_+#.-]+[ \t]*\r?\n/g, "```vr-exec\n");
}

async function postMessage(state, role, text, args) {
	requireSession(state);
	const body = { role, text: String(text) };
	const channel = channelOf(args || {});
	if (channel) body.channel = channel;
	if (args?.waitFor) {
		body.waitFor = args.waitFor;
		body.waitMs = Math.min(20000, Math.max(0, Number(args.timeoutMs) || 20000));
	}
	const botId = args?.chatbotId || args?.botId;
	const botName = args?.chatbotName || args?.botName;
	if (botId) body.botId = String(botId).slice(0, 80);
	if (botName) body.botName = String(botName).slice(0, 40);
	if (args?.replyTo) body.replyTo = String(args.replyTo).slice(0, 80);
	return api(state, "POST", `/api/agent/sessions/${state.sessionId}/messages`, { body });
}

async function readEvents(state, args, defaultWait) {
	requireSession(state);
	const waitMs = Math.min(20000, Math.max(0, Number(args?.timeoutMs ?? defaultWait) || 0));
	const search = {
		after: Number(args?.after) || 0,
		waitMs,
	};
	if (args?.waitFor) search.waitFor = String(args.waitFor);
	const channel = channelOf(args || {});
	if (channel) search.channel = channel;
	const botId = args?.chatbotId || args?.botId;
	const botName = args?.chatbotName || args?.botName;
	if (botId) search.chatbotId = String(botId).slice(0, 80);
	if (botName) search.chatbotName = String(botName).slice(0, 40);
	return api(state, "GET", `/api/agent/sessions/${state.sessionId}/events`, { search });
}

export async function callGsTool(state, tools, name, args) {
	const tool = tools.find((item) => item.name === name);
	if (!tool) return toolErr(`Unknown tool ${name}`);
	const input = args && typeof args === "object" ? args : {};
	for (const key of tool.inputSchema.required || []) {
		if (input[key] == null || input[key] === "") return toolErr(`${key} is required`);
	}
	try {
		if (name === "gs_pair") {
			const paired = await api(state, "POST", "/api/agent/pair", {
				body: { pairingCode: input.pairingCode, agentName: input.agentName || "External agent" },
				token: "",
			});
			if (input.baseUrl) state.host = String(input.baseUrl).replace(/\/+$/, "");
			state.sessionId = paired.sessionId;
			state.token = paired.agentToken;
			return toolText({
				paired: true,
				sessionId: paired.sessionId,
				agentName: paired.agentName || input.agentName || "External agent",
				baseUrl: state.host,
				promptsUrl: `${state.host}/api/prompts`,
				cursor: paired.cursor,
				expiresAt: paired.expiresAt,
			});
		}
		if (name === "gs_prompts") {
			const base = input.baseUrl ? String(input.baseUrl).replace(/\/+$/, "") : state.host;
			return toolText(await api({ ...state, host: base }, "GET", "/api/prompts", { token: "" }));
		}
		if (name === "gs_status") {
			requireSession(state);
			return toolText({ ...(await api(state, "GET", `/api/agent/sessions/${state.sessionId}`)), baseUrl: state.host });
		}
		if (name === "gs_scene") {
			requireSession(state);
			return toolText(await api(state, "GET", `/api/agent/sessions/${state.sessionId}/scene`));
		}
		if (name === "gs_transcript" || name === "gs_wait") return toolText(await readEvents(state, input, 20000));
		if (name === "gs_reply" || name === "gs_send") {
			const role = name === "gs_reply" ? "assistant" : (input.role || "user");
			return toolText(await postMessage(state, role, input.text, input));
		}
		if (name === "gs_mirror") {
			const userText = input.userText ? String(input.userText) : "";
			const replyText = input.replyText ? normalizeVrExec(String(input.replyText)) : "";
			if (!userText && !replyText) return toolErr("Pass userText, replyText, or both.");
			const results = [];
			if (userText) results.push(await postMessage(state, "user", userText, input));
			if (replyText) results.push(await postMessage(state, "assistant", replyText, input));
			return toolText({ ok: true, channel: channelOf(input) || "scene", posted: results.length, results });
		}
		if (name === "gs_generate_model") {
			requireSession(state);
			const body = { prompt: input.prompt };
			if (input.provider) body.provider = input.provider;
			if (input.model) body.model = input.model;
			if (input.image) body.image = input.image;
			if (Number.isFinite(Number(input.targetSize))) {
				body.opts = { targetMeters: Number(input.targetSize), sizeAxis: input.axis || "max", autoSize: true };
			}
			const created = await api(state, "POST", `/api/agent/sessions/${state.sessionId}/model-gen`, { body });
			return toolText({
				...created,
				position: Array.isArray(input.position) ? input.position : null,
				scale: input.scale == null ? null : Number(input.scale),
				targetSize: Number.isFinite(Number(input.targetSize)) ? Number(input.targetSize) : null,
				axis: input.axis || (Number.isFinite(Number(input.targetSize)) ? "max" : null),
			});
		}
		if (name === "gs_model_status") {
			requireSession(state);
			return toolText(await api(state, "GET", `/api/agent/sessions/${state.sessionId}/model-gen/${encodeURIComponent(input.id)}`));
		}
		if (name === "gs_security_verdict") {
			requireSession(state);
			const verdict = { safe: input.safe === true, findings: Array.isArray(input.findings) ? input.findings : [] };
			return toolText(await postMessage(state, "assistant", JSON.stringify(verdict), {}));
		}
		if (name === "gs_chatbot_reply") {
			requireSession(state);
			const text = String(input.text || "").trim();
			if (!text) return toolErr("text is required");
			return toolText(await postMessage(state, "assistant", text.slice(0, 4000), {
				channel: "chatbot",
				botId: input.botId,
				botName: input.botName,
			}));
		}
		if (name === "gs_chatbot") {
			requireSession(state);
			const opts = {
				systemPrompt: String(input.systemPrompt || input.prompt || "You are a helpful character in this scene. Stay in character.").slice(0, 2000),
			};
			if (input.name) opts.name = String(input.name).slice(0, 40);
			if (input.model) opts.model = String(input.model).slice(0, 64);
			if (input.agent) opts.agent = String(input.agent).slice(0, 80);
			return toolText(await postMessage(state, "assistant", "```vr-exec\n" + `await GS.chatbots.create(${JSON.stringify(opts)});` + "\n```", {}));
		}
		if (name === "gs_environment") {
			requireSession(state);
			const text = environmentToolText(input);
			if (!text) return toolErr("Pass color, hdri, clearHdri, fog, clearFog, ambient, sun, or exposure.");
			return toolText(await postMessage(state, "assistant", text, {}));
		}
		if (name === "gs_chat_pending") {
			requireSession(state);
			const search = { channel: input.channel ? String(input.channel) : "scene" };
			if (input.after != null && input.after !== "") search.after = String(input.after);
			return toolText(await api(state, "GET", `/api/agent/sessions/${state.sessionId}/chat-pending`, { search }));
		}
		if (name === "gs_set_chat_webhook") {
			requireSession(state);
			const url = input.url == null ? "" : String(input.url);
			return toolText(await api(state, "POST", `/api/agent/sessions/${state.sessionId}/chat-webhook`, { body: { url } }));
		}
		if (name === "gs_disconnect") {
			requireSession(state);
			const data = await api(state, "POST", `/api/agent/sessions/${state.sessionId}/disconnect`, { body: {} });
			state.token = "";
			state.sessionId = "";
			return toolText(data);
		}
		return toolErr(`Unknown tool ${name}`);
	} catch (err) {
		return toolErr(err.message || "Request failed");
	}
}

export async function handleDownloadMcp(state, tools, message) {
	if (!message || message.jsonrpc !== "2.0" || typeof message.method !== "string") return null;
	if (message.id == null && message.method !== "initialize") return null;
	const id = message.id;
	if (message.method === "initialize") {
		const version = negotiateProtocol(message.params?.protocolVersion);
		return {
			jsonrpc: "2.0",
			id,
			result: {
				protocolVersion: version,
				capabilities: { tools: { listChanged: false } },
				serverInfo: { name: "gsforanything", version: "1.0.0" },
				instructions: "This server is the GS window that downloaded it. Scene tools post into that window. gs_environment changes the live atmosphere. Chat messages wait until you call gs_chat_pending and answer with gs_reply. If you do not poll, call gs_set_chat_webhook so GS can POST each new chat message to you.",
			},
		};
	}
	if (message.method === "ping") return { jsonrpc: "2.0", id, result: {} };
	if (message.method === "tools/list") return { jsonrpc: "2.0", id, result: { tools } };
	if (message.method === "tools/call") {
		const name = message.params?.name;
		if (typeof name !== "string" || !name) {
			return { jsonrpc: "2.0", id, error: { code: -32602, message: "Invalid params: tools/call requires a tool name" } };
		}
		return { jsonrpc: "2.0", id, result: await callGsTool(state, tools, name, message.params?.arguments) };
	}
	if (message.id == null) return null;
	return { jsonrpc: "2.0", id, error: { code: -32601, message: `Method not found: ${message.method}` } };
}

function mcpWrite(obj) {
	process.stdout.write(`${JSON.stringify(obj)}\n`);
}

function takeMcpMessages(buffer) {
	const messages = [];
	let rest = buffer;
	while (rest.length) {
		let skip = 0;
		while (skip < rest.length && (rest[skip] === 0x20 || rest[skip] === 0x09 || rest[skip] === 0x0d || rest[skip] === 0x0a)) skip += 1;
		if (skip) rest = rest.subarray(skip);
		if (!rest.length) break;
		const peek = rest.subarray(0, Math.min(rest.length, 24)).toString("utf8");
		if (/^content-length:/i.test(peek)) {
			const headerEnd = rest.indexOf("\r\n\r\n");
			if (headerEnd < 0) break;
			const header = rest.subarray(0, headerEnd).toString("utf8");
			const match = /Content-Length:\s*(\d+)/i.exec(header);
			if (!match) {
				rest = rest.subarray(headerEnd + 4);
				continue;
			}
			const length = Number(match[1]);
			const start = headerEnd + 4;
			if (rest.length < start + length) break;
			const body = rest.subarray(start, start + length).toString("utf8");
			rest = rest.subarray(start + length);
			try { messages.push(JSON.parse(body)); } catch { /* ignore a bad frame */ }
			continue;
		}
		const nl = rest.indexOf(0x0a);
		if (nl < 0) break;
		const line = rest.subarray(0, nl).toString("utf8").replace(/\r$/, "").trim();
		rest = rest.subarray(nl + 1);
		if (!line) continue;
		try { messages.push(JSON.parse(line)); } catch { /* ignore a non-JSON line */ }
	}
	return { messages, rest };
}

export function startMcpDownloadServer({ tools, host, token, sessionId } = {}) {
	const state = createGsMcpState({ host, token, sessionId });
	let buffer = Buffer.alloc(0);
	process.stdin.on("data", (chunk) => {
		buffer = Buffer.concat([buffer, chunk]);
		const parsed = takeMcpMessages(buffer);
		buffer = Buffer.from(parsed.rest);
		for (const message of parsed.messages) {
			void handleDownloadMcp(state, tools, message).then((reply) => {
				if (reply) mcpWrite(reply);
			}).catch((err) => {
				if (message?.id != null) mcpWrite({ jsonrpc: "2.0", id: message.id, error: { code: -32603, message: err.message || "Internal error" } });
			});
		}
	});
}
