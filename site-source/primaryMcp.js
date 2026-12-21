// Hosted GS MCP endpoint (Streamable HTTP) at /primaryMCP.
// The tool list matches skills/gsforanything/scripts/gs-agent.mjs. Pairing
// tokens live on the MCP session (Durable Object storage in production),
// never on a disk. A tool cannot touch a scene until gs_pair succeeds.

import { createModelGen } from "../worker/modelGenerators/registry.js";
import { handleAgentHttp, tokenFrom } from "./agentApi.js";
import { environmentToolText } from "./sceneEnvironment.js";

export const MCP_SERVER_NAME = "gsforanything";
export const MCP_SERVER_VERSION = "1.0.0";
export const MCP_PROTOCOL_DEFAULT = "2025-03-26";
// Latest first. 2025-06-18 and 2025-11-25 do not allow JSON-RPC batches.
// 2024-10-07 is the oldest version current Inspector builds still accept.
export const MCP_PROTOCOL_VERSIONS = ["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05", "2024-10-07"];
export const MCP_PROTOCOL_LATEST = MCP_PROTOCOL_VERSIONS[0];
export const MCP_CANONICAL_URL = "https://gsforanything.com/primaryMCP";
const MCP_INSTRUCTIONS = "No token is required to connect. Call gs_pair with the pairing code from the GS window (Model → External agent) before any scene tool. A client that already paired can instead send Authorization: Bearer <agentToken> and X-GS-Session-Id: <sessionId>. gs_prompts does not need a paired session. Chat messages from the GS window are not delivered unless you read them: call gs_chat_pending (does not block) and answer with gs_reply. If you do not poll, call gs_set_chat_webhook so GS POSTs each new chat message to you.";
const SESSION_TTL_MS = 6 * 60 * 60 * 1000;
const BODY_MAX = 200_000;
const MIRROR_LOG_MAX = 40;

