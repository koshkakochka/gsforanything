// Google sign-in for community uploads. Shared by the Cloudflare Worker and
// the Vercel server. The browser never sees SESSION_SECRET. A session is a
// random id plus an HMAC, stored server-side so logout can revoke it, and
// the browser keeps the token (Authorization: Bearer), same idea as the
// legacy owner key in localStorage.
//
// GOOGLE_CLIENT_ID and SESSION_SECRET must both be set or sign-in stays off
// and publishing keeps the old owner-key path. GOOGLE_TEST_USERS is honored
// only when the client id is the literal "test-client" (the API tests).

import { createRateLimiter } from './sceneDescription.js';
import { isSceneOwner, OWNER_KEY_HEADER } from './sceneExportPolicy.js';

export const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;
export const BIO_MAX = 500;
export const COMMENT_MAX = 2000;
export const COMMENT_PAGE = 20;
export const DISPLAY_NAME_MAX = 80;
export const USERS_INDEX_KEY = 'users-index';
export const TEST_CLIENT_ID = 'test-client';

const GOOGLE_ISS = new Set(['https://accounts.google.com', 'accounts.google.com']);
const uploadLimit = createRateLimiter({ windowMs: 10 * 60 * 1000, max: 8 });
const commentLimit = createRateLimiter({ windowMs: 60 * 1000, max: 8 });

export function authConfigured(env) {
	return !!(String(env?.GOOGLE_CLIENT_ID || '').trim() && String(env?.SESSION_SECRET || '').trim());
}

export function publicAuthConfig(env) {
	if (!authConfigured(env)) return { configured: false };
	return { configured: true, clientId: String(env.GOOGLE_CLIENT_ID).trim() };
}

export function userKey(id) { return `user:${id}`; }
export function sessionKey(jti) { return `sess:${jti}`; }
export function commentsKey(sceneId) { return `scene:${sceneId}:comments`; }
export function userScenesKey(id) { return `user-scenes:${id}`; }

