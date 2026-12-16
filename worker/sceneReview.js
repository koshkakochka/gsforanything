// Upload gate. A fast scanner always runs. When any community AI provider
// has a key, one of them must return a verdict. If the first is out of
// tokens, quota, or credits, the next provider that still has tokens is
// tried. The upload is blocked when every provider is out, or when a
// provider answers and the scene is unsafe. No keys means the scanner
// alone decides, so local tests still pass. Keys are never logged.

import { createRateLimiter, clientIpFromHeaders } from "../site-source/sceneDescription.js";
import { SECURITY_REVIEW_MODEL, SECURITY_REVIEW_PROMPT, groundedFindings, parseSecurityVerdict, scanSceneCode, sceneSource } from "../site-source/sceneSecurity.js";
import { communityBudgetProviders, isCreditError, providerErrorText, recordProviderUse } from "./tokenBudget.js";

// Kept in sync with site-source/communityUploadError.js (the dialog copy).
export const COMMUNITY_UPLOAD_LIMIT = { windowMs: 10 * 60 * 1000, max: 8 };
const uploadLimit = createRateLimiter(COMMUNITY_UPLOAD_LIMIT);
const EXHAUSTED_TTL_MS = 5 * 60 * 1000;

// One model per provider. OpenAI is first, matching the previous single
// reviewer. The others are used only when that account cannot run the check.
export const SECURITY_REVIEW_POOL = [
	{ backend: "openai-sol", provider: "openai", model: SECURITY_REVIEW_MODEL },
	{ backend: "claude-sonnet-55", provider: "anthropic", model: "claude-sonnet-5-5" },
	{ backend: "grok", provider: "xai", model: "grok-4.7" },
];

export function createSecurityExhaustedCache(ttl = EXHAUSTED_TTL_MS) {
	const until = new Map();
	return {
		blocked(provider, now = Date.now()) {
			const t = until.get(provider);
			if (!t) return false;
			if (t <= now) {
				until.delete(provider);
				return false;
			}
			return true;
		},
		mark(provider, now = Date.now()) {
			until.set(provider, now + ttl);
		},
		clear(provider) {
			until.delete(provider);
		},
	};
}

const sharedExhausted = createSecurityExhaustedCache();

function providerHasKey(provider, env) {
	if (provider === "openai") return !!env?.OPENAI_API_KEY;
	if (provider === "xai") return !!env?.XAI_API_KEY;
	if (provider === "anthropic") return !!env?.CLAUDE_API_KEY;
	return false;
}

function budgetBlocks(row) {
	if (!row) return false;
	if (row.outOfCredits) return true;
	return row.remaining != null && Number(row.remaining) <= 0;
}

const CREDIT_CODE_RE = /insufficient_quota|billing_hard_limit_reached|credit_balance_too_low/;

// Quota, billing, a 429/402, or a 403 whose body is a billing error.
// A generic 500 is not this. Credit text counts even when the HTTP status is 200.
export function securityFailureKind(result) {
	const status = Number(result?.status);
	const err = result?.data?.error;
	const code = err && typeof err === "object" ? String(err.code || err.type || "") : "";
	const message = providerErrorText(result?.data, typeof result?.error === "string" ? result.error : "");
	const blob = `${code}\n${message}`;
	if (CREDIT_CODE_RE.test(blob) || isCreditError(blob) || status === 402) return "credit";
	if (status === 403 && /billing|credit|quota|payment/i.test(blob)) return "credit";
	const text = blob.toLowerCase();
	if (status === 429 || /rate[_ -]?limit|too many requests|tokens per (minute|day|month)/.test(text)) return "rate_limit";
	return "";
}

function verifyFailed(model, message) {
	return { status: 503, body: { error: model ? `${model}: ${message}` : message, code: "verify_failed", ...(model ? { model } : {}) } };
}

function providersExhausted() {
	return { status: 503, body: { error: "Security check unavailable, try later.", code: "verify_failed" } };
}

function logReview(event, slot, reason) {
	const provider = slot?.provider || "none";
	const model = slot?.model || "";
	const tail = reason ? ` reason=${reason}` : "";
	console.log(`security-review ${event} provider=${provider} model=${model}${tail}`);
}

