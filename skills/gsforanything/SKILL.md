---
name: gsforanything
description: Drive a live GS (gsforanything.com) WebXR scene from this agent. Pair with the code in the GS window, read the chat and scene, and reply with vr-exec code that runs in the headset. Use when the user pastes a GS pairing code, wants to talk through the GS chat, or wants this agent to build or change the 3D scene on gsforanything.com without a separate cloud API key.
---

# GS external agent

GS (https://gsforanything.com) is a WebXR app. The person is in a browser or a headset. You are the model: the site does not spend a cloud key for this path. You read what they say, and your assistant replies show up in the chat. Fenced `vr-exec` blocks in those replies run in the Three.js scene.

Cloud models and Ollama stay available in the Model menu. This skill does not use them. Do not ask for an Anthropic, OpenAI, or xAI key.

When a user message starts with `GS_SECURITY_REVIEW`, that is a community-scene security check, not a request to change the scene. Reply with `gs_security_verdict` only (`safe`, and `findings` of `{reason, lines, snippet}`). Do not include `vr-exec`. If you do not answer, GS blocks the load.

When they ask for a time of day, weather, or mood (night, sunset, a dark alley, a bright noon), set the atmosphere in the same `vr-exec` block with `GS.environment`. `setColor('#0b1530')` is the background (3D, VR sky, and the flat 2D page). `await setHDRI(presetOrUrl, { intensity, rotation, background })` loads a preset or an https equirectangular image. Presets, CC0 1k HDRIs from Poly Haven: `day` (midday sky), `sunset` (warm Venice sunset), `night` (starry outdoor night), `night-park` (street lamps). Night is a dark navy such as `#0b1530`, `setHDRI('night', { intensity: 0.35 })`, and `setLights({ ambient: 0.08, sun: 0.12, exposure: 0.5 })`. Sunset uses `sunset` and a warm colour. `clearHDRI()`, `setFog({ color, near, far })` or `{ color, density }` or `null`, `get()`, and `reset()` are the rest. The same calls are `gs_environment` (it posts that vr-exec). `gs_scene` includes the current `environment`. This uses the Environment tab, so Select Color, the preset, the URL, and Use as background stay in sync, and the atmosphere is saved with the scene.

When they ask to spin up a chatbot, call `gs_chatbot` (or send vr-exec `await GS.chatbots.create({ name, systemPrompt })`). The bot answers on the Chatbots tab. Do not write its lines yourself. Scene code can `GS.chatbots.get(name)`, `await bot.send(text)`, `bot.on('thinking', fn)`, `bot.on('reply', ({ text, emotion }) => ...)`, and `bot.attach(object)`. The paired agent answers every chatbot. A leading `[happy]`, `[sad]`, `[surprised]`, `[thinking]`, `[angry]`, or `[neutral]` tag sets `emotion` and is stripped from the shown line. Replies follow the Chatbots tab external-agent checkbox, or the chatbot Model menu when that box is off. Pass `speak: true` to speak each reply with `GS.tts`. Spoken lines use `await GS.tts.speak(text, { voice, rate })` and `GS.tts.stop()`, not `speechSynthesis`. When the Grok Voice dependency is on and the server has `XAI_API_KEY`, that is Grok TTS (`voice: 'female'` or a voice such as `eve`, `ara`, `luna`). Otherwise it uses the browser voice when it exists, and in-browser meSpeak otherwise (or whenever the TTS dependency is on). Listen with `await GS.stt.listen({ language })` or `await GS.stt.transcribe(blob)`: Grok STT when Grok Voice is on and the key is set, otherwise in-browser Whisper. The API key stays on the server.

The paired agent is a full session. Main chat (scene/theme) and chatbot chat can run in parallel on that pairing. Pair the agent under Model → External agent, or with Pair agent on the Chatbots tab. Default scene tools (`gs_wait`, `gs_reply`, `gs_send`, `gs_mirror`, and `gs_chat_pending`) talk to the main chat. Chatbot turns stay on `channel=chatbot`: a user message starts with `GS_CHATBOT_TURN` and carries `botId` / `chatbotId`, the bot name, system prompt, history, and the new line. Watch with `gs_wait` (omit channel to see both, or pass `channel=chatbot`) and reply with `gs_chatbot_reply`, and only the bot's next line. Pass the same `botId` or `chatbotId` when several bots share the pairing. Do not include `vr-exec`. A scene-channel `gs_reply` or `gs_mirror` answers the main Chat tab and does not appear in the Chatbots tab.

When Chatbots uses this external agent, mirror that conversation both ways with the GS Chatbots tab. Use `channel: "chatbot"` plus `chatbotId` or `chatbotName` on `gs_mirror`, `gs_reply`, `gs_send`, `gs_wait`, and `gs_transcript`. `gs_mirror` with `channel: "chatbot"` posts `userText` as a user bubble and `replyText` as an assistant bubble in that chatbot's thread. Do not mirror chatbot lines onto the scene Chat tab. `gs_scene` lists the active chatbots (`id`, `name`, `externalAgent`, `selected`).

When a GS Chatbots message arrives, by webhook or by polling, always post the conversation in this agent's own chat as well: the user's line and the chatbot reply. On a Grok Bot, deliver that with `deliverTo: ["app_chat"]`. Never answer only inside GS and leave this agent's chat silent. If the agent does not poll, save a chat webhook with `gs_set_chat_webhook` or the webhook field on that agent. Pass `secret` when the receiver requires `Authorization: Bearer <secret>` (Cursor/Grok Bot automation webhooks do). GS never returns the secret. The webhook payload includes `channel`. A chatbot reply that arrives after GS has already shown the timeout still appears in the chatbot chat.

The same tools are hosted at `https://gsforanything.com/primaryMCP` (Streamable HTTP, also `https://dev.gsforanything.com/primaryMCP`). A client config is `{"mcpServers":{"gsforanything":{"url":"https://gsforanything.com/primaryMCP"}}}`. No bearer token is required to connect. `gs_pair` still needs the code from the GS window. A client that already paired can send `Authorization: Bearer <agentToken>` and `X-GS-Session-Id` instead. Downloads and a short page are on that URL.

## Install

The folder is `skills/gsforanything/` in the GS repo. Copy that folder (keep `SKILL.md` and `scripts/gs-agent.mjs` together).

### One-command install

From the repo root, `./skills/gsforanything/install.sh` (macOS / Linux) or `powershell -ExecutionPolicy Bypass -File .\skills\gsforanything\install.ps1` (Windows). From inside this folder, `./install.sh` or `.\install.ps1`. That copies the skill into Claude Code and Codex and registers the `gsforanything` MCP server. Details are in `skills/gsforanything/README.md`.

### Claude Code

```bash
mkdir -p ~/.claude/skills
cp -R skills/gsforanything ~/.claude/skills/gsforanything
```

Restart Claude Code so it picks up the skill. Optional MCP server (`~/.claude.json` or the project's `.mcp.json`):

```json
{
  "mcpServers": {
    "gsforanything": {
      "command": "node",
      "args": ["/absolute/path/to/skills/gsforanything/scripts/gs-agent.mjs", "mcp"]
    }
  }
}
```

Or: `claude mcp add gsforanything -- node /absolute/path/to/skills/gsforanything/scripts/gs-agent.mjs mcp`

### Grok Build (Cursor)

```bash
mkdir -p ~/.cursor/skills
cp -R skills/gsforanything ~/.cursor/skills/gsforanything
```

MCP, in `~/.cursor/mcp.json` (or the project `.cursor/mcp.json`):

```json
{
  "mcpServers": {
    "gsforanything": {
      "command": "node",
      "args": ["/absolute/path/to/skills/gsforanything/scripts/gs-agent.mjs", "mcp"]
    }
  }
}
```

Use the same copy for a Grok model inside Cursor. The script is the tool; the model does not need its own provider key for GS.

### GrokBot (Agent SDK and similar bots)

1. Copy `skills/gsforanything` into the bot's skills directory (the folder of `SKILL.md` files that bot reads).
2. Add the same stdio MCP server (`node …/gs-agent.mjs mcp`) to the bot's MCP server list.
3. If the bot cannot run MCP, it can shell out to `gs-agent.mjs`. The commands below are the whole interface.

## Pair

1. The person opens GS (local `python run.py`, https://dev.gsforanything.com, or https://gsforanything.com).
2. They choose **Model → External agent (Claude Code, Grok, …)**. A pairing code appears (`ABCD-EFGH`). **Pair an agent** shows the same row if another model is selected.
3. You run:

```bash
node skills/gsforanything/scripts/gs-agent.mjs pair ABCD-EFGH --base https://gsforanything.com --name "Claude Code"
```

Use `--name "Grok Build"` or `--name "GrokBot"` so the headset shows who connected. `--base` is the origin of the page they have open. The local server is HTTPS with a self-signed certificate: add `--insecure`.

The code works once and expires after 15 minutes. A new code is the **New code** button. Pairing again replaces the previous agent.

The token is stored in `~/.gsforanything/agent-session.json` (mode 0600). Override the directory with `GS_AGENT_HOME`. `GS_BASE_URL`, `GS_SESSION_ID`, and `GS_AGENT_TOKEN` override the file.

## Loop

1. `gs_prompts` (or `GET {base}/api/prompts`). Follow `systemPrompt`. Scene code is JavaScript in a `vr-exec` fence. Obey the editor-settings note that GS prefixes onto the user's text.
2. `gs_scene` before you change anything. Its `codeBlocks` are the code running now, the same blocks as the Code tab. When a community scene (or a file) is loaded, a `scene` event arrives with `loaded: true` and those `codeBlocks`. That is the source of truth for this session. Build on it. Do not treat the project as blank because the chat history is from when the scene was first made, or because this chat has no earlier messages.
3. `gs_transcript` / `gs_wait` with `waitFor: "user"` for the next thing they say. Omit `channel` to see every chat. Pass `channel: "scene"` or `--channel scene` to keep only the Scene tab, or `channel: "theme"` for the Theme tab. A `scene` event in that stream means the Code tab changed; if `loaded` is true, use its `codeBlocks` (or call `gs_scene` again). The same snapshot's `theme` field is the Theme tab's current name, CSS variables, and custom CSS when GS has published them. Also watch `role: "system"` messages: those are code errors. Reply with one fixed `vr-exec` block.
4. `gs_reply` with the answer. Scene chat is the default (`channel` omitted or `scene`). Example:

````
A red box is on the floor.

```vr-exec
const box = new THREE.Mesh(
  new THREE.BoxGeometry(0.4, 0.4, 0.4),
  new THREE.MeshStandardMaterial({ color: 0xc0392b })
);
box.name = 'redBox';
box.position.set(0, 0.2, -1.5);
scene.add(box);
```
````

5. Read the scene again if you need to confirm what landed. Do not invent a second copy of an object that is already there; update it by `scene.getObjectByName`.

## 2D or 3D

`gs_scene` includes `sceneMode` (`2d` or `3d`) when the window has published it. Missing means 3D: keep writing THREE.js into `scene`.

An explicit "2D", "2.5D" or "3D" wins over the Environment toggle (Auto / 2D / 2.5D / 3D). Auto, with no explicit word, is 2D for a platformer, puzzle, card game, tic tac toe, or UI tool; 2.5D for isometric or a side-scroller with 3D graphics; and 3D for a VR world or walkthrough. Anything else stays 3D. A vr-exec block that reads `gs['2d']` is shown on the full page even if the prompt decision was 3D.

2.5D keeps 2D layout and gameplay, but every element is a raised 3D object. Use `gs['2.5d']`, not a flat canvas and not your own camera. `setSize(w, h)` is the play area in top-left pixels (y down). `raisedBox`, `raisedButton`, `raisedPanel`, `raisedText` and `token` build the pieces. Thickness follows the object: a long low piece is a slab about as deep as it is tall, a tall character is a shaded capsule, and a token is a disc with a rim. Do not pass a tiny `depth`. Scenery is two or three `layer` calls that stay inside the play area, with different `distance` values (0 close, 1 far) so the oblique view shows parallax without spilling past the frame. Shadows are soft contact shadows under each object. The camera is orthographic with depth sheared about 45° at about 0.6, so every object shows a darker side wall, plus a contact shadow. The helper insets each piece inside its cell by that shear (depth times shear, plus a margin) so a wall never covers a neighbor's face or its label. Tile the cells edge to edge and do not overlap their rectangles. Labels sit on that piece's top face, padded so the text fits, and draw above neighboring walls. The camera frames the whole sheared play area. A tap presses the piece down and hits it. Call `setSize` again on resize, including portrait. Do not set `camera.position` or add OrbitControls. In VR the pieces are a diorama.

In 2D, use `gs['2d']` inside `vr-exec`. It is a full-page canvas (no WebXR camera):

```vr-exec
const g = gs['2d'];
g.ctx.fillStyle = '#1b2838';
g.ctx.fillRect(0, 0, g.width, g.height);
g.state.x = 80;
g.onUpdate((dt) => {
  if (g.input.isDown('ArrowRight')) g.state.x += 240 * dt;
  g.ctx.fillStyle = '#1b2838';
  g.ctx.fillRect(0, 0, g.width, g.height);
  g.ctx.fillStyle = '#e8c547';
  g.ctx.fillRect(g.state.x, 400, 48, 48);
});
```

`g.input` also has `justPressed(code)`, `pointer` (`x`, `y`, `down`), `pointers`, and `gamepad` (`connected`, `axes`, `buttons`). Flat page and the in-world panel are the same canvas; do not start a second one.

Lay out from `g.width` and `g.height` (CSS pixels). Never hard-code 1280×720. Recompute in `g.onResize((w, h) => ...)`. On a portrait phone (height > width) stack the UI vertically. Keep squares square with `Math.min(w, h)`. Fonts are a fraction of the shorter side (at least about 14px) and tap targets are at least 44 CSS px. A virtual thumbstick is 384 CSS px on desktop and 352 CSS px on a small screen (4× the previous 96 / 88 px), clamped to the viewport. Pointer coordinates are those same CSS pixels. `g.setResolution(w, h)` locks a logical size and letterboxes it uniformly. For HTML overlays use flex, max-width, vw/dvh, aspect-ratio, and `env(safe-area-inset-*)`. In 3D, on resize set `camera.aspect` and `renderer.setSize(w, h, false)`.

## Screen UI

When they ask for a HUD, panel, buttons, toast, RPG dialogue, or thumbstick, use `core.ui` inside `vr-exec` (the same templates are on `gs.ui`). Do not append a `position:fixed` div to `document.body` or `#overlay-root`. The overlay sits above the 3D view and stays up when the chat window is minimized.

- `core.ui.hud({ items: [{ id, label, value }] })` then `bar.set(id, value)`
- `core.ui.panel({ title, buttons: [{ label, onClick }] })`
- `core.ui.toast({ text })` / `core.ui.banner({ text })`
- `core.ui.dialogue({ start, nodes }, { flags: gs.state, onChoice, onClose })` — nodes have `speaker`, optional `portrait` (initials or image URL) and `tag`, `text`, and `choices` (`label`, `next`, `set`, `close`). Call `dlg.open()` from an NPC click or a panel button.
- `core.ui.thumbstick({ side: 'left'|'right', label, onChange })` then `stick.value()` → `{ x, y }` in -1..1 (y down). The base is 384 CSS px on desktop and 352 CSS px on a small screen (4× the previous 96 / 88 px), knob 34% of the base, clamped so it stays on screen and clear of the chat. First person / Fly already show GS twin thumbsticks at that size; do not draw a second pair. A 2D canvas virtual joystick uses the same 384 / 352 px base.

## Custom 3D assets

When the person wants a unique mesh (a chest, a creature, a weapon), use `core.assets.generate3D` inside `vr-exec`. Pass `model` only if they name one. The editor's 3D asset generator toggle and model dropdown decide the provider. If that toggle is off, or the server has no key, the call returns a primitive (`fallback: true`); build the prop from Three.js primitives instead of calling it again.

The scene is 1 unit = 1 meter in 3D, 2.5D, and VR. Pass `targetSize` (meters) and `axis` (`'height'`, `'width'`, `'depth'`, or `'max'`): a person is about 1.7 m tall, a chair about 0.9 m tall, a car about 4.5 m on its longest side. The helper scales the GLB to that size, sits its base on `position` (y 0 is the floor), and returns `{ mesh, dimensions: { width, height, depth }, scale }`. The same dimensions are on `mesh.userData.dimensions`. Space the next object with `dimensions.width` and `dimensions.depth`. Omit `targetSize` to guess from the name, or 1 m.

```vr-exec
const person = await core.assets.generate3D({
  prompt: 'A standing person in a simple coat',
  name: 'person',
  targetSize: 1.7,
  axis: 'height',
  position: [0, 0, -2]
});
const chair = await core.assets.generate3D({
  prompt: 'A wooden chair',
  name: 'chair',
  targetSize: 0.9,
  axis: 'height',
  position: [person.dimensions.width + 0.4, 0, -2]
});
```

`gs_scene` includes `modelGen` (toggle, selected provider, selected model, and the model list the window published). `GET /api/agent` lists every generator's models. To start a job without writing vr-exec first:

```bash
node gs-agent.mjs generate-model --prompt "a wooden chair" --model P1-20260311 --target-size 0.9 --axis height --position 0,0,-2
node gs-agent.mjs model-status mg_abc
```

MCP tools: `gs_generate_model` (`prompt`, optional `provider`, `model`, `image`, `position`, `scale`, `targetSize`, `axis`) and `gs_model_status` (`id`). `targetSize` (meters) and `axis` (`height`, `width`, `depth`, or `max`) are the real-world size. The vr-exec `core.assets.generate3D` call scales the GLB and returns `dimensions`. When `fallback` is true, do not call the generator again; build the prop from primitives. The same prompt, provider, and model are cached, so a later `core.assets.generate3D` reuses the GLB and still scales it to `targetSize`.

When the Dependencies note says Tripo AI is on, scene code can also call `const model = await GS.tripo.textTo3D(prompt, { onProgress, rig: true, animation: 'walk' })` or `GS.tripo.imageTo3D(url)`. `GS.tripo.rig(model)` adds a skeleton and `GS.tripo.animate(rigged, 'walk')` retargets a preset. The group has `animations` for `new THREE.AnimationMixer(group)`; update the mixer in `gs.onUpdate`. That returns a loaded group (`userData.glbUrl`) and does not scale it; `scene.add(model)` places it. The key stays on the server. If Tripo AI is off, do not call `GS.tripo`.

`gs_send` posts a `user` line into the chat as a participant. GS shows it and does not forward it to a cloud model. Use `gs_reply` when you are answering.

## Theme tab

The chat panel has Scene, Theme, and Prompt. Theme chat is a second channel on the same paired session. Messages and events carry `channel`: `scene` (the default when the field is omitted) or `theme`.

When the person picks **External agent** in the Model menu and sends from the Theme tab, the user line arrives with `channel: "theme"`. Answer with `gs_reply` / `reply --channel theme`. Put the theme in a `theme-json` fence (or `theme-css`). GS applies that the same way it applies a cloud model's theme reply: CSS variables on the chat panel, plus any custom CSS. A theme reply is not run as `vr-exec`.

````
Warm paper.

```theme-json
{"name":"Warm paper","cssVars":{"--dchat-bg":"#f6f1e7","--dchat-fg":"#2a241c"}}
```
````

`gs_send --channel theme` posts a user line into the Theme tab. `gs_scene` includes `theme` (name, `cssVars`, `customCSS`) when the page has published the current theme. Filter waits with `--channel theme` so a Scene-tab line does not satisfy a Theme-tab wait.

`mirror` posts an optional user line and then an optional assistant reply in one call. It rewrites a fence opening ```vr-exec javascript (any language tag) to ```vr-exec, and appends one JSON line to `~/.gsforanything/mirror-log.jsonl` (`GS_AGENT_HOME` changes the directory). Pass `--channel theme` to land both lines in the Theme tab. Pass `--channel chatbot --chatbot-name Elena` (or `--chatbot-id`) to land both lines in that Chatbots-tab thread.

```bash
node gs-agent.mjs mirror --user-text "make it darker" --reply-text '<assistant reply>'
```

## Commands

```bash
node gs-agent.mjs status
node gs-agent.mjs prompts
node gs-agent.mjs transcript --after 0 --channel scene
node gs-agent.mjs wait --for user --channel theme --timeout 120000
node gs-agent.mjs reply --text "..." --channel scene --wait user
node gs-agent.mjs send --text "..." --channel theme
node gs-agent.mjs mirror --user-text "..." --reply-text "..." --channel scene
node gs-agent.mjs mirror --user-text "..." --reply-text "..." --channel chatbot --chatbot-name Elena
node gs-agent.mjs scene
node gs-agent.mjs stream
node gs-agent.mjs disconnect
```

Each command prints JSON. `timedOut: true` means you should call `wait` again. Long-polls last at most 20 seconds; the script repeats them until `--timeout`.

## MCP tools

`gs_pair`, `gs_status`, `gs_prompts`, `gs_transcript`, `gs_wait`, `gs_reply`, `gs_send`, `gs_mirror`, `gs_scene`, `gs_environment`, `gs_disconnect`.

The stdio server speaks newline-delimited JSON-RPC (one message per line). `gs_wait` is the long-poll from the loop above: `{ "waitFor": "user", "after": 0, "timeoutMs": 120000 }`. Add `"channel": "theme"` to wait, reply, send, transcript, or mirror when the turn belongs to the Theme tab. Add `"channel": "chatbot"` and `chatbotId` or `chatbotName` when the turn belongs to a Chatbots-tab thread. `gs_mirror` takes `userText` and `replyText`.

## HTTP (if you cannot run the script)

All JSON. Auth is `Authorization: Bearer <token>` or `X-GS-Session-Token`. Discovery: `GET /api/agent`.

| Method | Path | Who |
| --- | --- | --- |
| POST | `/api/agent/sessions` | GS window. Returns `browserToken` and `pairingCode`. |
| POST | `/api/agent/pair` | Agent. Body `{ "pairingCode", "agentName" }`. Returns `agentToken` once. |
| GET | `/api/agent/sessions/:id` | Either token. |
| POST | `/api/agent/sessions/:id/messages` | Body `{ "role": "user"\|"assistant"\|"system", "text", "channel"?: "scene"\|"theme"\|"chatbot", "chatbotId"?, "chatbotName"?, "botId"?, "botName"?, "replyTo"?, "clientId"?, "waitFor"?, "waitMs"? }`. Omit `channel` and the message is scene. `channel: "chatbot"` stays on the Chatbots tab. |
| GET | `/api/agent/sessions/:id/events?after=&waitMs=&waitFor=&channel=&chatbotId=&chatbotName=` | Long-poll. `channel=scene`, `channel=theme`, or `channel=chatbot` returns only that chat's message events. `chatbotId` or `chatbotName` narrows a chatbot wait. The cursor still moves to the session tip. |
| GET | `/api/agent/sessions/:id/stream` | Server-sent events (`hello`, `message`, `scene`, `status`, `ping`). |
| GET | `/api/agent/sessions/:id/scene` | Latest snapshot, including `theme` when the Theme tab has published one. |
| PUT | `/api/agent/sessions/:id/scene` | GS window only. |
| POST | `/api/agent/sessions/:id/pairing` | GS window. New code; using it replaces the agent. |
| POST | `/api/agent/sessions/:id/disconnect` | Drops the agent token. |
| DELETE | `/api/agent/sessions/:id` | GS window ends the session. |

`waitMs` above 20000 is capped. Call events again with the returned `cursor`. A repeated `clientId` does not create a second message.

Image attachments are not inlined. The text says how many images are visible in the GS window.
