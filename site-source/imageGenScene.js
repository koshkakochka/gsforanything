// Scene API for the Image generation dependency.
// GS.imageGen.generate / edit call /api/image-gen so OPENAI_API_KEY stays
// on the server. Object URLs and textures are revoked on disposeAll.

export const IMAGE_GEN_MODEL = 'gpt-image-2.5-flare';

function disabledError() {
	const err = new Error('Image generation is off. Turn it on in the Dependencies tab.');
	err.code = 'disabled';
	return err;
}

function safeOpts(opts) {
	if (!opts || typeof opts !== 'object') return {};
	const extra = { ...opts };
	delete extra.apiKey;
	delete extra.api_key;
	delete extra.key;
	delete extra.token;
	delete extra.authorization;
	return extra;
}

function mimeFor(format) {
	if (format === 'jpeg' || format === 'jpg') return 'image/jpeg';
	if (format === 'webp') return 'image/webp';
	return 'image/png';
}

function bytesFromB64(b64) {
	const clean = String(b64 || '').replace(/\s+/g, '');
	if (typeof Buffer !== 'undefined') return Uint8Array.from(Buffer.from(clean, 'base64'));
	const bin = atob(clean);
	const out = new Uint8Array(bin.length);
	for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
	return out;
}

async function blobToDataUrl(blob) {
	if (typeof FileReader !== 'undefined') {
		return await new Promise((resolve, reject) => {
			const reader = new FileReader();
			reader.onload = () => resolve(String(reader.result || ''));
			reader.onerror = () => reject(new Error('Could not read that image.'));
			reader.readAsDataURL(blob);
		});
	}
	const bytes = new Uint8Array(await blob.arrayBuffer());
	let bin = '';
	for (const b of bytes) bin += String.fromCharCode(b);
	const b64 = typeof btoa === 'function' ? btoa(bin) : Buffer.from(bytes).toString('base64');
	return `data:${blob.type || 'image/png'};base64,${b64}`;
}

