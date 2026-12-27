/**
 * PCVR Mixed Reality Capture (MRC).
 *
 * Off by default: no extra render passes, no webcam permission, no overlay.
 * When on, the desktop canvas is drawn from a calibrated external camera
 * (SteamVR / LIV externalcamera.cfg space, converted into Three.js WebXR
 * local-floor: both are right-handed, Y-up, metres, −Z forward).
 *
 * Depth-plane split: live Euclidean distance from that camera to the WebXR
 * HMD pose, plus a user depth offset. Scene content closer than the plane
 * is Foreground; content farther is Background.
 *
 * Output modes:
 *   spectator — full external-camera view
 *   quad      — LIV / OBS 2×2 (FG over chroma, FG alpha mask, BG, full)
 *   webcam    — chroma-keyed local camera between BG and FG
 *
 * OpenVR / SteamVR and Three.js share the same axes, so position maps 1:1.
 * Rotation in the cfg is degrees, applied as yaw (Y), pitch (X), roll (Z).
 */

export const MRC_STORAGE_KEY = 'gs.mrc.v1';
export const MRC_MODES = ['spectator', 'quad', 'webcam'];
export const MRC_MODE_LABELS = {
	spectator: 'External spectator camera',
	quad: 'Quad-View (OBS / SteamVR / LIV)',
	webcam: 'Webcam composite',
};
export const DEFAULT_CHROMA = '#00ff00';
export const DEFAULT_HMD = Object.freeze({ x: 0, y: 1.6, z: 0 });
export const FOV_MIN = 10;
export const FOV_MAX = 170;
export const NEAR_DEFAULT = 0.05;
export const FAR_DEFAULT = 100;

const DEG = Math.PI / 180;
const RAD = 180 / Math.PI;

export function clamp(n, lo, hi) {
	const v = Number(n);
	if (!Number.isFinite(v)) return lo;
	return Math.min(hi, Math.max(lo, v));
}

export function normalizeHexColor(raw, fallback = DEFAULT_CHROMA) {
	const s = String(raw || '').trim();
	const m = /^#?([0-9a-f]{6})$/i.exec(s);
	if (m) return `#${m[1].toLowerCase()}`;
	const m3 = /^#?([0-9a-f]{3})$/i.exec(s);
	if (m3) {
		const [r, g, b] = m3[1].toLowerCase().split('');
		return `#${r}${r}${g}${g}${b}${b}`;
	}
	return fallback;
}

export function hexToRgb(hex) {
	const h = normalizeHexColor(hex).slice(1);
	return {
		r: parseInt(h.slice(0, 2), 16) / 255,
		g: parseInt(h.slice(2, 4), 16) / 255,
		b: parseInt(h.slice(4, 6), 16) / 255,
	};
}

export function defaultMrcState() {
	return {
		enabled: false,
		mode: 'spectator',
		x: 0,
		y: 1.5,
		z: 2.2,
		rx: 0,
		ry: 0,
		rz: 0,
		fov: 60,
		near: NEAR_DEFAULT,
		far: FAR_DEFAULT,
		depthOffset: 0,
		chromaColor: DEFAULT_CHROMA,
		similarity: 0.5,
		smoothness: 0.08,
		spill: 0.1,
		mirror: false,
		followTracked: false,
		webcam: false,
		captureMode: false,
	};
}

export function normalizeMrcState(raw) {
	const d = defaultMrcState();
	const src = raw && typeof raw === 'object' ? raw : {};
	const mode = MRC_MODES.includes(src.mode) ? src.mode : d.mode;
	return {
		enabled: !!src.enabled,
		mode,
		x: finiteOr(src.x, d.x),
		y: finiteOr(src.y, d.y),
		z: finiteOr(src.z, d.z),
		rx: finiteOr(src.rx, d.rx),
		ry: finiteOr(src.ry, d.ry),
		rz: finiteOr(src.rz, d.rz),
		fov: clamp(finiteOr(src.fov, d.fov), FOV_MIN, FOV_MAX),
		near: Math.max(0.001, finiteOr(src.near, d.near)),
		far: Math.max(1, finiteOr(src.far, d.far)),
		depthOffset: finiteOr(src.depthOffset, d.depthOffset),
		chromaColor: normalizeHexColor(src.chromaColor, d.chromaColor),
		similarity: clamp(finiteOr(src.similarity, d.similarity), 0, 1),
		smoothness: clamp(finiteOr(src.smoothness, d.smoothness), 0.001, 1),
		spill: clamp(finiteOr(src.spill, d.spill), 0, 1),
		mirror: !!src.mirror,
		followTracked: !!src.followTracked,
		webcam: !!src.webcam,
		captureMode: !!src.captureMode,
	};
}

function finiteOr(v, fallback) {
	const n = Number(v);
	return Number.isFinite(n) ? n : fallback;
}

export function loadMrcState(storage = globalThis.localStorage) {
	try {
		const raw = storage?.getItem?.(MRC_STORAGE_KEY);
		if (!raw) return defaultMrcState();
		return normalizeMrcState(JSON.parse(raw));
	} catch {
		return defaultMrcState();
	}
}

export function saveMrcState(state, storage = globalThis.localStorage) {
	const next = normalizeMrcState(state);
	try { storage?.setItem?.(MRC_STORAGE_KEY, JSON.stringify(next)); } catch { /* blocked */ }
	return next;
}

/**
 * Parse SteamVR / LIV externalcamera.cfg.
 * Accepts key=value lines, a single row of 7–9 numbers, or JSON.
 */
