// Scene atmosphere saved with a scene and driven by GS.environment.
//
// Shared by the browser (main.js), the Vercel server (server.js) and the
// Cloudflare Worker (worker/index.js). The browser applies it through the
// same Environment-tab controls the user clicks. A scene file stores:
//
//   environment = {
//     color?: '#0b1530',          // background / flat-page colour
//     preset?: 'night',           // HDRI preset id, when the URL is one of these
//     intensity?: 0.35,           // HDRI brightness (default 1)
//     rotation?: 20,              // degrees around the vertical axis (default 0)
//     fog?: { type:'linear', color, near, far } | { type:'exp2', color, density },
//     ambient?: 0.08,             // gsDefaultAmbient (default 0.6)
//     sun?: 0.12,                 // gsDefaultKey (default 0.8)
//     exposure?: 0.5              // renderer.toneMappingExposure (default 1)
//   }
//
// The HDRI file or URL itself stays in environmentHdri (sceneHdri.js) so
// community uploads keep working. Fields that are still at the app default
// are left out. A scene with no environment object (or null) resets colour,
// fog, lights and exposure to the defaults below; HDRI falls back the way
// sceneHdri already does (the viewer's saved URL, or none).
//
// Presets are CC0 HDRIs from Poly Haven, 1k .hdr (about 1–2 MB), loaded by
// URL. Poly Haven dedicates them to the public domain (CC0). CORS on
// dl.polyhaven.org allows the browser to read them.

export const DEFAULT_BG_HSL = { h: 220, s: 0.15, l: 0.12 };
export const DEFAULT_AMBIENT = 0.6;
export const DEFAULT_SUN = 0.8;
export const DEFAULT_EXPOSURE = 1;

/** CC0 1k equirectangular HDRIs. `mood` is what a prompt should match. */
export const HDRI_PRESETS = [
	{
		id: 'day',
		label: 'Day',
		mood: 'day, noon, midday, clear, bright, sunny',
		url: 'https://dl.polyhaven.org/file/ph-assets/HDRIs/hdr/1k/kloofendal_43d_clear_puresky_1k.hdr',
		format: 'hdr',
		credit: 'Poly Haven CC0 — Kloofendal 43d Clear (Greg Zaal)'
	},
	{
		id: 'sunset',
		label: 'Sunset',
		mood: 'sunset, dusk, golden hour, warm evening',
		url: 'https://dl.polyhaven.org/file/ph-assets/HDRIs/hdr/1k/venice_sunset_1k.hdr',
		format: 'hdr',
		credit: 'Poly Haven CC0 — Venice Sunset (Greg Zaal)'
	},
	{
		id: 'night',
		label: 'Night',
		mood: 'night, stars, moon, dark, midnight',
		url: 'https://dl.polyhaven.org/file/ph-assets/HDRIs/hdr/1k/dikhololo_night_1k.hdr',
		format: 'hdr',
		credit: 'Poly Haven CC0 — Dikhololo Night (Greg Zaal)'
	},
	{
		id: 'night-park',
		label: 'Night park',
		mood: 'night city, street lights, park, urban night',
		url: 'https://dl.polyhaven.org/file/ph-assets/HDRIs/hdr/1k/blaubeuren_night_1k.hdr',
		format: 'hdr',
		credit: 'Poly Haven CC0 — Blaubeuren Night (Andreas Mischok)'
	}
];

const HEX6 = /^#[0-9a-f]{6}$/;

function clamp(n, min, max) {
	return Math.min(max, Math.max(min, n));
}

function round3(n) {
	return Math.round(n * 1000) / 1000;
}

