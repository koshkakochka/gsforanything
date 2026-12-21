/**
 * VR windows: the one way GS shows UI inside an immersive session.
 *
 * Each window is a live DOM element (the same node the desktop UI uses,
 * styled by the same CSS) painted into a canvas texture by htmlInCanvas.js
 * and shown on a flat mesh. htmlInCanvas prefers the WICG HTML-in-Canvas
 * API (drawElementImage) and falls back to its DOM walker. The controller ray is mapped
 * back onto that element, so point, hover, click, thumbstick
 * scroll and text-field targeting behave the same on every window. A held
 * trigger or hand pinch on a scrollable section scrolls that section (a
 * quick press still clicks). The same gesture on the header or another
 * non-scrolling part moves the window. Text fields are not focused in place
 * (VR sources are parked off-screen); onTextFieldFocus asks main.js to open
 * the headset system keyboard.
 *
 * Consistency rules every window follows:
 *  - Same pixel-to-metre scale (VR_PX_TO_M at the window distance; a
 *    head-locked window is scaled by its distance so text has the same
 *    angular size everywhere).
 *  - Same frame: the element's own rounded, opaque panel background.
 *  - Same hover ring (.gs-ray-hover on the actionable element under the ray)
 *    and the same focus ring (:focus-visible), both from index.html.
 *  - Repaints are dirty-driven (MutationObserver + scroll/input/focus), capped
 *    at ~15/s, with a slow idle refresh. Nothing repaints every frame.
 */

import * as THREE from 'three';
import { supportsNativeHtmlInCanvas, enableNativeHtmlInCanvasHost } from './htmlInCanvas.js';
import { activateSelectInXr, closeXrSelect, isXrSelectElement } from './xrSelect.js';

export const VR_WINDOW_DISTANCE = 1.5;           // metres, world windows
export const VR_PX_TO_M = 1.12 / 640;            // 640 CSS px wide -> 1.12 m at 1.5 m
export const HTML_PAINT_MIN_MS = 66;             // cap repaints at ~15/s while content changes
export const HTML_PAINT_IDLE_MS = 8000;          // occasional safety refresh for CSS-only changes
const SCROLL_DRAG_PX = 8;

// Cylindrical billboard: yaw around the parent's up axis so the plane's +Z
// front faces the camera, with no pitch or roll. Position is left alone, so
// a dragged window stays where it was placed.
const _yawCam = new THREE.Vector3();
export function faceMeshYawOnly(mesh, cameraWorldPos) {
	if (!mesh || !cameraWorldPos) return;
	_yawCam.copy(cameraWorldPos);
	if (mesh.parent) mesh.parent.worldToLocal(_yawCam);
	const dx = _yawCam.x - mesh.position.x;
	const dz = _yawCam.z - mesh.position.z;
	mesh.rotation.x = 0;
	mesh.rotation.z = 0;
	if (dx * dx + dz * dz < 1e-8) return;
	mesh.rotation.y = Math.atan2(dx, dz);
}
const HOVER_MIN_MS = 50;
// Synthetic pointer event at a window point (ray drags on data-gs-ray-drag widgets).
const rayPointer = (type, p, pointerId, button, buttons) => new PointerEvent(type, {
	bubbles: true, cancelable: true, composed: true, pointerId, pointerType: 'mouse',
	isPrimary: true, button, buttons, clientX: p.x, clientY: p.y
});
// Scroll a box from the ray and tell its listeners right away. During an
// immersive session the page does not render, so the browser's own (async,
// frame-aligned) 'scroll' event can be held back for as long as you are in
// VR. The Code tab's highlight layer follows its textarea on 'scroll', so the
// painted code never moved. A synchronous synthetic event keeps every
// listener (and the window repaint) in step.
export function scrollBoxTo(el, top, left) {
	const t0 = el.scrollTop, l0 = el.scrollLeft;
	if (top !== undefined) el.scrollTop = top;
	if (left !== undefined) el.scrollLeft = left;
	if (el.scrollTop === t0 && el.scrollLeft === l0) return false;
	el.dispatchEvent(new Event('scroll'));
	return true;
}
const ACTIONABLE = 'button, a, label, select, input, textarea, summary, [data-action], [role="button"], [role="radio"], [role="tab"], [role="option"], [role="listbox"], .menu-btn, .gs-xr-select-option';
const SOURCE_CLASS = 'html-in-canvas-source';
let htmlTextFieldFocus = null;

