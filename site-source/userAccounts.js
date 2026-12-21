/**
 * Google and X accounts for GS. Shared by the Cloudflare Worker.
 * Sessions are HMAC-signed and stored in KV so logout can revoke them.
 * The browser sends the session as an HttpOnly cookie, or as a Bearer token.
 */

export const SESSION_COOKIE = "gs_session";
export const X_OAUTH_COOKIE = "gs_x_oauth";
export const SESSION_TTL_SEC = 30 * 24 * 60 * 60;
export const X_OAUTH_TTL_SEC = 10 * 60;
export const TEST_GOOGLE_CLIENT_ID = "test-client";

const GOOGLE_ISS = new Set(["https://accounts.google.com", "accounts.google.com"]);

export function userKey(id) { return `user:${id}`; }
export function sessionKey(jti) { return `sess:${jti}`; }
export function providerKey(provider, subject) { return `provider:${provider}:${subject}`; }
export function userScenesKey(id) { return `user-scenes:${id}`; }

export function googleConfigured(env) {
	return !!(String(env?.GOOGLE_CLIENT_ID || "").trim() && String(env?.SESSION_SECRET || "").trim());
}

export function xConfigured(env) {
	return !!(String(env?.X_CLIENT_ID || "").trim() && String(env?.SESSION_SECRET || "").trim());
}

export function publicProviders(env) {
	return {
		google: googleConfigured(env),
		x: xConfigured(env),
		googleClientId: googleConfigured(env) ? String(env.GOOGLE_CLIENT_ID).trim() : "",
	};
}

