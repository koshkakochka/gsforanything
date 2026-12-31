// Attach and record audio/video in Scene chat and Chatbots.
import {
	AV_UNSUPPORTED_MESSAGE,
	backendSupportsAv,
	classifyAv,
	validateAvUpload,
} from './chatMedia.js';

export async function uploadChatMedia(file, kind) {
	const check = validateAvUpload({ name: file.name, type: file.type, size: file.size, kind });
	if (!check.ok) throw new Error(check.error);
	const res = await fetch('/api/chat-media', {
		method: 'POST',
		headers: {
			'content-type': check.mediaType,
			'x-gs-filename': file.name || (kind === 'video' ? 'clip.webm' : 'clip.webm'),
			'x-gs-media-kind': kind,
		},
		body: file,
	});
	const body = await res.json().catch(() => ({}));
	if (!res.ok) throw new Error(body.error || `Upload failed (${res.status})`);
	if (!body.fileId) throw new Error('The server did not return a file id.');
	return body;
}

export async function ensureAvUploaded(attachments) {
	for (const att of attachments || []) {
		if (att.kind !== 'audio' && att.kind !== 'video') continue;
		if (att.fileId) continue;
		if (!att.file) throw new Error(`"${att.name}" is missing its recording.`);
		const uploaded = await uploadChatMedia(att.file, att.kind);
		att.fileId = uploaded.fileId;
		att.mediaType = uploaded.mediaType || att.mediaType;
	}
	return attachments;
}

export function avAttachmentsFrom(list) {
	return (list || []).filter((att) => att && (att.kind === 'audio' || att.kind === 'video'));
}

function pickMime(kind) {
	const types = kind === 'video'
		? ['video/webm;codecs=vp8,opus', 'video/webm', 'video/mp4']
		: ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4'];
	if (typeof MediaRecorder === 'undefined') return '';
	return types.find((type) => MediaRecorder.isTypeSupported?.(type)) || '';
}

export async function recordClip(kind, { maxMs = 20000 } = {}) {
	if (!navigator.mediaDevices?.getUserMedia) throw new Error('This browser cannot record audio or video.');
	const stream = await navigator.mediaDevices.getUserMedia(kind === 'video' ? { audio: true, video: true } : { audio: true });
	const mime = pickMime(kind);
	const recorder = mime ? new MediaRecorder(stream, { mimeType: mime }) : new MediaRecorder(stream);
	const chunks = [];
	recorder.ondataavailable = (event) => { if (event.data?.size) chunks.push(event.data); };
	const stopped = new Promise((resolve, reject) => {
		recorder.onerror = () => reject(new Error('Recording failed.'));
		recorder.onstop = () => resolve();
	});
	recorder.start();
	await new Promise((resolve) => setTimeout(resolve, maxMs));
	if (recorder.state !== 'inactive') recorder.stop();
	await stopped;
	for (const track of stream.getTracks()) track.stop();
	const type = recorder.mimeType || mime || (kind === 'video' ? 'video/webm' : 'audio/webm');
	const blob = new Blob(chunks, { type });
	const ext = type.includes('mp4') ? (kind === 'video' ? 'mp4' : 'm4a') : 'webm';
	return new File([blob], `${kind}-${Date.now()}.${ext}`, { type });
}

export function syncAvControls({ backend, attachInput, recordButtons = [], noteEl, acceptWhenOn, acceptWhenOff }) {
	const on = backendSupportsAv(backend);
	if (attachInput && acceptWhenOn && acceptWhenOff) attachInput.accept = on ? acceptWhenOn : acceptWhenOff;
	for (const btn of recordButtons) {
		if (!btn) continue;
		btn.hidden = !on;
		btn.disabled = !on;
	}
	if (noteEl) {
		noteEl.hidden = on;
		noteEl.textContent = on ? '' : AV_UNSUPPORTED_MESSAGE;
	}
	return on;
}

export function rejectAvFiles(files, backend) {
	if (backendSupportsAv(backend)) return '';
	const blocked = [...(files || [])].filter((file) => {
		const kind = classifyAv(file.name, file.type);
		return kind === 'audio' || kind === 'video' || kind === 'audio-unsupported' || kind === 'video-unsupported';
	});
	return blocked.length ? AV_UNSUPPORTED_MESSAGE : '';
}
