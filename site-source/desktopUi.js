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
	}

	const api = {
		root,
		mount,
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
