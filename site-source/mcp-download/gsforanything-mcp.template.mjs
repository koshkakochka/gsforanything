#!/usr/bin/env node
/*!
 * GS MCP server. One file. No npm install. Run: node gsforanything-mcp.mjs
 *
 * Claude Desktop (claude_desktop_config.json), Cursor (~/.cursor/mcp.json),
 * and Claude Code (.mcp.json) all use the same snippet:
 *
 * {
 *   "mcpServers": {
 *     "gsforanything": {
 *       "command": "node",
 *       "args": ["/absolute/path/to/gsforanything-mcp.mjs"]
 *     }
 *   }
 * }
 *
 * GS_HOST, GS_TOKEN, and GS_SESSION override the values baked in at download.
 * The file is tied to the GS window that saved it and keeps working after the
 * pairing code expires. Download again after Disconnect. Do not share it.
 */


// mcp-tools:virtual:mcp-tools
var TOOLS = [{ "name": "gs_pair", "description": "Pair with the code shown in the GS window. Saves the session token locally.", "inputSchema": { "type": "object", "properties": { "pairingCode": { "type": "string" }, "baseUrl": { "type": "string" }, "agentName": { "type": "string" } }, "required": ["pairingCode"] } }, { "name": "gs_status", "description": "Read whether the GS session is still paired.", "inputSchema": { "type": "object", "properties": {} } }, { "name": "gs_prompts", "description": "Fetch the GS scene-coding instructions (system prompt). Follow them when writing vr-exec code.", "inputSchema": { "type": "object", "properties": { "baseUrl": { "type": "string" } } } }, { "name": "gs_transcript", "description": "Read chat events after a cursor, including user messages waiting in the GS chat. Pass timeoutMs 0 to return immediately. Pass waitFor=user to block until the person in GS speaks. Agents that do not poll should use gs_set_chat_webhook and then gs_chat_pending. channel is scene (default, all events when omitted), theme, or chatbot.", "inputSchema": { "type": "object", "properties": { "after": { "type": "number" }, "waitFor": { "type": "string" }, "timeoutMs": { "type": "number" }, "channel": { "type": "string", "description": "scene, theme, or chatbot" }, "chatbotId": { "type": "string" }, "chatbotName": { "type": "string" } } } }, { "name": "gs_wait", "description": "Long-poll for new chat events. Prefer gs_set_chat_webhook plus gs_chat_pending if you do not run continuously. waitFor=user blocks until the person in GS speaks; waitFor=system waits for a code-error note. channel=theme waits on the Theme tab only. channel=chatbot waits for a GS_CHATBOT_TURN; answer it with gs_chatbot_reply and no vr-exec. A scene event with loaded:true carries the Code-tab codeBlocks of a scene that was just loaded. Call again with the returned cursor when timedOut is true.", "inputSchema": { "type": "object", "properties": { "after": { "type": "number" }, "waitFor": { "type": "string", "description": "user, assistant, system, or any" }, "timeoutMs": { "type": "number" }, "channel": { "type": "string", "description": "scene, theme, or chatbot" }, "chatbotId": { "type": "string" }, "chatbotName": { "type": "string" } } } }, { "name": "gs_chat_pending", "description": "Fetch GS chat messages that are still waiting for your reply. Does not block. Call this when a chat webhook wakes you, or any time you should check the GS chat. Each message has id, text, channel, and cursor. Answer scene messages with gs_reply. Answer chatbot messages with gs_chatbot_reply. channel defaults to scene (the main chat). Pass channel=chatbot for GS_CHATBOT_TURN messages. Pass after to skip messages you already handled.", "inputSchema": { "type": "object", "properties": { "after": { "type": "number" }, "channel": { "type": "string", "description": "scene, theme, or chatbot" } } } }, { "name": "gs_set_chat_webhook", "description": 'Save an http(s) URL for this pairing. When someone sends a chat message in GS, GS POSTs JSON { messageId, text, channel, role, cursor, ts, pairing: { sessionId, agentName } } to that URL so an agent that does not poll can wake up. Then call gs_chat_pending and gs_reply. Pass secret to send Authorization: Bearer <secret> on that POST. Pass an empty url to clear the URL and secret. Omit secret to keep a stored key; pass secret "" to clear only the key.', "inputSchema": { "type": "object", "properties": { "url": { "type": "string", "description": "https://example.com/gs-chat, or empty to clear" }, "secret": { "type": "string", "description": "Optional Bearer key. GS never returns it. Empty string clears a stored key." } } } }, { "name": "gs_reply", "description": "Post the reply that shows in the GS chat window. Use this to answer gs_chat_pending or a chat webhook. Scene channel (default): include ```vr-exec to change the scene. Read sceneMode from gs_scene first: 3D (or missing) uses THREE; 2D uses gs['2d'] (canvas, ctx, onUpdate, input) and does not need WebXR. An explicit 2D or 3D in what they say wins; otherwise a platformer, puzzle, card game, tic tac toe, or UI tool is 2D, isometric or a side-scroller with 3D graphics is 2.5D (call gs['2.5d']: setSize, layer for parallax scenery, raisedBox, raisedButton, raisedPanel, raisedText and token; thickness follows each object so slabs, capsules and disc rims all show side walls under the shared oblique camera; same 2D layout, taps and fit, including portrait; the helper insets each piece by the shear so a wall never covers a neighbor's face or label; do not pass a tiny depth), and a VR world or walkthrough is 3D. A block that reads gs['2d'] is shown on the full page. Lay 2D out from gs['2d'].width/height (never hard-code 1280x720) and recompute in onResize, including portrait phones. Theme channel: include ```theme-json or ```theme-css so the Theme tab applies it. Optional waitFor=user to wait for the next thing they say.", "inputSchema": { "type": "object", "properties": { "text": { "type": "string" }, "waitFor": { "type": "string" }, "timeoutMs": { "type": "number" }, "channel": { "type": "string", "description": "scene, theme, or chatbot" }, "chatbotId": { "type": "string" }, "chatbotName": { "type": "string" }, "botId": { "type": "string" }, "botName": { "type": "string" }, "replyTo": { "type": "string" } }, "required": ["text"] } }, { "name": "gs_send", "description": "Post a participant line (role user) into the GS chat. It is shown to the person in the headset and is not sent to a cloud model. channel is scene (default), theme, or chatbot. For channel=chatbot, pass chatbotId or chatbotName so the line lands in that Chatbots-tab thread.", "inputSchema": { "type": "object", "properties": { "text": { "type": "string" }, "role": { "type": "string" }, "waitFor": { "type": "string" }, "channel": { "type": "string", "description": "scene, theme, or chatbot" }, "chatbotId": { "type": "string" }, "chatbotName": { "type": "string" }, "botId": { "type": "string" }, "botName": { "type": "string" }, "replyTo": { "type": "string" } }, "required": ["text"] } }, { "name": "gs_mirror", "description": "Post optional userText as a user message, then optional replyText as an assistant message, in one call. Normalizes ```vr-exec <lang> fences to ```vr-exec. Appends a JSON line to the local mirror log. channel is scene (default), theme, or chatbot. For a paired chatbot, use channel=chatbot with chatbotId or chatbotName so both bubbles land in the Chatbots tab, not the scene Chat tab. Also post the same user line and reply in this agent's own chat.", "inputSchema": { "type": "object", "properties": { "userText": { "type": "string" }, "replyText": { "type": "string" }, "channel": { "type": "string", "description": "scene, theme, or chatbot" }, "chatbotId": { "type": "string" }, "chatbotName": { "type": "string" }, "botId": { "type": "string" }, "botName": { "type": "string" }, "replyTo": { "type": "string" } } } }, { "name": "gs_scene", "description": "Read the code running now (the Code tab), including a community or file scene just loaded into this session. codeBlocks are the source of truth. Build on them; do not treat the project as blank because the chat history is from another session. sceneMode is 2d or 3d (missing means 3D). In 2D, write gs['2d'] (canvas, ctx, onUpdate, input) instead of THREE. Also returns object names, positions, a short chat tail, the Theme tab, and modelGen (editor toggle, selected provider and model, and the published model list). environment is the live background colour, HDRI, fog, and default light levels from GS.environment. chatbots lists each Chatbots-tab bot with id, name, agent, externalAgent, and selected.", "inputSchema": { "type": "object", "properties": {} } }, { "name": "gs_generate_model", "description": "Start a 3D model generation on the paired GS session. Uses the editor's 3D asset generator toggle and selected provider. Pass model to pick a published model id (Tripo: v3.1-20260211, v3.0-20250812, P1-20260311, P2-20260801). Pass targetSize in meters and axis (height, width, depth, or max): a person is about 1.7 tall, a chair about 0.9 tall, a car about 4.5 on its longest side. The vr-exec core.assets.generate3D call scales the GLB to that size, grounds its base, and returns dimensions. When the toggle is off or the provider has no key, the result has fallback:true \u2014 write primitives in vr-exec instead. position, scale, targetSize, and axis are echoed so the vr-exec call can place the mesh; they do not move the scene by themselves.", "inputSchema": { "type": "object", "properties": { "prompt": { "type": "string" }, "provider": { "type": "string" }, "model": { "type": "string" }, "image": { "type": "string", "description": "https image URL" }, "position": { "type": "array", "items": { "type": "number" } }, "scale": { "type": "number" }, "targetSize": { "type": "number", "description": "Meters along axis" }, "axis": { "type": "string", "description": "height, width, depth, or max" } }, "required": ["prompt"] } }, { "name": "gs_model_status", "description": "Read a 3D generation task started with gs_generate_model. status is queued, running, success, failed, or cancelled. On success, glbUrl is a GS URL that can be loaded in the scene.", "inputSchema": { "type": "object", "properties": { "id": { "type": "string" } }, "required": ["id"] } }, { "name": "gs_security_verdict", "description": "Answer a GS_SECURITY_REVIEW message about community scene code. safe is true only when the code is not malicious. findings is {reason, lines, snippet} for each problem. Reply with this tool only. Do not include vr-exec.", "inputSchema": { "type": "object", "properties": { "safe": { "type": "boolean" }, "findings": { "type": "array", "items": { "type": "object", "properties": { "reason": { "type": "string" }, "lines": { "type": "string" }, "snippet": { "type": "string" } } } } }, "required": ["safe"] } }, { "name": "gs_chatbot", "description": "Create a named in-scene chatbot on the paired GS window. It appears on the Chatbots tab and answers through GS, not through this agent. name is optional. systemPrompt is how the bot should behave. model is an optional dropdown backend key such as openai-sol. agent is optional: main for the Chat tab pairing, or another paired agent id. The same agent can also answer main chat.", "inputSchema": { "type": "object", "properties": { "name": { "type": "string" }, "systemPrompt": { "type": "string" }, "model": { "type": "string" }, "agent": { "type": "string" } } } }, { "name": "gs_chatbot_reply", "description": "Answer a GS_CHATBOT_TURN. Find those with gs_wait channel=chatbot waitFor=user. text is the bot's next line only. Pass botId from the turn so a shared agent answers the right bot. Do not include vr-exec.", "inputSchema": { "type": "object", "properties": { "text": { "type": "string" }, "botId": { "type": "string" }, "botName": { "type": "string" } }, "required": ["text"] } }, { "name": "gs_environment", "description": "Set the paired scene's atmosphere through GS.environment, the same controls as the Environment tab. color is a hex background (a night scene uses a dark navy such as #0b1530). hdri is a preset id (day, sunset, night, night-park) or an https equirectangular URL. intensity, rotation (degrees), and background apply to that HDRI. clearHdri removes it. ambient and sun are the default light intensities (dim them for night). exposure is tone-mapping exposure. fog is {color, near, far} or {color, density}; clearFog removes fog. The call posts vr-exec that runs in the scene. gs_scene.environment is the current atmosphere.", "inputSchema": { "type": "object", "properties": { "color": { "type": "string" }, "hdri": { "type": "string", "description": "day, sunset, night, night-park, or an https URL" }, "intensity": { "type": "number" }, "rotation": { "type": "number" }, "background": { "type": "boolean" }, "clearHdri": { "type": "boolean" }, "ambient": { "type": "number" }, "sun": { "type": "number" }, "exposure": { "type": "number" }, "fog": { "type": "object" }, "clearFog": { "type": "boolean" } } } }, { "name": "gs_disconnect", "description": "Leave the GS session.", "inputSchema": { "type": "object", "properties": {} } }];

