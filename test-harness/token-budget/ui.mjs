// Token pill and provider-row labels show API-reported usage, with no local cap.
//   node test-harness/token-budget/ui.mjs
import assert from 'node:assert/strict';
import { formatTokenCount, tokenPillView, tokenStatusText } from '../../site-source/tokenBudgetUi.js';

assert.equal(formatTokenCount(555669), '556k');
assert.equal(formatTokenCount(0), '0');

const funded = { label: 'OpenAI', used: 555669 };
assert.equal(tokenStatusText(funded), '556k used');
assert.deepEqual(tokenPillView(funded), { text: 'OpenAI: 556k used', empty: false });

const unused = { label: 'OpenAI', used: 0 };
assert.equal(tokenStatusText(unused), '0 used');
assert.deepEqual(tokenPillView(unused), { text: 'OpenAI: 0 used', empty: false });

const leftoverCap = { label: 'OpenAI', used: 1182504, remaining: 0, outOfCredits: true };
assert.equal(tokenStatusText(leftoverCap), '1.2M used');
assert.deepEqual(tokenPillView(leftoverCap), { text: 'OpenAI: 1.2M used', empty: false });
assert.equal(tokenPillView(leftoverCap).text.includes('left'), false);
assert.equal(tokenPillView(leftoverCap).text.includes('out of credits'), false);

assert.deepEqual(tokenPillView(null), { text: 'Tokens…', empty: false });

console.log('token-budget UI tests passed');
