// DELETE /api/community-scenes/:id is owner-key only, and removes stored assets.
//   node api.mjs
import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import worker from '../../worker/index.js';

const dir = dirname(fileURLToPath(import.meta.url));
const repoRoot = join(dir, '../..');
const jpeg = readFileSync(join(repoRoot, 'test-harness/community-grid/sample.jpg'));
const jpegUrl = `data:image/jpeg;base64,${jpeg.toString('base64')}`;
const H_KEY = 'x-gs-owner-key';

let fails = 0, n = 0;
const ok = (name, cond, extra = '') => {
	n++; if (!cond) fails++;
	console.log(`${cond ? 'PASS' : 'FAIL'} ${name}${extra ? ' — ' + extra : ''}`);
};

function mockKv() {
	const store = new Map();
	const asBuffer = (value) => {
		if (value == null) return null;
		if (value instanceof ArrayBuffer) return value;
		if (ArrayBuffer.isView(value)) return value.buffer.slice(value.byteOffset, value.byteOffset + value.byteLength);
		if (typeof value === 'string') return new TextEncoder().encode(value).buffer;
		return value;
	};
	return {
		store,
		async get(key, type) {
			const e = store.get(key);
			if (!e) return null;
			if (type === 'arrayBuffer') return asBuffer(e.value);
			if (typeof e.value === 'string') return e.value;
			return new TextDecoder().decode(asBuffer(e.value));
		},
		async getWithMetadata(key, type) {
			const e = store.get(key);
			if (!e) return { value: null, metadata: null };
			const value = type === 'arrayBuffer' ? asBuffer(e.value) : (typeof e.value === 'string' ? e.value : new TextDecoder().decode(asBuffer(e.value)));
			return { value, metadata: e.metadata || null };
		},
		async put(key, value, opts = {}) { store.set(key, { value, metadata: opts.metadata || null }); },
		async delete(key) { store.delete(key); },
		async list({ prefix = '', limit = 1000 } = {}) {
			const keys = [...store.keys()].filter((k) => k.startsWith(prefix)).slice(0, limit).map((name) => ({ name }));
			return { keys };
		},
	};
}

