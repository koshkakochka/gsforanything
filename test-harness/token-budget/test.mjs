import assert from 'node:assert/strict';
import {
  DEV_TOKEN_BUDGETS,
  applyLedgerChange,
  budgetSnapshot,
  creditProbeFresh,
  isCreditError,
  probeLedgerPatch,
  modelsFromBackends,
  providerErrorText,
  usageFromProviderBody,
  usageTokens,
} from '../../worker/tokenBudget.js';

assert.equal(isCreditError('You have no credits remaining. Add credits to continue.'), true);
assert.equal(isCreditError('Your team has either used all available credits or reached its monthly spending limit.'), true);
assert.equal(isCreditError('insufficient_quota You exceeded your current quota, please check your plan and billing details.'), true);
assert.equal(isCreditError(providerErrorText({ error: { code: 'insufficient_quota', message: 'billing' } })), true);
assert.equal(isCreditError('{"code":"permission-denied","error":"Your team has either used all available credits or reached its monthly spending limit."}'), true);
assert.equal(isCreditError('rate limit exceeded'), false);
assert.equal(isCreditError("Invalid 'max_completion_tokens': integer below minimum value."), false);
assert.equal(isCreditError('credit_balance_exhausted'), true);
assert.equal(isCreditError('You have no credits remaining. Add credits to continue using the API.'), true);
assert.equal(isCreditError('insufficient credit'), true);
assert.equal(isCreditError('billing_hard_limit_reached'), true);
assert.equal(isCreditError('credit_balance_too_low'), true);
assert.equal(isCreditError('billing'), false);
assert.equal(isCreditError('quota'), false);
assert.equal(isCreditError('the stall has a billing desk and a quota on free samples, paid with store credit'), false);
assert.deepEqual(probeLedgerPatch({ exhausted: true }), { outOfCredits: true });
assert.deepEqual(probeLedgerPatch({ ok: true, usage: { inputTokens: 3, outputTokens: 1 } }), { clearOutOfCredits: true, tokens: 4 });
assert.deepEqual(probeLedgerPatch({ ok: false, status: 400 }), { clearOutOfCredits: true });
assert.equal(probeLedgerPatch({ skip: true }), null);
const cleared = applyLedgerChange({ openai: { used: 10, outOfCredits: true, budgetOverride: null, probedAt: 1 } }, 'openai', probeLedgerPatch({ ok: false }));
assert.equal(cleared.openai.outOfCredits, false);
assert.equal(cleared.openai.used, 10);
assert.equal(creditProbeFresh({ probedAt: Date.now() - 1000 }), true);
assert.equal(creditProbeFresh({ probedAt: Date.now() - 10 * 60 * 1000 }), false);

assert.equal(usageTokens({ inputTokens: 10, outputTokens: 4 }), 14);
assert.deepEqual(usageFromProviderBody({ usage: { prompt_tokens: 3, completion_tokens: 2 } }), { inputTokens: 3, outputTokens: 2 });
assert.deepEqual(usageFromProviderBody({ usage: { input_tokens: 8, output_tokens: 1 } }), { inputTokens: 8, outputTokens: 1 });

const dev = budgetSnapshot({ ledger: {}, env: {}, dev: true });
assert.equal(dev.providers.anthropic.budget, DEV_TOKEN_BUDGETS.anthropic);
assert.equal(dev.providers.anthropic.remaining, 5_000_000);
assert.equal(dev.providers.anthropic.source, 'default');
assert.equal(dev.providers.google.budget, DEV_TOKEN_BUDGETS.google);
assert.equal(dev.total, 5_000_000 + 1_000_000 + 1_000_000 + 1_000_000);

const prod = budgetSnapshot({ ledger: {}, env: {}, dev: false });
assert.equal(prod.providers.openai.budget, null);
assert.equal(prod.providers.openai.remaining, null);
assert.equal(prod.total, null);

const envSet = budgetSnapshot({ ledger: {}, env: { TOKEN_BUDGET_OPENAI: '250000' }, dev: true });
assert.equal(envSet.providers.openai.budget, 250000);
assert.equal(envSet.providers.openai.source, 'env');

const spent = budgetSnapshot({
  ledger: { openai: { used: 1_182_504, outOfCredits: false, budgetOverride: null } },
  env: { TOKEN_BUDGET_OPENAI: '1000000' },
  dev: false,
});
assert.equal(spent.providers.openai.remaining, 0);
assert.equal(spent.providers.openai.outOfCredits, false);
assert.equal(spent.providers.openai.used, 1_182_504);

let book = applyLedgerChange({}, 'anthropic', { tokens: 1200 });
book = applyLedgerChange(book, 'openai', { outOfCredits: true });
const after = budgetSnapshot({ ledger: book, env: {}, dev: true });
assert.equal(after.providers.anthropic.used, 1200);
assert.equal(after.providers.anthropic.remaining, 5_000_000 - 1200);
assert.equal(after.providers.openai.outOfCredits, true);
assert.equal(after.providers.openai.remaining, 0);

const models = modelsFromBackends({
  claude: { provider: 'claude', label: 'Claude' },
  'openai-sol': { provider: 'openai', label: 'GPT' },
  agent: { provider: 'agent', label: 'Agent' },
  'gemini-flash': { provider: 'gemini', label: 'Gemini Flash' },
}, after.providers);
assert.equal(models.claude.remaining, 5_000_000 - 1200);
assert.equal(models['openai-sol'].outOfCredits, true);
assert.equal(models.agent, undefined);
assert.equal(models['gemini-flash'].provider, 'google');
assert.equal(models['gemini-flash'].remaining, after.providers.google.remaining);

console.log('token-budget unit tests passed');
