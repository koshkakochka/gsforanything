// Live chat sessions that an external agent (Claude Code, Grok Build, GrokBot,
// or anything else that can call HTTP) shares with one GS browser tab.
//
// The browser creates a session and shows a short pairing code. The agent
// exchanges that code for a bearer token. After that, both sides append to
// the same transcript and can long-poll for new events. The browser is the
// scene; the agent is a participant and, when the "External agent" model is
// selected, the model that writes the replies (including vr-exec code).
//
// This module is storage-agnostic. The Node server keeps one hub in memory.
// The Cloudflare Worker keeps one hub inside the AgentHub Durable Object and
// persists each snapshot. Waiters and SSE subscribers are process-local and
// are never written to storage.

import { fitSceneCodeBlocks } from "./sceneSource.js";

const PAIRING_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

export const AGENT_LIMITS = {
	maxSessions: 100,
	pairingTtlMs: 15 * 60 * 1000,
	sessionTtlMs: 6 * 60 * 60 * 1000,
	sessionHardTtlMs: 24 * 60 * 60 * 1000,
	maxEvents: 80,
	maxMessageChars: 48_000,
	maxSceneChars: 350_000,
	maxSessionChars: 900_000,
	createPerIp: 20,
	createWindowMs: 10 * 60 * 1000,
	pairFailsPerIp: 30,
	pairWindowMs: 10 * 60 * 1000,
	postsPerMinute: 60,
	scenePostsPerMinute: 30,
	maxWaitMs: 20_000,
	maxWaiters: 8,
	activityPersistMs: 60_000,
};

function clampInt(n, min, max, fallback) {
	const v = Number(n);
	if (!Number.isFinite(v)) return fallback;
	return Math.max(min, Math.min(max, Math.floor(v)));
}

function randomHex(byteLength) {
	const buf = new Uint8Array(byteLength);
	crypto.getRandomValues(buf);
	let out = "";
	for (const b of buf) out += b.toString(16).padStart(2, "0");
	return out;
}

function pairingCode() {
	const buf = new Uint8Array(8);
	crypto.getRandomValues(buf);
	let raw = "";
	for (let i = 0; i < 8; i++) raw += PAIRING_ALPHABET[buf[i] % PAIRING_ALPHABET.length];
	return `${raw.slice(0, 4)}-${raw.slice(4)}`;
}

export function normalizePairingCode(value) {
	return String(value || "").toUpperCase().replace(/[^A-Z2-9]/g, "");
}

function tokenEquals(a, b) {
	if (typeof a !== "string" || typeof b !== "string") return false;
	const n = Math.max(a.length, b.length);
	let diff = a.length ^ b.length;
	for (let i = 0; i < n; i++) diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
	return diff === 0;
}

function hitLimit(map, key, limit, windowMs, now) {
	const row = map.get(key);
	if (!row || now >= row.resetAt) {
		map.set(key, { count: 1, resetAt: now + windowMs });
		return false;
	}
	if (row.count >= limit) return true;
	row.count += 1;
	return false;
}

const WAIT_FOR = new Set(["user", "assistant", "system", "any"]);

function fail(status, error, extra) {
	return { ok: false, status, error, ...extra };
}

function messageChannel(message) {
	const channel = message?.channel;
	if (channel === "theme" || channel === "chatbot") return channel;
	return "scene";
}

function normalizeChannel(value) {
	if (value == null || value === "" || value === "all") return "";
	if (value === "scene" || value === "theme" || value === "chatbot") return value;
	return null;
}

function waitPredicate(waitFor, channel) {
	if (!waitFor && !channel) return null;
	return (ev) => {
		if (ev.type !== "message") return false;
		if (channel && messageChannel(ev.message) !== channel) return false;
		if (!waitFor || waitFor === "any") return true;
		return ev.message?.role === waitFor;
	};
}

function stripControls(value, max) {
	return String(value || "").replace(/[\u0000-\u001f\u007f]/g, "").trim().slice(0, max);
}

function sanitizeBotId(value) {
	if (value == null || value === "") return "";
	if (typeof value !== "string" || !/^[A-Za-z0-9._:-]{1,80}$/.test(value)) return null;
	return value;
}

function sanitizeBotName(value) {
	if (value == null || value === "") return "";
	return stripControls(value, 40);
}

