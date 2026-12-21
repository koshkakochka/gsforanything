// PUT /api/community-scenes/:id replaces code, thumbnail, and title/description
// for the uploader only, keeps the id and share link, and bumps version.
//   node api.mjs
// The Worker is tested in-process against a mock SCENES KV. The Vercel
// server is tested through community-grid/vercel-sim.mjs (in-memory Blob).
import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import worker from '../../worker/index.js';
import { nextEnvironmentHdri, pushPreviousVersion, splitCommunityUpdate, uploadVersionOf } from '../../site-source/sceneRevision.js';

const dir = dirname(fileURLToPath(import.meta.url));
const repoRoot = join(dir, '../..');
const jpeg = readFileSync(join(repoRoot, 'test-harness/community-grid/sample.jpg'));
const webp = readFileSync(join(repoRoot, 'test-harness/community-grid/sample.webp'));
const jpegUrl = `data:image/jpeg;base64,${jpeg.toString('base64')}`;
const webpUrl = `data:image/webp;base64,${webp.toString('base64')}`;

let fails = 0, n = 0;
const ok = (name, cond, extra = '') => {
	n++; if (!cond) fails++;
	console.log(`${cond ? 'PASS' : 'FAIL'} ${name}${extra ? ' — ' + extra : ''}`);
};

const kept = pushPreviousVersion(
	[{ version: 3, codeBlocks: ['c'] }, { version: 2, codeBlocks: ['b'] }, { version: 1, codeBlocks: ['a'] }],
	{ version: 4, codeBlocks: ['d'] }
);
ok('history keeps the last 3, newest first', JSON.stringify(kept.history.map((s) => s.version)) === '[4,3,2]', JSON.stringify(kept.history.map((s) => s.version)));
ok('history reports the dropped copy', kept.dropped.length === 1 && kept.dropped[0].version === 1, JSON.stringify(kept.dropped.map((s) => s.version)));
const huge = 'x'.repeat(3_000_000);
const slim = pushPreviousVersion([], { version: 1, codeBlocks: [huge, huge], name: 'Big' });
ok('one oversized copy drops its code', slim.history.length === 1 && slim.history[0].codeOmitted === true && !slim.history[0].codeBlocks && slim.history[0].name === 'Big');
ok('missing version counts as 1', uploadVersionOf({}) === 1 && uploadVersionOf({ version: 4 }) === 4);
ok('client version is not a field the update keeps', splitCommunityUpdate({ version: 9, codeBlocks: ['z'], ownerKeyHash: 'nope' }).cleanFields.version == null && splitCommunityUpdate({ version: 9, codeBlocks: ['z'] }).cleanFields.ownerKeyHash == null);
const hdriKeep = nextEnvironmentHdri(
	{ environmentHdri: { kind: 'file', name: 'a.hdr', format: 'hdr', url: '/api/community-scenes/abcdefgh/hdri', background: true } },
	splitCommunityUpdate({ codeBlocks: ['z'], environmentHdri: { kind: 'url', url: '/api/community-scenes/abcdefgh/hdri', format: 'hdr', background: false } }),
	'abcdefgh'
);
ok('own HDRI url keeps the stored file', hdriKeep.bytes === 'keep' && hdriKeep.hdri.kind === 'file' && hdriKeep.hdri.background === false);
const hdriReplace = nextEnvironmentHdri(
	{ environmentHdri: { kind: 'file', name: 'a.hdr', format: 'hdr', url: '/api/community-scenes/abcdefgh/hdri' } },
	splitCommunityUpdate({ codeBlocks: ['z'], environmentHdri: { kind: 'file', name: 'b.hdr', format: 'hdr', size: 10 } }),
	'abcdefgh'
);
ok('a new file HDRI clears the old bytes', hdriReplace.bytes === 'clear' && hdriReplace.hdri.kind === 'file');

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
			const text = typeof e.value === 'string' ? e.value : new TextDecoder().decode(asBuffer(e.value));
			if (type === 'json') return JSON.parse(text);
			return text;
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

