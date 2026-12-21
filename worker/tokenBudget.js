// Community token ledger. Providers do not publish a remaining-credit API, so
// the owner sets a token budget and each chat records the input and output
// tokens the provider actually reports. Remaining is budget minus used.
// API keys are never read or returned here.

export const BUDGET_PROVIDERS = ["anthropic", "openai", "xai", "google"];

export const PROVIDER_LABELS = {
  anthropic: "Anthropic",
  openai: "OpenAI",
  xai: "xAI",
  google: "Google",
};

// Used on dev only, and only when TOKEN_BUDGET_* is unset and the owner has
// not stored a budget. Production with no budget stays "unset".
export const DEV_TOKEN_BUDGETS = {
  anthropic: 5_000_000,
  openai: 1_000_000,
  xai: 1_000_000,
  google: 1_000_000,
};

const LEDGER_KEY = "token-ledger:v1";
// One cheap provider check is reused for a few minutes so opening the page
// does not send a request to every vendor on every refresh.
export const CREDIT_PROBE_TTL_MS = 5 * 60 * 1000;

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
  // Specific provider billing failures only. A scene or a normal answer that
  // merely says "billing" or "quota" is not an empty account.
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

function envBudget(env, provider) {
  const raw = env?.[`TOKEN_BUDGET_${provider.toUpperCase()}`];
  if (raw == null || raw === "") return null;
  const n = Number(raw);
  return Number.isFinite(n) && n >= 0 ? Math.floor(n) : null;
}

function emptyRow() {
  return { used: 0, outOfCredits: false, budgetOverride: null };
}

export function budgetSnapshot({ ledger, env, dev }) {
  const book = ledger && typeof ledger === "object" ? ledger : {};
  const providers = {};
  let total = 0;
  let anyBudget = false;
  for (const id of BUDGET_PROVIDERS) {
    const row = book[id] && typeof book[id] === "object" ? book[id] : emptyRow();
    const override = row.budgetOverride == null || row.budgetOverride === "" ? NaN : Number(row.budgetOverride);
    const fromEnv = envBudget(env, id);
    let budget = null;
    let source = "unset";
    if (Number.isFinite(override) && override >= 0) {
      budget = Math.floor(override);
      source = "owner";
    } else if (fromEnv != null) {
      budget = fromEnv;
      source = "env";
    } else if (dev && DEV_TOKEN_BUDGETS[id] != null) {
      budget = DEV_TOKEN_BUDGETS[id];
      source = "default";
    }
    const used = Number.isFinite(Number(row.used)) && Number(row.used) > 0 ? Math.round(Number(row.used)) : 0;
    const outOfCredits = !!row.outOfCredits;
    const remaining = budget == null ? null : Math.max(0, budget - used);
    const shown = outOfCredits ? 0 : remaining;
    if (shown != null) {
      total += shown;
      anyBudget = true;
    }
    providers[id] = {
      label: PROVIDER_LABELS[id],
      budget,
      used,
      remaining: shown,
      outOfCredits,
      source,
    };
  }
  return { total: anyBudget ? total : null, providers };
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
      outOfCredits: row.outOfCredits,
    };
  }
  return models;
}

export function applyLedgerChange(ledger, provider, { tokens = 0, outOfCredits = false, budgetOverride, resetUsed = false, clearOutOfCredits = false, probedAt } = {}) {
  const book = ledger && typeof ledger === "object" ? { ...ledger } : {};
  const prev = book[provider] && typeof book[provider] === "object" ? book[provider] : emptyRow();
  const next = {
    used: resetUsed ? 0 : (Number(prev.used) > 0 ? Math.round(Number(prev.used)) : 0),
    outOfCredits: !!prev.outOfCredits,
    budgetOverride: prev.budgetOverride == null ? null : prev.budgetOverride,
    probedAt: Number.isFinite(Number(prev.probedAt)) ? Number(prev.probedAt) : null,
  };
  if (tokens > 0) next.used += Math.round(tokens);
  if (outOfCredits) next.outOfCredits = true;
  if (clearOutOfCredits) next.outOfCredits = false;
  if (budgetOverride != null) next.budgetOverride = budgetOverride;
  if (probedAt != null) next.probedAt = probedAt;
  book[provider] = next;
  return book;
}

export function creditProbeFresh(row, now = Date.now(), ttl = CREDIT_PROBE_TTL_MS) {
  const t = Number(row?.probedAt);
  return Number.isFinite(t) && t > 0 && now - t < ttl;
}

/**
 * Ledger patch for one probe result. A billing error marks the provider
 * exhausted. A successful check clears that. Any other failure (a rejected
 * probe request, a timeout, a 5xx) is not evidence the account is empty, so
 * a previously stored exhausted flag is dropped instead of kept forever.
 */
export function probeLedgerPatch(result) {
  if (!result || result.skip) return null;
  if (result.exhausted) return { outOfCredits: true };
  if (result.ok) return { clearOutOfCredits: true, tokens: usageTokens(result.usage) };
  return { clearOutOfCredits: true };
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

export async function recordProviderUse(env, provider, { usage, creditError, budgetOverride, resetUsed, clearOutOfCredits } = {}) {
  if (!BUDGET_PROVIDERS.includes(provider)) return;
  const tokens = usageTokens(usage);
  const flag = creditError === true || (!!creditError && isCreditError(creditError));
  // A later successful call means the account has credits again.
  const clear = !!clearOutOfCredits || (tokens > 0 && !flag);
  if (!tokens && !flag && !clear && budgetOverride == null && !resetUsed) return;
  const book = applyLedgerChange(await readLedger(env), provider, {
    tokens,
    outOfCredits: flag,
    budgetOverride,
    resetUsed,
    clearOutOfCredits: clear,
  });
  await writeLedger(env, book);
}

// probe(provider) returns { skip }, { ok, usage }, { exhausted }, or { ok: false }.
// A fresh result is kept for CREDIT_PROBE_TTL_MS so page loads share one check.
export async function refreshCreditProbes(env, probe) {
  if (!env?.SCENES || typeof probe !== "function") return;
  const ledger = await readLedger(env);
  const now = Date.now();
  const due = BUDGET_PROVIDERS.filter((id) => !creditProbeFresh(ledger[id], now));
  if (!due.length) return;
  const results = await Promise.all(due.map(async (id) => {
    try {
      return { id, ...(await probe(id) || {}) };
    } catch {
      return { id, ok: false };
    }
  }));
  let book = ledger;
  let changed = false;
  for (const result of results) {
    const patch = probeLedgerPatch(result);
    if (!patch) continue;
    changed = true;
    book = applyLedgerChange(book, result.id, { ...patch, probedAt: now });
  }
  if (changed) await writeLedger(env, book);
}

export function isDevRequest(env, request) {
  if (env?.GS_ENV === "dev") return true;
  try {
    return new URL(request.url).hostname === "dev.gsforanything.com";
  } catch {
    return false;
  }
}

// Provider rows for callers that need to skip an exhausted account before
// they spend a request. Remaining is null when no budget is configured.
export async function communityBudgetProviders(env) {
  const ledger = await readLedger(env);
  return budgetSnapshot({ ledger, env, dev: env?.GS_ENV === "dev" }).providers;
}

export async function publicBudget(env, request, backends) {
  const ledger = await readLedger(env);
  const snap = budgetSnapshot({ ledger, env, dev: isDevRequest(env, request) });
  return { ...snap, models: modelsFromBackends(backends, snap.providers) };
}
