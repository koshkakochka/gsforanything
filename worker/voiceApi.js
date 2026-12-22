// Grok Voice proxy: TTS and STT. The XAI_API_KEY stays on the server.
// Shared by site-source/server.js (Express) and worker/index.js (Cloudflare).
// Browser clients call /api/voice, /api/tts and /api/stt. They never see the key.

import { createRateLimiter } from '../site-source/sceneDescription.js';

export const XAI_VOICE_ORIGIN = 'https://api.x.ai';
export const TTS_PATH = '/v1/tts';
export const STT_PATH = '/v1/stt';
export const STT_MODEL = 'grok-voice-transcribe-2.0';
export const TTS_TEXT_MAX = 4000;
export const STT_AUDIO_MAX_BYTES = 8 * 1024 * 1024;

export const GROK_VOICES = [
	{ id: 'eve', name: 'Eve', gender: 'female', tone: 'Energetic and upbeat' },
	{ id: 'ara', name: 'Ara', gender: 'female', tone: 'Warm and friendly' },
	{ id: 'luna', name: 'Luna', gender: 'female', tone: 'Gentle and patient' },
	{ id: 'carina', name: 'Carina', gender: 'female', tone: 'Soft and empathetic' },
	{ id: 'iris', name: 'Iris', gender: 'female', tone: 'Friendly and upbeat' },
	{ id: 'celeste', name: 'Celeste', gender: 'female', tone: 'Compassionate and reassuring' },
	{ id: 'aurora', name: 'Aurora', gender: 'female', tone: 'Serene and steady' },
	{ id: 'liora', name: 'Liora', gender: 'female', tone: 'Calm and grounded' },
	{ id: 'leo', name: 'Leo', gender: 'male', tone: 'Authoritative and strong' },
	{ id: 'rex', name: 'Rex', gender: 'male', tone: 'Confident and clear' },
	{ id: 'sal', name: 'Sal', gender: 'male', tone: 'Smooth and balanced' },
	{ id: 'orion', name: 'Orion', gender: 'male', tone: 'Rich and cinematic' },
	{ id: 'atlas', name: 'Atlas', gender: 'male', tone: 'Confident and commanding' },
	{ id: 'perseus', name: 'Perseus', gender: 'male', tone: 'Strong and trustworthy' },
];

const VOICE_IDS = new Set(GROK_VOICES.map((voice) => voice.id));
const FEMALE_IDS = GROK_VOICES.filter((voice) => voice.gender === 'female').map((voice) => voice.id);
const MALE_IDS = GROK_VOICES.filter((voice) => voice.gender === 'male').map((voice) => voice.id);

const ttsLimit = createRateLimiter({ windowMs: 10 * 60 * 1000, max: 40 });
const sttLimit = createRateLimiter({ windowMs: 10 * 60 * 1000, max: 20 });

const CORS = {
	'access-control-allow-origin': '*',
	'access-control-allow-methods': 'GET, POST, OPTIONS',
	'access-control-allow-headers': 'content-type',
	'cache-control': 'no-store',
};

function jsonResult(body, status = 200) {
	return { status, headers: { ...CORS, 'content-type': 'application/json; charset=utf-8' }, json: body };
}

function bytesResult(bytes, contentType, status = 200) {
	return {
		status,
		headers: { ...CORS, 'content-type': contentType || 'audio/mpeg' },
		bytes,
	};
}

export function voiceConfigured(env) {
	return !!(env && typeof env.XAI_API_KEY === 'string' && env.XAI_API_KEY.trim());
}

export function resolveVoiceId(voice) {
	const requested = String(voice || '').trim().toLowerCase();
	if (!requested) return 'eve';
	if (requested === 'female' || requested === 'woman' || requested === 'girl' || /^f[1-5]$/.test(requested)) return 'eve';
	if (requested === 'male' || requested === 'man' || requested === 'boy' || /^m[1-7]$/.test(requested)) return 'leo';
	if (VOICE_IDS.has(requested)) return requested;
	if (/^[a-z][a-z0-9_-]{0,40}$/.test(requested)) return requested;
	return 'eve';
}

export function resolveLanguage(language, voice) {
	const lang = String(language || '').trim();
	if (lang) return lang.slice(0, 16);
	const requested = String(voice || '').trim();
	if (/^[a-z]{2}(-[A-Za-z]{2})?$/.test(requested)) return requested;
	return 'en';
}

function scrubSecrets(message, env) {
	let text = String(message || 'Voice request failed.');
	const key = env && env.XAI_API_KEY;
	if (typeof key === 'string' && key.length >= 8) text = text.split(key).join('***');
	return text.replace(/Bearer\s+\S+/gi, 'Bearer ***').slice(0, 300);
}

