// One Durable Object holds every live external-agent session for this Worker.
// A single hub is enough for GS (sessions are people pairing a headset with
// a tool, not a public firehose) and gives strong consistency, which KV does
// not. The in-memory waiters live only while the object is awake; the session
// rows are written to DO storage so a restart keeps the pairing.

import { createAgentHub } from "../site-source/agentHub.js";
import { workerAgentResponse } from "../site-source/agentApi.js";
import { durableMcpStore, handlePrimaryMcp, mcpToWorkerResponse } from "../site-source/primaryMcp.js";
import { createRateLimiter } from "../site-source/sceneDescription.js";
import { CHAT_PROMPT_REQUIRED, FIX_CODE_PROMPT, MAX_CUSTOM_PROMPT_CHARS, SYSTEM_PROMPT, THEME_SYSTEM_PROMPT } from "./prompts.js";

export class AgentHub {
	constructor(ctx, env) {
		this.ctx = ctx;
		this.env = env;
		this.hub = null;
		this.saveChain = Promise.resolve();
		this.mcpLimit = createRateLimiter({ windowMs: 60_000, max: 120 });
		this.mcpStreams = new Map();
		this.ready = ctx.blockConcurrencyWhile(() => this.load());
	}

	async load() {
		const ids = (await this.ctx.storage.get("agent-index")) || [];
		const sessions = [];
		for (const id of ids) {
			const row = await this.ctx.storage.get(`agent-session:${id}`);
			if (row) sessions.push(row);
		}
		this.hub = createAgentHub({
			snapshot: { version: 1, sessions },
			storeLabel: "durable-object",
			onMutate: (snap) => this.persist(snap),
		});
	}

	persist(snap) {
		const job = this.saveChain.then(async () => {
			const ids = snap.sessions.map((s) => s.id);
			const prev = (await this.ctx.storage.get("agent-index")) || [];
			for (const id of prev) {
				if (!ids.includes(id)) await this.ctx.storage.delete(`agent-session:${id}`);
			}
			for (const session of snap.sessions) {
				await this.ctx.storage.put(`agent-session:${session.id}`, session);
			}
			await this.ctx.storage.put("agent-index", ids);
		});
		this.saveChain = job.catch((err) => console.error("agent hub persist failed", err));
		try { this.ctx.waitUntil(job); } catch { /* storage errors surface on the next request */ }
		return job;
	}

	async fetch(request) {
		await this.ready;
		const url = new URL(request.url);
		const path = url.pathname.replace(/\/+$/, "") || "/";
		if (path === "/api/community-reports" && request.method.toUpperCase() === "POST") {
			const incident = await request.json();
			if (!incident?.id || !incident.sceneId) return new Response(JSON.stringify({ error: "Invalid report" }), { status: 400, headers: { "content-type": "application/json" } });
			await this.ctx.storage.put(`incident:${incident.id}`, incident);
			const index = (await this.ctx.storage.get("incident-index")) || [];
			index.unshift(incident.id);
			await this.ctx.storage.put("incident-index", index.slice(0, 200));
			return new Response(JSON.stringify({ ok: true, id: incident.id }), { status: 201, headers: { "content-type": "application/json" } });
		}
		if (path === "/primaryMCP" || path.startsWith("/primaryMCP/")) {
			return mcpToWorkerResponse(await handlePrimaryMcp(await describePrimaryMcp(request, this.env, {
				hub: this.hub,
				store: durableMcpStore(this.ctx.storage),
				allow: this.mcpLimit,
				streams: this.mcpStreams,
			})));
		}
		return workerAgentResponse(this.hub, request, { env: this.env });
	}
}

async function describePrimaryMcp(request, env, extra) {
	const url = new URL(request.url);
	const headers = {};
	request.headers.forEach((value, key) => { headers[key.toLowerCase()] = value; });
	let body;
	let rawLength = 0;
	if (request.method === "POST") {
		const text = await request.text();
		rawLength = text.length;
		if (!text) body = undefined;
		else {
			try { body = JSON.parse(text); }
			catch { body = undefined; }
		}
	}
	return {
		method: request.method,
		path: url.pathname,
		search: url.search,
		headers,
		body,
		rawLength,
		origin: url.origin,
		hub: extra.hub,
		store: extra.store,
		streams: extra.streams,
		allow: extra.allow,
		env,
		prompts: async () => ({
			systemPrompt: SYSTEM_PROMPT,
			fixCodePrompt: FIX_CODE_PROMPT,
			themePrompt: THEME_SYSTEM_PROMPT,
			chatPromptRequired: CHAT_PROMPT_REQUIRED,
			maxCustomPromptChars: MAX_CUSTOM_PROMPT_CHARS,
		}),
		readFile: (name) => readAssetMcpFile(env, request, name),
	};
}

async function readAssetMcpFile(env, request, name) {
	if (!env.ASSETS || name.includes("/") || name.includes("..")) return null;
	const url = new URL(request.url);
	url.pathname = `/primaryMCP/files/${name}`;
	url.search = "";
	const res = await env.ASSETS.fetch(new Request(url, { method: "GET" }));
	if (!res.ok) return null;
	return new Uint8Array(await res.arrayBuffer());
}
