// Full-screen 2D scene runtime. The canvas element and its update callbacks
// stay put when the view switches between a flat page and a textured plane
// in the 3D world. Callers own that plane; this module only paints and
// collects input.

const BUFFER_W = 1280;
const BUFFER_H = 720;

function blankInput() {
	return {
		keys: new Set(),
		just: new Set(),
		pointer: { x: 0, y: 0, down: false, buttons: 0 },
		pointers: [],
		gamepad: { connected: false, axes: [0, 0, 0, 0], buttons: {} },
	};
}

export function createScene2dRuntime(doc = document) {
	const canvas = doc.createElement('canvas');
	canvas.id = 'gs-2d-canvas';
	canvas.width = BUFFER_W;
	canvas.height = BUFFER_H;
	const ctx = canvas.getContext('2d');
	const root = doc.createElement('div');
	root.id = 'gs-2d-root';
	root.appendChild(canvas);
	if (doc.body) doc.body.appendChild(root);

	const input = blankInput();
	const updates = new Set();
	const resizeFns = new Set();
	let view = 'flat';
	let playing = '3d';
	let onFrame = null;
	let raf = 0;
	let last = 0;
	const prevKeys = new Set();
	const prevButtons = {};

	function applyViewClass() {
		root.classList.toggle('gs-2d-flat', playing === '2d' && view === 'flat');
		root.classList.toggle('gs-2d-window', playing === '2d' && view === 'window');
		if (doc.body) doc.body.classList.toggle('gs-mode-2d-flat', playing === '2d' && view === 'flat');
	}

	function pointerFromEvent(e) {
		const rect = canvas.getBoundingClientRect();
		let x;
		let y;
		if (rect.width > 0 && rect.height > 0) {
			x = ((e.clientX - rect.left) / rect.width) * canvas.width;
			y = ((e.clientY - rect.top) / rect.height) * canvas.height;
		} else {
			x = e.offsetX;
			y = e.offsetY;
		}
		return { x, y };
	}

	function rememberPointer(e, down) {
		const p = pointerFromEvent(e);
		input.pointer.x = p.x;
		input.pointer.y = p.y;
		input.pointer.buttons = e.buttons || 0;
		if (down != null) input.pointer.down = down;
		input.pointers = [{ id: e.pointerId, x: p.x, y: p.y, down: input.pointer.down }];
	}

	function onPointer(e, down) {
		if (playing !== '2d') return;
		rememberPointer(e, down);
	}

	canvas.addEventListener('pointerdown', (e) => onPointer(e, true));
	canvas.addEventListener('pointermove', (e) => onPointer(e, null));
	canvas.addEventListener('pointerup', (e) => onPointer(e, false));
	canvas.addEventListener('pointercancel', (e) => onPointer(e, false));

	function typingTarget(el) {
		if (!el || !el.tagName) return false;
		const tag = el.tagName;
		return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || el.isContentEditable;
	}

	function onKey(e, down) {
		if (playing !== '2d' || typingTarget(e.target)) return;
		const code = e.code || e.key;
		if (down) input.keys.add(code);
		else input.keys.delete(code);
		if (e.key && e.key.length === 1) {
			if (down) input.keys.add(e.key.toLowerCase());
			else input.keys.delete(e.key.toLowerCase());
		}
	}
	doc.defaultView?.addEventListener('keydown', (e) => onKey(e, true));
	doc.defaultView?.addEventListener('keyup', (e) => onKey(e, false));

	function pollGamepad() {
		const pads = typeof navigator !== 'undefined' && navigator.getGamepads ? navigator.getGamepads() : [];
		const pad = pads && [...pads].find((p) => p && p.connected);
		input.gamepad.connected = !!pad;
		if (!pad) {
			input.gamepad.axes = [0, 0, 0, 0];
			input.gamepad.buttons = {};
			return;
		}
		input.gamepad.axes = [0, 1, 2, 3].map((i) => pad.axes[i] || 0);
		const names = ['A', 'B', 'X', 'Y', 'LB', 'RB', 'LT', 'RT', 'View', 'Menu', 'LS', 'RS', 'Up', 'Down', 'Left', 'Right'];
		const buttons = {};
		pad.buttons.forEach((b, i) => { buttons[names[i] || String(i)] = b.value || (b.pressed ? 1 : 0); });
		input.gamepad.buttons = buttons;
	}

	function frame(now) {
		raf = doc.defaultView.requestAnimationFrame(frame);
		const dt = last ? Math.min(0.05, (now - last) / 1000) : 0;
		last = now;
		pollGamepad();
		input.just.clear();
		for (const code of input.keys) if (!prevKeys.has(code)) input.just.add(code);
		prevKeys.clear();
		for (const code of input.keys) prevKeys.add(code);
		for (const fn of updates) {
			try { fn(dt, api); } catch (err) { console.error('gs 2d update failed:', err); }
		}
		if (onFrame) onFrame();
	}

	const api = {
		canvas,
		ctx,
		get width() { return canvas.width; },
		get height() { return canvas.height; },
		state: {},
		input: {
			isDown(code) { return input.keys.has(code); },
			justPressed(code) { return input.just.has(code); },
			get pointer() { return input.pointer; },
			get pointers() { return input.pointers; },
			get gamepad() { return input.gamepad; },
		},
		get view() { return view; },
		get mode() { return playing; },
		resize(w, h) {
			const width = Math.max(1, Math.floor(Number(w) || BUFFER_W));
			const height = Math.max(1, Math.floor(Number(h) || BUFFER_H));
			if (canvas.width === width && canvas.height === height) return;
			canvas.width = width;
			canvas.height = height;
			for (const fn of resizeFns) {
				try { fn(width, height); } catch (err) { console.error(err); }
			}
		},
		onResize(fn) { if (typeof fn === 'function') resizeFns.add(fn); return () => resizeFns.delete(fn); },
		onUpdate(fn) { if (typeof fn === 'function') updates.add(fn); return () => updates.delete(fn); },
		setView(next) {
			view = next === 'window' ? 'window' : 'flat';
			applyViewClass();
			return view;
		},
		setMode(next) {
			playing = next === '2d' ? '2d' : '3d';
			applyViewClass();
			return playing;
		},
	};

	function resetContent() {
		updates.clear();
		resizeFns.clear();
		api.state = {};
		input.keys.clear();
		input.just.clear();
		input.pointer.down = false;
		if (ctx) {
			ctx.setTransform(1, 0, 0, 1, 0, 0);
			ctx.clearRect(0, 0, canvas.width, canvas.height);
		}
	}

	raf = doc.defaultView.requestAnimationFrame(frame);
	applyViewClass();

	return {
		api, root, canvas, resetContent,
		setOnFrame(fn) { onFrame = typeof fn === 'function' ? fn : null; },
		stop() { doc.defaultView.cancelAnimationFrame(raf); },
	};
}