export function setHtmlTextFieldFocusHandler(fn) {
	htmlTextFieldFocus = typeof fn === 'function' ? fn : null;
}

export function isHtmlTextField(el) {
	if (!el) return false;
	if (el instanceof HTMLTextAreaElement) return !el.readOnly;
	if (el instanceof HTMLInputElement) {
		const skip = ['button', 'submit', 'reset', 'checkbox', 'radio', 'range', 'file', 'color', 'image', 'hidden'];
		return !skip.includes(el.type) && !el.readOnly;
	}
	return false;
}

/**
 * @param {object} deps
 * @param {typeof import('three')} deps.THREE
 * @param {(el: Element, canvas: HTMLCanvasElement, opts?: object) => {width:number,height:number}} deps.paint
 * @param {(field: HTMLElement, win: object) => void} [deps.onTextFieldFocus]
 * @param {(win: object, el: Element, field: Element|null) => void} [deps.onActivate]  after any forwarded click
 */
export function createVrWindowManager({ THREE, paint, onTextFieldFocus, onActivate }) {
	const windows = [];

	function createWindow({
		name,
		source,
		parent,
		distance = VR_WINDOW_DISTANCE,
		pixelScale = 1.5,
		maxSize = 1400,
		renderOrder = 0,
		depthTest = true,
		blocked = () => false
	}) {
		const canvas = document.createElement('canvas');
		canvas.width = 4;
		canvas.height = 4;
		const texture = new THREE.CanvasTexture(canvas);
		texture.minFilter = THREE.LinearFilter;
		texture.magFilter = THREE.LinearFilter;
		texture.colorSpace = THREE.SRGBColorSpace;
		const material = new THREE.MeshBasicMaterial({
			map: texture,
			transparent: true,
			side: THREE.DoubleSide,
			depthTest,
			depthWrite: depthTest,
			// Exact CSS colours: no tone mapping on UI (it lifted the darks and
			// cut the contrast of the old panels).
			toneMapped: false,
			// Unlit, and no scene fog either: a dark, foggy scene must not dim
			// or tint the windows.
			fog: false
		});
		const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), material);
		mesh.name = 'vrWindow:' + name;
		mesh.visible = false;
		mesh.renderOrder = renderOrder;
		mesh.userData.vrWindow = name;
		if (parent) parent.add(mesh);

		const win = {
			name,
			source,
			mesh,
			canvas,
			texture,
			distance,
			pixelScale,
			maxSize,
			blocked,
			widthM: 0,
			heightM: 0,
			paints: 0,
			_dirty: true,
			_paintAt: -Infinity,
			_observer: null,
			_hover: [null, null],
			_hoverAt: [0, 0],
			_hoverUv: [null, null],
			drag: [null, null],
			get visible() { return mesh.visible; },
			userPlaced: false
		};
		const markDirty = () => { win._dirty = true; };
		win.markDirty = markDirty;
		const EVENTS = ['scroll', 'input', 'change', 'focusin', 'focusout', 'load', 'error'];

		// Swap the painted DOM (e.g. the in-app dialog window also hosts the
		// Community publish card). Detach the old source if the window is up.
		win.setSource = (el) => {
			if (!el || el === source) return;
			const was = mesh.visible;
			if (was) win.setVisible(false);
			source = el;
			win.source = el;
			if (was) win.setVisible(true);
		};

		// When the WICG HTML-in-Canvas API is present, wrap the source in the
		// paint canvas so drawElementImage can snapshot the same node. The
		// canvas stays in the viewport (behind the WebGL view) so the browser
		// can record a paint. Do not wrap during an immersive session: Quest
		// (and some other WebXR browsers) may expose drawElementImage but not
		// reliably lay out canvas descendants, so getBoundingClientRect used
		// for ray hit-testing goes empty and controller/hand clicks no-op.
		// The walker + off-screen .html-in-canvas-source path is the proven
		// XR mapping. Desktop layout is restored on hide.
		const immersiveXr = () => !!(
			document.body.classList.contains('gs-xr-presenting')
			|| document.body.classList.contains('gs-cardboard-active')
		);
		const wrapNative = (el) => {
			if (!supportsNativeHtmlInCanvas() || !el) return;
			if (immersiveXr()) return;
			if (el.parentElement === canvas) return;
			enableNativeHtmlInCanvasHost(canvas);
			win._homeParent = el.parentNode;
			win._homeNext = el.nextSibling;
			if (win._homeParent) win._homeParent.insertBefore(canvas, el);
			else document.body.appendChild(canvas);
			el.setAttribute('drawable', '');
			canvas.appendChild(el);
			if (!win._onNativePaint) {
				win._onNativePaint = () => markDirty();
				canvas.addEventListener('paint', win._onNativePaint);
			}
		};
		const unwrapNative = (el) => {
			if (!el) return;
			el.removeAttribute('drawable');
			if (win._homeParent) {
				if (canvas.parentNode === win._homeParent) {
					win._homeParent.insertBefore(el, canvas);
					canvas.remove();
				} else {
					win._homeParent.insertBefore(el, win._homeNext);
					if (canvas.parentNode) canvas.remove();
				}
			} else if (el.parentElement === canvas) {
				document.body.appendChild(el);
				if (canvas.parentNode) canvas.remove();
			}
			win._homeParent = win._homeNext = null;
		};

		win.setVisible = (on) => {
			on = !!on;
			if (on && !immersiveXr()) wrapNative(source);
			else unwrapNative(source);
			source.classList.toggle(SOURCE_CLASS, on);
			if (on && !win._observer) {
				win._observer = new MutationObserver(markDirty);
				win._observer.observe(source, { subtree: true, childList: true, characterData: true, attributes: true });
				for (const ev of EVENTS) source.addEventListener(ev, markDirty, true);
			} else if (!on && win._observer) {
				win._observer.disconnect();
				win._observer = null;
				for (const ev of EVENTS) source.removeEventListener(ev, markDirty, true);
				for (let i = 0; i < 2; i++) win.setHover(i, null);
				win.drag[0] = win.drag[1] = null;
			}
			const was = mesh.visible;
			mesh.visible = on;
			if (on && !was) win.tick(true);
		};

		// Same CSS px -> metre scale for every window; head-locked windows are
		// scaled by distance so they read at the same angular size.
		win.layout = (cssW, cssH) => {
			const k = VR_PX_TO_M * (win.distance / VR_WINDOW_DISTANCE);
			const w = Math.max(0.01, cssW * k);
			const h = Math.max(0.01, cssH * k);
			if (Math.abs(w - win.widthM) > 0.0005 || Math.abs(h - win.heightM) > 0.0005) {
				win.widthM = w;
				win.heightM = h;
				mesh.scale.set(w, h, 1);
				if (win.onResize) win.onResize(w, h);
			}
		};

		// Live media (the 📷 camera preview): a <video> or preview <canvas> inside
		// the window is shown as its own Video/CanvasTexture quad on top of the painted window, at
		// the element's box, so the picture moves at camera frame rate while
		// the rest of the window keeps its dirty-driven repaints. The quad is
		// a child of the window mesh (not raycast: hits use the window mesh
		// only), so clicks still land on the DOM under it.
		win._live = null;
		win.setLiveMedia = (el) => {
			if (win._live && win._live.el === el) return;
			if (win._live) {
				mesh.remove(win._live.mesh);
				win._live.texture.dispose();
				win._live.mesh.material.dispose();
				win._live.mesh.geometry.dispose();
				win._live = null;
			}
			if (!el) { markDirty(); return; }
			const tex = el instanceof HTMLVideoElement ? new THREE.VideoTexture(el) : new THREE.CanvasTexture(el);
			tex.colorSpace = THREE.SRGBColorSpace;
			tex.minFilter = THREE.LinearFilter;
			tex.magFilter = THREE.LinearFilter;
			const quad = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({
				map: tex, side: THREE.DoubleSide, depthTest, depthWrite: false, toneMapped: false, fog: false
			}));
			quad.name = 'vrWindowLive:' + name;
			quad.visible = false;
			quad.renderOrder = renderOrder + 1;
			quad.raycast = () => {};
			mesh.add(quad);
			win._live = { el, mesh: quad, texture: tex };
			markDirty();
		};
		win.updateLive = () => {
			const live = win._live;
			if (!live) return false;
			const el = live.el;
			const quad = live.mesh;
			const src = source.getBoundingClientRect();
			let r = el.isConnected && source.contains(el) && !el.closest('[hidden]') ? el.getBoundingClientRect() : null;
			if (r && (r.width < 2 || r.height < 2 || src.width < 2 || src.height < 2)) r = null;
			const isVideo = el instanceof HTMLVideoElement;
			if (r && (isVideo || el instanceof HTMLCanvasElement)) {
				// object-fit: contain (a preview canvas is sized to the video it shows)
				const vw = isVideo ? el.videoWidth : el.width, vh = isVideo ? el.videoHeight : el.height;
				if (!vw || !vh || (isVideo ? el.readyState < 2 : !el._gsFrame)) r = null;
				else {
					const k = Math.min(r.width / vw, r.height / vh);
					const w = vw * k, h = vh * k;
					r = { left: r.left + (r.width - w) / 2, top: r.top + (r.height - h) / 2, width: w, height: h };
				}
			}
			if (r) {
				// Clip to the window (the panel never scrolls, so that is enough).
				const left = Math.max(r.left, src.left), top = Math.max(r.top, src.top);
				const right = Math.min(r.left + r.width, src.right), bottom = Math.min(r.top + r.height, src.bottom);
				if (right - left < 2 || bottom - top < 2) r = null;
			}
			if (!r) { quad.visible = false; return false; }
			// A canvas preview (photoCapture.js draws the hidden camera video into
			// it from the render loop): upload each new frame. Not tied to the
			// page's rAF / requestVideoFrameCallback, which stop inside XR.
			if (!isVideo && el._gsFrame !== live.frame) { live.frame = el._gsFrame; live.texture.needsUpdate = true; }
			const cx = r.left + r.width / 2 - src.left, cy = r.top + r.height / 2 - src.top;
			quad.position.set(cx / src.width - 0.5, 0.5 - cy / src.height, 0.002);
			const mirror = el.classList && el.classList.contains('gs-cam-mirror') ? -1 : 1;
			quad.scale.set(mirror * r.width / src.width, r.height / src.height, 1);
			quad.visible = true;
			return true;
		};

		win.tick = (force = false, now = performance.now()) => {
			if (!mesh.visible) return false;
			if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
				if (win._live) win.updateLive();
				return false;
			}
			if (win._live) win.updateLive();
			if (!force) {
				const since = now - win._paintAt;
				if (win._dirty ? since < HTML_PAINT_MIN_MS : since < HTML_PAINT_IDLE_MS) return false;
				// A minimized / display:none source has no box to paint.
				if (source && (source.clientWidth < 2 || source.clientHeight < 2)) return false;
			}
			win._paintAt = now;
			win._dirty = false;
			try {
				const m = paint(source, canvas, { pixelScale: win.pixelScale, maxSize: win.maxSize, opaque: true });
				// A canvas that changed size can't be re-uploaded into the old GPU
				// texture (immutable storage in WebGL2): drop it so three.js
				// allocates one at the new size (e.g. the HUD growing to show mic status).
				if (canvas.width !== win._texW || canvas.height !== win._texH) {
					if (win._texW !== undefined) texture.dispose();
					win._texW = canvas.width;
					win._texH = canvas.height;
				}
				texture.needsUpdate = true;
				win.paints++;
				if (m && m.width > 0) win.layout(m.width, m.height);
			} catch (err) {
				console.warn(`VR window "${name}" paint failed:`, err);
			}
			return true;
		};

		win.pointFromUV = (uv) => {
			if (!uv) return null;
			const rect = source.getBoundingClientRect();
			if (rect.width < 2 || rect.height < 2) return null;
			return {
				x: rect.left + uv.x * rect.width,
				y: rect.top + (1 - uv.y) * rect.height,
				localX: uv.x * rect.width,
				localY: (1 - uv.y) * rect.height
			};
		};

		// Smallest visible box under the point. Positioned ancestors with a
		// numeric z-index (the hamburger list is z-index 40) outrank in-flow
		// content underneath, matching CSS stacking; at the same stack level,
		// later / smaller nodes still win. Checks the cheap box first, reads
		// computed style only for boxes containing the point, and skips the
		// inside of clipping boxes the point is not in.
		win.elementAt = (x, y) => {
			let best = null;
			let bestArea = Infinity;
			let bestZ = -Infinity;
			const stackZ = (style, inheritedZ) => {
				if (style && style.position !== 'static' && style.zIndex !== 'auto') {
					const z = parseInt(style.zIndex, 10);
					if (!Number.isNaN(z)) return z;
				}
				return inheritedZ;
			};
			const visit = (el, inheritedZ) => {
				for (const child of el.children) {
					const r = child.getBoundingClientRect();
					const inside = r.width > 0 && r.height > 0 && x >= r.left && y >= r.top && x <= r.right && y <= r.bottom;
					let style = null;
					let z = inheritedZ;
					if (inside) {
						style = getComputedStyle(child);
						z = stackZ(style, inheritedZ);
						if (style.display !== 'none' && style.visibility !== 'hidden') {
							const area = r.width * r.height;
							if (z > bestZ || (z === bestZ && area <= bestArea)) {
								best = child;
								bestArea = area;
								bestZ = z;
							}
						}
					}
					if (child.children.length === 0) continue;
					if (!inside && r.width > 0 && r.height > 0) {
						style = style || getComputedStyle(child);
						z = stackZ(style, inheritedZ);
						if (style.overflowX !== 'visible' && style.overflowY !== 'visible') continue;
					} else if (!inside) {
						style = style || getComputedStyle(child);
						z = stackZ(style, inheritedZ);
					}
					visit(child, z);
				}
			};
			visit(source, 0);
			return best;
		};

		win.elementAtUV = (uv) => {
			const p = win.pointFromUV(uv);
			return p ? win.elementAt(p.x, p.y) : null;
		};

		win.scrollableAt = (el) => {
			for (let node = el; node && source.contains(node); node = node.parentElement) {
				const style = getComputedStyle(node);
				const oy = style.overflowY;
				const ox = style.overflowX;
				const canY = (oy === 'auto' || oy === 'scroll' || oy === 'overlay') && node.scrollHeight > node.clientHeight + 1;
				const canX = (ox === 'auto' || ox === 'scroll' || ox === 'overlay') && node.scrollWidth > node.clientWidth + 1;
				if (canY || canX) return { el: node, canX, canY };
				if (node === source) break;
			}
			return null;
		};

		win.actionableAt = (el) => {
			if (!el || blocked(el)) return null;
			const a = el.closest(ACTIONABLE);
			return a && source.contains(a) ? a : null;
		};

		// Ray hover: one .gs-ray-hover element per hand, recomputed at most every
		// HOVER_MIN_MS and only when the ray moved on the window.
		win.setHover = (hand, uv, now = performance.now()) => {
			let target = null;
			if (uv) {
				const last = win._hoverUv[hand];
				const moved = !last || Math.abs(last.x - uv.x) * source.clientWidth > 2 || Math.abs(last.y - uv.y) * source.clientHeight > 2;
				if (!moved || now - win._hoverAt[hand] < HOVER_MIN_MS) return win._hover[hand];
				win._hoverAt[hand] = now;
				win._hoverUv[hand] = { x: uv.x, y: uv.y };
				target = win.actionableAt(win.elementAtUV(uv));
			} else {
				win._hoverUv[hand] = null;
			}
			const prev = win._hover[hand];
			if (prev === target) return target;
			win._hover[hand] = target;
			if (prev && prev !== win._hover[1 - hand]) prev.classList.remove('gs-ray-hover');
			if (target) target.classList.add('gs-ray-hover');
			return target;
		};

		win.click = (uv) => {
			const p = win.pointFromUV(uv);
			if (!p) return null;
			const el = win.elementAt(p.x, p.y);
			if (!el || blocked(el)) return null;
			if (isXrSelectElement(el)) {
				const opt = el.closest('.gs-xr-select-option, [role="option"]');
				if (opt && opt.getAttribute('aria-disabled') !== 'true') opt.click();
				else closeXrSelect();
				if (onActivate) onActivate(win, el, null);
				win.tick(true);
				return el;
			}
			const label = el.closest('label');
			let field = el.closest('input, textarea, select');
			if (!field && label) field = label.control || label.querySelector('input, textarea, select');
			if (field && !source.contains(field)) field = null;
			if (field && field.disabled) return null;
			if (field instanceof HTMLSelectElement && field.options.length > 0) {
				// Native <select> menus are not in the painted texture. Open a
				// DOM listbox inside this window source so the walker / ray can hit it.
				activateSelectInXr(field, source);
			} else if (isXrSelectElement(el)) {
				const opt = el.closest('.gs-xr-select-option, [role="option"]');
				if (opt && !opt.disabled) opt.click();
				else if (el.closest('#gs-xr-select-popup-backdrop') || el.id === 'gs-xr-select-popup-backdrop') closeXrSelect();
			} else if (field instanceof HTMLInputElement && field.type === 'range') {
				const r = field.getBoundingClientRect();
				const t = r.width > 0 ? Math.min(1, Math.max(0, (p.x - r.left) / r.width)) : 0;
				const min = Number(field.min || 0);
				const max = Number(field.max || 100);
				field.value = String(min + t * (max - min));
				field.dispatchEvent(new Event('input', { bubbles: true }));
				field.dispatchEvent(new Event('change', { bubbles: true }));
			} else if (field instanceof HTMLInputElement && (field.type === 'checkbox' || field.type === 'radio')) {
				if (field.type === 'radio') field.checked = true;
				else field.checked = !field.checked;
				field.dispatchEvent(new Event('input', { bubbles: true }));
				field.dispatchEvent(new Event('change', { bubbles: true }));
			} else if (isHtmlTextField(field)) {
				if (onTextFieldFocus) onTextFieldFocus(field, win);
			} else {
				const actionEl = el.closest(ACTIONABLE) || el;
				if (actionEl.disabled) return null;
				// SVG menu buttons (menuSystem.js) listen on the <g>/<svg>; a click
				// event at the real point reaches them like a mouse click.
				actionEl.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, view: window, clientX: p.x, clientY: p.y }));
			}
			if (onActivate) onActivate(win, el, field);
			win.tick(true);
			return field || el;
		};

		// A widget that needs its own drag (the Env tab's origin gizmo, marked
		// data-gs-ray-drag) gets pointer events while the trigger is held.
		// A pinch or trigger that starts on a scrollable section scrolls that
		// section instead of moving the window. A small movement still clicks.
		// Anywhere else, the caller moves the window; a quick press clicks.
		win.beginDrag = (hand, uv) => {
			const p = win.pointFromUV(uv);
			if (!p) return false;
			const el = win.elementAt(p.x, p.y);
			if (!el || blocked(el)) return false;
			const dragTarget = el.closest('[data-gs-ray-drag]');
			if (dragTarget && source.contains(dragTarget)) {
				const pointerId = 20 + hand;
				win.drag[hand] = { uv: { x: uv.x, y: uv.y }, pointerTarget: dragTarget, pointerId, moved: true };
				dragTarget.dispatchEvent(rayPointer('pointerdown', p, pointerId, 0, 1));
				markDirty();
				return true;
			}
			const scroll = win.scrollableAt(el);
			if (!scroll) return false;
			win.drag[hand] = {
				uv: { x: uv.x, y: uv.y },
				scroller: scroll.el,
				canX: scroll.canX,
				canY: scroll.canY,
				startX: p.localX,
				startY: p.localY,
				originTop: scroll.el.scrollTop,
				originLeft: scroll.el.scrollLeft,
				moved: false
			};
			return true;
		};

		win.moveDrag = (hand, uv) => {
			const d = win.drag[hand];
			if (d && d.pointerTarget) {
				const p = win.pointFromUV(uv);
				if (p) d.pointerTarget.dispatchEvent(rayPointer('pointermove', p, d.pointerId, -1, 1));
				d.uv = { x: uv.x, y: uv.y };
				markDirty();
				return;
			}
			if (!d || !d.scroller.isConnected) { win.drag[hand] = null; return; }
			const p = win.pointFromUV(uv);
			if (!p) return;
			const dx = p.localX - d.startX;
			const dy = p.localY - d.startY;
			if (!d.moved && (Math.abs(dx) > SCROLL_DRAG_PX || Math.abs(dy) > SCROLL_DRAG_PX)) d.moved = true;
			if (!d.moved) return;
			scrollBoxTo(d.scroller, d.canY ? d.originTop - dy : undefined, d.canX ? d.originLeft - dx : undefined);
			markDirty();
		};

		win.endDrag = (hand) => {
			const d = win.drag[hand];
			if (!d) return;
			win.drag[hand] = null;
			if (d.pointerTarget) {
				const p = win.pointFromUV(d.uv);
				d.pointerTarget.dispatchEvent(rayPointer('pointerup', p || { x: 0, y: 0 }, d.pointerId, 0, 0));
				win.tick(true);
				return;
			}
			if (!d.moved) win.click(d.uv);
			else win.tick(true);
		};

		// Drop a ray drag without clicking and without moving the window.
		win.cancelDrag = (hand) => {
			const d = win.drag[hand];
			if (!d) return;
			win.drag[hand] = null;
			if (d.pointerTarget) {
				const p = win.pointFromUV(d.uv);
				d.pointerTarget.dispatchEvent(rayPointer('pointercancel', p || { x: 0, y: 0 }, d.pointerId, 0, 0));
			}
		};

		// The large visible list in this window (chat log, active tab list).
		win.primaryScroller = () => {
			let best = null;
			let bestArea = 0;
			const nodes = source.querySelectorAll('*');
			for (const node of nodes) {
				if (!(node instanceof HTMLElement) || node.closest('[hidden]')) continue;
				const style = getComputedStyle(node);
				if (style.display === 'none' || style.visibility === 'hidden') continue;
				const oy = style.overflowY;
				if (oy !== 'auto' && oy !== 'scroll' && oy !== 'overlay') continue;
				if (node.scrollHeight <= node.clientHeight + 1) continue;
				const r = node.getBoundingClientRect();
				if (r.width < 8 || r.height < 8) continue;
				const area = r.width * r.height;
				if (area > bestArea) { best = node; bestArea = area; }
			}
			return best;
		};

		// Something under the ray that scrolls vertically (thumbstick target).
		win.verticalScrollerAt = (uv) => {
			const el = win.elementAtUV(uv);
			if (!el || blocked(el)) return null;
			for (let node = el; node && source.contains(node); node = node.parentElement) {
				const s = win.scrollableAt(node);
				if (!s) return null;
				if (s.canY) return s.el;
				if (s.el === source) return null;
				node = s.el; // only scrolls sideways: keep looking further out
			}
			return null;
		};

		// Thumbstick scroll of whatever scrolls under the ray (clamped by the
		// browser to the content). Sub-pixel steps are accumulated so a light
		// push still scrolls smoothly at 72-120 Hz.
		win._scrollCarry = 0;
		win.scrollAt = (uv, dy) => {
			const el = win.verticalScrollerAt(uv);
			if (!el) return false;
			win._scrollCarry += dy;
			const step = Math.trunc(win._scrollCarry);
			if (!step) return false;
			win._scrollCarry -= step;
			const moved = scrollBoxTo(el, el.scrollTop + step);
			if (moved) markDirty();
			else win._scrollCarry = 0;
			return moved;
		};

		windows.push(win);
		return win;
	}

	return {
		windows,
		createWindow,
		byMesh(mesh) { return windows.find((w) => w.mesh === mesh) || null; },
		byName(name) { return windows.find((w) => w.name === name) || null; },
		tickAll(now = performance.now()) { for (const w of windows) w.tick(false, now); },
		anyDragging() { return windows.some((w) => w.drag[0] || w.drag[1]); }
	};
}