function b64urlFromBytes(bytes) {
	let bin = '';
	const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
	for (let i = 0; i < arr.length; i++) bin += String.fromCharCode(arr[i]);
	return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function b64urlToBytes(s) {
	const pad = s.length % 4 === 0 ? '' : '='.repeat(4 - (s.length % 4));
	const b64 = String(s).replace(/-/g, '+').replace(/_/g, '/') + pad;
	const bin = atob(b64);
	const out = new Uint8Array(bin.length);
	for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
	return out;
}

function timingSafeEqual(a, b) {
	const x = String(a);
	const y = String(b);
	if (x.length !== y.length) return false;
	let diff = 0;
	for (let i = 0; i < x.length; i++) diff |= x.charCodeAt(i) ^ y.charCodeAt(i);
	return diff === 0;
}

function randomId(bytes = 18) {
	const buf = new Uint8Array(bytes);
	crypto.getRandomValues(buf);
	return b64urlFromBytes(buf);
}

function stripControls(s) {
	return String(s ?? '').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
}

export function sanitizeDisplayName(input) {
	const cleaned = stripControls(input).replace(/\s+/g, ' ').trim();
	return cleaned.slice(0, DISPLAY_NAME_MAX);
}

export function sanitizeBio(input) {
	const cleaned = stripControls(input).trim();
	return cleaned.slice(0, BIO_MAX);
}

export function sanitizeComment(input) {
	const cleaned = stripControls(input).trim();
	return cleaned.slice(0, COMMENT_MAX);
}

function safeAvatar(url) {
	if (typeof url !== 'string') return '';
	const u = url.trim();
	if (!/^https:\/\/lh[3-6]\.googleusercontent\.com\//.test(u)) return '';
	return u.slice(0, 500);
}

function testUsersFromEnv(env) {
	if (String(env?.GOOGLE_CLIENT_ID || '').trim() !== TEST_CLIENT_ID) return null;
	const raw = env.GOOGLE_TEST_USERS;
	if (!raw) return null;
	if (typeof raw === 'object') return raw;
	try { return JSON.parse(raw); } catch { return null; }
}

let jwksCache = { exp: 0, keys: [] };

async function googleCerts(fetchImpl) {
	const now = Date.now();
	if (jwksCache.keys.length && jwksCache.exp > now) return jwksCache.keys;
	const res = await fetchImpl('https://www.googleapis.com/oauth2/v3/certs');
	if (!res.ok) throw Object.assign(new Error('Could not reach Google to verify sign-in'), { status: 502 });
	const data = await res.json();
	jwksCache = { exp: now + 60 * 60 * 1000, keys: Array.isArray(data.keys) ? data.keys : [] };
	return jwksCache.keys;
}

function claimsFromProfile(raw) {
	const sub = String(raw?.sub || raw?.id || '').trim();
	if (!/^[A-Za-z0-9_-]{1,64}$/.test(sub)) {
		throw Object.assign(new Error('Invalid Google account'), { status: 401 });
	}
	if (raw.email_verified === false) {
		throw Object.assign(new Error('Google email is not verified'), { status: 401 });
	}
	const email = typeof raw.email === 'string' ? raw.email.trim().slice(0, 200) : '';
	const displayName = sanitizeDisplayName(raw.name || raw.displayName || email.split('@')[0] || 'Google user') || 'Google user';
	return { id: sub, email, displayName, avatarUrl: safeAvatar(raw.picture || raw.avatarUrl) };
}

/** Verify a Google ID token. `jwks` skips the network (unit tests). `testUsers` is the test-client map. */
export async function verifyGoogleIdToken(token, { clientId, fetchImpl = fetch, now = Date.now, jwks = null, testUsers = null } = {}) {
	if (testUsers && Object.prototype.hasOwnProperty.call(testUsers, token)) {
		const row = testUsers[token];
		if (!row) throw Object.assign(new Error('Sign-in failed'), { status: 401 });
		return claimsFromProfile(row);
	}
	const parts = String(token || '').split('.');
	if (parts.length !== 3) throw Object.assign(new Error('Sign-in failed'), { status: 401 });
	let header;
	let claims;
	try {
		header = JSON.parse(new TextDecoder().decode(b64urlToBytes(parts[0])));
		claims = JSON.parse(new TextDecoder().decode(b64urlToBytes(parts[1])));
	} catch {
		throw Object.assign(new Error('Sign-in failed'), { status: 401 });
	}
	if (!header || header.alg !== 'RS256' || !header.kid) {
		throw Object.assign(new Error('Sign-in failed'), { status: 401 });
	}
	const keys = jwks || await googleCerts(fetchImpl);
	const jwk = keys.find((k) => k && k.kid === header.kid);
	if (!jwk) throw Object.assign(new Error('Sign-in failed'), { status: 401 });
	const key = await crypto.subtle.importKey('jwk', jwk, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
	const ok = await crypto.subtle.verify(
		'RSASSA-PKCS1-v1_5',
		key,
		b64urlToBytes(parts[2]),
		new TextEncoder().encode(`${parts[0]}.${parts[1]}`)
	);
	if (!ok) throw Object.assign(new Error('Sign-in failed'), { status: 401 });
	const audOk = claims.aud === clientId || (Array.isArray(claims.aud) && claims.aud.includes(clientId));
	const expMs = Number(claims.exp) * 1000;
	const clock = typeof now === 'function' ? now() : Number(now);
	if (!GOOGLE_ISS.has(claims.iss) || !audOk || !(expMs > clock)) {
		throw Object.assign(new Error('Sign-in failed'), { status: 401 });
	}
	if (claims.email_verified !== true) throw Object.assign(new Error('Google email is not verified'), { status: 401 });
	return claimsFromProfile(claims);
}

async function hmacSign(secret, data) {
	const key = await crypto.subtle.importKey(
		'raw',
		new TextEncoder().encode(String(secret)),
		{ name: 'HMAC', hash: 'SHA-256' },
		false,
		['sign']
	);
	const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(data));
	return b64urlFromBytes(sig);
}

export function publicUser(user) {
	if (!user) return null;
	return {
		id: user.id,
		displayName: user.displayName || 'Google user',
		avatarUrl: user.avatarUrl || '',
		bio: user.bio || '',
		joinedAt: user.joinedAt || null,
	};
}

export function selfUser(user) {
	return user ? { ...publicUser(user), email: user.email || '' } : null;
}

export function ownerListFields(user) {
	if (!user) return {};
	return { ownerUserId: user.id, ownerName: user.displayName || '', ownerAvatar: user.avatarUrl || '' };
}

export function bearerToken(header) {
	const m = /^Bearer\s+(\S+)$/i.exec(String(header || '').trim());
	return m ? m[1] : '';
}

export async function issueSession(store, env, userId) {
	const jti = randomId(18);
	const exp = Date.now() + SESSION_TTL_MS;
	const payload = b64urlFromBytes(new TextEncoder().encode(JSON.stringify({ uid: userId, exp, jti })));
	const sig = await hmacSign(env.SESSION_SECRET, payload);
	await store.put(sessionKey(jti), { uid: userId, exp }, { expirationTtl: Math.ceil(SESSION_TTL_MS / 1000) });
	return { token: `${payload}.${sig}`, expiresAt: new Date(exp).toISOString() };
}

export async function userFromToken(store, env, token) {
	if (!authConfigured(env) || !token || !token.includes('.')) return null;
	const dot = token.lastIndexOf('.');
	const payload = token.slice(0, dot);
	const sig = token.slice(dot + 1);
	const expect = await hmacSign(env.SESSION_SECRET, payload);
	if (!timingSafeEqual(sig, expect)) return null;
	let body;
	try { body = JSON.parse(new TextDecoder().decode(b64urlToBytes(payload))); } catch { return null; }
	if (!body || body.uid == null || !body.jti || !(Number(body.exp) > Date.now())) return null;
	const row = await store.get(sessionKey(body.jti));
	if (!row || row.uid !== body.uid || !(Number(row.exp) > Date.now())) return null;
	return store.get(userKey(body.uid));
}

export async function revokeToken(store, env, token) {
	if (!authConfigured(env) || !token || !token.includes('.')) return;
	const payload = token.slice(0, token.lastIndexOf('.'));
	const sig = token.slice(token.lastIndexOf('.') + 1);
	const expect = await hmacSign(env.SESSION_SECRET, payload);
	if (!timingSafeEqual(sig, expect)) return;
	try {
		const body = JSON.parse(new TextDecoder().decode(b64urlToBytes(payload)));
		if (body?.jti) await store.del(sessionKey(body.jti));
	} catch { /* ignore */ }
}

export async function userFromAuthorization(store, env, getHeader) {
	if (!authConfigured(env)) return null;
	const token = bearerToken(getHeader('authorization'));
	if (!token) return null;
	return userFromToken(store, env, token);
}

export async function sceneViewer(store, env, getHeader, record) {
	const user = await userFromAuthorization(store, env, getHeader);
	const legacy = await isSceneOwner(record, getHeader(OWNER_KEY_HEADER));
	const google = !!(user && record?.ownerUserId && user.id === record.ownerUserId);
	return { user, isOwner: legacy || google };
}

async function upsertUser(store, profile) {
	const now = new Date().toISOString();
	const existing = await store.get(userKey(profile.id));
	let user;
	if (!existing) {
		user = {
			id: profile.id,
			email: profile.email || '',
			displayName: profile.displayName,
			avatarUrl: profile.avatarUrl || '',
			bio: '',
			joinedAt: now,
			updatedAt: now,
			displayNameEdited: false,
		};
		const ids = (await store.get(USERS_INDEX_KEY)) || [];
		if (!ids.includes(user.id)) await store.put(USERS_INDEX_KEY, [user.id, ...ids].slice(0, 5000));
	} else {
		user = { ...existing };
		if (profile.email) user.email = profile.email;
		if (profile.avatarUrl) user.avatarUrl = profile.avatarUrl;
		if (!user.displayNameEdited && profile.displayName) user.displayName = profile.displayName;
		user.updatedAt = now;
	}
	await store.put(userKey(user.id), user);
	return user;
}

export async function rememberUserScene(store, userId, sceneId) {
	if (!userId || !sceneId) return;
	const key = userScenesKey(userId);
	const ids = (await store.get(key)) || [];
	await store.put(key, [sceneId, ...ids.filter((id) => id !== sceneId)].slice(0, 200));
}

export async function forgetUserScene(store, userId, sceneId) {
	if (!userId || !sceneId) return;
	const key = userScenesKey(userId);
	const ids = (await store.get(key)) || [];
	await store.put(key, ids.filter((id) => id !== sceneId));
}

export function sampleIds(ids, count, rand = Math.random) {
	const arr = Array.isArray(ids) ? [...ids] : [];
	for (let i = arr.length - 1; i > 0; i--) {
		const j = Math.floor(rand() * (i + 1));
		[arr[i], arr[j]] = [arr[j], arr[i]];
	}
	const n = Math.max(0, Math.min(24, Number(count) || 12));
	return arr.slice(0, n);
}

function publicComment(c) {
	return {
		id: c.id,
		sceneId: c.sceneId,
		userId: c.userId,
		authorName: c.authorName || 'Google user',
		authorAvatar: c.authorAvatar || '',
		text: c.text || '',
		createdAt: c.createdAt || null,
	};
}

export async function requirePublisher(store, env, getHeader) {
	if (!authConfigured(env)) return { user: null };
	const user = await userFromAuthorization(store, env, getHeader);
	if (!user) return { error: { status: 401, body: { error: 'Sign in to publish' } } };
	if (!uploadLimit(user.id)) return { error: { status: 429, body: { error: 'Too many uploads, try again in a minute' } } };
	return { user };
}

function fail(status, error) {
	return { status, body: { error } };
}

export function isAccountPath(path) {
	return path === '/api/auth/config'
		|| path.startsWith('/api/auth/')
		|| path === '/api/users'
		|| path.startsWith('/api/users/')
		|| /^\/api\/community-scenes\/[^/]+\/comments(?:\/[^/]+)?$/.test(path);
}

/**
 * Account, profile, and comment routes. Returns `{ status, body }` or null
 * when `path` is not one of these routes. `sceneMeta(id)` returns a small
 * public scene card or null. `getScene(id)` returns the stored record or null.
 */
export async function handleAccountRequest({ method, path, url, body, getHeader, env, store, getScene, sceneMeta }) {
	if (!isAccountPath(path)) return null;
	const header = (name) => (getHeader ? (getHeader(name) || '') : '');

	if (method === 'GET' && path === '/api/auth/config') {
		return { status: 200, body: publicAuthConfig(env) };
	}

	if (method === 'POST' && path === '/api/auth/session') {
		if (!authConfigured(env)) return fail(501, 'Sign-in not configured');
		const credential = body?.credential;
		if (!credential || typeof credential !== 'string') return fail(400, 'Missing Google credential');
		try {
			const profile = await verifyGoogleIdToken(credential, {
				clientId: String(env.GOOGLE_CLIENT_ID).trim(),
				testUsers: testUsersFromEnv(env),
			});
			const user = await upsertUser(store, profile);
			const session = await issueSession(store, env, user.id);
			return { status: 200, body: { ok: true, token: session.token, expiresAt: session.expiresAt, user: selfUser(user) } };
		} catch (err) {
			return fail(err.status || 401, err.message || 'Sign-in failed');
		}
	}

	if (method === 'POST' && path === '/api/auth/logout') {
		await revokeToken(store, env, bearerToken(header('authorization')));
		return { status: 200, body: { ok: true } };
	}

	if (method === 'GET' && path === '/api/users/me') {
		const user = await userFromAuthorization(store, env, header);
		if (!user) return fail(401, 'Sign in required');
		return { status: 200, body: { user: selfUser(user) } };
	}

	if (method === 'PATCH' && path === '/api/users/me') {
		const user = await userFromAuthorization(store, env, header);
		if (!user) return fail(401, 'Sign in required');
		if (body?.displayName != null) {
			const name = sanitizeDisplayName(body.displayName);
			if (!name) return fail(400, 'Display name cannot be empty');
			user.displayName = name;
			user.displayNameEdited = true;
		}
		if (body?.bio != null) {
			if (String(body.bio).length > BIO_MAX * 4) return fail(413, 'Bio is too large');
			user.bio = sanitizeBio(body.bio);
		}
		user.updatedAt = new Date().toISOString();
		await store.put(userKey(user.id), user);
		return { status: 200, body: { ok: true, user: selfUser(user) } };
	}

	if (method === 'GET' && path === '/api/users') {
		const params = url ? new URL(url).searchParams : new URLSearchParams();
		const ids = sampleIds(await store.get(USERS_INDEX_KEY), params.get('sample') || 12);
		const users = [];
		for (const id of ids) {
			const user = await store.get(userKey(id));
			if (user) users.push(publicUser(user));
		}
		return { status: 200, body: { users } };
	}

	const userMatch = path.match(/^\/api\/users\/([^/]+)$/);
	if (userMatch && method === 'GET' && userMatch[1] !== 'me') {
		let id = userMatch[1];
		try { id = decodeURIComponent(id); } catch { /* keep */ }
		if (!/^[A-Za-z0-9_-]{1,64}$/.test(id)) return fail(404, 'User not found');
		const user = await store.get(userKey(id));
		if (!user) return fail(404, 'User not found');
		const sceneIds = (await store.get(userScenesKey(id))) || [];
		const uploads = [];
		for (const sceneId of sceneIds) {
			const meta = sceneMeta ? await sceneMeta(sceneId) : null;
			if (meta) uploads.push(meta);
		}
		return { status: 200, body: { user: publicUser(user), uploads } };
	}

	const commentOne = path.match(/^\/api\/community-scenes\/([^/]+)\/comments\/([^/]+)$/);
	const commentCol = path.match(/^\/api\/community-scenes\/([^/]+)\/comments$/);

	if (commentCol && method === 'GET') {
		const scene = await getScene(decodeURIComponent(commentCol[1]));
		if (!scene) return fail(404, 'Scene not found');
		const all = (await store.get(commentsKey(scene.id))) || [];
		const params = url ? new URL(url).searchParams : new URLSearchParams();
		const start = Math.max(0, Number(params.get('cursor')) || 0);
		const limit = Math.max(1, Math.min(50, Number(params.get('limit')) || COMMENT_PAGE));
		const slice = all.slice(start, start + limit);
		const next = start + slice.length < all.length ? String(start + slice.length) : null;
		return { status: 200, body: { comments: slice.map(publicComment), nextCursor: next } };
	}

	if (commentCol && method === 'POST') {
		const scene = await getScene(decodeURIComponent(commentCol[1]));
		if (!scene) return fail(404, 'Scene not found');
		const user = await userFromAuthorization(store, env, header);
		if (!user) return fail(401, 'Sign in to comment');
		if (!commentLimit(user.id)) return fail(429, 'Too many comments, try again in a minute');
		if (body?.text != null && String(body.text).length > COMMENT_MAX * 4) return fail(413, 'Comment is too large');
		const text = sanitizeComment(body?.text);
		if (!text) return fail(400, 'Comment cannot be empty');
		const comment = {
			id: randomId(9),
			sceneId: scene.id,
			userId: user.id,
			authorName: user.displayName || 'Google user',
			authorAvatar: user.avatarUrl || '',
			text,
			createdAt: new Date().toISOString(),
		};
		const all = (await store.get(commentsKey(scene.id))) || [];
		await store.put(commentsKey(scene.id), [comment, ...all].slice(0, 500));
		return { status: 201, body: { ok: true, comment: publicComment(comment) } };
	}

	if (commentOne && method === 'DELETE') {
		const scene = await getScene(decodeURIComponent(commentOne[1]));
		if (!scene) return fail(404, 'Scene not found');
		const { user, isOwner } = await sceneViewer(store, env, header, scene);
		const all = (await store.get(commentsKey(scene.id))) || [];
		let cid = commentOne[2];
		try { cid = decodeURIComponent(cid); } catch { /* keep */ }
		const comment = all.find((c) => c.id === cid);
		if (!comment) return fail(404, 'Comment not found');
		const author = !!(user && user.id === comment.userId);
		if (!author && !isOwner) return fail(403, 'You cannot delete this comment');
		await store.put(commentsKey(scene.id), all.filter((c) => c.id !== cid));
		return { status: 200, body: { ok: true } };
	}

	return fail(404, 'Not found');
}
