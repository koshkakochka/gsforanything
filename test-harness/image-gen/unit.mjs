// GS.imageGen helpers and /api/image-gen proxy. No browser, no real OpenAI key.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createImageGenApi, IMAGE_GEN_MODEL as CLIENT_MODEL } from '../../site-source/imageGenScene.js';
import {
	handleImageGenRequest,
	IMAGE_GEN_MODEL,
	imageGenStatus,
	resetImageGenCacheForTests,
	validImageSize,
} from '../../worker/imageGenApi.js';

let pass = 0;
const ok = (name, cond) => {
	assert.equal(!!cond, true, name);
	pass += 1;
	console.log('PASS', name);
};

function json(body, status = 200) {
	return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
}

const TINY_PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';

ok('model id is the documented undated OpenAI id',
	IMAGE_GEN_MODEL === 'gpt-image-2.5-flare' && CLIENT_MODEL === IMAGE_GEN_MODEL);

ok('standard and custom sizes follow the docs',
	validImageSize('auto').size === 'auto'
	&& validImageSize('1024x1024').size === '1024x1024'
	&& validImageSize('1536x864').size === '1536x864'
	&& !!validImageSize('1000x1000').error
	&& !!validImageSize('3840x3840').error);

ok('status hides the key and reports the model',
	imageGenStatus({ OPENAI_API_KEY: 'secret-openai-key' }).configured === true
	&& imageGenStatus({}).configured === false
	&& imageGenStatus({}).model === IMAGE_GEN_MODEL
	&& !JSON.stringify(imageGenStatus({ OPENAI_API_KEY: 'secret-openai-key' })).includes('secret-openai-key'));

{
	const missing = await handleImageGenRequest({
		method: 'POST',
		path: '/api/image-gen',
		body: { prompt: 'a red cube' },
		env: {},
	});
	ok('generate without a key is 503 and keeps a clear error',
		missing.status === 503
		&& missing.json.configured === false
		&& /OPENAI_API_KEY/.test(missing.json.error));
	const status = await handleImageGenRequest({ method: 'GET', path: '/api/image-gen', env: {} });
	ok('GET /api/image-gen reports that the key is missing', status.status === 200 && status.json.configured === false && status.json.model === IMAGE_GEN_MODEL);
}

{
	const bad = await handleImageGenRequest({
		method: 'POST',
		path: '/api/image-gen',
		body: {},
		env: { OPENAI_API_KEY: 'unit-test-openai-key' },
		allowRequest: () => true,
	});
	ok('generate without prompt is 400', bad.status === 400 && /prompt is required/.test(bad.json.error));
	const badSize = await handleImageGenRequest({
		method: 'POST',
		path: '/api/image-gen',
		body: { prompt: 'a cube', size: '12x12' },
		env: { OPENAI_API_KEY: 'unit-test-openai-key' },
		allowRequest: () => true,
	});
	ok('generate rejects an invalid size', badSize.status === 400 && /size/.test(badSize.json.error));
	const jpegTransparent = await handleImageGenRequest({
		method: 'POST',
		path: '/api/image-gen',
		body: { prompt: 'a cube', background: 'transparent', outputFormat: 'jpeg' },
		env: { OPENAI_API_KEY: 'unit-test-openai-key' },
		allowRequest: () => true,
	});
	ok('transparent jpeg is rejected', jpegTransparent.status === 400 && /png or webp/.test(jpegTransparent.json.error));
	const noImages = await handleImageGenRequest({
		method: 'POST',
		path: '/api/image-gen/edits',
		body: { prompt: 'make it blue' },
		env: { OPENAI_API_KEY: 'unit-test-openai-key' },
		allowRequest: () => true,
	});
	ok('edit without images is 400', noImages.status === 400 && /images is required/.test(noImages.json.error));
}

