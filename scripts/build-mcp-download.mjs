// Bundle the downloadable stdio MCP server into one file with no npm imports.
// Run from the repo root: node scripts/build-mcp-download.mjs
import { mkdir } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import esbuild from "esbuild";
import { MCP_TOOLS } from "../site-source/primaryMcp.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const outfile = path.join(root, "site-source/mcp-download/gsforanything-mcp.template.mjs");

await mkdir(path.dirname(outfile), { recursive: true });
await esbuild.build({
	absWorkingDir: root,
	entryPoints: ["site-source/mcpDownloadEntry.mjs"],
	bundle: true,
	format: "esm",
	platform: "node",
	target: "node18",
	outfile,
	banner: {
		js: `#!/usr/bin/env node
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
`,
	},
	legalComments: "inline",
	logLevel: "warning",
	plugins: [{
		name: "mcp-tools",
		setup(build) {
			build.onResolve({ filter: /^virtual:mcp-tools$/ }, () => ({ path: "virtual:mcp-tools", namespace: "mcp-tools" }));
			build.onLoad({ filter: /.*/, namespace: "mcp-tools" }, () => ({
				contents: `export const TOOLS = ${JSON.stringify(MCP_TOOLS)};`,
				loader: "js",
			}));
		},
	}],
});