function decodeBase64(value) {
	const raw = String(value || '').replace(/\s+/g, '');
	if (!raw) return new Uint8Array(0);
	if (typeof Buffer !== 'undefined') return new Uint8Array(Buffer.from(raw, 'base64'));
	const binary = atob(raw);
	const out = new Uint8Array(binary.length);
	for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i);
	return out;
}

function encodeBase64(bytes) {
	if (typeof Buffer !== 'undefined') return Buffer.from(bytes).toString('base64');
	let binary = '';
	const chunk = 0x8000;
	for (let i = 0; i < bytes.length; i += chunk) {
		binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
	}
	return btoa(binary);
}

function looksLikeJson(bytes, contentType) {
	if (String(contentType || '').includes('application/json')) return true;
	if (!bytes || !bytes.length) return false;
	const first = bytes[0];
	return first === 0x7b || first === 0x5b; // { or [
}

async function readTtsAudio(response) {
	const contentType = response.headers.get('content-type') || '';
	const bytes = new Uint8Array(await response.arrayBuffer());
	if (!looksLikeJson(bytes, contentType)) {
		return { bytes, contentType: contentType.split(';')[0] || 'audio/mpeg' };
	}
	let data;
	try {
		data = JSON.parse(new TextDecoder().decode(bytes));
	} catch {
		throw new Error('Grok TTS returned audio that could not be read.');
	}
	if (data && typeof data.audio === 'string' && data.audio) {
		return {
			bytes: decodeBase64(data.audio),
			contentType: data.content_type || data.contentType || 'audio/mpeg',
			duration: data.duration,
		};
	}
	const message = data?.error?.message || data?.error || data?.message || 'Grok TTS returned no audio.';
	throw new Error(typeof message === 'string' ? message : 'Grok TTS returned no audio.');
}

function audioFromBody(body) {
	if (!body || typeof body !== 'object') return null;
	const mimeType = String(body.mimeType || body.contentType || 'audio/webm').slice(0, 80);
	const filename = String(body.filename || guessFilename(mimeType)).replace(/[^A-Za-z0-9._-]/g, '').slice(0, 80) || 'speech.webm';
	if (typeof body.audio === 'string' && body.audio) {
		const bytes = decodeBase64(body.audio);
		return { bytes, mimeType, filename };
	}
	if (typeof body.file === 'string' && body.file) {
		const bytes = decodeBase64(body.file);
		return { bytes, mimeType, filename };
	}
	return null;
}

function guessFilename(mimeType) {
	const mime = String(mimeType || '').toLowerCase();
	if (mime.includes('wav')) return 'speech.wav';
	if (mime.includes('mpeg') || mime.includes('mp3')) return 'speech.mp3';
	if (mime.includes('ogg')) return 'speech.ogg';
	if (mime.includes('mp4') || mime.includes('m4a')) return 'speech.m4a';
	return 'speech.webm';
}

async function readUpstreamError(response, env) {
	let text = '';
	try { text = await response.text(); } catch { text = ''; }
	let message = `Grok Voice returned HTTP ${response.status}`;
	try {
		const data = JSON.parse(text);
		message = data?.error?.message || data?.error || data?.message || message;
	} catch {
		if (text) message = text;
	}
	return scrubSecrets(message, env);
}

export function voiceStatus(env) {
	const configured = voiceConfigured(env);
	return {
		configured,
		tts: configured,
		stt: configured,
		voices: GROK_VOICES,
		femaleVoices: FEMALE_IDS,
		maleVoices: MALE_IDS,
		defaultVoice: 'eve',
	};
}

