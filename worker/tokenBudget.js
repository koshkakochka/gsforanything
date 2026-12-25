// Provider remaining amounts. Each provider API reports a different thing:
// some send a per-window rate-limit remainder, xAI may also return an
// account credit balance, and Gemini reports neither. There is no local
// cap. API keys are never read back to the browser.

export const BUDGET_PROVIDERS = ["anthropic", "openai", "xai", "google"];

export const PROVIDER_LABELS = {
  anthropic: "Anthropic",
  openai: "OpenAI",
  xai: "xAI",
  google: "Google",
};

const LEDGER_KEY = "token-ledger:v1";
export const REMAINING_TTL_MS = 60 * 1000;

export function providerErrorText(parsed, fallback = "") {
  const err = parsed && typeof parsed === "object" && "error" in parsed ? parsed.error : parsed;
  if (typeof err === "string") return err.slice(0, 500);
  if (err && typeof err === "object") {
    const parts = [err.code, err.type, err.message].filter((part) => typeof part === "string" && part);
    if (parts.length) return parts.join(" ").slice(0, 500);
  }
  return String(fallback || "").slice(0, 500);
}

export function isCreditError(message) {
  const text = String(message || "").toLowerCase();
  return /no credits|no credits remaining|out of credits|insufficient credit|credit[_ ]balance|credit_balance_too_low|insufficient[_\s-]?quota|billing_hard_limit(?:_reached)?|spending limit|payment required|add credits|purchase more credits|used all available credits|exceeded your current quota|quota exceeded|insufficient funds|resource[_ ]exhausted|resource has been exhausted/.test(text);
}

export function usageTokens(usage) {
  if (!usage || typeof usage !== "object") return 0;
  const input = Number(usage.inputTokens ?? usage.input_tokens ?? usage.prompt_tokens);
  const output = Number(usage.outputTokens ?? usage.output_tokens ?? usage.completion_tokens);
  const a = Number.isFinite(input) && input > 0 ? input : 0;
  const b = Number.isFinite(output) && output > 0 ? output : 0;
  return Math.round(a + b);
}

export function usageFromProviderBody(parsed) {
  const meta = parsed?.usageMetadata;
  if (meta && typeof meta === "object") {
    const input = Number(meta.promptTokenCount);
    const output = (Number(meta.candidatesTokenCount) || 0) + (Number(meta.thoughtsTokenCount) || 0);
    if (!Number.isFinite(input) && !output) return null;
    return {
      inputTokens: Number.isFinite(input) && input > 0 ? input : 0,
      outputTokens: output > 0 ? output : 0,
    };
  }
  const u = parsed?.usage;
  if (!u || typeof u !== "object") return null;
  const input = Number(u.input_tokens ?? u.prompt_tokens ?? u.inputTokens);
  const output = Number(u.output_tokens ?? u.completion_tokens ?? u.outputTokens);
  if (!Number.isFinite(input) && !Number.isFinite(output)) return null;
  return {
    inputTokens: Number.isFinite(input) && input > 0 ? input : 0,
    outputTokens: Number.isFinite(output) && output > 0 ? output : 0,
  };
}

function headerValue(headers, name) {
  if (!headers) return null;
  if (typeof headers.get === "function") return headers.get(name);
  const key = Object.keys(headers).find((item) => item.toLowerCase() === name.toLowerCase());
  const value = key ? headers[key] : null;
  return Array.isArray(value) ? value[0] : value;
}

