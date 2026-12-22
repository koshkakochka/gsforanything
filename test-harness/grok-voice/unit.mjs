// Grok Voice proxy, GS.tts Grok engine, and GS.stt fallback. No real xAI key.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createTts, grokVoiceId } from '../../site-source/tts.js';
import { createStt } from '../../site-source/stt.js';
import { handleVoiceRequest, resolveVoiceId, voiceStatus } from '../../worker/voiceApi.js';

let pass = 0;
const ok = (name, cond) => {
	assert.equal(!!cond, true, name);
	pass += 1;
	console.log('PASS', name);
};

function json(body, status = 200) {
	return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
}

ok('female aliases resolve to eve', resolveVoiceId('female') === 'eve' && resolveVoiceId('f2') === 'eve' && grokVoiceId('female') === 'eve');
ok('male aliases resolve to leo', resolveVoiceId('male') === 'leo' && grokVoiceId('m3') === 'leo');
ok('named Grok voices pass through', resolveVoiceId('ara') === 'ara' && resolveVoiceId('luna') === 'luna');
ok('status lists female voices and hides the key', voiceStatus({ XAI_API_KEY: 'secret-key-value' }).configured === true && voiceStatus({}).configured === false && voiceStatus({ XAI_API_KEY: 'secret-key-value' }).femaleVoices.includes('eve') && !JSON.stringify(voiceStatus({ XAI_API_KEY: 'secret-key-value' })).includes('secret-key-value'));

{
	const missing = await handleVoiceRequest({ method: 'POST', path: '/api/tts', body: { text: 'Hello' }, env: {} });
	ok('TTS without a key is 503 and does not call xAI', missing.status === 503 && missing.json.configured === false);
	const status = await handleVoiceRequest({ method: 'GET', path: '/api/voice', env: {} });
	ok('GET /api/voice reports that the key is missing', status.status === 200 && status.json.tts === false && status.json.voices.some((voice) => voice.id === 'eve' && voice.gender === 'female'));
}

{
	const secret = 'unit-test-xai-key-value';
	const calls = [];
	const audio = new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]);
	const fetchImpl = async (url, init) => {
		calls.push({ url: String(url), init });
		if (String(url).endsWith('/v1/tts')) {
			const auth = init?.headers?.Authorization || '';
			if (auth !== `Bearer ${secret}`) throw new Error('auth header missing');
			const body = JSON.parse(init.body);
			if (body.voice_id !== 'eve' || body.language !== 'en' || body.text !== 'Hello there') throw new Error('unexpected tts body');
			return new Response(audio, { status: 200, headers: { 'content-type': 'audio/mpeg' } });
		}
		throw new Error('unexpected ' + url);
	};
	const spoken = await handleVoiceRequest({
		method: 'POST',
		path: '/api/tts',
		body: { text: 'Hello there', voice: 'female' },
		env: { XAI_API_KEY: secret },
		fetchImpl,
		allowTts: () => true,
	});
	ok('TTS proxies to api.x.ai and returns audio bytes', spoken.status === 200 && spoken.bytes && spoken.bytes.byteLength === 8 && calls.length === 1 && calls[0].url === 'https://api.x.ai/v1/tts');
	ok('TTS request never includes the raw key in the JSON body', !JSON.stringify(calls[0].init.body).includes(secret));
}

{
	const secret = 'unit-test-xai-key-value';
	const fetchImpl = async () => json({ error: `bad credential ${secret}` }, 401);
	const failed = await handleVoiceRequest({
		method: 'POST',
		path: '/api/tts',
		body: { text: 'Hello' },
		env: { XAI_API_KEY: secret },
		fetchImpl,
		allowTts: () => true,
	});
	if (String(failed.json?.error || '').includes(secret)) throw new Error('key leaked in TTS error');
	ok('TTS errors are scrubbed', failed.status === 502 && String(failed.json.error).includes('***'));
}

{
	const secret = 'unit-test-xai-key-value';
	const calls = [];
	const fetchImpl = async (url, init) => {
		calls.push({ url: String(url), init });
		if (String(url).endsWith('/v1/stt')) {
			const auth = init?.headers?.Authorization || '';
			if (auth !== `Bearer ${secret}`) throw new Error('auth header missing');
			return json({ text: 'open the door', language: 'en', duration: 1.2 });
		}
		throw new Error('unexpected ' + url);
	};
	const audio = Buffer.from('fake-webm-bytes').toString('base64');
	const heard = await handleVoiceRequest({
		method: 'POST',
		path: '/api/stt',
		body: { audio, mimeType: 'audio/webm', language: 'en' },
		env: { XAI_API_KEY: secret },
		fetchImpl,
		allowStt: () => true,
	});
	ok('STT proxies to api.x.ai and returns transcript text', heard.status === 200 && heard.json.text === 'open the door' && calls[0].url === 'https://api.x.ai/v1/stt');
	const dumped = JSON.stringify(heard.json);
	if (dumped.includes(secret)) throw new Error('key leaked in STT response');
	ok('STT response does not contain the API key', true);
}