export function createImageGenApi({
	fetchImpl = globalThis.fetch,
	isEnabled = () => true,
	createObjectURL = typeof URL !== 'undefined' && URL.createObjectURL ? (blob) => URL.createObjectURL(blob) : null,
	revokeObjectURL = typeof URL !== 'undefined' && URL.revokeObjectURL ? (url) => URL.revokeObjectURL(url) : null,
	loadTexture,
} = {}) {
	const objectUrls = new Set();
	const textures = new Set();
	const memory = new Map();

	function requireEnabled() {
		if (!isEnabled()) throw disabledError();
	}

	async function readJson(res) {
		try { return await res.json(); } catch { return {}; }
	}

	function trackUrl(url) {
		if (url) objectUrls.add(url);
		return url;
	}

	function decorate(body) {
		const format = body.outputFormat || 'png';
		const mime = mimeFor(format);
		const images = (body.images || []).map((item) => {
			const b64 = item.b64 || item.b64_json || '';
			const dataUrl = `data:${item.mime || mime};base64,${b64}`;
			let objectUrl = '';
			if (createObjectURL && b64) {
				try {
					const blob = new Blob([bytesFromB64(b64)], { type: item.mime || mime });
					objectUrl = trackUrl(createObjectURL(blob));
				} catch { /* data URL still works */ }
			}
			return { b64, mime: item.mime || mime, dataUrl, objectUrl };
		});
		const first = images[0] || { b64: '', mime, dataUrl: '', objectUrl: '' };
		const result = {
			model: body.model || IMAGE_GEN_MODEL,
			size: body.size || '',
			quality: body.quality || '',
			background: body.background || '',
			outputFormat: format,
			cached: !!body.cached,
			images,
			b64: first.b64,
			mime: first.mime,
			dataUrl: first.dataUrl,
			objectUrl: first.objectUrl,
			url: first.objectUrl || first.dataUrl,
		};
		result.texture = () => toTexture(result);
		result.revoke = () => revoke(result);
		return result;
	}

	async function post(path, payload) {
		requireEnabled();
		const res = await fetchImpl(path, {
			method: 'POST',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify(payload),
		});
		const body = await readJson(res);
		if (res.status === 429 || body.code === 'rate_limited') {
			const err = new Error(body.error || 'Too many image generation requests. Wait a few minutes and try again.');
			err.code = 'rate_limited';
			throw err;
		}
		if (res.status === 503 || body.configured === false) {
			const err = new Error(body.error || 'OPENAI_API_KEY is not configured on the server.');
			err.code = 'not_configured';
			throw err;
		}
		if (!res.ok) throw new Error(body.error || 'Image generation failed.');
		return decorate(body);
	}

	function cacheKey(kind, payload) {
		return JSON.stringify({ kind, payload });
	}

	async function generate(prompt, opts = {}) {
		requireEnabled();
		const options = safeOpts(opts);
		const payload = {
			prompt: String(prompt || ''),
			size: options.size,
			quality: options.quality,
			background: options.background,
			outputFormat: options.outputFormat || options.output_format,
			outputCompression: options.outputCompression ?? options.output_compression,
			n: options.n,
		};
		const key = cacheKey('generate', payload);
		if (memory.has(key) && options.cache !== false) {
			const cached = decorate({ ...memory.get(key), cached: true });
			return cached;
		}
		const result = await post('/api/image-gen', payload);
		memory.set(key, {
			model: result.model,
			size: result.size,
			quality: result.quality,
			background: result.background,
			outputFormat: result.outputFormat,
			images: result.images.map((item) => ({ b64: item.b64, mime: item.mime })),
		});
		return result;
	}

	async function asImageRef(value) {
		if (!value) throw new Error('An image URL, data URL, Blob, or GS.imageGen result is required.');
		if (typeof value === 'string') return value;
		if (value.dataUrl) return value.dataUrl;
		if (value.objectUrl) return value.objectUrl;
		if (typeof Blob !== 'undefined' && value instanceof Blob) return blobToDataUrl(value);
		if (value.url) return value.url;
		throw new Error('Pass an image URL, data URL, Blob, or a result from GS.imageGen.generate.');
	}

	async function edit(prompt, opts = {}) {
		requireEnabled();
		const options = safeOpts(opts);
		const rawImages = options.images || options.image || options.referenceImages;
		const list = Array.isArray(rawImages) ? rawImages : (rawImages ? [rawImages] : []);
		if (!list.length) throw new Error('edit needs at least one reference image.');
		const images = [];
		for (const item of list) images.push(await asImageRef(item));
		const payload = {
			prompt: String(prompt || ''),
			images,
			size: options.size,
			quality: options.quality,
			background: options.background,
			outputFormat: options.outputFormat || options.output_format,
			outputCompression: options.outputCompression ?? options.output_compression,
			n: options.n,
		};
		if (options.mask) payload.mask = await asImageRef(options.mask);
		if (options.markup) payload.markup = await asImageRef(options.markup);
		return post('/api/image-gen/edits', payload);
	}

	async function toTexture(image, threeLib) {
		requireEnabled();
		const src = image?.objectUrl || image?.dataUrl || image?.url || image;
		if (!src || typeof src !== 'string') throw new Error('Pass a GS.imageGen result or an image URL.');
		if (typeof loadTexture === 'function') {
			const tex = await loadTexture(src);
			if (tex) textures.add(tex);
			return tex;
		}
		const THREE = threeLib || globalThis.THREE;
		if (!THREE?.TextureLoader) throw new Error('THREE.TextureLoader is not available.');
		const tex = await new THREE.TextureLoader().loadAsync(src);
		if (THREE.SRGBColorSpace) tex.colorSpace = THREE.SRGBColorSpace;
		textures.add(tex);
		return tex;
	}

	function revoke(image) {
		const urls = [];
		if (image?.objectUrl) urls.push(image.objectUrl);
		for (const item of image?.images || []) {
			if (item?.objectUrl) urls.push(item.objectUrl);
		}
		for (const url of urls) {
			if (!objectUrls.has(url)) continue;
			try { revokeObjectURL?.(url); } catch { /* already gone */ }
			objectUrls.delete(url);
		}
	}

	function disposeAll() {
		for (const url of [...objectUrls]) {
			try { revokeObjectURL?.(url); } catch { /* ignore */ }
		}
		objectUrls.clear();
		for (const tex of [...textures]) {
			try { tex.dispose?.(); } catch { /* ignore */ }
		}
		textures.clear();
		memory.clear();
	}

	return {
		model: IMAGE_GEN_MODEL,
		generate,
		edit,
		texture: toTexture,
		toTexture,
		revoke,
		disposeAll,
		destroyAll: disposeAll,
		clearCache() { memory.clear(); },
		status() {
			return fetchImpl('/api/image-gen').then(readJson);
		},
	};
}

export function installImageGen({ isEnabled } = {}) {
	if (typeof window === 'undefined') return null;
	const api = createImageGenApi({
		isEnabled: isEnabled || (() => !!window.GS_DEPS?.isEnabled?.('imageGen')),
	});
	window.GS = window.GS || {};
	window.GS.imageGen = api;
	window.__gsProvideDep = window.__gsProvideDep || {};
	window.__gsProvideDep.imageGen = () => api;
	return api;
}
