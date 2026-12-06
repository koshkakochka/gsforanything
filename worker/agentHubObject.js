// One Durable Object holds every live external-agent session for this Worker.
// A single hub is enough for GS (sessions are people pairing a headset with
// a tool, not a public firehose) and gives strong consistency, which KV does
// not. The in-memory waiters live only while the object is awake; the session
// rows are written to DO storage so a restart keeps the pairing.

import { createAgentHub } from "../site-source/agentHub.js";
import { workerAgentResponse } from "../site-source/agentApi.js";

export class AgentHub {
	constructor(ctx, env) {
		this.ctx = ctx;
		this.env = env;
		this.hub = null;
		this.saveChain = Promise.resolve();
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
		return workerAgentResponse(this.hub, request, { env: this.env });
	}
}