async function runHost(H, fetchFn, readHistory, authHeaders = null) {
	const post = (body) => fetchFn('/api/community-scenes', { method: 'POST', headers: { 'content-type': 'application/json', ...(authHeaders || {}) }, body: JSON.stringify(body) }).then(async (r) => ({ status: r.status, ...(await r.json()) }));
	const get = (id, headers = {}) => fetchFn(`/api/community-scenes/${id}`, { headers }).then(async (r) => ({ status: r.status, ...(await r.json()) }));
	const list = () => fetchFn('/api/community-scenes').then((r) => r.json());
	const put = (id, body, key, { auth = true } = {}) => fetchFn(`/api/community-scenes/${id}`, {
		method: 'PUT',
		headers: { 'content-type': 'application/json', ...(auth && authHeaders ? authHeaders : {}), ...(key ? { 'x-gs-owner-key': key } : {}) },
		body: JSON.stringify(body),
	}).then(async (r) => ({ status: r.status, ...(await r.json()) }));

	const created = await post({
		version: 99,
		name: 'Original',
		description: 'First blurb',
		codeBlocks: ['block-v1'],
		thumbnail: jpegUrl,
		allowExport: false,
		genre: 'games',
		subGenre: 'puzzle',
		ownerKeyHash: 'spoof',
		isOwner: true,
	});
	ok(`${H} upload is v1 and ignores a client version`, created.status === 200 && created.version == null && created.scene?.version === 1 && created.allowExport === false, JSON.stringify({ status: created.status, version: created.scene?.version, allowExport: created.allowExport }));
	const id = created.id;
	const key = created.ownerKey;
	const share = { editorUrl: created.editorUrl, viewUrl: created.viewUrl };
	ok(`${H} upload still returns one owner key`, typeof key === 'string' && /^[0-9a-f]{48}$/.test(key));

	const denied = await put(id, { codeBlocks: ['nope'] }, undefined, { auth: false });
	ok(`${H} PUT without the owner key is 403`, denied.status === 403, JSON.stringify(denied).slice(0, 180));
	const wrong = await put(id, { codeBlocks: ['nope'] }, 'ab'.repeat(24), { auth: false });
	ok(`${H} PUT with the wrong key is 403`, wrong.status === 403);
	const missing = await put('zzzzzzzz', { codeBlocks: ['nope'] }, key, { auth: false });
	ok(`${H} PUT of an unknown id is 404`, missing.status === 404);
	const bad = await put(id, { name: 'No code' }, key);
	ok(`${H} PUT without codeBlocks is 400`, bad.status === 400);
	const still = await get(id, { 'x-gs-owner-key': key });
	ok(`${H} a refused PUT does not change the scene`, still.codeBlocks?.[0] === 'block-v1' && still.version === 1 && still.isOwner === true && !('ownerKeyHash' in still));
	if (!authHeaders) return;

	const updated = await put(id, {
		version: 1,
		name: 'Second',
		description: 'Edited blurb',
		codeBlocks: ['block-v2'],
		thumbnail: webpUrl,
		ownerKeyHash: 'spoof-again',
		isOwner: true,
	}, key);
	ok(`${H} owner PUT replaces the scene and keeps the id`, updated.status === 200 && updated.version === 2 && updated.id === id && updated.scene?.id === id, JSON.stringify({ status: updated.status, version: updated.version, id: updated.id }).slice(0, 200));
	ok(`${H} share link is unchanged`, updated.editorUrl === share.editorUrl && updated.viewUrl === share.viewUrl && updated.editorUrl.endsWith(`/e/${id}`));
	ok(`${H} PUT does not mint a new owner key`, !('ownerKey' in updated));
	ok(`${H} omitted allowExport stays off`, updated.allowExport === false);
	const after = await get(id, { 'x-gs-owner-key': key });
	ok(`${H} GET has the new code, title, description, and v2`, after.codeBlocks?.[0] === 'block-v2' && after.name === 'Second' && after.description === 'Edited blurb' && after.version === 2 && after.isOwner === true && after.createdAt === still.createdAt);
	ok(`${H} genre survived an update that did not send one`, after.genre === 'games' && after.subGenre === 'puzzle');
	ok(`${H} thumbnail url is cache-busted`, after.thumbnail?.url === `/api/community-scenes/${id}/thumb?v=2` && after.thumbUrl === after.thumbnail.url);
	const thumb = await fetchFn(`/api/community-scenes/${id}/thumb?v=2`);
	const thumbBuf = Buffer.from(await thumb.arrayBuffer());
	ok(`${H} thumbnail bytes were replaced`, thumb.ok && (thumb.headers.get('content-type') || '').startsWith('image/webp') && thumbBuf.equals(webp), `${thumb.status} ${thumb.headers.get('content-type')} ${thumbBuf.length}`);
	const listed = (await list()).scenes.find((s) => s.id === id);
	ok(`${H} list shows v2 and the new title`, listed && listed.version === 2 && listed.name === 'Second' && listed.thumbUrl === `/api/community-scenes/${id}/thumb?v=2` && listed.allowExport === false);

	const keptDesc = await put(id, { name: 'Second', codeBlocks: ['block-v3'] }, key);
	ok(`${H} omitted description is kept`, keptDesc.status === 200 && keptDesc.version === 3 && keptDesc.description === 'Edited blurb');
	const cleared = await put(id, { name: 'Second', description: '   ', codeBlocks: ['block-v3'] }, key);
	ok(`${H} blank description clears it`, cleared.status === 200 && cleared.version === 4 && !cleared.description);

	await put(id, { name: 'Second', codeBlocks: ['block-v4'] }, key);
	const sixth = await put(id, { name: 'Sixth', codeBlocks: ['block-v6'] }, key);
	ok(`${H} later iteration is v6 and the share link is still the original`, sixth.status === 200 && sixth.version === 6 && sixth.editorUrl === share.editorUrl, JSON.stringify({ status: sixth.status, version: sixth.version }));
	const history = await readHistory(id);
	ok(`${H} only the last 3 previous versions are kept`, Array.isArray(history) && history.map((s) => s.version).join(',') === '5,4,3', JSON.stringify(history?.map((s) => s.version)));
	ok(`${H} previous copy has the code it replaced`, history?.[0]?.codeBlocks?.[0] === 'block-v4' && history?.[2]?.codeBlocks?.[0] === 'block-v3');
	const finalGet = await get(id);
	ok(`${H} current record is v6 and hides the owner hash`, finalGet.version === 6 && finalGet.codeBlocks?.[0] === 'block-v6' && finalGet.name === 'Sixth' && !('ownerKeyHash' in finalGet) && finalGet.isOwner === false);

	const hdriScene = await post({
		name: 'HDRI',
		codeBlocks: ['hdri'],
		environmentHdri: { kind: 'file', name: 'studio.hdr', size: 4, format: 'hdr', background: true },
	});
	const hdriPut = await fetchFn(`/api/community-scenes/${hdriScene.id}/hdri`, { method: 'PUT', headers: { 'content-type': 'application/octet-stream' }, body: Buffer.from('hdr!') });
	ok(`${H} file HDRI uploads once`, hdriPut.status === 200, String(hdriPut.status));
	const again = await fetchFn(`/api/community-scenes/${hdriScene.id}/hdri`, { method: 'PUT', body: Buffer.from('nope') });
	ok(`${H} second HDRI PUT is still refused`, again.status === 409);
	const replaced = await put(hdriScene.id, {
		name: 'HDRI',
		codeBlocks: ['hdri-2'],
		environmentHdri: { kind: 'file', name: 'night.hdr', size: 4, format: 'hdr', background: true },
	}, hdriScene.ownerKey);
	ok(`${H} content update reopens the HDRI window`, replaced.status === 200 && replaced.version === 2);
	const hdriAgain = await fetchFn(`/api/community-scenes/${hdriScene.id}/hdri`, { method: 'PUT', headers: { 'content-type': 'application/octet-stream' }, body: Buffer.from('new!') });
	ok(`${H} replacement HDRI bytes are accepted`, hdriAgain.status === 200, String(hdriAgain.status));
	const sameFile = await put(hdriScene.id, {
		name: 'HDRI',
		codeBlocks: ['hdri-3'],
		environmentHdri: { kind: 'url', url: `/api/community-scenes/${hdriScene.id}/hdri`, format: 'hdr', background: false },
	}, hdriScene.ownerKey);
	const hdriGet = await fetchFn(`/api/community-scenes/${hdriScene.id}/hdri`);
	const hdriBody = Buffer.from(await hdriGet.arrayBuffer());
	const hdriRec = await get(hdriScene.id);
	ok(`${H} re-saving the scene's own HDRI url keeps the bytes`, sameFile.status === 200 && hdriGet.status === 200 && hdriBody.toString() === 'new!' && hdriRec.environmentHdri?.kind === 'file' && hdriRec.environmentHdri?.background === false, `${sameFile.status} ${hdriGet.status} ${hdriRec.environmentHdri?.kind}`);
}

