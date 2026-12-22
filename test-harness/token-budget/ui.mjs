// Token pill and provider-row labels. A used-up community pool still shows
// the remaining count; only a provider out-of-credits flag says that.
//   node test-harness/token-budget/ui.mjs
import assert from 'node:assert/strict';
import { formatTokenCount, tokenPillView, tokenRowIsEmpty, tokenStatusText } from '../../site-source/tokenBudgetUi.js';

assert.equal(formatTokenCount(555669), '556k');
assert.equal(formatTokenCount(0), '0');

const funded = { label: 'OpenAI', remaining: 555669, outOfCredits: false };
assert.equal(tokenStatusText(funded), '556k left');
assert.deepEqual(tokenPillView(funded), { text: 'OpenAI: 556k left', empty: false });
assert.equal(tokenRowIsEmpty(funded), false);

const spent = { label: 'OpenAI', remaining: 0, outOfCredits: false };
assert.equal(tokenStatusText(spent), '0 left');
assert.deepEqual(tokenPillView(spent), { text: 'OpenAI: 0 left', empty: true });
assert.equal(tokenRowIsEmpty(spent), true);

const emptyAccount = { label: 'OpenAI', remaining: 0, outOfCredits: true };
assert.equal(tokenStatusText(emptyAccount), 'out of credits');
assert.deepEqual(tokenPillView(emptyAccount), { text: 'OpenAI: out of credits', empty: true });

const unset = { label: 'OpenAI', remaining: null, outOfCredits: false };
assert.equal(tokenStatusText(unset), '');
assert.deepEqual(tokenPillView(unset), { text: 'OpenAI: tokens', empty: false });

assert.deepEqual(tokenPillView(null), { text: 'Tokens…', empty: false });

console.log('token-budget UI tests passed');
