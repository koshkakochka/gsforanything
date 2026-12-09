// Shared 2.5D look: a 2D layout of raised, lit pieces under an oblique
// cabinet camera. Generators call gs['2.5d'] instead of aiming a camera.
// Depth is sheared up and to the right (~45°, scale ~0.6) so every piece
// shows a darker left wall and a bottom wall, the same way anywhere on screen.
// Thickness comes from the object's own size (a wide slab is about as deep
// as it is tall; a coin has a real rim), never from a fixed pixel count.

const SHEAR = 0.62;
const ANGLE = Math.PI / 4;
const SX = SHEAR * Math.cos(ANGLE);
const SY = SHEAR * Math.sin(ANGLE);

function parseColor(value, fallback) {
	const c = new THREE_COLOR();
	if (value == null) return c.set(fallback);
	try { return c.set(value); } catch { return c.set(fallback); }
}
let THREE_COLOR = null;

function darken(color, k) {
	return color.clone().multiplyScalar(k);
}

export function createScene25d(THREE, scene, markSystem) {
	THREE_COLOR = THREE.Color;
	const group = new THREE.Group();
	group.name = 'gs-25d-root';
	scene.add(group);
	markSystem(group);

	const amb = new THREE.AmbientLight(0xffffff, 0.28);
	const key = new THREE.DirectionalLight(0xfff4e0, 2.15);
	key.position.set(0.7, 1.8, 1.15);
	group.add(amb, key, key.target);
	markSystem(amb);
	markSystem(key);

	const pieces = new Map();
	const raycaster = new THREE.Raycaster();
	const _a = new THREE.Vector3();
	const _b = new THREE.Vector3();
	let sizeW = 800;
	let sizeH = 600;
	let userBuilt = false;
	let pressedId = null;
	let canvasHash = '';
	let sharedTex = null;
	let onPlayPointer = null;

	function ppm() {
		return 1.7 / Math.max(sizeW, sizeH, 1);
	}

	function disposePiece(piece) {
		group.remove(piece.group);
		piece.group.traverse((obj) => {
			if (obj.geometry) obj.geometry.dispose();
			const mats = obj.material ? (Array.isArray(obj.material) ? obj.material : [obj.material]) : [];
			for (const m of mats) {
				if (m && m.map && m.map !== sharedTex) m.map.dispose();
				if (m) m.dispose();
			}
		});
	}

	function bodyMaterials(color) {
		const top = darken(color, 1.12);
		const right = darken(color, 0.62);
		const left = darken(color, 0.28);
		const up = darken(color, 0.96);
		const down = darken(color, 0.32);
		const back = darken(color, 0.4);
		const m = (col) => new THREE.MeshStandardMaterial({ color: col, roughness: 0.52, metalness: 0.05 });
		// +x, -x, +y, -y, +z, -z
		return [m(right), m(left), m(up), m(down), m(top), m(back)];
	}

	function makeTopMaterial(map) {
		return new THREE.MeshStandardMaterial({
			map,
			emissiveMap: map || null,
			emissive: map ? new THREE.Color(0xffffff) : new THREE.Color(0x000000),
			emissiveIntensity: map ? 0.35 : 0,
			roughness: 0.48,
			metalness: 0.02,
			toneMapped: false,
		});
	}

	function labelTexture(wPx, hPx, color, label) {
		const canvas = document.createElement('canvas');
		const cw = Math.max(32, Math.round(Math.max(8, wPx) * 2));
		const ch = Math.max(32, Math.round(Math.max(8, hPx) * 2));
		canvas.width = cw;
		canvas.height = ch;
		const ctx = canvas.getContext('2d');
		ctx.fillStyle = '#' + color.getHexString();
		ctx.fillRect(0, 0, cw, ch);
		if (label) {
			const text = String(label);
			const maxW = cw * 0.76;
			const maxH = ch * 0.72;
			let size = Math.max(10, Math.floor(maxH));
			ctx.textAlign = 'center';
			ctx.textBaseline = 'middle';
			ctx.fillStyle = '#142033';
			while (size > 10) {
				ctx.font = `600 ${size}px sans-serif`;
				if (ctx.measureText(text).width <= maxW) break;
				size -= 1;
			}
			ctx.fillText(text, cw / 2, ch / 2);
		}
		const tex = new THREE.CanvasTexture(canvas);
		tex.colorSpace = THREE.SRGBColorSpace;
		return tex;
	}

	// The oblique shear slides each front face up and to the right by
	// depth * shear. A centered face needs twice that inset, plus a margin,
	// or the face and its label slide over the neighbor. Depth is capped so
	// the face still fills most of its cell.
	function raisedFootprint(kind, cellW, cellH, explicit) {
		const tall = kind === 'box' && cellH > cellW * 1.25 && cellW <= Math.min(sizeW, sizeH) * 0.14;
		let depth = tall ? cellW : depthPxFor(kind, cellW, cellH, explicit);
		if (kind === 'layer') return { w: cellW, h: cellH, depth, tall: false };
		const margin = Math.max(3, Math.min(cellW, cellH) * 0.06);
		const maxDepth = Math.min(
			Math.max(2, (cellW * 0.52 - margin) / (2 * SX)),
			Math.max(2, (cellH * 0.52 - margin) / (2 * SY))
		);
		depth = Math.max(2, Math.min(depth, maxDepth));
		const w = Math.max(cellW * 0.46, cellW - (2 * SX * depth + margin));
		const h = Math.max(cellH * 0.46, cellH - (2 * SY * depth + margin));
		return { w, h, depth, tall };
	}

	function liftLabel(mesh) {
		if (!mesh) return;
		mesh.renderOrder = 6;
		const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
		for (const m of mats) {
			if (!m) continue;
			m.polygonOffset = true;
			m.polygonOffsetFactor = -4;
			m.polygonOffsetUnits = -4;
			m.depthTest = true;
		}
	}

	function setPlaneUv(geo, u0, v0, u1, v1) {
		// PlaneGeometry: first vertex is local top-left, uv (0, 1).
		const uv = geo.attributes.uv;
		const uvs = [u0, v1, u1, v1, u0, v0, u1, v0];
		for (let i = 0; i < 4; i++) uv.setXY(i, uvs[i * 2], uvs[i * 2 + 1]);
		uv.needsUpdate = true;
	}

	// Thickness from the piece itself. A long low slab is about as deep as it
	// is tall. A compact block stays near a quarter of its short side so a
	// grid's walls fit in the gaps. A coin's rim is about half its diameter.
	// Nothing uses a fixed pixel depth.
	function depthPxFor(kind, wPx, hPx, explicit) {
		if (explicit != null && Number.isFinite(Number(explicit))) return Math.max(4, Number(explicit));
		const short = Math.min(wPx, hPx);
		const long = Math.max(wPx, hPx);
		const sceneShort = Math.min(sizeW, sizeH);
		const sceneSlice = sceneShort * 0.05;
		if (kind === 'token') return Math.max(short * 0.55, sceneSlice);
		if (kind === 'text') return Math.max(short * 0.36, sceneShort * 0.028);
		if (kind === 'layer') return Math.max(sceneShort * 0.018, short * 0.025);
		if (kind === 'panel') return Math.min(short * 0.1, Math.max(sceneShort * 0.04, short * 0.06));
		if (long >= short * 2.2) return Math.min(short, Math.max(sceneSlice, short * 0.92));
		return Math.min(short * 0.55, Math.max(short * 0.24, sceneSlice * 0.7));
	}

	let shadowTex = null;
	function contactShadow(wM, hM) {
		if (!shadowTex) {
			const canvas = document.createElement('canvas');
			canvas.width = 64;
			canvas.height = 64;
			const ctx = canvas.getContext('2d');
			const gdt = ctx.createRadialGradient(32, 32, 2, 32, 32, 30);
			gdt.addColorStop(0, 'rgba(0,0,0,0.5)');
			gdt.addColorStop(1, 'rgba(0,0,0,0)');
			ctx.fillStyle = gdt;
			ctx.fillRect(0, 0, 64, 64);
			shadowTex = new THREE.CanvasTexture(canvas);
		}
		const mesh = new THREE.Mesh(
			new THREE.PlaneGeometry(wM * 0.92, Math.max(hM * 0.28, wM * 0.12)),
			new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, depthWrite: false })
		);
		mesh.position.set(0, -hM * 0.46, -0.006);
		mesh.renderOrder = 1;
		mesh.raycast = () => {};
		return mesh;
	}

	function buildPiece(opts) {
		const color = parseColor(opts.color, opts.kind === 'button' ? 0x3d5afe : 0xf2c14e);
		const cellW = Math.max(4, opts.w || opts.r * 2 || 40);
		const cellH = Math.max(4, opts.h || opts.r * 2 || 40);
		const fit = raisedFootprint(opts.kind, cellW, cellH, opts.depth);
		const wPx = fit.w;
		const hPx = fit.h;
		const tall = fit.tall;
		const depthPx = fit.depth;
		const scale = ppm();
		const depthM = depthPx * scale;
		const wM = wPx * scale;
		const hM = hPx * scale;
		const g = new THREE.Group();
		g.name = 'gs-25d-piece';
		const shadow = opts.kind === 'layer' ? null : contactShadow(wM, hM);

		let body;
		let top;
		if (opts.kind === 'token') {
			const r = (opts.r || Math.min(wPx, hPx) / 2) * scale;
			body = new THREE.Mesh(
				new THREE.CylinderGeometry(r, r * 0.96, depthM, 28),
				new THREE.MeshStandardMaterial({ color: darken(color, 0.38), roughness: 0.32, metalness: 0.22 })
			);
			body.geometry.rotateX(Math.PI / 2);
			body.position.z = depthM / 2;
			top = new THREE.Mesh(new THREE.CircleGeometry(r * 0.72, 28), makeTopMaterial(labelTexture(wPx, hPx, color, opts.label)));
			top.position.z = depthM + 0.004;
			liftLabel(top);
		} else if (tall) {
			const radius = wM / 2;
			const length = Math.max(0.001, hM - wM);
			body = new THREE.Mesh(
				new THREE.CapsuleGeometry(radius, length, 6, 16),
				new THREE.MeshStandardMaterial({ color, roughness: 0.4, metalness: 0.05 })
			);
			if (opts.label) {
				top = new THREE.Mesh(new THREE.PlaneGeometry(wM * 0.62, Math.min(hM * 0.28, wM * 0.42)), makeTopMaterial(labelTexture(wPx, hPx * 0.4, color, opts.label)));
				// Cancel the oblique shift so the label stays on the face, not above it.
				top.position.set(-SX * radius, -SY * radius, radius + 0.004);
				liftLabel(top);
			}
		} else if (opts.kind === 'layer') {
			body = new THREE.Mesh(new THREE.BoxGeometry(wM, hM, depthM), bodyMaterials(color));
			body.position.z = depthM / 2;
			top = new THREE.Mesh(new THREE.PlaneGeometry(wM, hM), makeTopMaterial(labelTexture(wPx, hPx, color, '')));
			top.position.z = depthM + 0.001;
		} else {
			body = new THREE.Mesh(new THREE.BoxGeometry(wM, hM, depthM), bodyMaterials(color));
			body.position.z = depthM / 2;
			const map = opts.mapRect ? sharedTex : labelTexture(wPx, hPx, color, opts.label);
			top = new THREE.Mesh(new THREE.PlaneGeometry(wM * 0.86, hM * 0.86), makeTopMaterial(map));
			top.position.z = depthM + 0.004;
			liftLabel(top);
			if (opts.mapRect) {
				const r = opts.mapRect;
				setPlaneUv(top.geometry, r.x / sizeW, 1 - (r.y + r.h) / sizeH, (r.x + r.w) / sizeW, 1 - r.y / sizeH);
			}
		}
		if (shadow) g.add(shadow);
		g.add(body);
		if (top) g.add(top);
		g.userData.pieceId = opts.id;
		group.add(g);
		return {
			id: opts.id, kind: opts.kind, group: g, body, top, shadow,
			x: opts.x, y: opts.y, w: cellW, h: cellH, depthPx, depthM, elevate: opts.elevate || 0,
			capsule: tall, geomW: wM, geomH: hM,
			onTap: opts.onTap, fromCanvas: !!opts.fromCanvas, placeholder: !!opts.placeholder, color: opts.color, label: opts.label,
		};
	}

	function clampLayer(opts) {
		const x = Math.max(0, Math.min(sizeW - 4, opts.x || 0));
		const y = Math.max(0, Math.min(sizeH - 4, opts.y || 0));
		const w = Math.max(4, Math.min(sizeW - x, opts.w || sizeW));
		const h = Math.max(4, Math.min(sizeH - y, opts.h || sizeH));
		return { ...opts, x, y, w, h };
	}

	function restingOn(opts, selfId) {
		if (opts.elevate != null) return opts.elevate;
		const x = opts.x || 0;
		const y = opts.y || 0;
		const w = opts.w || 0;
		const h = opts.h || 0;
		let best = 0;
		for (const other of pieces.values()) {
			if (other.id === selfId || other.kind !== 'panel') continue;
			const inside = x >= other.x - 2 && y >= other.y - 2 && x + w <= other.x + other.w + 2 && y + h <= other.y + other.h + 2;
			if (inside) best = Math.max(best, other.depthPx + 6);
		}
		return best;
	}

	function place(piece, opts) {
		const scale = ppm();
		const box = piece.kind === 'layer' ? clampLayer(opts) : opts;
		const cx = (box.x || 0) + (box.w || piece.w) / 2;
		const cy = (box.y || 0) + (box.h || piece.h) / 2;
		const back = (opts.distance || 0) * Math.min(sizeW, sizeH);
		// A layer sits behind the play plane. Shift it by the shear so, after
		// the oblique projection, it stays inside the play-area rectangle.
		const shiftX = piece.kind === 'layer' ? SX * back * scale : 0;
		const shiftY = piece.kind === 'layer' ? SY * back * scale : 0;
		const elevate = piece.kind === 'panel' || piece.kind === 'layer' ? (opts.elevate || 0) : restingOn(opts, piece.id);
		piece.group.position.set((cx - sizeW / 2) * scale + shiftX, (sizeH / 2 - cy) * scale + shiftY, (elevate - back) * scale);
		piece.x = opts.x || 0;
		piece.y = opts.y || 0;
		piece.spec = { ...opts, kind: piece.kind, id: piece.id, w: opts.w || piece.w, h: opts.h || piece.h };
		piece.onTap = opts.onTap || piece.onTap;
		const pressed = pressedId === piece.id;
		piece.group.scale.z = pressed ? 0.38 : 1;
	}

	function upsert(kind, opts) {
		if (!opts.fromCanvas && !opts.placeholder) {
			userBuilt = true;
			for (const [pid, old] of [...pieces]) {
				if (!old.placeholder) continue;
				disposePiece(old);
				pieces.delete(pid);
			}
		}
		if (kind === 'layer') opts = clampLayer(opts);
		const id = opts.id != null ? String(opts.id) : kind + ':' + pieces.size;
		let piece = pieces.get(id);
		const w = opts.w || (opts.r ? opts.r * 2 : 40);
		const h = opts.h || (opts.r ? opts.r * 2 : 40);
		if (!piece || piece.kind !== kind || Math.abs(piece.w - w) > 0.5 || Math.abs(piece.h - h) > 0.5 || piece.label !== opts.label || piece.color !== opts.color) {
			if (piece) disposePiece(piece);
			piece = buildPiece({ ...opts, id, kind, w, h });
			pieces.set(id, piece);
		}
		place(piece, { ...opts, w, h });
		if (kind === 'panel') {
			for (const other of pieces.values()) {
				if (other.id === piece.id || other.kind === 'panel' || other.kind === 'layer') continue;
				if (other.spec && other.spec.elevate == null) place(other, other.spec);
			}
		}
		return { id, depth: piece.depthPx, x: piece.x, y: piece.y, w: piece.w, h: piece.h };
	}

	function clearAuto() {
		for (const [id, piece] of [...pieces]) {
			if (!piece.fromCanvas) continue;
			disposePiece(piece);
			pieces.delete(id);
		}
	}

	function clear() {
		for (const piece of pieces.values()) disposePiece(piece);
		pieces.clear();
		userBuilt = false;
		pressedId = null;
		canvasHash = '';
		group.visible = false;
	}

	function cornerColor(data, sw, sh) {
		const at = (x, y) => {
			const i = (y * sw + x) * 4;
			return [data[i], data[i + 1], data[i + 2]];
		};
		const pts = [at(1, 1), at(sw - 2, 1), at(1, sh - 2), at(sw - 2, sh - 2)];
		return [0, 1, 2].map((c) => pts.reduce((s, p) => s + p[c], 0) / pts.length);
	}

	function findRects(canvas) {
		const sw = Math.min(420, Math.max(80, Math.round(sizeW)));
		const sh = Math.max(40, Math.round(sw * sizeH / Math.max(1, sizeW)));
		const scratch = document.createElement('canvas');
		scratch.width = sw;
		scratch.height = sh;
		const ctx = scratch.getContext('2d', { willReadFrequently: true });
		ctx.drawImage(canvas, 0, 0, sw, sh);
		const data = ctx.getImageData(0, 0, sw, sh).data;
		const bg = cornerColor(data, sw, sh);
		const seen = new Uint8Array(sw * sh);
		const isFg = (x, y) => {
			const i = (y * sw + x) * 4;
			const dr = data[i] - bg[0], dg = data[i + 1] - bg[1], db = data[i + 2] - bg[2];
			return dr * dr + dg * dg + db * db > 42 * 42;
		};
		const rects = [];
		const stack = [];
		for (let y = 0; y < sh; y++) {
			for (let x = 0; x < sw; x++) {
				const start = y * sw + x;
				if (seen[start] || !isFg(x, y)) continue;
				let minX = x, maxX = x, minY = y, maxY = y, count = 0;
				stack.push(start);
				seen[start] = 1;
				while (stack.length) {
					const q = stack.pop();
					const qx = q % sw;
					const qy = (q / sw) | 0;
					count++;
					if (qx < minX) minX = qx;
					if (qx > maxX) maxX = qx;
					if (qy < minY) minY = qy;
					if (qy > maxY) maxY = qy;
					const tryN = (nx, ny, nq) => {
						if (nx < 0 || ny < 0 || nx >= sw || ny >= sh || seen[nq] || !isFg(nx, ny)) return;
						seen[nq] = 1;
						stack.push(nq);
					};
					tryN(qx - 1, qy, q - 1);
					tryN(qx + 1, qy, q + 1);
					tryN(qx, qy - 1, q - sw);
					tryN(qx, qy + 1, q + sw);
				}
				const bw = maxX - minX + 1;
				const bh = maxY - minY + 1;
				if (count < 10 || bw < 2 || bh < 2) continue;
				rects.push({ minX, minY, maxX, maxY, fill: count / (bw * bh) });
			}
		}
		const sx = sizeW / sw;
		const sy = sizeH / sh;
		let out = rects.map((r) => ({
			x: r.minX * sx, y: r.minY * sy,
			w: (r.maxX - r.minX + 1) * sx, h: (r.maxY - r.minY + 1) * sy,
			fill: r.fill,
		}));
		out.sort((a, b) => a.y - b.y || a.x - b.x);
		const merged = [];
		for (const r of out) {
			const prev = merged[merged.length - 1];
			const texty = r.fill < 0.72 && r.h < sizeH * 0.12;
			if (prev && texty && prev.fill < 0.72 && Math.abs((prev.y + prev.h / 2) - (r.y + r.h / 2)) < Math.max(prev.h, r.h) * 0.6 && r.x - (prev.x + prev.w) < Math.max(prev.h, r.h) * 0.8) {
				const x1 = Math.min(prev.x, r.x);
				const y1 = Math.min(prev.y, r.y);
				const x2 = Math.max(prev.x + prev.w, r.x + r.w);
				const y2 = Math.max(prev.y + prev.h, r.y + r.h);
				prev.x = x1; prev.y = y1; prev.w = x2 - x1; prev.h = y2 - y1; prev.fill = Math.min(prev.fill, r.fill);
			} else merged.push({ ...r });
		}
		return merged.filter((r) => r.w >= 10 && r.h >= 10);
	}

	function depthFor(rect, rects) {
		let gap = Math.min(rect.w, rect.h);
		for (const other of rects) {
			if (other === rect) continue;
			const dx = Math.max(0, Math.max(rect.x, other.x) - Math.min(rect.x + rect.w, other.x + other.w));
			const dy = Math.max(0, Math.max(rect.y, other.y) - Math.min(rect.y + rect.h, other.y + other.h));
			const horiz = dy < 2 && dx > 0;
			const vert = dx < 2 && dy > 0;
			if (horiz) gap = Math.min(gap, dx);
			if (vert) gap = Math.min(gap, dy);
		}
		const wanted = Math.min(rect.w, rect.h) * (rect.fill < 0.55 ? 0.12 : 0.2);
		// Side-wall screen offset is about SHEAR * depth, and must fit in the gap.
		const limit = gap > 1 ? gap * 0.85 / SHEAR : wanted;
		return Math.max(4, Math.min(wanted, limit));
	}

	function hashCanvas(canvas) {
		const s = 24;
		const c = document.createElement('canvas');
		c.width = s; c.height = s;
		const ctx = c.getContext('2d', { willReadFrequently: true });
		ctx.drawImage(canvas, 0, 0, s, s);
		const d = ctx.getImageData(0, 0, s, s).data;
		let h = 0;
		for (let i = 0; i < d.length; i += 16) h = (h * 33 + d[i] + d[i + 1] * 3 + d[i + 2] * 7) | 0;
		return String(h) + ':' + sizeW + 'x' + sizeH;
	}

	function fitFullBleedLayers(left, right, bottom, top) {
		const scale = ppm();
		for (const piece of pieces.values()) {
			if (piece.kind !== 'layer') continue;
			if (piece.w < sizeW * 0.92 || piece.h < sizeH * 0.92) continue;
			const back = (piece.spec?.distance || 0) * Math.min(sizeW, sizeH) * scale;
			piece.body.scale.set((right - left) / piece.geomW, (top - bottom) / piece.geomH, 1);
			if (piece.top) piece.top.scale.set((right - left) / piece.geomW, (top - bottom) / piece.geomH, 1);
			piece.group.position.set((left + right) / 2 + SX * back, (bottom + top) / 2 + SY * back, -back);
		}
	}

	const api = {
		get active() { return group.visible && pieces.size > 0; },
		get userBuilt() { return userBuilt; },
		setPlayPointer(fn) { onPlayPointer = fn; },
		setSize(w, h) {
			const nw = Math.max(1, Number(w) || 1);
			const nh = Math.max(1, Number(h) || 1);
			if (nw === sizeW && nh === sizeH) return;
			sizeW = nw;
			sizeH = nh;
			for (const [id, piece] of [...pieces]) {
				const spec = piece.spec;
				if (!spec) continue;
				disposePiece(piece);
				const next = buildPiece({ ...spec, id, kind: piece.kind });
				pieces.set(id, next);
				place(next, spec);
			}
		},
		raisedBox(opts = {}) { return upsert('box', opts); },
		raisedButton(opts = {}) { return upsert('button', { color: 0x3d5afe, ...opts }); },
		raisedPanel(opts = {}) { return upsert('panel', { color: 0x1c2430, label: '', ...opts }); },
		// Scenery behind the play plane. distance is a fraction of the play
		// area (0 close, 1 far) so the oblique camera shows parallax.
		layer(opts = {}) { return upsert('layer', { distance: opts.distance == null ? 0.4 : opts.distance, label: '', ...opts }); },
		hasPieces() { return pieces.size > 0; },
		presentEmpty() {
			if ([...pieces.values()].some((p) => !p.placeholder)) return;
			this.setSize(960, 540);
			const was = userBuilt;
			upsert('layer', {
				id: 'gs-empty-stage', x: 0, y: 0, w: 960, h: 540,
				color: '#243044', distance: 0.08, placeholder: true,
			});
			const piece = pieces.get('gs-empty-stage');
			if (piece) piece.placeholder = true;
			userBuilt = was;
		},
		clearPlaceholders() {
			for (const [pid, old] of [...pieces]) {
				if (!old.placeholder) continue;
				disposePiece(old);
				pieces.delete(pid);
			}
			if (!pieces.size) group.visible = false;
		},
		raisedText(opts = {}) {
			const text = String(opts.text || '');
			const size = opts.size || 28;
			const w = opts.w || Math.max(44, text.length * size * 0.62);
			const h = opts.h || Math.max(28, size * 1.4);
			return upsert('text', { ...opts, w, h, label: text, color: opts.color || 0xf4f1e8 });
		},
		token(opts = {}) {
			const r = opts.r || 16;
			return upsert('token', { ...opts, x: (opts.x || 0) - r, y: (opts.y || 0) - r, w: r * 2, h: r * 2, r });
		},
		extrudeCanvas(canvas, cssW, cssH) {
			if (userBuilt || !canvas) return;
			api.setSize(cssW, cssH);
			if (!sharedTex) {
				sharedTex = new THREE.CanvasTexture(canvas);
				sharedTex.colorSpace = THREE.SRGBColorSpace;
			}
			sharedTex.image = canvas;
			sharedTex.needsUpdate = true;
			const hash = hashCanvas(canvas);
			if (hash === canvasHash && pieces.size) return;
			canvasHash = hash;
			clearAuto();
			const rects = findRects(canvas);
			rects.forEach((r, i) => {
				const depth = depthFor(r, rects);
				upsert('box', {
					id: 'cv:' + Math.round(r.x) + ':' + Math.round(r.y) + ':' + Math.round(r.w) + ':' + Math.round(r.h),
					x: r.x, y: r.y, w: r.w, h: r.h, depth,
					color: r.fill < 0.55 ? 0xe7e2d6 : 0xf7f4ea,
					mapRect: r,
					fromCanvas: true,
				});
			});
			userBuilt = false;
		},
		frame(camera) {
			group.visible = pieces.size > 0;
			if (!pieces.size) return;
			if (group.userData.diorama) {
				group.position.set(0, 0, 0);
				group.quaternion.identity();
				group.scale.set(1, 1, 1);
				group.userData.diorama = false;
			}
			const scale = ppm();
			let minX = -sizeW / 2 * scale;
			let maxX = sizeW / 2 * scale;
			let minY = -sizeH / 2 * scale;
			let maxY = sizeH / 2 * scale;
			let maxZ = 0.05;
			for (const piece of pieces.values()) {
				if (piece.kind === 'layer') continue;
				const hw = piece.w * scale / 2;
				const hh = piece.h * scale / 2;
				const c = piece.group.position;
				const front = piece.capsule ? c.z + piece.depthM / 2 : c.z + piece.depthM * piece.group.scale.z;
				const back = piece.capsule ? c.z - piece.depthM / 2 : c.z;
				for (const z of [back, front]) {
					for (const x of [c.x - hw, c.x + hw]) {
						for (const y of [c.y - hh, c.y + hh]) {
							const sx = x + z * SX;
							const sy = y + z * SY;
							minX = Math.min(minX, sx);
							maxX = Math.max(maxX, sx);
							minY = Math.min(minY, sy);
							maxY = Math.max(maxY, sy);
							maxZ = Math.max(maxZ, z);
						}
					}
				}
			}
			const aspect = Math.max(0.3, camera.aspect || 1);
			let width = (maxX - minX) * 1.08;
			let height = (maxY - minY) * 1.08;
			let cx = (minX + maxX) / 2;
			let cy = (minY + maxY) / 2;
			if (width / height < aspect) width = height * aspect;
			else height = width / aspect;
			const halfW = width / 2;
			const halfH = height / 2;
			fitFullBleedLayers(cx - halfW, cx + halfW, cy - halfH, cy + halfH);
			camera.up.set(0, 1, 0);
			camera.position.set(0, 0, Math.max(4, maxZ + 3));
			camera.lookAt(0, 0, 0);
			camera.near = 0.05;
			let farBack = 0;
			for (const piece of pieces.values()) farBack = Math.max(farBack, -piece.group.position.z);
			camera.far = camera.position.z + farBack + maxZ + 3;
			camera.updateMatrixWorld(true);
			const zRef = -camera.position.z;
			const proj = new THREE.Matrix4().makeOrthographic(cx - halfW, cx + halfW, cy + halfH, cy - halfH, camera.near, camera.far);
			const shear = new THREE.Matrix4().set(
				1, 0, SX, -SX * zRef,
				0, 1, SY, -SY * zRef,
				0, 0, 1, 0,
				0, 0, 0, 1
			);
			proj.multiply(shear);
			camera.projectionMatrix.copy(proj);
			camera.projectionMatrixInverse.copy(proj).invert();
			camera.fov = 18;
			if (sharedTex) sharedTex.needsUpdate = true;
		},
		placeDiorama(camera) {
			if (!pieces.size || group.userData.diorama) return;
			group.position.set(0, 0, 0);
			group.quaternion.identity();
			group.scale.set(1, 1, 1);
			group.updateMatrixWorld(true);
			const box = new THREE.Box3().setFromObject(group);
			const size = box.getSize(new THREE.Vector3());
			const center = box.getCenter(new THREE.Vector3());
			const s = 1.4 / Math.max(size.x, size.y, size.z, 0.2);
			group.scale.setScalar(s);
			group.updateMatrixWorld(true);
			const eye = camera.getWorldPosition(new THREE.Vector3());
			const forward = new THREE.Vector3();
			camera.getWorldDirection(forward);
			forward.y = 0;
			if (forward.lengthSq() < 1e-6) forward.set(0, 0, -1);
			forward.normalize();
			group.position.copy(eye).addScaledVector(forward, 1.8).sub(center.clone().multiplyScalar(s));
			group.userData.diorama = true;
			group.visible = true;
		},
		pick(camera, ndc) {
			if (!pieces.size || !group.visible) return null;
			_a.set(ndc.x, ndc.y, -1).unproject(camera);
			_b.set(ndc.x, ndc.y, 1).unproject(camera);
			raycaster.ray.origin.copy(_a);
			raycaster.ray.direction.copy(_b).sub(_a).normalize();
			const hits = raycaster.intersectObjects(group.children, true);
			for (const hit of hits) {
				let obj = hit.object;
				while (obj && !obj.userData.pieceId) obj = obj.parent;
				if (!obj) continue;
				const piece = pieces.get(obj.userData.pieceId);
				if (!piece) continue;
				return { piece, point: hit.point };
			}
			return null;
		},
		pointer(hit, type) {
			const piece = hit && hit.piece;
			if (type === 'down' && piece) {
				pressedId = piece.id;
				piece.group.scale.z = 0.38;
				return;
			}
			if (type !== 'up' && type !== 'cancel') return;
			const id = pressedId;
			const kept = piece && piece.id === id ? piece : pieces.get(id);
			let px = kept ? kept.x + kept.w / 2 : 0;
			let py = kept ? kept.y + kept.h / 2 : 0;
			if (kept && piece && piece.id === id && hit.point) {
				const local = kept.group.worldToLocal(hit.point.clone());
				const scale = ppm();
				px = Math.min(kept.x + kept.w, Math.max(kept.x, px + local.x / scale));
				py = Math.min(kept.y + kept.h, Math.max(kept.y, py - local.y / scale));
			}
			pressedId = null;
			for (const p of pieces.values()) p.group.scale.z = 1;
			if (type !== 'up' || !kept || kept.id !== id) return;
			if (kept.fromCanvas && onPlayPointer) {
				onPlayPointer(px, py, 'down');
				onPlayPointer(px, py, 'up');
			}
			if (typeof kept.onTap === 'function') kept.onTap({ id: kept.id, x: px, y: py, kind: kept.kind });
		},
		hide() { group.visible = false; },
		clear,
		pieceList() {
			return [...pieces.values()].map((p) => ({ id: p.id, x: p.x, y: p.y, w: p.w, h: p.h, depth: p.depthPx, kind: p.kind }));
		},
	};
	return api;
}
