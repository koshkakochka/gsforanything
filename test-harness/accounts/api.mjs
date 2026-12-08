// Google community accounts: real RS256 check, plus the Worker and Vercel
// routes with a mocked Google user map (client id must be "test-client").
import { spawn } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import worker from '../../worker/index.js';
import { verifyGoogleIdToken } from '../../site-source/communityAccounts.js';

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '../..');
let fails = 0, n = 0;
const ok = (name, cond, extra = '') => { n++; if (!cond) fails++; console.log(`${cond ? 'PASS' : 'FAIL'} ${name}${extra ? ' — ' + extra : ''}`); };

function b64url(bytes) {
	return Buffer.from(bytes).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}
const pair = await crypto.subtle.generateKey({ name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['sign', 'verify']);
const jwk = await crypto.subtle.exportKey('jwk', pair.publicKey);
jwk.kid = 'test-kid'; jwk.alg = 'RS256'; jwk.use = 'sig';
async function signJwt(claims) {
	const header = b64url(Buffer.from(JSON.stringify({ alg: 'RS256', kid: 'test-kid', typ: 'JWT' })));
	const payload = b64url(Buffer.from(JSON.stringify(claims)));
	const data = new TextEncoder().encode(`${header}.${payload}`);
	const sig = new Uint8Array(await crypto.subtle.sign('RSASSA-PKCS1-v1_5', pair.privateKey, data));
	return `${header}.${payload}.${b64url(sig)}`;
}
const good = await signJwt({ iss: 'https://accounts.google.com', aud: 'my-client', exp: Math.floor(Date.now() / 1000) + 600, email: 'ada@example.com', email_verified: true, name: 'Ada Lovelace', sub: 'user-ada', picture: 'https://lh3.googleusercontent.com/a/ada' });
const profile = await verifyGoogleIdToken(good, { clientId: 'my-client', jwks: [jwk] });
ok('real RS256 token verifies', profile.id === 'user-ada' && profile.displayName === 'Ada Lovelace' && profile.avatarUrl.includes('googleusercontent'));
let rejected = false;
try { await verifyGoogleIdToken(good, { clientId: 'other', jwks: [jwk] }); } catch { rejected = true; }
ok('wrong audience is rejected', rejected);
const expired = await signJwt({ iss: 'https://accounts.google.com', aud: 'my-client', exp: Math.floor(Date.now() / 1000) - 10, email_verified: true, sub: 'user-ada' });
rejected = false;
try { await verifyGoogleIdToken(expired, { clientId: 'my-client', jwks: [jwk] }); } catch { rejected = true; }
ok('expired token is rejected', rejected);

const USERS = {
	ada: { sub: 'user-ada', email: 'ada@example.com', email_verified: true, name: 'Ada Lovelace', picture: 'https://lh3.googleusercontent.com/a/ada' },
	grace: { sub: 'user-grace', email: 'grace@example.com', email_verified: true, name: 'Grace Hopper', picture: 'https://lh3.googleusercontent.com/a/grace' },
};
const AUTH_ENV = { GOOGLE_CLIENT_ID: 'test-client', SESSION_SECRET: 'test-secret-test-secret-test-secret', GOOGLE_TEST_USERS: JSON.stringify(USERS) };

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
			return { keys: [...store.keys()].filter((k) => k.startsWith(prefix)).slice(0, limit).map((name) => ({ name })) };
		},
	};
}