export function parseExternalCameraCfg(text) {
	const src = String(text || '').replace(/^\uFEFF/, '').trim();
	if (!src) return { ok: false, error: 'The camera file is empty.' };

	if (src.startsWith('{')) {
		try {
			const obj = JSON.parse(src);
			return cfgFromObject(obj);
		} catch {
			return { ok: false, error: 'The camera file is not valid JSON.' };
		}
	}

	const kv = {};
	let kvHits = 0;
	for (const line of src.split(/\r?\n/)) {
		const trimmed = line.replace(/#.*$/, '').trim();
		if (!trimmed) continue;
		const m = /^([A-Za-z]+)\s*[=:]\s*([+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?)\s*$/.exec(trimmed);
		if (m) {
			kv[m[1].toLowerCase()] = Number(m[2]);
			kvHits++;
		}
	}
	if (kvHits >= 6) return cfgFromObject(kv);

	const nums = src.split(/[\s,;]+/).map(Number).filter((n) => Number.isFinite(n));
	if (nums.length >= 7) {
		return cfgFromObject({
			x: nums[0], y: nums[1], z: nums[2],
			rx: nums[3], ry: nums[4], rz: nums[5],
			fov: nums[6],
			near: nums[7],
			far: nums[8],
		});
	}
	return { ok: false, error: 'Could not read x, y, z, rx, ry, rz, fov from the camera file.' };
}

function cfgFromObject(obj) {
	const lower = {};
	for (const [k, v] of Object.entries(obj || {})) lower[String(k).toLowerCase()] = v;
	const need = ['x', 'y', 'z', 'rx', 'ry', 'rz', 'fov'];
	for (const key of need) {
		if (!Number.isFinite(Number(lower[key]))) {
			return { ok: false, error: `Missing or invalid ${key} in the camera file.` };
		}
	}
	const cfg = {
		x: Number(lower.x),
		y: Number(lower.y),
		z: Number(lower.z),
		rx: Number(lower.rx),
		ry: Number(lower.ry),
		rz: Number(lower.rz),
		fov: clamp(Number(lower.fov), FOV_MIN, FOV_MAX),
		near: Number.isFinite(Number(lower.near)) ? Math.max(0.001, Number(lower.near)) : NEAR_DEFAULT,
		far: Number.isFinite(Number(lower.far)) ? Math.max(1, Number(lower.far)) : FAR_DEFAULT,
	};
	return { ok: true, cfg };
}

export function exportExternalCameraCfg(cfg) {
	const c = normalizeMrcState({ ...defaultMrcState(), ...cfg });
	const n = (v) => {
		const x = Number(v);
		if (!Number.isFinite(x)) return '0';
		return String(Math.round(x * 1e6) / 1e6);
	};
	return [
		`x=${n(c.x)}`,
		`y=${n(c.y)}`,
		`z=${n(c.z)}`,
		`rx=${n(c.rx)}`,
		`ry=${n(c.ry)}`,
		`rz=${n(c.rz)}`,
		`fov=${n(c.fov)}`,
		`near=${n(c.near)}`,
		`far=${n(c.far)}`,
		'',
	].join('\n');
}

/**
 * SteamVR / OpenVR tracking space → Three.js WebXR local-floor.
 * Both are right-handed, +Y up, −Z forward, metres. Position is identity.
 * Euler degrees become radians; order YXZ (yaw, pitch, roll).
 */
export function steamVrCfgToThree(cfg) {
	const c = cfg?.ok ? cfg.cfg : cfg;
	return {
		position: { x: Number(c.x) || 0, y: Number(c.y) || 0, z: Number(c.z) || 0 },
		rotation: {
			x: (Number(c.rx) || 0) * DEG,
			y: (Number(c.ry) || 0) * DEG,
			z: (Number(c.rz) || 0) * DEG,
			order: 'YXZ',
		},
		fov: clamp(Number(c.fov) || 60, FOV_MIN, FOV_MAX),
		near: Math.max(0.001, Number(c.near) || NEAR_DEFAULT),
		far: Math.max(1, Number(c.far) || FAR_DEFAULT),
	};
}

export function threePoseToSteamVrCfg(pose) {
	const rot = pose?.rotation || {};
	const pos = pose?.position || {};
	return {
		x: Number(pos.x) || 0,
		y: Number(pos.y) || 0,
		z: Number(pos.z) || 0,
		rx: (Number(rot.x) || 0) * RAD,
		ry: (Number(rot.y) || 0) * RAD,
		rz: (Number(rot.z) || 0) * RAD,
		fov: clamp(Number(pose?.fov) || 60, FOV_MIN, FOV_MAX),
		near: Math.max(0.001, Number(pose?.near) || NEAR_DEFAULT),
		far: Math.max(1, Number(pose?.far) || FAR_DEFAULT),
	};
}

export function applyCfgToCamera(camera, cfg) {
	const pose = steamVrCfgToThree(cfg);
	camera.position.set(pose.position.x, pose.position.y, pose.position.z);
	camera.rotation.order = 'YXZ';
	camera.rotation.set(pose.rotation.x, pose.rotation.y, pose.rotation.z);
	camera.fov = pose.fov;
	camera.near = pose.near;
	camera.far = pose.far;
	camera.updateProjectionMatrix();
	camera.updateMatrixWorld(true);
	return camera;
}

export function cameraToCfg(camera) {
	camera.updateMatrixWorld(true);
	const e = camera.rotation;
	const order = e.order;
	camera.rotation.order = 'YXZ';
	const cfg = {
		x: camera.position.x,
		y: camera.position.y,
		z: camera.position.z,
		rx: camera.rotation.x * RAD,
		ry: camera.rotation.y * RAD,
		rz: camera.rotation.z * RAD,
		fov: camera.fov,
		near: camera.near,
		far: camera.far,
	};
	camera.rotation.order = order;
	return cfg;
}

/** Euclidean camera→HMD distance plus the user depth offset (metres). */
export function hmdSplitDistance(camPos, hmdPos, depthOffset = 0) {
	const dx = (hmdPos?.x ?? 0) - (camPos?.x ?? 0);
	const dy = (hmdPos?.y ?? 0) - (camPos?.y ?? 0);
	const dz = (hmdPos?.z ?? 0) - (camPos?.z ?? 0);
	const dist = Math.hypot(dx, dy, dz);
	return Math.max(0.01, dist + (Number(depthOffset) || 0));
}

/**
 * Clip plane at `distance` along the camera look direction.
 * layer: 'foreground' keeps closer fragments; 'background' keeps farther.
 * Three.js discards fragments where normal·p + constant < 0.
 */
export function splitPlaneParams(cameraPos, cameraForward, distance, layer) {
	const fx = cameraForward.x, fy = cameraForward.y, fz = cameraForward.z;
	const px = cameraPos.x + fx * distance;
	const py = cameraPos.y + fy * distance;
	const pz = cameraPos.z + fz * distance;
	if (layer === 'background') {
		return { nx: fx, ny: fy, nz: fz, constant: -(fx * px + fy * py + fz * pz) };
	}
	return { nx: -fx, ny: -fy, nz: -fz, constant: fx * px + fy * py + fz * pz };
}

export function pointLayer(point, cameraPos, cameraForward, distance) {
	const dx = point.x - cameraPos.x;
	const dy = point.y - cameraPos.y;
	const dz = point.z - cameraPos.z;
	const along = dx * cameraForward.x + dy * cameraForward.y + dz * cameraForward.z;
	return along < distance ? 'foreground' : 'background';
}

/**
 * Quad-view layout in CSS / canvas pixels, origin top-left (screen space).
 * GL viewports (origin bottom-left) are derived by the renderer.
 *
 *   TL foreground over chroma | TR foreground alpha mask
 *   BL background             | BR full external-camera view
 */
export function quadViewLayout(width, height) {
	const w = Math.max(2, Math.floor(width));
	const h = Math.max(2, Math.floor(height));
	const hw = Math.floor(w / 2);
	const hh = Math.floor(h / 2);
	const rw = w - hw;
	const rh = h - hh;
	return {
		width: w,
		height: h,
		foreground: { x: 0, y: 0, w: hw, h: hh, glX: 0, glY: rh, glW: hw, glH: hh },
		mask: { x: hw, y: 0, w: rw, h: hh, glX: hw, glY: rh, glW: rw, glH: hh },
		background: { x: 0, y: hh, w: hw, h: rh, glX: 0, glY: 0, glW: hw, glH: rh },
		full: { x: hw, y: hh, w: rw, h: rh, glX: hw, glY: 0, glW: rw, glH: rh },
	};
}

/** CPU chroma key, used by unit tests and as a fallback path. */
export function chromaKeyRgba(r, g, b, key, similarity, smoothness, spill) {
	const dr = r - key.r, dg = g - key.g, db = b - key.b;
	const dist = Math.hypot(dr, dg, db);
	const edge0 = similarity;
	const edge1 = similarity + Math.max(0.001, smoothness);
	let alpha = 0;
	if (dist <= edge0) alpha = 0;
	else if (dist >= edge1) alpha = 1;
	else alpha = (dist - edge0) / (edge1 - edge0);
	let rr = r, gg = g, bb = b;
	if (spill > 0 && alpha < 1) {
		const keyed = key.g >= key.r && key.g >= key.b ? 'g' : (key.b >= key.r ? 'b' : 'r');
		if (keyed === 'g') gg = g * (1 - spill) + Math.max(r, b) * spill;
		else if (keyed === 'b') bb = b * (1 - spill) + Math.max(r, g) * spill;
		else rr = r * (1 - spill) + Math.max(g, b) * spill;
	}
	return { r: rr, g: gg, b: bb, a: alpha };
}

const BLIT_VERT = /* glsl */ `
	varying vec2 vUv;
	void main() {
		vUv = uv;
		gl_Position = vec4(position.xy, 0.0, 1.0);
	}
`;
const MASK_FRAG = /* glsl */ `
	uniform sampler2D map;
	varying vec2 vUv;
	void main() {
		float a = texture2D(map, vUv).a;
		float m = step(0.04, a);
		gl_FragColor = vec4(vec3(m), 1.0);
	}
`;
const TEX_FRAG = /* glsl */ `
	uniform sampler2D map;
	varying vec2 vUv;
	void main() {
		gl_FragColor = texture2D(map, vUv);
	}
`;
const CHROMA_FRAG = /* glsl */ `
	uniform sampler2D map;
	uniform vec3 keyColor;
	uniform float similarity;
	uniform float smoothness;
	uniform float spill;
	uniform float mirror;
	varying vec2 vUv;
	void main() {
		vec2 uv = vUv;
		if (mirror > 0.5) uv.x = 1.0 - uv.x;
		vec4 c = texture2D(map, uv);
		float dist = distance(c.rgb, keyColor);
		float alpha = smoothstep(similarity, similarity + max(smoothness, 0.001), dist);
		vec3 rgb = c.rgb;
		if (spill > 0.0 && alpha < 1.0) {
			float keyed = keyColor.g;
			if (keyColor.b > keyed && keyColor.b >= keyColor.r) {
				rgb.b = mix(rgb.b, max(rgb.r, rgb.g), spill);
			} else if (keyColor.r > keyed && keyColor.r >= keyColor.g) {
				rgb.r = mix(rgb.r, max(rgb.g, rgb.b), spill);
			} else {
				rgb.g = mix(rgb.g, max(rgb.r, rgb.b), spill);
			}
		}
		gl_FragColor = vec4(rgb, alpha);
	}
`;

function triggerDownload(text, filename) {
	const blob = new Blob([text], { type: 'text/plain' });
	const url = URL.createObjectURL(blob);
	const a = document.createElement('a');
	a.href = url;
	a.download = filename;
	a.rel = 'noopener';
	document.body.appendChild(a);
	a.click();
	a.remove();
	setTimeout(() => URL.revokeObjectURL(url), 4000);
}

export function createMrcController(opts) {
	const THREE = opts.THREE;
	const getRenderer = opts.getRenderer;
	const getScene = opts.getScene;
	const getDesktopCamera = opts.getDesktopCamera;
	const hideSystemObjects = opts.hideSystemObjects || (() => []);
	const keepBackground = opts.keepBackground || (() => {});
	const getHmdPose = opts.getHmdPose || (() => DEFAULT_HMD);
	const requestFrames = opts.requestFrames || (() => {});
	const ensurePreview = opts.ensurePreview || (() => {});

	let state = loadMrcState();
	const listeners = new Set();
	const camera = new THREE.PerspectiveCamera(state.fov, 1, state.near, state.far);
	camera.rotation.order = 'YXZ';
	applyCfgToCamera(camera, state);

	let fgRT = null;
	let bgRT = null;
	let fullRT = null;
	let blitScene = null;
	let blitCam = null;
	let blitQuad = null;
	let maskMat = null;
	let texMat = null;
	let chromaMat = null;
	let video = null;
	let videoTex = null;
	let stream = null;
	let webcamError = '';
	let mockHmd = null;
	let lastFrame = null;
	let extraPasses = 0;
	let lastSplit = 0;
	let popout = null;
	let popoutCanvas = null;
	let fileInput = null;

	const stats = {
		enabled: false,
		extraPasses: 0,
		webcamRequested: 0,
		webcamActive: false,
		mode: state.mode,
		splitDistance: 0,
		captureMode: false,
	};

	function emit() {
		stats.enabled = !!state.enabled;
		stats.mode = state.mode;
		stats.captureMode = !!state.captureMode;
		stats.webcamActive = !!stream;
		stats.splitDistance = lastSplit;
		stats.extraPasses = extraPasses;
		for (const fn of listeners) {
			try { fn(getPublicState()); } catch { /* ignore */ }
		}
	}

	function persist() {
		state = saveMrcState(state);
		applyCfgToCamera(camera, state);
		applyCaptureChrome();
		syncUi();
		emit();
	}

	function getPublicState() {
		return {
			...state,
			webcamActive: !!stream,
			webcamError,
			splitDistance: lastSplit,
			extraPasses,
		};
	}

	function setState(patch, { persistNow = true } = {}) {
		state = normalizeMrcState({ ...state, ...patch });
		if (!state.enabled) {
			state.captureMode = false;
			stopWebcam();
			closePopout();
		}
		if (state.mode !== 'webcam') stopWebcam();
		applyCfgToCamera(camera, state);
		if (persistNow) persist();
		else {
			applyCaptureChrome();
			emit();
		}
		if (state.enabled) {
			try { ensurePreview(); } catch { /* preview hook is optional */ }
			requestFrames(1500);
		}
		return getPublicState();
	}

	function ensureTargets(w, h) {
		const make = (prev) => {
			if (prev && prev.width === w && prev.height === h) return prev;
			if (prev) prev.dispose();
			const rt = new THREE.WebGLRenderTarget(w, h, {
				format: THREE.RGBAFormat,
				minFilter: THREE.LinearFilter,
				magFilter: THREE.LinearFilter,
				depthBuffer: true,
			});
			const renderer = getRenderer();
			if (renderer?.outputColorSpace && 'colorSpace' in rt.texture) {
				rt.texture.colorSpace = renderer.outputColorSpace;
			}
			return rt;
		};
		fgRT = make(fgRT);
		bgRT = make(bgRT);
		fullRT = make(fullRT);
	}

	function ensureBlit() {
		if (blitScene) return;
		blitCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
		maskMat = new THREE.ShaderMaterial({
			uniforms: { map: { value: null } },
			vertexShader: BLIT_VERT,
			fragmentShader: MASK_FRAG,
			depthTest: false,
			depthWrite: false,
		});
		texMat = new THREE.ShaderMaterial({
			uniforms: { map: { value: null } },
			vertexShader: BLIT_VERT,
			fragmentShader: TEX_FRAG,
			depthTest: false,
			depthWrite: false,
		});
		chromaMat = new THREE.ShaderMaterial({
			uniforms: {
				map: { value: null },
				keyColor: { value: new THREE.Vector3(0, 1, 0) },
				similarity: { value: 0.5 },
				smoothness: { value: 0.08 },
				spill: { value: 0.1 },
				mirror: { value: 0 },
			},
			vertexShader: BLIT_VERT,
			fragmentShader: CHROMA_FRAG,
			transparent: true,
			depthTest: false,
			depthWrite: false,
		});
		blitQuad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), texMat);
		blitScene = new THREE.Scene();
		blitScene.add(blitQuad);
	}

	function hiddenVideo() {
		if (video) return video;
		video = document.createElement('video');
		video.id = 'gs-mrc-webcam-video';
		video.muted = true;
		video.defaultMuted = true;
		video.playsInline = true;
		video.autoplay = true;
		video.setAttribute('muted', '');
		video.setAttribute('playsinline', '');
		video.setAttribute('aria-hidden', 'true');
		video.dataset.gsNoExport = 'true';
		video.style.cssText = 'position:fixed;left:0;top:0;width:2px;height:2px;opacity:0.01;pointer-events:none;z-index:-1;';
		document.body.appendChild(video);
		return video;
	}

	async function startWebcam() {
		if (stream) return { ok: true };
		if (!navigator.mediaDevices?.getUserMedia) {
			webcamError = 'This browser cannot open a webcam.';
			emit();
			return { ok: false, error: webcamError };
		}
		stats.webcamRequested++;
		try {
			stream = await navigator.mediaDevices.getUserMedia({
				audio: false,
				video: { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 720 } },
			});
			const v = hiddenVideo();
			v.srcObject = stream;
			await v.play().catch(() => {});
			if (videoTex) videoTex.dispose();
			videoTex = new THREE.VideoTexture(v);
			videoTex.colorSpace = THREE.NoColorSpace || THREE.LinearSRGBColorSpace;
			webcamError = '';
			state.webcam = true;
			persist();
			requestFrames(2000);
			return { ok: true };
		} catch (err) {
			stream = null;
			webcamError = err?.name === 'NotAllowedError'
				? 'Webcam permission was denied.'
				: (err?.message || 'Could not open the webcam.');
			state.webcam = false;
			persist();
			return { ok: false, error: webcamError };
		}
	}

	function stopWebcam() {
		if (stream) {
			for (const t of stream.getTracks()) t.stop();
			stream = null;
		}
		if (video) video.srcObject = null;
		if (videoTex) { videoTex.dispose(); videoTex = null; }
		if (state.webcam) {
			state.webcam = false;
			try { saveMrcState(state); } catch { /* ignore */ }
		}
		webcamError = '';
	}

	function hmdNow() {
		if (mockHmd) return mockHmd;
		try { return getHmdPose() || DEFAULT_HMD; } catch { return DEFAULT_HMD; }
	}

	function applyTrackedPose(frame) {
		if (!state.followTracked) return;
		const renderer = getRenderer();
		const session = renderer?.xr?.getSession?.();
		if (!session || !frame) return;
		const sources = Array.from(session.inputSources || []);
		const extra = sources.find((s) => s.handedness === 'none')
			|| (sources.length > 2 ? sources.find((s, i) => i >= 2 && s.handedness !== 'left' && s.handedness !== 'right') : null)
			|| (sources.length > 2 ? sources[2] : null);
		if (!extra) return;
		const space = extra.gripSpace || extra.targetRaySpace;
		const ref = renderer.xr.getReferenceSpace?.();
		if (!space || !ref) return;
		const pose = frame.getPose(space, ref);
		if (!pose) return;
		const p = pose.transform.position;
		const q = pose.transform.orientation;
		camera.position.set(p.x, p.y, p.z);
		camera.quaternion.set(q.x, q.y, q.z, q.w);
		camera.updateMatrixWorld(true);
		const cfg = cameraToCfg(camera);
		state.x = cfg.x; state.y = cfg.y; state.z = cfg.z;
		state.rx = cfg.rx; state.ry = cfg.ry; state.rz = cfg.rz;
	}

	function makePlane(layer, distance) {
		const forward = new THREE.Vector3();
		camera.getWorldDirection(forward);
		const p = splitPlaneParams(camera.position, forward, distance, layer);
		return new THREE.Plane(new THREE.Vector3(p.nx, p.ny, p.nz), p.constant);
	}

	function withHidden(fn) {
		const hidden = hideSystemObjects() || [];
		try { return fn(); }
		finally { for (const o of hidden) o.visible = true; }
	}

	function renderScenePass(renderer, scene, { target, plane, clearColor, clearAlpha, background }) {
		const prevTarget = renderer.getRenderTarget();
		const prevClip = renderer.clippingPlanes;
		const prevLocal = renderer.localClippingEnabled;
		const prevBg = scene.background;
		const prevAuto = renderer.autoClear;
		const prevClear = renderer.getClearColor(new THREE.Color()).clone();
		const prevAlpha = renderer.getClearAlpha();
		try {
			if (background !== undefined) scene.background = background;
			renderer.clippingPlanes = plane ? [plane] : [];
			renderer.localClippingEnabled = !!plane;
			renderer.setRenderTarget(target || null);
			if (clearColor != null) renderer.setClearColor(clearColor, clearAlpha ?? 1);
			else if (clearAlpha != null) renderer.setClearAlpha(clearAlpha);
			renderer.autoClear = true;
			keepBackground();
			if (background !== undefined) scene.background = background;
			renderer.clear();
			renderer.render(scene, camera);
			extraPasses++;
		} finally {
			scene.background = prevBg;
			renderer.clippingPlanes = prevClip;
			renderer.localClippingEnabled = prevLocal;
			renderer.setRenderTarget(prevTarget);
			renderer.setClearColor(prevClear, prevAlpha);
			renderer.autoClear = prevAuto;
		}
	}

	function blit(renderer, material, viewport) {
		ensureBlit();
		blitQuad.material = material;
		const prevTarget = renderer.getRenderTarget();
		const prevAuto = renderer.autoClear;
		const prevXr = renderer.xr.enabled;
		renderer.xr.enabled = false;
		renderer.setRenderTarget(null);
		renderer.autoClear = false;
		if (viewport) {
			renderer.setScissorTest(true);
			renderer.setViewport(viewport.glX, viewport.glY, viewport.glW, viewport.glH);
			renderer.setScissor(viewport.glX, viewport.glY, viewport.glW, viewport.glH);
		} else {
			renderer.setScissorTest(false);
			const size = renderer.getDrawingBufferSize(new THREE.Vector2());
			renderer.setViewport(0, 0, size.x, size.y);
		}
		renderer.render(blitScene, blitCam);
		extraPasses++;
		renderer.setScissorTest(false);
		renderer.autoClear = prevAuto;
		renderer.setRenderTarget(prevTarget);
		renderer.xr.enabled = prevXr;
		const size = renderer.getDrawingBufferSize(new THREE.Vector2());
		renderer.setViewport(0, 0, size.x, size.y);
	}

	function drawRt(renderer, rt, viewport) {
		ensureBlit();
		texMat.uniforms.map.value = rt.texture;
		blit(renderer, texMat, viewport);
	}

	function present(frame) {
		lastFrame = frame || lastFrame;
		extraPasses = 0;
		if (!state.enabled) {
			emit();
			return;
		}
		const renderer = getRenderer();
		const scene = getScene();
		if (!renderer || !scene) return;

		applyTrackedPose(lastFrame);
		camera.aspect = Math.max(0.1, renderer.domElement.clientWidth / Math.max(1, renderer.domElement.clientHeight));
		if (state.mode === 'quad') camera.aspect = 1;
		camera.updateProjectionMatrix();

		const hmd = hmdNow();
		lastSplit = hmdSplitDistance(camera.position, hmd, state.depthOffset);
		const fgPlane = makePlane('foreground', lastSplit);
		const bgPlane = makePlane('background', lastSplit);
		const chroma = new THREE.Color(state.chromaColor);

		const size = renderer.getDrawingBufferSize(new THREE.Vector2());
		const w = Math.max(2, size.x);
		const h = Math.max(2, size.y);

		const prevXr = renderer.xr.enabled;
		const prevTarget = renderer.getRenderTarget();
		const prevScissor = renderer.getScissorTest();
		renderer.xr.enabled = false;

		try {
			withHidden(() => {
				if (state.mode === 'spectator') {
					renderer.setScissorTest(false);
					renderer.setViewport(0, 0, w, h);
					renderScenePass(renderer, scene, { target: null, plane: null });
					return;
				}

				ensureTargets(w, h);
				ensureBlit();

				if (state.mode === 'quad') {
					const layout = quadViewLayout(w, h);
					// Transparent clear so the alpha mask is white only where
					// foreground geometry landed.
					renderScenePass(renderer, scene, {
						target: fgRT,
						plane: fgPlane,
						clearColor: 0x000000,
						clearAlpha: 0,
						background: null,
					});
					renderScenePass(renderer, scene, {
						target: bgRT,
						plane: bgPlane,
					});
					renderScenePass(renderer, scene, {
						target: fullRT,
						plane: null,
					});

					renderer.setRenderTarget(null);
					renderer.setScissorTest(false);
					renderer.setViewport(0, 0, w, h);
					renderer.setClearColor(0x000000, 1);
					renderer.clear();

					// Top-left: chroma fill, then foreground with alpha.
					renderer.setScissorTest(true);
					renderer.setViewport(layout.foreground.glX, layout.foreground.glY, layout.foreground.glW, layout.foreground.glH);
					renderer.setScissor(layout.foreground.glX, layout.foreground.glY, layout.foreground.glW, layout.foreground.glH);
					renderer.setClearColor(chroma, 1);
					renderer.clear();
					renderer.setScissorTest(false);
					texMat.transparent = true;
					drawRt(renderer, fgRT, layout.foreground);
					texMat.transparent = false;
					maskMat.uniforms.map.value = fgRT.texture;
					blit(renderer, maskMat, layout.mask);
					drawRt(renderer, bgRT, layout.background);
					drawRt(renderer, fullRT, layout.full);
					return;
				}

				// Webcam composite: BG, keyed webcam, FG.
				renderScenePass(renderer, scene, {
					target: bgRT,
					plane: bgPlane,
				});
				renderScenePass(renderer, scene, {
					target: fgRT,
					plane: fgPlane,
					clearColor: 0x000000,
					clearAlpha: 0,
					background: null,
				});
				renderer.setRenderTarget(null);
				renderer.setScissorTest(false);
				renderer.setViewport(0, 0, w, h);
				drawRt(renderer, bgRT, null);
				if (videoTex && video && video.readyState >= 2) {
					videoTex.needsUpdate = true;
					const rgb = hexToRgb(state.chromaColor);
					chromaMat.uniforms.map.value = videoTex;
					chromaMat.uniforms.keyColor.value.set(rgb.r, rgb.g, rgb.b);
					chromaMat.uniforms.similarity.value = state.similarity;
					chromaMat.uniforms.smoothness.value = state.smoothness;
					chromaMat.uniforms.spill.value = state.spill;
					chromaMat.uniforms.mirror.value = state.mirror ? 1 : 0;
					blit(renderer, chromaMat, null);
				}
				texMat.uniforms.map.value = fgRT.texture;
				texMat.transparent = true;
				blit(renderer, texMat, null);
				texMat.transparent = false;
			});
		} finally {
			renderer.xr.enabled = prevXr;
			renderer.setRenderTarget(prevTarget);
			renderer.setScissorTest(prevScissor);
			renderer.setViewport(0, 0, w, h);
			renderer.clippingPlanes = [];
		}

		copyPopout();
		stats.extraPasses = extraPasses;
		emit();
	}

	function applyCaptureChrome() {
		if (typeof document === 'undefined') return;
		document.body.classList.toggle('gs-mrc-capture', !!(state.enabled && state.captureMode));
		const exit = document.getElementById('gs-mrc-exit-capture');
		if (exit) exit.hidden = !(state.enabled && state.captureMode);
	}

	function setCaptureMode(on) {
		if (!state.enabled && on) setState({ enabled: true, captureMode: true });
		else setState({ captureMode: !!on });
		requestFrames(1000);
		return getPublicState();
	}

	function useDesktopCamera() {
		const src = getDesktopCamera?.();
		if (!src) return getPublicState();
		src.updateMatrixWorld(true);
		const cfg = cameraToCfg(src);
		return setState({
			x: cfg.x, y: cfg.y, z: cfg.z,
			rx: cfg.rx, ry: cfg.ry, rz: cfg.rz,
			fov: clamp(src.fov || state.fov, FOV_MIN, FOV_MAX),
		});
	}

	function lookAtHeadset() {
		const hmd = hmdNow();
		camera.position.set(state.x, state.y, state.z);
		camera.up.set(0, 1, 0);
		camera.lookAt(hmd.x, hmd.y, hmd.z);
		camera.updateMatrixWorld(true);
		const cfg = cameraToCfg(camera);
		return setState({ rx: cfg.rx, ry: cfg.ry, rz: cfg.rz });
	}

	function importCfgText(text) {
		const parsed = parseExternalCameraCfg(text);
		if (!parsed.ok) return parsed;
		setState(parsed.cfg);
		return { ok: true, cfg: parsed.cfg, state: getPublicState() };
	}

	function exportCfg({ download = true } = {}) {
		const text = exportExternalCameraCfg(state);
		if (download && typeof document !== 'undefined') triggerDownload(text, 'externalcamera.cfg');
		return text;
	}

	function openPopout() {
		if (typeof window === 'undefined') return null;
		if (popout && !popout.closed) {
			popout.focus();
			return popout;
		}
		popout = window.open('', 'gs-mrc-capture', 'popup=yes,width=1280,height=720');
		if (!popout) return null;
		popout.document.title = 'GS Mixed Reality Capture';
		popout.document.body.style.cssText = 'margin:0;background:#000;overflow:hidden;';
		popoutCanvas = popout.document.createElement('canvas');
		popoutCanvas.style.cssText = 'width:100vw;height:100vh;display:block;';
		popout.document.body.appendChild(popoutCanvas);
		copyPopout();
		return popout;
	}

	function closePopout() {
		if (popout && !popout.closed) popout.close();
		popout = null;
		popoutCanvas = null;
	}

	function copyPopout() {
		if (!popout || popout.closed || !popoutCanvas) return;
		const src = getRenderer()?.domElement;
		if (!src) return;
		if (popoutCanvas.width !== src.width) popoutCanvas.width = src.width;
		if (popoutCanvas.height !== src.height) popoutCanvas.height = src.height;
		const ctx = popoutCanvas.getContext('2d');
		ctx.drawImage(src, 0, 0);
	}

	function sampleLayout() {
		const renderer = getRenderer();
		const canvas = renderer?.domElement;
		if (!canvas) return null;
		const w = canvas.width, h = canvas.height;
		const layout = quadViewLayout(w, h);
		const probe = document.createElement('canvas');
		probe.width = w;
		probe.height = h;
		const ctx = probe.getContext('2d');
		ctx.drawImage(canvas, 0, 0);
		const at = (rect) => {
			const x = Math.floor(rect.x + rect.w / 2);
			const y = Math.floor(rect.y + rect.h / 2);
			const d = ctx.getImageData(x, y, 1, 1).data;
			return { r: d[0], g: d[1], b: d[2], a: d[3], x, y };
		};
		return {
			layout,
			foreground: at(layout.foreground),
			mask: at(layout.mask),
			background: at(layout.background),
			full: at(layout.full),
		};
	}

	function ensureFileInput() {
		if (fileInput) return fileInput;
		fileInput = document.createElement('input');
		fileInput.type = 'file';
		fileInput.accept = '.cfg,text/plain,application/json';
		fileInput.hidden = true;
		fileInput.id = 'gs-mrc-cfg-file';
		document.body.appendChild(fileInput);
		fileInput.addEventListener('change', async () => {
			const file = fileInput.files && fileInput.files[0];
			fileInput.value = '';
			if (!file) return;
			const text = await file.text();
			const result = importCfgText(text);
			const status = document.getElementById('dchat-mrc-status');
			if (status) status.textContent = result.ok ? `Imported ${file.name}.` : result.error;
			syncUi();
		});
		return fileInput;
	}

	function syncUi() {
		if (typeof document === 'undefined') return;
		const setVal = (id, v) => { const n = document.getElementById(id); if (n && n.value !== String(v)) n.value = String(v); };
		const setChk = (id, v) => { const n = document.getElementById(id); if (n) n.checked = !!v; };
		setChk('dchat-mrc-enabled', state.enabled);
		const mode = document.getElementById('dchat-mrc-mode');
		if (mode) mode.value = state.mode;
		setVal('dchat-mrc-x', round3(state.x));
		setVal('dchat-mrc-y', round3(state.y));
		setVal('dchat-mrc-z', round3(state.z));
		setVal('dchat-mrc-rx', round3(state.rx));
		setVal('dchat-mrc-ry', round3(state.ry));
		setVal('dchat-mrc-rz', round3(state.rz));
		setVal('dchat-mrc-fov', round3(state.fov));
		setVal('dchat-mrc-depth', round3(state.depthOffset));
		setVal('dchat-mrc-chroma', state.chromaColor);
		setVal('dchat-mrc-similarity', state.similarity);
		setVal('dchat-mrc-smoothness', state.smoothness);
		setVal('dchat-mrc-spill', state.spill);
		setChk('dchat-mrc-mirror', state.mirror);
		setChk('dchat-mrc-follow', state.followTracked);
		const body = document.getElementById('dchat-mrc-body');
		if (body) body.hidden = !state.enabled;
		const chroma = document.getElementById('dchat-mrc-chroma-block');
		if (chroma) chroma.hidden = state.mode !== 'webcam';
		const camBtn = document.getElementById('dchat-mrc-webcam');
		if (camBtn) {
			camBtn.textContent = stream ? 'Stop webcam' : 'Start webcam';
			camBtn.setAttribute('aria-pressed', stream ? 'true' : 'false');
		}
		const cap = document.getElementById('dchat-mrc-capture');
		if (cap) cap.setAttribute('aria-pressed', state.captureMode ? 'true' : 'false');
		const status = document.getElementById('dchat-mrc-status');
		if (status && webcamError) status.textContent = webcamError;
		applyCaptureChrome();
	}

	function round3(n) { return Math.round(Number(n) * 1000) / 1000; }

	function bindUi() {
		if (typeof document === 'undefined') return;
		const on = (id, ev, fn) => document.getElementById(id)?.addEventListener(ev, fn);
		on('dchat-mrc-enabled', 'change', (e) => { setState({ enabled: e.target.checked }); syncUi(); });
		on('dchat-mrc-mode', 'change', (e) => {
			const mode = MRC_MODES.includes(e.target.value) ? e.target.value : 'spectator';
			setState({ mode });
			syncUi();
		});
		const num = (id, key) => on(id, 'change', (e) => { setState({ [key]: Number(e.target.value) }); syncUi(); });
		num('dchat-mrc-x', 'x'); num('dchat-mrc-y', 'y'); num('dchat-mrc-z', 'z');
		num('dchat-mrc-rx', 'rx'); num('dchat-mrc-ry', 'ry'); num('dchat-mrc-rz', 'rz');
		num('dchat-mrc-fov', 'fov'); num('dchat-mrc-depth', 'depthOffset');
		num('dchat-mrc-similarity', 'similarity'); num('dchat-mrc-smoothness', 'smoothness'); num('dchat-mrc-spill', 'spill');
		on('dchat-mrc-chroma', 'input', (e) => { setState({ chromaColor: e.target.value }); syncUi(); });
		on('dchat-mrc-mirror', 'change', (e) => { setState({ mirror: e.target.checked }); syncUi(); });
		on('dchat-mrc-follow', 'change', (e) => { setState({ followTracked: e.target.checked }); syncUi(); });
		on('dchat-mrc-use-desktop', 'click', () => { useDesktopCamera(); syncUi(); });
		on('dchat-mrc-look-at', 'click', () => { lookAtHeadset(); syncUi(); });
		on('dchat-mrc-import', 'click', () => ensureFileInput().click());
		on('dchat-mrc-export', 'click', () => {
			exportCfg({ download: true });
			const status = document.getElementById('dchat-mrc-status');
			if (status) status.textContent = 'Exported externalcamera.cfg.';
		});
		on('dchat-mrc-webcam', 'click', async () => {
			if (stream) stopWebcam();
			else await startWebcam();
			syncUi();
		});
		on('dchat-mrc-capture', 'click', () => { setCaptureMode(!state.captureMode); syncUi(); });
		on('dchat-mrc-popout', 'click', () => { openPopout(); });
		on('gs-mrc-exit-capture', 'click', () => { setCaptureMode(false); syncUi(); });
		window.addEventListener('keydown', (e) => {
			if (e.key !== 'Escape' || !state.captureMode) return;
			e.preventDefault();
			setCaptureMode(false);
			syncUi();
		}, true);
		syncUi();
	}

	function dispose() {
		stopWebcam();
		closePopout();
		fgRT?.dispose(); bgRT?.dispose(); fullRT?.dispose();
		maskMat?.dispose(); texMat?.dispose(); chromaMat?.dispose();
		fgRT = bgRT = fullRT = null;
	}

	applyCfgToCamera(camera, state);
	applyCaptureChrome();
	if (state.enabled) {
		try { ensurePreview(); } catch { /* preview hook is optional */ }
		requestFrames(1500);
	}

	return {
		parseExternalCameraCfg,
		exportExternalCameraCfg,
		steamVrCfgToThree,
		threePoseToSteamVrCfg,
		hmdSplitDistance,
		quadViewLayout,
		isEnabled: () => !!state.enabled,
		isCaptureMode: () => !!(state.enabled && state.captureMode),
		needsFrames: () => !!state.enabled,
		state: getPublicState,
		stats: () => ({ ...stats, extraPasses, webcamRequested: stats.webcamRequested, enabled: !!state.enabled }),
		setState,
		setEnabled: (on) => setState({ enabled: !!on }),
		setMode: (mode) => setState({ mode }),
		setCaptureMode,
		useDesktopCamera,
		lookAtHeadset,
		importCfgText,
		exportCfg,
		startWebcam,
		stopWebcam,
		present,
		bindUi,
		syncUi,
		sampleLayout,
		openPopout,
		closePopout,
		setMockHmd: (pose) => { mockHmd = pose ? { x: +pose.x || 0, y: +pose.y || 0, z: +pose.z || 0 } : null; },
		getCamera: () => camera,
		onChange: (fn) => { listeners.add(fn); return () => listeners.delete(fn); },
		dispose,
		MRC_STORAGE_KEY,
	};
}

export function mountMrcUi(api) {
	api.bindUi();
}
