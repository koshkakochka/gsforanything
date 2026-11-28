// Chat code-block dropdown data. No browser and no deploy.
//   node test-harness/chat-code-blocks/test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { extractVrExecBlocks, executedBlocksFromRaw, segmentChatContent, fillChatBubbleText } from '../../site-source/chatCodeBlocks.js';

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
	assert.match(src, /pre\.hidden = !state\.open/);
	assert.match(src, /gs-exec-wrap/);
	assert.doesNotMatch(src, /\.innerHTML\s*=/);
});

test('author display:block does not override the hidden attribute', () => {
	const html = readFileSync(new URL('../../site-source/index.html', import.meta.url), 'utf8');
	assert.match(html, /\.gs-exec-code\[hidden\]\s*\{\s*display:\s*none\s*!important;\s*\}/);
	assert.match(html, /\.gs-exec-code\.gs-exec-wrap-on\s*\{[^}]*white-space:\s*pre-wrap;[^}]*overflow-wrap:\s*anywhere;/);
	assert.match(html, /html\.gs-phone \.gs-exec-toggle,\s*html\.gs-phone \.gs-exec-wrap\s*\{\s*min-height:\s*44px;\s*\}/);
});

function fakeDocument() {
	const doc = {
		createElement(tag) {
			const node = fakeElement(tag);
			node.ownerDocument = doc;
			return node;
		},
		createTextNode(text) {
			return { nodeType: 'text', textContent: String(text), children: [] };
		}
	};
	return doc;
}

function fakeElement(tag) {
	const node = {
		tag,
		className: '',
		hidden: false,
		textContent: '',
		children: [],
		attrs: {},
		listeners: {},
		ownerDocument: null
	};
	node.classList = {
		toggle(name, force) {
			const parts = new Set(node.className.split(/\s+/).filter(Boolean));
			const on = force === undefined ? !parts.has(name) : !!force;
			if (on) parts.add(name);
			else parts.delete(name);
			node.className = [...parts].join(' ');
			return on;
		},
		contains(name) {
			return node.className.split(/\s+/).includes(name);
		}
	};
	node.setAttribute = (key, value) => { node.attrs[key] = String(value); };
	node.getAttribute = (key) => (Object.prototype.hasOwnProperty.call(node.attrs, key) ? node.attrs[key] : null);
	node.append = (...kids) => { node.children.push(...kids); };
	node.appendChild = (kid) => { node.children.push(kid); return kid; };
	node.replaceChildren = (...kids) => { node.children = kids; };
	node.addEventListener = (type, fn) => { (node.listeners[type] ||= []).push(fn); };
	node.click = () => {
		const event = { preventDefault() {}, stopPropagation() {} };
		for (const fn of node.listeners.click || []) fn(event);
	};
	return node;
}

function find(node, pred) {
	if (pred(node)) return node;
	for (const child of node.children || []) {
		const hit = find(child, pred);
		if (hit) return hit;
	}
	return null;
}

test('expand and wrap survive a chat re-render', () => {
	const ui = Object.create(null);
	const host = fakeElement('div');
	host.ownerDocument = fakeDocument();
	const content = 'Hi\n[Executed code block 1]';
	const blocks = ['const longName = 1;\nconst y = 2;'];
	fillChatBubbleText(host, content, blocks, ui);
	const toggle = () => find(host, (n) => n.className === 'gs-exec-toggle' || (n.classList && n.className.split(/\s+/).includes('gs-exec-toggle')));
	const wrap = () => find(host, (n) => n.classList && n.className.split(/\s+/).includes('gs-exec-wrap'));
	const pre = () => find(host, (n) => n.tag === 'pre');
	assert.equal(pre().hidden, true);
	assert.equal(toggle().getAttribute('aria-expanded'), 'false');
	assert.equal(pre().textContent, blocks[0]);
	assert.equal(pre().classList.contains('gs-exec-wrap-on'), false);
	toggle().click();
	wrap().click();
	assert.equal(pre().hidden, false);
	assert.equal(toggle().getAttribute('aria-expanded'), 'true');
	assert.equal(wrap().getAttribute('aria-pressed'), 'true');
	assert.equal(wrap().title, 'Unwrap code');
	assert.deepEqual(ui[1], { open: true, wrap: true });

	fillChatBubbleText(host, content, blocks, ui);
	assert.equal(pre().hidden, false);
	assert.equal(toggle().getAttribute('aria-expanded'), 'true');
	assert.equal(pre().classList.contains('gs-exec-wrap-on'), true);
	assert.equal(wrap().getAttribute('aria-pressed'), 'true');
	assert.equal(pre().textContent, blocks[0]);
	wrap().click();
	assert.equal(pre().classList.contains('gs-exec-wrap-on'), false);
	assert.equal(ui[1].open, true);
	assert.equal(ui[1].wrap, false);
});
