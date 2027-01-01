// OpenAI Images API proxy for gpt-image-2.5-flare.
// Shared by site-source/server.js (Express) and worker/index.js (Cloudflare).
// Browser clients call /api/image-gen. OPENAI_API_KEY stays on the server.
//
// Confirmed from OpenAI docs (developers.openai.com):
//   Model page: gpt-image-2.5-flare (snapshot gpt-image-2.5-flare-2026-09-08)
//   POST /v1/images/generations and POST /v1/images/edits
//   quality: low | medium | high | xhigh | max | auto (default auto)
//   size: auto | 1024x1024 | 1536x1024 | 1024x1536 | custom WIDTHxHEIGHT
//   background: transparent | opaque | auto
//   output_format: png | jpeg | webp (gif/svg exist on later models; not sent here)
//   GPT image models always return b64_json
//   Edits accept up to 16 images as URLs or data URLs, plus an optional mask
//   markup is documented for GPT Image 2.5 and 2.6
// Not confirmed for this 2.5 model, so this proxy does not send them:
//   complexity (guide text is under GPT-Image-2.6), gif, svg

import { createRateLimiter } from '../site-source/sceneDescription.js';

export const IMAGE_GEN_MODEL = 'gpt-image-2.5-flare';
export const OPENAI_IMAGES_ORIGIN = 'https://api.openai.com/v1';
export const PROMPT_MAX = 32000;
export const CACHE_TTL_MS = 10 * 60 * 1000;
export const CACHE_MAX_ENTRIES = 24;
export const IMAGE_GEN_WINDOW_MS = 10 * 60 * 1000;
export const IMAGE_GEN_MAX_PER_WINDOW = 4;
export const MAX_EDIT_IMAGES = 16;
export const MAX_IMAGE_REF_CHARS = 20 * 1024 * 1024;
export const UPSTREAM_TIMEOUT_MS = 120000;

const QUALITIES = new Set(['low', 'medium', 'high', 'xhigh', 'max', 'auto']);
const BACKGROUNDS = new Set(['transparent', 'opaque', 'auto']);
const FORMATS = new Set(['png', 'jpeg', 'webp']);
const STANDARD_SIZES = new Set(['auto', '1024x1024', '1536x1024', '1024x1536']);
const SIZE_RE = /^(\d+)x(\d+)$/;

const genLimit = createRateLimiter({ windowMs: IMAGE_GEN_WINDOW_MS, max: IMAGE_GEN_MAX_PER_WINDOW });
const memoryCache = new Map();

const CORS = {
	'access-control-allow-origin': '*',
	'access-control-allow-methods': 'GET, POST, OPTIONS',
	'access-control-allow-headers': 'content-type',
	'cache-control': 'no-store',
};

function jsonResult(body, status = 200) {
	return { status, headers: { ...CORS, 'content-type': 'application/json; charset=utf-8' }, json: body };
}

export function imageGenConfigured(env) {
	return !!(env && typeof env.OPENAI_API_KEY === 'string' && env.OPENAI_API_KEY.trim());
}

export function imageGenStatus(env) {
	return {
		configured: imageGenConfigured(env),
		model: IMAGE_GEN_MODEL,
	};
}

function scrubSecrets(message, env) {
	let text = String(message || 'Image generation failed.');
	const key = env && env.OPENAI_API_KEY;
	if (typeof key === 'string' && key.length >= 8) text = text.split(key).join('***');
	return text.replace(/Bearer\s+\S+/gi, 'Bearer ***').slice(0, 300);
}

function cacheGet(cache, key, now) {
	const store = cache || memoryCache;
	const hit = store.get(key);
	if (!hit) return null;
	if (hit.expires <= now) {
		store.delete(key);
		return null;
	}
	return hit.value;
}

function cachePut(cache, key, value, now) {
	const store = cache || memoryCache;
	store.set(key, { value, expires: now + CACHE_TTL_MS });
	if (store.size > CACHE_MAX_ENTRIES) {
		for (const [id, entry] of store) {
			if (entry.expires <= now) store.delete(id);
		}
		while (store.size > CACHE_MAX_ENTRIES) {
			const first = store.keys().next().value;
			if (first == null) break;
			store.delete(first);
		}
	}
}