{
	resetImageGenCacheForTests();
	const secret = 'unit-test-openai-key-value';
	const calls = [];
	const fetchImpl = async (url, init) => {
		calls.push({ url: String(url), init });
		if (init?.headers?.Authorization !== `Bearer ${secret}`) throw new Error('auth header missing');
		const payload = JSON.parse(init.body);
		if (payload.model !== IMAGE_GEN_MODEL) throw new Error('wrong model ' + payload.model);
		if (String(url).endsWith('/images/generations') || String(url).endsWith('/images/edits')) {
			return json({
				created: 1,
				data: [{ b64_json: TINY_PNG }],
				model: IMAGE_GEN_MODEL,
				output_format: payload.output_format || 'png',
				quality: payload.quality || 'auto',
				size: payload.size || '1024x1024',
				background: 'opaque',
			});
		}
		throw new Error('unexpected ' + url);
	};
	const cache = new Map();
	const first = await handleImageGenRequest({
		method: 'POST',
		path: '/api/image-gen',
		body: { prompt: 'a red cube', size: '1024x1024', quality: 'low' },
		env: { OPENAI_API_KEY: secret },
		fetchImpl,
		cache,
		allowRequest: () => true,
		clientIp: 'cache-unit',
	});
	ok('generate proxies to the Images API and returns b64 without the key',
		first.status === 200
		&& first.json.images[0].b64 === TINY_PNG
		&& first.json.cached === false
		&& first.json.model === IMAGE_GEN_MODEL
		&& calls.length === 1
		&& calls[0].url === 'https://api.openai.com/v1/images/generations'
		&& !JSON.stringify(first.json).includes(secret));
	const second = await handleImageGenRequest({
		method: 'POST',
		path: '/api/image-gen',
		body: { prompt: 'a red cube', size: '1024x1024', quality: 'low' },
		env: { OPENAI_API_KEY: secret },
		fetchImpl,
		cache,
		allowRequest: () => { throw new Error('cached generate must not count against the rate limit'); },
		clientIp: 'cache-unit',
	});
	ok('a repeated prompt is served from cache', second.status === 200 && second.json.cached === true && calls.length === 1);

	const edited = await handleImageGenRequest({
		method: 'POST',
		path: '/api/image-gen/edits',
		body: { prompt: 'make it blue', images: [`data:image/png;base64,${TINY_PNG}`], quality: 'low' },
		env: { OPENAI_API_KEY: secret },
		fetchImpl,
		cache,
		allowRequest: () => true,
		clientIp: 'edit-unit',
	});
	ok('edit posts reference images to /v1/images/edits',
		edited.status === 200
		&& calls.length === 2
		&& calls[1].url === 'https://api.openai.com/v1/images/edits'
		&& JSON.parse(calls[1].init.body).images[0].image_url.startsWith('data:image/png;base64,'));
}

{
	resetImageGenCacheForTests();
	const secret = 'unit-test-openai-key-leak';
	const fetchImpl = async () => json({ error: { message: `bad key ${secret} Bearer ${secret}` } }, 401);
	const failed = await handleImageGenRequest({
		method: 'POST',
		path: '/api/image-gen',
		body: { prompt: 'a cube' },
		env: { OPENAI_API_KEY: secret },
		fetchImpl,
		allowRequest: () => true,
	});
	ok('upstream errors scrub the API key',
		failed.status === 502
		&& !String(failed.json.error).includes(secret)
		&& /\*\*\*/.test(failed.json.error));
}

{
	resetImageGenCacheForTests();
	let hits = 0;
	const fetchImpl = async () => {
		hits += 1;
		return json({ data: [{ b64_json: TINY_PNG }], output_format: 'png', model: IMAGE_GEN_MODEL });
	};
	const allowRequest = (() => {
		let n = 0;
		return () => {
			n += 1;
			return n <= 1;
		};
	})();
	const first = await handleImageGenRequest({
		method: 'POST',
		path: '/api/image-gen',
		body: { prompt: 'first' },
		env: { OPENAI_API_KEY: 'k'.repeat(12) },
		fetchImpl,
		allowRequest,
		clientIp: 'rate-unit',
	});
	const second = await handleImageGenRequest({
		method: 'POST',
		path: '/api/image-gen',
		body: { prompt: 'second' },
		env: { OPENAI_API_KEY: 'k'.repeat(12) },
		fetchImpl,
		allowRequest,
		clientIp: 'rate-unit',
	});
	ok('uncached generations are rate-limited', first.status === 200 && second.status === 429 && second.json.code === 'rate_limited' && hits === 1);
}

