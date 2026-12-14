# GS (gsforanything.com) MCP + skill

Lets Claude Code, Codex, Cursor, or any MCP-capable agent pair with a live GS session and build the WebXR scene. No dependencies; needs Node.js 18+.

## Quick install
From this folder:

- macOS / Linux: `./install.sh`
- Windows: `powershell -ExecutionPolicy Bypass -File .\install.ps1`

From the repo root:

- macOS / Linux: `./skills/gsforanything/install.sh`
- Windows: `powershell -ExecutionPolicy Bypass -File .\skills\gsforanything\install.ps1`

The installer copies the skill to `~/.gsforanything/skill`, `~/.claude/skills/gsforanything`, and `~/.codex/skills/gsforanything`, then registers the `gsforanything` MCP server with Claude Code and Codex.

## Manual setup
Server command: `node <path-to-this-folder>/scripts/gs-agent.mjs mcp`

Claude Code: `claude mcp add --scope user gsforanything -- node /path/to/gs-agent.mjs mcp`

Codex (`~/.codex/config.toml`):
```toml
[mcp_servers.gsforanything]
command = "node"
args = ["/path/to/gs-agent.mjs", "mcp"]
```

Cursor / other clients (`mcp.json`):
```json
{ "mcpServers": { "gsforanything": { "command": "node", "args": ["/path/to/gs-agent.mjs", "mcp"] } } }
```

## Hosted endpoint

The same tools are served at `https://gsforanything.com/primaryMCP` (dev: `https://dev.gsforanything.com/primaryMCP`) over Streamable HTTP. No token is required to connect. Call `gs_pair` with the code from the GS window, or send `Authorization: Bearer <agentToken>` and `X-GS-Session-Id: <sessionId>` if you already paired through `POST /api/agent/pair`.

Claude Code:

```json
{ "mcpServers": { "gsforanything": { "type": "http", "url": "https://gsforanything.com/primaryMCP" } } }
```

Cursor:

```json
{ "mcpServers": { "gsforanything": { "url": "https://gsforanything.com/primaryMCP" } } }
```

A generic client uses that URL as its Streamable HTTP endpoint. `GET /primaryMCP/sse` is the legacy HTTP+SSE transport.

## Community scene security review

Uploads are scanned on the server before they are stored. Loading a community scene scans it again with the model selected in GS (or the paired external agent) before any of that code runs. A message that starts with `GS_SECURITY_REVIEW` is that check. Answer it with `gs_security_verdict` and no `vr-exec`. A timeout or a bad reply blocks the load. The person can report the scene from the block dialog.

## 2.5D scenes

A 2.5D scene uses `gs['2.5d']` (raised boxes, buttons, panels, text, tokens). The helper insets every piece by the oblique wall offset, depth times the shear plus a margin, so a side wall never covers the face or the label of the piece beside it. Leave cells tiled edge to edge. Labels stay on each piece's top face and are sized to fit. The camera frames the full sheared play area.

## Use
In GS, open the connect-agent option to get a pairing code, then tell your agent: "Pair with GS using code ABCD-EFGH". For the dev site, add `--base https://dev.gsforanything.com` or set `GS_BASE_URL`.

Tools: gs_pair, gs_status, gs_transcript, gs_scene, gs_environment, gs_wait, gs_reply, gs_send, gs_mirror, gs_prompts, gs_generate_model, gs_model_status, gs_disconnect.
