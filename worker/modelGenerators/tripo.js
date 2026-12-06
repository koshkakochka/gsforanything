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
const MODEL = 'v3.1-20260211';

function key(env) {
	const value = env && env.TRIPO_API_KEY;
	return typeof value === 'string' && value.trim() ? value.trim() : '';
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
		const message = parsed?.message || parsed?.error || text.slice(0, 240) || `Tripo HTTP ${res.status}`;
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
		throw new Error(parsed?.message || `Tripo file upload failed (${res.status}).`);
	}
	return parsed.data.file_token;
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
	configured(env) { return !!key(env); },
	async createTask({ prompt, image, opts = {} }, { env, fetch }) {
		const body = {
			model: typeof opts.model === 'string' && opts.model.trim() ? opts.model.trim() : MODEL,
			texture: opts.texture !== false,
			pbr: opts.pbr !== false,
			texture_quality: opts.textureQuality || 'standard',
			geometry_quality: opts.geometryQuality || 'standard',
			auto_size: opts.autoSize !== false,
		};
		if (Number.isFinite(opts.faceLimit)) body.face_limit = Math.round(opts.faceLimit);
		else body.face_limit = 40000;
		if (opts.negativePrompt) body.negative_prompt = String(opts.negativePrompt).slice(0, 255);
		let path;
		if (image) {
			path = '/generation/image-to-model';
			body.input = /^https?:\/\//i.test(image) ? image : await uploadDataUrl(fetch, env, image);
		} else {
			path = '/generation/text-to-model';
			body.prompt = prompt;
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