{
	const revoked = [];
	const created = [];
	const api = createImageGenApi({
		isEnabled: () => true,
		createObjectURL: (blob) => {
			const url = `blob:gs-image-${created.length + 1}`;
			created.push({ url, size: blob.size, type: blob.type });
			return url;
		},
		revokeObjectURL: (url) => { revoked.push(url); },
		loadTexture: async (src) => ({ src, disposed: false, dispose() { this.disposed = true; } }),
		fetchImpl: async (url, init) => {
			if (String(url) === '/api/image-gen' && (!init || init.method !== 'POST')) {
				return json({ configured: true, model: IMAGE_GEN_MODEL });
			}
			const payload = JSON.parse(init.body);
			if (payload.apiKey || payload.api_key) throw new Error('client must not send a key');
			return json({
				model: IMAGE_GEN_MODEL,
				size: '1024x1024',
				quality: 'low',
				outputFormat: 'png',
				images: [{ b64: TINY_PNG, mime: 'image/png' }],
				cached: false,
			});
		},
	});
	const image = await api.generate('a red cube', { quality: 'low', apiKey: 'should-strip' });
	ok('generate returns data and object URLs',
		image.dataUrl.startsWith('data:image/png;base64,')
		&& image.objectUrl.startsWith('blob:gs-image-')
		&& image.url === image.objectUrl
		&& image.model === IMAGE_GEN_MODEL);
	const again = await api.generate('a red cube', { quality: 'low' });
	ok('a repeated client prompt is cached', again.cached === true && again.dataUrl === image.dataUrl);
	const tex = await image.texture();
	ok('texture helper loads from the object URL', tex.src === image.objectUrl);
	const edited = await api.edit('make it blue', { images: [image] });
	ok('edit accepts a previous generate result', edited.dataUrl.startsWith('data:image/png;base64,'));
	api.disposeAll();
	ok('disposeAll revokes object URLs and disposes textures',
		revoked.includes(image.objectUrl) && tex.disposed === true);
}

{
	const api = createImageGenApi({
		isEnabled: () => false,
		fetchImpl: async () => { throw new Error('must not call the proxy when off'); },
	});
	await assert.rejects(() => api.generate('a cube'), /Dependencies tab/);
	await assert.rejects(() => api.edit('x', { images: ['https://example.com/a.png'] }), /Dependencies tab/);
	ok('image helpers refuse to run when the dependency is off', true);
}

{
	const api = createImageGenApi({
		isEnabled: () => true,
		fetchImpl: async () => json({ error: 'OPENAI_API_KEY is not configured on the server.', configured: false }, 503),
	});
	await assert.rejects(() => api.generate('a cube'), (err) => err.code === 'not_configured');
	ok('a missing server key is a clear client error', true);
}

{
	const server = fs.readFileSync(new URL('../../site-source/server.js', import.meta.url), 'utf8');
	const html = fs.readFileSync(new URL('../../site-source/index.html', import.meta.url), 'utf8');
	const prompts = fs.readFileSync(new URL('../../worker/prompts.js', import.meta.url), 'utf8');
	const sync = fs.readFileSync(new URL('../../worker/sync-public.sh', import.meta.url), 'utf8');
	const main = fs.readFileSync(new URL('../../site-source/main.js', import.meta.url), 'utf8');
	const vercel = fs.readFileSync(new URL('../../vercel.json', import.meta.url), 'utf8');
	ok('system prompt documents GS.imageGen', server.includes('GS.imageGen.generate') && server.includes('GS.imageGen.edit'));
	ok('always-on technical section documents GS.imageGen', server.includes('Image generation, only when the Dependencies note says it is on'));
	ok('fix-code prompt documents GS.imageGen', server.includes("'imageGen'") && server.includes('GS.imageGen.generate'));
	ok('worker prompts were regenerated from server.js', prompts.includes('GS.imageGen.generate') && prompts.includes('gpt-image-2.5-flare'));
	ok('Dependencies tab lists Image generation off by default', html.includes("id: 'imageGen'") && html.includes("name: 'Image generation (gpt-image-2.5-flare)'") && html.includes('defaultEnabled: false, lazy: true, kind: \'api\''));
	ok('imageGenScene.js is shipped to the Worker assets', sync.includes('imageGenScene.js'));
	ok('imageGenApi.js is shipped to Vercel', vercel.includes('worker/imageGenApi.js') && vercel.includes('site-source/imageGenScene.js'));
	ok('scene clear disposes generated images', main.includes('GS?.imageGen?.disposeAll'));
}

console.log(`\n${pass} passed`);
