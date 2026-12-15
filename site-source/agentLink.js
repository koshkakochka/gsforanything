// Browser side of an external-agent session. The GS window creates the
// session, shows the pairing code, and long-polls for messages the paired
// tool writes. Assistant messages are handed to main.js, which draws them
// and runs vr-exec blocks. Cloud-model replies can be mirrored into the
// same transcript so the tool can read the chat while a provider is selected.

import { localMcpConfig, mcpbZip, personalizeMcpServer } from "./mcpBundle.js";

const STORAGE_KEY = "gs.agentSession.v1";

function authHeaders(token, json) {
	const headers = { Authorization: `Bearer ${token}` };
	if (json) headers["Content-Type"] = "application/json";
	return headers;
}

/** What the pairing row should show. A new code stays visible while an agent is still connected. */
export function describeAgentRow(state, now = Date.now()) {
	const paired = !!state.paired;
	const code = state.pairingCode || "";
	const name = state.agentName || "External agent";
	const showCode = !!code;
	let expiry = "";
	if (showCode && state.pairingExpiresAt) {
		const ms = Date.parse(state.pairingExpiresAt) - now;
		if (Number.isFinite(ms)) {
			if (ms <= 0) expiry = "Code expired. Press New code again.";
			else if (ms < 60000) expiry = "Expires in less than a minute";
			else expiry = `Expires in ${Math.round(ms / 60000)} min`;
		}
	}
	const error = state.error || "";
	let status;
	if (error) status = error;
	else if (paired) status = `Connected: ${name}`;
	else if (showCode) status = "Waiting for Claude Code, Grok Build, or GrokBot";
	else status = "External agent: not connected";
	let help;
	if (error) help = error;
	else if (paired && showCode) help = "New code below. The connected agent keeps working until another tool pairs with this code.";
	else if (paired && state.backend === "agent") help = "This tool answers the chat and can change the scene. Cloud models stay in the list.";
	else if (paired) help = "The tool can read Scene chat. Theme chat is answered by this agent. Select External agent to let it answer Scene chat too.";
	else if (showCode) help = "Enter this code in the agent tool. Select External agent as the model so that tool answers.";
	else help = "Pair Claude Code, Grok Build, or GrokBot. No API key is used on this site.";
	return {
		showCode,
		showCopy: showCode,
		showDisconnect: paired,
		showConnect: !state.session,
		showNew: !!state.session,
		showMcp: !!state.session,
		status,
		help,
		expiry,
		code,
	};
}

export const MCP_CONFIG_HELP = "Downloads gsforanything-mcp.mjs, the whole MCP server. Run it with node. Claude Desktop, Cursor, and Claude Code start it with command node and that file as the argument. It keeps working after the pairing code expires. Download again after Disconnect. Do not share the file.";

export function mcpServerEntry(origin, access) {
	const base = String(origin || "").replace(/\/+$/, "");
	const entry = { type: "http", url: `${base}/primaryMCP` };
	if (access?.token && access?.sessionId) {
		entry.headers = {
			Authorization: `Bearer ${access.token}`,
			"X-GS-Session-Id": access.sessionId,
		};
	}
	return entry;
}

export function mcpClientConfig(origin, access, transport = "http") {
	const http = mcpServerEntry(origin, access);
	if (transport === "stdio") {
		const args = ["-y", "mcp-remote", http.url];
		if (http.headers) {
			for (const [name, value] of Object.entries(http.headers)) args.push("--header", `${name}: ${value}`);
		}
		return { mcpServers: { gsforanything: { command: "npx", args } } };
	}
	return { mcpServers: { gsforanything: http } };
}

export function cursorMcpInstallUrl(entry) {
	const bytes = new TextEncoder().encode(JSON.stringify(entry));
	let bin = "";
	for (const b of bytes) bin += String.fromCharCode(b);
	const config = btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
	return `cursor://anysphere.cursor-deeplink/mcp/install?name=gsforanything&config=${config}`;
}

