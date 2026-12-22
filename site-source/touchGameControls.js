// On-screen controls for a game's custom scheme (phones and tablets).
//
// autoBindings() gives each key param a `touch` binding: Stick-* (one
// joystick), DPad-* (a second set of directions), or Btn (an action button).
// This draws those controls and reports 0..1 for them. They show only on a
// coarse pointer, never in VR, and they are placed so they do not cover the
// chat window or the Refocus button. The thumbstick is 4× the previous
// 96 px base (384 px), then clamped so it stays on screen.

import {
	chatBlockerRect,
	fitThumbsticks,
	thumbstickMargin,
	viewSize as layoutViewSize,
} from './thumbstickLayout.js';

const STYLE = `
#gs-touch-game {
	position: fixed; pointer-events: none; z-index: 980;
	top: var(--gs-vv-top, 0px); left: var(--gs-vv-left, 0px);
	width: var(--gs-vv-width, 100vw); height: var(--gs-vv-height, 100dvh);
}
#gs-touch-game[hidden] { display: none; }
.gs-touch-stick, .gs-touch-dpad, .gs-touch-actions { position: absolute; pointer-events: auto; touch-action: none; user-select: none; -webkit-user-select: none; -webkit-tap-highlight-color: transparent; }
.gs-touch-stick {
	width: var(--gs-touch-stick-size, 384px); height: var(--gs-touch-stick-size, 384px); border-radius: 50%; box-sizing: border-box;
	border: max(1.5px, calc(var(--gs-touch-stick-size, 384px) / 64)) solid rgba(255,255,255,0.7); background: rgba(0,0,0,0.28);
}
.gs-touch-knob {
	position: absolute; left: 50%; top: 50%;
	width: calc(var(--gs-touch-stick-size, 384px) * 0.375);
	height: calc(var(--gs-touch-stick-size, 384px) * 0.375);
	margin: calc(var(--gs-touch-stick-size, 384px) * -0.1875) 0 0 calc(var(--gs-touch-stick-size, 384px) * -0.1875);
	border-radius: 50%; background: rgba(255,255,255,0.85); pointer-events: none;
}
.gs-touch-dpad { width: 148px; height: 148px; }
.gs-touch-dpad button, .gs-touch-actions button {
	position: absolute; width: 48px; height: 48px; border-radius: 12px; box-sizing: border-box;
	border: 1.5px solid rgba(255,255,255,0.7); background: rgba(0,0,0,0.4); color: #fff;
	font: 700 18px/1 system-ui, sans-serif; padding: 0; touch-action: none;
}
.gs-touch-dpad button[data-dir="Up"] { left: 50px; top: 0; }
.gs-touch-dpad button[data-dir="Down"] { left: 50px; bottom: 0; }
.gs-touch-dpad button[data-dir="Left"] { left: 0; top: 50px; }
.gs-touch-dpad button[data-dir="Right"] { right: 0; top: 50px; }
.gs-touch-actions { display: flex; flex-direction: column-reverse; gap: 8px; width: 72px; }
.gs-touch-actions button {
	position: static; width: 72px; height: 64px; border-radius: 16px; font-size: 13px; line-height: 1.1;
}
.gs-touch-stick.active, .gs-touch-dpad button.active, .gs-touch-actions button.active { background: rgba(79,70,229,0.72); }
`;

const MARGIN = 14;

function overlaps(x, y, w, h, blocks) {
	return blocks.some((r) => x < r.right && x + w > r.left && y < r.bottom && y + h > r.top);
}

function blockerRects() {
	const out = [];
	const add = (el) => {
		if (!el) return;
		const style = getComputedStyle(el);
		if (style.display === 'none' || style.visibility === 'hidden') return;
		const r = el.getBoundingClientRect();
		if (r.width < 2 || r.height < 2) return;
		out.push(r);
	};
	const chat = document.getElementById('desktop-chat');
	if (chat && !chat.classList.contains('hidden') && !chat.hidden) add(chat);
	add(document.getElementById('gs-refocus'));
	return out;
}

