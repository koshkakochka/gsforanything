// In-scene chatbots. Scene code calls GS.chatbots.create. Replies are asked
// from POST /api/chatbots so the model key stays on the server. The Chatbots
// tab is one subtab per bot plus a Group view of every message.

const COLORS = ["#f472b6", "#38bdf8", "#a3e635", "#fbbf24", "#c4b5fd", "#fb7185", "#2dd4bf", "#fdba74"];
const GENERATED = ["Nova", "Pip", "Lumen", "Moss", "Quinn", "Wren", "Sable", "Indy"];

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
				botId: bot.id,
				botName: bot.name,
				color: bot.color,
			});
		}
	}
	rows.sort((a, b) => a.ts - b.ts);
	return rows;
}

export function installChatbots({ getBackend } = {}) {
	const bots = new Map();
	let seq = 0;
	let view = "group";
	let sending = false;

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
			body.textContent = row.text;
			item.append(who, body);
			box.appendChild(item);
		}
		box.scrollTop = box.scrollHeight;
		if (sendBtn()) sendBtn().disabled = sending || !ordered().length;
	}

	async function ask(bot, text) {
		bot.messages.push({ role: "user", text, ts: Date.now() });
		render();
		const backend = bot.model || (typeof getBackend === "function" ? getBackend() : "") || "";
		const response = await fetch("/api/chatbots", {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({
				model: backend,
				systemPrompt: bot.systemPrompt,
				messages: bot.messages.map((message) => ({ role: message.role === "user" ? "user" : "assistant", content: message.text })),
			}),
		});
		const data = await response.json().catch(() => ({}));
		if (!response.ok) throw new Error(data.error || "The chatbot did not answer.");
		const reply = String(data.text || "").trim();
		if (!reply) throw new Error("The chatbot returned nothing.");
		bot.messages.push({ role: "assistant", text: reply, ts: Date.now() });
		if (data.model) bot.model = data.model;
		return reply;
	}

	async function sendTo(bot, text) {
		const reply = await ask(bot, text);
		render();
		return reply;
	}

	function create(opts = {}) {
		const name = uniqueBotName(opts.name, ordered().map((bot) => bot.name));
		const bot = {
			id: `bot_${++seq}`,
			name,
			color: COLORS[(seq - 1) % COLORS.length],
			model: opts.model ? String(opts.model).slice(0, 80) : "",
			systemPrompt: String(opts.systemPrompt || opts.prompt || "You are a character in this GS scene. Stay in character and answer in a few sentences.").slice(0, 4000),
			messages: [],
		};
		bots.set(bot.id, bot);
		view = bot.id;
		render();
		if (typeof window.gsSelectTab === "function") window.gsSelectTab("chatbots");
		const handle = {
			id: bot.id,
			name: bot.name,
			model: bot.model,
			send(text) { return sendTo(bot, String(text || "")); },
			say(text) { return sendTo(bot, String(text || "")); },
			remove() { remove(bot.id); },
		};
		return handle;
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
		list() { return ordered().map((bot) => ({ id: bot.id, name: bot.name, model: bot.model })); },
		get(idOrName) {
			const bot = find(idOrName);
			if (!bot) return null;
			return { id: bot.id, name: bot.name, send: (text) => sendTo(bot, text), say: (text) => sendTo(bot, text), remove: () => remove(bot.id) };
		},
		remove,
		clear,
	};

	const composer = form();
	if (composer) {
		composer.addEventListener("submit", async (event) => {
			event.preventDefault();
			const field = input();
			const text = String(field?.value || "").trim();
			if (!text || sending) return;
			const chosen = view === "group" ? (target()?.value || "*") : view;
			const recipients = chosen === "*" ? ordered() : [bots.get(chosen)].filter(Boolean);
			if (!recipients.length) return;
			sending = true;
			if (field) field.value = "";
			render();
			for (const bot of recipients) {
				try {
					await ask(bot, text);
				} catch (err) {
					bot.messages.push({ role: "assistant", text: err.message || "The chatbot failed.", ts: Date.now() });
				}
				render();
			}
			sending = false;
			render();
		});
	}
	input()?.addEventListener("keydown", (event) => {
		if (event.key === "Enter" && !event.shiftKey) {
			event.preventDefault();
			form()?.requestSubmit();
		}
	});

	window.GS = window.GS || {};
	window.GS.chatbots = api;
	render();
	return api;
}
