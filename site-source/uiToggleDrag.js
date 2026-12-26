// Hold-and-drag placement for the page-level Show UI button (#ui-toggle).
// A quick tap still shows the UI. After a short hold (or a deliberate swipe)
// the button follows the pointer and stays where it is dropped. Position is
// stored in localStorage and re-clamped into the visible viewport, including
// safe-area insets, on resize and orientation change.

export const UI_TOGGLE_POS_KEY = 'gs.uiTogglePos';
export const UI_TOGGLE_HOLD_MS = 180;
export const UI_TOGGLE_SLOP_PX = 8;
export const UI_TOGGLE_SWIPE_PX = 16;
export const UI_TOGGLE_MARGIN_PX = 8;

export function clampUiTogglePosition(left, top, width, height, box) {
	const maxW = Math.max(0, box.right - box.left);
	const maxH = Math.max(0, box.bottom - box.top);
	const w = Math.min(Math.max(0, width), maxW);
	const h = Math.min(Math.max(0, height), maxH);
	let nextLeft = left;
	let nextTop = top;
	if (nextLeft + w > box.right) nextLeft = box.right - w;
	if (nextTop + h > box.bottom) nextTop = box.bottom - h;
	if (nextLeft < box.left) nextLeft = box.left;
	if (nextTop < box.top) nextTop = box.top;
	return { left: nextLeft, top: nextTop };
}

export function parseUiTogglePosition(raw) {
	if (raw == null || raw === '') return null;
	try {
		const value = typeof raw === 'string' ? JSON.parse(raw) : raw;
		if (!value || typeof value !== 'object') return null;
		const left = Number(value.left);
		const top = Number(value.top);
		if (!Number.isFinite(left) || !Number.isFinite(top)) return null;
		return { left, top };
	} catch {
		return null;
	}
}

export function readUiTogglePosition(storage) {
	try {
		return parseUiTogglePosition(storage?.getItem?.(UI_TOGGLE_POS_KEY));
	} catch {
		return null;
	}
}

export function writeUiTogglePosition(storage, pos) {
	try {
		if (!pos) {
			storage?.removeItem?.(UI_TOGGLE_POS_KEY);
			return true;
		}
		storage?.setItem?.(UI_TOGGLE_POS_KEY, JSON.stringify({
			left: Math.round(pos.left),
			top: Math.round(pos.top)
		}));
		return true;
	} catch {
		return false;
	}
}

function readSafeAreaInsets(doc) {
	const probe = doc.createElement('div');
	probe.setAttribute('aria-hidden', 'true');
	probe.style.cssText = [
		'position:fixed',
		'top:0',
		'left:0',
		'visibility:hidden',
		'pointer-events:none',
		'padding-top:env(safe-area-inset-top,0px)',
		'padding-right:env(safe-area-inset-right,0px)',
		'padding-bottom:env(safe-area-inset-bottom,0px)',
		'padding-left:env(safe-area-inset-left,0px)'
	].join(';');
	doc.documentElement.appendChild(probe);
	const cs = doc.defaultView.getComputedStyle(probe);
	const insets = {
		top: parseFloat(cs.paddingTop) || 0,
		right: parseFloat(cs.paddingRight) || 0,
		bottom: parseFloat(cs.paddingBottom) || 0,
		left: parseFloat(cs.paddingLeft) || 0
	};
	probe.remove();
	return insets;
}

function visibleBox(win, doc) {
	const vv = win.visualViewport;
	const safe = readSafeAreaInsets(doc);
	const margin = UI_TOGGLE_MARGIN_PX;
	const width = vv && vv.width > 0 ? vv.width : win.innerWidth;
	const height = vv && vv.height > 0 ? vv.height : win.innerHeight;
	return {
		left: safe.left + margin,
		top: safe.top + margin,
		right: width - safe.right - margin,
		bottom: height - safe.bottom - margin
	};
}

function syncViewportPin(win) {
	if (typeof win.gsSyncVisualViewportPin === 'function') win.gsSyncVisualViewportPin();
}

function applyPlacedPosition(btn, left, top) {
	btn.classList.add('gs-ui-toggle-placed');
	btn.style.left = `calc(var(--gs-vv-left, 0px) + ${Math.round(left)}px)`;
	btn.style.top = `calc(var(--gs-vv-top, 0px) + ${Math.round(top)}px)`;
}

function clearPlacedPosition(btn) {
	btn.classList.remove('gs-ui-toggle-placed');
	btn.style.removeProperty('left');
	btn.style.removeProperty('top');
}