/** '#rgb', '#rrggbb', 'rrggbb', '0xrrggbb', or a 24-bit number → '#rrggbb'. */
export function normalizeHex(input) {
	if (typeof input === 'number' && Number.isFinite(input)) {
		const n = input >>> 0;
		if (n > 0xffffff) return null;
		return '#' + n.toString(16).padStart(6, '0');
	}
	if (typeof input !== 'string') return null;
	let s = input.trim().toLowerCase();
	if (/^0x[0-9a-f]{6}$/.test(s)) s = '#' + s.slice(2);
	if (/^[0-9a-f]{6}$/.test(s)) s = '#' + s;
	if (/^#[0-9a-f]{3}$/.test(s)) s = '#' + [...s.slice(1)].map((ch) => ch + ch).join('');
	return HEX6.test(s) ? s : null;
}

export function presetById(id) {
	const key = String(id || '').trim().toLowerCase();
	return HDRI_PRESETS.find((p) => p.id === key) || null;
}

export function presetIdFromUrl(url) {
	const u = String(url || '').trim();
	const hit = HDRI_PRESETS.find((p) => p.url === u);
	return hit ? hit.id : null;
}

/**
 * A preset id or an https URL the browser may load. Anything else (a script
 * URL, a file path) is refused.
 */
export function resolveHdriSource(presetIdOrUrl) {
	const raw = String(presetIdOrUrl ?? '').trim();
	if (!raw) return null;
	const preset = presetById(raw);
	if (preset) return { preset: preset.id, url: preset.url, format: preset.format, label: preset.label };
	if (/^https?:\/\//i.test(raw) && raw.length <= 2048) {
		return { preset: presetIdFromUrl(raw), url: raw, format: null, label: null };
	}
	return null;
}

function finiteIn(n, min, max) {
	const x = Number(n);
	if (!Number.isFinite(x)) return null;
	return round3(clamp(x, min, max));
}

/** Fog record, or null when it isn't a usable fog. */
export function normalizeFog(v) {
	if (!v || typeof v !== 'object') return null;
	const color = normalizeHex(v.color) || '#000000';
	const near = Number(v.near);
	const far = Number(v.far);
	if (Number.isFinite(near) && Number.isFinite(far) && far > near && near >= 0 && far <= 100000) {
		return { type: 'linear', color, near: round3(near), far: round3(far) };
	}
	if (v.density != null) {
		const density = finiteIn(v.density, 0, 1);
		if (density == null) return null;
		return { type: 'exp2', color, density };
	}
	return null;
}

function wrapDegrees(n) {
	const x = Number(n);
	if (!Number.isFinite(x)) return null;
	let d = ((x % 360) + 360) % 360;
	if (d > 180) d -= 360;
	return round3(d);
}

/** Normalised environment object, or null when empty / invalid. */
export function normalizeSceneEnvironment(v) {
	if (!v || typeof v !== 'object') return null;
	const out = {};
	const color = normalizeHex(v.color);
	if (color) out.color = color;
	const preset = presetById(v.preset || v.hdriPreset);
	if (preset) out.preset = preset.id;
	if (v.intensity != null) {
		const intensity = finiteIn(v.intensity, 0, 8);
		if (intensity != null && intensity !== 1) out.intensity = intensity;
	}
	if (v.rotation != null) {
		const rotation = wrapDegrees(v.rotation);
		if (rotation != null && rotation !== 0) out.rotation = rotation;
	}
	const fog = normalizeFog(v.fog);
	if (fog) out.fog = fog;
	if (v.ambient != null) {
		const ambient = finiteIn(v.ambient, 0, 20);
		if (ambient != null && ambient !== DEFAULT_AMBIENT) out.ambient = ambient;
	}
	if (v.sun != null) {
		const sun = finiteIn(v.sun, 0, 20);
		if (sun != null && sun !== DEFAULT_SUN) out.sun = sun;
	}
	if (v.exposure != null) {
		const exposure = finiteIn(v.exposure, 0, 8);
		if (exposure != null && exposure !== DEFAULT_EXPOSURE) out.exposure = exposure;
	}
	return Object.keys(out).length ? out : null;
}

/** Stable string for "has the atmosphere changed since it was shared?" */
export function sceneEnvironmentSignature(v) {
	const n = normalizeSceneEnvironment(v);
	return n ? JSON.stringify(n) : 'null';
}

/**
 * vr-exec text for the gs_environment MCP tool. Empty string when the
 * arguments don't change anything. The hosted server imports this. The
 * stdio skill keeps the same function in scripts/gs-agent.mjs so an
 * installed copy does not depend on this file; the environment-api unit
 * test checks the two still emit the same code.
 */
export function environmentToolText(input) {
	const args = input && typeof input === 'object' ? input : {};
	const lines = [];
	if (typeof args.color === 'string' && args.color.trim()) {
		lines.push(`GS.environment.setColor(${JSON.stringify(args.color.trim())});`);
	}
	if (args.clearHdri === true) lines.push('GS.environment.clearHDRI();');
	else if (typeof args.hdri === 'string' && args.hdri.trim()) {
		const opts = {};
		if (args.intensity != null && args.intensity !== '') opts.intensity = Number(args.intensity);
		if (args.rotation != null && args.rotation !== '') opts.rotation = Number(args.rotation);
		if (typeof args.background === 'boolean') opts.background = args.background;
		lines.push(`await GS.environment.setHDRI(${JSON.stringify(args.hdri.trim())}, ${JSON.stringify(opts)});`);
	}
	if (args.clearFog === true) lines.push('GS.environment.setFog(null);');
	else if (args.fog && typeof args.fog === 'object') {
		lines.push(`GS.environment.setFog(${JSON.stringify(args.fog)});`);
	}
	const lights = {};
	if (args.ambient != null && args.ambient !== '') lights.ambient = Number(args.ambient);
	if (args.sun != null && args.sun !== '') lights.sun = Number(args.sun);
	if (args.exposure != null && args.exposure !== '') lights.exposure = Number(args.exposure);
	if (Object.keys(lights).length) lines.push(`GS.environment.setLights(${JSON.stringify(lights)});`);
	if (!lines.length) return '';
	return '```vr-exec\n' + lines.join('\n') + '\n```';
}
