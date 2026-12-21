// HTTP adapter for the external-agent session hub. The Node server (Express)
// and the Cloudflare Worker both call handleAgentHttp so the routes stay
// identical. Responses are plain objects; each host turns them into its own
// Response / ServerResponse.

import { builtinProviders } from "../worker/modelGenerators/providers.js";
import { createModelGen } from "../worker/modelGenerators/registry.js";

const SESSION_RE = /^\/api\/agent\/sessions\/(s_[0-9a-f]{16})(?:\/(messages|events|stream|scene|pairing|disconnect|mcp|chat-webhook|chat-pending))?$/;
const MODEL_GEN_RE = /^\/api\/agent\/sessions\/(s_[0-9a-f]{16})\/model-gen(?:\/([A-Za-z0-9_-]+))?$/;

const CORS = {
	"access-control-allow-origin": "*",
	"access-control-allow-methods": "GET, POST, PUT, DELETE, OPTIONS",
	"access-control-allow-headers": "content-type, authorization, x-gs-session-token, x-gs-owner-key",
	"access-control-max-age": "86400",
	"cache-control": "no-store",
};

function jsonResult(body, status = 200) {
	return { status, headers: { ...CORS }, body };
}

function present(result, extra) {
	if (!result.ok) return jsonResult({ error: result.error }, result.status || 400);
	const body = { ...result };
	delete body.ok;
	delete body.status;
	if (extra) Object.assign(body, extra);
	return jsonResult(body, 200);
}

export function tokenFrom(headers, searchParams, method) {
	const auth = headers.authorization || "";
	const match = /^Bearer\s+(\S+)/i.exec(auth);
	if (match) return match[1];
	if (headers["x-gs-session-token"]) return String(headers["x-gs-session-token"]).trim();
	if (method === "GET" && searchParams) {
		const q = searchParams.get("access_token");
		if (q) return q;
	}
	return "";
}

function clientIp(headers, explicit) {
	if (explicit) return explicit;
	const forwarded = headers["cf-connecting-ip"] || headers["x-forwarded-for"] || "";
	return String(forwarded).split(",")[0].trim() || "unknown";
}

