---
name: gsforanything
description: Drive a live GS (gsforanything.com) WebXR scene from this agent. Pair with the code in the GS window, read the chat and scene, and reply with vr-exec code that runs in the headset. Use when the user pastes a GS pairing code, wants to talk through the GS chat, or wants this agent to build or change the 3D scene on gsforanything.com without a separate cloud API key.
---

# GS external agent

GS (https://gsforanything.com) is a WebXR app. The person is in a browser or a headset. You are the model: the site does not spend a cloud key for this path. You read what they say, and your assistant replies show up in the chat. Fenced `vr-exec` blocks in those replies run in the Three.js scene.

Cloud models and Ollama stay available in the Model menu. This skill does not use them. Do not ask for an Anthropic, OpenAI, or xAI key.

## Install

The folder is `skills/gsforanything/` in the GS repo. Copy that folder (keep `SKILL.md` and `scripts/gs-agent.mjs` together).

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
3. `gs_transcript` / `gs_wait` with `waitFor: "user"` for the next thing they say. A `scene` event in that stream means the Code tab changed; if `loaded` is true, use its `codeBlocks` (or call `gs_scene` again). Also watch `role: "system"` messages: those are code errors. Reply with one fixed `vr-exec` block.
4. `gs_reply` with the answer. Example:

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

`gs_send` posts a `user` line into the chat as a participant. GS shows it and does not forward it to a cloud model. Use `gs_reply` when you are answering.

## Commands

```bash
node gs-agent.mjs status
node gs-agent.mjs prompts
node gs-agent.mjs transcript --after 0
node gs-agent.mjs wait --for user --timeout 120000
node gs-agent.mjs reply --text "..." --wait user
node gs-agent.mjs send --text "..." 
node gs-agent.mjs scene
node gs-agent.mjs stream
node gs-agent.mjs disconnect
```

Each command prints JSON. `timedOut: true` means you should call `wait` again. Long-polls last at most 20 seconds; the script repeats them until `--timeout`.

## MCP tools

`gs_pair`, `gs_status`, `gs_prompts`, `gs_transcript`, `gs_wait`, `gs_reply`, `gs_send`, `gs_scene`, `gs_disconnect`.

The stdio server speaks newline-delimited JSON-RPC (one message per line). `gs_wait` is the long-poll from the loop above: `{ "waitFor": "user", "after": 0, "timeoutMs": 120000 }`.

## HTTP (if you cannot run the script)

All JSON. Auth is `Authorization: Bearer <token>` or `X-GS-Session-Token`. Discovery: `GET /api/agent`.

| Method | Path | Who |
| --- | --- | --- |
| POST | `/api/agent/sessions` | GS window. Returns `browserToken` and `pairingCode`. |
| POST | `/api/agent/pair` | Agent. Body `{ "pairingCode", "agentName" }`. Returns `agentToken` once. |
| GET | `/api/agent/sessions/:id` | Either token. |
| POST | `/api/agent/sessions/:id/messages` | Body `{ "role": "user"\|"assistant"\|"system", "text", "clientId"?, "waitFor"?, "waitMs"? }`. |
| GET | `/api/agent/sessions/:id/events?after=&waitMs=&waitFor=` | Long-poll. |
| GET | `/api/agent/sessions/:id/stream` | Server-sent events (`hello`, `message`, `scene`, `status`, `ping`). |
| GET | `/api/agent/sessions/:id/scene` | Latest snapshot. |
| PUT | `/api/agent/sessions/:id/scene` | GS window only. |
| POST | `/api/agent/sessions/:id/pairing` | GS window. New code; using it replaces the agent. |
| POST | `/api/agent/sessions/:id/disconnect` | Drops the agent token. |
| DELETE | `/api/agent/sessions/:id` | GS window ends the session. |

`waitMs` above 20000 is capped. Call events again with the returned `cursor`. A repeated `clientId` does not create a second message.

Image attachments are not inlined. The text says how many images are visible in the GS window.
