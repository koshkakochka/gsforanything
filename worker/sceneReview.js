// Upload gate. A fast scanner always runs. When an OpenAI key is configured,
// GPT 6.1 Sol (gpt-6.1-sol) must return a verdict. A model error, including
// an out-of-credit response, rejects the upload and is reported as-is.
// No OpenAI key means the scanner alone decides, so local tests still pass.

import { createRateLimiter, clientIpFromHeaders } from "../site-source/sceneDescription.js";
import { SECURITY_REVIEW_BACKEND, SECURITY_REVIEW_MODEL, SECURITY_REVIEW_PROMPT, groundedFindings, parseSecurityVerdict, scanSceneCode, sceneSource } from "../site-source/sceneSecurity.js";

const uploadLimit = createRateLimiter({ windowMs: 10 * 60 * 1000, max: 8 });

export function uploadClientIp(request) {
	const headers = {};
	request.headers.forEach((value, key) => { headers[key.toLowerCase()] = value; });
	return clientIpFromHeaders(headers);
}

async function askModel(env, code, callLLM) {
	if (typeof callLLM !== "function" || !env?.OPENAI_API_KEY) return null;
	const data = await callLLM(env, SECURITY_REVIEW_PROMPT, [{ role: "user", content: `Scene code, one line at a time. Return only the JSON object.\n${code}` }], 800, SECURITY_REVIEW_BACKEND);
	if (data?.error) throw new Error(data.data?.error?.message || `${SECURITY_REVIEW_MODEL} failed`);
	const text = data?.data?.content?.[0]?.text || "";
	if (!text) throw new Error(`${SECURITY_REVIEW_MODEL} returned nothing`);
	return { text, model: SECURITY_REVIEW_MODEL };
}

export async function reviewCommunityUpload(env, codeBlocks, ip, callLLM) {
	if (!uploadLimit(ip || "unknown")) {
		return { status: 429, body: { error: "Too many uploads from this network. Wait a few minutes and try again.", code: "rate_limited" } };
	}
	const pre = scanSceneCode(codeBlocks);
	if (!pre.safe) {
		return { status: 422, body: { error: "This scene was rejected by the security review.", code: "security", findings: pre.findings } };
	}
	const configured = typeof callLLM === "function" && !!env?.OPENAI_API_KEY;
	if (!configured) return null;
	let asked;
	try {
		asked = await askModel(env, sceneSource(codeBlocks).slice(0, 14000), callLLM);
	} catch (err) {
		const message = err?.message || "Could not verify this scene. Try again.";
		return { status: 503, body: { error: `${SECURITY_REVIEW_MODEL}: ${message}`, code: "verify_failed", model: SECURITY_REVIEW_MODEL } };
	}
	if (asked == null) return null;
	const text = asked.text;
	const verdict = parseSecurityVerdict(text);
	if (!verdict) return { status: 503, body: { error: `${SECURITY_REVIEW_MODEL} did not return a security verdict.`, code: "verify_failed", model: SECURITY_REVIEW_MODEL } };
	const grounded = groundedFindings(verdict.findings, codeBlocks);
	if (!verdict.safe && grounded.length) {
		return { status: 422, body: { error: "This scene was rejected by the security review.", code: "security", findings: grounded, model: asked.model } };
	}
	return { pass: true, model: asked.model };
}
