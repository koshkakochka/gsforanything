#!/usr/bin/env node
// Talk to a live GS (gsforanything.com) session as the external agent.
//
//   node gs-agent.mjs pair ABCD-EFGH --base https://gsforanything.com --name "Claude Code"
//   node gs-agent.mjs reply --text 'Hello' --wait user
//   node gs-agent.mjs scene
//   node gs-agent.mjs mcp
//
// The pairing code is shown in the GS window (Model row → External agent).
// Tokens are stored in $GS_AGENT_HOME/agent-session.json (default ~/.gsforanything)
// with mode 0600. GS_BASE_URL, GS_SESSION_ID, and GS_AGENT_TOKEN override the file.

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";

const HOME = process.env.GS_AGENT_HOME || path.join(os.homedir(), ".gsforanything");
const CONFIG_PATH = path.join(HOME, "agent-session.json");

function fail(message, code = 1) {
	const payload = JSON.stringify({ error: message });
	if (process.argv.includes("mcp")) {
		process.stderr.write(payload + "\n");
	} else {
		process.stdout.write(payload + "\n");
	}
	process.exit(code);
}

function loadConfig() {
	let file = {};
	try { file = JSON.parse(fs.readFileSync(CONFIG_PATH, "utf8")); } catch { file = {}; }
	return {
		baseUrl: (process.env.GS_BASE_URL || file.baseUrl || "https://gsforanything.com").replace(/\/+$/, ""),
		sessionId: process.env.GS_SESSION_ID || file.sessionId || "",
		agentToken: process.env.GS_AGENT_TOKEN || file.agentToken || "",
		agentName: process.env.GS_AGENT_NAME || file.agentName || "External agent",
	};
}

function saveConfig(next) {
	fs.mkdirSync(HOME, { recursive: true, mode: 0o700 });
	const body = JSON.stringify({ ...loadConfig(), ...next, savedAt: new Date().toISOString() }, null, 2);
	fs.writeFileSync(CONFIG_PATH, body, { mode: 0o600 });
}

function parseArgs(argv) {
	const out = { _: [] };
	for (let i = 0; i < argv.length; i++) {
		const token = argv[i];
		if (token.startsWith("--")) {
			const key = token.slice(2);
			const next = argv[i + 1];
			if (next == null || next.startsWith("--")) out[key] = true;
			else { out[key] = next; i++; }
		} else out._.push(token);
	}
	return out;
}

async function api(method, urlPath, { body, token, baseUrl, search } = {}) {
	const url = new URL(urlPath, baseUrl || loadConfig().baseUrl);
	if (search) {
		for (const [key, value] of Object.entries(search)) {
			if (value != null && value !== "") url.searchParams.set(key, String(value));
		}
	}
	const headers = { Accept: "application/json" };
	if (body !== undefined) headers["Content-Type"] = "application/json";
	if (token) headers.Authorization = `Bearer ${token}`;
	let res;
	try {
		res = await fetch(url, {
			method,
			headers,
			body: body === undefined ? undefined : JSON.stringify(body),
		});
	} catch (err) {
		throw new Error(`Could not reach ${url.origin}: ${err.message}`);
	}
	const text = await res.text();
	let data = {};
	try { data = text ? JSON.parse(text) : {}; } catch { throw new Error(`Non-JSON response (${res.status}): ${text.slice(0, 160)}`); }
	if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
	return data;
}

async function cmdPair(args) {
	const code = args.code || args._[1];
	if (!code || code === true) fail("Usage: gs-agent.mjs pair <CODE> --base <url> --name <tool name>");
	const baseUrl = (args.base || process.env.GS_BASE_URL || "https://gsforanything.com").replace(/\/+$/, "");
	const agentName = args.name || "External agent";
	const data = await api("POST", "/api/agent/pair", {
		baseUrl,
		body: { pairingCode: code, agentName },
	});
	saveConfig({
		baseUrl,
		sessionId: data.sessionId,
		agentToken: data.agentToken,
		agentName: data.agentName || agentName,
	});
	return {
		paired: true,
		sessionId: data.sessionId,
		agentName: data.agentName,
		baseUrl,
		promptsUrl: data.promptsUrl,
		cursor: data.cursor,
		expiresAt: data.expiresAt,
		warning: data.warning,
		config: CONFIG_PATH,
	};
}

