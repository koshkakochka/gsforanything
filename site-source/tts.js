// Unified speech for scene code: GS.tts.speak(text, { voice, rate }) and GS.tts.stop().
// When the Grok Voice dependency is on and the server has XAI_API_KEY, speech
// goes through /api/tts (Grok Voice). Otherwise it uses speechSynthesis when
// the browser has it. If that is missing, or the TTS dependency is on, it
// uses meSpeak 2.0.7 (eSpeak, GPL-3.0) from vendor_modules/mespeak. That
// runtime is 1,663,165 bytes (555,149 gzipped): mespeak.js, mespeak-core.js,
// and the English US voice. It is loaded on the first spoken line and then
// works offline.

const DEFAULT_SPEED = 175;

export function clampRate(rate) {
	const n = Number(rate);
	if (!Number.isFinite(n) || n <= 0) return 1;
	return Math.min(2, Math.max(0.5, n));
}

export function mespeakOptions(opts = {}) {
	const requested = String(opts.voice || '').trim();
	let variant = '';
	if (/^f[1-5]$/i.test(requested) || /^m[1-7]$/i.test(requested)) variant = requested.toLowerCase();
	else if (/female/i.test(requested)) variant = 'f2';
	else if (/\bmale\b/i.test(requested)) variant = 'm3';
	const options = { speed: Math.round(DEFAULT_SPEED * clampRate(opts.rate)), voice: 'en/en-us' };
	if (variant) options.variant = variant;
	return options;
}

export function grokVoiceId(voice) {
	const requested = String(voice || '').trim().toLowerCase();
	if (!requested) return 'eve';
	if (requested === 'female' || requested === 'woman' || requested === 'girl' || /^f[1-5]$/.test(requested)) return 'eve';
	if (requested === 'male' || requested === 'man' || requested === 'boy' || /^m[1-7]$/.test(requested)) return 'leo';
	if (/^[a-z]{2}(-[a-z]{2})?$/.test(requested)) return 'eve';
	if (/^[a-z][a-z0-9_-]{0,40}$/.test(requested)) return requested;
	return 'eve';
}

export function grokLanguage(opts = {}) {
	const lang = String(opts.language || '').trim();
	if (lang) return lang;
	const requested = String(opts.voice || '').trim();
	if (/^[a-z]{2}(-[A-Za-z]{2})?$/.test(requested)) return requested;
	return 'en';
}