{
	const played = [];
	const tts = createTts({
		speechSynthesis: {
			getVoices: () => [],
			resume() {},
			cancel() {},
			speak(utterance) { queueMicrotask(() => utterance.onend?.()); },
		},
		Utterance: class { constructor(text) { this.text = text; } },
		grokEnabled: () => true,
		grok: {
			configured: async () => true,
			speak: async (text, opts) => {
				played.push({ text, voice: opts.voice });
				return new Uint8Array([9, 9, 9]).buffer;
			},
		},
		playAudio: async () => {},
	});
	const heard = await tts.speak('Hi', { voice: 'female' });
	ok('GS.tts uses Grok when it is enabled and configured', heard.engine === 'grok' && heard.voice === 'eve' && played[0].voice === 'eve');
}

{
	const synth = {
		spoken: [],
		getVoices: () => [],
		resume() {},
		cancel() {},
		speak(utterance) {
			this.spoken.push(utterance);
			queueMicrotask(() => utterance.onend?.());
		},
	};
	const tts = createTts({
		speechSynthesis: synth,
		Utterance: class { constructor(text) { this.text = text; this.rate = 1; } },
		grokEnabled: () => true,
		grok: {
			configured: async () => true,
			speak: async () => { throw new Error('upstream down'); },
		},
	});
	const heard = await tts.speak('Fallback please');
	ok('GS.tts falls back to speechSynthesis when Grok fails', heard.engine === 'web' && synth.spoken.length === 1);
}

{
	const posts = [];
	const stt = createStt({
		grokEnabled: () => true,
		grokStatus: async () => ({ configured: true }),
		toBase64: async () => 'ZmFrZQ==',
		fetchImpl: async (url, init) => {
			posts.push({ url, body: init?.body ? JSON.parse(init.body) : null });
			return json({ text: 'hello robot', language: 'en' });
		},
		transcribeLocal: async () => 'whisper text',
	});
	const blob = new Blob(['abc'], { type: 'audio/webm' });
	const heard = await stt.transcribe(blob, { language: 'en' });
	ok('GS.stt uses Grok when configured and sends no API key', heard.engine === 'grok' && heard.text === 'hello robot' && posts[0].url === '/api/stt' && !JSON.stringify(posts[0].body).includes('XAI') && posts[0].body.audio === 'ZmFrZQ==');
}

{
	const stt = createStt({
		grokEnabled: () => false,
		grokStatus: async () => ({ configured: true }),
		transcribeLocal: async () => 'local whisper',
	});
	const heard = await stt.transcribe(new Blob(['abc'], { type: 'audio/webm' }));
	ok('GS.stt falls back to Whisper when Grok Voice is off', heard.engine === 'whisper' && heard.text === 'local whisper');
}

{
	const stt = createStt({
		grokEnabled: () => true,
		grokStatus: async () => ({ configured: false }),
		transcribeLocal: async () => 'offline words',
	});
	const heard = await stt.transcribe(new Blob(['abc'], { type: 'audio/webm' }));
	ok('GS.stt falls back to Whisper when the xAI key is missing', heard.engine === 'whisper' && heard.text === 'offline words');
}

{
	const worker = (await import(new URL('../../worker/index.js', import.meta.url).href)).default;
	const env = { ASSETS: { fetch: async () => new Response('asset', { status: 200 }) } };
	const status = await worker.fetch(new Request('https://gs.test/api/voice'), env, { waitUntil() {}, passThroughOnException() {} });
	const body = await status.json();
	ok('Worker GET /api/voice reports the key is missing', status.status === 200 && body.configured === false && body.femaleVoices.includes('ara'));
	const missing = await worker.fetch(new Request('https://gs.test/api/tts', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text: 'Hello' }) }), env, { waitUntil() {}, passThroughOnException() {} });
	const missingBody = await missing.json();
	ok('Worker POST /api/tts without a key is 503', missing.status === 503 && missingBody.configured === false);
}

{
	const server = fs.readFileSync(new URL('../../site-source/server.js', import.meta.url), 'utf8');
	const worker = fs.readFileSync(new URL('../../worker/index.js', import.meta.url), 'utf8');
	const html = fs.readFileSync(new URL('../../site-source/index.html', import.meta.url), 'utf8');
	const skill = fs.readFileSync(new URL('../../skills/gsforanything/SKILL.md', import.meta.url), 'utf8');
	ok('server and worker expose the voice proxy', server.includes("handleVoiceRequest") && server.includes("'/api/tts'") && worker.includes('handleVoiceRequest') && worker.includes('/api/stt'));
	ok('client never mentions putting XAI_API_KEY in the page', !html.includes('XAI_API_KEY=') && html.includes("id: 'voice'"));
	ok('skill documents GS.stt and Grok Voice', skill.includes('GS.stt.listen') && skill.includes('Grok Voice'));
}

console.log(`\n${pass} passed`);