async function cmdGenerateModel(args) {
	const cfg = requireSession();
	const prompt = args.prompt || args.text;
	if (!prompt || prompt === true) fail("Usage: gs-agent.mjs generate-model --prompt \"a chest\" [--provider tripo] [--model P1-20260311] [--image URL] [--target-size 0.9] [--axis height] [--position 0,0,-2] [--scale 1]");
	const body = { prompt: String(prompt) };
	if (args.provider && args.provider !== true) body.provider = String(args.provider);
	if (args.model && args.model !== true) body.model = String(args.model);
	if (args.image && args.image !== true) body.image = String(args.image);
	const rawSize = args["target-size"] && args["target-size"] !== true ? args["target-size"] : args.targetSize;
	const targetSize = rawSize && rawSize !== true ? Number(rawSize) : null;
	const axis = args.axis && args.axis !== true ? String(args.axis) : (targetSize ? "max" : null);
	if (targetSize && Number.isFinite(targetSize)) body.opts = { ...(body.opts || {}), targetMeters: targetSize, sizeAxis: axis || "max", autoSize: true };
	const data = await api("POST", `/api/agent/sessions/${cfg.sessionId}/model-gen`, { token: cfg.agentToken, baseUrl: cfg.baseUrl, body });
	const position = typeof args.position === "string" ? args.position.split(",").map((n) => Number(n.trim())) : null;
	return { ...data, position: position && position.length === 3 && position.every((n) => Number.isFinite(n)) ? position : null, scale: args.scale && args.scale !== true ? Number(args.scale) : null, targetSize: targetSize && Number.isFinite(targetSize) ? targetSize : null, axis };
}

async function cmdModelStatus(args) {
	const cfg = requireSession();
	const id = args.id || args._[1];
	if (!id || id === true) fail("Usage: gs-agent.mjs model-status <taskId>");
	return api("GET", `/api/agent/sessions/${cfg.sessionId}/model-gen/${encodeURIComponent(id)}`, { token: cfg.agentToken, baseUrl: cfg.baseUrl });
}

function requireSession() {
	const cfg = loadConfig();
	if (!cfg.sessionId || !cfg.agentToken) fail("Not paired. Run: gs-agent.mjs pair <CODE> --base <url>");
	return cfg;
}

function channelOf(args) {
	const channel = args.channel || "";
	if (!channel || channel === true) return "";
	if (channel !== "scene" && channel !== "theme" && channel !== "chatbot") throw new Error("channel must be scene, theme, or chatbot");
	return channel;
}

