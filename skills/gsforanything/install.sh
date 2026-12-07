#!/usr/bin/env bash
# Installs the GS (gsforanything.com) skill + MCP server for Claude Code and Codex.
set -e
SRC="$(cd "$(dirname "$0")" && pwd)"
DEST="$HOME/.gsforanything/skill"
command -v node >/dev/null || { echo "Node.js 18+ is required: https://nodejs.org"; exit 1; }
mkdir -p "$DEST"; cp -R "$SRC/." "$DEST/"
SCRIPT="$DEST/scripts/gs-agent.mjs"
# Skill folders
for d in "$HOME/.claude/skills" "$HOME/.codex/skills"; do mkdir -p "$d/gsforanything"; cp -R "$SRC/." "$d/gsforanything/"; done
# Claude Code
if command -v claude >/dev/null; then claude mcp remove --scope user gsforanything >/dev/null 2>&1 || true; claude mcp add --scope user gsforanything -- node "$SCRIPT" mcp && echo "Claude Code: MCP added"; else echo "Claude Code CLI not found, skipped (see README for manual config)"; fi
# Codex
if command -v codex >/dev/null; then codex mcp remove gsforanything >/dev/null 2>&1 || true; codex mcp add gsforanything -- node "$SCRIPT" mcp && echo "Codex: MCP added"
else mkdir -p "$HOME/.codex"; CFG="$HOME/.codex/config.toml"; grep -q '\[mcp_servers.gsforanything\]' "$CFG" 2>/dev/null || printf '\n[mcp_servers.gsforanything]\ncommand = "node"\nargs = ["%s", "mcp"]\n' "$SCRIPT" >> "$CFG"; echo "Codex: wrote $CFG"; fi
echo "Done. Restart Claude Code / Codex, then paste a GS pairing code to your agent."
