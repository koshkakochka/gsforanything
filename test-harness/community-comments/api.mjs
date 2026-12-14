// Comments and 2D preview backfill against the Worker, in memory.
import { readFileSync } from 'fs';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';
import worker from '../../worker/index.js';

const dir = dirname(fileURLToPath(import.meta.url));
const jpeg = readFileSync(join(dir, '../community-grid/sample.jpg'));
const jpegUrl = `data:image/jpeg;base64,${jpeg.toString('base64')}`;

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
		async get(key, type) {
			const e = store.get(key);
			if (!e) return null;
			if (type === 'arrayBuffer') return asBuffer(e.value);
			if (typeof e.value === 'string') return e.value;
			return new TextDecoder().decode(e.value);
		},
		async getWithMetadata(key, type) {
			const e = store.get(key);
			if (!e) return { value: null, metadata: null };
			const value = type === 'arrayBuffer' ? asBuffer(e.value) : (typeof e.value === 'string' ? e.value : new TextDecoder().decode(e.value));
			return { value, metadata: e.metadata || null };
		},
		async put(key, value, opts = {}) {
			store.set(key, { value, metadata: opts.metadata || null });
		},
		async delete(key) { store.delete(key); },
		async list({ prefix = '', limit = 1000 } = {}) {
			const keys = [...store.keys()].filter((k) => k.startsWith(prefix)).slice(0, limit).map((name) => ({ name }));
			return { keys };
		},
	};
}

const kv = mockKv();
const fetchWorker = (path, init = {}) => worker.fetch(new Request('http://comments.test' + path, init), { SCENES: kv, ASSETS: { fetch: async () => new Response('ok') } });
const postScene = (body) => fetchWorker('/api/community-scenes', { method: 'POST', headers: { 'content-type': 'application/json', 'cf-connecting-ip': '203.0.113.8' }, body: JSON.stringify(body) }).then(async (r) => ({ status: r.status, ...(await r.json()) }));

const flat = await postScene({
	version: 1,
	name: 'flat sketch',
	sceneMode: '2d',
	authorName: '<b>Ada</b>',
	codeBlocks: ['gs["2d"].ctx.fillRect(0,0,10,10)'],
});
ok('2d upload stores mode and a cleaned author', flat.ok && flat.scene?.sceneMode === '2d' && flat.scene?.authorName === 'Ada', JSON.stringify(flat.scene));
ok('2d upload without a preview has no thumb', flat.scene?.hasThumbnail === false);

const listed = await fetchWorker('/api/community-scenes').then((r) => r.json());
const row = listed.scenes.find((s) => s.id === flat.id);
ok('list carries sceneMode and author', row && row.sceneMode === '2d' && row.authorName === 'Ada', JSON.stringify(row));

const detail = await fetchWorker(`/api/community-scenes/${flat.id}`).then((r) => r.json());
ok('GET infers nothing over a stored 2d mode', detail.sceneMode === '2d');

const emptyComments = await fetchWorker(`/api/community/${flat.id}/comments`).then(async (r) => ({ status: r.status, ...(await r.json()) }));
ok('GET comments starts empty', emptyComments.status === 200 && emptyComments.count === 0 && Array.isArray(emptyComments.comments));

const missingName = await fetchWorker(`/api/community/${flat.id}/comments`, {
	method: 'POST',
	headers: { 'content-type': 'application/json', 'cf-connecting-ip': '203.0.113.9' },
	body: JSON.stringify({ text: 'hello' }),
}).then(async (r) => ({ status: r.status, ...(await r.json()) }));
ok('comment without a display name is 400', missingName.status === 400, JSON.stringify(missingName));

