// Browser side of an external-agent session. The GS window creates the
// session, shows the pairing code, and long-polls for messages the paired
// tool writes. Assistant messages are handed to main.js, which draws them
// and runs vr-exec blocks. Cloud-model replies can be mirrored into the
// same transcript so the tool can read the chat while a provider is selected.

const STORAGE_KEY = "gs.agentSession.v1";

function authHeaders(token, json) {
	const headers = { Authorization: `Bearer ${token}` };
	if (json) headers["Content-Type"] = "application/json";
	return headers;
}

export function createAgentLink(hooks) {
	let session = null;
	let cursor = 0;
	let paired = false;
	let agentName = "";
	let pairingCode = "";
	let pollGeneration = 0;
	let backend = "";
	let capture = null;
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
		}));
	}

	function setHidden(el, hidden) {
		if (el) el.hidden = hidden;
	}

	function render() {
		const status = statusEl();
		if (!status) return;
		const waiting = !!pairingCode && !paired;
		if (paired) status.textContent = `Connected: ${agentName || "External agent"}`;
		else if (waiting) status.textContent = "Waiting for Claude Code, Grok Build, or GrokBot";
		else status.textContent = "External agent: not connected";
		const code = codeEl();
		if (code) {
			code.textContent = pairingCode || "";
			setHidden(code, !waiting);
		}
		setHidden(connectBtn(), !!session);
		setHidden(copyBtn(), !waiting);
		setHidden(newBtn(), !session);
		setHidden(disconnectBtn(), !paired);
		const help = helpEl();
		if (help) {
			if (paired && backend === "agent") help.textContent = "This tool answers the chat and can change the scene. Cloud models stay in the list.";
			else if (paired) help.textContent = "The tool can read this chat and add messages. Select External agent to let it answer.";
			else if (waiting) help.textContent = "Enter this code in the agent tool. Select External agent as the model so that tool answers.";
			else help.textContent = "Pair Claude Code, Grok Build, or GrokBot. No API key is used on this site.";
		}
		const input = document.getElementById("desktop-chat-input");
		if (input && backend === "agent") input.placeholder = paired ? "Message your paired agent..." : "Pair an agent, then send...";
		else if (input && input.placeholder.startsWith("Message your paired") || (input && input.placeholder.startsWith("Pair an agent"))) {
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
			if (paired) pairingCode = "";
			persist();
			render();
			return;
		}
		if (ev.type === "scene") return;
		if (ev.type !== "message" || !ev.message) return;
		const message = ev.message;
		if (!claim(message)) return;
		if (message.source === "browser") return;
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
					forget();
					hooks.onStatus?.("Agent session ended. Pair again.");
					break;
				}
				const data = await res.json();
				if (typeof data.paired === "boolean") {
					paired = data.paired;
					agentName = data.agentName || "";
					if (paired) pairingCode = "";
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
		pairingCode = data.pairingCode || "";
		paired = false;
		agentName = "";
		cursor = data.cursor || 0;
		persist();
		render();
		startPoll();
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
		try {
			const data = await request("GET", "");
			paired = !!data.paired;
			agentName = data.agentName || "";
			if (paired) pairingCode = "";
			if (typeof data.cursor === "number") cursor = data.cursor;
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

	connectBtn()?.addEventListener("click", () => {
		ensureSession().catch((err) => hooks.onStatus?.(err.message));
	});
	copyBtn()?.addEventListener("click", async () => {
		if (!pairingCode) return;
		try {
			await navigator.clipboard.writeText(pairingCode);
			hooks.onStatus?.("Pairing code copied");
		} catch {
			const code = codeEl();
			if (code) {
				const range = document.createRange();
				range.selectNodeContents(code);
				const sel = getSelection();
				sel.removeAllRanges();
				sel.addRange(range);
			}
			hooks.onStatus?.("Select the code and copy it");
		}
	});
	newBtn()?.addEventListener("click", async () => {
		try {
			if (!session) {
				await createSession();
				return;
			}
			const data = await request("POST", "/pairing", {});
			pairingCode = data.pairingCode || "";
			persist();
			render();
		} catch (err) {
			hooks.onStatus?.(err.message);
		}
	});
	disconnectBtn()?.addEventListener("click", async () => {
		try {
			await request("POST", "/disconnect", {});
			paired = false;
			agentName = "";
			pairingCode = "";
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
		mirror(role, text) {
			if (!session || !text) return;
			post({ role, text }).catch(() => {});
		},
		async waitForAssistant(role, text, timeoutMs = 90000) {
			if (!session || !paired) throw new Error("No external agent is connected.");
			let rejectCapture = null;
			const result = new Promise((resolve, reject) => {
				const timer = setTimeout(() => {
					if (capture) {
						capture = null;
						reject(new Error("External agent did not reply in time"));
					}
				}, timeoutMs);
				rejectCapture = (err) => {
					clearTimeout(timer);
					capture = null;
					reject(err);
				};
				capture = (reply) => {
					clearTimeout(timer);
					capture = null;
					resolve(reply);
				};
			});
			try {
				await post({ role, text });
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
		resume,
		render,
	};
}
