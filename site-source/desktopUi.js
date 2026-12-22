// Desktop viewport UI layer.
//
// The WebGL canvas is position:fixed over the page (#app > canvas, z-index
// auto). #desktop-chat sits above it at z-index 1000 and is display:none while
// minimized, so anything parented to the chat disappears with it. Scene UI
// mounts here instead: a full-viewport root above the canvas and below the
// chat, pointer-events none so empty space still orbits the view, pointer-events
// auto on widgets. Widgets are owned by the vr-exec block that created them
// and removed on hot reload, Full reset, and Clear scene.
//
// Page code: window.core.ui. vr-exec blocks also get gs.ui (the same API,
// bound to that block).

import {
	chatBlockerRect,
	fitThumbsticks,
	thumbstickLabelRoom,
	thumbstickMargin,
	viewSize,
} from './thumbstickLayout.js';

const ROOT_ID = 'gs-desktop-ui';
const STYLE_ID = 'gs-desktop-ui-style';
// Below #desktop-chat (1000) and the on-screen sticks (990), above the canvas.
const ROOT_Z = 980;

const STYLE = `
#${ROOT_ID} {
	position: fixed;
	inset: 0;
	z-index: ${ROOT_Z};
	pointer-events: none;
	/* No transform, filter, opacity, or will-change: those would make this the
	   containing block for position:fixed children and trap them. */
}
#${ROOT_ID} .gs-ui-widget { pointer-events: auto; }
#${ROOT_ID} .gs-ui-hud,
#${ROOT_ID} .gs-ui-panel {
	position: absolute;
	box-sizing: border-box;
	color: #f4f7fb;
	font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
}
#${ROOT_ID} .gs-ui-hud {
	display: flex;
	flex-wrap: wrap;
	gap: 14px;
	align-items: center;
	max-width: min(640px, calc(100vw - 24px));
	padding: 8px 14px;
	border-radius: 999px;
	background: rgba(10, 14, 20, 0.84);
	border: 1px solid rgba(255, 255, 255, 0.2);
	box-shadow: 0 8px 24px rgba(0, 0, 0, 0.35);
	font-size: 13px;
}
#${ROOT_ID} .gs-ui-hud-title { font-weight: 700; }
#${ROOT_ID} .gs-ui-stat { display: inline-flex; gap: 6px; align-items: baseline; }
#${ROOT_ID} .gs-ui-stat-label {
	color: rgba(255, 255, 255, 0.66);
	font-size: 11px;
	font-weight: 700;
	letter-spacing: 0.04em;
	text-transform: uppercase;
}
#${ROOT_ID} .gs-ui-stat-value { font-variant-numeric: tabular-nums; font-weight: 700; }
#${ROOT_ID} .gs-ui-panel {
	width: min(280px, calc(100vw - 32px));
	padding: 12px;
	border-radius: 14px;
	background: rgba(12, 16, 24, 0.92);
	border: 1px solid rgba(255, 255, 255, 0.18);
	box-shadow: 0 12px 32px rgba(0, 0, 0, 0.4);
}
#${ROOT_ID} .gs-ui-panel-title { font-weight: 700; margin-bottom: 6px; }
#${ROOT_ID} .gs-ui-panel-body { font-size: 13px; line-height: 1.4; color: rgba(244, 247, 251, 0.9); }
#${ROOT_ID} .gs-ui-panel-actions { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 10px; }
#${ROOT_ID} .gs-ui-btn {
	appearance: none;
	border: 1px solid rgba(255, 255, 255, 0.3);
	background: rgba(255, 255, 255, 0.08);
	color: #fff;
	border-radius: 9px;
	padding: 7px 12px;
	font: 600 13px/1.2 -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
	cursor: pointer;
}
#${ROOT_ID} .gs-ui-btn:hover { background: rgba(255, 255, 255, 0.16); }
#${ROOT_ID} .gs-ui-btn-primary { background: #3b5bdb; border-color: #91a7ff; }
#${ROOT_ID} .gs-ui-btn-danger { background: #c92a2a; border-color: #ffc9c9; }
#${ROOT_ID} .gs-ui-toasts {
	position: absolute;
	top: 64px;
	left: 50%;
	transform: translateX(-50%);
	display: flex;
	flex-direction: column;
	gap: 8px;
	width: min(420px, calc(100vw - 32px));
	pointer-events: none;
	z-index: 3;
}
#${ROOT_ID} .gs-ui-toast {
	position: relative;
	display: flex;
	align-items: center;
	gap: 10px;
	box-sizing: border-box;
	padding: 10px 12px;
	border-radius: 12px;
	background: rgba(12, 16, 24, 0.94);
	border: 1px solid rgba(255, 255, 255, 0.18);
	color: #f4f7fb;
	font: 600 13px/1.35 -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
	pointer-events: auto;
	box-shadow: 0 8px 24px rgba(0, 0, 0, 0.35);
}
#${ROOT_ID} .gs-ui-toast-success { border-color: #8ce99a; }
#${ROOT_ID} .gs-ui-toast-warn { border-color: #ffe066; }
#${ROOT_ID} .gs-ui-toast-text { flex: 1; }
#${ROOT_ID} .gs-ui-toast-x {
	appearance: none;
	border: 0;
	background: transparent;
	color: #fff;
	font-size: 16px;
	cursor: pointer;
	padding: 0 2px;
}
#${ROOT_ID} [data-pos="top"] { top: 12px; left: 50%; transform: translateX(-50%); }
#${ROOT_ID} [data-pos="top-left"] { top: 12px; left: 16px; }
#${ROOT_ID} [data-pos="top-right"] { top: 12px; right: 16px; }
#${ROOT_ID} [data-pos="bottom"] { bottom: 16px; left: 50%; transform: translateX(-50%); }
#${ROOT_ID} [data-pos="bottom-left"] { bottom: 16px; left: 16px; }
#${ROOT_ID} [data-pos="bottom-right"] { bottom: 16px; right: 16px; }
#${ROOT_ID} .gs-ui-dialogue {
	position: absolute;
	width: min(400px, calc(100vw - 36px));
	box-sizing: border-box;
	padding: 14px 14px 12px;
	border-radius: 16px;
	background: linear-gradient(180deg, rgba(42, 30, 18, 0.96), rgba(18, 12, 8, 0.96));
	border: 1px solid #e6c98a;
	box-shadow: 0 16px 40px rgba(0, 0, 0, 0.45);
	color: #f6efe2;
	font-family: Georgia, "Iowan Old Style", Palatino, serif;
	z-index: 4;
}
#${ROOT_ID} .gs-ui-dialogue-dock { right: 20px; top: 50%; transform: translateY(-50%); }
#${ROOT_ID} .gs-ui-dlg-head { display: flex; align-items: center; gap: 10px; margin-bottom: 8px; }
#${ROOT_ID} .gs-ui-portrait {
	width: 48px; height: 48px; flex: 0 0 auto;
	border-radius: 50%;
	display: flex; align-items: center; justify-content: center;
	background: #3a2a18; color: #e6c98a;
	border: 1px solid #e6c98a;
	font-weight: 700; font-size: 16px; overflow: hidden;
}
#${ROOT_ID} .gs-ui-portrait img { width: 100%; height: 100%; object-fit: cover; }
#${ROOT_ID} .gs-ui-dlg-who { flex: 1; min-width: 0; }
#${ROOT_ID} .gs-ui-speaker { font-size: 18px; font-weight: 700; color: #f3d48a; }
#${ROOT_ID} .gs-ui-tag {
	display: inline-block; margin-top: 2px;
	padding: 1px 7px; border-radius: 999px;
	background: rgba(230, 201, 138, 0.16);
	color: #f6efe2; font: 700 10px/1.4 -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
	letter-spacing: 0.06em; text-transform: uppercase;
}
#${ROOT_ID} .gs-ui-dlg-x {
	appearance: none; border: 0; background: transparent;
	color: #f6efe2; font-size: 20px; cursor: pointer; padding: 0 4px;
}
#${ROOT_ID} .gs-ui-dlg-text {
	min-height: 3.2em; font-size: 15px; line-height: 1.45; font-family: Georgia, Palatino, serif;
}
#${ROOT_ID} .gs-ui-dlg-choices { display: flex; flex-direction: column; gap: 6px; margin-top: 10px; }
#${ROOT_ID} .gs-ui-choice, #${ROOT_ID} .gs-ui-continue {
	appearance: none; width: 100%; text-align: left;
	border: 1px solid rgba(230, 201, 138, 0.55);
	background: rgba(0, 0, 0, 0.28); color: #f6efe2;
	border-radius: 10px; padding: 8px 10px; cursor: pointer;
	font: 600 14px/1.3 Georgia, Palatino, serif;
}
#${ROOT_ID} .gs-ui-choice:hover, #${ROOT_ID} .gs-ui-continue:hover { background: rgba(230, 201, 138, 0.16); }
#${ROOT_ID} .gs-ui-continue { margin-top: 10px; text-align: center; }
#${ROOT_ID} .gs-ui-thumbstick {
	position: absolute;
	width: var(--gs-ui-stick-size, 384px);
	height: var(--gs-ui-stick-size, 384px);
	border-radius: 50%;
	box-sizing: border-box;
	border: max(1.5px, calc(var(--gs-ui-stick-size, 384px) / 64)) solid rgba(255, 255, 255, 0.7);
	background: rgba(0, 0, 0, 0.28);
	touch-action: none;
	user-select: none;
	-webkit-user-select: none;
	-webkit-tap-highlight-color: transparent;
	cursor: grab;
}
#${ROOT_ID} .gs-ui-thumbstick.active { background: rgba(79, 70, 229, 0.55); cursor: grabbing; }
#${ROOT_ID} .gs-ui-thumbstick-knob {
	position: absolute; left: 50%; top: 50%;
	width: 34%; height: 34%; margin: -17% 0 0 -17%;
	border-radius: 50%; background: rgba(255, 255, 255, 0.88);
	pointer-events: none;
	box-shadow: 0 0 0 1px rgba(0, 0, 0, 0.18);
}
#${ROOT_ID} .gs-ui-thumbstick-label {
	position: absolute; left: 0; right: 0; top: 100%; margin-top: 4px; text-align: center;
	font: 600 var(--gs-ui-stick-label, 40px)/1 -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
	letter-spacing: 0.04em; color: rgba(255, 255, 255, 0.7);
	pointer-events: none; text-shadow: 0 1px 2px rgba(0, 0, 0, 0.6);
}
`;

