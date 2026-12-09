// Upload gate. A fast scanner always runs. When a model is configured (Workers
// AI on gs-dev, otherwise an existing provider key), its verdict is required.
// A model error rejects the upload. No model configured means the scanner alone
// decides, so local tests without keys still accept ordinary scenes.

import { createRateLimiter, clientIpFromHeaders } from "../site-source/sceneDescription.js";
import { SECURITY_REVIEW_PROMPT, groundedFindings, parseSecurityVerdict, scanSceneCode, sceneSource } from "../site-source/sceneSecurity.js";

export const SERVER_SCAN_MODEL = "@cf/meta/llama-3.3-70b-instruct-fp8-fast";
const WORKERS_AI_MODELS = [
	"@cf/meta/llama-3.3-70b-instruct-fp8-fast",
	"@cf/meta/llama-3.1-8b-instruct-fp8",
];
const uploadLimit = createRateLimiter({ windowMs: 10 * 60 * 1000, max: 8 });

export function uploadClientIp(request) {
	const headers = {};
	request.headers.forEach((value, key) => { headers[key.toLowerCase()] = value; });
	return clientIpFromHeaders(headers);
}

function hasProviderKey(env) {
	return !!(env && (env.OPENAI_API_KEY || env.CLAUDE_API_KEY || env.XAI_API_KEY || env.AI));
}

function verdictText(out) {
	if (!out) return "";
	if (typeof out === "string") return out;
	if (out.safe != null) return JSON.stringify(out);
	const parts = [out.response, out.result, out.result?.response];
	for (const part of parts) {
		if (typeof part === "string" && part.trim()) return part;
		if (part && typeof part === "object" && (part.safe != null || typeof part.response === "string")) {
			if (typeof part.response === "string" && part.response.trim()) return part.response;
			if (part.safe != null) return JSON.stringify(part);
		}
	}
	const choice = out.choices?.[0]?.message?.content || out.result?.choices?.[0]?.message?.content;
	if (typeof choice === "string") return choice;
	if (choice && typeof choice === "object") return JSON.stringify(choice);
	try {
		const blob = JSON.stringify(out);
		if (blob && blob.includes('"safe"')) return blob;
	} catch { /* not serializable */ }
	return "";
}

async function runWorkersModel(env, model, code) {
	const messages = [
		{ role: "system", content: SECURITY_REVIEW_PROMPT },
		{ role: "user", content: `Scene code, one line at a time. Return only the JSON object.\n${code}` },
	];
	const base = { messages, max_tokens: 900, temperature: 0 };
	try {
		return await env.AI.run(model, { ...base, response_format: { type: "json_object" } });
	} catch {
		return await env.AI.run(model, base);
	}
}

async function askModel(env, code, callLLM) {
	if (env.AI && typeof env.AI.run === "function") {
		for (const model of WORKERS_AI_MODELS) {
			try {
				const out = await runWorkersModel(env, model, code);
				const text = verdictText(out);
				if (text && parseSecurityVerdict(text)) return { text, model };
			} catch { /* try the next Workers AI model, then the provider key */ }
		}
	}
	if (typeof callLLM === "function" && (env.OPENAI_API_KEY || env.CLAUDE_API_KEY || env.XAI_API_KEY)) {
		const backend = env.LLM_BACKEND || "openai-sol";
		const data = await callLLM(env, SECURITY_REVIEW_PROMPT, [{ role: "user", content: code }], 800, backend);
		if (data?.error) throw new Error(data.data?.error?.message || "The review model failed");
		const text = data?.data?.content?.[0]?.text || "";
		if (!text) throw new Error("The review model returned nothing");
		return { text, model: backend };
	}
	return null;
}

export async function reviewCommunityUpload(env, codeBlocks, ip, callLLM) {
	if (!uploadLimit(ip || "unknown")) {
		return { status: 429, body: { error: "Too many uploads from this network. Wait a few minutes and try again.", code: "rate_limited" } };
	}
	const pre = scanSceneCode(codeBlocks);
	if (!pre.safe) {
		return { status: 422, body: { error: "This scene was rejected by the security review.", code: "security", findings: pre.findings } };
	}
	const configured = !!(env?.AI || (typeof callLLM === "function" && hasProviderKey(env)));
	if (!configured) return null;
	let asked;
	try {
		asked = await askModel(env, sceneSource(codeBlocks).slice(0, 14000), callLLM);
	} catch {
		return { status: 503, body: { error: "Could not verify this scene. Try again.", code: "verify_failed" } };
	}
	if (asked == null) return null;
	const text = asked.text;
	const verdict = parseSecurityVerdict(text);
	if (!verdict) return { status: 503, body: { error: "Could not verify this scene. Try again.", code: "verify_failed" } };
	const grounded = groundedFindings(verdict.findings, codeBlocks);
	if (!verdict.safe && grounded.length) {
		return { status: 422, body: { error: "This scene was rejected by the security review.", code: "security", findings: grounded, model: asked.model } };
	}
	return { pass: true, model: asked.model };
}