function discovery(origin, hub, ephemeral, warningText) {
	return {
		name: "gsforanything agent session",
		summary: "Pair an external agent with a live GS chat. Every session is a full session: scene chat is the default channel, Theme chat uses channel \"theme\", and in-scene chatbots use channel \"chatbot\". The same paired agent can handle main chat and chatbot chat in parallel. The GS window can hold several sessions at once and assign any of them to main chat, chatbots, or both.",
		store: hub.storeLabel,
		...(ephemeral ? { warning: warningText || ephemeralWarning() } : {}),
		promptsUrl: `${origin}/api/prompts`,
		auth: "Authorization: Bearer <token> or X-GS-Session-Token. GET requests also accept ?access_token= for EventSource.",
		pairing: {
			browser: "POST /api/agent/sessions returns sessionId, browserToken, and pairingCode. The GS window keeps browserToken.",
			agent: "POST /api/agent/pair with { pairingCode, agentName } returns sessionId and agentToken. The code works once.",
		},
		routes: [
			{ method: "POST", path: "/api/agent/sessions", who: "browser", body: {}, response: ["sessionId", "browserToken", "pairingCode", "pairingExpiresAt", "expiresAt"] },
			{ method: "POST", path: "/api/agent/pair", who: "agent", body: { pairingCode: "ABCD-EFGH", agentName: "Claude Code" }, response: ["sessionId", "agentToken", "agentName", "cursor"] },
			{ method: "GET", path: "/api/agent/sessions/:id", who: "either" },
			{ method: "DELETE", path: "/api/agent/sessions/:id", who: "browser" },
			{ method: "POST", path: "/api/agent/sessions/:id/pairing", who: "browser", note: "Mint a new pairing code. Using it replaces the connected agent." },
			{ method: "POST", path: "/api/agent/sessions/:id/disconnect", who: "either", note: "Drops the agent token and the downloaded MCP token. The session stays so a new code can be issued." },
			{ method: "POST", path: "/api/agent/sessions/:id/mcp", who: "browser", note: "Returns a bearer token for a downloaded MCP config. It does not use or clear the pairing code, and it does not mark the chat agent as connected." },
			{ method: "POST", path: "/api/agent/sessions/:id/messages", who: "either", body: { role: "user|assistant|system", text: "...", channel: "scene|theme|chatbot (default scene)", botId: "optional chatbot id", botName: "optional chatbot name", clientId: "optional", waitFor: "user|assistant|system|any", waitMs: 20000 } },
			{ method: "POST", path: "/api/agent/sessions/:id/chat-webhook", who: "either", body: { url: "https://example.com/gs-chat", secret: "optional-bearer-key" }, note: "Optional wake-up URL. GS POSTs each new browser chat message. Pass secret to send Authorization: Bearer <secret> on that POST (needed by receivers that reject unsigned requests). Empty url clears the URL and any stored secret. Omitting secret keeps the stored secret; secret \"\" clears only the secret. GET /sessions/:id and this response include chatWebhookHasSecret and never echo the secret." },
			{ method: "GET", path: "/api/agent/sessions/:id/chat-pending?channel=scene&after=<cursor>", who: "either", note: "User chat messages still waiting for an assistant reply. Does not block." },
			{ method: "GET", path: "/api/agent/sessions/:id/events?after=<cursor>&waitMs=<ms>&waitFor=<role>&channel=<scene|theme>", who: "either", note: "Long-poll. Omit channel to receive every event. waitMs is capped at 20 seconds." },
			{ method: "GET", path: "/api/agent/sessions/:id/stream?after=<cursor>", who: "either", note: "Server-sent events: hello, message, scene, status, ping." },
			{ method: "PUT", path: "/api/agent/sessions/:id/scene", who: "browser" },
			{ method: "GET", path: "/api/agent/sessions/:id/scene", who: "either", note: "Includes modelGen: the editor toggle, selected provider and model, and the provider catalog when the window has published it." },
			{ method: "POST", path: "/api/agent/sessions/:id/model-gen", who: "either", body: { prompt: "a chest", provider: "tripo", model: "P1-20260311", image: "https://example.com/ref.png" }, note: "Starts a 3D generation using the editor's selected provider. Refuses when the 3D asset generator toggle is off." },
			{ method: "GET", path: "/api/agent/sessions/:id/model-gen/:taskId", who: "either" },
		],
		modelGenerators: builtinProviders().map((p) => ({
			id: p.id,
			label: p.label,
			capabilities: p.capabilities || {},
			defaultModel: p.defaultModel || null,
			models: (p.models || []).map((m) => ({ id: m.id, label: m.label, note: m.note || "", default: !!m.default })),
		})),
		channels: {
			scene: "Default. Assistant replies run vr-exec in the 3D scene.",
			theme: "Theme tab. Assistant replies are applied as theme-json / theme-css. Omit channel and the message is scene.",
			chatbot: "In-scene chatbots. GS_CHATBOT_TURN messages include botId and botName. Reply on this channel and echo botId so a shared agent can answer the right bot.",
		},
		roles: {
			user: "A line in the chat. From the browser, this is the person in GS. From the agent, it is injected as a participant and is not sent to a cloud model.",
			assistant: "A reply. Scene-channel replies run vr-exec. Theme-channel replies are applied as the Theme tab's theme.",
			system: "A note, such as a code error the agent should fix. Not spoken by the person in the headset.",
		},
	};
}

function ephemeralWarning() {
	return "AGENT_HUB Durable Object is not bound. This session lives only in this Worker isolate and will disappear. Bind AgentHub before relying on it.";
}