export const MCP_TOOLS = [
	{ name: "gs_pair", description: "Pair with the code shown in the GS window. Saves the session token locally.", inputSchema: { type: "object", properties: { pairingCode: { type: "string" }, baseUrl: { type: "string" }, agentName: { type: "string" } }, required: ["pairingCode"] } },
	{ name: "gs_status", description: "Read whether the GS session is still paired.", inputSchema: { type: "object", properties: {} } },
	{ name: "gs_prompts", description: "Fetch the GS scene-coding instructions (system prompt). Follow them when writing vr-exec code.", inputSchema: { type: "object", properties: { baseUrl: { type: "string" } } } },
	{ name: "gs_transcript", description: "Read chat events after a cursor, including user messages waiting in the GS chat. Pass timeoutMs 0 to return immediately. Pass waitFor=user to block until the person in GS speaks. Agents that do not poll should use gs_set_chat_webhook and then gs_chat_pending. channel is scene (default, all events when omitted), theme, or chatbot.", inputSchema: { type: "object", properties: { after: { type: "number" }, waitFor: { type: "string" }, timeoutMs: { type: "number" }, channel: { type: "string", description: "scene, theme, or chatbot" }, chatbotId: { type: "string" }, chatbotName: { type: "string" } } } },
	{ name: "gs_wait", description: "Long-poll for new chat events. Prefer gs_set_chat_webhook plus gs_chat_pending if you do not run continuously. waitFor=user blocks until the person in GS speaks; waitFor=system waits for a code-error note. channel=theme waits on the Theme tab only. channel=chatbot waits for a GS_CHATBOT_TURN; answer it with gs_chatbot_reply and no vr-exec. A scene event with loaded:true carries the Code-tab codeBlocks of a scene that was just loaded. Call again with the returned cursor when timedOut is true.", inputSchema: { type: "object", properties: { after: { type: "number" }, waitFor: { type: "string", description: "user, assistant, system, or any" }, timeoutMs: { type: "number" }, channel: { type: "string", description: "scene, theme, or chatbot" }, chatbotId: { type: "string" }, chatbotName: { type: "string" } } } },
	{ name: "gs_chat_pending", description: "Fetch GS chat messages that are still waiting for your reply. Does not block. Call this when a chat webhook wakes you, or any time you should check the GS chat. Each message has id, text, channel, and cursor. Answer scene messages with gs_reply. Answer chatbot messages with gs_chatbot_reply. channel defaults to scene (the main chat). Pass channel=chatbot for GS_CHATBOT_TURN messages. Pass after to skip messages you already handled.", inputSchema: { type: "object", properties: { after: { type: "number" }, channel: { type: "string", description: "scene, theme, or chatbot" } } } },
	{ name: "gs_set_chat_webhook", description: "Save an http(s) URL for this pairing. When someone sends a chat message in GS, GS POSTs JSON { messageId, text, channel, role, cursor, ts, pairing: { sessionId, agentName } } to that URL so an agent that does not poll can wake up. Then call gs_chat_pending and gs_reply. Pass secret to send Authorization: Bearer <secret> on that POST. Pass an empty url to clear the URL and secret. Omit secret to keep a stored key; pass secret \"\" to clear only the key.", inputSchema: { type: "object", properties: { url: { type: "string", description: "https://example.com/gs-chat, or empty to clear" }, secret: { type: "string", description: "Optional Bearer key. GS never returns it. Empty string clears a stored key." } } } },
	{ name: "gs_reply", description: "Post the reply that shows in the GS chat window. Use this to answer gs_chat_pending or a chat webhook. Scene channel (default): include ```vr-exec to change the scene. Read sceneMode from gs_scene first: 3D (or missing) uses THREE; 2D uses gs['2d'] (canvas, ctx, onUpdate, input) and does not need WebXR. An explicit 2D or 3D in what they say wins; otherwise a platformer, puzzle, card game, tic tac toe, or UI tool is 2D, isometric or a side-scroller with 3D graphics is 2.5D (call gs['2.5d']: setSize, layer for parallax scenery, raisedBox, raisedButton, raisedPanel, raisedText and token; thickness follows each object so slabs, capsules and disc rims all show side walls under the shared oblique camera; same 2D layout, taps and fit, including portrait; the helper insets each piece by the shear so a wall never covers a neighbor's face or label; do not pass a tiny depth), and a VR world or walkthrough is 3D. A block that reads gs['2d'] is shown on the full page. Lay 2D out from gs['2d'].width/height (never hard-code 1280x720) and recompute in onResize, including portrait phones. Theme channel: include ```theme-json or ```theme-css so the Theme tab applies it. Optional waitFor=user to wait for the next thing they say.", inputSchema: { type: "object", properties: { text: { type: "string" }, waitFor: { type: "string" }, timeoutMs: { type: "number" }, channel: { type: "string", description: "scene, theme, or chatbot" }, chatbotId: { type: "string" }, chatbotName: { type: "string" }, botId: { type: "string" }, botName: { type: "string" }, replyTo: { type: "string" } }, required: ["text"] } },
	{ name: "gs_send", description: "Post a participant line (role user) into the GS chat. It is shown to the person in the headset and is not sent to a cloud model. channel is scene (default), theme, or chatbot. For channel=chatbot, pass chatbotId or chatbotName so the line lands in that Chatbots-tab thread.", inputSchema: { type: "object", properties: { text: { type: "string" }, role: { type: "string" }, waitFor: { type: "string" }, channel: { type: "string", description: "scene, theme, or chatbot" }, chatbotId: { type: "string" }, chatbotName: { type: "string" }, botId: { type: "string" }, botName: { type: "string" }, replyTo: { type: "string" } }, required: ["text"] } },
	{ name: "gs_mirror", description: "Post optional userText as a user message, then optional replyText as an assistant message, in one call. Normalizes ```vr-exec <lang> fences to ```vr-exec. Appends a JSON line to the local mirror log. channel is scene (default), theme, or chatbot. For a paired chatbot, use channel=chatbot with chatbotId or chatbotName so both bubbles land in the Chatbots tab, not the scene Chat tab. Also post the same user line and reply in this agent's own chat.", inputSchema: { type: "object", properties: { userText: { type: "string" }, replyText: { type: "string" }, channel: { type: "string", description: "scene, theme, or chatbot" }, chatbotId: { type: "string" }, chatbotName: { type: "string" }, botId: { type: "string" }, botName: { type: "string" }, replyTo: { type: "string" } } } },
	{ name: "gs_scene", description: "Read the code running now (the Code tab), including a community or file scene just loaded into this session. codeBlocks are the source of truth. Build on them; do not treat the project as blank because the chat history is from another session. sceneMode is 2d or 3d (missing means 3D). In 2D, write gs['2d'] (canvas, ctx, onUpdate, input) instead of THREE. Also returns object names, positions, a short chat tail, the Theme tab, and modelGen (editor toggle, selected provider and model, and the published model list). environment is the live background colour, HDRI, fog, and default light levels from GS.environment. chatbots lists each Chatbots-tab bot with id, name, agent, externalAgent, and selected.", inputSchema: { type: "object", properties: {} } },
	{ name: "gs_generate_model", description: "Start a 3D model generation on the paired GS session. Uses the editor's 3D asset generator toggle and selected provider. Pass model to pick a published model id (Tripo: v3.1-20260211, v3.0-20250812, P1-20260311, P2-20260801). Pass targetSize in meters and axis (height, width, depth, or max): a person is about 1.7 tall, a chair about 0.9 tall, a car about 4.5 on its longest side. The vr-exec core.assets.generate3D call scales the GLB to that size, grounds its base, and returns dimensions. When the toggle is off or the provider has no key, the result has fallback:true — write primitives in vr-exec instead. position, scale, targetSize, and axis are echoed so the vr-exec call can place the mesh; they do not move the scene by themselves.", inputSchema: { type: "object", properties: { prompt: { type: "string" }, provider: { type: "string" }, model: { type: "string" }, image: { type: "string", description: "https image URL" }, position: { type: "array", items: { type: "number" } }, scale: { type: "number" }, targetSize: { type: "number", description: "Meters along axis" }, axis: { type: "string", description: "height, width, depth, or max" } }, required: ["prompt"] } },
	{ name: "gs_model_status", description: "Read a 3D generation task started with gs_generate_model. status is queued, running, success, failed, or cancelled. On success, glbUrl is a GS URL that can be loaded in the scene.", inputSchema: { type: "object", properties: { id: { type: "string" } }, required: ["id"] } },
	{ name: "gs_security_verdict", description: "Answer a GS_SECURITY_REVIEW message about community scene code. safe is true only when the code is not malicious. findings is {reason, lines, snippet} for each problem. Reply with this tool only. Do not include vr-exec.", inputSchema: { type: "object", properties: { safe: { type: "boolean" }, findings: { type: "array", items: { type: "object", properties: { reason: { type: "string" }, lines: { type: "string" }, snippet: { type: "string" } } } } }, required: ["safe"] } },
	{ name: "gs_chatbot", description: "Create a named in-scene chatbot on the paired GS window. It appears on the Chatbots tab and answers through GS, not through this agent. name is optional. systemPrompt is how the bot should behave. model is an optional dropdown backend key such as openai-sol. agent is optional: main for the Chat tab pairing, or another paired agent id. The same agent can also answer main chat.", inputSchema: { type: "object", properties: { name: { type: "string" }, systemPrompt: { type: "string" }, model: { type: "string" }, agent: { type: "string" } } } },
	{ name: "gs_chatbot_reply", description: "Answer a GS_CHATBOT_TURN. Find those with gs_wait channel=chatbot waitFor=user. text is the bot's next line only. Pass botId from the turn so a shared agent answers the right bot. Do not include vr-exec.", inputSchema: { type: "object", properties: { text: { type: "string" }, botId: { type: "string" }, botName: { type: "string" } }, required: ["text"] } },
	{ name: "gs_environment", description: "Set the paired scene's atmosphere through GS.environment, the same controls as the Environment tab. color is a hex background (a night scene uses a dark navy such as #0b1530). hdri is a preset id (day, sunset, night, night-park) or an https equirectangular URL. intensity, rotation (degrees), and background apply to that HDRI. clearHdri removes it. ambient and sun are the default light intensities (dim them for night). exposure is tone-mapping exposure. fog is {color, near, far} or {color, density}; clearFog removes fog. The call posts vr-exec that runs in the scene. gs_scene.environment is the current atmosphere.", inputSchema: { type: "object", properties: { color: { type: "string" }, hdri: { type: "string", description: "day, sunset, night, night-park, or an https URL" }, intensity: { type: "number" }, rotation: { type: "number" }, background: { type: "boolean" }, clearHdri: { type: "boolean" }, ambient: { type: "number" }, sun: { type: "number" }, exposure: { type: "number" }, fog: { type: "object" }, clearFog: { type: "boolean" } } } },
	{ name: "gs_disconnect", description: "Leave the GS session.", inputSchema: { type: "object", properties: {} } },
];

const SOURCE_FILES = ["gs-agent.mjs", "package.json", "README.md", "SKILL.md"];
const ZIP_NAME = "gsforanything-mcp.zip";

const CORS = {
	"access-control-allow-origin": "*",
	"access-control-allow-methods": "GET, POST, DELETE, OPTIONS",
	"access-control-allow-headers": "content-type, accept, mcp-session-id, mcp-protocol-version, authorization, last-event-id, x-gs-session-id, x-gs-session-token",
	"access-control-expose-headers": "mcp-session-id, mcp-protocol-version",
	"access-control-max-age": "86400",
};

