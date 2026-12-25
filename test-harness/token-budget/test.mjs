import assert from 'node:assert/strict';
import {
  applyLedgerChange,
  budgetSnapshot,
  isCreditError,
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

assert.equal(usageTokens({ inputTokens: 10, outputTokens: 4 }), 14);
assert.deepEqual(usageFromProviderBody({ usage: { prompt_tokens: 3, completion_tokens: 2 } }), { inputTokens: 3, outputTokens: 2 });
assert.deepEqual(usageFromProviderBody({ usage: { input_tokens: 8, output_tokens: 1 } }), { inputTokens: 8, outputTokens: 1 });

const empty = budgetSnapshot({ ledger: {} });
assert.equal(empty.providers.anthropic.used, 0);
assert.equal(empty.providers.openai.used, 0);
assert.equal(empty.providers.anthropic.budget, undefined);
assert.equal(empty.providers.openai.remaining, undefined);
assert.equal(empty.providers.openai.outOfCredits, undefined);
assert.equal(empty.total, 0);

const spent = budgetSnapshot({
  ledger: { openai: { used: 1_182_504, outOfCredits: true, budgetOverride: 1000000 } },
});
assert.equal(spent.providers.openai.used, 1_182_504);
assert.equal(spent.providers.openai.remaining, undefined);
assert.equal(spent.providers.openai.outOfCredits, undefined);
assert.equal(spent.total, 1_182_504);

let book = applyLedgerChange({}, 'anthropic', { tokens: 1200 });
book = applyLedgerChange(book, 'openai', { tokens: 40 });
const after = budgetSnapshot({ ledger: book });
assert.equal(after.providers.anthropic.used, 1200);
assert.equal(after.providers.openai.used, 40);
assert.equal(after.total, 1240);

const reset = applyLedgerChange(book, 'openai', { resetUsed: true });
assert.equal(budgetSnapshot({ ledger: reset }).providers.openai.used, 0);
assert.equal(budgetSnapshot({ ledger: reset }).providers.anthropic.used, 1200);

const models = modelsFromBackends({
  claude: { provider: 'claude', label: 'Claude' },
  'openai-sol': { provider: 'openai', label: 'GPT' },
  agent: { provider: 'agent', label: 'Agent' },
  'gemini-flash': { provider: 'gemini', label: 'Gemini Flash' },
}, after.providers);
assert.equal(models.claude.used, 1200);
assert.equal(models['openai-sol'].used, 40);
assert.equal(models.claude.remaining, undefined);
assert.equal(models.agent, undefined);
assert.equal(models['gemini-flash'].provider, 'google');
assert.equal(models['gemini-flash'].used, 0);

console.log('token-budget unit tests passed');