function sseStream(hub, sessionId, token, after, signal) {
	const encoder = new TextEncoder();
	let cancel = () => {};
	let ping = null;
	let closed = false;
	const stream = new ReadableStream({
		start(controller) {
			const send = (event, data) => {
				if (closed) return;
				try {
					controller.enqueue(encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`));
				} catch {
					closed = true;
				}
			};
			const sub = hub.subscribe(sessionId, token, after, (ev) => {
				send(ev.type || "message", ev);
			}, () => {});
			if (!sub.ok) {
				send("error", { error: sub.error });
				closed = true;
				controller.close();
				return;
			}
			cancel = sub.cancel;
			send("hello", sub.hello);
			for (const ev of sub.backlog) send(ev.type || "message", ev);
			if (sub.scene) send("scene", { cursor: sub.hello.cursor, scene: sub.scene });
			ping = setInterval(() => send("ping", { ts: Date.now() }), 15000);
			const stop = () => {
				if (closed) return;
				closed = true;
				clearInterval(ping);
				cancel();
				try { controller.close(); } catch { /* already closed */ }
			};
			if (signal) {
				if (signal.aborted) stop();
				else signal.addEventListener("abort", stop, { once: true });
			}
		},
		cancel() {
			closed = true;
			if (ping) clearInterval(ping);
			cancel();
		},
	});
	return {
		status: 200,
		headers: {
			...CORS,
			"content-type": "text/event-stream; charset=utf-8",
			"x-accel-buffering": "no",
		},
		body: stream,
	};
}

async function handleSessionModelGen(hub, req, token, sessionId, taskId) {
	const method = String(req.method || "GET").toUpperCase();
	const auth = hub.getScene(sessionId, token);
	if (!auth.ok) return present(auth);
	const api = req.modelGen;
	if (!api) return jsonResult({ error: "Model generation is not available on this host." }, 501);
	if (method === "GET" && taskId) {
		const got = await api.getTask(taskId);
		if (got.error) return jsonResult({ error: got.error }, got.status || 404);
		return jsonResult(got.task);
	}
	if (method === "POST" && !taskId) {
		const settings = auth.scene?.modelGen || {};
		if (settings.enabled !== true) {
			return jsonResult({ fallback: true, reason: "off", message: "3D asset generation is off in the editor. Build the prop from primitives." });
		}
		const provider = req.body?.provider || settings.provider || "";
		if (req.body?.provider && settings.provider && req.body.provider !== settings.provider) {
			return jsonResult({ error: `The editor has ${settings.provider} selected.` }, 400);
		}
		const model = req.body?.model || settings.model || "";
		const created = await api.createTask({ ...(req.body || {}), provider, model });
		if (created.error) {
			const notConfigured = created.code === "not_configured";
			return jsonResult({
				error: created.error,
				code: created.code || null,
				fallback: notConfigured,
				reason: notConfigured ? "not_configured" : null,
			}, created.status || 400);
		}
		return jsonResult(created.task, 201);
	}
	return jsonResult({ error: "Not found" }, 404);
}

export async function handleAgentHttp(hub, req) {
	const method = String(req.method || "GET").toUpperCase();
	const path = String(req.path || "/").replace(/\/+$/, "") || "/";
	const origin = req.origin || "";
	if (method === "OPTIONS") return jsonResult({ ok: true }, 204);
	if (req.body === null) return jsonResult({ error: "Invalid JSON" }, 400);

	const headers = req.headers || {};
	const token = tokenFrom(headers, req.searchParams, method);
	const ip = clientIp(headers, req.ip);
	const warning = req.ephemeralMessage || (req.ephemeral ? ephemeralWarning() : null);
	const extra = {
		promptsUrl: `${origin}/api/prompts`,
		...(warning ? { warning } : {}),
	};

	if (method === "GET" && path === "/api/agent") {
		return jsonResult(discovery(origin, hub, !!(req.ephemeral || req.ephemeralMessage), req.ephemeralMessage));
	}
	if (method === "POST" && path === "/api/agent/sessions") {
		return present(hub.createSession(ip), extra);
	}
	if (method === "POST" && path === "/api/agent/pair") {
		const code = req.body?.pairingCode ?? req.body?.code;
		const name = req.body?.agentName ?? req.body?.name;
		return present(hub.pair(code, name, ip), extra);
	}

	const modelGenMatch = path.match(MODEL_GEN_RE);
	if (modelGenMatch) {
		return handleSessionModelGen(hub, req, token, modelGenMatch[1], modelGenMatch[2] || "");
	}

	const match = path.match(SESSION_RE);
	if (!match) return jsonResult({ error: "Not found" }, 404);
	const sessionId = match[1];
	const action = match[2] || "";

	if (!action && method === "GET") return present(hub.getSession(sessionId, token));
	if (!action && method === "DELETE") return present(hub.deleteSession(sessionId, token));
	if (action === "pairing" && method === "POST") return present(hub.issuePairing(sessionId, token), extra);
	if (action === "mcp" && method === "POST") return present(hub.issueMcpAccess(sessionId, token), extra);
	if (action === "disconnect" && method === "POST") return present(hub.disconnect(sessionId, token));
	if (action === "chat-webhook" && method === "POST") {
		const body = req.body && typeof req.body === "object" ? req.body : {};
		const secret = Object.prototype.hasOwnProperty.call(body, "secret") ? body.secret : undefined;
		return present(hub.setChatWebhook(sessionId, token, body.url, secret));
	}
	if (action === "chat-pending" && method === "GET") {
		const channel = req.searchParams?.get("channel") || "scene";
		const after = req.searchParams?.get("after") || "0";
		return present(hub.getChatPending(sessionId, token, channel, after));
	}
	if (action === "messages" && method === "POST") {
		return present(await hub.postMessage(sessionId, token, req.body || {}, req.signal));
	}
	if (action === "events" && method === "GET") {
		const after = req.searchParams?.get("after") || "0";
		const waitMs = req.searchParams?.get("waitMs") || "0";
		const waitFor = req.searchParams?.get("waitFor") || "";
		const channel = req.searchParams?.get("channel") || "";
		const botFilter = {
			chatbotId: req.searchParams?.get("chatbotId") || req.searchParams?.get("botId") || "",
			chatbotName: req.searchParams?.get("chatbotName") || req.searchParams?.get("botName") || "",
		};
		return present(await hub.getEvents(sessionId, token, after, waitMs, waitFor, req.signal, channel, botFilter));
	}
	if (action === "stream" && method === "GET") {
		const after = req.searchParams?.get("after") || "0";
		const allowed = hub.getSession(sessionId, token);
		if (!allowed.ok) return present(allowed);
		return sseStream(hub, sessionId, token, after, req.signal);
	}
	if (action === "scene" && method === "PUT") return present(hub.putScene(sessionId, token, req.body || {}));
	if (action === "scene" && method === "GET") return present(hub.getScene(sessionId, token));
	return jsonResult({ error: "Not found" }, 404);
}

function headerMap(headers) {
	const out = {};
	if (!headers) return out;
	for (const [key, value] of Object.entries(headers)) {
		out[key.toLowerCase()] = Array.isArray(value) ? value.join(", ") : (value == null ? "" : String(value));
	}
	return out;
}

export async function describeNodeRequest(req) {
	const host = req.headers.host || "localhost";
	const proto = req.socket?.encrypted ? "https" : "http";
	// Express rewrites req.url to the mount suffix. originalUrl keeps /api/agent/...
	const url = new URL(req.originalUrl || req.url || "/", `${proto}://${host}`);
	let body;
	if (req.body !== undefined && req.method !== "GET" && req.method !== "HEAD") {
		body = req.body;
	} else if (req.method === "POST" || req.method === "PUT" || req.method === "PATCH" || req.method === "DELETE") {
		const chunks = [];
		for await (const chunk of req) chunks.push(chunk);
		const text = Buffer.concat(chunks).toString("utf8");
		if (!text) body = {};
		else {
			try { body = JSON.parse(text); }
			catch { body = null; }
		}
	} else body = {};
	const headers = headerMap(req.headers);
	return {
		method: req.method,
		path: url.pathname,
		origin: `${req.protocol || proto}://${host}`,
		searchParams: url.searchParams,
		headers,
		body,
		signal: null,
		ip: clientIp(headers, req.socket?.remoteAddress || ""),
	};
}

// Abort only when the client goes away mid-response. The request 'close'
// event also fires once the body has been read, which would cancel a long-poll
// immediately.
function abortOnDisconnect(req, res) {
	const ac = new AbortController();
	res.on("close", () => {
		if (!res.writableFinished) ac.abort();
	});
	req.on("aborted", () => ac.abort());
	return ac.signal;
}

export async function serveAgentHttp(hub, req, res, options = {}) {
	const described = await describeNodeRequest(req);
	described.signal = abortOnDisconnect(req, res);
	if (options.ephemeral) described.ephemeral = true;
	if (options.ephemeralMessage) described.ephemeralMessage = options.ephemeralMessage;
	described.modelGen = createModelGen({ env: process.env, origin: described.origin });
	const result = await handleAgentHttp(hub, described);
	await sendAgentResult(res, result);
}

export async function sendAgentResult(res, result) {
	if (result.body instanceof ReadableStream) {
		res.writeHead(result.status, result.headers);
		const reader = result.body.getReader();
		try {
			while (true) {
				const { done, value } = await reader.read();
				if (done) break;
				if (!res.write(Buffer.from(value))) await new Promise((resolve) => res.once("drain", resolve));
			}
		} catch { /* client disconnected */ }
		res.end();
		return;
	}
	const payload = JSON.stringify(result.body ?? {});
	res.writeHead(result.status, {
		...result.headers,
		"content-type": "application/json; charset=utf-8",
		"content-length": Buffer.byteLength(payload),
	});
	res.end(payload);
}

export function attachAgentRoutes(app, hub, options = {}) {
	app.use("/api/agent", (req, res, next) => {
		serveAgentHttp(hub, req, res, options).catch(next);
	});
}

export function workerAgentResponse(hub, request, { ephemeral = false, env = {} } = {}) {
	return describeWorkerRequest(request, ephemeral).then((described) => {
		described.modelGen = createModelGen({ env, origin: described.origin });
		return handleAgentHttp(hub, described);
	}).then(agentToWorkerResponse);
}

async function describeWorkerRequest(request, ephemeral) {
	const url = new URL(request.url);
	let body = {};
	if (request.method !== "GET" && request.method !== "HEAD" && request.method !== "OPTIONS") {
		const text = await request.text();
		if (!text) body = {};
		else {
			try { body = JSON.parse(text); }
			catch { body = null; }
		}
	}
	const headers = {};
	request.headers.forEach((value, key) => { headers[key.toLowerCase()] = value; });
	return {
		method: request.method,
		path: url.pathname,
		origin: url.origin,
		searchParams: url.searchParams,
		headers,
		body,
		signal: request.signal,
		ip: clientIp(headers, ""),
		ephemeral,
	};
}

export function agentToWorkerResponse(result) {
	if (result.body instanceof ReadableStream) {
		return new Response(result.body, { status: result.status, headers: result.headers });
	}
	return new Response(JSON.stringify(result.body ?? {}), {
		status: result.status,
		headers: { ...result.headers, "content-type": "application/json; charset=utf-8" },
	});
}
