# Installs the GS (gsforanything.com) skill + MCP server for Claude Code and Codex on Windows.
# Run:  powershell -ExecutionPolicy Bypass -File .\install.ps1
$ErrorActionPreference = "Stop"
$Src = $PSScriptRoot
$Dest = Join-Path $HOME ".gsforanything\skill"
if (-not (Get-Command node -ErrorAction SilentlyContinue)) { Write-Error "Node.js 18+ is required: https://nodejs.org" }
New-Item -ItemType Directory -Force $Dest | Out-Null; Copy-Item "$Src\*" $Dest -Recurse -Force
$Script = Join-Path $Dest "scripts\gs-agent.mjs"
foreach ($d in @("$HOME\.claude\skills\gsforanything", "$HOME\.codex\skills\gsforanything")) { New-Item -ItemType Directory -Force $d | Out-Null; Copy-Item "$Src\*" $d -Recurse -Force }
if (Get-Command claude -ErrorAction SilentlyContinue) { claude mcp remove --scope user gsforanything 2>$null; claude mcp add --scope user gsforanything -- node "$Script" mcp; "Claude Code: MCP added" } else { "Claude Code CLI not found, skipped (see README)" }
if (Get-Command codex -ErrorAction SilentlyContinue) { codex mcp remove gsforanything 2>$null; codex mcp add gsforanything -- node "$Script" mcp; "Codex: MCP added" }
else { $cfgDir = "$HOME\.codex"; New-Item -ItemType Directory -Force $cfgDir | Out-Null; $cfg = "$cfgDir\config.toml"
  if (-not ((Test-Path $cfg) -and (Select-String -Path $cfg -Pattern '\[mcp_servers.gsforanything\]' -Quiet))) { $p = $Script -replace '\\','/'; Add-Content $cfg "`n[mcp_servers.gsforanything]`ncommand = `"node`"`nargs = [`"$p`", `"mcp`"]" }
  "Codex: wrote $cfg" }
"Done. Restart Claude Code / Codex, then paste a GS pairing code to your agent."
