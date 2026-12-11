// Tripo AI (H series), from the official docs:
//   https://developers.tripo3d.ai/en/docs/quick-start
//   POST /v3/generation/text-to-model   { prompt, model }
//   POST /v3/generation/image-to-model  { input, model }
//   GET  /v3/tasks/{task_id}
//   POST /v3/files                      multipart field "file" -> file_token
// Auth is `Authorization: Bearer $TRIPO_API_KEY`. The key is read from env
// and is never returned to the client.
// Signed model URLs expire; the registry downloads output.model_url immediately.

const BASE = 'https://openapi.tripo3d.ai/v3';

// 3D generation models from https://developers.tripo3d.ai/en/docs/models-and-versions
// (checked 2026-12-06). The request field is `model` on
// POST /v3/generation/text-to-model and POST /v3/generation/image-to-model.
// Retired v2.5-20250123 is omitted; Tripo returns HTTP 400 for it.
export const TRIPO_MODELS = [
	{ id: 'v3.1-20260211', label: 'H3.1', note: 'Latest high-precision model. AAA pipelines, 3D printing, and flexible manufacturing.', default: true, capabilities: { textTo3D: true, imageTo3D: true } },
	{ id: 'v3.0-20250812', label: 'H3.0', note: 'Previous stable version, kept for backward compatibility.', capabilities: { textTo3D: true, imageTo3D: true } },
	{ id: 'P2-20260801', label: 'P2', note: 'Native quad topology, up to 50,000 triangles. Game characters, props, and hard-surface assets. GS asks for a triangle GLB unless quad is set.', capabilities: { textTo3D: true, imageTo3D: true } },
	{ id: 'P1-20260311', label: 'P1', note: 'Low-poly, 50–20,000 faces. Game pipelines, UGC, and mobile assets.', capabilities: { textTo3D: true, imageTo3D: true } },
];
const DEFAULT_MODEL = TRIPO_MODELS.find((m) => m.default).id;

function key(env) {
	const value = env && env.TRIPO_API_KEY;
	return typeof value === 'string' && value.trim() ? value.trim() : '';
}

function publicError(message, env) {
	let text = String(message || 'Tripo request failed.').slice(0, 300);
	const secret = key(env);
	if (secret) text = text.split(secret).join('***');
	return text.replace(/Bearer\s+\S+/gi, 'Bearer ***');
}

async function tripoJson(fetchImpl, env, path, body) {
	const res = await fetchImpl(`${BASE}${path}`, {
		method: body ? 'POST' : 'GET',
		headers: {
			Authorization: `Bearer ${key(env)}`,
			...(body ? { 'content-type': 'application/json' } : {}),
		},
		body: body ? JSON.stringify(body) : undefined,
	});
	const text = await res.text();
	let parsed = null;
	try { parsed = text ? JSON.parse(text) : null; } catch { parsed = null; }
	if (!res.ok || (parsed && parsed.code && parsed.code !== 0)) {
		const message = publicError(parsed?.message || parsed?.error || text.slice(0, 240) || `Tripo HTTP ${res.status}`, env);
		throw new Error(message);
	}
	return parsed?.data || {};
}

function dataUrlToBlob(dataUrl) {
	const match = /^data:([^;,]+)?(;base64)?,([\s\S]*)$/.exec(dataUrl);
	if (!match) throw new Error('Image must be an https URL or a data URL.');
	const mime = match[1] || 'image/png';
	if (!/^image\/(png|jpeg|jpg|webp)$/i.test(mime)) throw new Error('Tripo images must be PNG, JPEG, or WebP.');
	const bytes = match[2] ? Uint8Array.from(atob(match[3]), (c) => c.charCodeAt(0)) : new TextEncoder().encode(decodeURIComponent(match[3]));
	const ext = /png/i.test(mime) ? 'png' : /webp/i.test(mime) ? 'webp' : 'jpg';
	return { blob: new Blob([bytes], { type: mime === 'image/jpg' ? 'image/jpeg' : mime }), name: `image.${ext}` };
}

