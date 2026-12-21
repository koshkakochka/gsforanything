// In-scene chatbots. Scene code calls GS.chatbots.create. Built-in models
// answer through POST /api/chatbots. External agent mode posts the turn to
// the paired agent and never calls a cloud model. The Chatbots tab is one
// subtab per bot plus a Group view of every message.

import { callEnabledTool, enabledToolDefs, fillMcpCall, MCP_MAX_STEPS } from "./mcpChat.js";
import { isAbortError, iterateNormalizedSse } from "./llmStream.js";

const COLORS = ["#f472b6", "#38bdf8", "#a3e635", "#fbbf24", "#c4b5fd", "#fb7185", "#2dd4bf", "#fdba74"];
const CHATBOT_MODEL_DEFAULT = "agent";
const CHATBOT_MODEL_FALLBACK = "openai-sol";
const GENERATED = ["Nova", "Pip", "Lumen", "Moss", "Quinn", "Wren", "Sable", "Indy"];

export function splitEmotion(raw) {
	const text = String(raw || "").trim();
	const match = text.match(/^\[(happy|sad|surprised|thinking|angry|neutral)\]\s*/i);
	if (!match) return { emotion: "neutral", text };
	return { emotion: match[1].toLowerCase(), text: text.slice(match[0].length).trim() };
}

// While the leading [emotion] tag is still arriving, hold it back so a speech
// bubble does not flash the brackets. Once the tag closes, or the text is
// clearly not a tag, the visible words can render.
export function splitEmotionLive(raw) {
	const text = String(raw || "");
	const match = text.match(/^\[(happy|sad|surprised|thinking|angry|neutral)\]\s*/i);
	if (match) return { emotion: match[1].toLowerCase(), text: text.slice(match[0].length), ready: true };
	const trimmed = text.trimStart();
	if (trimmed.startsWith("[") && !trimmed.includes("]") && !trimmed.includes("\n") && trimmed.length < 16) {
		return { emotion: "neutral", text: "", ready: false };
	}
	return { emotion: "neutral", text: text.trim(), ready: true };
}

export function uniqueBotName(wanted, existing) {
	const used = new Set((existing || []).map((name) => String(name || "").trim().toLowerCase()));
	let base = String(wanted || "").replace(/\s+/g, " ").trim().slice(0, 40);
	if (!base) {
		base = GENERATED.find((name) => !used.has(name.toLowerCase())) || "Bot";
	}
	if (!used.has(base.toLowerCase())) return base;
	for (let n = 2; n < 100; n++) {
		const next = `${base} ${n}`.slice(0, 40);
		if (!used.has(next.toLowerCase())) return next;
	}
	return `${base} ${Date.now().toString(36)}`.slice(0, 40);
}

export function groupTranscript(bots) {
	const rows = [];
	for (const bot of bots || []) {
		for (const message of bot.messages || []) {
			rows.push({
				ts: message.ts,
				role: message.role,
				text: message.text,
				mcpCall: message.mcpCall,
				botId: bot.id,
				botName: bot.name,
				color: bot.color,
			});
		}
	}
	rows.sort((a, b) => a.ts - b.ts);
	return rows;
}

function chatbotReplyText(raw) {
	const trimmed = String(raw || "").trim();
	if (!trimmed) return "";
	try {
		const parsed = JSON.parse(trimmed);
		if (parsed && typeof parsed.text === "string" && parsed.text.trim()) return parsed.text.trim();
	} catch { /* plain text is the line */ }
	return trimmed;
}