async function runHost(H, fetchFn, hooks = {}) {
	const post = (body) => fetchFn('/api/community-scenes', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }).then(async (r) => ({ status: r.status, ...(await r.json()) }));
	const get = (id, key) => fetchFn(`/api/community-scenes/${id}`, { headers: key ? { [H_KEY]: key } : {} }).then(async (r) => ({ status: r.status, ...(await r.json().catch(() => ({}))) }));
	const list = () => fetchFn('/api/community-scenes').then((r) => r.json()).then((d) => d.scenes || []);
	const del = (id, key) => fetchFn(`/api/community-scenes/${id}`, { method: 'DELETE', headers: key ? { [H_KEY]: key } : {} }).then(async (r) => ({ status: r.status, ...(await r.json().catch(() => ({}))) }));
	const patch = (id, body, key) => fetchFn(`/api/community-scenes/${id}`, { method: 'PATCH', headers: { 'content-type': 'application/json', ...(key ? { [H_KEY]: key } : {}) }, body: JSON.stringify(body) }).then(async (r) => ({ status: r.status, ...(await r.json().catch(() => ({}))) }));

	const stamp = Date.now();
	const owned = await post({
		name: `delete-owned ${stamp}`,
		codeBlocks: ['scene.add(new THREE.Object3D())'],
		thumbnail: jpegUrl,
		description: 'Owned scene',
		creationContext: { format: 'gs-creation-context', version: 1, encoding: 'json', data: { note: 'keep' } },
		environmentHdri: { kind: 'file', name: 'studio.hdr', size: 4, format: 'hdr', background: true },
	});
	ok(`${H} upload owned scene`, owned.status === 200 && owned.id && owned.ownerKey, JSON.stringify({ status: owned.status, id: owned.id }));
	const other = await post({ name: `delete-other ${stamp}`, codeBlocks: ['1'] });
	ok(`${H} upload other scene`, other.status === 200 && other.id && other.ownerKey);

	const hdriPut = await fetchFn(`/api/community-scenes/${owned.id}/hdri`, { method: 'PUT', headers: { 'content-type': 'application/octet-stream' }, body: Buffer.from('hdr!') });
	ok(`${H} HDRI stored`, hdriPut.status === 200, String(hdriPut.status));
	const comment = await fetchFn(`/api/community/${owned.id}/comments`, {
		method: 'POST',
		headers: { 'content-type': 'application/json' },
		body: JSON.stringify({ displayName: 'Ada', text: 'Nice scene' }),
	});
	ok(`${H} comment stored`, comment.status === 201, String(comment.status));
	ok(`${H} thumb exists before delete`, (await fetchFn(`/api/community-scenes/${owned.id}/thumb`)).status === 200);
	ok(`${H} context exists before delete`, (await fetchFn(`/api/community-scenes/${owned.id}/context`)).status === 200);

	const noKey = await del(owned.id);
	ok(`${H} DELETE without owner key is 401`, noKey.status === 401, JSON.stringify(noKey));
	const wrong = await del(owned.id, other.ownerKey);
	ok(`${H} DELETE with another scene's key is 403`, wrong.status === 403, JSON.stringify(wrong));
	ok(`${H} refused delete leaves the scene`, (await get(owned.id)).status === 200);
	ok(`${H} refused delete leaves the list row`, (await list()).some((s) => s.id === owned.id));

	const renameNoKey = await patch(owned.id, { name: 'stolen-name' });
	ok(`${H} rename without owner key is 401`, renameNoKey.status === 401, JSON.stringify(renameNoKey));
	const renameWrong = await patch(owned.id, { name: 'stolen-name' }, other.ownerKey);
	ok(`${H} rename with another scene's key is 403`, renameWrong.status === 403, JSON.stringify(renameWrong));
	ok(`${H} refused rename leaves the title`, (await get(owned.id)).name === `delete-owned ${stamp}`);
	const renamed = await patch(owned.id, { name: `renamed-owned ${stamp}` }, owned.ownerKey);
	ok(`${H} creator rename succeeds`, renamed.status === 200 && renamed.scene?.name === `renamed-owned ${stamp}`, JSON.stringify(renamed).slice(0, 200));
	ok(`${H} list shows the new title`, (await list()).find((s) => s.id === owned.id)?.name === `renamed-owned ${stamp}`);
	const descOpen = await patch(owned.id, { description: 'Still open' });
	if (H === 'cf-mock') {
		ok(`${H} description PATCH without owner credentials is refused`, descOpen.status === 403, JSON.stringify(descOpen).slice(0, 160));
		const descOwner = await patch(owned.id, { description: 'Still open' }, owned.ownerKey);
		ok(`${H} creator description PATCH still works`, descOwner.status === 200, JSON.stringify(descOwner).slice(0, 160));
	} else {
		ok(`${H} description PATCH without a key still works`, descOpen.status === 200, JSON.stringify(descOpen).slice(0, 160));
	}

	const missing = await del('zzzzzzzzzz', owned.ownerKey);
	ok(`${H} DELETE of an unknown id is 404`, missing.status === 404, JSON.stringify(missing));

	const gone = await del(owned.id, owned.ownerKey);
	ok(`${H} owner DELETE succeeds`, gone.status === 200 && gone.ok === true && gone.id === owned.id, JSON.stringify(gone));
	ok(`${H} GET after delete is 404`, (await get(owned.id)).status === 404);
	ok(`${H} list no longer includes the scene`, !(await list()).some((s) => s.id === owned.id));
	ok(`${H} other scene is still listed`, (await list()).some((s) => s.id === other.id));
	ok(`${H} thumbnail is gone`, (await fetchFn(`/api/community-scenes/${owned.id}/thumb`)).status === 404);
	ok(`${H} HDRI is gone`, (await fetchFn(`/api/community-scenes/${owned.id}/hdri`)).status === 404);
	ok(`${H} creation context is gone`, (await fetchFn(`/api/community-scenes/${owned.id}/context`)).status === 404);
	ok(`${H} comments are gone`, (await fetchFn(`/api/community/${owned.id}/comments`)).status === 404);
	if (hooks.afterDelete) await hooks.afterDelete(owned.id);

	const again = await del(owned.id, owned.ownerKey);
	ok(`${H} second DELETE is 404`, again.status === 404, JSON.stringify(again));

	const legacy = await post({ name: `delete-legacy ${stamp}`, codeBlocks: ['legacy'] });
	ok(`${H} upload scene to turn into a legacy record`, legacy.status === 200 && legacy.id);
	if (hooks.stripOwner) await hooks.stripOwner(legacy.id);
	const stripped = await get(legacy.id, legacy.ownerKey);
	ok(`${H} legacy record is no longer owned`, stripped.status === 200 && stripped.isOwner === false, JSON.stringify({ status: stripped.status, isOwner: stripped.isOwner }));
	const legacyNoKey = await del(legacy.id);
	ok(`${H} legacy DELETE without a key is 401`, legacyNoKey.status === 401, JSON.stringify(legacyNoKey));
	const legacyKey = await del(legacy.id, legacy.ownerKey);
	ok(`${H} legacy DELETE with the old key is 403`, legacyKey.status === 403, JSON.stringify(legacyKey));
	const legacyRenameNoKey = await patch(legacy.id, { name: 'legacy-renamed' });
	ok(`${H} legacy rename without a key is 401`, legacyRenameNoKey.status === 401, JSON.stringify(legacyRenameNoKey));
	const legacyRenameKey = await patch(legacy.id, { name: 'legacy-renamed' }, legacy.ownerKey);
	ok(`${H} legacy rename with the old key is 403`, legacyRenameKey.status === 403, JSON.stringify(legacyRenameKey));
	ok(`${H} legacy scene stays listed`, (await list()).some((s) => s.id === legacy.id));
}

