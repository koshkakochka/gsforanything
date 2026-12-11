// Node/Express adapter for /primaryMCP. The Worker uses primaryMcp.js directly
// and does not import this file (it reads node:fs).

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createRateLimiter } from "./sceneDescription.js";
import {
	handlePrimaryMcp,
	memoryMcpStore,
	sendMcpNodeResult,
} from "./primaryMcp.js";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const FILE_PATHS = {
	"gs-agent.mjs": "skills/gsforanything/scripts/gs-agent.mjs",
	"SKILL.md": "skills/gsforanything/SKILL.md",
	"README.md": "skills/gsforanything/README.md",
	"package.json": "site-source/primary-mcp/package.json",
};

export async function readRepoMcpFile(name) {
	const rel = FILE_PATHS[name];
	if (!rel) return null;
	try {
		return new Uint8Array(fs.readFileSync(path.join(REPO_ROOT, rel)));
	} catch {
		return null;
	}
}

export function attachPrimaryMcp(app, hub, options = {}) {
	const store = options.store || memoryMcpStore();
	const streams = options.streams || new Map();
	const allow = options.allow || createRateLimiter({ windowMs: 60_000, max: 120 });
	app.use("/primaryMCP", async (req, res, next) => {
		try {
			const host = req.get("host") || "localhost";
			const origin = `${req.protocol || "https"}://${host}`;
			const url = new URL(req.originalUrl || req.url || "/", origin);
			const headers = {};
			for (const [key, value] of Object.entries(req.headers || {})) {
				headers[key.toLowerCase()] = Array.isArray(value) ? value.join(", ") : String(value ?? "");
			}
			let body = req.body;
			let rawLength = 0;
			if (req.method === "POST" && (body == null || typeof body !== "object")) body = undefined;
			if (req.method === "POST" && body != null) rawLength = JSON.stringify(body).length;
			const outcome = await handlePrimaryMcp({
				method: req.method,
				path: url.pathname,
				search: url.search,
				headers,
				body,
				rawLength,
				origin,
				streams,
				ip: headers["cf-connecting-ip"] || req.ip || "",
				hub,
				store,
				allow,
				env: options.env || process.env,
				prompts: options.prompts,
				readFile: options.readFile || readRepoMcpFile,
			});
			await sendMcpNodeResult(res, outcome);
		} catch (err) {
			next(err);
		}
	});
}