// Scene HTML panels and GS's own VR windows. Scene panels stay hidden until
// an immersive session; built-in windows keep their own visibility. A held
// trigger drags the panel with the controller; a quick press clicks.
const VR_PANEL_CLICK_MS = 800;
export const VR_PANEL_CLICK_MOVE = 0.03;

export function createVrHtmlPanelBinder(THREE) {
	const panels = [];
	const raycaster = new THREE.Raycaster();
	// Built-in windows live on the menu layer, scene panels on the default
	// layer. The list below is already only these panels.
	raycaster.layers.enableAll();
	const origin = new THREE.Vector3();
	const dir = new THREE.Vector3();
	const world = new THREE.Vector3();
	const camPos = new THREE.Vector3();
	let presenting = false;

	function clickAt(element, uv) {
		if (!element || !uv) return;
		const root = element.getBoundingClientRect();
		if (root.width < 2 || root.height < 2) return;
		const x = root.left + Math.min(1, Math.max(0, uv.x)) * root.width;
		const y = root.top + Math.min(1, Math.max(0, 1 - uv.y)) * root.height;
		const stack = [element, ...element.querySelectorAll('button, a, label, input, textarea, summary, [role="button"]')];
		for (let i = stack.length - 1; i >= 0; i--) {
			const r = stack[i].getBoundingClientRect();
			if (x >= r.left && x <= r.right && y >= r.top && y <= r.bottom) {
				const node = stack[i];
				const field = node.closest?.('input, textarea') || node;
				if (isHtmlTextField(field) && element.contains(field)) {
					if (htmlTextFieldFocus) htmlTextFieldFocus(field);
					return;
				}
				node.click();
				return;
			}
		}
	}

	function shown(mesh) {
		for (let o = mesh; o; o = o.parent) if (!o.visible) return false;
		return true;
	}

	function hit(controller) {
		const live = panels.filter((p) => p.mesh && shown(p.mesh) && (!p.canGrab || p.canGrab()));
		if (!live.length) return null;
		origin.setFromMatrixPosition(controller.matrixWorld);
		dir.set(0, 0, -1).transformDirection(controller.matrixWorld);
		raycaster.set(origin, dir);
		const hits = raycaster.intersectObjects(live.map((p) => p.mesh), false);
		const h = hits.find((item) => item.uv);
		if (!h) return null;
		const panel = live.find((p) => p.mesh === h.object);
		return panel ? { panel, uv: h.uv, distance: h.distance } : null;
	}

	return {
		// manageVisibility: scene panels hide until an immersive session.
		// Built-in windows pass false and keep their own setVisible.
		// faceUser: scene planes flip toward the camera. Built-in windows
		// already face the user (lookAt in the frame loop, or head-locked).
		// onRelease({ quick, uv, moved }) replaces the default HTML click.
		bind(mesh, { element, manageVisibility = true, faceUser = true, onRelease, canGrab } = {}) {
			if (!mesh) return () => {};
			if (manageVisibility) mesh.visible = presenting;
			const rec = {
				mesh, element: element || null, grab: null,
				manageVisibility: manageVisibility !== false,
				faceUser: faceUser !== false,
				onRelease, canGrab
			};
			panels.push(rec);
			return () => {
				const i = panels.indexOf(rec);
				if (i >= 0) panels.splice(i, 1);
			};
		},
		setPresenting(on) {
			presenting = !!on;
			for (const p of panels) {
				if (!on) p.grab = null;
				if (p.manageVisibility && p.mesh) p.mesh.visible = presenting;
			}
		},
		// True when this trigger press grabbed a panel (closer than `blockedBy`).
		tryGrab(controller, index, blockedBy = Infinity) {
			const found = hit(controller);
			if (!found || found.distance >= blockedBy || found.panel.grab) return false;
			const mesh = found.panel.mesh;
			mesh.getWorldPosition(world);
			controller.worldToLocal(world);
			found.panel.grab = {
				controller, index, offset: world.clone(), uv: found.uv.clone(),
				start: performance.now(), moved: 0,
				startPosition: mesh.position.clone(),
				startQuaternion: mesh.quaternion.clone()
			};
			return true;
		},
		// Let go of a grab without the release click, and put a window that
		// barely moved back where it was.
		cancelGrab(controller) {
			const rec = panels.find((p) => p.grab && p.grab.controller === controller);
			if (!rec) return false;
			const g = rec.grab;
			rec.grab = null;
			if (g.moved < VR_PANEL_CLICK_MOVE) {
				rec.mesh.position.copy(g.startPosition);
				rec.mesh.quaternion.copy(g.startQuaternion);
			}
			return true;
		},
		tryRelease(controller) {
			const rec = panels.find((p) => p.grab && p.grab.controller === controller);
			if (!rec) return false;
			const g = rec.grab;
			rec.grab = null;
			const quick = g.moved < VR_PANEL_CLICK_MOVE && performance.now() - g.start < VR_PANEL_CLICK_MS;
			if (g.moved < VR_PANEL_CLICK_MOVE) {
				rec.mesh.position.copy(g.startPosition);
				rec.mesh.quaternion.copy(g.startQuaternion);
			}
			if (rec.onRelease) rec.onRelease({ quick, uv: g.uv, moved: g.moved });
			else if (quick) clickAt(rec.element, g.uv);
			return true;
		},
		isGrabbed(mesh) { return panels.some((p) => p.mesh === mesh && p.grab); },
		anyGrabbed() { return panels.some((p) => p.grab); },
		list() {
			return panels.map((p) => ({
				name: p.mesh ? p.mesh.name : '',
				manageVisibility: p.manageVisibility
			}));
		},
		update(camera) {
			if (!camera) return;
			camera.getWorldPosition(camPos);
			for (const rec of panels) {
				const g = rec.grab;
				if (!g) continue;
				world.copy(g.offset);
				g.controller.localToWorld(world);
				const parent = rec.mesh.parent;
				if (parent) parent.worldToLocal(world);
				g.moved += rec.mesh.position.distanceTo(world);
				rec.mesh.position.copy(world);
				if (rec.faceUser) {
					faceMeshYawOnly(rec.mesh, camPos);
					rec.mesh.rotateY(Math.PI);
				}
			}
		}
	};
}
