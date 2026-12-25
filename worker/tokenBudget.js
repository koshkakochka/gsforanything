// Community token ledger. Each chat records the input and output tokens
// the provider actually reports. There is no local cap: remaining credits
// come from the provider, and a billing error is surfaced when that API
// returns one. API keys are never read or returned here.

export const BUDGET_PROVIDERS = ["anthropic", "openai", "xai", "google"];

export const PROVIDER_LABELS = {
  anthropic: "Anthropic",
  openai: "OpenAI",
  xai: "xAI",
  google: "Google",
};

const LEDGER_KEY = "token-ledger:v1";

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

function emptyRow() {
  return { used: 0 };
}

export function budgetSnapshot({ ledger } = {}) {
  const book = ledger && typeof ledger === "object" ? ledger : {};
  const providers = {};
  let total = 0;
  for (const id of BUDGET_PROVIDERS) {
    const row = book[id] && typeof book[id] === "object" ? book[id] : emptyRow();
    const used = Number.isFinite(Number(row.used)) && Number(row.used) > 0 ? Math.round(Number(row.used)) : 0;
    total += used;
    providers[id] = {
      label: PROVIDER_LABELS[id],
      used,
    };
  }
  return { total, providers };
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
      used: row.used,
    };
  }
  return models;
}

export function applyLedgerChange(ledger, provider, { tokens = 0, resetUsed = false } = {}) {
  const book = ledger && typeof ledger === "object" ? { ...ledger } : {};
  const prev = book[provider] && typeof book[provider] === "object" ? book[provider] : emptyRow();
  const next = {
    used: resetUsed ? 0 : (Number(prev.used) > 0 ? Math.round(Number(prev.used)) : 0),
  };
  if (tokens > 0) next.used += Math.round(tokens);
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

export async function recordProviderUse(env, provider, { usage, resetUsed } = {}) {
  if (!BUDGET_PROVIDERS.includes(provider)) return;
  const tokens = usageTokens(usage);
  if (!tokens && !resetUsed) return;
  const book = applyLedgerChange(await readLedger(env), provider, {
    tokens,
    resetUsed,
  });
  await writeLedger(env, book);
}

export async function publicBudget(env, _request, backends) {
  const ledger = await readLedger(env);
  const snap = budgetSnapshot({ ledger });
  return { ...snap, models: modelsFromBackends(backends, snap.providers) };
}