function b64urlFromBytes(bytes) {
	let bin = "";
	const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
	for (let i = 0; i < arr.length; i++) bin += String.fromCharCode(arr[i]);
	return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function b64urlToBytes(value) {
	const pad = value.length % 4 === 0 ? "" : "=".repeat(4 - (value.length % 4));
	const bin = atob(String(value).replace(/-/g, "+").replace(/_/g, "/") + pad);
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

async function hmacSign(secret, value) {
	const key = await crypto.subtle.importKey(
		"raw",
		new TextEncoder().encode(secret),
		{ name: "HMAC", hash: "SHA-256" },
		false,
		["sign"],
	);
	const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(value));
	return b64urlFromBytes(new Uint8Array(sig));
}

export async function signValue(secret, value) {
	return `${value}.${await hmacSign(secret, value)}`;
}

export async function verifySignedValue(secret, signed) {
	const raw = String(signed || "");
	const dot = raw.lastIndexOf(".");
	if (dot < 1) return null;
	const value = raw.slice(0, dot);
	const sig = raw.slice(dot + 1);
	const expect = await hmacSign(secret, value);
	return timingSafeEqual(sig, expect) ? value : null;
}

export function parseCookies(header) {
	const out = {};
	for (const part of String(header || "").split(";")) {
		const idx = part.indexOf("=");
		if (idx < 1) continue;
		const key = part.slice(0, idx).trim();
		const value = part.slice(idx + 1).trim();
		if (key) out[key] = decodeURIComponent(value);
	}
	return out;
}

export function cookieHeader(name, value, { maxAge, secure, httpOnly = true } = {}) {
	const parts = [`${name}=${encodeURIComponent(value)}`, "Path=/", "SameSite=Lax"];
	if (httpOnly) parts.push("HttpOnly");
	if (secure) parts.push("Secure");
	if (maxAge != null) parts.push(`Max-Age=${maxAge}`);
	return parts.join("; ");
}

function requestIsSecure(request) {
	try { return new URL(request.url).protocol === "https:"; } catch { return false; }
}

export function readSessionToken(request) {
	const auth = request.headers.get("authorization") || "";
	if (/^bearer\s+/i.test(auth)) return auth.replace(/^bearer\s+/i, "").trim();
	const headerToken = request.headers.get("x-gs-session-token");
	if (headerToken) return headerToken.trim();
	return parseCookies(request.headers.get("cookie"))[SESSION_COOKIE] || "";
}

export function publicUser(user) {
	if (!user) return null;
	return {
		id: user.id,
		name: user.name || "",
		username: user.username || "",
		handle: user.username || "",
		avatarUrl: user.avatarUrl || "",
		provider: user.provider || "",
		providers: user.providers || {},
		createdAt: user.createdAt || "",
	};
}

export async function readSessionUser(request, env, store) {
	const secret = String(env?.SESSION_SECRET || "").trim();
	if (!secret || !store) return null;
	const token = readSessionToken(request);
	const jti = await verifySignedValue(secret, token);
	if (!jti) return null;
	const session = await store.get(sessionKey(jti), "json");
	if (!session || !session.userId || (session.exp && session.exp < Date.now())) return null;
	const user = await store.get(userKey(session.userId), "json");
	return user || null;
}

export async function createSession(store, env, userId) {
	const secret = String(env.SESSION_SECRET).trim();
	const jti = randomId(18);
	const exp = Date.now() + SESSION_TTL_SEC * 1000;
	await store.put(sessionKey(jti), JSON.stringify({ userId, exp }));
	return signValue(secret, jti);
}

export async function destroySession(request, env, store) {
	const secret = String(env?.SESSION_SECRET || "").trim();
	const token = readSessionToken(request);
	if (!secret || !token || !store) return;
	const jti = await verifySignedValue(secret, token);
	if (jti) await store.delete(sessionKey(jti));
}

function cleanName(value, fallback) {
	const text = String(value || "").replace(/\s+/g, " ").trim().slice(0, 80);
	return text || fallback;
}

function cleanHandle(value) {
	return String(value || "").replace(/[^A-Za-z0-9_]/g, "").slice(0, 40);
}

function cleanAvatar(url) {
	const text = String(url || "").trim();
	if (!/^https:\/\//i.test(text)) return "";
	return text.slice(0, 500);
}

export async function upsertProviderUser(store, profile) {
	const provider = profile.provider;
	const subject = String(profile.subject || "");
	if (!provider || !subject) throw Object.assign(new Error("Invalid account"), { status: 401 });
	const existingId = await store.get(providerKey(provider, subject));
	const now = new Date().toISOString();
	let user = existingId ? await store.get(userKey(existingId), "json") : null;
	if (!user) {
		user = {
			id: randomId(12),
			name: cleanName(profile.name, "GS user"),
			username: cleanHandle(profile.username),
			avatarUrl: cleanAvatar(profile.avatarUrl),
			provider,
			providers: { [provider]: subject },
			createdAt: now,
		};
	} else {
		user.name = cleanName(profile.name, user.name || "GS user");
		user.username = cleanHandle(profile.username) || user.username || "";
		user.avatarUrl = cleanAvatar(profile.avatarUrl) || user.avatarUrl || "";
		user.provider = user.provider || provider;
		user.providers = { ...(user.providers || {}), [provider]: subject };
	}
	await store.put(userKey(user.id), JSON.stringify(user));
	await store.put(providerKey(provider, subject), user.id);
	return user;
}

export async function listUserScenes(store, userId) {
	const ids = (await store.get(userScenesKey(userId), "json")) || [];
	return Array.isArray(ids) ? ids.filter((id) => typeof id === "string") : [];
}

export async function rememberUserScene(store, userId, sceneId) {
	if (!userId || !sceneId) return;
	const ids = await listUserScenes(store, userId);
	if (!ids.includes(sceneId)) ids.unshift(sceneId);
	await store.put(userScenesKey(userId), JSON.stringify(ids.slice(0, 500)));
}

export async function forgetUserScene(store, userId, sceneId) {
	if (!userId || !sceneId) return;
	const ids = (await listUserScenes(store, userId)).filter((id) => id !== sceneId);
	await store.put(userScenesKey(userId), JSON.stringify(ids));
}

export function sceneOwnerId(record) {
	return String(record?.ownerId || record?.ownerUserId || "").trim();
}

export function sceneOwnedByUser(record, user) {
	const ownerId = sceneOwnerId(record);
	return !!(ownerId && user && user.id && ownerId === user.id);
}

let jwksCache = { exp: 0, keys: [] };

async function googleCerts(fetchImpl) {
	const now = Date.now();
	if (jwksCache.keys.length && jwksCache.exp > now) return jwksCache.keys;
	const res = await fetchImpl("https://www.googleapis.com/oauth2/v3/certs");
	if (!res.ok) throw Object.assign(new Error("Could not reach Google to verify sign-in"), { status: 502 });
	const data = await res.json();
	jwksCache = { exp: now + 60 * 60 * 1000, keys: Array.isArray(data.keys) ? data.keys : [] };
	return jwksCache.keys;
}

function decodeJwtPart(part) {
	return JSON.parse(new TextDecoder().decode(b64urlToBytes(part)));
}

export async function verifyGoogleIdToken(idToken, env, fetchImpl = fetch) {
	const clientId = String(env?.GOOGLE_CLIENT_ID || "").trim();
	if (!clientId) throw Object.assign(new Error("Google sign-in is not configured"), { status: 503 });
	if (clientId === TEST_GOOGLE_CLIENT_ID) {
		const users = typeof env.GOOGLE_TEST_USERS === "string" ? JSON.parse(env.GOOGLE_TEST_USERS) : env.GOOGLE_TEST_USERS;
		const profile = users && users[idToken];
		if (!profile) throw Object.assign(new Error("Invalid Google sign-in"), { status: 401 });
		return {
			provider: "google",
			subject: String(profile.sub),
			name: profile.name,
			username: profile.username || "",
			avatarUrl: profile.avatarUrl || "",
		};
	}
	const parts = String(idToken || "").split(".");
	if (parts.length !== 3) throw Object.assign(new Error("Invalid Google sign-in"), { status: 401 });
	const header = decodeJwtPart(parts[0]);
	const payload = decodeJwtPart(parts[1]);
	const keys = await googleCerts(fetchImpl);
	const jwk = keys.find((key) => key.kid === header.kid);
	if (!jwk) throw Object.assign(new Error("Invalid Google sign-in"), { status: 401 });
	const key = await crypto.subtle.importKey("jwk", jwk, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["verify"]);
	const ok = await crypto.subtle.verify(
		"RSASSA-PKCS1-v1_5",
		key,
		b64urlToBytes(parts[2]),
		new TextEncoder().encode(`${parts[0]}.${parts[1]}`),
	);
	if (!ok) throw Object.assign(new Error("Invalid Google sign-in"), { status: 401 });
	if (!GOOGLE_ISS.has(payload.iss)) throw Object.assign(new Error("Invalid Google sign-in"), { status: 401 });
	if (payload.aud !== clientId) throw Object.assign(new Error("Invalid Google sign-in"), { status: 401 });
	if (!payload.exp || payload.exp * 1000 < Date.now()) throw Object.assign(new Error("Google sign-in expired"), { status: 401 });
	return {
		provider: "google",
		subject: String(payload.sub || ""),
		name: payload.name || payload.email || "GS user",
		username: "",
		avatarUrl: payload.picture || "",
	};
}

export async function pkceChallenge(verifier) {
	const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier));
	return b64urlFromBytes(new Uint8Array(digest));
}