const tagged = await fetchWorker(`/api/community/${flat.id}/comments`, {
	method: 'POST',
	headers: { 'content-type': 'application/json', 'cf-connecting-ip': '203.0.113.9' },
	body: JSON.stringify({ displayName: '<script>x</script>Sam', text: 'Hello <b>there</b>\nline', website: '' }),
}).then(async (r) => ({ status: r.status, ...(await r.json()) }));
ok('comment is stored as text', tagged.status === 201 && tagged.comment.displayName === 'Sam' && tagged.comment.text === 'Hello there\nline' && tagged.comment.userId === null && typeof tagged.comment.createdAt === 'string' && typeof tagged.comment.timestamp === 'number', JSON.stringify(tagged.comment));

const honeypot = await fetchWorker(`/api/community/${flat.id}/comments`, {
	method: 'POST',
	headers: { 'content-type': 'application/json', 'cf-connecting-ip': '203.0.113.10' },
	body: JSON.stringify({ displayName: 'Bot', text: 'buy now', website: 'http://spam.example' }),
}).then(async (r) => ({ status: r.status, ...(await r.json()) }));
ok('honeypot is rejected', honeypot.status === 400, JSON.stringify(honeypot));

const burst = await fetchWorker(`/api/community/${flat.id}/comments`, {
	method: 'POST',
	headers: { 'content-type': 'application/json', 'cf-connecting-ip': '203.0.113.9' },
	body: JSON.stringify({ displayName: 'Sam', text: 'another one' }),
}).then(async (r) => ({ status: r.status, ...(await r.json()) }));
ok('a second comment from the same IP is rate limited', burst.status === 429, JSON.stringify(burst));

const other = await fetchWorker(`/api/community/${flat.id}/comments`, {
	method: 'POST',
	headers: { 'content-type': 'application/json', 'cf-connecting-ip': '203.0.113.11' },
	body: JSON.stringify({ displayName: 'Bea', text: 'nice sketch' }),
}).then(async (r) => ({ status: r.status, ...(await r.json()) }));
ok('a different IP can comment', other.status === 201 && other.comment.displayName === 'Bea');

const got = await fetchWorker(`/api/community/${flat.id}/comments`).then((r) => r.json());
ok('comments come back newest first with a count', got.count === 2 && got.comments[0].displayName === 'Bea' && got.comments[1].text.includes('Hello'), JSON.stringify(got.comments.map((c) => c.displayName)));

const denied = await fetchWorker(`/api/community/${flat.id}/comments/${tagged.comment.id}`, { method: 'DELETE' }).then(async (r) => ({ status: r.status, ...(await r.json()) }));
ok('delete without the owner key is 403', denied.status === 403, JSON.stringify(denied));

const removed = await fetchWorker(`/api/community/${flat.id}/comments/${tagged.comment.id}`, {
	method: 'DELETE',
	headers: { 'x-gs-owner-key': flat.ownerKey },
}).then(async (r) => ({ status: r.status, ...(await r.json()) }));
ok('uploader can delete a comment', removed.status === 200 && removed.count === 1, JSON.stringify(removed));

const stranger = await fetchWorker(`/api/community/${flat.id}/thumbnail`, {
	method: 'PUT',
	headers: { 'content-type': 'application/json', 'cf-connecting-ip': '203.0.113.20' },
	body: JSON.stringify({ thumbnail: jpegUrl }),
}).then(async (r) => ({ status: r.status, ...(await r.json()) }));
ok('anyone can backfill a 2D preview', stranger.status === 200 && stranger.sceneMode === '2d' && stranger.hasThumbnail === true, JSON.stringify(stranger));

const again = await fetchWorker(`/api/community/${flat.id}/thumbnail`, {
	method: 'PUT',
	headers: { 'content-type': 'application/json', 'cf-connecting-ip': '203.0.113.21' },
	body: JSON.stringify({ thumbnail: jpegUrl }),
}).then(async (r) => ({ status: r.status, ...(await r.json()) }));
ok('a second anonymous preview is refused', again.status === 409, JSON.stringify(again));