export function createTouchGameControls() {
	if (!document.getElementById('gs-touch-game-style')) {
		const st = document.createElement('style');
		st.id = 'gs-touch-game-style';
		st.textContent = STYLE;
		document.head.appendChild(st);
	}
	const root = document.createElement('div');
	root.id = 'gs-touch-game';
	root.hidden = true;
	document.body.appendChild(root);

	const axes = { sx: 0, sy: 0, dx: 0, dy: 0 };
	const heldBtns = new Set();
	const dpadHeld = new Set();
	let specs = [];
	let signature = '';
	let stick = null;
	let dpad = null;
	let actions = null;

	function coarse() {
		return window.matchMedia('(pointer: coarse)').matches;
	}
	function wantVisible() {
		if (!specs.length || !coarse()) return false;
		const b = document.body;
		if (!b) return false;
		if (b.classList.contains('gs-xr-presenting') || b.classList.contains('gs-cardboard-active')) return false;
		if (document.documentElement.classList.contains('gs-kb')) return false;
		return true;
	}
	function releaseAll() {
		axes.sx = axes.sy = axes.dx = axes.dy = 0;
		heldBtns.clear();
		dpadHeld.clear();
		stick?.classList.remove('active');
		if (stick) stick._pid = null;
		root.querySelectorAll('.active').forEach((el) => el.classList.remove('active'));
		const knob = stick?.querySelector('.gs-touch-knob');
		if (knob) knob.style.transform = '';
	}
	function recomputeDpad() {
		let x = 0, y = 0;
		if (dpadHeld.has('Left')) x -= 1;
		if (dpadHeld.has('Right')) x += 1;
		if (dpadHeld.has('Up')) y -= 1;
		if (dpadHeld.has('Down')) y += 1;
		axes.dx = x;
		axes.dy = y;
	}

	function makeStick() {
		const el = document.createElement('div');
		el.id = 'gs-touch-stick';
		el.className = 'gs-touch-stick';
		el.setAttribute('role', 'application');
		el.setAttribute('aria-label', 'Move joystick');
		const knob = document.createElement('div');
		knob.className = 'gs-touch-knob';
		el.appendChild(knob);
		el._pid = null;
		const move = (e) => {
			const b = el.getBoundingClientRect();
			const cx = b.left + b.width / 2, cy = b.top + b.height / 2;
			const r = Math.max(1, b.width / 2 - b.width * 0.1875);
			let dx = (e.clientX - cx) / r, dy = (e.clientY - cy) / r;
			const m = Math.hypot(dx, dy);
			if (m > 1) { dx /= m; dy /= m; }
			axes.sx = dx;
			axes.sy = dy;
			knob.style.transform = `translate(${dx * r}px, ${dy * r}px)`;
		};
		const end = (e) => {
			if (el._pid === null || (e && e.pointerId !== el._pid)) return;
			try { el.releasePointerCapture(el._pid); } catch { /* ignore */ }
			el._pid = null;
			axes.sx = axes.sy = 0;
			knob.style.transform = '';
			el.classList.remove('active');
		};
		const wake = () => { try { window.gsRequestFrames?.(1500); } catch { /* loop not ready */ } };
		el.addEventListener('pointerdown', (e) => {
			if (el._pid !== null) return;
			e.preventDefault();
			e.stopPropagation();
			wake();
			el._pid = e.pointerId;
			try { el.setPointerCapture(e.pointerId); } catch { /* ignore */ }
			el.classList.add('active');
			move(e);
		});
		el.addEventListener('pointermove', (e) => { if (e.pointerId === el._pid) { e.preventDefault(); wake(); move(e); } });
		el.addEventListener('pointerup', end);
		el.addEventListener('pointercancel', end);
		el.addEventListener('lostpointercapture', end);
		return el;
	}
	function bindHold(el, onDown, onUp) {
		const down = (e) => {
			e.preventDefault();
			e.stopPropagation();
			try { el.setPointerCapture(e.pointerId); } catch { /* ignore */ }
			el.classList.add('active');
			onDown();
		};
		const up = () => { el.classList.remove('active'); onUp(); };
		el.addEventListener('pointerdown', down);
		el.addEventListener('pointerup', up);
		el.addEventListener('pointercancel', up);
		el.addEventListener('lostpointercapture', up);
	}
	function makeDpad() {
		const el = document.createElement('div');
		el.id = 'gs-touch-dpad';
		el.className = 'gs-touch-dpad';
		el.setAttribute('role', 'group');
		el.setAttribute('aria-label', 'Direction pad');
		for (const dir of ['Up', 'Down', 'Left', 'Right']) {
			const b = document.createElement('button');
			b.type = 'button';
			b.dataset.dir = dir;
			b.textContent = { Up: '↑', Down: '↓', Left: '←', Right: '→' }[dir];
			b.setAttribute('aria-label', dir);
			bindHold(b, () => { dpadHeld.add(dir); recomputeDpad(); }, () => { dpadHeld.delete(dir); recomputeDpad(); });
			el.appendChild(b);
		}
		return el;
	}
	function rebuild() {
		releaseAll();
		root.textContent = '';
		stick = dpad = actions = null;
		const sig = specs.map((s) => `${s.schemeId}:${s.name}:${s.touch}:${s.label}`).join('|');
		signature = sig;
		if (specs.some((s) => s.touch.startsWith('Stick-'))) {
			stick = makeStick();
			root.appendChild(stick);
		}
		if (specs.some((s) => s.touch.startsWith('DPad-'))) {
			dpad = makeDpad();
			root.appendChild(dpad);
		}
		const buttons = specs.filter((s) => s.touch === 'Btn');
		if (buttons.length) {
			actions = document.createElement('div');
			actions.id = 'gs-touch-actions';
			actions.className = 'gs-touch-actions';
			for (const spec of buttons) {
				const b = document.createElement('button');
				b.type = 'button';
				b.textContent = String(spec.label || 'Act').slice(0, 10);
				b.setAttribute('aria-label', spec.label || 'Action');
				const key = `${spec.schemeId}\0${spec.name}`;
				bindHold(b, () => heldBtns.add(key), () => heldBtns.delete(key));
				actions.appendChild(b);
			}
			root.appendChild(actions);
		}
	}

	function viewSize() {
		return layoutViewSize();
	}
	function stickSize() {
		const { w: vw, h: vh } = viewSize();
		const margin = thumbstickMargin(vw, vh);
		const chat = chatBlockerRect();
		return fitThumbsticks({
			sides: ['left'],
			vw, vh, margin,
			bottom: margin,
			blockers: chat ? [chat] : [],
		}).size;
	}
	function placeBox(el, w, h, candidates, blocks) {
		const { w: vw, h: vh } = viewSize();
		for (const c of candidates) {
			const x = Math.max(MARGIN, Math.min(vw - w - MARGIN, c.x));
			const y = Math.max(MARGIN, Math.min(vh - h - MARGIN, c.y));
			if (!overlaps(x, y, w, h, blocks)) {
				el.style.left = `${Math.round(x)}px`;
				el.style.top = `${Math.round(y)}px`;
				el.hidden = false;
				return { left: x, top: y, right: x + w, bottom: y + h, width: w, height: h };
			}
		}
		el.hidden = true;
		return null;
	}
	function place() {
		if (typeof window.gsSyncVisualViewportPin === 'function') window.gsSyncVisualViewportPin();
		if (root.hidden) return;
		const blocks = blockerRects();
		const { w: vw, h: vh } = viewSize();
		if (stick) {
			const size = stickSize();
			root.style.setProperty('--gs-touch-stick-size', `${size}px`);
			stick.style.width = `${size}px`;
			stick.style.height = `${size}px`;
			const placed = placeBox(stick, size, size, [
				{ x: MARGIN, y: vh - size - MARGIN },
				{ x: MARGIN, y: MARGIN },
				{ x: vw - size - MARGIN, y: vh - size - MARGIN }
			], blocks);
			if (placed) blocks.push(placed);
		}
		if (dpad) {
			const stickH = stick ? stickSize() : 96;
			const placed = placeBox(dpad, 148, 148, [
				{ x: MARGIN, y: vh - 148 - stickH - MARGIN * 2 },
				{ x: MARGIN, y: MARGIN },
				{ x: vw - 148 - MARGIN, y: MARGIN }
			], blocks);
			if (placed) blocks.push(placed);
		}
		if (actions) {
			const n = actions.children.length;
			const h = n * 64 + Math.max(0, n - 1) * 8;
			const w = 72;
			placeBox(actions, w, h, [
				{ x: vw - w - MARGIN, y: vh - h - MARGIN },
				{ x: vw - w - MARGIN, y: MARGIN },
				{ x: MARGIN, y: vh - h - MARGIN }
			], blocks);
		}
	}
	function applyVisibility() {
		const show = wantVisible();
		if (!show) releaseAll();
		root.hidden = !show;
		if (show) place();
	}
	function watchChat() {
		const chat = document.getElementById('desktop-chat');
		if (!chat || chat.dataset.gsTouchWatch) return;
		chat.dataset.gsTouchWatch = '1';
		new ResizeObserver(() => place()).observe(chat);
		new MutationObserver(() => place()).observe(chat, { attributes: true, attributeFilter: ['class', 'style', 'hidden'] });
	}

	window.addEventListener('resize', () => place());
	if (window.visualViewport) {
		window.visualViewport.addEventListener('resize', () => place());
		window.visualViewport.addEventListener('scroll', () => place());
	}
	window.matchMedia('(pointer: coarse)').addEventListener('change', applyVisibility);
	new MutationObserver(applyVisibility).observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
	if (document.body) new MutationObserver(applyVisibility).observe(document.body, { attributes: true, attributeFilter: ['class'] });

	return {
		/** specs: [{ schemeId, name, label, touch }] */
		sync(next) {
			specs = (next || []).filter((s) => s && s.touch);
			const sig = specs.map((s) => `${s.schemeId}:${s.name}:${s.touch}:${s.label}`).join('|');
			if (sig !== signature) rebuild();
			watchChat();
			applyVisibility();
		},
		place,
		get active() { return stick?._pid != null || dpadHeld.size > 0 || heldBtns.size > 0; },
		/** 0..1 for one key param's touch binding. 0 when the overlay is hidden. */
		value(binding, schemeId, name) {
			if (root.hidden || !binding) return 0;
			if (binding === 'Btn') return heldBtns.has(`${schemeId}\0${name}`) ? 1 : 0;
			const m = binding.match(/^(Stick|DPad)-(Up|Down|Left|Right)$/);
			if (!m) return 0;
			const x = m[1] === 'Stick' ? axes.sx : axes.dx;
			const y = m[1] === 'Stick' ? axes.sy : axes.dy;
			if (m[2] === 'Up') return Math.max(0, -y);
			if (m[2] === 'Down') return Math.max(0, y);
			if (m[2] === 'Left') return Math.max(0, -x);
			return Math.max(0, x);
		}
	};
}
