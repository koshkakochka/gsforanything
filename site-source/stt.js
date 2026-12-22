// Scene speech-to-text: GS.stt.transcribe(blob) and GS.stt.listen().
// Prefers Grok Voice through /api/stt when the Grok Voice dependency is on
// and the server has XAI_API_KEY. Falls back to in-browser Whisper
// (Xenova/whisper-tiny.en) so a scene can still listen offline.

const STT_CDN = 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@3/+esm';
const STT_MODEL = 'Xenova/whisper-tiny.en';
const DEFAULT_LISTEN_MS = 8000;
const MAX_LISTEN_MS = 15000;

export function createStt(env = {}) {
	const host = () => env.window || (typeof window !== 'undefined' ? window : {});
	const fetchImpl = env.fetchImpl || ((...args) => host().fetch(...args));
	let statusCache = null;
	let whisperLoad = null;
	let listening = null;

	function deps() {
		return host().GS_DEPS;
	}

	function grokForcedOff(opts) {
		if (opts && (opts.engine === 'whisper' || opts.engine === 'local')) return true;
		if (typeof env.grokEnabled === 'function') return !env.grokEnabled();
		const list = deps();
		if (list && typeof list.isEnabled === 'function') return !list.isEnabled('voice');
		return false;
	}

	async function grokStatus() {
		if (typeof env.grokStatus === 'function') return env.grokStatus();
		if (statusCache) return statusCache;
		try {
			const res = await fetchImpl('/api/voice');
			const data = await res.json();
			statusCache = data && typeof data === 'object' ? data : { configured: false };
		} catch {
			statusCache = { configured: false };
		}
		return statusCache;
	}

	async function grokReady(opts) {
		if (opts && opts.engine === 'grok') {
			const status = await grokStatus();
			return !!status.configured;
		}
		if (grokForcedOff(opts)) return false;
		const status = await grokStatus();
		return !!status.configured;
	}

	async function blobToBase64(blob) {
		if (typeof env.toBase64 === 'function') return env.toBase64(blob);
		const bytes = new Uint8Array(await blob.arrayBuffer());
		let binary = '';
		const chunk = 0x8000;
		for (let i = 0; i < bytes.length; i += chunk) {
			binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
		}
		return btoa(binary);
	}

	async function transcribeGrok(blob, opts) {
		const audio = await blobToBase64(blob);
		const res = await fetchImpl('/api/stt', {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({
				audio,
				mimeType: blob.type || 'audio/webm',
				filename: opts.filename || undefined,
				language: opts.language || undefined,
				format: opts.format === true,
			}),
		});
		const data = await res.json().catch(() => ({}));
		if (!res.ok) {
			const err = new Error(data.error || `Speech-to-text failed (${res.status})`);
			err.status = res.status;
			err.code = data.code;
			throw err;
		}
		return {
			text: String(data.text || '').trim(),
			language: data.language || null,
			duration: data.duration ?? null,
			engine: 'grok',
		};
	}

	async function decodeTo16kMono(blob) {
		if (typeof env.decodeAudio === 'function') return env.decodeAudio(blob);
		const win = host();
		const AC = win.AudioContext || win.webkitAudioContext;
		if (!AC) throw new Error('Web Audio is not available');
		const buf = await blob.arrayBuffer();
		const tmp = new AC();
		let decoded;
		try {
			decoded = await tmp.decodeAudioData(buf.slice(0));
		} finally {
			try { tmp.close(); } catch { /* ignore */ }
		}
		const rate = 16000;
		const Offline = win.OfflineAudioContext || win.webkitOfflineAudioContext;
		if (!Offline) return decoded.getChannelData(0);
		const offline = new Offline(1, Math.max(1, Math.ceil(decoded.duration * rate)), rate);
		const src = offline.createBufferSource();
		src.buffer = decoded;
		src.connect(offline.destination);
		src.start(0);
		const rendered = await offline.startRendering();
		return rendered.getChannelData(0);
	}

	async function loadWhisper() {
		if (typeof env.transcribeLocal === 'function') return env.transcribeLocal;
		if (whisperLoad) return whisperLoad;
		whisperLoad = (async () => {
			const { pipeline, env: xfEnv } = await import(STT_CDN);
			if (xfEnv) xfEnv.allowLocalModels = false;
			const asr = await pipeline('automatic-speech-recognition', STT_MODEL);
			return async (blob) => {
				const audio = await decodeTo16kMono(blob);
				const out = await asr(audio);
				return String(out && out.text ? out.text : '').trim();
			};
		})().catch((err) => {
			whisperLoad = null;
			throw err;
		});
		return whisperLoad;
	}

	async function transcribeWhisper(blob) {
		if (typeof env.transcribeLocal === 'function') {
			const text = await env.transcribeLocal(blob);
			return { text: String(text || '').trim(), engine: 'whisper' };
		}
		const run = await loadWhisper();
		const text = await run(blob);
		return { text: String(text || '').trim(), engine: 'whisper' };
	}

	async function asBlob(input) {
		if (!input) throw new Error('Pass a recording (Blob, ArrayBuffer, or typed array).');
		if (typeof Blob !== 'undefined' && input instanceof Blob) return input;
		if (input instanceof ArrayBuffer) return new Blob([input], { type: 'audio/webm' });
		if (ArrayBuffer.isView(input)) return new Blob([input], { type: 'audio/webm' });
		throw new Error('Pass a recording (Blob, ArrayBuffer, or typed array).');
	}

	async function transcribe(input, opts = {}) {
		const blob = await asBlob(input);
		if (!blob.size) return { text: '', engine: 'none' };
		if (await grokReady(opts)) {
			try {
				return await transcribeGrok(blob, opts);
			} catch (err) {
				if (opts.engine === 'grok') throw err;
			}
		} else if (opts.engine === 'grok') {
			throw new Error('Grok Voice is not available. Turn on the Grok Voice dependency and set XAI_API_KEY on the server.');
		}
		return transcribeWhisper(blob);
	}

	function recorderMime() {
		const MR = host().MediaRecorder;
		if (!MR || typeof MR.isTypeSupported !== 'function') return '';
		for (const type of ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg']) {
			if (MR.isTypeSupported(type)) return type;
		}
		return '';
	}

	async function recordOnce(opts) {
		if (typeof env.record === 'function') return env.record(opts);
		const win = host();
		const md = win.navigator?.mediaDevices;
		if (!md || typeof md.getUserMedia !== 'function' || typeof win.MediaRecorder !== 'function') {
			throw new Error('Microphone capture is not available in this browser.');
		}
		const maxMs = Math.min(MAX_LISTEN_MS, Math.max(500, Number(opts.maxMs) || DEFAULT_LISTEN_MS));
		const stream = await md.getUserMedia({ audio: true });
		const mime = recorderMime();
		const rec = mime ? new win.MediaRecorder(stream, { mimeType: mime }) : new win.MediaRecorder(stream);
		const chunks = [];
		rec.ondataavailable = (event) => { if (event.data && event.data.size) chunks.push(event.data); };
		const stopped = new Promise((resolve) => {
			rec.onstop = () => resolve();
		});
		rec.start();
		listening = {
			stop() {
				try { if (rec.state !== 'inactive') rec.stop(); } catch { /* already stopped */ }
			},
		};
		const timer = setTimeout(() => listening?.stop(), maxMs);
		try {
			await stopped;
		} finally {
			clearTimeout(timer);
			listening = null;
			for (const track of stream.getTracks()) {
				try { track.stop(); } catch { /* ignore */ }
			}
		}
		if (!chunks.length) return new Blob([], { type: mime || 'audio/webm' });
		return new Blob(chunks, { type: chunks[0].type || mime || 'audio/webm' });
	}

	async function listen(opts = {}) {
		const blob = await recordOnce(opts);
		const result = await transcribe(blob, opts);
		return { ...result, blob };
	}

	function stop() {
		try { listening?.stop(); } catch { /* ignore */ }
	}

	const api = {
		transcribe,
		listen,
		stop,
		async available() {
			const grok = await grokReady({});
			return { grok, whisper: true, engine: grok ? 'grok' : 'whisper' };
		},
		get listening() { return !!listening; },
	};
	return api;
}

export function installStt() {
	if (typeof window === 'undefined') return null;
	const api = createStt({ window });
	window.GS = window.GS || {};
	window.GS.stt = api;
	window.GS.voice = window.GS.voice || {};
	window.GS.voice.stt = api;
	window.__gsProvideDep = window.__gsProvideDep || {};
	window.__gsProvideDep.voice = () => api;
	window.__gsProvideDep.stt = () => api;
	return api;
}
