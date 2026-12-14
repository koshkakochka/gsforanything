import assert from 'node:assert/strict';
import {
  DEV_TOKEN_BUDGETS,
  applyLedgerChange,
  budgetSnapshot,
  isCreditError,
  modelsFromBackends,
  usageFromProviderBody,
  usageTokens,
} from '../../worker/tokenBudget.js';

assert.equal(isCreditError('You have no credits remaining. Add credits to continue.'), true);
assert.equal(isCreditError('Your team has either used all available credits or reached its monthly spending limit.'), true);
assert.equal(isCreditError('rate limit exceeded'), false);

assert.equal(usageTokens({ inputTokens: 10, outputTokens: 4 }), 14);
assert.deepEqual(usageFromProviderBody({ usage: { prompt_tokens: 3, completion_tokens: 2 } }), { inputTokens: 3, outputTokens: 2 });
assert.deepEqual(usageFromProviderBody({ usage: { input_tokens: 8, output_tokens: 1 } }), { inputTokens: 8, outputTokens: 1 });

const dev = budgetSnapshot({ ledger: {}, env: {}, dev: true });
assert.equal(dev.providers.anthropic.budget, DEV_TOKEN_BUDGETS.anthropic);
assert.equal(dev.providers.anthropic.remaining, 5_000_000);
assert.equal(dev.providers.anthropic.source, 'default');
assert.equal(dev.total, 5_000_000 + 1_000_000 + 1_000_000);

const prod = budgetSnapshot({ ledger: {}, env: {}, dev: false });
assert.equal(prod.providers.openai.budget, null);
assert.equal(prod.providers.openai.remaining, null);
assert.equal(prod.total, null);

const envSet = budgetSnapshot({ ledger: {}, env: { TOKEN_BUDGET_OPENAI: '250000' }, dev: true });
assert.equal(envSet.providers.openai.budget, 250000);
assert.equal(envSet.providers.openai.source, 'env');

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
}, after.providers);
assert.equal(models.claude.remaining, 5_000_000 - 1200);
assert.equal(models['openai-sol'].outOfCredits, true);
assert.equal(models.agent, undefined);

console.log('token-budget unit tests passed');