function isAppChrome(el) {
	if (!(el instanceof Element)) return true;
	if (el.dataset && (el.dataset.gsChrome === '1' || el.dataset.gsSystem === '1')) return true;
	const id = el.id || '';
	if (id === ROOT_ID) return true;
	// App chrome uses these id prefixes. Scene widgets live inside the root.
	if (/^(gs-|dchat-|desktop-|XRButton|mobile-xr|overlay-root|app$|status$|ui-toggle|chat-|export-|share-|rename-|scene-file|cardboard|ar-camera)/.test(id)) return true;
	const tag = el.tagName;
	if (tag === 'SCRIPT' || tag === 'STYLE' || tag === 'LINK' || tag === 'CANVAS' || tag === 'IFRAME' || tag === 'META' || tag === 'TITLE') return true;
	if (el.classList.contains('gs-modal-root') || el.classList.contains('gs-p5-host') || el.classList.contains('html-in-canvas-source') || el.classList.contains('gs-html-in-canvas-host')) return true;
	if (tag === 'A' && el.hasAttribute('download')) return true;
	if (tag === 'INPUT' && (el.getAttribute('type') || '').toLowerCase() === 'file') return true;
	if (tag === 'TEXTAREA' && el.hasAttribute('readonly') && !id) return true;
	return false;
}

