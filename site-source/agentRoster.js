// Extra external-agent sessions. Every pairing is a full session: the same
// agent can answer main chat (scene/theme) and chatbot chat in parallel.
// The Chat tab pairing stays in agentLink.js. This roster can pair more
// agents and assign any of them to main chat, chatbots, or both. The
// default chatbot assignment is the main chat agent, so a single pairing
// still works.

import { localMcpConfig, mcpbZip, personalizeMcpServer } from "./mcpBundle.js";
import { describeAgentRow } from "./agentLink.js";

export const MAIN_AGENT_ID = "main";
const ROSTER_KEY = "gs.agentRoster.v2";
const ASSIGN_KEY = "gs.chatbotAgents.v1";
const MAX_EXTRA = 8;

function authHeaders(token, json) {
	const headers = { Authorization: `Bearer ${token}` };
	if (json) headers["Content-Type"] = "application/json";
	return headers;
}

function randomId() {
	const buf = new Uint8Array(6);
	crypto.getRandomValues(buf);
	let out = "a_";
	for (const b of buf) out += b.toString(16).padStart(2, "0");
	return out;
}

export function botAssignKey(bot) {
	return String(bot?.name || bot?.id || "").trim().toLowerCase();
}

export function normalizeAgentChoice(value) {
	const raw = String(value || "").trim();
	if (!raw || raw === "default") return "default";
	if (raw === MAIN_AGENT_ID || raw === "main chat" || raw === "scene") return MAIN_AGENT_ID;
	return raw;
}

export function resolveAssignedAgentId(bot, assignments, extras = []) {
	const fallback = assignments?.chatbotDefault || MAIN_AGENT_ID;
	const key = botAssignKey(bot);
	const chosen = key && assignments?.bots ? assignments.bots[key] : "";
	const id = !chosen || chosen === "default" ? fallback : chosen;
	if (id === MAIN_AGENT_ID) return MAIN_AGENT_ID;
	if (extras.some((row) => row.id === id)) return id;
	if (extras.some((row) => (row.agentName || "").toLowerCase() === String(id).toLowerCase())) {
		return extras.find((row) => (row.agentName || "").toLowerCase() === String(id).toLowerCase()).id;
	}
	return fallback === MAIN_AGENT_ID || extras.some((row) => row.id === fallback) ? fallback : MAIN_AGENT_ID;
}

export function matchChatbotReply(pendingIds, message) {
	const ids = [...(pendingIds || [])];
	if (!ids.length) return "";
	const botId = message?.botId || "";
	if (botId && ids.includes(botId)) return botId;
	if (ids.length === 1) return ids[0];
	return "";
}

export function migrateRosterState(savedRoster, legacySession) {
	const extras = Array.isArray(savedRoster?.extras) ? savedRoster.extras.filter((row) => row?.id && row.sessionId && row.browserToken) : [];
	return {
		version: 2,
		extras: extras.slice(0, MAX_EXTRA).map((row) => ({
			id: row.id,
			sessionId: row.sessionId,
			browserToken: row.browserToken,
			cursor: row.cursor || 0,
			pairingCode: row.pairingCode || "",
			pairingExpiresAt: row.pairingExpiresAt || "",
			pairingIssuedCursor: Number.isFinite(row.pairingIssuedCursor) ? row.pairingIssuedCursor : (row.cursor || 0),
		})),
		legacyMain: !savedRoster && legacySession?.sessionId ? legacySession : null,
	};
}

export function readAssignments(raw) {
	const bots = {};
	if (raw?.bots && typeof raw.bots === "object") {
		for (const [key, value] of Object.entries(raw.bots)) {
			const name = String(key || "").trim().toLowerCase();
			if (!name) continue;
			bots[name] = normalizeAgentChoice(value);
		}
	}
	const mainChat = normalizeAgentChoice(raw?.mainChatAgent || MAIN_AGENT_ID);
	return {
		chatbotDefault: normalizeAgentChoice(raw?.chatbotDefault || MAIN_AGENT_ID) === "default"
			? MAIN_AGENT_ID
			: normalizeAgentChoice(raw?.chatbotDefault || MAIN_AGENT_ID),
		mainChatAgent: mainChat === "default" ? MAIN_AGENT_ID : mainChat,
		bots,
	};
}

function loadJson(store, key) {
	try { return JSON.parse(store.getItem(key) || "null"); } catch { return null; }
}