export function memoryMcpStore() {
	const map = new Map();
	return {
		async get(id) {
			const row = map.get(id);
			return row ? structuredClone(row) : null;
		},
		async put(id, value) { map.set(id, structuredClone(value)); },
		async delete(id) { map.delete(id); },
	};
}

export function durableMcpStore(storage) {
	return {
		async get(id) {
			const row = await storage.get(`mcp:${id}`);
			return row ? structuredClone(row) : null;
		},
		async put(id, value) { await storage.put(`mcp:${id}`, value); },
		async delete(id) { await storage.delete(`mcp:${id}`); },
	};
}

function randomId() {
	const buf = new Uint8Array(16);
	crypto.getRandomValues(buf);
	let hex = "";
	for (const b of buf) hex += b.toString(16).padStart(2, "0");
	return `mcp_${hex}`;
}

function clientIp(headers, explicit) {
	if (explicit) return explicit;
	const forwarded = headers["cf-connecting-ip"] || headers["x-forwarded-for"] || "";
	return String(forwarded).split(",")[0].trim() || "unknown";
}

function wantsHtml(accept) {
	const value = String(accept || "").trim();
	if (!value || value === "*/*") return true;
	if (/text\/event-stream/i.test(value) && !/text\/html/i.test(value)) return false;
	return /text\/html/i.test(value);
}

function acceptOf(header) {
	const value = String(header || "*/*");
	const parts = value.split(",").map((part) => part.split(";")[0].trim().toLowerCase());
	const any = parts.includes("*/*");
	return {
		json: any || parts.includes("application/json"),
		sse: any || parts.includes("text/event-stream"),
	};
}

function originAllowed(originHeader) {
	if (!originHeader) return true;
	if (originHeader === "null") return false;
	try {
		const url = new URL(originHeader);
		return url.protocol === "https:" || url.protocol === "http:";
	} catch {
		return false;
	}
}

function batchingAllowed(version) {
	return version === "2025-03-26" || version === "2024-11-05" || version === "2024-10-07";
}

function negotiateInitialize(requested) {
	if (!requested) return MCP_PROTOCOL_DEFAULT;
	if (MCP_PROTOCOL_VERSIONS.includes(requested)) return requested;
	return MCP_PROTOCOL_LATEST;
}

function blankSession(id, version) {
	return {
		id,
		createdAt: Date.now(),
		protocolVersion: version || MCP_PROTOCOL_DEFAULT,
		clientInfo: null,
		agentToken: "",
		gsSessionId: "",
		agentName: "",
		mirrorLog: [],
	};
}

function jsonRpc(id, result) {
	return { jsonrpc: "2.0", id: id ?? null, result };
}

function jsonRpcError(id, code, message) {
	return { jsonrpc: "2.0", id: id ?? null, error: { code, message } };
}

function toolOk(value) {
	const text = typeof value === "string" ? value : JSON.stringify(value, null, 2);
	return { content: [{ type: "text", text }], isError: false };
}

function toolErr(message) {
	return { content: [{ type: "text", text: String(message || "Request failed") }], isError: true };
}

function esc(value) {
	return String(value).replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch]));
}

function endpointOf(origin) {
	return `${String(origin || "").replace(/\/+$/, "")}/primaryMCP`;
}

export function mcpManifest(origin) {
	return {
		name: MCP_SERVER_NAME,
		version: MCP_SERVER_VERSION,
		transport: "streamable-http",
		protocol: MCP_PROTOCOL_LATEST,
		protocols: MCP_PROTOCOL_VERSIONS,
		url: endpointOf(origin),
		legacySse: `${endpointOf(origin)}/sse`,
		auth: {
			connect: "No bearer token is required to initialize, list tools, or call gs_prompts.",
			pair: "Call the gs_pair tool with the one-time pairing code from the GS window (Model → External agent).",
			token: "A client that already called POST /api/agent/pair can send Authorization: Bearer <agentToken> (or X-GS-Session-Token) and X-GS-Session-Id: <sessionId>. The token is checked against that GS session and stored on the MCP session.",
		},
		tools: MCP_TOOLS.map((tool) => ({ name: tool.name, description: tool.description })),
	};
}