const kv = mockKv();
const workerEnv = {
	SCENES: kv,
	ASSETS: { fetch: async () => new Response('ok') },
	SESSION_SECRET: 'test-session-secret',
	GOOGLE_CLIENT_ID: 'test-client',
	GOOGLE_TEST_USERS: JSON.stringify({ 'google-token': { sub: 'g-1', name: 'Ada', avatarUrl: 'https://example.com/ada.png' } }),
};
let uploadIp = 1;
const workerFetch = (path, init = {}) => {
	const headers = new Headers(init.headers || {});
	if (!headers.has('cf-connecting-ip')) headers.set('cf-connecting-ip', `203.0.113.${(uploadIp++ % 200) + 1}`);
	return worker.fetch(new Request('http://community-update.test' + path, { ...init, headers }), workerEnv);
};
const signedIn = await workerFetch('/api/auth/google', {
	method: 'POST',
	headers: { 'content-type': 'application/json' },
	body: JSON.stringify({ credential: 'google-token' }),
}).then((r) => r.json());
await runHost('cf-mock', workerFetch, async (id) => JSON.parse(await kv.get(`scene:${id}:prev`)), { authorization: `Bearer ${signedIn.token}` });
ok('cf-mock archived the v1 thumbnail and dropped it after it aged out', !kv.store.has(`scene:${(await (await workerFetch('/api/community-scenes')).json()).scenes.find((s) => s.name === 'Sixth').id}:thumb:v1`));

const port = Number(process.env.SIM_PORT || 3641);
const child = spawn(process.execPath, [join(repoRoot, 'test-harness/community-grid/vercel-sim.mjs')], {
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
	await runHost('vercel-sim', (path, init) => fetch(base + path, init), async (id) => {
		const r = await fetch(`${base}/__blobstore/file?p=${encodeURIComponent(`community-scene-history/${id}.json`)}`);
		if (!r.ok) return null;
		return r.json();
	});
} finally {
	child.kill();
}

console.log(`\n${n - fails}/${n} passed`);
process.exit(fails ? 1 : 0);
