// Upload gate. A fast scanner always runs. When any community AI provider
// has a key, one of them must return a verdict. If the first is out of
// tokens, quota, or credits, the next provider that still has tokens is
// tried. The upload is blocked when every provider is out, or when a
// provider answers and the scene is unsafe. No keys means the scanner
// alone decides, so local tests still pass. Keys are never logged.

import { createRateLimiter, clientIpFromHeaders } from "../site-source/sceneDescription.js";
import { SECURITY_REVIEW_MODEL, SECURITY_REVIEW_PROMPT, findingsBeyondRemoteLoads, groundedFindings, parseSecurityVerdict, scanSceneCode, sceneSource } from "../site-source/sceneSecurity.js";
import { communityBudgetProviders, isCreditError, providerErrorText, recordProviderUse } from "./tokenBudget.js";
import { formatRemoteReview, loadRemoteSources } from "./remoteSources.js";

const uploadLimit = createRateLimiter({ windowMs: 10 * 60 * 1000, max: 8 });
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
const CONTEXT_RE = /context length|prompt is too long|too many tokens|maximum context|request too large|context_length/i;
const REVIEW_SLICE = 6000;
const REVIEW_RETRY_SLICE = 2500;
const ASK_TIMEOUT_MS = 18000;

function errorMeta(result) {
	const status = Number(result?.status);
	const err = result?.data?.error;
	const code = err && typeof err === "object" ? String(err.code || err.type || "") : "";
	const message = providerErrorText(result?.data, typeof result?.error === "string" ? result.error : "");
	return {
		status: Number.isFinite(status) ? status : 0,
		code: code.slice(0, 80),
		message,
	};
}

// Credit and rate-limit decisions read the provider error object only.
// A long body (a completion, or the scene echoed back) is not scanned for
// the words "billing" or "quota".
export function securityFailureKind(result) {
	const { status, code, message } = errorMeta(result);
	const short = message.length <= 400 ? message : "";
	if (status === 402 || CREDIT_CODE_RE.test(code) || (short && (CREDIT_CODE_RE.test(short) || isCreditError(short)))) return "credit";
	if (status === 403 && short && isCreditError(short)) return "credit";
	if (CONTEXT_RE.test(code) || (short && CONTEXT_RE.test(short))) return "context";
	const text = short.toLowerCase();
	if (status === 429 || /rate[_ -]?limit|too many requests|tokens per (minute|day|month)/.test(text)) return "rate_limit";
	return "";
}

function providersExhausted() {
	return { status: 503, body: { error: "Security check unavailable, try later.", code: "verify_failed" } };
}

function logReview(event, slot, reason, meta) {
	const provider = slot?.provider || "none";
	const model = slot?.model || "";
	const status = meta && meta.status != null && meta.status !== "" ? ` status=${meta.status}` : "";
	const code = meta?.code ? ` code=${String(meta.code).replace(/[^\w.-]/g, "").slice(0, 80)}` : "";
	const tail = reason ? ` reason=${reason}` : "";
	console.log(`security-review ${event} provider=${provider} model=${model}${status}${code}${tail}`);
}

function withTimeout(promise, ms) {
	return new Promise((resolve, reject) => {
		const timer = setTimeout(() => {
			const err = new Error("timeout");
			err.code = "timeout";
			reject(err);
		}, ms);
		promise.then((value) => {
			clearTimeout(timer);
			resolve(value);
		}, (err) => {
			clearTimeout(timer);
			reject(err);
		});
	});
}

function reviewPieces(codeBlocks) {
	const full = sceneSource(codeBlocks);
	if (full.length <= REVIEW_SLICE) return [full];
	const head = full.slice(0, REVIEW_SLICE);
	const tail = full.slice(-REVIEW_SLICE);
	return head === tail ? [head] : [head, tail];
}

