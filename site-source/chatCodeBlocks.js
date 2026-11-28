// Turns "[Executed code block N]" markers in a chat bubble into data the
// renderer can show as a collapsed dropdown. The marker string stays in the
// saved display text so older transcripts still line up. The code itself is
// stored beside the message (executedBlocks) and is never written with
// innerHTML.

export function extractVrExecBlocks(text) {
	const codeBlocks = [];
	const displayText = String(text ?? '').replace(/```vr-exec\n([\s\S]*?)```/g, (match, code) => {
		codeBlocks.push(code.trim());
		return `[Executed code block ${codeBlocks.length}]`;
	});
	return { displayText: displayText.trim(), codeBlocks };
}

/** Pull vr-exec bodies out of a stored raw reply when executedBlocks was not saved. */
export function executedBlocksFromRaw(raw) {
	if (typeof raw !== 'string' || !raw.includes('```vr-exec')) return null;
	const { codeBlocks } = extractVrExecBlocks(raw);
	return codeBlocks.length ? codeBlocks : null;
}

/**
 * Split display text into text runs and code widgets.
 * A marker with no stored block stays as text (old notes, truncated saves).
 */
export function segmentChatContent(content, executedBlocks) {
	const text = String(content ?? '');
	const blocks = Array.isArray(executedBlocks) ? executedBlocks : null;
	if (!text) return [];
	if (!blocks || !blocks.length || !text.includes('[Executed code block ')) {
		return [{ type: 'text', text }];
	}
	const parts = [];
	const re = /\[Executed code block (\d+)\]/g;
	let last = 0;
	let match;
	const pushText = (text) => {
		if (!text) return;
		const prev = parts[parts.length - 1];
		if (prev && prev.type === 'text') prev.text += text;
		else parts.push({ type: 'text', text });
	};
	while ((match = re.exec(text))) {
		pushText(text.slice(last, match.index));
		const index = Number(match[1]);
		const code = blocks[index - 1];
		if (typeof code === 'string') parts.push({ type: 'code', index, code });
		else pushText(match[0]);
		last = match.index + match[0].length;
	}
	pushText(text.slice(last));
	return parts.length ? parts : [{ type: 'text', text }];
}

function blockUi(uiState, index) {
	const cur = uiState && typeof uiState === 'object' ? uiState[index] : null;
	return { open: !!(cur && cur.open), wrap: !!(cur && cur.wrap) };
}

function setBlockUi(uiState, index, patch) {
	if (!uiState || typeof uiState !== 'object') return;
	uiState[index] = { ...blockUi(uiState, index), ...patch };
}

function codeWidget(doc, index, code, uiState) {
	const state = blockUi(uiState, index);
	const root = doc.createElement('div');
	root.className = 'gs-exec-block';
	const bar = doc.createElement('div');
	bar.className = 'gs-exec-bar';
	const btn = doc.createElement('button');
	btn.type = 'button';
	btn.className = 'gs-exec-toggle';
	btn.setAttribute('aria-expanded', state.open ? 'true' : 'false');
	const caret = doc.createElement('span');
	caret.className = 'gs-exec-caret';
	caret.setAttribute('aria-hidden', 'true');
	caret.textContent = state.open ? '▾' : '▸';
	const label = doc.createElement('span');
	label.className = 'gs-exec-label';
	label.textContent = `Code block ${index} (executed)`;
	btn.append(caret, label);
	const wrapBtn = doc.createElement('button');
	wrapBtn.type = 'button';
	wrapBtn.className = 'gs-exec-wrap';
	wrapBtn.setAttribute('aria-pressed', state.wrap ? 'true' : 'false');
	wrapBtn.title = state.wrap ? 'Unwrap code' : 'Wrap code';
	wrapBtn.textContent = 'Wrap';
	const pre = doc.createElement('pre');
	pre.className = 'gs-exec-code';
	pre.hidden = !state.open;
	pre.classList.toggle('gs-exec-wrap-on', state.wrap);
	pre.textContent = code;
	btn.addEventListener('click', (event) => {
		event.preventDefault();
		event.stopPropagation();
		const open = pre.hidden;
		pre.hidden = !open;
		btn.setAttribute('aria-expanded', open ? 'true' : 'false');
		caret.textContent = open ? '▾' : '▸';
		setBlockUi(uiState, index, { open });
	});
	wrapBtn.addEventListener('click', (event) => {
		event.preventDefault();
		event.stopPropagation();
		const wrap = !pre.classList.contains('gs-exec-wrap-on');
		pre.classList.toggle('gs-exec-wrap-on', wrap);
		wrapBtn.setAttribute('aria-pressed', wrap ? 'true' : 'false');
		wrapBtn.title = wrap ? 'Unwrap code' : 'Wrap code';
		setBlockUi(uiState, index, { wrap });
	});
	bar.append(btn, wrapBtn);
	root.append(bar, pre);
	return root;
}

/** Fill a bubble's text node. Code is assigned with textContent only.
 *  uiState is a mutable map of block index -> { open, wrap } that survives
 *  chat re-renders when the caller keeps the same object (e.g. on the message). */
export function fillChatBubbleText(textEl, content, executedBlocks, uiState) {
	const parts = segmentChatContent(content, executedBlocks);
	textEl.replaceChildren();
	const onlyText = parts.length === 1 && parts[0].type === 'text';
	if (onlyText) {
		textEl.textContent = parts[0].text;
		return;
	}
	const doc = textEl.ownerDocument;
	for (const part of parts) {
		if (part.type === 'code') textEl.appendChild(codeWidget(doc, part.index, part.code, uiState));
		else if (part.text) textEl.appendChild(doc.createTextNode(part.text));
	}
}
