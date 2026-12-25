import assert from 'node:assert/strict';
import {
  applyLedgerChange,
  budgetSnapshot,
  isCreditError,
  modelsFromBackends,
  providerErrorText,
  publicBudget,
  remainingFromHeaders,
  remainingFromXaiKey,
  usageFromProviderBody,
  usageTokens,
} from '../../worker/tokenBudget.js';

assert.equal(isCreditError('You have no credits remaining. Add credits to continue.'), true);
assert.equal(isCreditError('insufficient_quota You exceeded your current quota, please check your plan and billing details.'), true);
assert.equal(isCreditError(providerErrorText({ error: { code: 'insufficient_quota', message: 'billing' } })), true);
assert.equal(isCreditError('rate limit exceeded'), false);
assert.equal(isCreditError('billing'), false);
assert.equal(isCreditError('quota'), false);

assert.equal(usageTokens({ inputTokens: 10, outputTokens: 4 }), 14);
assert.deepEqual(usageFromProviderBody({ usage: { prompt_tokens: 3, completion_tokens: 2 } }), { inputTokens: 3, outputTokens: 2 });

assert.deepEqual(remainingFromHeaders('openai', { 'x-ratelimit-remaining-tokens': '149984' }), {
  remaining: 149984, remainingKind: 'rate-limit', remainingUnit: 'tokens', remainingWindow: 'minute',
});
assert.deepEqual(remainingFromHeaders('anthropic', { 'anthropic-ratelimit-tokens-remaining': '80000' }), {
  remaining: 80000, remainingKind: 'rate-limit', remainingUnit: 'tokens', remainingWindow: 'period',
});
assert.equal(remainingFromHeaders('google', { 'x-ratelimit-remaining-tokens': '10' }), null);
assert.equal(remainingFromHeaders('openai', {}), null);
assert.deepEqual(remainingFromXaiKey({ remaining_balance: 12.5 }), {
  remaining: 12.5, remainingKind: 'account-credit', remainingUnit: 'usd', remainingWindow: null,
});
assert.equal(remainingFromXaiKey({ name: 'My API Key' }), null);

const empty = budgetSnapshot({ ledger: {} });
assert.equal(empty.providers.openai.remaining, null);
assert.equal(empty.providers.openai.remainingChecked, false);
assert.equal(empty.providers.openai.used, undefined);
assert.equal(empty.providers.anthropic.budget, undefined);

const checked = budgetSnapshot({
  ledger: {
    openai: { remaining: 149984, remainingKind: 'rate-limit', remainingUnit: 'tokens', remainingWindow: 'minute', remainingCheckedAt: 1 },
    google: { remainingCheckedAt: 1 },
    xai: { remaining: 12.5, remainingKind: 'account-credit', remainingUnit: 'usd', remainingCheckedAt: 1 },
  },
});
assert.equal(checked.providers.openai.remaining, 149984);
assert.equal(checked.providers.openai.remainingWindow, 'minute');
assert.equal(checked.providers.google.remaining, null);
assert.equal(checked.providers.google.remainingChecked, true);
assert.equal(checked.providers.xai.remainingUnit, 'usd');

let book = applyLedgerChange({}, 'openai', {
  remainingObservation: remainingFromHeaders('openai', { 'x-ratelimit-remaining-tokens': '1000' }),
  remainingCheckedAt: 10,
});
book = applyLedgerChange(book, 'openai', { tokens: 40 });
assert.equal(book.openai.used, 40);
assert.equal(book.openai.remaining, 1000);

const cleared = applyLedgerChange(book, 'google', { remainingObservation: null, remainingCheckedAt: 11 });
assert.equal(budgetSnapshot({ ledger: cleared }).providers.google.remaining, null);
assert.equal(budgetSnapshot({ ledger: cleared }).providers.google.remainingChecked, true);

const models = modelsFromBackends({
  claude: { provider: 'claude', label: 'Claude' },
  'openai-sol': { provider: 'openai', label: 'GPT' },
  agent: { provider: 'agent', label: 'Agent' },
  'gemini-flash': { provider: 'gemini', label: 'Gemini Flash' },
}, checked.providers);
assert.equal(models['openai-sol'].remaining, 149984);
assert.equal(models.claude.remaining, null);
assert.equal(models.agent, undefined);
assert.equal(models['gemini-flash'].provider, 'google');
assert.equal(models['gemini-flash'].remainingChecked, true);

const exposed = await publicBudget({
  SCENES: {
    get: async () => JSON.stringify({
      openai: { remaining: 149984, remainingKind: 'rate-limit', remainingUnit: 'tokens', remainingWindow: 'minute', remainingCheckedAt: 1 },
      anthropic: { remaining: 80000, remainingCheckedAt: 1 },
    }),
    put: async () => {},
  },
}, null, {
  'openai-sol': { provider: 'openai', label: 'GPT6.1 Sol' },
  agent: { provider: 'agent', label: 'Agent' },
});
assert.deepEqual(Object.keys(exposed.providers), ['openai']);
assert.equal(exposed.models['openai-sol'].remaining, 149984);
assert.equal(exposed.providers.anthropic, undefined);

console.log('token-budget unit tests passed');