async function runHost(H, fetchFn) {
	const send = (path, { method = 'GET', token, key, body } = {}) => fetchFn(path, {
		method,
		headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}), ...(key ? { 'x-gs-owner-key': key } : {}) },
		body: body == null ? undefined : JSON.stringify(body),
	}).then(async (r) => ({ status: r.status, ...(await r.json().catch(() => ({}))) }));

	const cfg = await send('/api/auth/config');
	ok(`${H} config exposes the client id`, cfg.configured === true && cfg.clientId === 'test-client' && !cfg.SESSION_SECRET);
	const bad = await send('/api/auth/session', { method: 'POST', body: { credential: 'nope' } });
	ok(`${H} unknown Google token is 401`, bad.status === 401, JSON.stringify(bad).slice(0, 160));
	const anon = await send('/api/community-scenes', { method: 'POST', body: { name: 'Nope', codeBlocks: ['1'] } });
	ok(`${H} publish without sign-in is 401`, anon.status === 401, JSON.stringify(anon).slice(0, 160));

	const adaLogin = await send('/api/auth/session', { method: 'POST', body: { credential: 'ada' } });
	ok(`${H} Ada signs in`, adaLogin.status === 200 && adaLogin.user?.id === 'user-ada' && adaLogin.user?.email === 'ada@example.com' && !('email' in (adaLogin.user || {}) === false), JSON.stringify(adaLogin.user));
	const graceLogin = await send('/api/auth/session', { method: 'POST', body: { credential: 'grace' } });
	const ada = adaLogin.token;
	const grace = graceLogin.token;

	const me = await send('/api/users/me', { token: ada });
	ok(`${H} /users/me includes email`, me.user?.email === 'ada@example.com' && me.user?.displayName === 'Ada Lovelace');
	const renamed = await send('/api/users/me', { method: 'PATCH', token: ada, body: { displayName: 'Ada L.', bio: 'Countess' } });
	ok(`${H} profile edit sticks`, renamed.status === 200 && renamed.user?.displayName === 'Ada L.' && renamed.user?.bio === 'Countess');
	const pub = await send('/api/users/user-ada');
	ok(`${H} public profile hides email`, pub.status === 200 && pub.user?.displayName === 'Ada L.' && !('email' in pub.user) && Array.isArray(pub.uploads));

	const uploaded = await send('/api/community-scenes', { method: 'POST', token: ada, body: { name: 'Ada scene', codeBlocks: ['block-a'], description: 'hello' } });
	ok(`${H} signed-in publish stores the owner and still returns an owner key`, uploaded.status === 200 && uploaded.scene?.ownerUserId === 'user-ada' && /^[0-9a-f]{48}$/.test(uploaded.ownerKey || ''), JSON.stringify(uploaded.scene || uploaded).slice(0, 240));
	const id = uploaded.id;
	const got = await send(`/api/community-scenes/${id}`, { token: ada });
	ok(`${H} owner is isOwner via the session`, got.isOwner === true && got.ownerUserId === 'user-ada' && !('ownerKeyHash' in got));
	const stranger = await send(`/api/community-scenes/${id}`, { token: grace });
	ok(`${H} another user is not the owner`, stranger.isOwner === false);
	const legacy = await send(`/api/community-scenes/${id}`, { key: uploaded.ownerKey });
	ok(`${H} legacy owner key is still the owner`, legacy.isOwner === true);

	const denied = await send(`/api/community-scenes/${id}`, { method: 'PUT', token: grace, body: { name: 'Hijack', codeBlocks: ['no'] } });
	ok(`${H} other user cannot update`, denied.status === 403);
	const updated = await send(`/api/community-scenes/${id}`, { method: 'PUT', token: ada, body: { name: 'Ada scene 2', codeBlocks: ['block-b'] } });
	ok(`${H} signed-in owner can update`, updated.status === 200 && updated.version === 2, JSON.stringify(updated).slice(0, 180));
	const byKey = await send(`/api/community-scenes/${id}`, { method: 'PUT', key: uploaded.ownerKey, body: { name: 'Ada scene 3', codeBlocks: ['block-c'] } });
	ok(`${H} legacy key can still update`, byKey.status === 200 && byKey.version === 3);

	const commentDenied = await send(`/api/community-scenes/${id}/comments`, { method: 'POST', body: { text: 'hi' } });
	ok(`${H} comment requires sign-in`, commentDenied.status === 401);
	const empty = await send(`/api/community-scenes/${id}/comments`, { method: 'POST', token: grace, body: { text: '   ' } });
	ok(`${H} empty comment is 400`, empty.status === 400);
	const note = await send(`/api/community-scenes/${id}/comments`, { method: 'POST', token: grace, body: { text: 'Nice scene' } });
	ok(`${H} comment stores author`, note.status === 201 && note.comment?.authorName === 'Grace Hopper' && note.comment?.text === 'Nice scene');
	const page = await send(`/api/community-scenes/${id}/comments`);
	ok(`${H} anyone can read comments`, page.status === 200 && page.comments?.length === 1 && page.nextCursor == null);
	ok(`${H} author can delete her comment`, (await send(`/api/community-scenes/${id}/comments/${note.comment.id}`, { method: 'DELETE', token: grace })).status === 200);
	const again = await send(`/api/community-scenes/${id}/comments`, { method: 'POST', token: grace, body: { text: 'Second' } });
	ok(`${H} scene owner can delete someone else's comment`, (await send(`/api/community-scenes/${id}/comments/${again.comment.id}`, { method: 'DELETE', token: ada })).status === 200);
	const third = await send(`/api/community-scenes/${id}/comments`, { method: 'POST', token: grace, body: { text: 'Stay' } });
	ok(`${H} a signed-out delete is refused`, (await send(`/api/community-scenes/${id}/comments/${third.comment.id}`, { method: 'DELETE' })).status === 403);
	const adas = await send(`/api/community-scenes/${id}/comments`, { method: 'POST', token: ada, body: { text: 'Mine' } });
	ok(`${H} other user cannot delete Ada's comment`, (await send(`/api/community-scenes/${id}/comments/${adas.comment.id}`, { method: 'DELETE', token: grace })).status === 403);

	const profile = await send('/api/users/user-ada');
	ok(`${H} profile lists the upload`, profile.uploads?.some((s) => s.id === id && s.name === 'Ada scene 3'), JSON.stringify(profile.uploads));
	const sample = await send('/api/users?sample=5');
	ok(`${H} random users include Ada`, sample.users?.some((u) => u.id === 'user-ada' && !('email' in u)));

	const removed = await send(`/api/community-scenes/${id}`, { method: 'DELETE', token: grace });
	ok(`${H} other user cannot delete the scene`, removed.status === 403);
	const gone = await send(`/api/community-scenes/${id}`, { method: 'DELETE', token: ada });
	ok(`${H} owner delete removes the scene`, gone.status === 200 && (await send(`/api/community-scenes/${id}`)).status === 404);
	const after = await send('/api/users/user-ada');
	ok(`${H} deleted upload leaves the profile`, !(after.uploads || []).some((s) => s.id === id));

	await send('/api/auth/logout', { method: 'POST', token: ada });
	ok(`${H} logout revokes the session`, (await send('/api/users/me', { token: ada })).status === 401);
}