async function askProvider(env, code, callLLM, slot) {
	const data = await callLLM(env, SECURITY_REVIEW_PROMPT, [{
		role: "user",
		content: `Scene code, one line at a time. Return only the JSON object.\n${code}`,
	}], 800, slot.backend);
	const kind = securityFailureKind(data);
	if (data?.error || kind) {
		return {
			exhausted: !!kind,
			kind,
			error: data?.data?.error?.message || data?.error || `${slot.model} failed`,
			usage: data?.data?.usage,
		};
	}
	const text = data?.data?.content?.[0]?.text || "";
	// A 200 body (or a stream folded into text) can be the credit error itself.
	if (text && !parseSecurityVerdict(text) && (isCreditError(text) || CREDIT_CODE_RE.test(text))) {
		return { exhausted: true, kind: "credit", error: text.slice(0, 300), usage: data?.data?.usage };
	}
	if (!text) return { exhausted: false, error: `${slot.model} returned nothing` };
	return { text, usage: data?.data?.usage };
}

export function uploadClientIp(request) {
	const headers = {};
	request.headers.forEach((value, key) => { headers[key.toLowerCase()] = value; });
	return clientIpFromHeaders(headers);
}

export async function reviewCommunityUpload(env, codeBlocks, ip, callLLM, options = {}) {
	if (options.rateLimit !== false && !uploadLimit(ip || "unknown")) {
		return { status: 429, body: { error: "Too many uploads from this network. Wait a few minutes and try again.", code: "rate_limited" } };
	}
	const pre = scanSceneCode(codeBlocks);
	if (!pre.safe) {
		return { status: 422, body: { error: "This scene was rejected by the security review.", code: "security", findings: pre.findings } };
	}
	const pool = Array.isArray(options.pool) ? options.pool : SECURITY_REVIEW_POOL;
	const configured = pool.filter((slot) => providerHasKey(slot.provider, env));
	if (typeof callLLM !== "function" || !configured.length) return null;
	const rows = options.providerRows || await communityBudgetProviders(env).catch(() => ({}));
	const cache = options.cache || sharedExhausted;
	// Budget-empty providers are skipped. Recently exhausted ones go last so a
	// provider that still has credits is tried first, and a stale skip can still run.
	const usable = configured
		.filter((slot) => !budgetBlocks(rows?.[slot.provider]))
		.sort((a, b) => Number(cache.blocked(a.provider)) - Number(cache.blocked(b.provider)));
	if (!usable.length) {
		logReview("blocked", null, "all-exhausted");
		return providersExhausted();
	}
	const code = sceneSource(codeBlocks).slice(0, 14000);
	for (const slot of usable) {
		let asked;
		try {
			asked = await askProvider(env, code, callLLM, slot);
		} catch (err) {
			const message = err?.message || "Could not verify this scene. Try again.";
			const kind = securityFailureKind({ error: message });
			if (kind) {
				cache.mark(slot.provider);
				logReview("skip", slot, kind);
				if (options.recordLedger !== false && kind === "credit") {
					await recordProviderUse(env, slot.provider, { creditError: message }).catch(() => {});
				}
				continue;
			}
			logReview("failed", slot, "error");
			return verifyFailed(slot.model, message);
		}
		if (asked.exhausted) {
			cache.mark(slot.provider);
			logReview("skip", slot, asked.kind || "credit");
			if (options.recordLedger !== false && asked.kind === "credit") {
				await recordProviderUse(env, slot.provider, { creditError: asked.error || true }).catch(() => {});
			}
			continue;
		}
		if (asked.error) {
			// A provider failure is not a safety finding. Try the next one.
			logReview("skip", slot, "error");
			continue;
		}
		const verdict = parseSecurityVerdict(asked.text);
		if (!verdict) {
			logReview("skip", slot, "no-verdict");
			continue;
		}
		if (options.recordLedger !== false && asked.usage) {
			await recordProviderUse(env, slot.provider, { usage: asked.usage }).catch(() => {});
		}
		cache.clear(slot.provider);
		logReview("ok", slot, "");
		const grounded = groundedFindings(verdict.findings, codeBlocks);
		if (!verdict.safe && grounded.length) {
			return { status: 422, body: { error: "This scene was rejected by the security review.", code: "security", findings: grounded, model: slot.model, provider: slot.provider } };
		}
		return { pass: true, model: slot.model, provider: slot.provider };
	}
	logReview("blocked", null, "all-exhausted");
	return providersExhausted();
}
