// Shared on-screen thumbstick sizing.
//
// The previous bases were 96 CSS px on desktop and 88 CSS px when the short
// side of the viewport is under 520. Thumbsticks are now 4× those sizes
// (384 / 352), then clamped so a pair still fits the viewport and stays
// clear of the chat panel.

export const THUMBSTICK_SCALE = 4;
export const THUMBSTICK_BASE = 96;
export const THUMBSTICK_BASE_SMALL = 88;
export const THUMBSTICK_SIZE = THUMBSTICK_BASE * THUMBSTICK_SCALE;
export const THUMBSTICK_SIZE_SMALL = THUMBSTICK_BASE_SMALL * THUMBSTICK_SCALE;
export const THUMBSTICK_MIN = 88;

export function viewSize(win = window) {
	const vv = win.visualViewport;
	return {
		w: vv && vv.width > 0 ? vv.width : win.innerWidth,
		h: vv && vv.height > 0 ? vv.height : win.innerHeight,
	};
}

export function isSmallViewport(vw, vh) {
	return Math.min(vw, vh) < 520;
}

export function thumbstickTargetSize(vw, vh) {
	return isSmallViewport(vw, vh) ? THUMBSTICK_SIZE_SMALL : THUMBSTICK_SIZE;
}

export function thumbstickMargin(vw, vh) {
	return isSmallViewport(vw, vh) ? 14 : 24;
}

export function thumbstickLabelRoom(size) {
	return Math.max(14, Math.round(size * 14 / THUMBSTICK_BASE));
}

export function rectsOverlap(a, b) {
	return !!(a && b && a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top);
}

export function chatBlockerRect(doc = document) {
	const chat = doc.getElementById('desktop-chat');
	if (!chat || chat.classList.contains('hidden') || chat.hidden) return null;
	const style = doc.defaultView?.getComputedStyle(chat);
	if (style && (style.display === 'none' || style.visibility === 'hidden')) return null;
	const r = chat.getBoundingClientRect();
	if (r.width < 2 || r.height < 2) return null;
	return r;
}

function box(left, top, size) {
	return { left, top, right: left + size, bottom: top + size, width: size, height: size };
}

function insideView(b, vw, vh, margin) {
	return b.left >= margin - 0.5 && b.top >= margin - 0.5 && b.right <= vw - margin + 0.5 && b.bottom <= vh - margin + 0.5;
}

/**
 * Fit one or two thumbsticks into the viewport.
 * `sides` is ['left'], ['right'], or ['left','right'].
 * Returns { size, boxes: { left?, right? } } with CSS pixel rects.
 */
export function fitThumbsticks({
	sides = ['left', 'right'],
	vw,
	vh,
	margin,
	bottom = 0,
	blockers = [],
	gap = 12,
} = {}) {
	const wantLeft = sides.includes('left');
	const wantRight = sides.includes('right');
	const pair = wantLeft && wantRight;
	const target = thumbstickTargetSize(vw, vh);
	const edge = margin ?? thumbstickMargin(vw, vh);
	const floor = Math.max(edge, bottom);
	let size = Math.min(target, vh - floor - edge, pair ? (vw - edge * 2 - gap) / 2 : vw - edge * 2);
	size = Math.max(44, Math.floor(size));

	const trySize = (sz) => {
		const top = vh - floor - sz;
		const boxes = {};
		if (wantRight) {
			boxes.right = box(vw - edge - sz, top, sz);
			if (!insideView(boxes.right, vw, vh, edge) || blockers.some((r) => rectsOverlap(boxes.right, r))) return null;
		}
		if (wantLeft) {
			const candidates = [edge];
			for (const r of blockers) candidates.push(Math.round(r.right + gap));
			let placed = null;
			for (const left of candidates) {
				const b = box(left, top, sz);
				if (!insideView(b, vw, vh, edge)) continue;
				if (blockers.some((r) => rectsOverlap(b, r))) continue;
				if (boxes.right && rectsOverlap(b, boxes.right)) continue;
				placed = b;
				break;
			}
			if (!placed) return null;
			boxes.left = placed;
		}
		return { size: sz, boxes };
	};

	for (let sz = size; sz >= 44; sz -= 4) {
		const fitted = trySize(sz);
		if (fitted) return fitted;
	}
	const fallback = Math.max(44, Math.min(size, THUMBSTICK_MIN));
	return trySize(fallback) || {
		size: fallback,
		boxes: {
			...(wantLeft ? { left: box(edge, vh - floor - fallback, fallback) } : {}),
			...(wantRight ? { right: box(vw - edge - fallback, vh - floor - fallback, fallback) } : {}),
		},
	};
}