async function sha256Hex(text) {
	const bytes = new TextEncoder().encode(text);
	const digest = await crypto.subtle.digest('SHA-256', bytes);
	return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export function validImageSize(raw) {
	const size = String(raw || 'auto').trim().toLowerCase() || 'auto';
	if (STANDARD_SIZES.has(size)) return { size };
	const match = SIZE_RE.exec(size);
	if (!match) return { error: 'size must be auto, 1024x1024, 1536x1024, 1024x1536, or WIDTHxHEIGHT.' };
	const width = Number(match[1]);
	const height = Number(match[2]);
	if (!Number.isInteger(width) || !Number.isInteger(height)) return { error: 'size edges must be integers.' };
	if (width % 16 !== 0 || height % 16 !== 0) return { error: 'custom size edges must be multiples of 16.' };
	if (width > 3840 || height > 3840) return { error: 'custom size edges must be at most 3840 pixels.' };
	const ratio = width / height;
	if (ratio < 1 / 3 || ratio > 3) return { error: 'custom size aspect ratio must be between 1:3 and 3:1.' };
	const pixels = width * height;
	if (pixels < 655360 || pixels > 8294400) return { error: 'custom size must have 655360 to 8294400 pixels.' };
	return { size: `${width}x${height}` };
}

function clampN(raw) {
	if (raw == null || raw === '') return 1;
	const n = Number(raw);
	if (!Number.isInteger(n) || n < 1 || n > 10) return { error: 'n must be an integer from 1 to 10.' };
	return n;
}

function pickEnum(raw, allowed, fallback, label) {
	if (raw == null || raw === '') return fallback;
	const value = String(raw).trim().toLowerCase();
	if (!allowed.has(value)) return { error: `${label} must be ${[...allowed].join(', ')}.` };
	return value;
}

function imageRefOk(value) {
	const raw = String(value || '').trim();
	if (!raw) return { error: 'Each image needs a URL or data URL.' };
	if (raw.length > MAX_IMAGE_REF_CHARS) return { error: 'An image reference is too large.' };
	if (/^data:image\/(png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=\s]+$/i.test(raw)) {
		return { image_url: raw.replace(/\s+/g, '') };
	}
	try {
		const url = new URL(raw);
		if (url.protocol !== 'https:') return { error: 'Image URLs must be https or a data URL.' };
		return { image_url: url.toString() };
	} catch {
		return { error: 'Each image must be an https URL or a data URL.' };
	}
}

function collectImages(body) {
	const raw = body.images ?? body.image ?? body.referenceImages ?? body.reference_images;
	if (raw == null) return { error: 'images is required for an edit.' };
	const list = Array.isArray(raw) ? raw : [raw];
	if (!list.length) return { error: 'images is required for an edit.' };
	if (list.length > MAX_EDIT_IMAGES) return { error: `At most ${MAX_EDIT_IMAGES} images per edit.` };
	const images = [];
	for (const item of list) {
		const value = item && typeof item === 'object' ? (item.image_url || item.url || item.dataUrl || item.data_url) : item;
		const parsed = imageRefOk(value);
		if (parsed.error) return parsed;
		images.push(parsed);
	}
	return { images };
}

function optionalImage(body, key) {
	const raw = body[key];
	if (raw == null || raw === '') return null;
	const value = raw && typeof raw === 'object' ? (raw.image_url || raw.url || raw.dataUrl) : raw;
	return imageRefOk(value);
}

function readPrompt(body) {
	const prompt = String(body?.prompt || '').replace(/\s+/g, ' ').trim();
	if (!prompt) return { error: 'prompt is required.' };
	if (prompt.length > PROMPT_MAX) return { error: `prompt is too long (max ${PROMPT_MAX} characters).` };
	return { prompt };
}

function commonFields(body) {
	const size = validImageSize(body.size);
	if (size.error) return size;
	const quality = pickEnum(body.quality, QUALITIES, 'auto', 'quality');
	if (quality.error) return quality;
	const background = pickEnum(body.background, BACKGROUNDS, 'auto', 'background');
	if (background.error) return background;
	const outputFormat = pickEnum(body.outputFormat ?? body.output_format, FORMATS, 'png', 'output_format');
	if (outputFormat.error) return outputFormat;
	if (background === 'transparent' && outputFormat === 'jpeg') {
		return { error: 'transparent backgrounds need output_format png or webp.' };
	}
	const n = clampN(body.n);
	if (n && n.error) return n;
	const fields = {
		model: IMAGE_GEN_MODEL,
		size: size.size,
		quality,
		background,
		output_format: outputFormat,
		n,
	};
	if (outputFormat === 'jpeg' || outputFormat === 'webp') {
		if (body.outputCompression != null || body.output_compression != null) {
			const compression = Number(body.outputCompression ?? body.output_compression);
			if (!Number.isInteger(compression) || compression < 0 || compression > 100) {
				return { error: 'output_compression must be an integer from 0 to 100.' };
			}
			fields.output_compression = compression;
		}
	}
	return fields;
}

function mimeFor(format) {
	if (format === 'jpeg') return 'image/jpeg';
	if (format === 'webp') return 'image/webp';
	return 'image/png';
}

function publicResult(data, request, cached) {
	const format = data?.output_format || request.output_format || 'png';
	const images = (data?.data || []).map((item) => ({
		b64: item?.b64_json || '',
		mime: mimeFor(format),
	})).filter((item) => item.b64);
	return {
		model: data?.model || IMAGE_GEN_MODEL,
		size: data?.size || request.size,
		quality: data?.quality || request.quality,
		background: data?.background || request.background,
		outputFormat: format,
		images,
		cached: !!cached,
	};
}

async function readUpstreamError(response, env) {
	let message = `OpenAI image API failed (${response.status}).`;
	try {
		const data = await response.json();
		const upstream = data?.error?.message || data?.error_description || data?.message;
		if (upstream) message = String(upstream);
	} catch { /* keep the status text */ }
	return scrubSecrets(message, env);
}

async function fetchOpenAI(fetchFn, path, payload, env) {
	const key = String(env.OPENAI_API_KEY || '').trim();
	const upstream = await fetchFn(`${OPENAI_IMAGES_ORIGIN}${path}`, {
		method: 'POST',
		headers: {
			Authorization: `Bearer ${key}`,
			'Content-Type': 'application/json',
			Accept: 'application/json',
		},
		body: JSON.stringify(payload),
		signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
	});
	if (!upstream.ok) {
		const error = await readUpstreamError(upstream, env);
		const status = upstream.status === 401 || upstream.status === 403 ? 502 : (upstream.status >= 400 ? upstream.status : 502);
		return { error, status };
	}
	const data = await upstream.json();
	return { data };
}

function missingKey() {
	return jsonResult({
		error: 'OPENAI_API_KEY is not configured on the server.',
		configured: false,
		model: IMAGE_GEN_MODEL,
	}, 503);
}

export async function handleImageGenRequest({
	method,
	path,
	body,
	env,
	fetchImpl,
	clientIp,
	allowRequest,
	cache,
	now,
} = {}) {
	const verb = String(method || 'GET').toUpperCase();
	const clean = String(path || '/').replace(/\/+$/, '') || '/';
	const fetchFn = fetchImpl || fetch;
	const clock = typeof now === 'function' ? now : () => Date.now();
	const payload = body && typeof body === 'object' ? body : {};

	if (verb === 'OPTIONS') return jsonResult({ ok: true }, 204);

	if ((verb === 'GET' || verb === 'POST') && clean === '/api/image-gen') {
		if (verb === 'GET') return jsonResult(imageGenStatus(env));
	}

	const isGenerate = (verb === 'POST' && (clean === '/api/image-gen' || clean === '/api/image-gen/generations'));
	const isEdit = verb === 'POST' && clean === '/api/image-gen/edits';
	if (!isGenerate && !isEdit) return jsonResult({ error: 'Not found' }, 404);

	const prompt = readPrompt(payload);
	if (prompt.error) return jsonResult({ error: prompt.error }, 400);
	const fields = commonFields(payload);
	if (fields.error) return jsonResult({ error: fields.error }, 400);

	let request = { ...fields, prompt: prompt.prompt };
	let upstreamPath = '/images/generations';
	if (isEdit) {
		const images = collectImages(payload);
		if (images.error) return jsonResult({ error: images.error }, 400);
		request = { ...request, images: images.images };
		const mask = optionalImage(payload, 'mask');
		if (mask && mask.error) return jsonResult({ error: mask.error }, 400);
		const markup = optionalImage(payload, 'markup');
		if (markup && markup.error) return jsonResult({ error: markup.error }, 400);
		if (mask && markup) return jsonResult({ error: 'mask and markup cannot be combined.' }, 400);
		if (mask) request.mask = mask;
		if (markup) request.markup = markup;
		upstreamPath = '/images/edits';
	}

	if (!imageGenConfigured(env)) return missingKey();

	const cacheKey = await sha256Hex(JSON.stringify({ path: upstreamPath, request }));
	const cached = cacheGet(cache, cacheKey, clock());
	if (cached) return jsonResult({ ...cached, cached: true });

	const allowed = typeof allowRequest === 'function' ? allowRequest(clientIp || 'unknown') : genLimit(clientIp || 'unknown');
	if (!allowed) {
		return jsonResult({ error: 'Too many image generation requests. Wait a few minutes and try again.', code: 'rate_limited' }, 429);
	}

	try {
		const upstream = await fetchOpenAI(fetchFn, upstreamPath, request, env);
		if (upstream.error) return jsonResult({ error: upstream.error, configured: true, model: IMAGE_GEN_MODEL }, upstream.status);
		const mapped = publicResult(upstream.data || {}, request, false);
		if (!mapped.images.length) return jsonResult({ error: 'OpenAI returned no image.', configured: true }, 502);
		cachePut(cache, cacheKey, mapped, clock());
		return jsonResult(mapped);
	} catch (err) {
		return jsonResult({ error: scrubSecrets(err?.message || 'Image generation failed.', env) }, 502);
	}
}

export function resetImageGenCacheForTests() {
	memoryCache.clear();
}