async function uploadDataUrl(fetchImpl, env, dataUrl) {
	const { blob, name } = dataUrlToBlob(dataUrl);
	const form = new FormData();
	form.append('file', blob, name);
	const res = await fetchImpl(`${BASE}/files`, {
		method: 'POST',
		headers: { Authorization: `Bearer ${key(env)}` },
		body: form,
	});
	const text = await res.text();
	let parsed = null;
	try { parsed = JSON.parse(text); } catch { parsed = null; }
	if (!res.ok || !parsed?.data?.file_token) {
		throw new Error(publicError(parsed?.message || `Tripo file upload failed (${res.status}).`, env));
	}
	return parsed.data.file_token;
}

function sizeWord(axis) {
	if (axis === 'height' || axis === 'y') return 'tall';
	if (axis === 'width' || axis === 'x') return 'wide';
	if (axis === 'depth' || axis === 'z' || axis === 'length') return 'deep';
	return 'on the longest side';
}

function withIntendedSize(prompt, opts) {
	const meters = Number(opts.targetMeters);
	if (!(meters > 0) || !prompt || /intended size:/i.test(prompt)) return prompt;
	const phrase = ` Intended size: ${Math.round(meters * 1000) / 1000} meters ${sizeWord(opts.sizeAxis)}.`;
	const room = 1024 - phrase.length;
	const base = prompt.length > room ? prompt.slice(0, Math.max(0, room)).trimEnd() : prompt;
	return base + phrase;
}

function mapStatus(status) {
	if (status === 'success') return 'success';
	if (status === 'queued') return 'queued';
	if (status === 'running') return 'running';
	if (status === 'cancelled') return 'cancelled';
	if (status === 'failed' || status === 'banned' || status === 'expired') return 'failed';
	return 'running';
}

export const tripoProvider = {
	id: 'tripo',
	label: 'Tripo AI',
	capabilities: { textTo3D: true, imageTo3D: true },
	defaultModel: DEFAULT_MODEL,
	models: TRIPO_MODELS,
	configured(env) { return !!key(env); },
	async createTask({ prompt, image, model, opts = {} }, { env, fetch }) {
		const chosen = (model || opts.model || DEFAULT_MODEL).trim();
		const series = chosen.startsWith('P') ? 'p' : 'h';
		const body = {
			model: chosen,
			texture: opts.texture !== false,
			pbr: opts.pbr !== false,
			texture_quality: opts.textureQuality || 'standard',
			auto_size: opts.autoSize !== false,
		};
		if (series === 'h') body.geometry_quality = opts.geometryQuality || 'standard';
		if (chosen === 'P2-20260801' && opts.quad === true) body.quad = true;
		const limit = Number.isFinite(opts.faceLimit) ? Math.round(opts.faceLimit) : (series === 'p' ? 8000 : 40000);
		const cap = chosen === 'P1-20260311' ? [50, 20000] : chosen === 'P2-20260801' ? [48, body.quad ? 25000 : 50000] : [20000, 1500000];
		body.face_limit = Math.min(cap[1], Math.max(cap[0], limit));
		if (opts.negativePrompt) body.negative_prompt = String(opts.negativePrompt).slice(0, 255);
		// Tripo has no numeric size field. auto_size asks for real-world meters,
		// and the prompt carries the intended size so the mesh starts near it.
		// GS still rescales the GLB locally; this is only a hint.
		const meters = Number(opts.targetMeters);
		if (meters > 0) body.auto_size = opts.autoSize !== false;
		let path;
		if (image) {
			path = '/generation/image-to-model';
			body.input = /^https?:\/\//i.test(image) ? image : await uploadDataUrl(fetch, env, image);
		} else {
			path = '/generation/text-to-model';
			body.prompt = withIntendedSize(prompt, opts);
		}
		const data = await tripoJson(fetch, env, path, body);
		if (!data.task_id) throw new Error('Tripo did not return a task id.');
		return { providerTaskId: data.task_id };
	},
	async getTask(providerTaskId, { env, fetch }) {
		const data = await tripoJson(fetch, env, `/tasks/${encodeURIComponent(providerTaskId)}`);
		const status = mapStatus(data.status);
		const output = data.output || {};
		let error = data.error_message || null;
		if (status === 'failed' && data.files_expired) error = error || 'The generated files expired on Tripo.';
		if (status === 'failed' && !error) error = data.error_code ? `Tripo error ${data.error_code}` : 'Tripo generation failed.';
		return {
			status,
			progress: Number(data.progress) || (status === 'success' ? 100 : 0),
			glbUrl: output.model_url || null,
			previewUrl: output.rendered_image_url || null,
			error,
		};
	},
};