function normalizeVrExecFences(text) {
	return String(text || "").replace(/```vr-exec[ \t]+[A-Za-z0-9_+#.-]+[ \t]*\r?\n/g, "```vr-exec\n");
}

async function cmdStatus() {
	const cfg = requireSession();
	const data = await api("GET", `/api/agent/sessions/${cfg.sessionId}`, { token: cfg.agentToken, baseUrl: cfg.baseUrl });
	return { ...data, baseUrl: cfg.baseUrl };
}

async function cmdSend(args, role) {
	const cfg = requireSession();
	const text = args.text || args._.slice(1).join(" ");
	if (!text || text === true) fail(`Usage: gs-agent.mjs ${role === "assistant" ? "reply" : "send"} --text "..."`);
	const waitFor = args.wait || args.waitFor || "";
	let waitMs = Number(args["wait-ms"] || args.waitMs || (waitFor ? 20000 : 0));
	const deadline = Date.now() + (Number(args.timeout || (waitFor ? 120000 : 0)) || 0);
	const channel = channelOf(args);
	const body = { role, text };
	if (channel) body.channel = channel;
	const botId = args.chatbotId || args["chatbot-id"] || args.botId || args["bot-id"];
	const botName = args.chatbotName || args["chatbot-name"] || args.botName || args["bot-name"];
	if (botId) body.botId = String(botId).slice(0, 80);
	if (botName) body.botName = String(botName).slice(0, 40);
	if (args.replyTo || args["reply-to"]) body.replyTo = String(args.replyTo || args["reply-to"]).slice(0, 80);
	if (args["client-id"]) body.clientId = args["client-id"];
	if (waitFor) {
		body.waitFor = waitFor;
		body.waitMs = Math.min(20000, Math.max(0, waitMs));
	}
	let data = await api("POST", `/api/agent/sessions/${cfg.sessionId}/messages`, {
		token: cfg.agentToken,
		baseUrl: cfg.baseUrl,
		body,
	});
	while (waitFor && data.timedOut && Date.now() < deadline) {
		const slice = Math.min(20000, Math.max(1000, deadline - Date.now()));
		data = {
			...data,
			...(await api("GET", `/api/agent/sessions/${cfg.sessionId}/events`, {
				token: cfg.agentToken,
				baseUrl: cfg.baseUrl,
				search: { after: data.cursor, waitMs: slice, waitFor, channel },
			})),
		};
	}
	return data;
}

async function cmdTranscript(args) {
	const cfg = requireSession();
	return api("GET", `/api/agent/sessions/${cfg.sessionId}/events`, {
		token: cfg.agentToken,
		baseUrl: cfg.baseUrl,
		search: { after: args.after || 0, waitMs: args["wait-ms"] || 0, waitFor: args.wait || "", channel: channelOf(args), chatbotId: args.chatbotId || args["chatbot-id"] || args.botId || "", chatbotName: args.chatbotName || args["chatbot-name"] || args.botName || "" },
	});
}

async function cmdWait(args) {
	const cfg = requireSession();
	const timeout = Number(args.timeout || 120000);
	const deadline = Date.now() + timeout;
	const waitFor = args.wait || args.for || "";
	let after = args.after || 0;
	let last = { events: [], cursor: after, timedOut: true };
	while (Date.now() < deadline) {
		const slice = Math.min(20000, Math.max(1000, deadline - Date.now()));
		last = await api("GET", `/api/agent/sessions/${cfg.sessionId}/events`, {
			token: cfg.agentToken,
			baseUrl: cfg.baseUrl,
			search: { after, waitMs: slice, waitFor, channel: channelOf(args), chatbotId: args.chatbotId || args["chatbot-id"] || args.botId || "", chatbotName: args.chatbotName || args["chatbot-name"] || args.botName || "" },
		});
		after = last.cursor ?? after;
		if (!last.timedOut) return last;
	}
	return { ...last, timedOut: true, cursor: after };
}

async function cmdMirror(args) {
	const userText = args["user-text"] ?? args.userText ?? "";
	const replyText = args["reply-text"] ?? args.replyText ?? "";
	const hasUser = userText && userText !== true;
	const hasReply = replyText && replyText !== true;
	if (!hasUser && !hasReply) throw new Error("Usage: gs-agent.mjs mirror [--user-text ...] [--reply-text ...] [--channel scene|theme|chatbot] [--chatbot-id ...] [--chatbot-name ...]");
	const channel = channelOf(args);
	const cfg = requireSession();
	const results = [];
	const postOne = async (role, text) => {
		const body = { role, text };
		if (channel) body.channel = channel;
		const botId = args.chatbotId || args["chatbot-id"] || args.botId || args["bot-id"];
		const botName = args.chatbotName || args["chatbot-name"] || args.botName || args["bot-name"];
		if (botId) body.botId = String(botId).slice(0, 80);
		if (botName) body.botName = String(botName).slice(0, 40);
		if (args.replyTo || args["reply-to"]) body.replyTo = String(args.replyTo || args["reply-to"]).slice(0, 80);
		return api("POST", `/api/agent/sessions/${cfg.sessionId}/messages`, {
			token: cfg.agentToken,
			baseUrl: cfg.baseUrl,
			body,
		});
	};
	const storedUser = hasUser ? String(userText) : "";
	const storedReply = hasReply ? normalizeVrExecFences(String(replyText)) : "";
	if (storedUser) results.push(await postOne("user", storedUser));
	if (storedReply) results.push(await postOne("assistant", storedReply));
	const entry = {
		ts: new Date().toISOString(),
		channel: channel || "scene",
		userText: storedUser,
		replyText: storedReply,
		sessionId: cfg.sessionId,
	};
	fs.mkdirSync(HOME, { recursive: true, mode: 0o700 });
	fs.appendFileSync(path.join(HOME, "mirror-log.jsonl"), JSON.stringify(entry) + "\n");
	return { ok: true, channel: entry.channel, posted: results.length, log: path.join(HOME, "mirror-log.jsonl"), results };
}

async function cmdScene() {
	const cfg = requireSession();
	return api("GET", `/api/agent/sessions/${cfg.sessionId}/scene`, { token: cfg.agentToken, baseUrl: cfg.baseUrl });
}

async function cmdPrompts(args) {
	const baseUrl = (args.base || loadConfig().baseUrl).replace(/\/+$/, "");
	return api("GET", "/api/prompts", { baseUrl });
}

async function cmdDisconnect() {
	const cfg = requireSession();
	const data = await api("POST", `/api/agent/sessions/${cfg.sessionId}/disconnect`, {
		token: cfg.agentToken,
		baseUrl: cfg.baseUrl,
		body: {},
	});
	saveConfig({ agentToken: "", sessionId: "" });
	return data;
}

async function cmdStream() {
	const cfg = requireSession();
	const url = new URL(`/api/agent/sessions/${cfg.sessionId}/stream`, cfg.baseUrl);
	const res = await fetch(url, { headers: { Authorization: `Bearer ${cfg.agentToken}`, Accept: "text/event-stream" } });
	if (!res.ok || !res.body) {
		const text = await res.text();
		fail(text.slice(0, 200) || `HTTP ${res.status}`);
	}
	const reader = res.body.getReader();
	const decoder = new TextDecoder();
	let buf = "";
	while (true) {
		const { done, value } = await reader.read();
		if (done) break;
		buf += decoder.decode(value, { stream: true });
		let idx;
		while ((idx = buf.indexOf("\n\n")) >= 0) {
			const raw = buf.slice(0, idx);
			buf = buf.slice(idx + 2);
			const dataLine = raw.split("\n").filter((line) => line.startsWith("data:")).map((line) => line.slice(5).trim()).join("\n");
			const eventLine = raw.split("\n").find((line) => line.startsWith("event:"));
			if (!dataLine) continue;
			let data = dataLine;
			try { data = JSON.parse(dataLine); } catch { /* keep string */ }
			process.stdout.write(JSON.stringify({ event: eventLine ? eventLine.slice(6).trim() : "message", data }) + "\n");
		}
	}
}

const TOOLS = [
	{
		"name": "gs_pair",
		"description": "Pair with the code shown in the GS window. Saves the session token locally.",
		"inputSchema": {
			"type": "object",
			"properties": {
				"pairingCode": {
					"type": "string"
				},
				"baseUrl": {
					"type": "string"
				},
				"agentName": {
					"type": "string"
				}
			},
			"required": [
				"pairingCode"
			]
		}
	},
	{
		"name": "gs_status",
		"description": "Read whether the GS session is still paired.",
		"inputSchema": {
			"type": "object",
			"properties": {}
		}
	},
	{
		"name": "gs_prompts",
		"description": "Fetch the GS scene-coding instructions (system prompt). Follow them when writing vr-exec code.",
		"inputSchema": {
			"type": "object",
			"properties": {
				"baseUrl": {
					"type": "string"
				}
			}
		}
	},
	{
		"name": "gs_transcript",
		"description": "Read chat events after a cursor, including user messages waiting in the GS chat. Pass timeoutMs 0 to return immediately. Pass waitFor=user to block until the person in GS speaks. Agents that do not poll should use gs_set_chat_webhook and then gs_chat_pending. channel is scene (default, all events when omitted), theme, or chatbot.",
		"inputSchema": {
			"type": "object",
			"properties": {
				"after": {
					"type": "number"
				},
				"waitFor": {
					"type": "string"
				},
				"timeoutMs": {
					"type": "number"
				},
				"channel": {
					"type": "string",
					"description": "scene, theme, or chatbot"
				},
				"chatbotId": {
					"type": "string"
				},
				"chatbotName": {
					"type": "string"
				}
			}
		}
	},
	{
		"name": "gs_wait",
		"description": "Long-poll for new chat events. Prefer gs_set_chat_webhook plus gs_chat_pending if you do not run continuously. waitFor=user blocks until the person in GS speaks; waitFor=system waits for a code-error note. channel=theme waits on the Theme tab only. channel=chatbot waits for a GS_CHATBOT_TURN; answer it with gs_chatbot_reply and no vr-exec. A scene event with loaded:true carries the Code-tab codeBlocks of a scene that was just loaded. Call again with the returned cursor when timedOut is true.",
		"inputSchema": {
			"type": "object",
			"properties": {
				"after": {
					"type": "number"
				},
				"waitFor": {
					"type": "string",
					"description": "user, assistant, system, or any"
				},
				"timeoutMs": {
					"type": "number"
				},
				"channel": {
					"type": "string",
					"description": "scene, theme, or chatbot"
				},
				"chatbotId": {
					"type": "string"
				},
				"chatbotName": {
					"type": "string"
				}
			}
		}
	},
	{
		"name": "gs_chat_pending",
		"description": "Fetch GS chat messages that are still waiting for your reply. Does not block. Call this when a chat webhook wakes you, or any time you should check the GS chat. Each message has id, text, channel, and cursor. Answer scene messages with gs_reply. Answer chatbot messages with gs_chatbot_reply. channel defaults to scene (the main chat). Pass channel=chatbot for GS_CHATBOT_TURN messages. Pass after to skip messages you already handled.",
		"inputSchema": {
			"type": "object",
			"properties": {
				"after": {
					"type": "number"
				},
				"channel": {
					"type": "string",
					"description": "scene, theme, or chatbot"
				}
			}
		}
	},
	{
		"name": "gs_set_chat_webhook",
		"description": "Save an http(s) URL for this pairing. When someone sends a chat message in GS, GS POSTs JSON { messageId, text, channel, role, cursor, ts, pairing: { sessionId, agentName } } to that URL so an agent that does not poll can wake up. Then call gs_chat_pending and gs_reply. Pass secret to send Authorization: Bearer <secret> on that POST. Pass an empty url to clear the URL and secret. Omit secret to keep a stored key; pass secret \"\" to clear only the key.",
		"inputSchema": {
			"type": "object",
			"properties": {
				"url": {
					"type": "string",
					"description": "https://example.com/gs-chat, or empty to clear"
				},
				"secret": {
					"type": "string",
					"description": "Optional Bearer key. GS never returns it. Empty string clears a stored key."
				}
			}
		}
	},
	{
		"name": "gs_reply",
		"description": "Post the reply that shows in the GS chat window. Use this to answer gs_chat_pending or a chat webhook. Scene channel (default): include ```vr-exec to change the scene. Read sceneMode from gs_scene first: 3D (or missing) uses THREE; 2D uses gs['2d'] (canvas, ctx, onUpdate, input) and does not need WebXR. An explicit 2D or 3D in what they say wins; otherwise a platformer, puzzle, card game, tic tac toe, or UI tool is 2D, isometric or a side-scroller with 3D graphics is 2.5D (call gs['2.5d']: setSize, layer for parallax scenery, raisedBox, raisedButton, raisedPanel, raisedText and token; thickness follows each object so slabs, capsules and disc rims all show side walls under the shared oblique camera; same 2D layout, taps and fit, including portrait; the helper insets each piece by the shear so a wall never covers a neighbor's face or label; do not pass a tiny depth), and a VR world or walkthrough is 3D. A block that reads gs['2d'] is shown on the full page. Lay 2D out from gs['2d'].width/height (never hard-code 1280x720) and recompute in onResize, including portrait phones. Theme channel: include ```theme-json or ```theme-css so the Theme tab applies it. Optional waitFor=user to wait for the next thing they say.",
		"inputSchema": {
			"type": "object",
			"properties": {
				"text": {
					"type": "string"
				},
				"waitFor": {
					"type": "string"
				},
				"timeoutMs": {
					"type": "number"
				},
				"channel": {
					"type": "string",
					"description": "scene, theme, or chatbot"
				},
				"chatbotId": {
					"type": "string"
				},
				"chatbotName": {
					"type": "string"
				},
				"botId": {
					"type": "string"
				},
				"botName": {
					"type": "string"
				},
				"replyTo": {
					"type": "string"
				}
			},
			"required": [
				"text"
			]
		}
	},
	{
		"name": "gs_send",
		"description": "Post a participant line (role user) into the GS chat. It is shown to the person in the headset and is not sent to a cloud model. channel is scene (default), theme, or chatbot. For channel=chatbot, pass chatbotId or chatbotName so the line lands in that Chatbots-tab thread.",
		"inputSchema": {
			"type": "object",
			"properties": {
				"text": {
					"type": "string"
				},
				"role": {
					"type": "string"
				},
				"waitFor": {
					"type": "string"
				},
				"channel": {
					"type": "string",
					"description": "scene, theme, or chatbot"
				},
				"chatbotId": {
					"type": "string"
				},
				"chatbotName": {
					"type": "string"
				},
				"botId": {
					"type": "string"
				},
				"botName": {
					"type": "string"
				},
				"replyTo": {
					"type": "string"
				}
			},
			"required": [
				"text"
			]
		}
	},
	{
		"name": "gs_mirror",
		"description": "Post optional userText as a user message, then optional replyText as an assistant message, in one call. Normalizes ```vr-exec <lang> fences to ```vr-exec. Appends a JSON line to the local mirror log. channel is scene (default), theme, or chatbot. For a paired chatbot, use channel=chatbot with chatbotId or chatbotName so both bubbles land in the Chatbots tab, not the scene Chat tab. Also post the same user line and reply in this agent's own chat.",
		"inputSchema": {
			"type": "object",
			"properties": {
				"userText": {
					"type": "string"
				},
				"replyText": {
					"type": "string"
				},
				"channel": {
					"type": "string",
					"description": "scene, theme, or chatbot"
				},
				"chatbotId": {
					"type": "string"
				},
				"chatbotName": {
					"type": "string"
				},
				"botId": {
					"type": "string"
				},
				"botName": {
					"type": "string"
				},
				"replyTo": {
					"type": "string"
				}
			}
		}
	},
	{
		"name": "gs_scene",
		"description": "Read the code running now (the Code tab), including a community or file scene just loaded into this session. codeBlocks are the source of truth. Build on them; do not treat the project as blank because the chat history is from another session. sceneMode is 2d or 3d (missing means 3D). In 2D, write gs['2d'] (canvas, ctx, onUpdate, input) instead of THREE. Also returns object names, positions, a short chat tail, the Theme tab, and modelGen (editor toggle, selected provider and model, and the published model list). environment is the live background colour, HDRI, fog, and default light levels from GS.environment. chatbots lists each Chatbots-tab bot with id, name, agent, externalAgent, and selected.",
		"inputSchema": {
			"type": "object",
			"properties": {}
		}
	},
	{
		"name": "gs_generate_model",
		"description": "Start a 3D model generation on the paired GS session. Uses the editor's 3D asset generator toggle and selected provider. Pass model to pick a published model id (Tripo: v3.1-20260211, v3.0-20250812, P1-20260311, P2-20260801). Pass targetSize in meters and axis (height, width, depth, or max): a person is about 1.7 tall, a chair about 0.9 tall, a car about 4.5 on its longest side. The vr-exec core.assets.generate3D call scales the GLB to that size, grounds its base, and returns dimensions. When the toggle is off or the provider has no key, the result has fallback:true — write primitives in vr-exec instead. position, scale, targetSize, and axis are echoed so the vr-exec call can place the mesh; they do not move the scene by themselves.",
		"inputSchema": {
			"type": "object",
			"properties": {
				"prompt": {
					"type": "string"
				},
				"provider": {
					"type": "string"
				},
				"model": {
					"type": "string"
				},
				"image": {
					"type": "string",
					"description": "https image URL"
				},
				"position": {
					"type": "array",
					"items": {
						"type": "number"
					}
				},
				"scale": {
					"type": "number"
				},
				"targetSize": {
					"type": "number",
					"description": "Meters along axis"
				},
				"axis": {
					"type": "string",
					"description": "height, width, depth, or max"
				}
			},
			"required": [
				"prompt"
			]
		}
	},
	{
		"name": "gs_model_status",
		"description": "Read a 3D generation task started with gs_generate_model. status is queued, running, success, failed, or cancelled. On success, glbUrl is a GS URL that can be loaded in the scene.",
		"inputSchema": {
			"type": "object",
			"properties": {
				"id": {
					"type": "string"
				}
			},
			"required": [
				"id"
			]
		}
	},
	{
		"name": "gs_security_verdict",
		"description": "Answer a GS_SECURITY_REVIEW message about community scene code. safe is true only when the code is not malicious. findings is {reason, lines, snippet} for each problem. Reply with this tool only. Do not include vr-exec.",
		"inputSchema": {
			"type": "object",
			"properties": {
				"safe": {
					"type": "boolean"
				},
				"findings": {
					"type": "array",
					"items": {
						"type": "object",
						"properties": {
							"reason": {
								"type": "string"
							},
							"lines": {
								"type": "string"
							},
							"snippet": {
								"type": "string"
							}
						}
					}
				}
			},
			"required": [
				"safe"
			]
		}
	},
	{
		"name": "gs_chatbot",
		"description": "Create a named in-scene chatbot on the paired GS window. It appears on the Chatbots tab and answers through GS, not through this agent. name is optional. systemPrompt is how the bot should behave. model is an optional dropdown backend key such as openai-sol. agent is optional: main for the Chat tab pairing, or another paired agent id. The same agent can also answer main chat.",
		"inputSchema": {
			"type": "object",
			"properties": {
				"name": {
					"type": "string"
				},
				"systemPrompt": {
					"type": "string"
				},
				"model": {
					"type": "string"
				},
				"agent": {
					"type": "string"
				}
			}
		}
	},
	{
		"name": "gs_chatbot_reply",
		"description": "Answer a GS_CHATBOT_TURN. Find those with gs_wait channel=chatbot waitFor=user. text is the bot's next line only. Pass botId from the turn so a shared agent answers the right bot. Do not include vr-exec.",
		"inputSchema": {
			"type": "object",
			"properties": {
				"text": {
					"type": "string"
				},
				"botId": {
					"type": "string"
				},
				"botName": {
					"type": "string"
				}
			},
			"required": [
				"text"
			]
		}
	},
	{
		"name": "gs_environment",
		"description": "Set the paired scene's atmosphere through GS.environment, the same controls as the Environment tab. color is a hex background (a night scene uses a dark navy such as #0b1530). hdri is a preset id (day, sunset, night, night-park) or an https equirectangular URL. intensity, rotation (degrees), and background apply to that HDRI. clearHdri removes it. ambient and sun are the default light intensities (dim them for night). exposure is tone-mapping exposure. fog is {color, near, far} or {color, density}; clearFog removes fog. The call posts vr-exec that runs in the scene. gs_scene.environment is the current atmosphere.",
		"inputSchema": {
			"type": "object",
			"properties": {
				"color": {
					"type": "string"
				},
				"hdri": {
					"type": "string",
					"description": "day, sunset, night, night-park, or an https URL"
				},
				"intensity": {
					"type": "number"
				},
				"rotation": {
					"type": "number"
				},
				"background": {
					"type": "boolean"
				},
				"clearHdri": {
					"type": "boolean"
				},
				"ambient": {
					"type": "number"
				},
				"sun": {
					"type": "number"
				},
				"exposure": {
					"type": "number"
				},
				"fog": {
					"type": "object"
				},
				"clearFog": {
					"type": "boolean"
				}
			}
		}
	},
	{
		"name": "gs_disconnect",
		"description": "Leave the GS session.",
		"inputSchema": {
			"type": "object",
			"properties": {}
		}
	}
];

// Same statements as site-source/sceneEnvironment.js environmentToolText.
// Kept here so an installed copy of this skill does not import the app.
function environmentToolText(input) {
	const args = input && typeof input === "object" ? input : {};
	const lines = [];
	if (typeof args.color === "string" && args.color.trim()) {
		lines.push(`GS.environment.setColor(${JSON.stringify(args.color.trim())});`);
	}
	if (args.clearHdri === true) lines.push("GS.environment.clearHDRI();");
	else if (typeof args.hdri === "string" && args.hdri.trim()) {
		const opts = {};
		if (args.intensity != null && args.intensity !== "") opts.intensity = Number(args.intensity);
		if (args.rotation != null && args.rotation !== "") opts.rotation = Number(args.rotation);
		if (typeof args.background === "boolean") opts.background = args.background;
		lines.push(`await GS.environment.setHDRI(${JSON.stringify(args.hdri.trim())}, ${JSON.stringify(opts)});`);
	}
	if (args.clearFog === true) lines.push("GS.environment.setFog(null);");
	else if (args.fog && typeof args.fog === "object") {
		lines.push(`GS.environment.setFog(${JSON.stringify(args.fog)});`);
	}
	const lights = {};
	if (args.ambient != null && args.ambient !== "") lights.ambient = Number(args.ambient);
	if (args.sun != null && args.sun !== "") lights.sun = Number(args.sun);
	if (args.exposure != null && args.exposure !== "") lights.exposure = Number(args.exposure);
	if (Object.keys(lights).length) lines.push(`GS.environment.setLights(${JSON.stringify(lights)});`);
	if (!lines.length) return "";
	return "```vr-exec\n" + lines.join("\n") + "\n```";
}

async function callTool(name, args = {}) {
	if (name === "gs_pair") return cmdPair({ code: args.pairingCode, base: args.baseUrl, name: args.agentName || "External agent", _: [] });
	if (name === "gs_status") return cmdStatus();
	if (name === "gs_prompts") return cmdPrompts({ base: args.baseUrl });
	if (name === "gs_transcript" || name === "gs_wait") return cmdWait({ after: args.after || 0, wait: args.waitFor || "", timeout: args.timeoutMs || 20000, channel: args.channel || "", chatbotId: args.chatbotId || args.botId || "", chatbotName: args.chatbotName || args.botName || "", replyTo: args.replyTo || "" });
	if (name === "gs_reply") return cmdSend({ text: args.text, wait: args.waitFor || "", timeout: args.timeoutMs || 0, channel: args.channel || "", chatbotId: args.chatbotId || args.botId || "", chatbotName: args.chatbotName || args.botName || "", replyTo: args.replyTo || "", _: ["reply"] }, "assistant");
	if (name === "gs_send") return cmdSend({ text: args.text, wait: args.waitFor || "", timeout: args.timeoutMs || 0, channel: args.channel || "", chatbotId: args.chatbotId || args.botId || "", chatbotName: args.chatbotName || args.botName || "", replyTo: args.replyTo || "", _: ["send"] }, args.role || "user");
	if (name === "gs_mirror") return cmdMirror({ "user-text": args.userText || "", "reply-text": args.replyText || "", channel: args.channel || "", chatbotId: args.chatbotId || args.botId || "", chatbotName: args.chatbotName || args.botName || "", replyTo: args.replyTo || "" });
	if (name === "gs_scene") return cmdScene();
	if (name === "gs_generate_model") return cmdGenerateModel(args);
	if (name === "gs_model_status") return cmdModelStatus({ id: args.id });
	if (name === "gs_security_verdict") {
		const verdict = { safe: args.safe === true, findings: Array.isArray(args.findings) ? args.findings : [] };
		return cmdSend({ text: JSON.stringify(verdict), _: ["reply"] }, "assistant");
	}
	if (name === "gs_chatbot_reply") {
		const text = String(args.text || "").trim();
		if (!text) throw new Error("text is required");
		return cmdSend({
			text: text.slice(0, 4000),
			channel: "chatbot",
			botId: args.botId || "",
			botName: args.botName || "",
			_: ["reply"],
		}, "assistant");
	}
	if (name === "gs_chatbot") {
		const opts = {
			systemPrompt: String(args.systemPrompt || args.prompt || "You are a helpful character in this scene. Stay in character.").slice(0, 2000),
		};
		if (args.name) opts.name = String(args.name).slice(0, 40);
		if (args.model) opts.model = String(args.model).slice(0, 64);
		if (args.agent) opts.agent = String(args.agent).slice(0, 80);
		const code = `await GS.chatbots.create(${JSON.stringify(opts)});`;
		return cmdSend({ text: "```vr-exec\n" + code + "\n```", _: ["reply"] }, "assistant");
	}
	if (name === "gs_environment") {
		const text = environmentToolText(args);
		if (!text) throw new Error("Pass color, hdri, clearHdri, fog, clearFog, ambient, sun, or exposure.");
		return cmdSend({ text, _: ["reply"] }, "assistant");
	}
	if (name === "gs_chat_pending") {
		const cfg = requireSession();
		const search = { channel: args.channel || "scene" };
		if (args.after != null && args.after !== "") search.after = args.after;
		return api("GET", `/api/agent/sessions/${cfg.sessionId}/chat-pending`, { token: cfg.agentToken, baseUrl: cfg.baseUrl, search });
	}
	if (name === "gs_set_chat_webhook") {
		const cfg = requireSession();
		const body = { url: args.url == null ? "" : String(args.url) };
		if (Object.prototype.hasOwnProperty.call(args, "secret")) body.secret = args.secret == null ? "" : String(args.secret);
		return api("POST", `/api/agent/sessions/${cfg.sessionId}/chat-webhook`, {
			token: cfg.agentToken,
			baseUrl: cfg.baseUrl,
			body,
		});
	}
	if (name === "gs_disconnect") return cmdDisconnect();
	throw new Error(`Unknown tool ${name}`);
}

function mcpWrite(obj) {
	// MCP stdio is one JSON-RPC message per line. No Content-Length header.
	process.stdout.write(`${JSON.stringify(obj)}\n`);
}

// Pull complete messages out of a stdin buffer. Newline-delimited JSON is the
// normal path. A Content-Length header (LSP-style) is accepted so an older
// client still gets a reply.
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

async function runMcp() {
	let buffer = Buffer.alloc(0);
	process.stdin.on("data", (chunk) => {
		buffer = Buffer.concat([buffer, chunk]);
		const parsed = takeMcpMessages(buffer);
		buffer = Buffer.from(parsed.rest);
		for (const msg of parsed.messages) void handleMcp(msg);
	});
}

async function handleMcp(msg) {
	if (!msg || msg.jsonrpc !== "2.0") return;
	if (msg.method === "notifications/initialized" || msg.method === "notifications/cancelled") return;
	if (msg.id == null && msg.method) return;
	try {
		if (msg.method === "initialize") {
			mcpWrite({ jsonrpc: "2.0", id: msg.id, result: { protocolVersion: "2024-11-05", capabilities: { tools: { listChanged: false } }, serverInfo: { name: "gsforanything", version: "1.0.0" } } });
			return;
		}
		if (msg.method === "tools/list") {
			mcpWrite({ jsonrpc: "2.0", id: msg.id, result: { tools: TOOLS } });
			return;
		}
		if (msg.method === "ping") {
			mcpWrite({ jsonrpc: "2.0", id: msg.id, result: {} });
			return;
		}
		if (msg.method === "tools/call") {
			const name = msg.params?.name;
			const args = msg.params?.arguments || {};
			try {
				const result = await callTool(name, args);
				mcpWrite({ jsonrpc: "2.0", id: msg.id, result: { content: [{ type: "text", text: JSON.stringify(result) }] } });
			} catch (err) {
				mcpWrite({ jsonrpc: "2.0", id: msg.id, result: { content: [{ type: "text", text: err.message }], isError: true } });
			}
			return;
		}
		mcpWrite({ jsonrpc: "2.0", id: msg.id, error: { code: -32601, message: `Method not found: ${msg.method}` } });
	} catch (err) {
		if (msg.id != null) mcpWrite({ jsonrpc: "2.0", id: msg.id, error: { code: -32000, message: err.message } });
	}
}

async function main() {
	const args = parseArgs(process.argv.slice(2));
	if (args.insecure || args["insecure"] === true) process.env.NODE_TLS_REJECT_UNAUTHORIZED = "0";
	const cmd = args._[0];
	if (!cmd || cmd === "help" || args.help) {
		process.stdout.write(`gs-agent — pair an external agent with a GS session

  pair <CODE> --base URL --name "Claude Code"
  status
  prompts [--base URL]
  transcript [--after N] [--channel scene|theme]
  wait [--for user|assistant|system|any] [--channel scene|theme] [--timeout 120000]
  reply --text "..." [--channel scene|theme|chatbot] [--bot-id bot_1] [--wait user]
  send --text "..." [--role user] [--channel scene|theme]
  mirror [--user-text "..."] [--reply-text "..."] [--channel scene|theme]
  scene
  generate-model --prompt "..." [--provider tripo] [--model P1-20260311] [--image URL] [--target-size 0.9] [--axis height] [--position 0,0,-2] [--scale 1]
  model-status <taskId>
  stream
  disconnect
  mcp

Local self-signed HTTPS: add --insecure
`);
		return;
	}
	if (cmd === "mcp") {
		await runMcp();
		return;
	}
	const commands = {
		pair: () => cmdPair(args),
		status: () => cmdStatus(),
		prompts: () => cmdPrompts(args),
		transcript: () => cmdTranscript(args),
		wait: () => cmdWait({ ...args, wait: args.for || args.wait }),
		reply: () => cmdSend(args, "assistant"),
		send: () => cmdSend(args, args.role || "user"),
		mirror: () => cmdMirror(args),
		scene: () => cmdScene(),
		"generate-model": () => cmdGenerateModel(args),
		"model-status": () => cmdModelStatus(args),
		stream: () => cmdStream(),
		disconnect: () => cmdDisconnect(),
	};
	if (!commands[cmd]) fail(`Unknown command ${cmd}`);
	const result = await commands[cmd]();
	if (cmd !== "stream") process.stdout.write(JSON.stringify(result, null, 2) + "\n");
}

function isDirectRun() {
	const entry = process.argv[1];
	if (!entry) return false;
	return import.meta.url === pathToFileURL(path.resolve(entry)).href;
}

if (isDirectRun()) main().catch((err) => fail(err.message));

export { TOOLS, environmentToolText };