const kv = mockKv();
const workerFetch = (path, init = {}) => worker.fetch(new Request('http://community-delete.test' + path, init), { SCENES: kv, ASSETS: { fetch: async () => new Response('ok') } });
await runHost('cf-mock', workerFetch, {
	stripOwner: async (id) => {
		const rec = JSON.parse(await kv.get(`cs:${id}`));
		delete rec.ownerKeyHash;
		await kv.put(`cs:${id}`, JSON.stringify(rec));
	},
	afterDelete: async (id) => {
		ok('cf-mock dropped the scene record', !(await kv.get(`cs:${id}`)));
		ok('cf-mock dropped thumb/context/hdri/comments/history', !kv.store.has(`scene:${id}:thumb`) && !kv.store.has(`scene:${id}:context`) && !kv.store.has(`scene:${id}:hdri`) && !kv.store.has(`scene:${id}:comments`) && !kv.store.has(`scene:${id}:prev`));
		const index = JSON.parse(await kv.get('cs-index') || '[]');
		ok('cf-mock dropped the index row', !index.some((s) => s.id === id));
	},
});

const port = Number(process.env.SIM_PORT || 3661);
const child = spawn(process.execPath, [join(dir, 'vercel-sim.mjs')], {
	cwd: repoRoot,
	env: { ...process.env, SIM_PORT: String(port) },
	stdio: ['ignore', 'pipe', 'pipe'],
});
let simLog = '';
const simReady = new Promise((resolve, reject) => {
	const timer = setTimeout(() => reject(new Error('vercel-sim did not start\n' + simLog)), 30000);
	const onData = (buf) => {
		simLog += buf.toString();
		if (simLog.includes(`vercel-sim on ${port}`)) { clearTimeout(timer); resolve(); }
	};
	child.stdout.on('data', onData);
	child.stderr.on('data', onData);
	child.on('exit', (code) => { clearTimeout(timer); reject(new Error(`vercel-sim exited ${code}\n` + simLog)); });
});
try {
	await simReady;
	const base = `http://127.0.0.1:${port}`;
	await runHost('vercel-sim', (path, init) => fetch(base + path, init), {
		stripOwner: async (id) => {
			const r = await fetch(`${base}/__blobstore/strip-owner`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id }) });
			const data = await r.json();
			ok('vercel-sim stripped the owner hash', data.ok && data.rewritten > 0, JSON.stringify(data));
		},
		afterDelete: async (id) => {
			const listed = await fetch(`${base}/__blobstore`).then((r) => r.json());
			const leftover = listed.filter((b) => String(b.p).includes(id));
			ok('vercel-sim dropped blobs for the deleted id', leftover.length === 0, JSON.stringify(leftover));
		},
	});
} finally {
	child.kill();
}

console.log(`\n${n - fails}/${n} passed`);
process.exit(fails ? 1 : 0);