function sanitizeScene(input, now) {
	if (!input || typeof input !== "object" || Array.isArray(input)) {
		return { error: "Scene state must be a JSON object" };
	}
	const summary = typeof input.summary === "string" ? input.summary.slice(0, 500) : "";
	const revision = Number.isFinite(Number(input.revision)) ? Number(input.revision) : 0;
	const objects = Array.isArray(input.objects) ? input.objects.slice(0, 80).map((o) => ({
		name: typeof o?.name === "string" ? o.name.slice(0, 120) : "",
		type: typeof o?.type === "string" ? o.type.slice(0, 60) : "",
		position: Array.isArray(o?.position) ? o.position.slice(0, 3).map((n) => (Number.isFinite(Number(n)) ? Number(n) : 0)) : undefined,
	})) : [];
	const fitted = fitSceneCodeBlocks(Array.isArray(input.codeBlocks) ? input.codeBlocks : []);
	const name = stripControls(input.name, 120);
	const source = ["community", "file", "scene", "session", "blank"].includes(input.source) ? input.source : "";
	const communityId = typeof input.communityId === "string" ? input.communityId.slice(0, 80) : "";
	const chatTail = Array.isArray(input.chatTail) ? input.chatTail.slice(-12).map((m) => ({
		role: m?.role === "user" ? "user" : "assistant",
		text: typeof m?.text === "string" ? m.text.slice(0, 500) : "",
	})) : [];
	let modelGen = null;
	if (input.modelGen && typeof input.modelGen === "object") {
		const rawProviders = Array.isArray(input.modelGen.providers) ? input.modelGen.providers.slice(0, 8) : [];
		modelGen = {
			enabled: input.modelGen.enabled === true,
			provider: typeof input.modelGen.provider === "string" ? input.modelGen.provider.slice(0, 40) : "",
			model: typeof input.modelGen.model === "string" ? input.modelGen.model.slice(0, 80) : "",
			providers: rawProviders.map((p) => ({
				id: typeof p?.id === "string" ? p.id.slice(0, 40) : "",
				label: typeof p?.label === "string" ? p.label.slice(0, 80) : "",
				configured: p?.configured === true,
				defaultModel: typeof p?.defaultModel === "string" ? p.defaultModel.slice(0, 80) : "",
				models: Array.isArray(p?.models) ? p.models.slice(0, 12).map((m) => ({
					id: typeof m?.id === "string" ? m.id.slice(0, 80) : "",
					label: typeof m?.label === "string" ? m.label.slice(0, 80) : "",
					note: typeof m?.note === "string" ? m.note.slice(0, 180) : "",
				})) : [],
			})),
		};
	}
	let theme = null;
	if (input.theme && typeof input.theme === "object") {
		const cssVars = {};
		const rawVars = input.theme.cssVars && typeof input.theme.cssVars === "object" ? input.theme.cssVars : {};
		for (const [key, value] of Object.entries(rawVars)) {
			if (typeof key !== "string" || !key.startsWith("--") || typeof value !== "string") continue;
			if (Object.keys(cssVars).length >= 40) break;
			cssVars[key.slice(0, 64)] = value.slice(0, 200);
		}
		theme = {
			name: stripControls(input.theme.name, 80) || "Theme",
			cssVars,
			customCSS: typeof input.theme.customCSS === "string" ? input.theme.customCSS.slice(0, 8000) : "",
		};
	}
	const scene = {
		revision,
		summary,
		name,
		source,
		communityId,
		loaded: input.loaded === true,
		truncated: !!(fitted.truncated || input.truncated),
		omittedBlocks: fitted.omittedBlocks,
		objects,
		codeBlocks: fitted.codeBlocks,
		...(input.sceneMode === "2d" || input.sceneMode === "2.5d" || input.sceneMode === "3d" ? { sceneMode: input.sceneMode } : {}),
		...(input.scene2dView === "window" || input.scene2dView === "flat" ? { scene2dView: input.scene2dView } : {}),
		chatTail,
		...(theme ? { theme } : {}),
		...(modelGen ? { modelGen } : {}),
		...(Array.isArray(input.chatbots) ? { chatbots: input.chatbots.slice(0, 24).map((bot) => ({
			id: typeof bot?.id === "string" ? bot.id.slice(0, 80) : "",
			name: typeof bot?.name === "string" ? bot.name.slice(0, 40) : "",
			model: typeof bot?.model === "string" ? bot.model.slice(0, 64) : "",
			agent: typeof bot?.agent === "string" ? bot.agent.slice(0, 80) : "",
			externalAgent: bot?.externalAgent === true,
			selected: bot?.selected === true,
		})) } : {}),
		updatedAt: now,
	};
	if (JSON.stringify(scene).length > AGENT_LIMITS.maxSceneChars) {
		return { error: "Scene state is too large" };
	}
	return { scene };
}

function publicSceneStub(scene) {
	if (!scene) return null;
	return {
		revision: scene.revision,
		summary: scene.summary,
		name: scene.name || "",
		source: scene.source || "",
		loaded: !!scene.loaded,
		updatedAt: scene.updatedAt,
		objectCount: Array.isArray(scene.objects) ? scene.objects.length : 0,
		codeBlockCount: Array.isArray(scene.codeBlocks) ? scene.codeBlocks.length : 0,
		...(scene.sceneMode === "2d" || scene.sceneMode === "2.5d" || scene.sceneMode === "3d" ? { sceneMode: scene.sceneMode } : {}),
		...(scene.scene2dView === "flat" || scene.scene2dView === "window" ? { scene2dView: scene.scene2dView } : {}),
		truncated: !!scene.truncated,
		omittedBlocks: scene.omittedBlocks || 0,
		...(scene.theme ? { theme: scene.theme } : {}),
		...(scene.modelGen ? { modelGen: scene.modelGen } : {}),
	};
}