const kv = mockKv();
const workerFetch = (path, init = {}) => worker.fetch(new Request('http://accounts.test' + path, init), { SCENES: kv, ASSETS: { fetch: async () => new Response('ok') }, ...AUTH_ENV });
await runHost('cf-mock', workerFetch);

const port = 3661;
const child = spawn(process.execPath, [join(repoRoot, 'test-harness/community-grid/vercel-sim.mjs')], {
	cwd: repoRoot,
	env: { ...process.env, SIM_PORT: String(port), ...AUTH_ENV },
	stdio: ['ignore', 'pipe', 'pipe'],
});
let simLog = '';
await new Promise((resolve, reject) => {
	const timer = setTimeout(() => reject(new Error('vercel-sim did not start\n' + simLog)), 30000);
	const onData = (buf) => { simLog += buf.toString(); if (simLog.includes(`vercel-sim on ${port}`)) { clearTimeout(timer); resolve(); } };
	child.stdout.on('data', onData);
	child.stderr.on('data', onData);
	child.on('exit', (code) => { if (!simLog.includes(`vercel-sim on ${port}`)) { clearTimeout(timer); reject(new Error(`vercel-sim exited ${code}\n` + simLog)); } });
});
try {
	await runHost('vercel-sim', (path, init) => fetch(`http://127.0.0.1:${port}${path}`, init));
} finally { child.kill(); }

console.log(`\n${n - fails}/${n} passed`);
process.exit(fails ? 1 : 0);