export async function createXOAuthState(env) {
	const secret = String(env.SESSION_SECRET).trim();
	const state = randomId(16);
	const verifier = randomId(32);
	const payload = b64urlFromBytes(new TextEncoder().encode(JSON.stringify({
		state,
		verifier,
		exp: Date.now() + X_OAUTH_TTL_SEC * 1000,
	})));
	return { state, verifier, cookie: await signValue(secret, payload), challenge: await pkceChallenge(verifier) };
}

export async function readXOAuthState(env, cookieValue) {
	const secret = String(env?.SESSION_SECRET || "").trim();
	const payload = await verifySignedValue(secret, cookieValue);
	if (!payload) return null;
	try {
		const data = JSON.parse(new TextDecoder().decode(b64urlToBytes(payload)));
		if (!data?.state || !data?.verifier || data.exp < Date.now()) return null;
		return data;
	} catch {
		return null;
	}
}

export function xAuthorizeUrl({ clientId, redirectUri, state, challenge }) {
	const url = new URL("https://x.com/i/oauth2/authorize");
	url.searchParams.set("response_type", "code");
	url.searchParams.set("client_id", clientId);
	url.searchParams.set("redirect_uri", redirectUri);
	url.searchParams.set("scope", "users.read tweet.read");
	url.searchParams.set("state", state);
	url.searchParams.set("code_challenge", challenge);
	url.searchParams.set("code_challenge_method", "S256");
	return url.toString();
}

export async function exchangeXCode({ code, verifier, redirectUri, env, fetchImpl = fetch }) {
	const clientId = String(env.X_CLIENT_ID || "").trim();
	const secret = String(env.X_CLIENT_SECRET || "").trim();
	const body = new URLSearchParams({
		grant_type: "authorization_code",
		code,
		redirect_uri: redirectUri,
		code_verifier: verifier,
		client_id: clientId,
	});
	const headers = { "content-type": "application/x-www-form-urlencoded" };
	if (secret) headers.authorization = `Basic ${btoa(`${clientId}:${secret}`)}`;
	const tokenRes = await fetchImpl("https://api.x.com/2/oauth2/token", { method: "POST", headers, body });
	const tokenData = await tokenRes.json().catch(() => ({}));
	if (!tokenRes.ok || !tokenData.access_token) {
		throw Object.assign(new Error(tokenData.error_description || "X sign-in failed"), { status: 401 });
	}
	const meRes = await fetchImpl("https://api.x.com/2/users/me?user.fields=profile_image_url,name,username", {
		headers: { authorization: `Bearer ${tokenData.access_token}` },
	});
	const me = await meRes.json().catch(() => ({}));
	if (!meRes.ok || !me?.data?.id) throw Object.assign(new Error("Could not read the X profile"), { status: 401 });
	return {
		provider: "x",
		subject: String(me.data.id),
		name: me.data.name || me.data.username || "GS user",
		username: me.data.username || "",
		avatarUrl: me.data.profile_image_url || "",
	};
}