export function createTts(env = {}) {
	const host = () => env.window || (typeof window !== 'undefined' ? window : {});
	const fetchImpl = env.fetchImpl || ((...args) => host().fetch?.(...args));
	const hooks = {
		onStart: env.onStart || env.hooks?.onStart || (() => {}),
		onEnd: env.onEnd || env.hooks?.onEnd || (() => {}),
	};
	let gen = 0;
	let active = 0;
	let lastEngine = '';
	let loading = null;
	let stopPlayback = () => {};
	let audioContext = null;
	let grokStatus = null;

	function synth() {
		if (Object.prototype.hasOwnProperty.call(env, 'speechSynthesis')) return env.speechSynthesis;
		return host().speechSynthesis || null;
	}

	function utteranceClass() {
		if (env.Utterance) return env.Utterance;
		return host().SpeechSynthesisUtterance;
	}

	function canWeb() {
		const s = synth();
		return !!(s && typeof s.speak === 'function' && typeof utteranceClass() === 'function');
	}

	function libraryForced() {
		if (typeof env.forced === 'function') return !!env.forced();
		const deps = host().GS_DEPS;
		return !!(deps && typeof deps.isEnabled === 'function' && deps.isEnabled('tts'));
	}

	function grokWanted(opts) {
		if (opts && (opts.engine === 'library' || opts.engine === 'web')) return false;
		if (opts && opts.engine === 'grok') return true;
		if (libraryForced()) return false;
		if (typeof env.grokEnabled === 'function') return !!env.grokEnabled();
		if (env.grok) return true;
		const deps = host().GS_DEPS;
		return !!(deps && typeof deps.isEnabled === 'function' && deps.isEnabled('voice'));
	}

	async function grokConfigured() {
		if (env.grok && typeof env.grok.configured === 'function') return !!(await env.grok.configured());
		if (env.grok && env.grok.speak) return true;
		if (grokStatus) return !!grokStatus.configured;
		try {
			const res = await fetchImpl('/api/voice');
			grokStatus = await res.json();
		} catch {
			grokStatus = { configured: false };
		}
		return !!grokStatus?.configured;
	}

	function useLibrary(opts) {
		if (opts && opts.engine === 'library') return true;
		if (opts && opts.engine === 'web') return false;
		if (opts && opts.engine === 'grok') return false;
		if (libraryForced()) return true;
		return !canWeb();
	}

	function begin() {
		active += 1;
		if (active === 1) {
			try { hooks.onStart(); } catch (err) { console.warn('[GS] tts', err); }
		}
	}

	function end() {
		if (active > 0) active -= 1;
		if (active === 0) {
			try { hooks.onEnd(); } catch (err) { console.warn('[GS] tts', err); }
		}
	}

	function ensureLibrary() {
		if (typeof env.loadLibrary === 'function') return env.loadLibrary();
		if (loading) return loading;
		const deps = host().GS_DEPS;
		if (!deps || typeof deps.load !== 'function') {
			return Promise.reject(new Error('TTS dependency loader is missing'));
		}
		loading = deps.load('tts').then(() => new Promise((resolve, reject) => {
			const engine = host().meSpeak;
			if (!engine || typeof engine.loadVoice !== 'function' || typeof engine.speak !== 'function') {
				reject(new Error('meSpeak loaded but window.meSpeak is missing'));
				return;
			}
			engine.loadVoice('en/en-us', (ok, info) => {
				if (ok) resolve(engine);
				else reject(new Error('Could not load the English voice (' + (info || 'unknown') + ')'));
			});
		})).catch((err) => {
			loading = null;
			try { deps.setStatus?.('tts', 'error'); } catch { /* ignore */ }
			throw err;
		});
		return loading;
	}

	function speakWeb(text, opts, mine) {
		const s = synth();
		const Utterance = utteranceClass();
		return new Promise((resolve) => {
			let settled = false;
			const done = () => { if (!settled) { settled = true; resolve(); } };
			const utterance = new Utterance(text);
			utterance.rate = clampRate(opts.rate);
			const requested = String(opts.voice || '').trim();
			if (requested) {
				let voices = [];
				try { voices = s.getVoices?.() || []; } catch { voices = []; }
				const lower = requested.toLowerCase();
				const match = voices.find((voice) => {
					const lang = String(voice.lang || '').toLowerCase();
					return voice.name === requested || lang === lower || lang.startsWith(lower);
				});
				if (match) utterance.voice = match;
				if (/^[a-z]{2}(-[A-Za-z]{2})?$/.test(requested)) utterance.lang = requested;
			}
			utterance.onend = done;
			utterance.onerror = done;
			stopPlayback = () => {
				try { s.cancel(); } catch { /* already quiet */ }
				done();
			};
			if (mine !== gen) { stopPlayback(); return; }
			try { s.resume?.(); } catch { /* ignore */ }
			s.speak(utterance);
		});
	}

	function playAudio(bytes, setStop) {
		if (typeof env.playWav === 'function') return env.playWav(bytes, setStop);
		if (typeof env.playAudio === 'function') return env.playAudio(bytes, setStop);
		const AC = host().AudioContext || host().webkitAudioContext;
		if (!AC || !bytes || !bytes.byteLength) return Promise.resolve();
		const ctx = audioContext || (audioContext = new AC());
		const copy = bytes.slice(0);
		return ctx.resume().catch(() => {}).then(() => ctx.decodeAudioData(copy)).then((buffer) => {
			if (ctx.state === 'suspended') return;
			return new Promise((resolve) => {
				const src = ctx.createBufferSource();
				src.buffer = buffer;
				src.connect(ctx.destination);
				let settled = false;
				const finish = () => { if (!settled) { settled = true; resolve(); } };
				src.onended = finish;
				setStop(() => { try { src.stop(); } catch { /* already stopped */ } finish(); });
				src.start();
			});
		}).catch(() => {});
	}

	function speakWith(engine, text, opts, mine) {
		return new Promise((resolve, reject) => {
			let settled = false;
			const done = () => { if (!settled) { settled = true; resolve(); } };
			let stopAudio = () => {};
			const options = { ...mespeakOptions(opts), rawdata: true };
			try {
				engine.speak(text, options, (_success, _id, stream) => {
					if (mine !== gen || settled) { done(); return; }
					Promise.resolve(playAudio(stream, (stop) => { stopAudio = stop; })).then(done, done);
				});
			} catch (err) {
				reject(err);
				return;
			}
			stopPlayback = () => {
				try { engine.stop?.(); } catch { /* already stopped */ }
				try { stopAudio(); } catch { /* not playing yet */ }
				done();
			};
			if (mine !== gen) stopPlayback();
		});
	}

	async function fetchGrokAudio(text, opts) {
		if (env.grok && typeof env.grok.speak === 'function') {
			return env.grok.speak(text, { ...opts, voice: grokVoiceId(opts.voice), language: grokLanguage(opts) });
		}
		const res = await fetchImpl('/api/tts', {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({
				text,
				voice: grokVoiceId(opts.voice),
				language: grokLanguage(opts),
			}),
		});
		if (!res.ok) {
			let message = `Grok TTS failed (${res.status})`;
			try {
				const data = await res.json();
				if (data?.error) message = data.error;
			} catch { /* audio error bodies are optional */ }
			throw new Error(message);
		}
		return res.arrayBuffer();
	}

	async function speakGrok(text, opts, mine) {
		const audio = await fetchGrokAudio(text, opts);
		if (mine !== gen) return;
		const bytes = audio instanceof ArrayBuffer ? audio : (audio?.buffer || audio);
		await playAudio(bytes, (stop) => { stopPlayback = stop; });
	}

	async function speakFallback(text, opts, mine) {
		if (!useLibrary(opts) && canWeb()) {
			lastEngine = 'web';
			await speakWeb(text, opts, mine);
			return { engine: 'web', spoken: mine === gen };
		}
		try {
			const engine = await ensureLibrary();
			if (mine !== gen) return { engine: 'library', spoken: false };
			lastEngine = 'library';
			await speakWith(engine, text, opts, mine);
			return { engine: 'library', spoken: mine === gen };
		} catch (err) {
			if (canWeb() && opts.engine !== 'library') {
				lastEngine = 'web';
				await speakWeb(text, opts, mine);
				return { engine: 'web', spoken: mine === gen, fallback: true };
			}
			throw err;
		}
	}

	async function speak(text, opts = {}) {
		const said = String(text ?? '').replace(/\s+/g, ' ').trim();
		if (!said) return { engine: 'none', spoken: false };
		const mine = ++gen;
		stopPlayback();
		begin();
		try {
			if (grokWanted(opts) && await grokConfigured()) {
				try {
					lastEngine = 'grok';
					await speakGrok(said, opts, mine);
					return { engine: 'grok', spoken: mine === gen, voice: grokVoiceId(opts.voice) };
				} catch (err) {
					if (opts.engine === 'grok') throw err;
				}
			} else if (opts.engine === 'grok') {
				throw new Error('Grok Voice is not available. Turn on the Grok Voice dependency and set XAI_API_KEY on the server.');
			}
			return await speakFallback(said, opts, mine);
		} finally {
			end();
		}
	}

	function stop() {
		gen += 1;
		stopPlayback();
	}

	const api = {
		speak,
		stop,
		ready() { return ensureLibrary().then(() => api); },
		get speaking() { return active > 0; },
		get engine() { return lastEngine; },
		useLibrary,
		voiceId: grokVoiceId,
	};
	return api;
}

export function installTts({ onStart, onEnd } = {}) {
	if (typeof window === 'undefined') return null;
	const api = createTts({ window, onStart, onEnd });
	window.GS = window.GS || {};
	window.GS.tts = api;
	window.GS.voice = window.GS.voice || {};
	window.GS.voice.tts = api;
	window.__gsBootTts = () => api.ready();
	return api;
}