const ownerReplace = await fetchWorker(`/api/community/${flat.id}/thumbnail`, {
	method: 'PUT',
	headers: { 'content-type': 'application/json', 'cf-connecting-ip': '203.0.113.22', 'x-gs-owner-key': flat.ownerKey },
	body: JSON.stringify({ thumbnail: jpegUrl }),
}).then(async (r) => ({ status: r.status, ...(await r.json()) }));
ok('the uploader can replace the preview', ownerReplace.status === 200 && /[?&]r=/.test(ownerReplace.thumbUrl || ''), JSON.stringify(ownerReplace));

const thumb = await fetchWorker(`/api/community-scenes/${flat.id}/thumb`);
const buf = Buffer.from(await thumb.arrayBuffer());
ok('backfilled preview is the JPEG', thumb.ok && buf.equals(jpeg), `${thumb.status} ${buf.length}`);

const after = (await fetchWorker('/api/community-scenes').then((r) => r.json())).scenes.find((s) => s.id === flat.id);
ok('list points at the preview', after && after.hasThumbnail === true && typeof after.thumbUrl === 'string' && after.sceneMode === '2d', JSON.stringify(after && { hasThumbnail: after.hasThumbnail, thumbUrl: after.thumbUrl, sceneMode: after.sceneMode }));

const cube = await postScene({ version: 1, name: 'cube', sceneMode: '3d', codeBlocks: ['scene.add(new THREE.Mesh())'] });
const noAnon = await fetchWorker(`/api/community/${cube.id}/thumbnail`, {
	method: 'PUT',
	headers: { 'content-type': 'application/json', 'cf-connecting-ip': '203.0.113.30' },
	body: JSON.stringify({ thumbnail: jpegUrl }),
}).then(async (r) => ({ status: r.status, ...(await r.json()) }));
ok('a 3D scene does not take an anonymous preview', noAnon.status === 403, JSON.stringify(noAnon));

const inferred = await postScene({ version: 1, name: 'old 2d', codeBlocks: ['const g = gs["2d"]; g.ctx.fillRect(1,1,2,2);'] });
ok('a scene without sceneMode still reads as 2D from its code', (await fetchWorker(`/api/community-scenes/${inferred.id}`).then((r) => r.json())).sceneMode === '2d');

const long = 'ab'.repeat(600).slice(0, 1001);
const capped = await fetchWorker(`/api/community/${cube.id}/comments`, {
	method: 'POST',
	headers: { 'content-type': 'application/json', 'cf-connecting-ip': '203.0.113.40' },
	body: JSON.stringify({ displayName: 'Sam', text: long }),
}).then(async (r) => ({ status: r.status, ...(await r.json()) }));
ok('comment text is capped at 1000', capped.status === 201 && capped.comment.text.length === 1000, JSON.stringify(capped).slice(0, 240));
const spam = await fetchWorker(`/api/community/${cube.id}/comments`, {
	method: 'POST',
	headers: { 'content-type': 'application/json', 'cf-connecting-ip': '203.0.113.41' },
	body: JSON.stringify({ displayName: 'Sam', text: 'z'.repeat(40) }),
}).then(async (r) => ({ status: r.status, ...(await r.json()) }));
ok('repeated-character spam is rejected', spam.status === 400, JSON.stringify(spam));

const page1 = await fetchWorker('/api/community-scenes?offset=0&limit=1').then((r) => r.json());
ok('list limit returns one scene and a total', page1.scenes.length === 1 && page1.total >= 2 && page1.nextOffset === 1, JSON.stringify({ n: page1.scenes.length, total: page1.total, next: page1.nextOffset }));
const page2 = await fetchWorker('/api/community-scenes?offset=1&limit=1').then((r) => r.json());
ok('list offset returns the next scene', page2.scenes.length === 1 && page2.scenes[0].id !== page1.scenes[0].id, page2.scenes[0] && page2.scenes[0].id);

console.log(`\n${n - fails} passed, ${fails} failed`);
process.exit(fails ? 1 : 0);