export function initUiToggleDrag({
	button,
	onActivate,
	storage = typeof localStorage === 'undefined' ? null : localStorage,
	holdMs = UI_TOGGLE_HOLD_MS,
	slopPx = UI_TOGGLE_SLOP_PX,
	swipePx = UI_TOGGLE_SWIPE_PX
} = {}) {
	if (!button || typeof onActivate !== 'function') return { place() {}, destroy() {} };

	const win = button.ownerDocument.defaultView;
	const doc = button.ownerDocument;
	let saved = readUiTogglePosition(storage);
	let drag = null;
	let suppressClick = false;
	let holdTimer = 0;

	function currentSize() {
		return {
			width: button.offsetWidth || button.getBoundingClientRect().width || 0,
			height: button.offsetHeight || button.getBoundingClientRect().height || 0
		};
	}

	function layoutOrigin() {
		const rect = button.getBoundingClientRect();
		return { left: rect.left, top: rect.top };
	}

	function place() {
		if (button.hidden || button.classList.contains('dragging')) return saved;
		syncViewportPin(win);
		if (!saved) {
			clearPlacedPosition(button);
			return null;
		}
		if (!button.getClientRects().length) return saved;
		const box = visibleBox(win, doc);
		let size = currentSize();
		if (size.width < 1 || size.height < 1) return saved;
		let next = clampUiTogglePosition(saved.left, saved.top, size.width, size.height, box);
		applyPlacedPosition(button, next.left, next.top);
		// The first clamp can change available width and thus the button size
		// (wrapped label). Measure again so the settled box stays inside.
		size = currentSize();
		if (size.width >= 1 && size.height >= 1) {
			next = clampUiTogglePosition(next.left, next.top, size.width, size.height, box);
			applyPlacedPosition(button, next.left, next.top);
		}
		saved = next;
		return next;
	}

	function persist(pos) {
		saved = pos;
		writeUiTogglePosition(storage, pos);
	}

	function clearHold() {
		if (holdTimer) {
			win.clearTimeout(holdTimer);
			holdTimer = 0;
		}
		button.classList.remove('gs-ui-toggle-armed');
	}

	function endDrag(e, { persistDrop = true } = {}) {
		if (!drag || (e && e.pointerId !== drag.pointerId)) return;
		const d = drag;
		drag = null;
		clearHold();
		button.classList.remove('dragging');
		try {
			if (button.hasPointerCapture(d.pointerId)) button.releasePointerCapture(d.pointerId);
		} catch { /* ignore */ }
		if (d.moved) {
			suppressClick = true;
			const origin = layoutOrigin();
			const size = currentSize();
			const next = clampUiTogglePosition(origin.left, origin.top, size.width, size.height, visibleBox(win, doc));
			applyPlacedPosition(button, next.left, next.top);
			if (persistDrop) persist(next);
		}
	}

	function startDrag() {
		if (!drag || drag.moved) return;
		drag.moved = true;
		clearHold();
		button.classList.add('dragging');
	}

	function onPointerDown(e) {
		if (drag) return;
		if (!e.isPrimary) return;
		if (e.pointerType === 'mouse' && e.button !== 0) return;
		if (button.hidden) return;
		suppressClick = false;
		e.stopPropagation();
		const origin = layoutOrigin();
		drag = {
			pointerId: e.pointerId,
			type: e.pointerType || 'mouse',
			startX: e.clientX,
			startY: e.clientY,
			grabDX: e.clientX - origin.left,
			grabDY: e.clientY - origin.top,
			moved: false,
			armed: false
		};
		try { button.setPointerCapture(e.pointerId); } catch { /* ignore */ }
		clearHold();
		holdTimer = win.setTimeout(() => {
			holdTimer = 0;
			if (!drag || drag.moved) return;
			drag.armed = true;
			button.classList.add('gs-ui-toggle-armed');
		}, holdMs);
	}

	function onPointerMove(e) {
		if (!drag || e.pointerId !== drag.pointerId) return;
		e.stopPropagation();
		const dx = e.clientX - drag.startX;
		const dy = e.clientY - drag.startY;
		const dist = Math.hypot(dx, dy);
		if (!drag.moved) {
			if (dist <= slopPx) return;
			if (!drag.armed && dist < swipePx) return;
			startDrag();
		}
		if (e.cancelable) e.preventDefault();
		syncViewportPin(win);
		const size = currentSize();
		const next = clampUiTogglePosition(
			e.clientX - drag.grabDX,
			e.clientY - drag.grabDY,
			size.width,
			size.height,
			visibleBox(win, doc)
		);
		applyPlacedPosition(button, next.left, next.top);
	}

	function onPointerUp(e) {
		if (!drag || e.pointerId !== drag.pointerId) return;
		e.stopPropagation();
		endDrag(e);
	}

	function onPointerCancel(e) {
		if (!drag || e.pointerId !== drag.pointerId) return;
		endDrag(e);
	}

	function onLostCapture(e) {
		if (drag && e.pointerId === drag.pointerId) endDrag(null);
	}

	function onClick(e) {
		if (suppressClick) {
			e.preventDefault();
			e.stopImmediatePropagation();
			suppressClick = false;
			return;
		}
		onActivate();
	}

	function onViewportChange() {
		if (drag?.moved) return;
		place();
		if (saved) persist(saved);
		win.requestAnimationFrame(() => {
			if (drag?.moved) return;
			place();
			if (saved) persist(saved);
		});
	}

	button.addEventListener('pointerdown', onPointerDown);
	button.addEventListener('pointermove', onPointerMove);
	button.addEventListener('pointerup', onPointerUp);
	button.addEventListener('pointercancel', onPointerCancel);
	button.addEventListener('lostpointercapture', onLostCapture);
	button.addEventListener('click', onClick);
	win.addEventListener('resize', onViewportChange);
	win.addEventListener('orientationchange', onViewportChange);
	win.visualViewport?.addEventListener('resize', onViewportChange);
	win.visualViewport?.addEventListener('scroll', onViewportChange);
	win.addEventListener('blur', () => { if (drag) endDrag(null); });

	place();

	return {
		place,
		destroy() {
			endDrag(null, { persistDrop: false });
			button.removeEventListener('pointerdown', onPointerDown);
			button.removeEventListener('pointermove', onPointerMove);
			button.removeEventListener('pointerup', onPointerUp);
			button.removeEventListener('pointercancel', onPointerCancel);
			button.removeEventListener('lostpointercapture', onLostCapture);
			button.removeEventListener('click', onClick);
			win.removeEventListener('resize', onViewportChange);
			win.removeEventListener('orientationchange', onViewportChange);
			win.visualViewport?.removeEventListener('resize', onViewportChange);
			win.visualViewport?.removeEventListener('scroll', onViewportChange);
		}
	};
}