export function createAgentLink(hooks) {
	let session = null;
	let cursor = 0;
	let paired = false;
	let agentName = "";
	let pairingCode = "";
	let pairingExpiresAt = "";
	let pairingIssuedCursor = -1;
	let chatWebhook = "";
	let rowError = "";
	let pairOpen = null;
	let wasPaired = false;
	const PAIR_OPEN_KEY = "gs.agentPairOpen";
	const PAIR_SEEN_KEY = "gs.agentPairSeen";
	let pollGeneration = 0;
	let backend = "";
	let capture = null;
	let themeCapture = null;
	let chatbotCapture = null;
	let pendingTurn = null;
	let replyTimer = null;
	const seen = new Set();

	const statusEl = () => document.getElementById("desktop-agent-status");
	const codeEl = () => document.getElementById("desktop-agent-code");
	const helpEl = () => document.getElementById("desktop-agent-help");
	const connectBtn = () => document.getElementById("desktop-agent-connect");
	const copyBtn = () => document.getElementById("desktop-agent-copy");
	const newBtn = () => document.getElementById("desktop-agent-new");
	const disconnectBtn = () => document.getElementById("desktop-agent-disconnect");

	function persist() {
		if (!session) {
			sessionStorage.removeItem(STORAGE_KEY);
			return;
		}
		sessionStorage.setItem(STORAGE_KEY, JSON.stringify({
			sessionId: session.sessionId,
			browserToken: session.browserToken,
			cursor,
			pairingCode,
			pairingExpiresAt,
			pairingIssuedCursor,
		}));
	}

	function setHidden(el, hidden) {
		if (el) el.hidden = hidden;
	}

	function readPairFlag(key) {
		try { return sessionStorage.getItem(key); } catch { return null; }
	}

	function writePairFlag(key, value) {
		try { sessionStorage.setItem(key, value); } catch { /* storage blocked */ }
	}

	// Collapsed once an agent is connected, and on later visits. The first look
	// at a new code stays open so it can be copied.
	function syncPairOpen() {
		if (pairOpen === null) {
			const stored = readPairFlag(PAIR_OPEN_KEY);
			const seen = readPairFlag(PAIR_SEEN_KEY) === "1";
			if (stored === "0" || stored === "1") pairOpen = stored === "1";
			else pairOpen = !paired && !seen;
			writePairFlag(PAIR_SEEN_KEY, "1");
		}
		if (paired && !wasPaired) {
			pairOpen = false;
			writePairFlag(PAIR_OPEN_KEY, "0");
		}
		wasPaired = paired;
	}

	function agentSummary() {
		if (rowError) return rowError;
		if (paired && pairingCode) return `External agent: ${pairingCode} · Connected`;
		if (paired) return `External agent: ${agentName || "External agent"} · Connected`;
		if (pairingCode) return `External agent: ${pairingCode} · Waiting`;
		return "External agent: not connected";
	}

	function setPairOpen(open) {
		pairOpen = !!open;
		writePairFlag(PAIR_OPEN_KEY, pairOpen ? "1" : "0");
		render();
	}

	function render() {
		const status = statusEl();
		if (!status) return;
		const view = describeAgentRow({
			paired, pairingCode, pairingExpiresAt, agentName, backend, error: rowError, session: !!session,
		});
		status.textContent = view.status;
		const code = codeEl();
		const value = document.getElementById("desktop-agent-code-value");
		const expiry = document.getElementById("desktop-agent-expiry");
		if (value) value.textContent = view.code;
		else if (code) code.textContent = view.code;
		if (expiry) expiry.textContent = view.expiry;
		setHidden(code, !view.showCode);
		for (const el of document.querySelectorAll(".gs-agent-mcp")) setHidden(el, !view.showMcp);
		setHidden(document.getElementById("desktop-agent-mcp-extra"), !view.showMcp);
		setHidden(document.getElementById("desktop-agent-mcp-help"), !view.showMcp);
		setHidden(connectBtn(), !view.showConnect);
		setHidden(copyBtn(), !view.showCopy);
		setHidden(newBtn(), !view.showNew);
		setHidden(disconnectBtn(), !view.showDisconnect);
		const help = helpEl();
		if (help) {
			help.textContent = view.help;
			help.classList.toggle("gs-agent-error", !!rowError);
		}
		const pairStatus = document.getElementById("gs-chatbots-pair-status");
		const pairCode = document.getElementById("gs-chatbots-pair-code");
		const pairBtn = document.getElementById("gs-chatbots-pair");
		if (pairStatus) pairStatus.textContent = view.status;
		if (pairCode) {
			pairCode.textContent = view.showCode ? (view.code || "") : "";
			pairCode.hidden = !view.showCode;
		}
		if (pairBtn) {
			pairBtn.textContent = paired ? "Paired" : (view.showNew ? "New code" : "Pair agent");
			pairBtn.disabled = !!paired;
		}
		const hookRow = document.getElementById("desktop-agent-webhook-row");
		const hook = document.getElementById("desktop-agent-webhook");
		if (hookRow) hookRow.hidden = !session;
		if (hook && document.activeElement !== hook && hook.value !== chatWebhook) hook.value = chatWebhook;
		syncPairOpen();
		const summary = document.getElementById("desktop-agent-summary");
		const toggle = document.getElementById("desktop-agent-toggle");
		const row = document.getElementById("desktop-agent-row");
		if (summary) summary.textContent = agentSummary();
		if (row) row.classList.toggle("is-open", pairOpen);
		if (toggle) toggle.setAttribute("aria-expanded", pairOpen ? "true" : "false");
		hooks.onChrome?.();
		const input = document.getElementById("desktop-chat-input");
		if (input && backend === "agent") input.placeholder = paired ? "Message your paired agent..." : "Pair an agent, then send...";
		else if (input && (input.placeholder.startsWith("Message your paired") || input.placeholder.startsWith("Pair an agent"))) {
			input.placeholder = "Ask about the scene...";
		}
	}

	function claim(message) {
		if (!message?.id) return true;
		if (seen.has(message.id)) return false;
		seen.add(message.id);
		return true;
	}

	function handleEvent(ev) {
		if (!ev || typeof ev !== "object") return;
		if (typeof ev.cursor === "number") cursor = Math.max(cursor, ev.cursor);
		if (ev.type === "status") {
			paired = !!ev.paired;
			agentName = ev.agentName || "";
			// A newer "paired" event means someone used the current code. An
			// older event must not wipe a code minted after it.
			if (paired && typeof ev.cursor === "number" && ev.cursor > pairingIssuedCursor) {
				pairingCode = "";
				pairingExpiresAt = "";
			}
			persist();
			render();
			return;
		}
		if (ev.type === "scene") return;
		if (ev.type !== "message" || !ev.message) return;
		const message = ev.message;
		if (!claim(message)) return;
		if (message.source === "browser") return;
		const channel = message.channel === "theme" ? "theme" : message.channel === "chatbot" ? "chatbot" : "scene";
		if (channel === "chatbot") {
			if (message.role === "assistant" && chatbotCapture) {
				const deliver = chatbotCapture;
				chatbotCapture = null;
				deliver(message.text || "");
			}
			return;
		}
		if (channel === "theme") {
			if (message.role === "assistant" && themeCapture) {
				const deliver = themeCapture;
				themeCapture = null;
				deliver(message.text || "");
				return;
			}
			if (message.role === "assistant") hooks.onThemeAssistant?.(message.text || "");
			else if (message.role === "user") hooks.onThemeUser?.(message.text || "");
			else if (message.role === "system") hooks.onThemeSystem?.(message.text || "");
			return;
		}
		if (message.role === "assistant" && capture) {
			const deliver = capture;
			capture = null;
			deliver(message.text || "");
			return;
		}
		if (message.role === "assistant") {
			const turn = pendingTurn;
			pendingTurn = null;
			clearTimeout(replyTimer);
			void hooks.onAssistantMessage(message.text || "", turn);
			return;
		}
		if (message.role === "user") hooks.onParticipantMessage?.(message.text || "", agentName);
		else if (message.role === "system") hooks.onSystemMessage?.(message.text || "");
	}

	function ingest(events, gap) {
		for (const ev of events || []) handleEvent(ev);
		if (gap) hooks.onGap?.();
		persist();
	}

	async function request(method, suffix, body) {
		if (!session) throw new Error("No agent session");
		const res = await fetch(`/api/agent/sessions/${session.sessionId}${suffix}`, {
			method,
			headers: authHeaders(session.browserToken, body !== undefined),
			...(body !== undefined ? { body: JSON.stringify(body) } : {}),
		});
		const text = await res.text();
		let data = {};
		try { data = text ? JSON.parse(text) : {}; } catch { throw new Error(`Agent API returned non-JSON (${res.status})`); }
		if (res.status === 404 || res.status === 401) {
			forget();
			throw new Error(data.error || "Agent session ended");
		}
		if (!res.ok) throw new Error(data.error || `Agent API error: ${res.status}`);
		return data;
	}

	function forget() {
		session = null;
		paired = false;
		agentName = "";
		pairingCode = "";
		chatWebhook = "";
		pairingExpiresAt = "";
		pairingIssuedCursor = -1;
		cursor = 0;
		pendingTurn = null;
		clearTimeout(replyTimer);
		pollGeneration += 1;
		sessionStorage.removeItem(STORAGE_KEY);
		render();
	}

	async function pollLoop(generation) {
		while (session && generation === pollGeneration) {
			try {
				const res = await fetch(`/api/agent/sessions/${session.sessionId}/events?after=${cursor}&waitMs=20000`, {
					headers: authHeaders(session.browserToken),
				});
				if (generation !== pollGeneration) break;
				if (res.status === 404 || res.status === 401) {
					rowError = data.error || "Agent session ended. Pair again.";
					forget();
					hooks.onStatus?.(rowError);
					break;
				}
				const data = await res.json();
				if (typeof data.paired === "boolean") {
					paired = data.paired;
					agentName = data.agentName || "";
					render();
				}
				ingest(data.events, data.gap);
				if (typeof data.cursor === "number") cursor = Math.max(cursor, data.cursor);
				persist();
			} catch {
				if (generation !== pollGeneration) break;
				await new Promise((resolve) => setTimeout(resolve, 1500));
			}
		}
	}

	function startPoll() {
		pollGeneration += 1;
		void pollLoop(pollGeneration);
	}

	async function createSession() {
		const res = await fetch("/api/agent/sessions", {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: "{}",
		});
		const data = await res.json();
		if (!res.ok) throw new Error(data.error || `Could not start an agent session (${res.status})`);
		session = { sessionId: data.sessionId, browserToken: data.browserToken };
		applyIssuedCode(data.pairingCode, data.pairingExpiresAt, data.cursor || 0);
		paired = false;
		agentName = "";
		cursor = data.cursor || 0;
		rowError = "";
		persist();
		render();
		startPoll();
		const initial = hooks.getSceneState?.({ loaded: true });
		if (initial?.codeBlocks?.length) request("PUT", "/scene", initial).catch(() => {});
		if (data.warning) hooks.onStatus?.(data.warning);
		return data;
	}

	async function ensureSession() {
		if (session) return session;
		return createSession();
	}

	async function resume() {
		let saved = null;
		try { saved = JSON.parse(sessionStorage.getItem(STORAGE_KEY) || "null"); } catch { saved = null; }
		if (!saved?.sessionId || !saved.browserToken) {
			render();
			return;
		}
		session = { sessionId: saved.sessionId, browserToken: saved.browserToken };
		cursor = saved.cursor || 0;
		pairingCode = saved.pairingCode || "";
		pairingExpiresAt = saved.pairingExpiresAt || "";
		pairingIssuedCursor = Number.isFinite(saved.pairingIssuedCursor) ? saved.pairingIssuedCursor : cursor;
		try {
			const data = await request("GET", "");
			paired = !!data.paired;
			agentName = data.agentName || "";
			if (data.pairingCode) applyIssuedCode(data.pairingCode, data.pairingExpiresAt, data.cursor);
			else {
				pairingCode = "";
				pairingExpiresAt = "";
			}
			if (typeof data.cursor === "number") cursor = data.cursor;
			chatWebhook = data.chatWebhook || "";
			persist();
			render();
			startPoll();
		} catch {
			render();
		}
	}

	async function post(body) {
		const data = await request("POST", "/messages", body);
		if (data.message) claim(data.message);
		ingest(data.events, data.gap);
		if (typeof data.cursor === "number") cursor = Math.max(cursor, data.cursor);
		persist();
		return data;
	}

	function armReplyTimer() {
		clearTimeout(replyTimer);
		replyTimer = setTimeout(() => {
			if (!pendingTurn) return;
			pendingTurn = null;
			hooks.onTimeout?.();
		}, 120000);
	}

	function applyIssuedCode(code, expiresAt, issuedCursor) {
		pairingCode = code || "";
		pairingExpiresAt = expiresAt || "";
		if (typeof issuedCursor === "number") pairingIssuedCursor = issuedCursor;
		else pairingIssuedCursor = cursor;
	}

	function showRowError(err) {
		rowError = err?.message || "Could not create a pairing code.";
		hooks.onStatus?.(rowError);
		render();
	}

	const codeValueEl = () => document.getElementById("desktop-agent-code-value");

	function selectPairingCode() {
		const value = codeValueEl();
		const node = value?.firstChild;
		if (!node || node.nodeType !== 3 || !node.data) return;
		const sel = getSelection();
		if (!sel) return;
		const range = document.createRange();
		range.setStart(node, 0);
		range.setEnd(node, node.data.length);
		sel.removeAllRanges();
		sel.addRange(range);
	}

	// A hyphen is its own word, so a drag that snaps, or a double-click, would
	// otherwise take only F45E or only J9PK. Any selection inside the code
	// becomes the whole "XXXX-XXXX" once the pointer is up.
	function expandPartialCodeSelection() {
		const box = codeEl();
		const value = codeValueEl();
		const node = value?.firstChild;
		if (!box || box.hidden || !node || node.nodeType !== 3) return;
		const sel = getSelection();
		if (!sel || sel.rangeCount !== 1 || sel.isCollapsed) return;
		if (sel.anchorNode !== node || sel.focusNode !== node) return;
		if (sel.toString() === node.data) return;
		selectPairingCode();
	}

	let selectingCode = false;
	document.addEventListener("pointerdown", () => { selectingCode = true; });
	document.addEventListener("pointerup", () => {
		selectingCode = false;
		expandPartialCodeSelection();
	});
	document.addEventListener("pointercancel", () => { selectingCode = false; });
	document.addEventListener("selectionchange", () => {
		if (selectingCode) return;
		expandPartialCodeSelection();
	});
	codeValueEl()?.addEventListener("mousedown", (e) => {
		if (e.detail < 2) return;
		e.preventDefault();
		selectPairingCode();
	});
	codeValueEl()?.addEventListener("dblclick", (e) => {
		e.preventDefault();
		selectPairingCode();
	});

	connectBtn()?.addEventListener("click", () => {
		ensureSession().catch((err) => showRowError(err));
	});
	document.getElementById("desktop-agent-toggle")?.addEventListener("click", () => {
		syncPairOpen();
		setPairOpen(!pairOpen);
	});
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

	async function mcpAccess() {
		await ensureSession();
		const data = await request("POST", "/mcp", {});
		if (!data?.token || !data.sessionId) throw new Error("Could not prepare an MCP server.");
		return data;
	}

	async function personalizedServer(access) {
		const res = await fetch("/mcp-download/gsforanything-mcp.template.mjs");
		if (!res.ok) throw new Error("Could not load the MCP server.");
		const template = await res.text();
		return personalizeMcpServer(template, {
			host: window.location.origin,
			token: access.token,
			sessionId: access.sessionId,
		});
	}

	async function runMcpAction(kind) {
		const access = await mcpAccess();
		const origin = window.location.origin;
		if (kind === "copy") {
			await navigator.clipboard.writeText(JSON.stringify(localMcpConfig(), null, 2));
			hooks.onStatus?.("Copied the node config. Put the real path in args.");
			return;
		}
		if (kind === "remote") {
			downloadBlob("gsforanything-mcp-remote.json", new Blob([JSON.stringify(mcpClientConfig(origin, access), null, 2) + "\n"], { type: "application/json" }));
			hooks.onStatus?.("Downloaded the remote MCP config");
			return;
		}
		const source = await personalizedServer(access);
		if (kind === "mcpb") {
			downloadBlob("gsforanything.mcpb", new Blob([mcpbZip(source)], { type: "application/octet-stream" }));
			hooks.onStatus?.("Downloaded the Claude Desktop extension");
			return;
		}
		downloadBlob("gsforanything-mcp.mjs", new Blob([source], { type: "text/javascript" }));
		hooks.onStatus?.("Downloaded the MCP server");
	}

	document.addEventListener("click", (event) => {
		const button = event.target?.closest?.(".gs-agent-mcp-download, .gs-agent-mcp-copy, .gs-agent-mcp-mcpb, .gs-agent-mcp-remote");
		if (!button || button.disabled) return;
		const kind = button.classList.contains("gs-agent-mcp-copy") ? "copy"
			: button.classList.contains("gs-agent-mcp-mcpb") ? "mcpb"
			: button.classList.contains("gs-agent-mcp-remote") ? "remote"
			: "download";
		button.disabled = true;
		runMcpAction(kind).catch((err) => showRowError(err)).finally(() => { button.disabled = false; });
	});

	copyBtn()?.addEventListener("click", async () => {
		if (!pairingCode) return;
		try {
			await navigator.clipboard.writeText(pairingCode);
			hooks.onStatus?.("Pairing code copied");
		} catch {
			selectPairingCode();
			hooks.onStatus?.("Select the code and copy it");
		}
	});
	newBtn()?.addEventListener("click", async () => {
		try {
			rowError = "";
			if (!session) {
				await createSession();
				return;
			}
			const data = await request("POST", "/pairing", {});
			if (!data.pairingCode) throw new Error("The server did not return a pairing code.");
			applyIssuedCode(data.pairingCode, data.pairingExpiresAt, cursor);
			persist();
			render();
		} catch (err) {
			showRowError(err);
		}
	});
	document.getElementById("desktop-agent-webhook-save")?.addEventListener("click", async () => {
		try {
			await ensureSession();
			const url = document.getElementById("desktop-agent-webhook")?.value.trim() || "";
			const data = await request("POST", "/chat-webhook", { url });
			chatWebhook = data.url || "";
			rowError = "";
			hooks.onStatus?.(chatWebhook ? "Chat webhook saved" : "Chat webhook cleared");
			render();
		} catch (err) {
			showRowError(err);
		}
	});
	disconnectBtn()?.addEventListener("click", async () => {
		try {
			await request("POST", "/disconnect", {});
			paired = false;
			agentName = "";
			pairingCode = "";
			chatWebhook = "";
			persist();
			render();
		} catch (err) {
			hooks.onStatus?.(err.message);
		}
	});

	return {
		syncBackend(next) {
			backend = next || "";
			render();
			if (backend === "agent") ensureSession().catch((err) => hooks.onStatus?.(err.message));
		},
		isPaired() {
			return !!(session && paired);
		},
		connectedName() {
			return paired ? (agentName || "External agent") : "";
		},
		async postUser(text, turn) {
			await ensureSession();
			if (!paired) throw new Error("No external agent is connected. Pair one with the code under the model menu, then send again.");
			pendingTurn = turn || null;
			armReplyTimer();
			try {
				await post({ role: "user", text, clientId: `b-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}` });
			} catch (err) {
				pendingTurn = null;
				clearTimeout(replyTimer);
				throw err;
			}
		},
		cancelPending() {
			pendingTurn = null;
			clearTimeout(replyTimer);
		},
		mirror(role, text, opts = {}) {
			if (!session || !text) return;
			const body = { role, text };
			if (opts.channel === "theme") body.channel = "theme";
			post(body).catch(() => {});
		},
		async waitForAssistant(role, text, timeoutMs = 90000, opts = {}) {
			if (!session || !paired) throw new Error("No external agent is connected.");
			const channel = opts.channel === "theme" ? "theme" : opts.channel === "chatbot" ? "chatbot" : "";
			const slot = () => channel === "theme" ? themeCapture : channel === "chatbot" ? chatbotCapture : capture;
			const clearSlot = () => {
				if (channel === "theme") themeCapture = null;
				else if (channel === "chatbot") chatbotCapture = null;
				else capture = null;
			};
			let rejectCapture = null;
			const result = new Promise((resolve, reject) => {
				const timer = setTimeout(() => {
					if (slot()) {
						clearSlot();
						reject(new Error("External agent did not reply in time. The agent is not listening. Set a chat webhook (gs_set_chat_webhook, or the webhook field under External agent) so GS can wake it."));
					}
				}, timeoutMs);
				rejectCapture = (err) => {
					clearTimeout(timer);
					clearSlot();
					reject(err);
				};
				const deliver = (reply) => {
					clearTimeout(timer);
					clearSlot();
					resolve(reply);
				};
				if (channel === "theme") themeCapture = deliver;
				else if (channel === "chatbot") chatbotCapture = deliver;
				else capture = deliver;
			});
			try {
				await post({ role, text, ...(channel ? { channel } : {}) });
			} catch (err) {
				rejectCapture?.(err);
			}
			return result;
		},
		noteSceneChanged() {
			if (!session) return;
			clearTimeout(this._sceneTimer);
			this._sceneTimer = setTimeout(() => {
				const state = hooks.getSceneState?.();
				if (!state) return;
				request("PUT", "/scene", state).catch(() => {});
			}, 800);
		},
		publishSceneLoaded() {
			if (!session) return;
			clearTimeout(this._sceneTimer);
			const state = hooks.getSceneState?.({ loaded: true });
			if (!state) return;
			request("PUT", "/scene", state).catch((err) => hooks.onStatus?.(err.message));
		},
		resume,
		render,
	};
}