function sceneEventBody(scene) {
	const stub = publicSceneStub(scene);
	if (!scene?.loaded) return stub;
	return {
		...stub,
		communityId: scene.communityId || undefined,
		codeBlocks: scene.codeBlocks || [],
	};
}

export function createAgentHub(options = {}) {
	const limits = { ...AGENT_LIMITS, ...options.limits };
	const now = options.now || (() => Date.now());
	const onMutate = options.onMutate || null;
	const storeLabel = options.storeLabel || "memory";
	const fetchImpl = options.fetchImpl || globalThis.fetch.bind(globalThis);
	const sessions = new Map();
	const codes = new Map();
	const waiters = new Map();
	const subscribers = new Map();
	const createHits = new Map();
	const pairFails = new Map();
	const postHits = new Map();
	const sceneHits = new Map();

	function mutate() {
		if (!onMutate) return;
		onMutate(JSON.parse(JSON.stringify(exportSnapshot())));
	}

	function exportSnapshot() {
		return {
			version: 1,
			sessions: [...sessions.values()].map((s) => ({
				id: s.id,
				browserToken: s.browserToken,
				agentToken: s.agentToken,
				mcpClientToken: s.mcpClientToken || null,
				agentName: s.agentName,
				pairingCode: s.pairingCode,
				pairingExpiresAt: s.pairingExpiresAt,
				createdAt: s.createdAt,
				hardExpiresAt: s.hardExpiresAt,
				lastActivity: s.lastActivity,
				cursor: s.cursor,
				events: s.events,
				scene: s.scene,
				clientIds: s.clientIds,
				chatWebhook: s.chatWebhook || null,
				chatWebhookSecret: s.chatWebhookSecret || null,
			})),
		};
	}

	function indexCode(session) {
		if (!session.pairingCode) return;
		codes.set(normalizePairingCode(session.pairingCode), session.id);
	}

	function restore(snapshot) {
		sessions.clear();
		codes.clear();
		const list = Array.isArray(snapshot?.sessions) ? snapshot.sessions : [];
		for (const row of list) {
			if (!row || typeof row.id !== "string" || typeof row.browserToken !== "string") continue;
			const session = {
				id: row.id,
				browserToken: row.browserToken,
				agentToken: row.agentToken || null,
				mcpClientToken: row.mcpClientToken || null,
				agentName: row.agentName || null,
				pairingCode: row.pairingCode || null,
				pairingExpiresAt: row.pairingExpiresAt || 0,
				createdAt: row.createdAt || now(),
				hardExpiresAt: row.hardExpiresAt || (row.createdAt || now()) + limits.sessionHardTtlMs,
				lastActivity: row.lastActivity || row.createdAt || now(),
				cursor: row.cursor || 0,
				events: Array.isArray(row.events) ? row.events : [],
				scene: row.scene || null,
				clientIds: Array.isArray(row.clientIds) ? row.clientIds : [],
				chatWebhook: typeof row.chatWebhook === "string" ? row.chatWebhook : null,
				chatWebhookSecret: typeof row.chatWebhookSecret === "string" && row.chatWebhookSecret ? row.chatWebhookSecret : null,
			};
			sessions.set(session.id, session);
			if (session.pairingCode && session.pairingExpiresAt > now()) indexCode(session);
		}
	}

	if (options.snapshot) restore(options.snapshot);

	function expired(session, t) {
		if (t > session.hardExpiresAt) return true;
		if (t > session.lastActivity + limits.sessionTtlMs) return true;
		if (!session.agentToken && session.events.length === 0 && t > session.pairingExpiresAt) return true;
		return false;
	}

	function dropSession(session) {
		sessions.delete(session.id);
		if (session.pairingCode) codes.delete(normalizePairingCode(session.pairingCode));
		resolveWaiters(session, true);
		for (const sub of subscribers.get(session.id) || []) sub.close();
		subscribers.delete(session.id);
		waiters.delete(session.id);
	}

	function prune() {
		const t = now();
		for (const session of [...sessions.values()]) {
			if (expired(session, t)) dropSession(session);
		}
		while (sessions.size > limits.maxSessions) {
			let oldest = null;
			for (const session of sessions.values()) {
				if (!oldest || session.lastActivity < oldest.lastActivity) oldest = session;
			}
			if (!oldest) break;
			dropSession(oldest);
		}
	}

	function resolveWaiters(session, deleted) {
		const pending = waiters.get(session.id) || [];
		waiters.set(session.id, []);
		for (const waiter of pending) {
			clearTimeout(waiter.timer);
			if (waiter.signal) waiter.signal.removeEventListener("abort", waiter.onAbort);
			waiter.resolve(deleted ? null : collect(session, waiter.after));
		}
	}

	function notify(session) {
		const pending = waiters.get(session.id) || [];
		const still = [];
		for (const waiter of pending) {
			const events = collect(session, waiter.after);
			const hit = waiter.pred ? events.some(waiter.pred) : events.length > 0;
			if (hit) {
				clearTimeout(waiter.timer);
				if (waiter.signal) waiter.signal.removeEventListener("abort", waiter.onAbort);
				waiter.resolve(events);
			} else still.push(waiter);
		}
		waiters.set(session.id, still);
		const stub = publicSceneStub(session.scene);
		for (const sub of subscribers.get(session.id) || []) {
			for (const ev of collect(session, sub.cursor)) {
				sub.cursor = ev.cursor;
				try { sub.send(ev, stub); } catch { /* listener gone */ }
			}
		}
	}

	function collect(session, after) {
		const cursor = Number(after) || 0;
		return session.events.filter((ev) => ev.cursor > cursor);
	}

	function gapBefore(session, after, events) {
		if (!events.length || !session.events.length) return false;
		const oldest = session.events[0].cursor;
		return after + 1 < oldest && events[0].cursor > after + 1;
	}

	function fit(session) {
		while (session.events.length > limits.maxEvents) session.events.shift();
		while (session.events.length > 1 && JSON.stringify(session).length > limits.maxSessionChars) {
			session.events.shift();
		}
	}

	function pushEvent(session, event) {
		session.cursor += 1;
		const stored = { cursor: session.cursor, ...event };
		session.events.push(stored);
		fit(session);
		return stored;
	}

	function rememberClient(session, clientId, messageId) {
		if (!clientId) return;
		session.clientIds.push({ id: clientId, messageId });
		if (session.clientIds.length > 40) session.clientIds.splice(0, session.clientIds.length - 40);
	}

	function findClient(session, clientId) {
		if (!clientId) return null;
		const hit = session.clientIds.find((row) => row.id === clientId);
		if (!hit) return null;
		return session.events.find((ev) => ev.message && ev.message.id === hit.messageId) || null;
	}

	function auth(session, token) {
		if (!session || typeof token !== "string" || !token) return null;
		if (tokenEquals(token, session.browserToken)) return "browser";
		if (session.agentToken && tokenEquals(token, session.agentToken)) return "agent";
		if (session.mcpClientToken && tokenEquals(token, session.mcpClientToken)) return "agent";
		return null;
	}

	function requireSession(sessionId, token) {
		prune();
		const session = sessions.get(sessionId);
		if (!session || expired(session, now())) {
			if (session) dropSession(session);
			return fail(404, "Session not found");
		}
		const kind = auth(session, token);
		if (!kind) return fail(401, "Unauthorized");
		return { ok: true, session, kind };
	}

	function slideActivity(session, force) {
		const t = now();
		if (!force && t - session.lastActivity < limits.activityPersistMs) return false;
		session.lastActivity = t;
		return true;
	}

	function view(session, kind) {
		const base = {
			sessionId: session.id,
			paired: !!session.agentToken,
			agentName: session.agentName,
			you: kind,
			createdAt: new Date(session.createdAt).toISOString(),
			expiresAt: new Date(session.hardExpiresAt).toISOString(),
			cursor: session.cursor,
			chatWebhook: session.chatWebhook || "",
			chatWebhookHasSecret: !!session.chatWebhookSecret,
			messageCount: session.events.filter((ev) => ev.type === "message").length,
			scene: publicSceneStub(session.scene),
			store: storeLabel,
		};
		if (kind === "browser" && session.pairingCode && now() <= session.pairingExpiresAt) {
			base.pairingCode = session.pairingCode;
			base.pairingExpiresAt = new Date(session.pairingExpiresAt).toISOString();
		}
		return base;
	}

	function wait(session, after, waitMs, pred, signal) {
		const events = collect(session, after);
		const ready = pred ? events.some(pred) : events.length > 0;
		const ms = clampInt(waitMs, 0, limits.maxWaitMs, 0);
		if (ready || ms === 0) return Promise.resolve(events);
		if (signal?.aborted) return Promise.resolve(events);
		const queue = waiters.get(session.id) || [];
		if (queue.length >= limits.maxWaiters) return Promise.resolve(null);
		return new Promise((resolve) => {
			const waiter = {
				after,
				pred,
				signal,
				resolve: (value) => resolve(value),
				onAbort: null,
				timer: null,
			};
			waiter.onAbort = () => {
				clearTimeout(waiter.timer);
				const list = waiters.get(session.id) || [];
				waiters.set(session.id, list.filter((item) => item !== waiter));
				resolve(collect(session, after));
			};
			waiter.timer = setTimeout(waiter.onAbort, ms);
			if (signal) signal.addEventListener("abort", waiter.onAbort, { once: true });
			queue.push(waiter);
			waiters.set(session.id, queue);
		});
	}

	function createSession(ip) {
		prune();
		const key = ip || "unknown";
		if (hitLimit(createHits, key, limits.createPerIp, limits.createWindowMs, now())) {
			return fail(429, "Too many sessions created from this network. Wait a few minutes and try again.");
		}
		const t = now();
		let code = pairingCode();
		while (codes.has(normalizePairingCode(code))) code = pairingCode();
		const session = {
			id: `s_${randomHex(8)}`,
			browserToken: randomHex(32),
			agentToken: null,
			mcpClientToken: null,
			agentName: null,
			pairingCode: code,
			pairingExpiresAt: t + limits.pairingTtlMs,
			createdAt: t,
			hardExpiresAt: t + limits.sessionHardTtlMs,
			lastActivity: t,
			cursor: 0,
			events: [],
			scene: null,
			clientIds: [],
			chatWebhook: null,
			chatWebhookSecret: null,
		};
		sessions.set(session.id, session);
		indexCode(session);
		mutate();
		return {
			ok: true,
			sessionId: session.id,
			browserToken: session.browserToken,
			pairingCode: session.pairingCode,
			pairingExpiresAt: new Date(session.pairingExpiresAt).toISOString(),
			expiresAt: new Date(session.hardExpiresAt).toISOString(),
			cursor: 0,
			store: storeLabel,
		};
	}

	function pair(pairingCodeInput, agentName, ip) {
		prune();
		const key = ip || "unknown";
		const normalized = normalizePairingCode(pairingCodeInput);
		if (normalized.length !== 8) {
			if (hitLimit(pairFails, key, limits.pairFailsPerIp, limits.pairWindowMs, now())) {
				return fail(429, "Too many pairing attempts. Wait a few minutes and try again.");
			}
			return fail(400, "Enter the 8-character pairing code shown in the GS window (letters and numbers, a dash is optional).");
		}
		const sessionId = codes.get(normalized);
		const session = sessionId ? sessions.get(sessionId) : null;
		const t = now();
		if (!session || !session.pairingCode || normalizePairingCode(session.pairingCode) !== normalized || t > session.pairingExpiresAt) {
			if (hitLimit(pairFails, key, limits.pairFailsPerIp, limits.pairWindowMs, now())) {
				return fail(429, "Too many pairing attempts. Wait a few minutes and try again.");
			}
			return fail(404, "Pairing code not found or expired. In the GS window, choose New code and try again.");
		}
		const name = stripControls(agentName, 40) || "External agent";
		session.agentToken = randomHex(32);
		session.agentName = name;
		session.pairingCode = null;
		session.pairingExpiresAt = 0;
		codes.delete(normalized);
		session.lastActivity = t;
		pushEvent(session, { type: "status", paired: true, agentName: name });
		mutate();
		notify(session);
		return {
			ok: true,
			sessionId: session.id,
			agentToken: session.agentToken,
			agentName: name,
			expiresAt: new Date(session.hardExpiresAt).toISOString(),
			cursor: session.cursor,
			store: storeLabel,
		};
	}

	function getSession(sessionId, token) {
		const found = requireSession(sessionId, token);
		if (!found.ok) return found;
		if (slideActivity(found.session, false)) mutate();
		return { ok: true, ...view(found.session, found.kind) };
	}

	function issuePairing(sessionId, token) {
		const found = requireSession(sessionId, token);
		if (!found.ok) return found;
		if (found.kind !== "browser") return fail(403, "Only the GS window can mint a new pairing code.");
		const session = found.session;
		if (session.pairingCode) codes.delete(normalizePairingCode(session.pairingCode));
		let code = pairingCode();
		while (codes.has(normalizePairingCode(code))) code = pairingCode();
		const t = now();
		session.pairingCode = code;
		session.pairingExpiresAt = t + limits.pairingTtlMs;
		session.lastActivity = t;
		indexCode(session);
		mutate();
		return {
			ok: true,
			sessionId: session.id,
			pairingCode: code,
			pairingExpiresAt: new Date(session.pairingExpiresAt).toISOString(),
			paired: !!session.agentToken,
			agentName: session.agentName,
		};
	}

	function issueMcpAccess(sessionId, token) {
		const found = requireSession(sessionId, token);
		if (!found.ok) return found;
		if (found.kind !== "browser") return fail(403, "Only the GS window can prepare an MCP config for this session.");
		const session = found.session;
		if (!session.mcpClientToken) {
			session.mcpClientToken = randomHex(32);
			session.lastActivity = now();
			mutate();
		}
		return {
			ok: true,
			sessionId: session.id,
			token: session.mcpClientToken,
			expiresAt: new Date(session.hardExpiresAt).toISOString(),
		};
	}

	function disconnect(sessionId, token) {
		const found = requireSession(sessionId, token);
		if (!found.ok) return found;
		const session = found.session;
		session.agentToken = null;
		session.mcpClientToken = null;
		session.agentName = null;
		session.chatWebhook = null;
		session.chatWebhookSecret = null;
		session.lastActivity = now();
		pushEvent(session, { type: "status", paired: false, agentName: null });
		mutate();
		notify(session);
		return { ok: true, ...view(session, found.kind) };
	}

	function deleteSession(sessionId, token) {
		const found = requireSession(sessionId, token);
		if (!found.ok) return found;
		if (found.kind !== "browser") return fail(403, "Only the GS window can end the session.");
		dropSession(found.session);
		mutate();
		return { ok: true, deleted: true };
	}

	function parseChatWebhookUrl(value) {
		if (value == null || String(value).trim() === "") return { url: "" };
		if (typeof value !== "string" || value.length > 500) return { error: "Webhook URL must be an http(s) URL." };
		let url;
		try { url = new URL(value.trim()); }
		catch { return { error: "Webhook URL must be an http(s) URL." }; }
		if (url.protocol !== "https:" && url.protocol !== "http:") return { error: "Webhook URL must start with https:// or http://." };
		if (url.username || url.password) return { error: "Webhook URL cannot include a username or password." };
		if (!url.hostname) return { error: "Webhook URL needs a host." };
		return { url: url.toString() };
	}

	function parseChatWebhookSecret(value) {
		if (value === undefined) return { omitted: true };
		if (value == null || String(value).trim() === "") return { secret: "" };
		if (typeof value !== "string") return { error: "Webhook secret must be a string." };
		const secret = value.trim();
		if (secret.length > 2048) return { error: "Webhook secret is too long." };
		if (/[\r\n]/.test(secret)) return { error: "Webhook secret cannot include line breaks." };
		return { secret };
	}

	function channelMatches(session, channel, message) {
		if (!channel) return true;
		return messageChannel(message) === channel;
	}

	function pendingChatMessages(session, channel, after) {
		if (channel === "chatbot") return pendingChatbotMessages(session, after);
		let lastAssistant = 0;
		const rows = [];
		for (const ev of session.events) {
			if (ev.type !== "message" || !ev.message) continue;
			if (messageChannel(ev.message) !== channel) continue;
			if (ev.message.role === "assistant") lastAssistant = ev.cursor;
			else if (ev.message.role === "user" && ev.message.source === "browser" && ev.cursor > after) rows.push(ev);
		}
		return rows.filter((ev) => ev.cursor > lastAssistant).map((ev) => publicPending(ev, channel));
	}

	function publicPending(ev, channel) {
		const row = {
			id: ev.message.id,
			text: ev.message.text,
			channel,
			role: "user",
			cursor: ev.cursor,
			ts: new Date(ev.message.ts).toISOString(),
		};
		if (ev.message.botId) row.botId = ev.message.botId;
		if (ev.message.botName) row.botName = ev.message.botName;
		return row;
	}

	// Shared chatbot agents can have several bots waiting at once. An assistant
	// reply clears the matching botId, or the oldest waiting turn when the
	// reply does not name a bot (older tools).
	function pendingChatbotMessages(session, after) {
		const pending = [];
		for (const ev of session.events) {
			if (ev.type !== "message" || !ev.message) continue;
			if (messageChannel(ev.message) !== "chatbot") continue;
			if (ev.message.role === "user" && ev.message.source === "browser") pending.push(ev);
			else if (ev.message.role === "assistant") {
				const botId = ev.message.botId || "";
				const idx = botId ? pending.findIndex((row) => (row.message.botId || "") === botId) : 0;
				if (idx >= 0 && pending.length) pending.splice(idx, 1);
			}
		}
		return pending.filter((ev) => ev.cursor > after).map((ev) => publicPending(ev, "chatbot"));
	}

	function setChatWebhook(sessionId, token, url, secret) {
		const found = requireSession(sessionId, token);
		if (!found.ok) return found;
		const parsed = parseChatWebhookUrl(url);
		if (parsed.error) return fail(400, parsed.error);
		if (!parsed.url) {
			found.session.chatWebhook = null;
			found.session.chatWebhookSecret = null;
		} else {
			const parsedSecret = parseChatWebhookSecret(secret);
			if (parsedSecret.error) return fail(400, parsedSecret.error);
			found.session.chatWebhook = parsed.url;
			// Omitting secret keeps a previously stored key so a URL-only save
			// (the GS window, older MCP clients) does not drop Bearer auth.
			// Pass secret: "" to clear the key while leaving the URL in place.
			if (!parsedSecret.omitted) found.session.chatWebhookSecret = parsedSecret.secret || null;
		}
		found.session.lastActivity = now();
		mutate();
		return {
			ok: true,
			url: found.session.chatWebhook || "",
			sessionId: found.session.id,
			agentName: found.session.agentName || "",
			chatWebhookHasSecret: !!found.session.chatWebhookSecret,
		};
	}

	function getChatPending(sessionId, token, channelRaw, afterRaw) {
		const found = requireSession(sessionId, token);
		if (!found.ok) return found;
		const channel = normalizeChannel(channelRaw == null || channelRaw === "" ? "scene" : channelRaw);
		if (!channel) return fail(400, "channel must be scene, theme, or chatbot");
		const after = clampInt(afterRaw, 0, 1_000_000_000, 0);
		return {
			ok: true,
			channel,
			cursor: found.session.cursor,
			sessionId: found.session.id,
			agentName: found.session.agentName || "",
			messages: pendingChatMessages(found.session, channel, after),
		};
	}

	async function deliverChatWebhook(session, message, cursor) {
		if (!session.chatWebhook || message.role !== "user" || message.source !== "browser") return null;
		const payload = {
			messageId: message.id,
			text: message.text,
			channel: messageChannel(message),
			role: message.role,
			cursor,
			ts: new Date(message.ts).toISOString(),
			pairing: {
				sessionId: session.id,
				agentName: session.agentName || "",
			},
			...(message.botId ? { botId: message.botId, chatbotId: message.botId } : {}),
			...(message.botName ? { botName: message.botName, chatbotName: message.botName } : {}),
			...(message.replyTo ? { replyTo: message.replyTo } : {}),
		};
		try {
			const headers = { "content-type": "application/json", "user-agent": "GS-chat-webhook" };
			if (session.chatWebhookSecret) headers.authorization = `Bearer ${session.chatWebhookSecret}`;
			const res = await fetchImpl(session.chatWebhook, {
				method: "POST",
				headers,
				body: JSON.stringify(payload),
				signal: AbortSignal.timeout(8000),
			});
			session.chatWebhookLast = { ok: res.ok, status: res.status, at: now(), messageId: message.id };
			mutate();
			return { delivered: true, ok: res.ok, status: res.status };
		} catch (err) {
			session.chatWebhookLast = { ok: false, error: String(err?.message || err).slice(0, 200), at: now(), messageId: message.id };
			mutate();
			return { delivered: false, ok: false, error: session.chatWebhookLast.error };
		}
	}

	async function postMessage(sessionId, token, input, signal) {
		const found = requireSession(sessionId, token);
		if (!found.ok) return found;
		const session = found.session;
		if (hitLimit(postHits, session.id, limits.postsPerMinute, 60_000, now())) {
			return fail(429, "This session is receiving messages too quickly.");
		}
		const role = input?.role;
		if (role !== "user" && role !== "assistant" && role !== "system") {
			return fail(400, "role must be user, assistant, or system");
		}
		if (typeof input?.text !== "string" || !input.text.trim()) {
			return fail(400, "text must be a non-empty string");
		}
		if (input.text.length > limits.maxMessageChars) {
			return fail(413, `text is too long (max ${limits.maxMessageChars} characters)`);
		}
		const waitFor = input?.waitFor;
		if (waitFor != null && waitFor !== "" && !WAIT_FOR.has(waitFor)) {
			return fail(400, "waitFor must be user, assistant, system, or any");
		}
		const channel = normalizeChannel(input?.channel);
		if (channel === null) return fail(400, "channel must be scene, theme, or chatbot");
		const messageChannelName = channel || "scene";
		const botId = sanitizeBotId(input?.botId || input?.chatbotId);
		if (botId === null) return fail(400, "botId must be 1-80 characters (letters, numbers, . _ : -)");
		const botName = sanitizeBotName(input?.botName || input?.chatbotName);
		const replyTo = sanitizeBotId(input?.replyTo);
		if (replyTo === null) return fail(400, "replyTo must be 1-80 characters (letters, numbers, . _ : -)");
		let clientId = "";
		if (input.clientId != null && input.clientId !== "") {
			if (typeof input.clientId !== "string" || !/^[A-Za-z0-9._:-]{1,80}$/.test(input.clientId)) {
				return fail(400, "clientId must be 1-80 characters (letters, numbers, . _ : -)");
			}
			clientId = input.clientId;
			const prior = findClient(session, clientId);
			if (prior) {
				return {
					ok: true,
					message: prior.message,
					cursor: session.cursor,
					events: [],
					timedOut: false,
					duplicate: true,
				};
			}
		}
		const message = {
			id: `m_${randomHex(8)}`,
			role,
			source: found.kind,
			text: input.text,
			channel: messageChannelName,
			ts: now(),
			...(clientId ? { clientId } : {}),
			...(botId ? { botId, chatbotId: botId } : {}),
			...(botName ? { botName, chatbotName: botName } : {}),
			...(replyTo ? { replyTo } : {}),
		};
		const stored = pushEvent(session, { type: "message", message });
		rememberClient(session, clientId, message.id);
		session.lastActivity = now();
		mutate();
		notify(session);
		const webhook = await deliverChatWebhook(session, message, stored.cursor);
		const result = await finishWait(session, stored.cursor, waitFor, input.waitMs, signal, messageChannelName && input?.channel ? messageChannelName : "");
		if (webhook) result.webhook = webhook;
		return result;
	}

	async function finishWait(session, after, waitFor, waitMs, signal, channel) {
		const pred = waitPredicate(waitFor, channel || "");
		const waited = await wait(session, after, waitFor ? waitMs : 0, pred, signal);
		if (waited === null) return fail(429, "Too many listeners on this session.");
		const live = sessions.get(session.id);
		if (!live) return fail(404, "Session not found");
		const events = collect(live, after);
		const matched = !waitFor || events.some(pred || (() => true));
		return {
			ok: true,
			message: live.events.find((ev) => ev.cursor === after)?.message || null,
			cursor: live.cursor,
			events,
			gap: gapBefore(live, after, events),
			timedOut: !!waitFor && !matched,
		};
	}

	async function getEvents(sessionId, token, after, waitMs, waitFor, signal, channelRaw, botFilter) {
		const found = requireSession(sessionId, token);
		if (!found.ok) return found;
		if (waitFor != null && waitFor !== "" && !WAIT_FOR.has(waitFor)) {
			return fail(400, "waitFor must be user, assistant, system, or any");
		}
		const channel = normalizeChannel(channelRaw);
		if (channel === null) return fail(400, "channel must be scene, theme, or chatbot");
		const session = found.session;
		const cursor = clampInt(after, 0, 1_000_000_000, 0);
		if (slideActivity(session, false)) mutate();
		const botId = sanitizeBotId(botFilter?.chatbotId || botFilter?.botId);
		const botName = sanitizeBotName(botFilter?.chatbotName || botFilter?.botName).toLowerCase();
		const botMatches = (message) => {
			if (botId && message?.botId !== botId && message?.chatbotId !== botId) return false;
			if (botName && String(message?.botName || message?.chatbotName || "").toLowerCase() !== botName) return false;
			return true;
		};
		const pred = waitFor || channel || botId || botName ? (ev) => {
			if (ev.type !== "message") return false;
			if (!channelMatches(session, channel, ev.message)) return false;
			if (!botMatches(ev.message)) return false;
			if (!waitFor || waitFor === "any") return true;
			return ev.message?.role === waitFor;
		} : null;
		const waited = await wait(session, cursor, waitMs, pred, signal);
		if (waited === null) return fail(429, "Too many listeners on this session.");
		const live = sessions.get(session.id);
		if (!live) return fail(404, "Session not found");
		const all = collect(live, cursor);
		const events = channel || botId || botName
			? all.filter((ev) => ev.type === "message" && channelMatches(live, channel, ev.message) && botMatches(ev.message))
			: all;
		const matched = !pred || all.some(pred);
		const askedToWait = Number(waitMs) > 0;
		return {
			ok: true,
			events,
			cursor: live.cursor,
			gap: gapBefore(live, cursor, all),
			timedOut: askedToWait && (pred ? !matched : events.length === 0),
			paired: !!live.agentToken,
			agentName: live.agentName,
		};
	}

	function subscribe(sessionId, token, after, send, close) {
		const found = requireSession(sessionId, token);
		if (!found.ok) return found;
		const session = found.session;
		const list = subscribers.get(session.id) || [];
		if (list.length >= limits.maxWaiters) return fail(429, "Too many listeners on this session.");
		const sub = { cursor: clampInt(after, 0, 1_000_000_000, 0), send, close };
		list.push(sub);
		subscribers.set(session.id, list);
		const backlog = collect(session, sub.cursor);
		if (backlog.length) sub.cursor = backlog[backlog.length - 1].cursor;
		return {
			ok: true,
			hello: {
				cursor: session.cursor,
				paired: !!session.agentToken,
				agentName: session.agentName,
				store: storeLabel,
			},
			backlog,
			scene: session.scene,
			cancel: () => {
				const current = subscribers.get(session.id) || [];
				subscribers.set(session.id, current.filter((item) => item !== sub));
			},
		};
	}

	function putScene(sessionId, token, input) {
		const found = requireSession(sessionId, token);
		if (!found.ok) return found;
		if (found.kind !== "browser") return fail(403, "Only the GS window can publish scene state.");
		if (hitLimit(sceneHits, found.session.id, limits.scenePostsPerMinute, 60_000, now())) {
			return fail(429, "Scene state is being updated too quickly.");
		}
		const cleaned = sanitizeScene(input, now());
		if (cleaned.error) return fail(413, cleaned.error);
		const session = found.session;
		session.scene = cleaned.scene;
		session.lastActivity = now();
		pushEvent(session, { type: "scene", scene: sceneEventBody(cleaned.scene) });
		mutate();
		notify(session);
		return { ok: true, cursor: session.cursor, scene: publicSceneStub(cleaned.scene) };
	}

	function getScene(sessionId, token) {
		const found = requireSession(sessionId, token);
		if (!found.ok) return found;
		if (slideActivity(found.session, false)) mutate();
		return { ok: true, scene: found.session.scene };
	}

	return {
		storeLabel,
		limits,
		createSession,
		pair,
		getSession,
		issuePairing,
		issueMcpAccess,
		disconnect,
		deleteSession,
		postMessage,
		setChatWebhook,
		getChatPending,
		getEvents,
		subscribe,
		putScene,
		getScene,
		exportSnapshot,
	};
}