function docsHtml(origin) {
	const here = endpointOf(origin);
	const canonical = {
		mcpServers: { gsforanything: { url: MCP_CANONICAL_URL } },
	};
	const local = {
		mcpServers: { gsforanything: { url: here } },
	};
	const tools = MCP_TOOLS.map((tool) => `<li><code>${esc(tool.name)}</code> — ${esc(tool.description)}</li>`).join("\n");
	const localBlock = here === MCP_CANONICAL_URL ? "" : `<h2>This host</h2>\n<pre>${esc(JSON.stringify(local, null, 2))}</pre>`;
	return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>GS primary MCP</title>
<style>
body { font: 16px/1.5 -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; max-width: 46rem; margin: 2rem auto; padding: 0 1rem 3rem; background: #14151c; color: #f4f1e8; }
a { color: #c4b5fd; } code, pre { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; }
pre { background: #1e2030; padding: 1rem; overflow: auto; border-radius: 10px; }
code { background: #1e2030; padding: 0.1em 0.35em; border-radius: 4px; }
</style>
</head>
<body>
<h1>GS primary MCP</h1>
<p>This is the hosted MCP server for <a href="https://gsforanything.com">GS</a>. An agent connects with Streamable HTTP (protocol <code>2025-11-25</code>, <code>2025-06-18</code>, or <code>2025-03-26</code>). No bearer token is required to connect. Call <code>gs_pair</code> with the pairing code from the GS window (Model → External agent). Until that code is accepted, no tool can read or change a scene. A client that already paired through <code>POST /api/agent/pair</code> can send <code>Authorization: Bearer &lt;agentToken&gt;</code> and <code>X-GS-Session-Id: &lt;sessionId&gt;</code> instead of calling <code>gs_pair</code>.</p>
<p>Chat messages typed in GS sit on the session until you read them. Call <code>gs_chat_pending</code> and answer with <code>gs_reply</code> so the text shows in the chat window. If you do not poll, call <code>gs_set_chat_webhook</code> with an http(s) URL. GS POSTs <code>{ messageId, text, channel, role, cursor, ts, pairing: { sessionId, agentName } }</code> when a message is queued. Pass <code>secret</code> when the receiver requires <code>Authorization: Bearer</code>. GS never echoes the secret.</p>
<p>Older HTTP+SSE clients can <code>GET /primaryMCP/sse</code>. The stream's <code>endpoint</code> event is the URL for JSON-RPC posts.</p>
<p>Every paired session is a full session. Main chat and chatbot chat can run in parallel on the same agent. Scene tools default to the main chat. In-scene chatbots: when Chatbots uses an external agent, GS posts a user message on <code>channel=chatbot</code> that starts with <code>GS_CHATBOT_TURN</code> and includes the bot id, bot name, system prompt, history, and the new line. Several bots can share one agent: echo <code>botId</code> on <code>gs_chatbot_reply</code>. Watch with <code>gs_wait</code> <code>channel=chatbot</code> <code>waitFor=user</code>, then answer with <code>gs_chatbot_reply</code> (the bot's line only, no vr-exec). A scene-channel <code>gs_reply</code> answers the main chat. <code>gs_chatbot</code> creates a bot. Scene code uses <code>GS.chatbots.get(name)</code>, <code>bot.send(text)</code>, <code>bot.setAgent(id)</code>, <code>bot.on('token')</code>, <code>bot.on('stream')</code>, <code>bot.on('reply')</code>, <code>bot.on('thinking')</code>, and <code>bot.attach(object)</code>. <code>token</code> and <code>stream</code> fire as each token arrives so a speech bubble can update live. A leading <code>[happy]</code>, <code>[sad]</code>, <code>[surprised]</code>, <code>[thinking]</code>, <code>[angry]</code>, or <code>[neutral]</code> tag sets the emotion and is not shown.</p>
<p>Endpoint: <a href="${esc(here)}">${esc(here)}</a></p>
<h2>Client config</h2>
<pre>${esc(JSON.stringify(canonical, null, 2))}</pre>
${localBlock}
<h2>Tools</h2>
<ul>
${tools}
</ul>
<p>The same tools as a local stdio process are at <a href="/primaryMCP/files/">/primaryMCP/files/</a> (source, skill, README, package.json, and a zip). <a href="/primaryMCP/manifest.json">manifest.json</a> is the server card.</p>
</body>
</html>`;
}

function filesIndexHtml(origin, rows) {
	const items = rows.map((row) => `<li><a href="${esc(row.href)}">${esc(row.name)}</a> <span>(${row.bytes} bytes)</span></li>`).join("\n");
	return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>GS MCP files</title>
<style>
body { font: 16px/1.5 -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; max-width: 40rem; margin: 2rem auto; padding: 0 1rem; background: #14151c; color: #f4f1e8; }
a { color: #c4b5fd; }
</style>
</head>
<body>
<h1>GS MCP files</h1>
<p>stdio server, skill, and a zip of the same files. The hosted endpoint is <a href="${esc(endpointOf(origin))}">${esc(endpointOf(origin))}</a>.</p>
<ul>
${items}
</ul>
</body>
</html>`;
}

const CRC_TABLE = (() => {
	const table = new Uint32Array(256);
	for (let n = 0; n < 256; n++) {
		let c = n;
		for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
		table[n] = c >>> 0;
	}
	return table;
})();

function crc32(bytes) {
	let c = 0xffffffff;
	for (const b of bytes) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
	return (c ^ 0xffffffff) >>> 0;
}

function u16(n) { return Uint8Array.of(n & 255, (n >>> 8) & 255); }
function u32(n) { return Uint8Array.of(n & 255, (n >>> 8) & 255, (n >>> 16) & 255, (n >>> 24) & 255); }

function concatBytes(parts) {
	let len = 0;
	for (const part of parts) len += part.length;
	const out = new Uint8Array(len);
	let offset = 0;
	for (const part of parts) { out.set(part, offset); offset += part.length; }
	return out;
}

export function zipStore(files) {
	const locals = [];
	const centrals = [];
	let offset = 0;
	for (const file of files) {
		const name = new TextEncoder().encode(file.name);
		const data = file.data;
		const crc = crc32(data);
		const local = concatBytes([
			u32(0x04034b50), u16(20), u16(0), u16(0), u16(0), u16(0),
			u32(crc), u32(data.length), u32(data.length), u16(name.length), u16(0),
			name, data,
		]);
		const central = concatBytes([
			u32(0x02014b50), u16(20), u16(20), u16(0), u16(0), u16(0), u16(0),
			u32(crc), u32(data.length), u32(data.length), u16(name.length), u16(0), u16(0),
			u16(0), u16(0), u32(0), u32(offset), name,
		]);
		locals.push(local);
		centrals.push(central);
		offset += local.length;
	}
	const centralDir = concatBytes(centrals);
	const end = concatBytes([
		u32(0x06054b50), u16(0), u16(0), u16(files.length), u16(files.length),
		u32(centralDir.length), u32(offset), u16(0),
	]);
	return concatBytes([...locals, centralDir, end]);
}

async function loadSources(readFile) {
	const files = [];
	for (const name of SOURCE_FILES) {
		const data = await readFile(name);
		if (data) files.push({ name, data: data instanceof Uint8Array ? data : new Uint8Array(data) });
	}
	return files;
}

function contentType(name) {
	if (name.endsWith(".json")) return "application/json; charset=utf-8";
	if (name.endsWith(".md")) return "text/markdown; charset=utf-8";
	if (name.endsWith(".mjs") || name.endsWith(".js")) return "text/javascript; charset=utf-8";
	if (name.endsWith(".zip")) return "application/zip";
	return "application/octet-stream";
}

function result(status, body, headers = {}, sessionId) {
	const out = {
		status,
		headers: { ...CORS, "cache-control": "no-store", ...headers },
		body,
	};
	if (sessionId) out.headers["mcp-session-id"] = sessionId;
	return out;
}

function jsonResult(status, body, sessionId, extraHeaders) {
	return result(status, body, { "content-type": "application/json; charset=utf-8", ...extraHeaders }, sessionId);
}

async function freshSession(store, id) {
	if (!id || !/^mcp_[a-f0-9]{32}$/.test(id)) return null;
	const row = await store.get(id);
	if (!row) return null;
	if (Date.now() - (row.createdAt || 0) > SESSION_TTL_MS) {
		await store.delete(id);
		return null;
	}
	return row;
}

async function agentCall(ctx, session, method, path, body, searchParams) {
	const described = {
		method,
		path,
		origin: ctx.origin,
		searchParams: searchParams || new URLSearchParams(),
		headers: session?.agentToken ? { authorization: `Bearer ${session.agentToken}` } : {},
		body: body ?? {},
		signal: null,
		ip: ctx.ip,
		modelGen: createModelGen({ env: ctx.env || {}, origin: ctx.origin }),
	};
	const response = await handleAgentHttp(ctx.hub, described);
	if (response.status >= 400) {
		const message = response.body?.error || `HTTP ${response.status}`;
		const error = new Error(message);
		error.status = response.status;
		throw error;
	}
	return response.body;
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

function requirePair(session) {
	if (!session?.agentToken || !session.gsSessionId) {
		throw new Error("Not paired. Call gs_pair with the code shown in the GS window.");
	}
}

async function postMessage(ctx, session, role, text, args) {
	requirePair(session);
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
	return agentCall(ctx, session, "POST", `/api/agent/sessions/${session.gsSessionId}/messages`, body);
}

async function readEvents(ctx, session, args, defaultWait) {
	requirePair(session);
	const waitMs = Math.min(20000, Math.max(0, Number(args?.timeoutMs ?? defaultWait) || 0));
	const search = new URLSearchParams();
	search.set("after", String(Number(args?.after) || 0));
	search.set("waitMs", String(waitMs));
	if (args?.waitFor) search.set("waitFor", String(args.waitFor));
	const channel = channelOf(args || {});
	if (channel) search.set("channel", channel);
	const botId = args?.chatbotId || args?.botId;
	const botName = args?.chatbotName || args?.botName;
	if (botId) search.set("chatbotId", String(botId).slice(0, 80));
	if (botName) search.set("chatbotName", String(botName).slice(0, 40));
	return agentCall(ctx, session, "GET", `/api/agent/sessions/${session.gsSessionId}/events`, {}, search);
}

async function runTool(ctx, session, name, args) {
	const tool = MCP_TOOLS.find((item) => item.name === name);
	if (!tool) return toolErr(`Unknown tool ${name}`);
	const input = args && typeof args === "object" ? args : {};
	for (const key of tool.inputSchema.required || []) {
		if (input[key] == null || input[key] === "") return toolErr(`${key} is required`);
	}
	try {
		if (name === "gs_pair") {
			const paired = await agentCall(ctx, null, "POST", "/api/agent/pair", {
				pairingCode: input.pairingCode,
				agentName: input.agentName || "External agent",
			});
			session.gsSessionId = paired.sessionId;
			session.agentToken = paired.agentToken;
			session.agentName = paired.agentName || input.agentName || "External agent";
			await ctx.store.put(session.id, session);
			return toolOk({
				paired: true,
				sessionId: paired.sessionId,
				agentName: session.agentName,
				baseUrl: ctx.origin,
				promptsUrl: `${ctx.origin}/api/prompts`,
				cursor: paired.cursor,
				expiresAt: paired.expiresAt,
			});
		}
		if (name === "gs_prompts") {
			const prompts = ctx.prompts ? await ctx.prompts() : null;
			if (!prompts) return toolErr("Prompts are not available on this host.");
			return toolOk(prompts);
		}
		if (name === "gs_status") {
			requirePair(session);
			const status = await agentCall(ctx, session, "GET", `/api/agent/sessions/${session.gsSessionId}`);
			return toolOk({ ...status, baseUrl: ctx.origin });
		}
		if (name === "gs_scene") {
			requirePair(session);
			return toolOk(await agentCall(ctx, session, "GET", `/api/agent/sessions/${session.gsSessionId}/scene`));
		}
		if (name === "gs_transcript" || name === "gs_wait") {
			return toolOk(await readEvents(ctx, session, input, 20000));
		}
		if (name === "gs_reply" || name === "gs_send") {
			const role = name === "gs_reply" ? "assistant" : (input.role || "user");
			return toolOk(await postMessage(ctx, session, role, input.text, input));
		}
		if (name === "gs_mirror") {
			const userText = input.userText ? String(input.userText) : "";
			const replyText = input.replyText ? normalizeVrExec(String(input.replyText)) : "";
			if (!userText && !replyText) return toolErr("Pass userText, replyText, or both.");
			const results = [];
			if (userText) results.push(await postMessage(ctx, session, "user", userText, input));
			if (replyText) results.push(await postMessage(ctx, session, "assistant", replyText, input));
			const entry = {
				ts: new Date().toISOString(),
				channel: channelOf(input) || "scene",
				userText,
				replyText,
				sessionId: session.gsSessionId,
			};
			session.mirrorLog = [...(session.mirrorLog || []), entry].slice(-MIRROR_LOG_MAX);
			await ctx.store.put(session.id, session);
			return toolOk({ ok: true, channel: entry.channel, posted: results.length, logged: true, results });
		}
		if (name === "gs_generate_model") {
			requirePair(session);
			const body = { prompt: input.prompt };
			if (input.provider) body.provider = input.provider;
			if (input.model) body.model = input.model;
			if (input.image) body.image = input.image;
			if (Number.isFinite(Number(input.targetSize))) {
				body.opts = { targetMeters: Number(input.targetSize), sizeAxis: input.axis || "max", autoSize: true };
			}
			const created = await agentCall(ctx, session, "POST", `/api/agent/sessions/${session.gsSessionId}/model-gen`, body);
			return toolOk({
				...created,
				position: Array.isArray(input.position) ? input.position : null,
				scale: input.scale == null ? null : Number(input.scale),
				targetSize: Number.isFinite(Number(input.targetSize)) ? Number(input.targetSize) : null,
				axis: input.axis || (Number.isFinite(Number(input.targetSize)) ? "max" : null),
			});
		}
		if (name === "gs_model_status") {
			requirePair(session);
			return toolOk(await agentCall(ctx, session, "GET", `/api/agent/sessions/${session.gsSessionId}/model-gen/${encodeURIComponent(input.id)}`));
		}
		if (name === "gs_security_verdict") {
			requirePair(session);
			const verdict = { safe: input.safe === true, findings: Array.isArray(input.findings) ? input.findings : [] };
			return toolOk(await postMessage(ctx, session, "assistant", JSON.stringify(verdict), {}));
		}
		if (name === "gs_chatbot_reply") {
			requirePair(session);
			const text = String(input.text || "").trim();
			if (!text) return toolErr("text is required");
			return toolOk(await postMessage(ctx, session, "assistant", text.slice(0, 4000), {
				channel: "chatbot",
				botId: input.botId,
				botName: input.botName,
			}));
		}
		if (name === "gs_chatbot") {
			requirePair(session);
			const opts = {
				systemPrompt: String(input.systemPrompt || input.prompt || "You are a helpful character in this scene. Stay in character.").slice(0, 2000),
			};
			if (input.name) opts.name = String(input.name).slice(0, 40);
			if (input.model) opts.model = String(input.model).slice(0, 64);
			if (input.agent) opts.agent = String(input.agent).slice(0, 80);
			const code = `await GS.chatbots.create(${JSON.stringify(opts)});`;
			return toolOk(await postMessage(ctx, session, "assistant", "```vr-exec\n" + code + "\n```", {}));
		}
		if (name === "gs_environment") {
			requirePair(session);
			const text = environmentToolText(input);
			if (!text) return toolErr("Pass color, hdri, clearHdri, fog, clearFog, ambient, sun, or exposure.");
			return toolOk(await postMessage(ctx, session, "assistant", text, {}));
		}
		if (name === "gs_chat_pending") {
			requirePair(session);
			const search = new URLSearchParams();
			search.set("channel", input.channel ? String(input.channel) : "scene");
			if (input.after != null && input.after !== "") search.set("after", String(input.after));
			return toolOk(await agentCall(ctx, session, "GET", `/api/agent/sessions/${session.gsSessionId}/chat-pending`, {}, search));
		}
		if (name === "gs_set_chat_webhook") {
			requirePair(session);
			const url = input.url == null ? "" : String(input.url);
			const body = { url };
			if (Object.prototype.hasOwnProperty.call(input, "secret")) body.secret = input.secret == null ? "" : String(input.secret);
			return toolOk(await agentCall(ctx, session, "POST", `/api/agent/sessions/${session.gsSessionId}/chat-webhook`, body));
		}
		if (name === "gs_disconnect") {
			requirePair(session);
			const data = await agentCall(ctx, session, "POST", `/api/agent/sessions/${session.gsSessionId}/disconnect`, {});
			session.agentToken = "";
			session.gsSessionId = "";
			session.agentName = "";
			await ctx.store.put(session.id, session);
			return toolOk(data);
		}
		return toolErr(`Unknown tool ${name}`);
	} catch (err) {
		return toolErr(err.message || "Request failed");
	}
}

async function maybeBindToken(ctx, session) {
	if (!session || session.agentToken) return session;
	const token = tokenFrom(ctx.headers || {}, ctx.searchParams, "POST");
	const gsId = String(ctx.headers?.["x-gs-session-id"] || "").trim();
	if (!token || !/^s_[0-9a-f]{16}$/.test(gsId)) return session;
	try {
		const status = await agentCall(ctx, { agentToken: token, gsSessionId: gsId }, "GET", `/api/agent/sessions/${gsId}`);
		if (status?.you !== "agent") return session;
		session.agentToken = token;
		session.gsSessionId = gsId;
		session.agentName = status.agentName || session.agentName || "";
		await ctx.store.put(session.id, session);
	} catch { /* leave unpaired; gs_pair still works */ }
	return session;
}

async function handleRpc(ctx, message, sessionId) {
	if (!message || typeof message !== "object" || message.jsonrpc !== "2.0") {
		return { http: 400, body: jsonRpcError(message?.id, -32600, "Invalid Request"), sessionId };
	}
	if (typeof message.method !== "string") {
		if (message.id != null && ("result" in message || "error" in message)) {
			return { http: 202, body: null, sessionId };
		}
		return { http: 400, body: jsonRpcError(message.id, -32600, "Invalid Request"), sessionId };
	}
	const id = message.id;
	const isNotification = id == null;
	if (message.method === "initialize") {
		if (isNotification) return { http: 400, body: jsonRpcError(null, -32600, "Invalid Request"), sessionId };
		const version = negotiateInitialize(message.params?.protocolVersion || MCP_PROTOCOL_DEFAULT);
		let created = sessionId ? await freshSession(ctx.store, sessionId) : null;
		if (!created) created = blankSession(randomId(), version);
		created.protocolVersion = version;
		created.clientInfo = message.params?.clientInfo || null;
		await ctx.store.put(created.id, created);
		await maybeBindToken(ctx, created);
		return {
			http: 200,
			sessionId: created.id,
			protocol: version,
			body: jsonRpc(id, {
				protocolVersion: version,
				capabilities: {
					tools: { listChanged: false },
					resources: { listChanged: false },
					prompts: { listChanged: false },
				},
				serverInfo: { name: MCP_SERVER_NAME, version: MCP_SERVER_VERSION },
				instructions: MCP_INSTRUCTIONS,
			}),
		};
	}
	if (!sessionId) return { http: 400, body: jsonRpcError(id, -32000, "Mcp-Session-Id header is required"), sessionId };
	const session = await freshSession(ctx.store, sessionId);
	if (!session) return { http: 404, body: jsonRpcError(id, -32001, "Unknown or expired MCP session"), sessionId };
	const headerVersion = ctx.protocolHeader;
	if (headerVersion && !MCP_PROTOCOL_VERSIONS.includes(headerVersion)) {
		return { http: 400, body: jsonRpcError(id, -32602, `Unsupported protocol version ${headerVersion}`), sessionId };
	}
	await maybeBindToken(ctx, session);
	if (isNotification) return { http: 202, body: null, sessionId };
	if (message.method === "ping") return { http: 200, body: jsonRpc(id, {}), sessionId };
	if (message.method === "tools/list") return { http: 200, body: jsonRpc(id, { tools: MCP_TOOLS }), sessionId };
	if (message.method === "resources/list") return { http: 200, body: jsonRpc(id, { resources: [] }), sessionId };
	if (message.method === "resources/templates/list") return { http: 200, body: jsonRpc(id, { resourceTemplates: [] }), sessionId };
	if (message.method === "prompts/list") return { http: 200, body: jsonRpc(id, { prompts: [] }), sessionId };
	if (message.method === "logging/setLevel") return { http: 200, body: jsonRpc(id, {}), sessionId };
	if (message.method === "tools/call") {
		const name = message.params?.name;
		if (typeof name !== "string" || !name) {
			return { http: 200, body: jsonRpcError(id, -32602, "Invalid params: tools/call requires a tool name"), sessionId };
		}
		const out = await runTool(ctx, session, name, message.params?.arguments);
		return { http: 200, body: jsonRpc(id, out), sessionId };
	}
	return { http: 200, body: jsonRpcError(id, -32601, `Method not found: ${message.method}`), sessionId };
}

function sseHeaders(protocol, extra = {}) {
	return {
		"content-type": "text/event-stream; charset=utf-8",
		"cache-control": "no-cache, no-transform",
		"x-accel-buffering": "no",
		...(protocol ? { "mcp-protocol-version": protocol } : {}),
		...extra,
	};
}

function listenStream(sessionId, protocol) {
	const encoder = new TextEncoder();
	let timer = null;
	let closed = false;
	const stream = new ReadableStream({
		start(controller) {
			const send = (chunk) => {
				if (closed) return;
				try { controller.enqueue(encoder.encode(chunk)); } catch { closed = true; }
			};
			// Comment plus an empty-data priming event. Neither is a JSON-RPC message.
			send(`: gs primary MCP\n\n`);
			send(`id: ${sessionId}:0\ndata: \n\n`);
			timer = setInterval(() => send(`: ping ${Date.now()}\n\n`), 15000);
			timer.unref?.();
		},
		cancel() {
			closed = true;
			if (timer) clearInterval(timer);
		},
	});
	return result(200, stream, sseHeaders(protocol), sessionId || undefined);
}

function messageStream(messages, sessionId, protocol) {
	const encoder = new TextEncoder();
	const stream = new ReadableStream({
		start(controller) {
			controller.enqueue(encoder.encode("id: 0\ndata: \n\n"));
			let n = 0;
			for (const message of messages) {
				n += 1;
				controller.enqueue(encoder.encode(`id: ${n}\nevent: message\ndata: ${JSON.stringify(message)}\n\n`));
			}
			controller.close();
		},
	});
	return result(200, stream, sseHeaders(protocol), sessionId || undefined);
}

function finishRpc(status, bodies, { sessionId, protocol, accept, batched }) {
	const extra = protocol ? { "mcp-protocol-version": protocol } : {};
	if (!bodies.length) return result(status >= 400 ? status : 202, null, extra, sessionId || undefined);
	const useSse = accept.sse && (!accept.json || (batched && bodies.length > 1));
	if (useSse) return messageStream(bodies, sessionId, protocol);
	const payload = bodies.length === 1 ? bodies[0] : bodies;
	const http = bodies.some((row) => row && row.result) ? 200 : status;
	return jsonResult(http, payload, sessionId || undefined, extra);
}

async function versionForMessages(ctx, sessionId, messages) {
	const header = ctx.protocolHeader || "";
	if (header && MCP_PROTOCOL_VERSIONS.includes(header)) return header;
	const session = sessionId ? await freshSession(ctx.store, sessionId) : null;
	if (session?.protocolVersion && MCP_PROTOCOL_VERSIONS.includes(session.protocolVersion)) return session.protocolVersion;
	const init = messages.find((message) => message && message.method === "initialize");
	if (init) return negotiateInitialize(init.params?.protocolVersion || MCP_PROTOCOL_DEFAULT);
	return MCP_PROTOCOL_DEFAULT;
}

async function handlePost(ctx, input, sessionId, options = {}) {
	const accept = options.legacy ? { json: true, sse: false } : acceptOf(ctx.headers?.accept);
	if (!options.legacy && !accept.json && !accept.sse) {
		return jsonResult(406, jsonRpcError(null, -32600, "Accept must include application/json or text/event-stream"), sessionId || undefined);
	}
	const ctype = String(ctx.headers?.["content-type"] || "").split(";")[0].trim().toLowerCase();
	if (ctype && ctype !== "application/json") {
		return jsonResult(415, jsonRpcError(null, -32600, "Content-Type must be application/json"), sessionId || undefined);
	}
	if (input.body === undefined) return jsonResult(400, jsonRpcError(null, -32700, "Parse error"), sessionId || undefined);
	if (input.rawLength > BODY_MAX) return jsonResult(413, jsonRpcError(null, -32600, "Request body is too large"), sessionId || undefined);
	const batched = Array.isArray(input.body);
	const messages = batched ? input.body : [input.body];
	if (!messages.length || messages.some((message) => !message || typeof message !== "object")) {
		return jsonResult(400, jsonRpcError(null, -32600, "Invalid Request"), sessionId || undefined);
	}
	if (ctx.protocolHeader && !MCP_PROTOCOL_VERSIONS.includes(ctx.protocolHeader)) {
		return jsonResult(400, jsonRpcError(null, -32602, `Unsupported protocol version ${ctx.protocolHeader}`), sessionId || undefined);
	}
	const hinted = await versionForMessages(ctx, sessionId, messages);
	if (batched && !batchingAllowed(hinted)) {
		return jsonResult(400, jsonRpcError(null, -32600, `JSON-RPC batching is not supported for protocol ${hinted}`), sessionId || undefined, {
			"mcp-protocol-version": hinted,
		});
	}
	const responses = [];
	let http = 200;
	let activeSession = sessionId;
	let protocol = "";
	for (const message of messages) {
		let one;
		try {
			one = await handleRpc(ctx, message, activeSession);
		} catch (err) {
			one = { http: 500, body: jsonRpcError(message?.id, -32603, err?.message || "Internal error"), sessionId: activeSession };
		}
		if (one.sessionId) activeSession = one.sessionId;
		if (one.protocol) protocol = one.protocol;
		if (one.http >= 400 && (http < 400 || one.http > http)) http = one.http;
		if (one.body) responses.push(one.body);
	}
	return finishRpc(http, responses, {
		sessionId: activeSession,
		protocol: protocol || hinted,
		accept,
		batched,
	});
}

function relayLegacy(outcome, streams) {
	const sessionId = outcome.headers?.["mcp-session-id"] || "";
	const sink = sessionId && streams ? streams.get(sessionId) : null;
	if (!sink || outcome.body == null || outcome.body instanceof ReadableStream || outcome.body instanceof Uint8Array || typeof outcome.body === "string") {
		return outcome;
	}
	const messages = Array.isArray(outcome.body) ? outcome.body : [outcome.body];
	for (const message of messages) {
		if (message && typeof message === "object") sink.send(`event: message\ndata: ${JSON.stringify(message)}\n\n`);
	}
	const headers = { ...outcome.headers };
	delete headers["content-type"];
	return result(outcome.status >= 400 ? outcome.status : 202, null, headers, sessionId || undefined);
}

function legacyListen(sessionId, endpoint, protocol, streams) {
	const encoder = new TextEncoder();
	let timer = null;
	let closed = false;
	const stream = new ReadableStream({
		start(controller) {
			const send = (chunk) => {
				if (closed) return;
				try { controller.enqueue(encoder.encode(chunk)); } catch { closed = true; }
			};
			if (streams) streams.set(sessionId, { send, close() { if (!closed) { closed = true; if (timer) clearInterval(timer); try { controller.close(); } catch { /* closed */ } } } });
			send(`event: endpoint\ndata: ${endpoint}\n\n`);
			timer = setInterval(() => send(`: ping ${Date.now()}\n\n`), 15000);
			timer.unref?.();
		},
		cancel() {
			closed = true;
			if (timer) clearInterval(timer);
			streams?.delete(sessionId);
		},
	});
	return result(200, stream, sseHeaders(protocol), sessionId);
}

export async function handlePrimaryMcp(input) {
	const method = String(input.method || "GET").toUpperCase();
	const path = String(input.path || "/").replace(/\/+$/, "") || "/";
	const headers = input.headers || {};
	const origin = String(input.origin || "").replace(/\/+$/, "");
	const searchParams = new URLSearchParams(String(input.search || "").replace(/^\?/, ""));
	const sessionId = headers["mcp-session-id"] || searchParams.get("sessionId") || "";
	const ctx = {
		hub: input.hub,
		store: input.store,
		origin,
		ip: clientIp(headers, input.ip),
		env: input.env || {},
		prompts: input.prompts,
		protocolHeader: headers["mcp-protocol-version"] || "",
		headers,
		searchParams,
		streams: input.streams || null,
	};
	if (method !== "OPTIONS" && !originAllowed(headers.origin || "")) {
		return jsonResult(403, jsonRpcError(null, -32600, "Invalid Origin"), sessionId || undefined);
	}
	if (method !== "OPTIONS" && input.allow && !input.allow(ctx.ip)) {
		return jsonResult(429, jsonRpcError(null, -32029, "Too many requests. Wait a minute and try again."), sessionId || undefined);
	}
	if (method === "OPTIONS") return result(204, null);

	if (method === "GET" && path === "/primaryMCP/manifest.json") {
		return jsonResult(200, mcpManifest(origin));
	}
	if (method === "GET" && (path === "/primaryMCP/files" || path.startsWith("/primaryMCP/files/"))) {
		return serveFiles(input, origin, path);
	}
	if (method === "GET" && path === "/primaryMCP/sse") {
		if (wantsHtml(headers.accept || "")) {
			return result(200, docsHtml(origin), { "content-type": "text/html; charset=utf-8" });
		}
		if (!acceptOf(headers.accept || "").sse) return result(405, null, { allow: "GET, POST, DELETE" });
		const created = blankSession(randomId(), MCP_PROTOCOL_DEFAULT);
		await ctx.store.put(created.id, created);
		const endpoint = `${origin}/primaryMCP/message?sessionId=${encodeURIComponent(created.id)}`;
		return legacyListen(created.id, endpoint, created.protocolVersion, ctx.streams);
	}
	if (method === "GET" && path === "/primaryMCP") {
		if (wantsHtml(headers.accept || "")) {
			return result(200, docsHtml(origin), { "content-type": "text/html; charset=utf-8" });
		}
		if (!acceptOf(headers.accept || "").sse) return result(405, null, { allow: "GET, POST, DELETE" });
		if (!sessionId) return jsonResult(400, jsonRpcError(null, -32000, "Mcp-Session-Id header is required"));
		const session = await freshSession(ctx.store, sessionId);
		if (!session) return jsonResult(404, jsonRpcError(null, -32001, "Unknown or expired MCP session"), sessionId);
		if (ctx.protocolHeader && !MCP_PROTOCOL_VERSIONS.includes(ctx.protocolHeader)) {
			return jsonResult(400, jsonRpcError(null, -32602, `Unsupported protocol version ${ctx.protocolHeader}`), sessionId);
		}
		return listenStream(sessionId, session.protocolVersion || MCP_PROTOCOL_DEFAULT);
	}
	if (method === "DELETE" && (path === "/primaryMCP" || path === "/primaryMCP/sse")) {
		if (!sessionId) return jsonResult(400, jsonRpcError(null, -32000, "Mcp-Session-Id header is required"));
		const session = await freshSession(ctx.store, sessionId);
		if (!session) return jsonResult(404, jsonRpcError(null, -32001, "Unknown or expired MCP session"), sessionId);
		if (session.agentToken && session.gsSessionId) {
			try { await agentCall(ctx, session, "POST", `/api/agent/sessions/${session.gsSessionId}/disconnect`, {}); } catch { /* already gone */ }
		}
		ctx.streams?.get(session.id)?.close?.();
		ctx.streams?.delete(session.id);
		await ctx.store.delete(session.id);
		return result(204, null);
	}
	if (method === "POST" && (path === "/primaryMCP" || path === "/primaryMCP/message")) {
		const outcome = await handlePost(ctx, input, sessionId, { legacy: path === "/primaryMCP/message" });
		if (path === "/primaryMCP/message") return relayLegacy(outcome, ctx.streams);
		return outcome;
	}
	return jsonResult(404, { error: "Not found" });
}

async function serveFiles(input, origin, path) {
	const readFile = input.readFile;
	if (typeof readFile !== "function") return jsonResult(404, { error: "Files are not available on this host." });
	const rest = path.slice("/primaryMCP/files".length).replace(/^\//, "");
	if (!rest) {
		const sources = await loadSources(readFile);
		const rows = sources.map((file) => ({ name: file.name, href: `/primaryMCP/files/${file.name}`, bytes: file.data.length }));
		if (sources.length) {
			const zip = zipStore(sources);
			rows.push({ name: ZIP_NAME, href: `/primaryMCP/files/${ZIP_NAME}`, bytes: zip.length });
		}
		return result(200, filesIndexHtml(origin, rows), { "content-type": "text/html; charset=utf-8" });
	}
	if (rest.includes("/") || rest.includes("..")) return jsonResult(404, { error: "Not found" });
	if (rest === ZIP_NAME) {
		const sources = await loadSources(readFile);
		if (!sources.length) return jsonResult(404, { error: "Not found" });
		return result(200, zipStore(sources), {
			"content-type": contentType(rest),
			"content-disposition": `attachment; filename="${ZIP_NAME}"`,
		});
	}
	if (!SOURCE_FILES.includes(rest)) return jsonResult(404, { error: "Not found" });
	const data = await readFile(rest);
	if (!data) return jsonResult(404, { error: "Not found" });
	const bytes = data instanceof Uint8Array ? data : new Uint8Array(data);
	return result(200, bytes, { "content-type": contentType(rest) });
}

export function mcpToWorkerResponse(resultValue) {
	const headers = resultValue.headers || {};
	if (resultValue.body == null) return new Response(null, { status: resultValue.status, headers });
	if (typeof resultValue.body === "string") return new Response(resultValue.body, { status: resultValue.status, headers });
	if (resultValue.body instanceof Uint8Array) return new Response(resultValue.body, { status: resultValue.status, headers });
	if (typeof resultValue.body === "object" && !(resultValue.body instanceof ReadableStream)) {
		return new Response(JSON.stringify(resultValue.body), { status: resultValue.status, headers });
	}
	return new Response(resultValue.body, { status: resultValue.status, headers });
}

export async function sendMcpNodeResult(res, resultValue) {
	if (resultValue.body instanceof ReadableStream) {
		res.writeHead(resultValue.status, resultValue.headers);
		const reader = resultValue.body.getReader();
		res.on("close", () => { reader.cancel().catch(() => {}); });
		try {
			while (true) {
				const { done, value } = await reader.read();
				if (done) break;
				if (!res.write(Buffer.from(value))) await new Promise((resolve) => res.once("drain", resolve));
			}
		} catch { /* client disconnected */ }
		finally { reader.cancel().catch(() => {}); }
		res.end();
		return;
	}
	let payload = resultValue.body;
	const headers = { ...resultValue.headers };
	if (payload == null) {
		res.writeHead(resultValue.status, headers);
		res.end();
		return;
	}
	if (payload instanceof Uint8Array) {
		res.writeHead(resultValue.status, headers);
		res.end(Buffer.from(payload));
		return;
	}
	if (typeof payload !== "string") {
		payload = JSON.stringify(payload);
		headers["content-type"] = headers["content-type"] || "application/json; charset=utf-8";
	}
	res.writeHead(resultValue.status, headers);
	res.end(payload);
}