function saveJson(store, key, value) {
	try { store.setItem(key, JSON.stringify(value)); } catch { /* storage blocked */ }
}

export function createAgentRoster({
	getMainLink,
	getSceneState,
	onStatus,
	onAgentChat,
	onAssistantMessage,
	onParticipantMessage,
	onSystemMessage,
	onTimeout,
	onThemeAssistant,
	onThemeUser,
	onThemeSystem,
} = {}) {
	let extras = [];
	let assignments = readAssignments(null);
	let pairingTarget = "";
	const listeners = new Set();

	function persistRoster() {
		saveJson(sessionStorage, ROSTER_KEY, {
			version: 2,
			extras: extras.map((row) => ({
				id: row.id,
				sessionId: row.session.sessionId,
				browserToken: row.session.browserToken,
				cursor: row.cursor,
				pairingCode: row.pairingCode,
				pairingExpiresAt: row.pairingExpiresAt,
				pairingIssuedCursor: row.pairingIssuedCursor,
			})),
		});
	}

	function persistAssignments() {
		saveJson(localStorage, ASSIGN_KEY, assignments);
	}

	function notify() {
		render();
		for (const fn of listeners) {
			try { fn(); } catch { /* listener gone */ }
		}
		try { window.dispatchEvent(new Event("gs-chatbot-agents")); } catch { /* no window */ }
	}

	function extraById(id) {
		return extras.find((row) => row.id === id) || null;
	}

	function mainInfo() {
		const link = typeof getMainLink === "function" ? getMainLink() : null;
		return link?.sessionInfo?.() || {
			id: MAIN_AGENT_ID,
			paired: !!link?.isPaired?.(),
			agentName: link?.connectedName?.() || "",
			pairingCode: "",
			hasSession: false,
			error: "",
		};
	}

	function publicAgent(row) {
		if (!row) return null;
		if (row.id === MAIN_AGENT_ID) {
			const info = mainInfo();
			return {
				id: MAIN_AGENT_ID,
				kind: "main",
				paired: !!info.paired,
				agentName: info.agentName || "",
				pairingCode: info.pairingCode || "",
				status: info.error || (info.paired ? `Connected: ${info.agentName || "External agent"}` : (info.pairingCode ? "Waiting for an agent" : "Not connected")),
				error: info.error || "",
			};
		}
		return {
			id: row.id,
			kind: "chatbot",
			paired: !!row.paired,
			agentName: row.agentName || "",
			pairingCode: row.pairingCode || "",
			status: row.error || (row.paired ? `Connected: ${row.agentName || "External agent"}` : (row.pairingCode ? "Waiting for an agent" : "Not connected")),
			error: row.error || "",
		};
	}

	function listAgents() {
		return [publicAgent({ id: MAIN_AGENT_ID }), ...extras.map(publicAgent)];
	}

	async function request(row, method, suffix, body) {
		if (!row?.session) throw new Error("No agent session");
		const res = await fetch(`/api/agent/sessions/${row.session.sessionId}${suffix}`, {
			method,
			headers: authHeaders(row.session.browserToken, body !== undefined),
			...(body !== undefined ? { body: JSON.stringify(body) } : {}),
		});
		const text = await res.text();
		let data = {};
		try { data = text ? JSON.parse(text) : {}; } catch { throw new Error(`Agent API returned non-JSON (${res.status})`); }
		if (res.status === 404 || res.status === 401) {
			forget(row, data.error || "Agent session ended. Pair again.");
			throw new Error(data.error || "Agent session ended");
		}
		if (!res.ok) throw new Error(data.error || `Agent API error: ${res.status}`);
		return data;
	}

	function forget(row, error) {
		row.session = null;
		row.paired = false;
		row.agentName = "";
		row.pairingCode = "";
		row.pairingExpiresAt = "";
		row.pairingIssuedCursor = -1;
		row.cursor = 0;
		row.pollGeneration += 1;
		row.error = error || "";
		row.chatbotCaptures.clear();
		row.sceneCapture = null;
		row.themeCapture = null;
		row.pendingTurn = null;
		clearTimeout(row.replyTimer);
		persistRoster();
		notify();
	}

	function ingest(row, events) {
		for (const ev of events || []) {
			if (!ev || typeof ev !== "object") continue;
			if (typeof ev.cursor === "number") row.cursor = Math.max(row.cursor, ev.cursor);
			if (ev.type === "status") {
				row.paired = !!ev.paired;
				row.agentName = ev.agentName || "";
				if (row.paired && typeof ev.cursor === "number" && ev.cursor > row.pairingIssuedCursor) {
					row.pairingCode = "";
					row.pairingExpiresAt = "";
				}
				continue;
			}
			if (ev.type !== "message" || !ev.message) continue;
			const message = ev.message;
			if (message.id) {
				if (row.seen.has(message.id)) continue;
				row.seen.add(message.id);
			}
			if (message.source === "browser") continue;
			const channel = message.channel === "theme" ? "theme" : message.channel === "chatbot" ? "chatbot" : "scene";
			if (channel === "chatbot") {
				if (message.role === "assistant" && deliver(row, message)) continue;
				if (message.role === "user" || message.role === "assistant") {
					onAgentChat?.({ agentId: row.id, message });
				}
				continue;
			}
			if (!isMainChatAgent(row.id)) continue;
			if (channel === "theme") {
				if (message.role === "assistant" && row.themeCapture) {
					const deliverTheme = row.themeCapture;
					row.themeCapture = null;
					deliverTheme(message.text || "");
					continue;
				}
				if (message.role === "assistant") onThemeAssistant?.(message.text || "");
				else if (message.role === "user") onThemeUser?.(message.text || "");
				else if (message.role === "system") onThemeSystem?.(message.text || "");
				continue;
			}
			if (message.role === "assistant" && row.sceneCapture) {
				const deliverScene = row.sceneCapture;
				row.sceneCapture = null;
				deliverScene(message.text || "");
				continue;
			}
			if (message.role === "assistant") {
				const turn = row.pendingTurn;
				row.pendingTurn = null;
				clearTimeout(row.replyTimer);
				void onAssistantMessage?.(message.text || "", turn);
				continue;
			}
			if (message.role === "user") onParticipantMessage?.(message.text || "", row.agentName);
			else if (message.role === "system") onSystemMessage?.(message.text || "");
		}
		persistRoster();
		notify();
	}

	function deliver(row, message) {
		if (message.channel && message.channel !== "chatbot") return false;
		const pending = [...row.chatbotCaptures.keys()];
		const botId = matchChatbotReply(pending, message);
		if (!botId || !row.chatbotCaptures.has(botId)) return false;
		const slot = row.chatbotCaptures.get(botId);
		row.chatbotCaptures.delete(botId);
		slot(message.text || "");
		return true;
	}

	function isMainChatAgent(agentId) {
		return resolvedMainChatAgent() === agentId;
	}

	function resolvedMainChatAgent() {
		const id = assignments.mainChatAgent || MAIN_AGENT_ID;
		if (id === MAIN_AGENT_ID) return MAIN_AGENT_ID;
		if (extraById(id)) return id;
		return MAIN_AGENT_ID;
	}

	async function pollLoop(row, generation) {
		while (row.session && generation === row.pollGeneration) {
			try {
				const res = await fetch(`/api/agent/sessions/${row.session.sessionId}/events?after=${row.cursor}&waitMs=20000`, {
					headers: authHeaders(row.session.browserToken),
				});
				if (generation !== row.pollGeneration) break;
				if (res.status === 404 || res.status === 401) {
					let data = {};
					try { data = await res.json(); } catch { data = {}; }
					forget(row, data.error || "Agent session ended. Pair again.");
					onStatus?.(row.error);
					break;
				}
				const data = await res.json();
				if (typeof data.paired === "boolean") {
					row.paired = data.paired;
					row.agentName = data.agentName || "";
				}
				ingest(row, data.events);
				if (typeof data.cursor === "number") row.cursor = Math.max(row.cursor, data.cursor);
				persistRoster();
			} catch {
				if (generation !== row.pollGeneration) break;
				await new Promise((resolve) => setTimeout(resolve, 1500));
			}
		}
	}

	function startPoll(row) {
		row.pollGeneration += 1;
		void pollLoop(row, row.pollGeneration);
	}

	function makeRow(saved) {
		return {
			id: saved?.id || randomId(),
			session: saved?.sessionId && saved.browserToken ? { sessionId: saved.sessionId, browserToken: saved.browserToken } : null,
			cursor: saved?.cursor || 0,
			paired: false,
			agentName: "",
			pairingCode: saved?.pairingCode || "",
			pairingExpiresAt: saved?.pairingExpiresAt || "",
			pairingIssuedCursor: Number.isFinite(saved?.pairingIssuedCursor) ? saved.pairingIssuedCursor : (saved?.cursor || 0),
			pollGeneration: 0,
			seen: new Set(),
			chatbotCaptures: new Map(),
			sceneCapture: null,
			themeCapture: null,
			pendingTurn: null,
			replyTimer: 0,
			error: "",
		};
	}

	async function createExtra() {
		if (extras.length >= MAX_EXTRA) throw new Error(`You can pair at most ${MAX_EXTRA} extra agents.`);
		const res = await fetch("/api/agent/sessions", {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: "{}",
		});
		const data = await res.json();
		if (!res.ok) throw new Error(data.error || `Could not start an agent session (${res.status})`);
		const row = makeRow({
			sessionId: data.sessionId,
			browserToken: data.browserToken,
			pairingCode: data.pairingCode,
			pairingExpiresAt: data.pairingExpiresAt,
			cursor: data.cursor || 0,
			pairingIssuedCursor: data.cursor || 0,
		});
		extras.push(row);
		pairingTarget = row.id;
		persistRoster();
		startPoll(row);
		publishScene(row);
		notify();
		if (data.warning) onStatus?.(data.warning);
		return publicAgent(row);
	}

	async function mintCode(row) {
		if (!row.session) {
			const created = await createExtra();
			return created;
		}
		const data = await request(row, "POST", "/pairing", {});
		if (!data.pairingCode) throw new Error("The server did not return a pairing code.");
		row.pairingCode = data.pairingCode;
		row.pairingExpiresAt = data.pairingExpiresAt || "";
		row.pairingIssuedCursor = row.cursor;
		row.error = "";
		persistRoster();
		notify();
		return publicAgent(row);
	}

	async function resumeExtra(saved) {
		const row = makeRow(saved);
		extras.push(row);
		if (!row.session) return;
		try {
			const data = await request(row, "GET", "");
			row.paired = !!data.paired;
			row.agentName = data.agentName || "";
			if (data.pairingCode) {
				row.pairingCode = data.pairingCode;
				row.pairingExpiresAt = data.pairingExpiresAt || "";
			} else {
				row.pairingCode = "";
				row.pairingExpiresAt = "";
			}
			if (typeof data.cursor === "number") row.cursor = data.cursor;
			persistRoster();
			startPoll(row);
		} catch {
			/* forget() already recorded the error */
		}
	}

	function publishScene(row) {
		if (!row?.session) return;
		const state = getSceneState?.();
		if (!state) return;
		request(row, "PUT", "/scene", state).catch(() => {});
	}

	function linkForAgent(agentId) {
		if (agentId === MAIN_AGENT_ID) {
			const link = typeof getMainLink === "function" ? getMainLink() : null;
			return {
				id: MAIN_AGENT_ID,
				isPaired: () => !!link?.isPaired?.(),
				connectedName: () => link?.connectedName?.() || "",
				waitForAssistant: (role, text, timeoutMs, opts) => link.waitForAssistant(role, text, timeoutMs, opts),
			};
		}
		const row = extraById(agentId);
		return {
			id: agentId,
			isPaired: () => !!(row?.session && row.paired),
			connectedName: () => (row?.paired ? (row.agentName || "External agent") : ""),
			async postUser(text, turn) {
				if (!row?.session || !row.paired) throw new Error("No external agent is connected. Pair one, then send again.");
				row.pendingTurn = turn || null;
				clearTimeout(row.replyTimer);
				row.replyTimer = setTimeout(() => {
					if (!row.pendingTurn) return;
					row.pendingTurn = null;
					onTimeout?.();
				}, 120000);
				try {
					const data = await request(row, "POST", "/messages", {
						role: "user",
						text,
						clientId: `b-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
					});
					if (data.message?.id) row.seen.add(data.message.id);
					ingest(row, data.events);
				} catch (err) {
					row.pendingTurn = null;
					clearTimeout(row.replyTimer);
					throw err;
				}
			},
			cancelPending() {
				if (!row) return;
				row.pendingTurn = null;
				clearTimeout(row.replyTimer);
			},
			mirror(role, text, opts = {}) {
				if (!row?.session || !text) return;
				const body = { role, text };
				if (opts.channel === "theme") body.channel = "theme";
				request(row, "POST", "/messages", body).catch(() => {});
			},
			async waitForAssistant(role, text, timeoutMs = 20000, opts = {}) {
				if (!row?.session || !row.paired) throw new Error("No external agent is connected. Pair one, then send again.");
				const channel = opts.channel === "theme" ? "theme" : opts.channel === "chatbot" ? "chatbot" : "";
				const botId = channel === "chatbot" ? String(opts.botId || "") : "";
				const slotKey = botId || "_";
				const slot = () => channel === "theme" ? row.themeCapture : channel === "chatbot" ? row.chatbotCaptures.get(slotKey) : row.sceneCapture;
				const clearSlot = () => {
					if (channel === "theme") row.themeCapture = null;
					else if (channel === "chatbot") row.chatbotCaptures.delete(slotKey);
					else row.sceneCapture = null;
				};
				let rejectCapture = null;
				const result = new Promise((resolve, reject) => {
					const timer = setTimeout(() => {
						if (slot()) {
							clearSlot();
							reject(new Error("External agent did not reply in time. The agent is not listening. Set a chat webhook so GS can wake it."));
						}
					}, timeoutMs);
					rejectCapture = (err) => {
						clearTimeout(timer);
						clearSlot();
						reject(err);
					};
					const deliverReply = (reply) => {
						clearTimeout(timer);
						clearSlot();
						resolve(reply);
					};
					if (channel === "theme") row.themeCapture = deliverReply;
					else if (channel === "chatbot") row.chatbotCaptures.set(slotKey, deliverReply);
					else row.sceneCapture = deliverReply;
				});
				try {
					const data = await request(row, "POST", "/messages", {
						role,
						text,
						...(channel ? { channel } : {}),
						...(botId ? { botId } : {}),
						...(opts.botName ? { botName: String(opts.botName).slice(0, 40) } : {}),
					});
					if (data.message?.id) row.seen.add(data.message.id);
					ingest(row, data.events);
				} catch (err) {
					rejectCapture?.(err);
				}
				return result;
			},
		};
	}

	function linkForBot(bot) {
		const agentId = resolveAssignedAgentId(bot, assignments, extras);
		return linkForAgent(agentId);
	}

	function assignDefault(agentId) {
		const next = normalizeAgentChoice(agentId);
		assignments.chatbotDefault = next === "default" ? MAIN_AGENT_ID : next;
		if (assignments.chatbotDefault !== MAIN_AGENT_ID && !extraById(assignments.chatbotDefault)) {
			assignments.chatbotDefault = MAIN_AGENT_ID;
		}
		persistAssignments();
		notify();
		return assignments.chatbotDefault;
	}

	function assignMain(agentId) {
		const next = normalizeAgentChoice(agentId);
		assignments.mainChatAgent = next === "default" ? MAIN_AGENT_ID : next;
		if (assignments.mainChatAgent !== MAIN_AGENT_ID && !extraById(assignments.mainChatAgent)) {
			assignments.mainChatAgent = MAIN_AGENT_ID;
		}
		persistAssignments();
		notify();
		return resolvedMainChatAgent();
	}

	function assignBot(bot, agentId) {
		const key = botAssignKey(bot);
		if (!key) throw new Error("That chatbot is not in the scene.");
		const next = normalizeAgentChoice(agentId);
		if (next === "default") delete assignments.bots[key];
		else assignments.bots[key] = next;
		persistAssignments();
		notify();
		return resolveAssignedAgentId(bot, assignments, extras);
	}

	function assignmentFor(bot) {
		return resolveAssignedAgentId(bot, assignments, extras);
	}

	async function disconnect(agentId) {
		if (agentId === MAIN_AGENT_ID) {
			document.getElementById("desktop-agent-disconnect")?.click();
			return;
		}
		const row = extraById(agentId);
		if (!row?.session) return;
		await request(row, "POST", "/disconnect", {});
		row.paired = false;
		row.agentName = "";
		row.pairingCode = "";
		persistRoster();
		notify();
	}

	async function remove(agentId) {
		if (agentId === MAIN_AGENT_ID) return;
		const row = extraById(agentId);
		if (!row) return;
		if (row.session) {
			try { await request(row, "DELETE", ""); } catch { /* already gone */ }
		}
		extras = extras.filter((item) => item.id !== agentId);
		if (assignments.chatbotDefault === agentId) assignments.chatbotDefault = MAIN_AGENT_ID;
		if (assignments.mainChatAgent === agentId) assignments.mainChatAgent = MAIN_AGENT_ID;
		for (const [key, value] of Object.entries(assignments.bots)) {
			if (value === agentId) delete assignments.bots[key];
		}
		if (pairingTarget === agentId) pairingTarget = "";
		persistRoster();
		persistAssignments();
		notify();
	}

	function downloadBlob(filename, blob) {
		const url = URL.createObjectURL(blob);
		const link = document.createElement("a");
		link.href = url;
		link.download = filename;
		link.rel = "noopener";
		document.body.appendChild(link);
		link.click();
		link.remove();
		setTimeout(() => URL.revokeObjectURL(url), 1500);
	}

	async function mcpAccess(row) {
		const data = await request(row, "POST", "/mcp", {});
		if (!data?.token || !data.sessionId) throw new Error("Could not prepare an MCP server.");
		return data;
	}

	async function runMcpAction(row, kind) {
		const access = await mcpAccess(row);
		const origin = window.location.origin;
		if (kind === "copy") {
			await navigator.clipboard.writeText(JSON.stringify(localMcpConfig(), null, 2));
			onStatus?.("Copied the node config. Put the real path in args.");
			return;
		}
		if (kind === "remote") {
			const entry = { type: "http", url: `${origin}/primaryMCP`, headers: { Authorization: `Bearer ${access.token}`, "X-GS-Session-Id": access.sessionId } };
			downloadBlob("gsforanything-mcp-remote.json", new Blob([JSON.stringify({ mcpServers: { gsforanything: entry } }, null, 2) + "\n"], { type: "application/json" }));
			onStatus?.("Downloaded the remote MCP config");
			return;
		}
		const res = await fetch("/mcp-download/gsforanything-mcp.template.mjs");
		if (!res.ok) throw new Error("Could not load the MCP server.");
		const source = personalizeMcpServer(await res.text(), { host: origin, token: access.token, sessionId: access.sessionId });
		if (kind === "mcpb") {
			downloadBlob("gsforanything.mcpb", new Blob([mcpbZip(source)], { type: "application/octet-stream" }));
			onStatus?.("Downloaded the Claude Desktop extension");
			return;
		}
		downloadBlob("gsforanything-mcp.mjs", new Blob([source], { type: "text/javascript" }));
		onStatus?.("Downloaded the MCP server");
	}

	function optionList(select, bot) {
		if (!select) return;
		const previous = select.value;
		select.innerHTML = "";
		const add = (value, label) => {
			const opt = document.createElement("option");
			opt.value = value;
			opt.textContent = label;
			select.appendChild(opt);
		};
		if (bot) add("default", "Use the default chatbot agent");
		const main = publicAgent({ id: MAIN_AGENT_ID });
		add(MAIN_AGENT_ID, main.paired ? `Chat tab pairing: ${main.agentName || "External agent"}` : "Chat tab pairing");
		for (const row of extras) {
			const info = publicAgent(row);
			add(info.id, info.paired ? (info.agentName || "External agent") : (info.pairingCode ? `Waiting: ${info.pairingCode}` : "External agent"));
		}
		const wanted = bot
			? (assignments.bots[botAssignKey(bot)] || "default")
			: assignments.chatbotDefault;
		select.value = [...select.options].some((opt) => opt.value === wanted) ? wanted : (bot ? "default" : MAIN_AGENT_ID);
		if (previous && [...select.options].some((opt) => opt.value === previous) && !wanted) select.value = previous;
	}

	function optionListMain(select) {
		if (!select) return;
		select.innerHTML = "";
		const add = (value, label) => {
			const opt = document.createElement("option");
			opt.value = value;
			opt.textContent = label;
			select.appendChild(opt);
		};
		const main = publicAgent({ id: MAIN_AGENT_ID });
		add(MAIN_AGENT_ID, main.paired ? `Chat tab pairing: ${main.agentName || "External agent"}` : "Chat tab pairing");
		for (const row of extras) {
			const info = publicAgent(row);
			add(info.id, info.paired ? (info.agentName || "External agent") : (info.pairingCode ? `Waiting: ${info.pairingCode}` : "External agent"));
		}
		const wanted = resolvedMainChatAgent();
		select.value = [...select.options].some((opt) => opt.value === wanted) ? wanted : MAIN_AGENT_ID;
	}

	function renderAgentList() {
		const box = document.getElementById("gs-chatbots-agent-list");
		if (!box) return;
		box.innerHTML = "";
		const main = publicAgent({ id: MAIN_AGENT_ID });
		const rows = [main, ...extras.map(publicAgent)];
		for (const info of rows) {
			const item = document.createElement("div");
			item.className = "gs-chatbots-agent-item";
			item.dataset.agentId = info.id;
			const title = document.createElement("div");
			title.className = "gs-chatbots-agent-name";
			title.textContent = info.id === MAIN_AGENT_ID
				? `Chat tab pairing · ${info.status}`
				: `${info.agentName || "External agent"} · ${info.status}`;
			item.appendChild(title);
			if (info.pairingCode) {
				const code = document.createElement("div");
				code.className = "gs-chatbots-agent-code";
				code.textContent = info.pairingCode;
				item.appendChild(code);
			}
			const actions = document.createElement("div");
			actions.className = "gs-chatbots-agent-actions";
			if (info.id !== MAIN_AGENT_ID) {
				const newer = document.createElement("button");
				newer.type = "button";
				newer.textContent = info.pairingCode ? "New code" : "Pair";
				newer.addEventListener("click", () => {
					const row = extraById(info.id);
					if (row) mintCode(row).catch((err) => { row.error = err.message; notify(); });
				});
				actions.appendChild(newer);
				if (info.paired) {
					const drop = document.createElement("button");
					drop.type = "button";
					drop.textContent = "Disconnect";
					drop.addEventListener("click", () => disconnect(info.id).catch((err) => onStatus?.(err.message)));
					actions.appendChild(drop);
				}
				const removeBtn = document.createElement("button");
				removeBtn.type = "button";
				removeBtn.textContent = "Remove";
				removeBtn.addEventListener("click", () => remove(info.id).catch((err) => onStatus?.(err.message)));
				actions.appendChild(removeBtn);
			} else {
				const pairMain = document.createElement("button");
				pairMain.type = "button";
				pairMain.textContent = info.paired ? "Chat tab pairing connected" : "Pair on Chat tab";
				pairMain.disabled = !!info.paired;
				pairMain.addEventListener("click", () => {
					const connect = document.getElementById("desktop-agent-connect");
					const newer = document.getElementById("desktop-agent-new");
					if (connect && !connect.hidden) connect.click();
					else if (newer && !newer.hidden) newer.click();
				});
				actions.appendChild(pairMain);
			}
			item.appendChild(actions);
			if (info.id !== MAIN_AGENT_ID && extraById(info.id)?.session) {
				const row = extraById(info.id);
				const hook = document.createElement("div");
				hook.className = "gs-chatbots-agent-webhook";
				const input = document.createElement("input");
				input.type = "url";
				input.placeholder = "https://example.com/gs-chat";
				input.setAttribute("aria-label", "Chat webhook for this agent");
				input.value = row.chatWebhook || "";
				const save = document.createElement("button");
				save.type = "button";
				save.textContent = "Save webhook";
				save.addEventListener("click", () => {
					request(row, "POST", "/chat-webhook", { url: input.value.trim() }).then((data) => {
						row.chatWebhook = data.url || "";
						onStatus?.(row.chatWebhook ? "Chat webhook saved" : "Chat webhook cleared");
					}).catch((err) => onStatus?.(err.message));
				});
				hook.append(input, save);
				item.appendChild(hook);
				const mcp = document.createElement("div");
				mcp.className = "gs-agent-mcp";
				mcp.innerHTML = `<div class="gs-agent-mcp-actions">
					<button type="button" class="gs-agent-mcp-download" data-agent-id="${info.id}">Download MCP</button>
					<button type="button" class="gs-agent-mcp-copy" data-agent-id="${info.id}">Copy config</button>
				</div>`;
				item.appendChild(mcp);
			}
			box.appendChild(item);
		}
	}

	function render() {
		const summary = document.getElementById("gs-chatbots-agent-summary");
		const status = document.getElementById("gs-chatbots-pair-status");
		const code = document.getElementById("gs-chatbots-pair-code");
		const pairBtn = document.getElementById("gs-chatbots-pair");
		const defaultSel = document.getElementById("gs-chatbots-default-agent");
		const assigned = extras.find((row) => row.id === assignments.chatbotDefault);
		const main = publicAgent({ id: MAIN_AGENT_ID });
		const mainChat = resolvedMainChatAgent();
		const mainChatInfo = mainChat === MAIN_AGENT_ID ? main : publicAgent(extraById(mainChat));
		let line = "Agents: main chat and chatbots can share a pairing";
		if (assignments.chatbotDefault !== MAIN_AGENT_ID && assigned) {
			const info = publicAgent(assigned);
			line = info.paired ? `Chatbots: ${info.agentName || "External agent"} · Connected` : `Chatbots: ${info.status}`;
		} else if (mainChatInfo?.paired) {
			line = `Chatbots: ${mainChatInfo.agentName || "External agent"}`;
		} else if (main.paired) {
			line = `Chatbots: ${main.agentName || "External agent"}`;
		} else if (main.pairingCode) {
			line = `Chatbots: waiting · ${main.pairingCode}`;
		}
		if (summary) summary.textContent = line;
		const target = pairingTarget ? extraById(pairingTarget) : extras.find((row) => row.pairingCode) || null;
		const view = target ? describeAgentRow({
			session: !!target.session,
			paired: target.paired,
			pairingCode: target.pairingCode,
			pairingExpiresAt: target.pairingExpiresAt,
			agentName: target.agentName,
			error: target.error,
		}) : null;
		if (status) status.textContent = view ? view.status : (assignments.chatbotDefault === MAIN_AGENT_ID ? main.status : "");
		if (code) {
			code.textContent = view?.showCode ? (view.code || "") : "";
			code.hidden = !view?.showCode;
		}
		if (pairBtn) {
			pairBtn.textContent = "Pair another agent";
			pairBtn.disabled = false;
		}
		optionList(defaultSel, null);
		optionListMain(document.getElementById("gs-chatbots-main-agent"));
		optionListMain(document.getElementById("desktop-main-chat-agent"));
		renderAgentList();
		const mcpGet = document.getElementById("gs-chatbots-mcp-get");
		if (mcpGet) mcpGet.hidden = !(target?.session);
	}

	async function resume() {
		assignments = readAssignments(loadJson(localStorage, ASSIGN_KEY));
		const saved = migrateRosterState(loadJson(sessionStorage, ROSTER_KEY), loadJson(sessionStorage, "gs.agentSession.v1"));
		extras = [];
		for (const row of saved.extras) await resumeExtra(row);
		notify();
	}

	document.getElementById("gs-chatbots-pair")?.addEventListener("click", () => {
		createExtra().catch((err) => {
			onStatus?.(err.message);
			const status = document.getElementById("gs-chatbots-pair-status");
			if (status) status.textContent = err.message;
		});
	});
	document.getElementById("gs-chatbots-default-agent")?.addEventListener("change", (event) => {
		assignDefault(event.target.value);
	});
	document.getElementById("gs-chatbots-main-agent")?.addEventListener("change", (event) => {
		assignMain(event.target.value);
	});
	document.getElementById("desktop-main-chat-agent")?.addEventListener("change", (event) => {
		assignMain(event.target.value);
	});
	document.getElementById("gs-chatbots-agent-row")?.addEventListener("click", (event) => {
		const button = event.target?.closest?.(".gs-agent-mcp-download, .gs-agent-mcp-copy, .gs-agent-mcp-mcpb, .gs-agent-mcp-remote");
		if (!button || button.disabled) return;
		const agentId = button.dataset.agentId || pairingTarget;
		const row = extraById(agentId);
		if (!row) return;
		const kind = button.classList.contains("gs-agent-mcp-copy") ? "copy"
			: button.classList.contains("gs-agent-mcp-mcpb") ? "mcpb"
			: button.classList.contains("gs-agent-mcp-remote") ? "remote"
			: "download";
		button.disabled = true;
		runMcpAction(row, kind).catch((err) => onStatus?.(err.message)).finally(() => { button.disabled = false; });
	});

	const api = {
		resume,
		render,
		listAgents,
		linkForBot,
		linkForAgent,
		assignDefault,
		assignMain,
		assignBot,
		assignmentFor,
		pairNew: createExtra,
		disconnect,
		remove,
		defaultAgentId() { return assignments.chatbotDefault; },
		mainAgentId() { return resolvedMainChatAgent(); },
		mainLink() {
			const id = resolvedMainChatAgent();
			if (id === MAIN_AGENT_ID) {
				const link = typeof getMainLink === "function" ? getMainLink() : null;
				return link;
			}
			return linkForAgent(id);
		},
		handlesMainChat(agentId) { return resolvedMainChatAgent() === (agentId || MAIN_AGENT_ID); },
		onChange(fn) { if (typeof fn === "function") listeners.add(fn); return api; },
		noteSceneChanged() {
			for (const row of extras) publishScene(row);
		},
	};
	return api;
}
