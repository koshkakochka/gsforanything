// Stubbed Tripo GLBs with very different native sizes must come out at the
// requested real-world size, grounded, with dimensions the caller can lay out from.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import * as THREE from 'three';
import { createModelAssets } from '../../site-source/modelGen.js';

if (typeof globalThis.ProgressEvent !== 'function') {
	globalThis.ProgressEvent = class ProgressEvent extends Event {
		constructor(type, init = {}) {
			super(type);
			this.lengthComputable = !!init.lengthComputable;
			this.loaded = init.loaded || 0;
			this.total = init.total || 0;
		}
	};
}

function triangleGlb(verts) {
	const min = [Infinity, Infinity, Infinity];
	const max = [-Infinity, -Infinity, -Infinity];
	for (const v of verts) for (let i = 0; i < 3; i++) { min[i] = Math.min(min[i], v[i]); max[i] = Math.max(max[i], v[i]); }
	const json = JSON.stringify({
		asset: { version: '2.0' },
		scene: 0,
		scenes: [{ nodes: [0] }],
		nodes: [{ mesh: 0 }],
		meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }],
		accessors: [{
			bufferView: 0, componentType: 5126, count: 3, type: 'VEC3',
			max, min,
		}],
		bufferViews: [{ buffer: 0, byteOffset: 0, byteLength: 36, target: 34962 }],
		buffers: [{ byteLength: 36 }],
	});
	let jsonBuf = Buffer.from(json);
	while (jsonBuf.length % 4) jsonBuf = Buffer.concat([jsonBuf, Buffer.from(' ')]);
	const bin = Buffer.alloc(36);
	verts.forEach((v, i) => { bin.writeFloatLE(v[0], i * 12); bin.writeFloatLE(v[1], i * 12 + 4); bin.writeFloatLE(v[2], i * 12 + 8); });
	const jsonChunk = Buffer.alloc(8 + jsonBuf.length);
	jsonChunk.writeUInt32LE(jsonBuf.length, 0);
	jsonChunk.writeUInt32LE(0x4E4F534A, 4);
	jsonBuf.copy(jsonChunk, 8);
	const binChunk = Buffer.alloc(8 + bin.length);
	binChunk.writeUInt32LE(bin.length, 0);
	binChunk.writeUInt32LE(0x004E4942, 4);
	bin.copy(binChunk, 8);
	const body = Buffer.concat([jsonChunk, binChunk]);
	const header = Buffer.alloc(12);
	header.writeUInt32LE(0x46546C67, 0);
	header.writeUInt32LE(2, 4);
	header.writeUInt32LE(12 + body.length, 8);
	return Buffer.concat([header, body]);
}

const files = {
	tiny: triangleGlb([[0, 5, 0], [0.02, 5, 0], [0, 5.02, 0]]),
	huge: triangleGlb([[0, -40, 0], [80, -40, 0], [0, 40, 0]]),
	wide: triangleGlb([[0, 0, 0], [3, 0, 0], [0, 1, 2]]),
};

function close(actual, expected, eps = 0.02) {
	assert.ok(Math.abs(actual - expected) <= eps, `${actual} not near ${expected}`);
}

test('generated models share a real-world size whatever the GLB scale is', async () => {
	const posts = [];
	let base = 'http://127.0.0.1';
	const server = http.createServer((req, res) => {
		const url = new URL(req.url || '/', 'http://127.0.0.1');
		if (url.pathname === '/api/model-gen/providers') {
			res.writeHead(200, { 'content-type': 'application/json' });
			res.end(JSON.stringify({ providers: [{ id: 'tripo', label: 'Tripo AI', configured: true, models: [] }] }));
			return;
		}
		if (url.pathname === '/api/model-gen/tasks' && req.method === 'POST') {
			const chunks = [];
			req.on('data', (c) => chunks.push(c));
			req.on('end', () => {
				const body = JSON.parse(Buffer.concat(chunks).toString() || '{}');
				posts.push(body);
				const which = /huge/.test(body.prompt) ? 'huge' : /wide|car/.test(body.prompt) ? 'wide' : 'tiny';
				res.writeHead(201, { 'content-type': 'application/json' });
				res.end(JSON.stringify({ id: which, provider: 'tripo', status: 'success', progress: 100, model: 'v3.1-20260211', prompt: body.prompt, glbUrl: `${base}/files/${which}` }));
			});
			return;
		}
		const file = url.pathname.split('/').pop();
		if (files[file]) {
			res.writeHead(200, { 'content-type': 'model/gltf-binary' });
			res.end(files[file]);
			return;
		}
		res.writeHead(404);
		res.end('missing');
	});
	await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
	base = `http://127.0.0.1:${server.address().port}`;
	const world = new THREE.Group();
	const assets = createModelAssets({
		THREE,
		getParent: () => world,
		ui: () => ({ toast: () => ({ setText() {}, remove() {} }) }),
		fetchImpl: (url, opts) => fetch(new URL(url, base), opts),
	});
	try {
		const off = await assets.generate3D({ prompt: 'a chair', name: 'chair', position: [1, 0, -2], enabled: false });
		assert.equal(off.fallback, true);
		close(off.dimensions.height, 0.9);
		close(off.mesh.userData.dimensions.height, 0.9);
		const offBox = new THREE.Box3().setFromObject(off.mesh);
		close(offBox.min.y, 0);
		close(off.mesh.position.x, 1);

		const unknown = await assets.generate3D({ prompt: 'a smooth pebble', name: 'pebble', enabled: false });
		close(Math.max(unknown.dimensions.width, unknown.dimensions.height, unknown.dimensions.depth), 1);

		async function load(opts) {
			const result = await assets.generate3D({ enabled: true, provider: 'tripo', position: [0, 0, -3], ...opts });
			assert.equal(result.fallback, false, JSON.stringify({ error: result.error, reason: result.reason }));
			const box = new THREE.Box3().setFromObject(result.mesh);
			return { result, box, size: box.getSize(new THREE.Vector3()) };
		}

		const tiny = await load({ prompt: 'a tiny statue', name: 'statue', targetSize: 1.7, axis: 'height' });
		const huge = await load({ prompt: 'a huge statue', name: 'statue', targetSize: 1.7, axis: 'height' });
		close(tiny.size.y, 1.7);
		close(huge.size.y, 1.7);
		close(tiny.size.y, huge.size.y, 0.001);
		close(tiny.box.min.y, 0);
		close(huge.box.min.y, 0);
		close(tiny.result.dimensions.height, tiny.size.y, 0.001);
		close(huge.result.mesh.userData.dimensions.height, 1.7);
		assert.ok(tiny.result.scale > 10, `tiny native mesh should be scaled up, got ${tiny.result.scale}`);
		assert.ok(huge.result.scale < 0.1, `huge native mesh should be scaled down, got ${huge.result.scale}`);
		assert.equal(posts.at(-1).opts.targetMeters, 1.7);
		assert.equal(posts.at(-1).opts.sizeAxis, 'height');
		assert.equal(posts.at(-1).opts.autoSize, true);

		const car = await load({ prompt: 'a car', name: 'car', position: [2, 0, -3] });
		const longest = Math.max(car.size.x, car.size.y, car.size.z);
		close(longest, 4.5);
		close(car.box.min.y, 0);
		close(car.result.mesh.position.x, 2);
		assert.equal(car.result.mesh.userData.gsGenerated.axis, 'max');

		const doubled = await load({ prompt: 'a tiny statue', name: 'statue', targetSize: 1.7, axis: 'height', scale: 2 });
		close(doubled.size.y, 3.4);
	} finally {
		await new Promise((resolve) => server.close(resolve));
	}
});