export async function handleVoiceRequest({
	method,
	path,
	body,
	env,
	fetchImpl,
	clientIp,
	allowTts,
	allowStt,
} = {}) {
	const verb = String(method || 'GET').toUpperCase();
	const clean = String(path || '/').replace(/\/+$/, '') || '/';
	const fetchFn = fetchImpl || fetch;
	const key = env && env.XAI_API_KEY;

	if (verb === 'OPTIONS') return jsonResult({ ok: true }, 204);

	if (verb === 'GET' && (clean === '/api/voice' || clean === '/api/tts' || clean === '/api/tts/voices')) {
		return jsonResult(voiceStatus(env));
	}

	if (verb === 'POST' && clean === '/api/tts') {
		if (!voiceConfigured(env)) return jsonResult({ error: 'XAI_API_KEY is not configured on the server.', configured: false }, 503);
		if (body == null || typeof body !== 'object') return jsonResult({ error: 'Invalid JSON' }, 400);
		const text = String(body.text ?? '').replace(/\s+/g, ' ').trim();
		if (!text) return jsonResult({ error: 'text is required' }, 400);
		if (text.length > TTS_TEXT_MAX) return jsonResult({ error: `text is too long (${text.length} characters, max ${TTS_TEXT_MAX}).` }, 400);
		const allowed = typeof allowTts === 'function' ? allowTts(clientIp || 'unknown') : ttsLimit(clientIp || 'unknown');
		if (!allowed) return jsonResult({ error: 'Too many speech requests. Wait a few minutes and try again.', code: 'rate_limited' }, 429);

		const voiceId = resolveVoiceId(body.voice_id || body.voice);
		const language = resolveLanguage(body.language, body.voice);
		const payload = {
			text,
			voice_id: voiceId,
			language,
			output_format: { codec: 'mp3', sample_rate: 24000, bit_rate: 128000 },
		};
		try {
			const upstream = await fetchFn(`${XAI_VOICE_ORIGIN}${TTS_PATH}`, {
				method: 'POST',
				headers: {
					Authorization: `Bearer ${key}`,
					'Content-Type': 'application/json',
				},
				body: JSON.stringify(payload),
				signal: AbortSignal.timeout(30000),
			});
			if (!upstream.ok) {
				const error = await readUpstreamError(upstream, env);
				return jsonResult({ error, configured: true }, upstream.status === 401 || upstream.status === 403 ? 502 : (upstream.status >= 400 ? upstream.status : 502));
			}
			const audio = await readTtsAudio(upstream);
			if (!audio.bytes || !audio.bytes.byteLength) return jsonResult({ error: 'Grok TTS returned empty audio.' }, 502);
			if (body.encoding === 'base64' || body.json === true) {
				return jsonResult({
					audio: encodeBase64(audio.bytes),
					contentType: audio.contentType,
					voice: voiceId,
					duration: audio.duration || null,
				});
			}
			return bytesResult(audio.bytes, audio.contentType);
		} catch (err) {
			return jsonResult({ error: scrubSecrets(err?.message || 'Grok TTS failed.', env) }, 502);
		}
	}

	if (verb === 'POST' && clean === '/api/stt') {
		if (!voiceConfigured(env)) return jsonResult({ error: 'XAI_API_KEY is not configured on the server.', configured: false }, 503);
		if (body == null || typeof body !== 'object') return jsonResult({ error: 'Invalid JSON' }, 400);
		const audio = audioFromBody(body);
		if (!audio || !audio.bytes.byteLength) return jsonResult({ error: 'audio is required (base64-encoded recording).' }, 400);
		if (audio.bytes.byteLength > STT_AUDIO_MAX_BYTES) return jsonResult({ error: 'The recording is too large.' }, 413);
		const allowed = typeof allowStt === 'function' ? allowStt(clientIp || 'unknown') : sttLimit(clientIp || 'unknown');
		if (!allowed) return jsonResult({ error: 'Too many transcription requests. Wait a few minutes and try again.', code: 'rate_limited' }, 429);

		try {
			const form = new FormData();
			form.append('model', STT_MODEL);
			const language = String(body.language || '').trim();
			if (language) form.append('language', language.slice(0, 16));
			if (body.format === true || body.format === 'true') form.append('format', 'true');
			const blob = new Blob([audio.bytes], { type: audio.mimeType || 'application/octet-stream' });
			form.append('file', blob, audio.filename);
			const upstream = await fetchFn(`${XAI_VOICE_ORIGIN}${STT_PATH}`, {
				method: 'POST',
				headers: { Authorization: `Bearer ${key}` },
				body: form,
				signal: AbortSignal.timeout(45000),
			});
			if (!upstream.ok) {
				const error = await readUpstreamError(upstream, env);
				return jsonResult({ error, configured: true }, upstream.status === 401 || upstream.status === 403 ? 502 : (upstream.status >= 400 ? upstream.status : 502));
			}
			const data = await upstream.json();
			const text = typeof data?.text === 'string' ? data.text : '';
			return jsonResult({
				text,
				language: data?.language || language || null,
				duration: data?.duration ?? null,
				words: Array.isArray(data?.words) ? data.words : undefined,
			});
		} catch (err) {
			return jsonResult({ error: scrubSecrets(err?.message || 'Grok STT failed.', env) }, 502);
		}
	}

	return jsonResult({ error: 'Not found' }, 404);
}
