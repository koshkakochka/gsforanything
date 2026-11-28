// Chat code-block dropdown data. No browser and no deploy.
//   node test-harness/chat-code-blocks/test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { extractVrExecBlocks, executedBlocksFromRaw, segmentChatContent } from '../../site-source/chatCodeBlocks.js';

const hostile = 'const s = "<script>alert(1)</script>";\nscene.add(box);';

test('extract keeps the placeholder and the code that will run', () => {
	const raw = `A box.\n\`\`\`vr-exec\n${hostile}\n\`\`\`\nDone.\n\`\`\`vr-exec\nconst n = 2;\n\`\`\``;
	const { displayText, codeBlocks } = extractVrExecBlocks(raw);
	assert.equal(displayText, 'A box.\n[Executed code block 1]\nDone.\n[Executed code block 2]');
	assert.equal(codeBlocks[0], hostile);
	assert.equal(codeBlocks[1], 'const n = 2;');
	assert.deepEqual(executedBlocksFromRaw(raw), codeBlocks);
});

test('segments place each stored block inline and leave unknown markers as text', () => {
	const content = 'Hi\n[Executed code block 1]\nThen [Executed code block 2]\n[Executed code block 9]';
	const parts = segmentChatContent(content, ['one\n  two', 'three']);
	assert.deepEqual(parts, [
		{ type: 'text', text: 'Hi\n' },
		{ type: 'code', index: 1, code: 'one\n  two' },
		{ type: 'text', text: '\nThen ' },
		{ type: 'code', index: 2, code: 'three' },
		{ type: 'text', text: '\n[Executed code block 9]' }
	]);
});

test('a message with no stored code stays a single text run', () => {
	assert.deepEqual(segmentChatContent('[Executed code block 1]', null), [
		{ type: 'text', text: '[Executed code block 1]' }
	]);
	assert.deepEqual(segmentChatContent('hello', []), [
		{ type: 'text', text: 'hello' }
	]);
});

test('the widget assigns code with textContent, not innerHTML', () => {
	const src = readFileSync(new URL('../../site-source/chatCodeBlocks.js', import.meta.url), 'utf8');
	assert.match(src, /pre\.textContent = code/);
	assert.match(src, /pre\.hidden = true/);
	assert.match(src, /aria-expanded', 'false'/);
	assert.doesNotMatch(src, /\.innerHTML\s*=/);
});