// site-source/sceneEnvironment.js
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

// site-source/mcpDownloadServer.mjs
var PROTOCOL_VERSIONS = ["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05", "2024-10-07"];
var PROTOCOL_LATEST = PROTOCOL_VERSIONS[0];
function negotiateProtocol(requested) {
  if (requested && PROTOCOL_VERSIONS.includes(requested)) return requested;
  return PROTOCOL_LATEST;
}
function createGsMcpState(bakedValues = {}) {
  return {
    host: String(process.env.GS_HOST || bakedValues.host || "").replace(/\/+$/, ""),
    token: process.env.GS_TOKEN || bakedValues.token || "",
    sessionId: process.env.GS_SESSION || bakedValues.sessionId || ""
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
  if (body !== void 0) headers["Content-Type"] = "application/json";
  const bearer = token === void 0 ? state.token : token;
  if (bearer) headers.Authorization = `Bearer ${bearer}`;
  let res;
  try {
    res = await fetch(url, {
      method,
      headers,
      body: body === void 0 ? void 0 : JSON.stringify(body)
    });
  } catch {
    throw new Error(`Could not reach ${state.host}`);
  }
  const text = await res.text();
  let data = {};
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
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
    body.waitMs = Math.min(2e4, Math.max(0, Number(args.timeoutMs) || 2e4));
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
  const waitMs = Math.min(2e4, Math.max(0, Number(args?.timeoutMs ?? defaultWait) || 0));
  const search = {
    after: Number(args?.after) || 0,
    waitMs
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
async function callGsTool(state, tools, name, args) {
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
        token: ""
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
        expiresAt: paired.expiresAt
      });
    }
    if (name === "gs_prompts") {
      const base = input.baseUrl ? String(input.baseUrl).replace(/\/+$/, "") : state.host;
      return toolText(await api({ ...state, host: base }, "GET", "/api/prompts", { token: "" }));
    }
    if (name === "gs_status") {
      requireSession(state);
      return toolText({ ...await api(state, "GET", `/api/agent/sessions/${state.sessionId}`), baseUrl: state.host });
    }
    if (name === "gs_scene") {
      requireSession(state);
      return toolText(await api(state, "GET", `/api/agent/sessions/${state.sessionId}/scene`));
    }
    if (name === "gs_transcript" || name === "gs_wait") return toolText(await readEvents(state, input, 2e4));
    if (name === "gs_reply" || name === "gs_send") {
      const role = name === "gs_reply" ? "assistant" : input.role || "user";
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
        axis: input.axis || (Number.isFinite(Number(input.targetSize)) ? "max" : null)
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
      return toolText(await postMessage(state, "assistant", text.slice(0, 4e3), {
        channel: "chatbot",
        botId: input.botId,
        botName: input.botName
      }));
    }
    if (name === "gs_chatbot") {
      requireSession(state);
      const opts = {
        systemPrompt: String(input.systemPrompt || input.prompt || "You are a helpful character in this scene. Stay in character.").slice(0, 2e3)
      };
      if (input.name) opts.name = String(input.name).slice(0, 40);
      if (input.model) opts.model = String(input.model).slice(0, 64);
      if (input.agent) opts.agent = String(input.agent).slice(0, 80);
      return toolText(await postMessage(state, "assistant", `\`\`\`vr-exec
await GS.chatbots.create(${JSON.stringify(opts)});
\`\`\``, {}));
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
async function handleDownloadMcp(state, tools, message) {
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
        instructions: "This server is the GS window that downloaded it. Scene tools post into that window. gs_environment changes the live atmosphere. Chat messages wait until you call gs_chat_pending and answer with gs_reply. If you do not poll, call gs_set_chat_webhook so GS can POST each new chat message to you."
      }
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
  process.stdout.write(`${JSON.stringify(obj)}
`);
}
function takeMcpMessages(buffer) {
  const messages = [];
  let rest = buffer;
  while (rest.length) {
    let skip = 0;
    while (skip < rest.length && (rest[skip] === 32 || rest[skip] === 9 || rest[skip] === 13 || rest[skip] === 10)) skip += 1;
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
      try {
        messages.push(JSON.parse(body));
      } catch {
      }
      continue;
    }
    const nl = rest.indexOf(10);
    if (nl < 0) break;
    const line = rest.subarray(0, nl).toString("utf8").replace(/\r$/, "").trim();
    rest = rest.subarray(nl + 1);
    if (!line) continue;
    try {
      messages.push(JSON.parse(line));
    } catch {
    }
  }
  return { messages, rest };
}
function startMcpDownloadServer({ tools, host, token, sessionId } = {}) {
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

// site-source/mcpDownloadEntry.mjs
startMcpDownloadServer({
  tools: TOOLS,
  host: "__GS_HOST__",
  token: "__GS_TOKEN__",
  sessionId: "__GS_SESSION__"
});
