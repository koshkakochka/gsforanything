// GPT 6.3 Astra audio and video for Scene chat and Chatbots.
// Request shapes follow OpenAI's Responses API docs:
//   audio:  https://developers.openai.com/api/docs/guides/audio-understanding
//   video:  https://developers.openai.com/api/docs/guides/tools-video-understanding
// Sol and the other public models do not take native audio or video.

export const ASTRA_BACKEND = 'openai-astra';
export const ASTRA_MODEL = 'gpt-6.3-astra';

// Audio: 50 MiB inline data URL, 100 MiB Files API upload, 20 minutes, 64 MiB decoded per request.
export const AUDIO_INLINE_MAX_BYTES = 50 * 1024 * 1024;
export const AUDIO_FILE_MAX_BYTES = 100 * 1024 * 1024;
export const AUDIO_MAX_SECONDS = 20 * 60;
export const AUDIO_DECODED_MAX_BYTES = 64 * 1024 * 1024;

// Video: Files API allows 512 MB. The Worker and local server accept less so a
// single request stays inside typical body limits. Help Center lists MP4 and
// WebM for Astra video understanding; the API guide examples use MP4.
export const VIDEO_OPENAI_MAX_BYTES = 512 * 1024 * 1024;
export const VIDEO_UPLOAD_MAX_BYTES = 80 * 1024 * 1024;

export const AUDIO_FORMATS = {
	'audio/wav': ['.wav'],
	'audio/wave': ['.wav'],
	'audio/x-wav': ['.wav'],
	'audio/mpeg': ['.mp3'],
	'audio/mp3': ['.mp3'],
	'audio/mp4': ['.m4a'],
	'audio/x-m4a': ['.m4a'],
	'audio/webm': ['.webm'],
	'audio/ogg': ['.ogg', '.oga'],
	'audio/pcm': ['.pcm'],
};

export const VIDEO_FORMATS = {
	'video/mp4': ['.mp4'],
	'video/webm': ['.webm'],
};

export const AV_UNSUPPORTED_MESSAGE = 'Audio and video need GPT 6.3 Astra. GPT 6.1 Sol cannot hear or watch recordings.';

const FILE_ID_RE = /^file[a-zA-Z0-9_-]{1,60}$/;

export function backendSupportsAv(id) {
	return String(id || '').toLowerCase() === ASTRA_BACKEND;
}

export function isOpenAIFileId(id) {
	return FILE_ID_RE.test(String(id || ''));
}

function extOf(name) {
	const match = String(name || '').toLowerCase().match(/(\.[a-z0-9]+)$/);
	return match ? match[1] : '';
}

export function classifyAv(name, type) {
	const mime = String(type || '').toLowerCase().split(';')[0].trim();
	const ext = extOf(name);
	if (VIDEO_FORMATS[mime]) return 'video';
	if (AUDIO_FORMATS[mime]) return 'audio';
	if (mime.startsWith('video/')) return 'video-unsupported';
	if (mime.startsWith('audio/')) return 'audio-unsupported';
	if (ext === '.mp4') return 'video';
	if (Object.values(AUDIO_FORMATS).some((exts) => exts.includes(ext))) return 'audio';
	if (Object.values(VIDEO_FORMATS).some((exts) => exts.includes(ext))) return 'video';
	return '';
}

export function mediaTypeFor(name, type, kind) {
	const mime = String(type || '').toLowerCase().split(';')[0].trim();
	if (kind === 'audio' && AUDIO_FORMATS[mime]) return mime === 'audio/mp3' ? 'audio/mpeg' : mime === 'audio/wave' || mime === 'audio/x-wav' ? 'audio/wav' : mime === 'audio/x-m4a' ? 'audio/mp4' : mime;
	if (kind === 'video' && VIDEO_FORMATS[mime]) return mime;
	const ext = extOf(name);
	const table = kind === 'video' ? VIDEO_FORMATS : AUDIO_FORMATS;
	for (const [media, exts] of Object.entries(table)) {
		if (exts.includes(ext) && !media.includes('x-') && media !== 'audio/wave' && media !== 'audio/mp3') return media;
	}
	return mime || (kind === 'video' ? 'video/mp4' : 'audio/wav');
}

export function validateAvUpload({ name, type, size, kind } = {}) {
	const classified = classifyAv(name, type);
	const detected = classified || kind;
	if (detected === 'audio-unsupported') {
		return { ok: false, error: `"${name || 'audio'}" is not a supported audio format. Use WAV, MP3, M4A, WebM, OGG, or PCM.` };
	}
	if (detected === 'video-unsupported') {
		return { ok: false, error: `"${name || 'video'}" is not a supported video format. Use MP4 or WebM.` };
	}
	if (detected !== 'audio' && detected !== 'video') {
		return { ok: false, error: 'Only audio and video uploads use this route.' };
	}
	const bytes = Number(size) || 0;
	if (bytes <= 0) return { ok: false, error: 'The upload is empty.' };
	if (detected === 'audio' && bytes > AUDIO_FILE_MAX_BYTES) {
		return { ok: false, error: `Audio files can be up to ${AUDIO_FILE_MAX_BYTES / (1024 * 1024)} MiB.` };
	}
	if (detected === 'video' && bytes > VIDEO_UPLOAD_MAX_BYTES) {
		return { ok: false, error: `This server accepts videos up to ${VIDEO_UPLOAD_MAX_BYTES / (1024 * 1024)} MiB. OpenAI allows up to ${VIDEO_OPENAI_MAX_BYTES / (1024 * 1024)} MB.` };
	}
	return { ok: true, kind: detected, mediaType: mediaTypeFor(name, type, detected) };
}