function jsonResponse(data, status = 200, headers = {}) {
	return new Response(JSON.stringify(data), {
		status,
		headers: { "content-type": "application/json; charset=utf-8", ...headers },
	});
}

function sessionCookie(request, token) {
	return cookieHeader(SESSION_COOKIE, token, { maxAge: SESSION_TTL_SEC, secure: requestIsSecure(request) });
}

export async function handleAuthRequest(request, env, store, fetchImpl = fetch) {
	const url = new URL(request.url);
	const path = url.pathname.replace(/\/+$/, "") || "/";
	const method = request.method.toUpperCase();
	if (!path.startsWith("/api/auth/") && path !== "/api/my-scenes") return null;

	if (method === "GET" && path === "/api/auth/me") {
		const user = await readSessionUser(request, env, store);
		const providers = publicProviders(env);
		return jsonResponse({
			user: publicUser(user),
			providers: { google: providers.google, x: providers.x },
			googleClientId: providers.googleClientId,
		});
	}

	if (method === "POST" && path === "/api/auth/logout") {
		await destroySession(request, env, store);
		return jsonResponse({ ok: true }, 200, {
			"set-cookie": cookieHeader(SESSION_COOKIE, "", { maxAge: 0, secure: requestIsSecure(request) }),
		});
	}

	if (method === "POST" && path === "/api/auth/google") {
		if (!googleConfigured(env)) return jsonResponse({ error: "Google sign-in is not configured" }, 503);
		const body = await request.json().catch(() => null);
		const credential = body && (body.credential || body.idToken);
		if (!credential) return jsonResponse({ error: "Missing Google credential" }, 400);
		try {
			const profile = await verifyGoogleIdToken(String(credential), env, fetchImpl);
			const user = await upsertProviderUser(store, profile);
			const token = await createSession(store, env, user.id);
			return jsonResponse({ user: publicUser(user), token }, 200, { "set-cookie": sessionCookie(request, token) });
		} catch (err) {
			return jsonResponse({ error: err.message || "Google sign-in failed" }, err.status || 401);
		}
	}

	if (method === "GET" && path === "/api/auth/x/start") {
		if (!xConfigured(env)) return jsonResponse({ error: "X sign-in is not configured" }, 503);
		const started = await createXOAuthState(env);
		const redirectUri = `${url.origin}/api/auth/x/callback`;
		const location = xAuthorizeUrl({
			clientId: String(env.X_CLIENT_ID).trim(),
			redirectUri,
			state: started.state,
			challenge: started.challenge,
		});
		return new Response(null, {
			status: 302,
			headers: {
				location,
				"set-cookie": cookieHeader(X_OAUTH_COOKIE, started.cookie, { maxAge: X_OAUTH_TTL_SEC, secure: requestIsSecure(request) }),
			},
		});
	}

	if (method === "GET" && path === "/api/auth/x/callback") {
		if (!xConfigured(env)) return jsonResponse({ error: "X sign-in is not configured" }, 503);
		const code = url.searchParams.get("code") || "";
		const state = url.searchParams.get("state") || "";
		const saved = await readXOAuthState(env, parseCookies(request.headers.get("cookie"))[X_OAUTH_COOKIE]);
		if (!code || !saved || saved.state !== state) {
			return jsonResponse({ error: "X sign-in state did not match" }, 400);
		}
		try {
			const profile = await exchangeXCode({
				code,
				verifier: saved.verifier,
				redirectUri: `${url.origin}/api/auth/x/callback`,
				env,
				fetchImpl,
			});
			const user = await upsertProviderUser(store, profile);
			const token = await createSession(store, env, user.id);
			const headers = new Headers({ location: "/" });
			headers.append("set-cookie", sessionCookie(request, token));
			headers.append("set-cookie", cookieHeader(X_OAUTH_COOKIE, "", { maxAge: 0, secure: requestIsSecure(request) }));
			return new Response(null, { status: 302, headers });
		} catch (err) {
			return jsonResponse({ error: err.message || "X sign-in failed" }, err.status || 401);
		}
	}

	if (method === "GET" && path === "/api/my-scenes") {
		const user = await readSessionUser(request, env, store);
		if (!user) return jsonResponse({ error: "Sign in to see your scenes" }, 401);
		const ids = await listUserScenes(store, user.id);
		const scenes = [];
		for (const id of ids) {
			const record = await store.get(`cs:${id}`, "json");
			if (!record || !sceneOwnedByUser(record, user)) continue;
			scenes.push({
				id,
				name: record.name || "Untitled",
				updatedAt: record.updatedAt || record.uploadedAt || null,
				viewUrl: `${url.origin}/s/${id}`,
				editorUrl: `${url.origin}/e/${id}`,
			});
		}
		return jsonResponse({ scenes });
	}

	return jsonResponse({ error: "Not found" }, 404);
}