function coversViewport(el) {
	const s = el.style;
	if (s.pointerEvents === 'none') return true;
	if (s.inset === '0' || s.inset === '0px') return true;
	if ((s.width === '100%' || s.width === '100vw') && (s.height === '100%' || s.height === '100vh' || s.height === '100dvh')) return true;
	return false;
}

let singleton = null;

export function createDesktopUi(doc = document) {
	if (singleton && singleton.ownerDocument === doc) return singleton.api;
	const widgets = new Set();
	const captureStack = [];

	if (!doc.getElementById(STYLE_ID)) {
		const style = doc.createElement('style');
		style.id = STYLE_ID;
		style.textContent = STYLE;
		(doc.head || doc.documentElement).appendChild(style);
	}

	let root = doc.getElementById(ROOT_ID);
	if (!root) {
		root = doc.createElement('div');
		root.id = ROOT_ID;
		root.dataset.gsChrome = '1';
		root.setAttribute('data-gs-ui-root', '');
		root.setAttribute('aria-label', 'Scene UI');
		(doc.body || doc.documentElement).appendChild(root);
	}

	function currentRt() {
		return captureStack.length ? captureStack[captureStack.length - 1] : null;
	}

	function kill(widget) {
		if (!widget || widget._dead) return;
		widget._dead = true;
		widgets.delete(widget);
		const list = widget._rt && widget._rt.widgets;
		if (list) {
			const i = list.indexOf(widget);
			if (i >= 0) list.splice(i, 1);
		}
		try { widget._cancel?.(); } catch { /* ignore */ }
		try { widget.el?.remove(); } catch { /* ignore */ }
	}

	function own(el, rt = currentRt()) {
		const widget = {
			el,
			remove() { kill(widget); }
		};
		widget._rt = rt || null;
		widgets.add(widget);
		if (rt) {
			if (!rt.widgets) rt.widgets = [];
			rt.widgets.push(widget);
		}
		el.dataset.gsUiOwned = '1';
		return widget;
	}

	function mount(content, opts = {}) {
		let el;
		if (content instanceof Element) {
			el = content;
		} else if (typeof content === 'string' && content.trim().startsWith('<')) {
			const wrap = doc.createElement('div');
			wrap.innerHTML = content.trim();
			el = wrap.childElementCount === 1 ? wrap.firstElementChild : wrap;
		} else {
			el = doc.createElement('div');
			if (content != null && content !== '') el.textContent = String(content);
		}
		if (opts.id) {
			for (const w of [...widgets]) {
				if (w.el && w.el.id === opts.id) kill(w);
			}
			el.id = opts.id;
		}
		if (opts.className) {
			for (const c of String(opts.className).split(/\s+/)) if (c) el.classList.add(c);
		}
		if (opts.style) el.style.cssText += (el.style.cssText ? ';' : '') + opts.style;
		if (!coversViewport(el)) {
			el.classList.add('gs-ui-widget');
			if (!el.style.pointerEvents) el.style.pointerEvents = 'auto';
		}
		root.appendChild(el);
		return own(el);
	}

	function keepClicks(el) {
		el.addEventListener('pointerdown', (e) => e.stopPropagation());
	}

	function hud(opts = {}) {
		const el = doc.createElement('div');
		el.className = 'gs-ui-hud';
		el.dataset.pos = opts.position || 'top';
		if (opts.title) {
			const title = doc.createElement('span');
			title.className = 'gs-ui-hud-title';
			title.textContent = String(opts.title);
			el.appendChild(title);
		}
		const cells = new Map();
		function setItem(item) {
			const id = String(item.id || item.label || 'stat');
			let cell = cells.get(id);
			if (!cell) {
				cell = doc.createElement('span');
				cell.className = 'gs-ui-stat';
				cell.dataset.stat = id;
				const lab = doc.createElement('span');
				lab.className = 'gs-ui-stat-label';
				const val = doc.createElement('span');
				val.className = 'gs-ui-stat-value';
				cell.append(lab, val);
				el.appendChild(cell);
				cells.set(id, cell);
			}
			if (item.label != null) cell.querySelector('.gs-ui-stat-label').textContent = String(item.label);
			cell.querySelector('.gs-ui-stat-value').textContent = item.value == null ? '' : String(item.value);
		}
		for (const item of opts.items || []) setItem(item);
		keepClicks(el);
		const widget = mount(el, { id: opts.id });
		widget.set = (id, value) => {
			const cell = cells.get(String(id));
			if (!cell) setItem({ id, label: id, value });
			else cell.querySelector('.gs-ui-stat-value').textContent = value == null ? '' : String(value);
			return widget;
		};
		widget.update = (patch = {}) => {
			if (patch.title != null) {
				let title = el.querySelector('.gs-ui-hud-title');
				if (!title) {
					title = doc.createElement('span');
					title.className = 'gs-ui-hud-title';
					el.prepend(title);
				}
				title.textContent = String(patch.title);
			}
			if (patch.position) el.dataset.pos = patch.position;
			for (const item of patch.items || []) setItem(item);
			return widget;
		};
		return widget;
	}

	function panel(opts = {}) {
		const el = doc.createElement('div');
		el.className = 'gs-ui-panel';
		el.dataset.pos = opts.position || 'top-right';
		if (opts.title) {
			const title = doc.createElement('div');
			title.className = 'gs-ui-panel-title';
			title.textContent = String(opts.title);
			el.appendChild(title);
		}
		const body = doc.createElement('div');
		body.className = 'gs-ui-panel-body';
		if (opts.html != null) body.innerHTML = String(opts.html);
		else if (opts.text != null || opts.body != null) body.textContent = String(opts.text ?? opts.body);
		el.appendChild(body);
		const actions = doc.createElement('div');
		actions.className = 'gs-ui-panel-actions';
		const buttons = new Map();
		for (const b of opts.buttons || []) {
			const btn = doc.createElement('button');
			btn.type = 'button';
			btn.className = 'gs-ui-btn' + (b.variant ? ' gs-ui-btn-' + b.variant : '');
			if (b.id) btn.dataset.action = b.id;
			btn.textContent = b.label == null ? 'OK' : String(b.label);
			btn.addEventListener('click', (e) => {
				e.stopPropagation();
				if (typeof b.onClick === 'function') b.onClick(e);
			});
			keepClicks(btn);
			actions.appendChild(btn);
			if (b.id) buttons.set(b.id, btn);
		}
		if (actions.childElementCount) el.appendChild(actions);
		keepClicks(el);
		const widget = mount(el, { id: opts.id });
		widget.setText = (text) => {
			body.textContent = text == null ? '' : String(text);
			return widget;
		};
		widget.button = (id) => buttons.get(id) || null;
		return widget;
	}

	const stickWidgets = new Set();

	function placeThumbsticks() {
		if (!stickWidgets.size) return;
		const { w: vw, h: vh } = viewSize(doc.defaultView || window);
		const margin = thumbstickMargin(vw, vh);
		const chat = chatBlockerRect(doc);
		const sides = [...stickWidgets].map((w) => w.side);
		const fitted = fitThumbsticks({
			sides: sides.length ? sides : ['left'],
			vw, vh, margin,
			bottom: margin + thumbstickLabelRoom(Math.min(vw, vh) < 520 ? 352 : 384),
			blockers: chat ? [chat] : [],
		});
		const size = fitted.size;
		for (const widget of stickWidgets) {
			const box = fitted.boxes[widget.side] || fitted.boxes.left || fitted.boxes.right;
			if (!box) continue;
			widget.el.style.setProperty('--gs-ui-stick-size', `${size}px`);
			widget.el.style.setProperty('--gs-ui-stick-label', `${Math.max(10, Math.round(size * 10 / 96))}px`);
			widget.el.style.width = `${size}px`;
			widget.el.style.height = `${size}px`;
			widget.el.style.left = `${Math.round(box.left)}px`;
			widget.el.style.top = `${Math.round(box.top)}px`;
			widget.el.style.right = '';
			widget.el.style.bottom = '';
		}
	}

	function thumbstick(opts = {}) {
		const side = opts.side === 'right' || opts.position === 'bottom-right' ? 'right' : 'left';
		const el = doc.createElement('div');
		el.className = 'gs-ui-thumbstick';
		el.dataset.side = side;
		el.setAttribute('role', 'application');
		el.setAttribute('aria-label', opts.label || (side === 'right' ? 'Look thumbstick' : 'Move thumbstick'));
		const knob = doc.createElement('div');
		knob.className = 'gs-ui-thumbstick-knob';
		el.appendChild(knob);
		if (opts.label) {
			const lab = doc.createElement('div');
			lab.className = 'gs-ui-thumbstick-label';
			lab.textContent = String(opts.label);
			el.appendChild(lab);
		}
		keepClicks(el);
		const widget = mount(el, { id: opts.id });
		widget.side = side;
		widget._axes = { x: 0, y: 0 };
		let pointerId = null;
		const setKnob = () => {
			const r = Math.max(1, el.getBoundingClientRect().width / 2 * 0.66);
			knob.style.transform = `translate(${widget._axes.x * r}px, ${widget._axes.y * r}px)`;
		};
		const emit = () => {
			if (typeof opts.onChange === 'function') opts.onChange({ ...widget._axes });
		};
		const update = (e) => {
			const b = el.getBoundingClientRect();
			const cx = b.left + b.width / 2, cy = b.top + b.height / 2;
			const r = Math.max(1, b.width / 2 - b.width * 0.17);
			let dx = (e.clientX - cx) / r, dy = (e.clientY - cy) / r;
			const m = Math.hypot(dx, dy);
			if (m > 1) { dx /= m; dy /= m; }
			widget._axes.x = dx;
			widget._axes.y = dy;
			setKnob();
			emit();
		};
		const release = (e) => {
			if (pointerId === null || (e && e.pointerId !== pointerId)) return;
			try { el.releasePointerCapture(pointerId); } catch { /* ignore */ }
			pointerId = null;
			widget._axes.x = 0;
			widget._axes.y = 0;
			setKnob();
			el.classList.remove('active');
			emit();
		};
		const wake = () => { try { doc.defaultView?.gsRequestFrames?.(1500); } catch { /* loop not ready */ } };
		el.addEventListener('pointerdown', (e) => {
			if (pointerId !== null) return;
			e.preventDefault();
			e.stopPropagation();
			wake();
			pointerId = e.pointerId;
			try { el.setPointerCapture(e.pointerId); } catch { /* ignore */ }
			el.classList.add('active');
			update(e);
		});
		el.addEventListener('pointermove', (e) => { if (e.pointerId === pointerId) { e.preventDefault(); wake(); update(e); } });
		el.addEventListener('pointerup', release);
		el.addEventListener('pointercancel', release);
		el.addEventListener('lostpointercapture', release);
		widget.value = () => ({ ...widget._axes });
		const prevRemove = widget.remove.bind(widget);
		widget.remove = () => {
			stickWidgets.delete(widget);
			prevRemove();
			placeThumbsticks();
		};
		widget._cancel = () => { stickWidgets.delete(widget); };
		stickWidgets.add(widget);
		placeThumbsticks();
		return widget;
	}

	function toastStack() {
		let stack = root.querySelector(':scope > .gs-ui-toasts');
		if (!stack) {
			stack = doc.createElement('div');
			stack.className = 'gs-ui-toasts';
			stack.dataset.gsChrome = '1';
			root.appendChild(stack);
		}
		return stack;
	}

	function toast(opts = {}) {
		const o = typeof opts === 'string' ? { text: opts } : (opts || {});
		if (o.id) {
			for (const w of [...widgets]) {
				if (w.el && w.el.id === o.id) kill(w);
			}
		}
		const el = doc.createElement('div');
		el.className = 'gs-ui-toast gs-ui-widget gs-ui-toast-' + (o.kind || 'info');
		el.setAttribute('role', 'status');
		if (o.id) el.id = o.id;
		el.style.pointerEvents = 'auto';
		const text = doc.createElement('span');
		text.className = 'gs-ui-toast-text';
		text.textContent = o.text == null ? (o.message == null ? '' : String(o.message)) : String(o.text);
		el.appendChild(text);
		const widget = own(el);
		for (const action of o.actions || []) {
			const btn = doc.createElement('button');
			btn.type = 'button';
			btn.className = 'gs-ui-btn';
			btn.textContent = action.label == null ? 'OK' : String(action.label);
			btn.addEventListener('click', (e) => {
				e.stopPropagation();
				if (typeof action.onClick === 'function') action.onClick(e);
				if (action.dismiss !== false) widget.remove();
			});
			el.appendChild(btn);
		}
		const close = doc.createElement('button');
		close.type = 'button';
		close.className = 'gs-ui-toast-x';
		close.setAttribute('aria-label', 'Dismiss');
		close.textContent = '×';
		close.addEventListener('click', (e) => { e.stopPropagation(); widget.remove(); });
		el.appendChild(close);
		keepClicks(el);
		toastStack().appendChild(el);
		const duration = o.duration == null ? 3200 : Number(o.duration);
		if (duration > 0) {
			const timer = doc.defaultView.setTimeout(() => widget.remove(), duration);
			widget._cancel = () => doc.defaultView.clearTimeout(timer);
		}
		widget.setText = (value) => {
			text.textContent = value == null ? '' : String(value);
			return widget;
		};
		return widget;
	}

	function banner(opts = {}) {
		const o = typeof opts === 'string' ? { text: opts } : { ...(opts || {}) };
		o.duration = 0;
		return toast(o);
	}

	function dialogue(tree, opts = {}) {
		const source = tree && typeof tree === 'object' ? tree : {};
		const options = opts && typeof opts === 'object' ? opts : {};
		const nodes = source.nodes && typeof source.nodes === 'object' ? source.nodes : source;
		const flags = options.flags && typeof options.flags === 'object'
			? options.flags
			: (source.flags && typeof source.flags === 'object' ? source.flags : {});
		let start = options.start || source.start || null;
		if (!start || nodes[start] == null || typeof nodes[start] !== 'object') {
			start = Object.keys(nodes).find((key) => nodes[key] && typeof nodes[key] === 'object' && key !== 'start') || null;
		}

		const el = doc.createElement('div');
		el.className = 'gs-ui-dialogue gs-ui-widget';
		if (options.position) el.dataset.pos = options.position;
		else el.classList.add('gs-ui-dialogue-dock');
		const head = doc.createElement('div');
		head.className = 'gs-ui-dlg-head';
		const portrait = doc.createElement('div');
		portrait.className = 'gs-ui-portrait';
		portrait.hidden = true;
		const who = doc.createElement('div');
		who.className = 'gs-ui-dlg-who';
		const speakerEl = doc.createElement('div');
		speakerEl.className = 'gs-ui-speaker';
		const tagEl = doc.createElement('div');
		tagEl.className = 'gs-ui-tag';
		tagEl.hidden = true;
		who.append(speakerEl, tagEl);
		const x = doc.createElement('button');
		x.type = 'button';
		x.className = 'gs-ui-dlg-x';
		x.setAttribute('aria-label', 'Close');
		x.textContent = '×';
		head.append(portrait, who, x);
		const textEl = doc.createElement('div');
		textEl.className = 'gs-ui-dlg-text';
		const choicesEl = doc.createElement('div');
		choicesEl.className = 'gs-ui-dlg-choices';
		const continueBtn = doc.createElement('button');
		continueBtn.type = 'button';
		continueBtn.className = 'gs-ui-continue';
		continueBtn.hidden = true;
		el.append(head, textEl, choicesEl, continueBtn);

		const widget = mount(el, { id: options.id || source.id });
		widget.flags = flags;
		let nodeId = null;
		let closed = true;
		let typer = null;
		const stopTyper = () => { try { typer?.cancel(); } catch { /* ignore */ } typer = null; };
		widget._cancel = stopTyper;

		function ctx(extra) {
			return {
				flags, nodeId, choice: extra?.choice || null,
				set(name, value) { flags[name] = value; return flags; },
				goto(id) { show(id); },
				close() { hide(); },
				open(id) { reveal(id); }
			};
		}
		function setPortrait(value) {
			portrait.replaceChildren();
			if (value == null || value === '') { portrait.hidden = true; return; }
			portrait.hidden = false;
			if (typeof value === 'string' && /^(https?:|data:|blob:|\/)/.test(value)) {
				const img = doc.createElement('img');
				img.alt = '';
				img.src = value;
				portrait.appendChild(img);
			} else {
				portrait.textContent = String(value).slice(0, 2);
			}
		}
		function typewrite(text, onDone) {
			const view = doc.defaultView;
			const reduce = view?.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;
			let done = false;
			let timer = 0;
			const finish = () => {
				if (done) return;
				done = true;
				view?.clearTimeout(timer);
				textEl.textContent = text;
				onDone();
			};
			if (reduce || !text) { textEl.textContent = text; done = true; onDone(); }
			else {
				let i = 0;
				const step = () => {
					i += 1;
					textEl.textContent = text.slice(0, i);
					if (i >= text.length) { done = true; onDone(); return; }
					timer = view.setTimeout(step, text.length > 180 ? 12 : 18);
				};
				step();
			}
			return { skip: finish, cancel() { done = true; view?.clearTimeout(timer); }, get done() { return done; } };
		}
		function showChoices(node) {
			choicesEl.replaceChildren();
			const choices = (node.choices || []).filter((choice) => {
				if (typeof choice.if === 'function') { try { if (!choice.if(ctx())) return false; } catch { return false; } }
				if (choice.ifFlag && !flags[choice.ifFlag]) return false;
				return true;
			});
			if (choices.length) {
				continueBtn.hidden = true;
				for (const choice of choices) {
					const btn = doc.createElement('button');
					btn.type = 'button';
					btn.className = 'gs-ui-choice';
					btn.textContent = choice.label == null ? (choice.text || '…') : String(choice.label);
					btn.addEventListener('click', (e) => { e.stopPropagation(); pick(choice); });
					choicesEl.appendChild(btn);
				}
			} else {
				continueBtn.hidden = false;
				const terminal = node.close === true || node.next == null || node.next === false;
				continueBtn.textContent = terminal ? 'Close' : (node.continueLabel || 'Continue');
			}
		}
		function show(id) {
			stopTyper();
			const node = nodes[id];
			if (!node || typeof node !== 'object') { hide(); return; }
			nodeId = id;
			widget.nodeId = id;
			closed = false;
			el.hidden = false;
			speakerEl.hidden = !node.speaker;
			speakerEl.textContent = node.speaker ? String(node.speaker) : '';
			tagEl.hidden = !node.tag;
			tagEl.textContent = node.tag ? String(node.tag) : '';
			setPortrait(node.portrait);
			choicesEl.replaceChildren();
			continueBtn.hidden = true;
			try { if (typeof node.onEnter === 'function') node.onEnter(ctx()); } catch (err) { console.warn('dialogue onEnter failed', err); }
			try { if (typeof options.onEnter === 'function') options.onEnter(id, ctx()); } catch (err) { console.warn('dialogue onEnter failed', err); }
			if (nodeId !== id || closed) return;
			const line = node.text == null ? (node.line == null ? '' : String(node.line)) : String(node.text);
			const useType = node.typewriter !== false && options.typewriter !== false && source.typewriter !== false;
			if (!useType) { textEl.textContent = line; showChoices(node); }
			else typer = typewrite(line, () => showChoices(node));
		}
		function pick(choice) {
			if (choice.set && typeof choice.set === 'object') {
				for (const [key, value] of Object.entries(choice.set)) flags[key] = value;
			}
			const here = ctx({ choice });
			const before = nodeId;
			try { if (typeof choice.onChoose === 'function') choice.onChoose(here); } catch (err) { console.warn('dialogue onChoose failed', err); }
			try { if (typeof options.onChoice === 'function') options.onChoice(choice, here); } catch (err) { console.warn('dialogue onChoice failed', err); }
			if (closed || nodeId !== before) return;
			if (choice.close || choice.next == null || choice.next === false) hide();
			else show(choice.next);
		}
		function advance() {
			if (typer && !typer.done) { typer.skip(); return; }
			const node = nodes[nodeId];
			if (!node || node.close === true || node.next == null || node.next === false) hide();
			else show(node.next);
		}
		function hide() {
			if (closed) return;
			closed = true;
			stopTyper();
			el.hidden = true;
			try { if (typeof options.onClose === 'function') options.onClose(ctx()); } catch (err) { console.warn('dialogue onClose failed', err); }
		}
		function reveal(id) {
			show(id || nodeId || start);
			return widget;
		}
		x.addEventListener('click', (e) => { e.stopPropagation(); hide(); });
		continueBtn.addEventListener('click', (e) => { e.stopPropagation(); advance(); });
		el.addEventListener('click', (e) => { if (e.target.closest('button')) return; advance(); });
		keepClicks(el);
		widget.open = reveal;
		widget.close = () => { hide(); return widget; };
		widget.goto = (id) => { show(id); return widget; };
		widget.set = (name, value) => { flags[name] = value; return widget; };
		if (options.open !== false && source.open !== false) reveal(start);
		else el.hidden = true;
		return widget;
	}

	function adopt(el) {
		if (!(el instanceof Element) || !el.isConnected) return;
		if (el === root || root.contains(el)) return;
		if (isAppChrome(el)) return;
		for (const w of widgets) {
			if (w.el === el) {
				root.appendChild(el);
				return;
			}
		}
		const capturing = captureStack.length > 0;
		if (!capturing) {
			const pos = el.style.position;
			if (pos !== 'fixed' && pos !== 'absolute' && pos !== 'sticky') return;
			const z = parseInt(el.style.zIndex, 10);
			if (Number.isFinite(z) && z >= 1000) return;
		}
		if (!coversViewport(el)) {
			el.classList.add('gs-ui-widget');
			if (!el.style.pointerEvents) el.style.pointerEvents = 'auto';
		}
		root.appendChild(el);
		own(el);
	}

	function onMutations(records) {
		for (const rec of records) {
			const target = rec.target;
			if (target !== doc.body && target?.id !== 'overlay-root') continue;
			for (const node of rec.addedNodes) adopt(node);
		}
	}

	const observer = new MutationObserver(onMutations);
	if (doc.body) observer.observe(doc.body, { childList: true });
	const overlay = doc.getElementById('overlay-root');
	if (overlay) observer.observe(overlay, { childList: true });

	function beginCapture(rt) {
		if (!rt) return;
		if (!rt.widgets) rt.widgets = [];
		captureStack.push(rt);
	}
	function endCapture(rt) {
		const i = captureStack.lastIndexOf(rt);
		if (i >= 0) captureStack.splice(i, 1);
	}
	function release(rt) {
		endCapture(rt);
		if (!rt || !rt.widgets) return;
		for (const w of [...rt.widgets]) kill(w);
	}
	function clear() {
		captureStack.length = 0;
		for (const w of [...widgets]) kill(w);
		for (const child of [...root.children]) child.remove();
		stickWidgets.clear();
	}

	const view = doc.defaultView;
	if (view) {
		view.addEventListener('resize', placeThumbsticks);
		if (view.visualViewport) {
			view.visualViewport.addEventListener('resize', placeThumbsticks);
			view.visualViewport.addEventListener('scroll', placeThumbsticks);
		}
		const chat = doc.getElementById('desktop-chat');
		if (chat) {
			new view.ResizeObserver(() => placeThumbsticks()).observe(chat);
			new view.MutationObserver(() => placeThumbsticks()).observe(chat, { attributes: true, attributeFilter: ['class', 'style', 'hidden'] });
		}
	}

	const api = {
		root,
		mount,
		hud,
		panel,
		toast,
		banner,
		dialogue,
		thumbstick,
		clear,
		beginCapture,
		endCapture,
		release,
		bind(rt) {
			return new Proxy(api, {
				get(target, prop, receiver) {
					const value = Reflect.get(target, prop, receiver);
					if (typeof value !== 'function') return value;
					if (prop === 'bind' || prop === 'beginCapture' || prop === 'endCapture' || prop === 'release' || prop === 'clear') return value;
					return (...args) => {
						beginCapture(rt);
						try { return value.apply(target, args); }
						finally { endCapture(rt); }
					};
				}
			});
		}
	};

	const core = (typeof window !== 'undefined' && window.core && typeof window.core === 'object') ? window.core : {};
	core.ui = api;
	if (typeof window !== 'undefined') window.core = core;

	singleton = { api, ownerDocument: doc };
	return api;
}
