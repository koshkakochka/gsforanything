// Token pill and provider-row labels show API-reported remaining amounts.
//   node test-harness/token-budget/ui.mjs
import assert from 'node:assert/strict';
import { formatTokenCount, formatUsd, tokenPillView, tokenStatusText } from '../../site-source/tokenBudgetUi.js';

assert.equal(formatTokenCount(555669), '556k');
assert.equal(formatTokenCount(0), '0');
assert.equal(formatUsd(12.3), '$12.30');

const minute = { label: 'OpenAI', remaining: 149984, remainingKind: 'rate-limit', remainingUnit: 'tokens', remainingWindow: 'minute', remainingChecked: true };
assert.equal(tokenStatusText(minute), '150k left/min');
assert.deepEqual(tokenPillView(minute), { text: 'OpenAI: 150k left/min', empty: false });

const windowed = { label: 'Anthropic', remaining: 80000, remainingKind: 'rate-limit', remainingUnit: 'tokens', remainingWindow: 'period', remainingChecked: true };
assert.equal(tokenStatusText(windowed), '80k left in window');
assert.deepEqual(tokenPillView(windowed), { text: 'Anthropic: 80k left in window', empty: false });

const credit = { label: 'xAI', remaining: 12.5, remainingKind: 'account-credit', remainingUnit: 'usd', remainingChecked: true };
assert.equal(tokenStatusText(credit), '$12.50 left');
assert.deepEqual(tokenPillView(credit), { text: 'xAI: $12.50 left', empty: false });

const missing = { label: 'Google', remaining: null, remainingChecked: true };
assert.equal(tokenStatusText(missing), 'not reported');
assert.deepEqual(tokenPillView(missing), { text: 'Google: not reported', empty: false });

const usedOnly = { label: 'OpenAI', used: 1182504, remaining: null, remainingChecked: true };
assert.equal(tokenStatusText(usedOnly), 'not reported');
assert.equal(tokenPillView(usedOnly).text.includes('used'), false);
assert.equal(tokenPillView(usedOnly).text.includes('out of credits'), false);

assert.deepEqual(tokenPillView(null), { text: 'Tokens…', empty: false });

console.log('token-budget UI tests passed');