export function openaiAudioPart(fileId) {
	return { type: 'input_audio', file_id: String(fileId) };
}

export function openaiVideoPart(fileId) {
	return { type: 'input_video_reference', execution: 'server', file_id: String(fileId) };
}

export function openaiVideoTool() {
	return { type: 'video_read', execution: 'server' };
}

export function contentHasAv(content) {
	if (!Array.isArray(content)) return false;
	return content.some((part) => part && (part.type === 'input_audio' || part.type === 'input_video_reference' || part.type === 'input_video'));
}

export function messagesHaveAv(messages) {
	return (messages || []).some((message) => contentHasAv(message?.content) || (message?.attachments || []).some((att) => att && (att.kind === 'audio' || att.kind === 'video') && att.fileId));
}

export function messagesHaveVideo(messages) {
	return (messages || []).some((message) => {
		if (Array.isArray(message?.content) && message.content.some((part) => part && (part.type === 'input_video_reference' || part.type === 'input_video'))) return true;
		return (message?.attachments || []).some((att) => att && att.kind === 'video' && att.fileId);
	});
}

export function cleanAvAttachments(list) {
	if (!Array.isArray(list)) return [];
	const out = [];
	for (const item of list.slice(0, 4)) {
		if (!item || (item.kind !== 'audio' && item.kind !== 'video' && item.kind !== 'image')) continue;
		const fileId = String(item.fileId || '');
		if ((item.kind === 'audio' || item.kind === 'video') && !isOpenAIFileId(fileId)) continue;
		out.push({
			kind: item.kind,
			fileId: fileId || undefined,
			name: String(item.name || item.kind).slice(0, 180),
			mediaType: String(item.mediaType || '').slice(0, 80),
		});
	}
	return out;
}

export function avPartsFromAttachments(attachments) {
	const parts = [];
	for (const att of attachments || []) {
		if (!att?.fileId || !isOpenAIFileId(att.fileId)) continue;
		if (att.kind === 'audio') parts.push(openaiAudioPart(att.fileId));
		if (att.kind === 'video') parts.push(openaiVideoPart(att.fileId));
	}
	return parts;
}

export function applyAvToMessages(messages) {
	return (messages || []).map((message) => {
		if (!message || message.role !== 'user') return message;
		const parts = avPartsFromAttachments(message.attachments);
		if (!parts.length) return message;
		const text = typeof message.content === 'string' ? message.content : '';
		const existing = Array.isArray(message.content) ? message.content : [{ type: 'text', text: text || '(see attached recording)' }];
		return { ...message, content: [...existing, ...parts] };
	});
}

export function rejectAvIfUnsupported(backend, messages) {
	if (!messagesHaveAv(messages)) return null;
	if (backendSupportsAv(backend)) return null;
	return AV_UNSUPPORTED_MESSAGE;
}

export function withVideoTool(tools, messages) {
	const list = Array.isArray(tools) ? tools.slice() : [];
	if (messagesHaveVideo(messages) && !list.some((tool) => tool && tool.type === 'video_read')) {
		list.push(openaiVideoTool());
	}
	return list;
}

export async function uploadOpenAIUserFile(apiKey, bytes, filename, contentType) {
	if (!apiKey) return { ok: false, status: 400, error: 'OPENAI_API_KEY is not configured on the server.' };
	const form = new FormData();
	form.append('purpose', 'user_data');
	form.append('file', new Blob([bytes], { type: contentType || 'application/octet-stream' }), filename || 'upload.bin');
	const res = await fetch('https://api.openai.com/v1/files', {
		method: 'POST',
		headers: { authorization: `Bearer ${apiKey}` },
		body: form,
	});
	const text = await res.text();
	let parsed = null;
	try { parsed = JSON.parse(text); } catch { parsed = null; }
	if (!res.ok) {
		return { ok: false, status: res.status >= 400 ? res.status : 502, error: String(parsed?.error?.message || text || 'OpenAI file upload failed.').slice(0, 300) };
	}
	const id = String(parsed?.id || '');
	if (!isOpenAIFileId(id)) return { ok: false, status: 502, error: 'OpenAI did not return a file id.' };
	return { ok: true, fileId: id, bytes: parsed?.bytes ?? bytes.byteLength ?? bytes.length };
}

export async function readUploadBytes(request, maxBytes) {
	const declared = Number(request.headers.get('content-length') || 0);
	if (declared > maxBytes) return { ok: false, status: 413, error: `The upload is too large (max ${Math.round(maxBytes / (1024 * 1024))} MiB).` };
	const buf = await request.arrayBuffer();
	if (!buf.byteLength) return { ok: false, status: 400, error: 'The upload is empty.' };
	if (buf.byteLength > maxBytes) return { ok: false, status: 413, error: `The upload is too large (max ${Math.round(maxBytes / (1024 * 1024))} MiB).` };
	return { ok: true, bytes: buf };
}