export function installChatbots({ getBackend, getAgent, getRoster } = {}) {
	const bots = new Map();
	let seq = 0;
	let view = "group";
	let sending = false;
	let chatbotAbort = null;
	const chatbotSendQueue = [];

	const subtabs = () => document.getElementById("gs-chatbots-subtabs");
	const log = () => document.getElementById("gs-chatbots-log");
	const form = () => document.getElementById("gs-chatbots-form");
	const target = () => document.getElementById("gs-chatbots-target");
	const input = () => document.getElementById("gs-chatbots-input");
	const sendBtn = () => document.getElementById("gs-chatbots-send");

	function ordered() {
		return [...bots.values()];
	}

	function find(idOrName) {
		if (!idOrName) return null;
		if (bots.has(idOrName)) return bots.get(idOrName);
		const needle = String(idOrName).trim().toLowerCase();
		return ordered().find((bot) => bot.name.toLowerCase() === needle) || null;
	}

	function render() {
		const tabs = subtabs();
		const box = log();
		const select = target();
		if (!tabs || !box) return;
		tabs.innerHTML = "";
		const groupBtn = document.createElement("button");
		groupBtn.type = "button";
		groupBtn.className = "dchat-subtab" + (view === "group" ? " active" : "");
		groupBtn.textContent = "Group";
		groupBtn.addEventListener("click", () => { view = "group"; render(); });
		tabs.appendChild(groupBtn);
		for (const bot of ordered()) {
			const btn = document.createElement("button");
			btn.type = "button";
			btn.className = "dchat-subtab" + (view === bot.id ? " active" : "");
			btn.style.borderColor = bot.color;
			btn.textContent = bot.name;
			btn.addEventListener("click", () => { view = bot.id; render(); });
			tabs.appendChild(btn);
		}
		if (select) {
			const previous = select.value;
			select.innerHTML = "";
			const all = document.createElement("option");
			all.value = "*";
			all.textContent = "All bots";
			select.appendChild(all);
			for (const bot of ordered()) {
				const opt = document.createElement("option");
				opt.value = bot.id;
				opt.textContent = bot.name;
				select.appendChild(opt);
			}
			select.hidden = view !== "group";
			if (view === "group") select.value = [...select.options].some((opt) => opt.value === previous) ? previous : "*";
		}
		const field = input();
		if (field) {
			const bot = view === "group" ? null : bots.get(view);
			field.placeholder = bot ? `Message ${bot.name}` : "Message all bots, or pick one";
		}
		box.innerHTML = "";
		const rows = view === "group"
			? groupTranscript(ordered())
			: (bots.get(view)?.messages || []).map((message) => ({ ...message, botName: bots.get(view).name, color: bots.get(view).color }));
		if (!rows.length) {
			const empty = document.createElement("p");
			empty.className = "gs-chatbots-empty";
			empty.textContent = ordered().length
				? "No messages yet. Say something below."
				: "No chatbots yet. Ask to spin one up, or run GS.chatbots.create in the scene.";
			box.appendChild(empty);
		}
		for (const row of rows) {
			const item = document.createElement("div");
			item.className = "gs-chatbot-msg " + (row.role === "user" ? "user" : "bot");
			const who = document.createElement("div");
			who.className = "gs-chatbot-who";
			who.style.color = row.role === "user" ? "#c7d2fe" : row.color;
			who.textContent = row.role === "user" ? (view === "group" ? `You → ${row.botName}` : "You") : row.botName;
			const body = document.createElement("div");
			body.className = "gs-chatbot-text";
			if (row.mcpCall) {
				const details = document.createElement("details");
				fillMcpCall(details, row.mcpCall);
				body.appendChild(details);
			} else body.textContent = row.text;
			item.append(who, body);
			box.appendChild(item);
		}
		box.scrollTop = box.scrollHeight;
		const btn = sendBtn();
		if (btn) {
			btn.disabled = !ordered().length && !sending;
			btn.textContent = sending && chatbotAbort ? "Stop" : "Send";
		}
		renderBotAgent();
		const book = roster();
		book?.render?.();
		if (book && !book._chatbotsBound) {
			book._chatbotsBound = true;
			book.onChange?.(() => render());
		}
	}

	function roster() {
		return typeof getRoster === "function" ? getRoster() : null;
	}

	function renderBotAgent() {
		const label = document.getElementById("gs-chatbots-bot-agent-label");
		const select = document.getElementById("gs-chatbots-bot-agent");
		const bot = view === "group" ? null : bots.get(view);
		if (label) label.hidden = !bot;
		if (!select || !bot) return;
		const book = roster();
		const agents = book?.listAgents?.() || [{ id: "main", paired: false, agentName: "" }];
		const saved = roster()?.assignmentFor?.(bot);
		const previous = bot.agentChoice && bot.agentChoice !== "default"
			? bot.agentChoice
			: (saved && saved !== (roster()?.defaultAgentId?.() || "main") ? saved : (bot.agentChoice || "default"));
		select.innerHTML = "";
		const add = (value, text) => {
			const opt = document.createElement("option");
			opt.value = value;
			opt.textContent = text;
			select.appendChild(opt);
		};
		add("default", "Use the default chatbot agent");
		for (const agent of agents) {
			const name = agent.paired ? (agent.agentName || "External agent") : (agent.pairingCode ? `Waiting: ${agent.pairingCode}` : "Not connected");
			add(agent.id, agent.id === "main" ? `Chat tab pairing · ${name}` : name);
		}
		select.value = [...select.options].some((opt) => opt.value === previous) ? previous : "default";
	}

	function useAgent() {
		const model = document.getElementById("gs-chatbots-model")?.value || "";
		if (model) return model === "agent";
		const box = document.getElementById("gs-chatbots-use-agent");
		if (box) return !!box.checked;
		return true;
	}

	function selectedModel() {
		const chosen = document.getElementById("gs-chatbots-model")?.value || "";
		if (chosen && chosen !== "agent") return chosen;
		return CHATBOT_MODEL_FALLBACK;
	}

	function syncAgentChoice(fromModel) {
		const modelSel = document.getElementById("gs-chatbots-model");
		const useBox = document.getElementById("gs-chatbots-use-agent");
		if (!modelSel || !useBox) return;
		if (fromModel) useBox.checked = modelSel.value === "agent";
		else if (useBox.checked) modelSel.value = "agent";
		else if (modelSel.value === "agent") {
			const fallback = [...modelSel.options].find((opt) => opt.value === CHATBOT_MODEL_FALLBACK && !opt.disabled)
				|| [...modelSel.options].find((opt) => opt.value !== "agent" && !opt.disabled);
			if (fallback) modelSel.value = fallback.value;
		}
		modelSel.disabled = false;
		try {
			localStorage.setItem("gs.chatbots.useAgent", useBox.checked ? "1" : "0");
			if (modelSel.value) localStorage.setItem("gs.chatbots.model", modelSel.value);
		} catch { /* storage blocked */ }
	}

	function botUsesMcp(bot) {
		if (typeof bot?.mcp === "boolean") return bot.mcp;
		return !!document.getElementById("gs-chatbots-use-mcp")?.checked;
	}

	async function askModel(bot, onDelta) {
		const backend = bot.pinnedModel || selectedModel();
		const blocked = window.gsTokenBlockMessage?.(backend);
		if (blocked) throw new Error(blocked);
		const signal = chatbotAbort?.signal;
		const response = await fetch("/api/chatbots", {
			method: "POST",
			signal,
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({
				model: backend,
				systemPrompt: bot.systemPrompt,
				stream: true,
				messages: bot.messages.filter((message) => !message.pending && !message.streaming).map((message) => {
					if (message.role === "tool") return { role: "tool", toolCallId: message.toolCallId, name: message.name, content: message.text, isError: !!message.mcpCall?.error };
					if (message.toolCalls) return { role: "assistant", content: message.text || "", toolCalls: message.toolCalls };
					return { role: message.role === "user" ? "user" : "assistant", content: message.text };
				}),
				tools: botUsesMcp(bot) ? enabledToolDefs() : [],
			}),
		});
		let text = "";
		const toolCalls = [];
		let modelName = "";
		for await (const event of iterateNormalizedSse(response, signal)) {
			if (event.type === "delta" && event.text) {
				text += event.text;
				if (onDelta) onDelta(text);
			} else if (event.type === "tool_call" && event.name && event.arguments && typeof event.arguments === "object") {
				toolCalls.push({ id: event.id || event.name, name: event.name, arguments: event.arguments });
			} else if (event.type === "error") {
				throw new Error(event.message || "The chatbot did not answer.");
			} else if (event.type === "done" && event.model) modelName = event.model;
		}
		const reply = text.trim();
		if (!reply && !toolCalls.length) throw new Error("The chatbot returned nothing.");
		if (modelName) bot.model = modelName;
		else bot.model = backend;
		return { text: reply, toolCalls };
	}

	function botsForAgent(agentId) {
		return ordered().filter((bot) => (roster()?.assignmentFor?.(bot) || "main") === agentId);
	}

	function ingestAgentChat(agentId, message) {
		if (!message || (message.role !== "user" && message.role !== "assistant")) return;
		if (message.channel && message.channel !== "chatbot") return;
		const id = message.id || "";
		if (id && botsForAgent(agentId).some((bot) => bot.messages.some((row) => row.agentMessageId === id))) return;
		const assigned = botsForAgent(agentId);
		const wantedId = message.chatbotId || message.botId || "";
		const wantedName = String(message.chatbotName || message.botName || "").toLowerCase();
		let bot = wantedId ? assigned.find((row) => row.id === wantedId) : null;
		if (!bot && wantedName) bot = assigned.find((row) => row.name.toLowerCase() === wantedName) || null;
		if (!bot && view !== "group") bot = assigned.find((row) => row.id === view) || null;
		if (!bot && assigned.length === 1) bot = assigned[0];
		if (!bot) bot = assigned.find((row) => row.awaitingAgent) || null;
		if (!bot) return;
		if (message.role === "assistant" && bot.awaitingAgent) return;
		const text = String(message.text || "").trim();
		if (!text) return;
		if (message.replyTo && bot.messages.some((row) => row.agentMessageId === message.replyTo || row.id === message.replyTo)) {
			// The browser already has the prompt this reply answers. Still show
			// the assistant line below, unless that reply is already present.
		}
		if (message.role === "user") {
			const lastUser = [...bot.messages].reverse().find((row) => row.role === "user");
			if (lastUser && lastUser.text === text && !lastUser.agentMessageId) return;
			pushBotMessage(bot, { role: "user", text, ts: Date.now(), agentMessageId: id });
			render();
			return;
		}
		const lastAssistant = [...bot.messages].reverse().find((row) => row.role === "assistant" && !row.pending);
		if (lastAssistant && lastAssistant.text === chatbotReplyText(text) && lastAssistant.agentMessageId) return;
		const parsed = splitEmotion(chatbotReplyText(text));
		pushBotMessage(bot, { role: "assistant", text: parsed.text || text, ts: Date.now(), emotion: parsed.emotion, agentMessageId: id });
		emit(bot, "reply", { text: parsed.text || text, emotion: parsed.emotion, raw: text });
		if (bot.speak) speakAloud(parsed.text || text, bot);
		render();
	}

	function agentLinkFor(bot) {
		const book = roster();
		if (book?.linkForBot) return book.linkForBot(bot);
		return typeof getAgent === "function" ? getAgent() : null;
	}

	async function askAgent(bot) {
		const link = agentLinkFor(bot);
		if (!link?.isPaired?.()) {
			throw new Error("No external agent is paired for this chatbot. Pair an agent on the Chat tab or the Chatbots tab, then send again.");
		}
		const payload = {
			id: bot.id,
			name: bot.name,
			agentId: roster()?.assignmentFor?.(bot) || "main",
			systemPrompt: bot.systemPrompt,
			messages: bot.messages.filter((message) => !message.pending).map((message) => ({ role: message.role === "user" ? "user" : "assistant", content: message.text })),
		};
		const text = `GS_CHATBOT_TURN\n${JSON.stringify(payload)}\nReply with gs_chatbot_reply (channel chatbot). text is this bot's next line only. Pass botId ${bot.id}. Do not include vr-exec. Scene-channel gs_reply stays on the main chat.`;
		bot.awaitingAgent = true;
		let raw = "";
		try {
			raw = await link.waitForAssistant("user", text, 90000, { channel: "chatbot", botId: bot.id, botName: bot.name });
		} finally {
			bot.awaitingAgent = false;
		}
		const reply = chatbotReplyText(raw);
		if (!reply) throw new Error("The external agent returned nothing.");
		bot.model = "agent";
		return reply;
	}

	function emit(bot, event, detail) {
		for (const fn of bot.listeners?.[event] || []) {
			try { fn(detail); } catch (err) { console.warn("[chatbots]", err); }
		}
	}

	function speakAloud(text, bot) {
		const tts = window.GS && window.GS.tts;
		const line = String(text || "").trim();
		if (!tts || !line) return;
		tts.speak(line, { voice: bot.voice || undefined, rate: bot.rate || 1 }).catch((err) => {
			console.warn("[chatbots] tts", err);
		});
	}

	function pushBotMessage(bot, entry) {
		const idx = bot.messages.findIndex((message) => message.pending);
		if (idx === -1) bot.messages.push(entry);
		else bot.messages.splice(idx, 0, entry);
	}

	async function ask(bot, text, pendingMessage) {
		if (pendingMessage) pendingMessage.pending = false;
		else pushBotMessage(bot, { role: "user", text, ts: Date.now() });
		render();
		emit(bot, "thinking", { text });
		if (bot.speak) window.GS?.tts?.stop?.();
		const ownedAbort = !chatbotAbort;
		if (ownedAbort) chatbotAbort = new AbortController();
		bot.abort = chatbotAbort;
		let reply = "";
		let live = null;
		let streamed = "";
		const takeDelta = (full) => {
			const parsed = splitEmotionLive(full);
			if (!parsed.ready || !parsed.text) return;
			const visible = parsed.text;
			const prev = live?.text || "";
			if (!live) {
				live = { role: "assistant", text: visible, ts: Date.now(), emotion: parsed.emotion, streaming: true };
				pushBotMessage(bot, live);
			} else {
				live.text = visible;
				live.emotion = parsed.emotion;
			}
			streamed = visible;
			const detail = {
				text: visible,
				delta: visible.startsWith(prev) ? visible.slice(prev.length) : visible,
				emotion: parsed.emotion,
				raw: full,
			};
			emit(bot, "token", detail);
			emit(bot, "stream", detail);
			render();
		};
		try {
			if (useAgent()) {
				reply = await askAgent(bot);
			} else if (botUsesMcp(bot)) {
				let steps = 0;
				let turn = await askModel(bot, takeDelta);
				while (turn.toolCalls?.length && steps < MCP_MAX_STEPS) {
					steps++;
					if (live) {
						live.text = turn.text || live.text;
						live.toolCalls = turn.toolCalls;
						live.streaming = false;
						live = null;
					} else {
						pushBotMessage(bot, { role: "assistant", text: turn.text || "", toolCalls: turn.toolCalls, ts: Date.now() });
					}
					for (const call of turn.toolCalls) {
						let resultText = "";
						let isError = false;
						try {
							const ran = await callEnabledTool(call.name, call.arguments);
							resultText = ran.text || "";
							isError = !!ran.isError;
						} catch (err) {
							resultText = err.message || "The tool call failed.";
							isError = true;
						}
						pushBotMessage(bot, {
							role: "tool",
							text: resultText,
							toolCallId: call.id,
							name: call.name,
							ts: Date.now(),
							mcpCall: { name: call.name, args: call.arguments, result: resultText, error: isError },
						});
						render();
					}
					if (steps >= MCP_MAX_STEPS) {
						reply = turn.text || "Stopped after too many tool calls.";
						break;
					}
					turn = await askModel(bot, takeDelta);
				}
				if (!reply) reply = turn.text || "";
			} else {
				reply = (await askModel(bot, takeDelta)).text;
			}
			const parsed = splitEmotion(reply);
			if (live) {
				live.text = parsed.text || reply;
				live.emotion = parsed.emotion;
				live.streaming = false;
			} else if (!(streamed && streamed === (parsed.text || reply))) {
				pushBotMessage(bot, { role: "assistant", text: parsed.text || reply, ts: Date.now(), emotion: parsed.emotion });
			}
			emit(bot, "reply", { text: parsed.text || reply, emotion: parsed.emotion, raw: reply });
			if (bot.speak) speakAloud(parsed.text || reply, bot);
			return parsed.text || reply;
		} catch (err) {
			if (isAbortError(err) || bot.abort?.signal.aborted) {
				if (live) live.streaming = false;
				else if (!streamed) pushBotMessage(bot, { role: "assistant", text: "Stopped.", ts: Date.now() });
				return streamed || "";
			}
			throw err;
		} finally {
			if (bot.abort === chatbotAbort) bot.abort = null;
			if (ownedAbort) chatbotAbort = null;
			render();
			window.gsRefreshTokenBudget?.();
		}
	}

	async function sendTo(bot, text) {
		try {
			const reply = await ask(bot, text);
			render();
			return reply;
		} catch (err) {
			const message = (err && err.message) || "The chatbot could not reply.";
			pushBotMessage(bot, { role: "assistant", text: message, ts: Date.now() });
			emit(bot, "reply", { text: message, emotion: "neutral", raw: message });
			render();
			return message;
		}
	}

	function create(opts = {}) {
		const name = uniqueBotName(opts.name, ordered().map((bot) => bot.name));
		const bot = {
			id: `bot_${++seq}`,
			name,
			color: COLORS[(seq - 1) % COLORS.length],
			model: opts.model ? String(opts.model).slice(0, 80) : "",
			pinnedModel: opts.model ? String(opts.model).slice(0, 80) : "",
			systemPrompt: String(opts.systemPrompt || opts.prompt || "You are a character in this GS scene. Stay in character and answer in a few sentences.").slice(0, 4000),
			messages: [],
			mcp: typeof opts.mcp === "boolean" ? opts.mcp : undefined,
			listeners: { reply: new Set(), thinking: new Set(), token: new Set(), stream: new Set() },
			speak: opts.speak === true,
			voice: opts.voice ? String(opts.voice).slice(0, 80) : "",
			rate: Number.isFinite(Number(opts.rate)) && Number(opts.rate) > 0 ? Number(opts.rate) : 1,
			entity: null,
			agentChoice: "default",
		};
		bots.set(bot.id, bot);
		if (opts.agent) applyAgentChoice(bot, opts.agent);
		else {
			const saved = roster()?.assignmentFor?.(bot);
			if (saved) bot.agentChoice = saved === (roster()?.defaultAgentId?.() || "main") ? "default" : saved;
		}
		const handle = {
			id: bot.id,
			name: bot.name,
			get model() { return bot.model; },
			get agent() { return roster()?.assignmentFor?.(bot) || bot.agentChoice || "main"; },
			setAgent(agentId) { return applyAgentChoice(bot, agentId); },
			send(text) { return sendTo(bot, String(text || "")); },
			say(text) { return sendTo(bot, String(text || "")); },
			on(event, fn) {
				if ((event === "reply" || event === "thinking" || event === "token" || event === "stream") && typeof fn === "function") bot.listeners[event].add(fn);
				return handle;
			},
			attach(object) {
				bot.entity = object || null;
				if (object && object.userData) object.userData.chatbot = bot.name;
				return handle;
			},
			get entity() { return bot.entity; },
			remove() { remove(bot.id); },
		};
		bot.handle = handle;
		bots.set(bot.id, bot);
		view = bot.id;
		render();
		if (typeof window.gsSelectTab === "function") window.gsSelectTab("chatbots");
		return handle;
	}

	function applyAgentChoice(bot, agentId) {
		const choice = String(agentId || "default").trim() || "default";
		bot.agentChoice = choice;
		const book = roster();
		if (book?.assignBot) book.assignBot(bot, choice);
		render();
		return bot.agentChoice;
	}

	function remove(idOrName) {
		const bot = find(idOrName);
		if (!bot) return false;
		bots.delete(bot.id);
		if (view === bot.id) view = "group";
		render();
		return true;
	}

	function clear() {
		bots.clear();
		view = "group";
		render();
	}

	const api = {
		create,
		list() {
			return ordered().map((bot) => ({
				id: bot.id,
				name: bot.name,
				model: bot.model,
				agent: roster()?.assignmentFor?.(bot) || bot.agentChoice || "main",
			}));
		},
		selectedId() {
			return view === "group" ? "" : view;
		},
		get(idOrName) {
			const bot = find(idOrName);
			return bot ? bot.handle : null;
		},
		agents() { return roster()?.listAgents?.() || []; },
		assignAgent(idOrName, agentId) {
			const bot = find(idOrName);
			if (!bot) return null;
			return applyAgentChoice(bot, agentId);
		},
		defaultAgent(agentId) {
			if (agentId == null) return roster()?.defaultAgentId?.() || "main";
			return roster()?.assignDefault?.(agentId) || "main";
		},
		remove,
		clear,
	};

	function stopChatbotStreams() {
		chatbotAbort?.abort();
		for (const bot of bots.values()) bot.abort?.abort();
	}

	async function runChatbotSend(text, recipients, pendingByBot) {
		sending = true;
		const ownedAbort = !chatbotAbort;
		if (ownedAbort) chatbotAbort = new AbortController();
		render();
		try {
			for (const bot of recipients) {
				if (chatbotAbort?.signal.aborted) break;
				try {
					await ask(bot, text, pendingByBot ? pendingByBot.get(bot) : null);
				} catch (err) {
					if (isAbortError(err) || chatbotAbort?.signal.aborted) break;
					pushBotMessage(bot, { role: "assistant", text: err.message || "The chatbot failed.", ts: Date.now() });
				}
				render();
			}
		} finally {
			if (ownedAbort) chatbotAbort = null;
			sending = false;
		}
		const next = chatbotSendQueue.shift();
		if (next) {
			await runChatbotSend(next.text, next.recipients, next.pendingByBot);
			return;
		}
		render();
	}

	sendBtn()?.addEventListener("click", (event) => {
		if (!chatbotAbort && !ordered().some((bot) => bot.abort)) return;
		event.preventDefault();
		stopChatbotStreams();
	});

	const composer = form();
	if (composer) {
		composer.addEventListener("submit", (event) => {
			event.preventDefault();
			const field = input();
			const text = String(field?.value || "").trim();
			if (!text) return;
			const chosen = view === "group" ? (target()?.value || "*") : view;
			const recipients = chosen === "*" ? ordered() : [bots.get(chosen)].filter(Boolean);
			if (!recipients.length) return;
			if (field) field.value = "";
			if (sending) {
				const pendingByBot = new Map();
				for (const bot of recipients) {
					const message = { role: "user", text, ts: Date.now(), pending: true };
					bot.messages.push(message);
					pendingByBot.set(bot, message);
				}
				chatbotSendQueue.push({ text, recipients, pendingByBot });
				render();
				return;
			}
			void runChatbotSend(text, recipients, null);
		});
	}
	input()?.addEventListener("keydown", (event) => {
		if (event.key === "Enter" && !event.shiftKey) {
			event.preventDefault();
			form()?.requestSubmit();
		}
	});

	const bindFold = (toggleId, rowId) => {
		const toggle = document.getElementById(toggleId);
		const row = document.getElementById(rowId);
		toggle?.addEventListener("click", () => {
			const open = !row.classList.contains("is-open");
			if (open) {
				for (const other of document.querySelectorAll("#dchat-panel-chatbots .gs-chatbots-fold.is-open")) {
					if (other === row) continue;
					other.classList.remove("is-open");
					other.querySelector(".gs-chatbots-fold-toggle")?.setAttribute("aria-expanded", "false");
				}
			}
			row.classList.toggle("is-open", open);
			toggle.setAttribute("aria-expanded", open ? "true" : "false");
		});
	};
	bindFold("gs-chatbots-agent-toggle", "gs-chatbots-agent-row");
	bindFold("gs-chatbots-mcp-toggle", "gs-chatbots-mcp-row");

	document.getElementById("gs-chatbots-bot-agent")?.addEventListener("change", (event) => {
		const bot = view === "group" ? null : bots.get(view);
		if (!bot) return;
		applyAgentChoice(bot, event.target.value);
	});
	const mcpBox = document.getElementById("gs-chatbots-use-mcp");
	if (mcpBox) {
		try { mcpBox.checked = localStorage.getItem("gs.chatbots.mcp") === "1"; } catch { /* storage blocked */ }
		mcpBox.addEventListener("change", () => {
			try { localStorage.setItem("gs.chatbots.mcp", mcpBox.checked ? "1" : "0"); } catch { /* storage blocked */ }
		});
	}
	const useBox = document.getElementById("gs-chatbots-use-agent");
	const modelSel = document.getElementById("gs-chatbots-model");
	if (useBox) {
		useBox.addEventListener("change", () => syncAgentChoice(false));
	}
	if (modelSel) {
		fetch("/api/backends").then((res) => res.json()).then((data) => {
			const savedRaw = (() => { try { return localStorage.getItem("gs.chatbots.model") || ""; } catch { return ""; } })();
			const savedAgent = (() => { try { return localStorage.getItem("gs.chatbots.useAgent"); } catch { return null; } })();
			const saved = savedRaw === "ollama" ? "" : savedRaw;
			modelSel.innerHTML = "";
			let first = "";
			for (const [id, info] of Object.entries(data.backends || {})) {
				if (id === "ollama" || info?.provider === "ollama") continue;
				const opt = document.createElement("option");
				opt.value = id;
				opt.dataset.gsLabel = info.label || id;
				opt.dataset.gsProvider = info.provider || "";
				opt.textContent = info.available ? (info.label || id) : `${info.label || id} — no API key`;
				opt.disabled = !info.available;
				if (!first && info.available) first = id;
				modelSel.appendChild(opt);
			}
			window.gsRegroupModelSelect?.(modelSel);
			window.gsRefreshTokenBudget?.();
			const usable = (id) => id && id !== "ollama" && [...modelSel.options].some((opt) => opt.value === id && !opt.disabled);
			const fallbackDefault = (data.default === "ollama" || data.default === "agent" ? "" : data.default) || "";
			let wanted = CHATBOT_MODEL_DEFAULT;
			if (usable(saved)) wanted = saved;
			else if (savedAgent === "0") wanted = usable(CHATBOT_MODEL_FALLBACK) ? CHATBOT_MODEL_FALLBACK : (first || fallbackDefault || "");
			modelSel.value = usable(wanted) ? wanted : (usable(CHATBOT_MODEL_FALLBACK) ? CHATBOT_MODEL_FALLBACK : (first || fallbackDefault || ""));
			if (useBox) useBox.checked = modelSel.value === "agent";
			modelSel.disabled = false;
		}).catch(() => {});
		modelSel.addEventListener("change", () => syncAgentChoice(true));
	}

	window.GS = window.GS || {};
	window.GS.chatbots = api;
	window.gsIngestChatbotAgentMessage = (agentId, message) => ingestAgentChat(agentId || "main", message);
	window.addEventListener("gs-chatbot-agents", () => render());
	render();
	return api;
}
