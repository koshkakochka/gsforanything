// Full-screen 2D scene runtime. The canvas element and its update callbacks
// stay put when the view switches between a flat page and a textured plane
// in the 3D world. Callers own that plane; this module only paints and
// collects input.
//
// Flat mode draws in CSS pixels of the page (backing store is that size
// times devicePixelRatio, capped at 2) so a portrait phone is not a
// stretched 1280×720 bitmap. setResolution(w, h) locks a logical size and
// letterboxes it with a uniform scale. The in-world window keeps a fixed
// texture (1280×720, or the locked size) at the right aspect.

const WINDOW_W = 1280;
const WINDOW_H = 720;
const MAX_DPR = 2;

function blankInput() {
	return {
		keys: new Set(),
		just: new Set(),
		pointer: { x: 0, y: 0, down: false, buttons: 0 },
		pointers: [],
		gamepad: { connected: false, axes: [0, 0, 0, 0], buttons: {} },
	};
}

function cappedDpr(view) {
	const raw = view && view.devicePixelRatio;
	if (!Number.isFinite(raw) || raw <= 0) return 1;
	return Math.min(MAX_DPR, raw);
}

export function createScene2dRuntime(doc = document) {
	const canvas = doc.createElement('canvas');
	canvas.id = 'gs-2d-canvas';
	canvas.width = WINDOW_W;
	canvas.height = WINDOW_H;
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
	let logicalW = WINDOW_W;
	let logicalH = WINDOW_H;
	let fittedDpr = 1;
	let fixed = null;
	let fitScheduled = false;
	const prevKeys = new Set();
	let canvasDrawn = false;
	let domDrawn = false;
	let hasContent = false;
	const contentFns = new Set();

	function publishContent() {
		const next = canvasDrawn || domDrawn;
		if (next === hasContent) return;
		hasContent = next;
		for (const fn of contentFns) {
			try { fn(hasContent); } catch (err) { console.error(err); }
		}
	}

	function syncDomContent() {
		domDrawn = [...root.childNodes].some((node) => node !== canvas);
		publishContent();
	}

	function markDrawn() {
		if (canvasDrawn) return;
		canvasDrawn = true;
		publishContent();
	}

	function markCleared() {
		if (!canvasDrawn) return;
		canvasDrawn = false;
		publishContent();
	}

	function coversCanvas(x, y, w, h) {
		return x <= 0 && y <= 0 && x + w >= logicalW - 0.5 && y + h >= logicalH - 0.5;
	}

	function watchDraws(context) {
		if (!context || context.__gsContent) return;
		context.__gsContent = true;
		for (const name of ['fill', 'stroke', 'fillRect', 'strokeRect', 'fillText', 'strokeText', 'drawImage', 'putImageData']) {
			const orig = context[name];
			if (typeof orig !== 'function') continue;
			context[name] = function (...args) {
				const result = orig.apply(this, args);
				markDrawn();
				return result;
			};
		}
		const clear = context.clearRect.bind(context);
		context.clearRect = function (x, y, w, h) {
			const result = clear(x, y, w, h);
			if (coversCanvas(x, y, w, h)) markCleared();
			return result;
		};
	}

	function applyViewClass() {
		const flat = playing === '2d' && view === 'flat';
		root.classList.toggle('gs-2d-flat', flat);
		root.classList.toggle('gs-2d-window', playing === '2d' && view === 'window');
		root.classList.toggle('gs-2d-board', playing === '2.5d');
		root.classList.toggle('gs-2d-fixed', flat && !!fixed);
		if (doc.body) doc.body.classList.toggle('gs-mode-2d-flat', flat);
	}

	function notifyResize() {
		const w = logicalW;
		const h = logicalH;
		for (const fn of resizeFns) {
			try { fn(w, h); } catch (err) { console.error(err); }
		}
	}

	function applyBuffer(logW, logH, dpr) {
		const bufW = Math.max(1, Math.round(logW * dpr));
		const bufH = Math.max(1, Math.round(logH * dpr));
		const sizeChanged = logicalW !== logW || logicalH !== logH;
		const bufferChanged = canvas.width !== bufW || canvas.height !== bufH;
		if (bufferChanged) {
			canvas.width = bufW;
			canvas.height = bufH;
		}
		if (bufferChanged || fittedDpr !== dpr) {
			if (ctx) ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
		}
		logicalW = logW;
		logicalH = logH;
		fittedDpr = dpr;
		// Assigning canvas width clears the bitmap. A redraw in onResize
		// marks it drawn again before the next frame.
		if (bufferChanged) markCleared();
		// A devicePixelRatio change clears the bitmap without changing the
		// CSS size. Tell the scene so it can redraw.
		return sizeChanged || bufferChanged;
	}

	function fillCanvasBox() {
		canvas.style.position = 'absolute';
		canvas.style.left = '0';
		canvas.style.top = '0';
		canvas.style.width = '100%';
		canvas.style.height = '100%';
		canvas.style.transform = '';
		canvas.style.maxWidth = '';
		canvas.style.maxHeight = '';
	}

	function letterboxCanvas(cssW, cssH) {
		canvas.style.position = 'absolute';
		canvas.style.left = '50%';
		canvas.style.top = '50%';
		canvas.style.width = cssW + 'px';
		canvas.style.height = cssH + 'px';
		canvas.style.maxWidth = '100%';
		canvas.style.maxHeight = '100%';
		canvas.style.transform = 'translate(-50%, -50%)';
	}

	function fit() {
		const dpr = cappedDpr(doc.defaultView);
		// 2.5D shows this same canvas on a board. Keep the CSS pixel size of
		// the flat page (safe area included) so the layout does not reflow.
		if (playing === '2.5d') {
			root.style.width = '';
			root.style.height = '';
			fillCanvasBox();
			const box = root.getBoundingClientRect();
			const logW = box.width > 1 ? box.width : logicalW;
			const logH = box.height > 1 ? box.height : logicalH;
			if (fixed) {
				if (applyBuffer(fixed.w, fixed.h, dpr)) notifyResize();
			} else if (applyBuffer(logW, logH, dpr)) notifyResize();
			return;
		}
		if (view === 'window') {
			// Keep the bitmap and the logical size. The offscreen box matches
			// those CSS pixels so a raycast maps onto the same coordinates.
			// A fixed setResolution still owns the size; otherwise the page
			// size from flat mode stays, including a portrait phone.
			if (fixed) {
				if (root.style.width !== fixed.w + 'px') root.style.width = fixed.w + 'px';
				if (root.style.height !== fixed.h + 'px') root.style.height = fixed.h + 'px';
				fillCanvasBox();
				if (applyBuffer(fixed.w, fixed.h, dpr)) notifyResize();
				return;
			}
			if (root.style.width !== logicalW + 'px') root.style.width = logicalW + 'px';
			if (root.style.height !== logicalH + 'px') root.style.height = logicalH + 'px';
			fillCanvasBox();
			return;
		}
		root.style.width = '';
		root.style.height = '';
		const box = root.getBoundingClientRect();
		if (box.width < 2 || box.height < 2) return;
		if (fixed) {
			const scale = Math.min(box.width / fixed.w, box.height / fixed.h);
			letterboxCanvas(fixed.w * scale, fixed.h * scale);
			if (applyBuffer(fixed.w, fixed.h, dpr)) notifyResize();
			return;
		}
		fillCanvasBox();
		const sized = canvas.getBoundingClientRect();
		const logW = sized.width > 1 ? sized.width : box.width;
		const logH = sized.height > 1 ? sized.height : box.height;
		if (applyBuffer(logW, logH, dpr)) notifyResize();
	}

	function scheduleFit() {
		const win = doc.defaultView;
		if (!win || fitScheduled) return;
		fitScheduled = true;
		win.requestAnimationFrame(() => {
			fitScheduled = false;
			fit();
		});
	}

	function pointerFromEvent(e) {
		const rect = canvas.getBoundingClientRect();
		if (rect.width > 0 && rect.height > 0) {
			return {
				x: ((e.clientX - rect.left) / rect.width) * logicalW,
				y: ((e.clientY - rect.top) / rect.height) * logicalH,
			};
		}
		return { x: e.offsetX, y: e.offsetY };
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
		if (playing !== '2d' && playing !== '2.5d') return;
		rememberPointer(e, down);
		kick();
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
		if ((playing !== '2d' && playing !== '2.5d') || typingTarget(e.target)) return;
		const code = e.code || e.key;
		if (down) input.keys.add(code);
		else input.keys.delete(code);
		if (e.key && e.key.length === 1) {
			if (down) input.keys.add(e.key.toLowerCase());
			else input.keys.delete(e.key.toLowerCase());
		}
		kick();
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

	function loopNeeded() {
		if (!win || doc.visibilityState === 'hidden') return false;
		if (updates.size > 0) return true;
		if (input.keys.size > 0 || input.pointer.down) return true;
		return false;
	}

	function kick() {
		if (raf || !win) return;
		if (!loopNeeded()) return;
		raf = win.requestAnimationFrame(frame);
	}

	function frame(now) {
		raf = 0;
		if (!loopNeeded()) return;
		raf = win.requestAnimationFrame(frame);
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

	function lockResolution(w, h) {
		if (w == null || h == null) {
			fixed = null;
		} else {
			const width = Math.floor(Number(w));
			const height = Math.floor(Number(h));
			fixed = Number.isFinite(width) && Number.isFinite(height) && width >= 1 && height >= 1
				? { w: width, h: height }
				: null;
		}
		applyViewClass();
		fit();
		return { width: logicalW, height: logicalH };
	}

	const api = {
		canvas,
		ctx,
		get width() { return logicalW; },
		get height() { return logicalH; },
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
		resize(w, h) { return lockResolution(w, h); },
		setResolution(w, h) { return lockResolution(w, h); },
		onResize(fn) {
			if (typeof fn === 'function') resizeFns.add(fn);
			return () => resizeFns.delete(fn);
		},
		onUpdate(fn) {
			if (typeof fn === 'function') updates.add(fn);
			kick();
			return () => updates.delete(fn);
		},
		setView(next) {
			view = next === 'window' ? 'window' : 'flat';
			applyViewClass();
			fit();
			kick();
			return view;
		},
		setMode(next) {
			playing = next === '2.5d' ? '2.5d' : next === '2d' ? '2d' : '3d';
			applyViewClass();
			fit();
			kick();
			return playing;
		},
		get hasContent() { return hasContent; },
		onContent(fn) {
			if (typeof fn === 'function') contentFns.add(fn);
			return () => contentFns.delete(fn);
		},
	};

	function resetContent() {
		updates.clear();
		resizeFns.clear();
		fixed = null;
		api.state = {};
		input.keys.clear();
		input.just.clear();
		input.pointer.down = false;
		applyViewClass();
		for (const node of [...root.childNodes]) {
			if (node !== canvas) node.remove();
		}
		canvasDrawn = false;
		domDrawn = false;
		publishContent();
		if (ctx) {
			ctx.setTransform(fittedDpr, 0, 0, fittedDpr, 0, 0);
			ctx.clearRect(0, 0, logicalW, logicalH);
		}
		fit();
	}

	const win = doc.defaultView;
	doc.addEventListener('visibilitychange', () => { if (doc.visibilityState === 'visible') kick(); });
	win?.addEventListener('resize', scheduleFit);
	win?.addEventListener('orientationchange', scheduleFit);
	win?.visualViewport?.addEventListener('resize', scheduleFit);
	if (typeof ResizeObserver === 'function') {
		const observer = new ResizeObserver(() => scheduleFit());
		observer.observe(root);
	}

	watchDraws(ctx);
	if (typeof MutationObserver === 'function') {
		const observer = new MutationObserver(() => syncDomContent());
		observer.observe(root, { childList: true });
	}
	kick();
	applyViewClass();
	fillCanvasBox();

	return {
		api, root, canvas, resetContent,
		setOnFrame(fn) { onFrame = typeof fn === 'function' ? fn : null; },
		stop() { win.cancelAnimationFrame(raf); },
	};
}