function finiteNumber(value) {
  if (value == null || value === "") return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

// Rate-limit remainders are the current window, not an account balance.
export function remainingFromHeaders(provider, headers) {
  if (provider === "anthropic") {
    const remaining = finiteNumber(headerValue(headers, "anthropic-ratelimit-tokens-remaining"));
    if (remaining == null) return null;
    return { remaining, remainingKind: "rate-limit", remainingUnit: "tokens", remainingWindow: "period" };
  }
  if (provider === "openai" || provider === "xai") {
    const remaining = finiteNumber(headerValue(headers, "x-ratelimit-remaining-tokens"));
    if (remaining == null) return null;
    return { remaining, remainingKind: "rate-limit", remainingUnit: "tokens", remainingWindow: "minute" };
  }
  return null;
}

// Official GET /v1/api-key docs list key metadata only. If a live response
// also includes remaining_balance, that is an account credit amount in USD.
export function remainingFromXaiKey(body) {
  const remaining = finiteNumber(body?.remaining_balance);
  if (remaining == null) return null;
  return { remaining, remainingKind: "account-credit", remainingUnit: "usd", remainingWindow: null };
}

function emptyRow() {
  return { used: 0 };
}

function publicRemaining(row) {
  const remaining = finiteNumber(row?.remaining);
  const checked = Number.isFinite(Number(row?.remainingCheckedAt)) && Number(row.remainingCheckedAt) > 0;
  return {
    remaining: remaining == null ? null : remaining,
    remainingKind: remaining == null ? null : (row.remainingKind || null),
    remainingUnit: remaining == null ? null : (row.remainingUnit || null),
    remainingWindow: remaining == null ? null : (row.remainingWindow || null),
    remainingChecked: checked,
  };
}

export function budgetSnapshot({ ledger } = {}) {
  const book = ledger && typeof ledger === "object" ? ledger : {};
  const providers = {};
  for (const id of BUDGET_PROVIDERS) {
    const row = book[id] && typeof book[id] === "object" ? book[id] : emptyRow();
    providers[id] = {
      label: PROVIDER_LABELS[id],
      ...publicRemaining(row),
    };
  }
  return { providers };
}

export function modelsFromBackends(backends, providers) {
  const models = {};
  for (const [id, info] of Object.entries(backends || {})) {
    const provider = info?.provider === "claude" ? "anthropic" : info?.provider === "gemini" ? "google" : info?.provider;
    const row = providers?.[provider];
    if (!row) continue;
    models[id] = {
      provider,
      label: row.label,
      remaining: row.remaining,
      remainingKind: row.remainingKind,
      remainingUnit: row.remainingUnit,
      remainingWindow: row.remainingWindow,
      remainingChecked: row.remainingChecked,
    };
  }
  return models;
}

export function applyLedgerChange(ledger, provider, { tokens = 0, resetUsed = false, remainingObservation, remainingCheckedAt } = {}) {
  const book = ledger && typeof ledger === "object" ? { ...ledger } : {};
  const prev = book[provider] && typeof book[provider] === "object" ? book[provider] : emptyRow();
  const next = {
    used: resetUsed ? 0 : (Number(prev.used) > 0 ? Math.round(Number(prev.used)) : 0),
    remaining: prev.remaining == null ? null : prev.remaining,
    remainingKind: prev.remainingKind || null,
    remainingUnit: prev.remainingUnit || null,
    remainingWindow: prev.remainingWindow || null,
    remainingObservedAt: Number.isFinite(Number(prev.remainingObservedAt)) ? Number(prev.remainingObservedAt) : null,
    remainingCheckedAt: Number.isFinite(Number(prev.remainingCheckedAt)) ? Number(prev.remainingCheckedAt) : null,
  };
  if (tokens > 0) next.used += Math.round(tokens);
  if (remainingObservation) {
    next.remaining = remainingObservation.remaining;
    next.remainingKind = remainingObservation.remainingKind || null;
    next.remainingUnit = remainingObservation.remainingUnit || null;
    next.remainingWindow = remainingObservation.remainingWindow || null;
    next.remainingObservedAt = remainingCheckedAt || Date.now();
  } else if (remainingCheckedAt && remainingObservation === null) {
    next.remaining = null;
    next.remainingKind = null;
    next.remainingUnit = null;
    next.remainingWindow = null;
  }
  if (remainingCheckedAt) next.remainingCheckedAt = remainingCheckedAt;
  book[provider] = next;
  return book;
}

async function readLedger(env) {
  if (!env?.SCENES) return {};
  try {
    const raw = await env.SCENES.get(LEDGER_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

async function writeLedger(env, book) {
  if (!env?.SCENES) return;
  await env.SCENES.put(LEDGER_KEY, JSON.stringify(book));
}

export async function recordProviderUse(env, provider, { usage, resetUsed, headers, remainingObservation } = {}) {
  if (!BUDGET_PROVIDERS.includes(provider)) return;
  const tokens = usageTokens(usage);
  const observed = remainingObservation || remainingFromHeaders(provider, headers);
  if (!tokens && !resetUsed && !observed) return;
  const now = Date.now();
  const book = applyLedgerChange(await readLedger(env), provider, {
    tokens,
    resetUsed,
    remainingObservation: observed || undefined,
    remainingCheckedAt: observed ? now : undefined,
  });
  await writeLedger(env, book);
}

function providerKey(env, provider) {
  if (provider === "anthropic") return env?.CLAUDE_API_KEY || "";
  if (provider === "openai") return env?.OPENAI_API_KEY || "";
  if (provider === "xai") return env?.XAI_API_KEY || "";
  if (provider === "google") return env?.GEMINI_API_KEY || "";
  return "";
}

function remainingFresh(row, now = Date.now(), ttl = REMAINING_TTL_MS) {
  const t = Number(row?.remainingCheckedAt);
  return Number.isFinite(t) && t > 0 && now - t < ttl;
}

async function probeProviderRemaining(env, provider, fetchImpl) {
  const key = providerKey(env, provider);
  if (!key) return { skip: true };
  const signal = AbortSignal.timeout(12000);
  if (provider === "xai") {
    const keyRes = await fetchImpl("https://api.x.ai/v1/api-key", {
      method: "GET",
      signal,
      headers: { authorization: `Bearer ${key}` },
    });
    const keyBody = await keyRes.json().catch(() => null);
    const credit = remainingFromXaiKey(keyBody);
    if (credit) return { observation: credit };
    const models = await fetchImpl("https://api.x.ai/v1/models", {
      method: "GET",
      signal,
      headers: { authorization: `Bearer ${key}` },
    });
    return { observation: remainingFromHeaders("xai", models.headers) };
  }
  if (provider === "openai") {
    const res = await fetchImpl("https://api.openai.com/v1/models", {
      method: "GET",
      signal,
      headers: { authorization: `Bearer ${key}` },
    });
    return { observation: remainingFromHeaders("openai", res.headers) };
  }
  if (provider === "anthropic") {
    const res = await fetchImpl("https://api.anthropic.com/v1/models", {
      method: "GET",
      signal,
      headers: { "x-api-key": key, "anthropic-version": "2023-06-01" },
    });
    return { observation: remainingFromHeaders("anthropic", res.headers) };
  }
  if (provider === "google") {
    await fetchImpl(`https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(key)}`, {
      method: "GET",
      signal,
    });
    return { observation: null };
  }
  return { skip: true };
}

export async function refreshProviderRemaining(env, fetchImpl = fetch) {
  if (!env?.SCENES) return;
  const ledger = await readLedger(env);
  const now = Date.now();
  const due = BUDGET_PROVIDERS.filter((id) => providerKey(env, id) && !remainingFresh(ledger[id], now));
  if (!due.length) return;
  const results = await Promise.all(due.map(async (id) => {
    try {
      return { id, ...(await probeProviderRemaining(env, id, fetchImpl) || {}) };
    } catch {
      return { id, observation: null };
    }
  }));
  let book = ledger;
  let changed = false;
  for (const result of results) {
    if (result.skip) continue;
    changed = true;
    book = applyLedgerChange(book, result.id, {
      remainingObservation: result.observation || null,
      remainingCheckedAt: now,
    });
  }
  if (changed) await writeLedger(env, book);
}

export async function publicBudget(env, _request, backends) {
  const ledger = await readLedger(env);
  const snap = budgetSnapshot({ ledger });
  const models = modelsFromBackends(backends, snap.providers);
  const used = new Set(Object.values(models).map((row) => row.provider));
  const providers = {};
  for (const [id, row] of Object.entries(snap.providers)) {
    if (used.has(id)) providers[id] = row;
  }
  return { providers, models };
}