async function askProvider(env, code, callLLM, slot) {
	let data;
	try {
		data = await withTimeout(callLLM(env, SECURITY_REVIEW_PROMPT, [{
			role: "user",
			content: `Scene code, and any code it loads, one line at a time. Return only the JSON object.\n${code}`,
		}], 1200, slot.backend, null, { securityReview: true }), ASK_TIMEOUT_MS);
	} catch (err) {
		const codeName = err?.code === "timeout" || /timeout/i.test(err?.message || "") ? "timeout" : "exception";
		return { retry: true, kind: codeName, error: codeName, status: 0, code: codeName };
	}
	const meta = errorMeta(data);
	const kind = securityFailureKind(data);
	if (data?.error || kind) {
		const exhausted = kind === "credit" || kind === "rate_limit";
		return {
			exhausted,
			retry: !exhausted,
			kind: kind || (meta.status >= 500 ? "http" : "error"),
			error: meta.code || kind || "error",
			status: meta.status,
			code: meta.code || kind || (meta.status ? `http_${meta.status}` : ""),
			usage: data?.data?.usage,
		};
	}
	const text = data?.data?.content?.[0]?.text || "";
	// Some providers return HTTP 200 whose whole body is the credit error.
	// A longer completion is a review, even if it quotes those words.
	if (text && text.length <= 400 && !parseSecurityVerdict(text) && (isCreditError(text) || CREDIT_CODE_RE.test(text))) {
		return { exhausted: true, kind: "credit", error: "credit_message", status: meta.status || 200, code: "credit_message", usage: data?.data?.usage };
	}
	if (!text) return { retry: true, kind: "empty", error: "empty", status: meta.status || 200, code: "empty" };
	return { text, usage: data?.data?.usage, status: meta.status || 200, code: "" };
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
	const remote = options.remote === false ? { files: [], notes: [] } : await loadRemoteSources(sceneSource(codeBlocks), {
		fetch: options.fetch,
		lookup: options.lookup,
	}).catch(() => ({ files: [], notes: ["A loaded file could not be fetched. This is not by itself a reason to reject."] }));
	for (const file of remote.files) {
		const scanned = scanSceneCode([{ code: file.text }]);
		if (!scanned.safe) {
			return { status: 422, body: {
				error: "This scene was rejected by the security review.",
				code: "security",
				findings: scanned.findings.map((item) => ({ ...item, reason: `Loaded from ${file.url}. ${item.reason}`.slice(0, 400) })),
			} };
		}
	}
	const remoteAppendix = formatRemoteReview(remote);
	const reviewBlocks = codeBlocks.concat(remote.files.map((file) => ({ code: file.text })));
	const pool = Array.isArray(options.pool) ? options.pool : SECURITY_REVIEW_POOL;
	const configured = pool.filter((slot) => providerHasKey(slot.provider, env));
	if (typeof callLLM !== "function" || !configured.length) return null;
	const rows = options.providerRows || await communityBudgetProviders(env).catch(() => ({}));
	const cache = options.cache || sharedExhausted;
	// Recently exhausted providers go last. A stored out-of-credits flag is
	// tried only after the others fail, so one stale flag cannot skip the pool.
	const ordered = [...configured].sort((a, b) => Number(cache.blocked(a.provider)) - Number(cache.blocked(b.provider)));
	const primary = ordered.filter((slot) => !budgetBlocks(rows?.[slot.provider]));
	const fallback = ordered.filter((slot) => budgetBlocks(rows?.[slot.provider]));
	const pieces = reviewPieces(codeBlocks);
	let passed = null;
	for (const piece of pieces) {
		const outcome = await reviewPiece(env, piece, reviewBlocks, callLLM, primary, fallback, cache, options, remoteAppendix);
		if (outcome?.blocked) return outcome.blocked;
		if (!outcome?.pass) {
			logReview("blocked", null, "all-exhausted");
			const failed = providersExhausted();
			if (options.trace && Array.isArray(options.attempts)) failed.body.attempts = options.attempts;
			return failed;
		}
		passed = outcome.pass;
	}
	return passed;
}

async function reviewPiece(env, piece, codeBlocks, callLLM, primary, fallback, cache, options, remoteAppendix) {
	const slots = primary.length ? [...primary, ...fallback] : fallback;
	const withRemote = remoteAppendix ? `${piece}\n\n${remoteAppendix}` : piece;
	for (const slot of slots) {
		let sample = withRemote;
		for (let attempt = 0; attempt < 2; attempt++) {
			const asked = await askProvider(env, sample, callLLM, slot);
			const meta = { status: asked.status || 0, code: asked.code || "" };
			const note = (reason) => {
				if (!Array.isArray(options.attempts)) return;
				options.attempts.push({ provider: slot.provider, model: slot.model, status: meta.status, code: meta.code, reason });
			};
			if (asked.exhausted) {
				cache.mark(slot.provider);
				note(asked.kind || "credit");
				logReview("skip", slot, asked.kind || "credit", meta);
				if (options.recordLedger !== false && asked.kind === "credit") {
					await recordProviderUse(env, slot.provider, { creditError: true }).catch(() => {});
				}
				break;
			}
			if (asked.text) {
				const verdict = parseSecurityVerdict(asked.text);
				if (!verdict) {
					note("no-verdict");
					logReview("skip", slot, "no-verdict", meta);
					if (attempt === 0) {
						sample = sample.slice(0, REVIEW_RETRY_SLICE);
						continue;
					}
					break;
				}
				if (options.recordLedger !== false) {
					await recordProviderUse(env, slot.provider, { usage: asked.usage, clearOutOfCredits: true }).catch(() => {});
				}
				cache.clear(slot.provider);
				note("ok");
				logReview("ok", slot, "", meta);
				const grounded = findingsBeyondRemoteLoads(groundedFindings(verdict.findings, codeBlocks));
				if (!verdict.safe && grounded.length) {
					return { blocked: { status: 422, body: { error: "This scene was rejected by the security review.", code: "security", findings: grounded, model: slot.model, provider: slot.provider } } };
				}
				return { pass: { pass: true, model: slot.model, provider: slot.provider } };
			}
			note(asked.kind || "error");
			logReview("skip", slot, asked.kind || "error", meta);
			if (attempt === 0) {
				if (asked.kind === "context") sample = sample.slice(0, REVIEW_RETRY_SLICE);
				continue;
			}
			break;
		}
	}
	return null;
}
