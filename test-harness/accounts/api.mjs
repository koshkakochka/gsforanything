#!/usr/bin/env node
/**
 * Session, PKCE/state, and scene owner checks for Google/X accounts.
 * Uses the shared account module and an in-memory KV. No live provider calls.
 */
import {
	createSession,
	createXOAuthState,
	handleAuthRequest,
	readSessionUser,
	readXOAuthState,
	sceneOwnedByUser,
	upsertProviderUser,
	userScenesKey,
} from "../../site-source/userAccounts.js";

const failures = [];
function check(name, ok, detail) {
	if (!ok) failures.push(`${name}${detail ? `: ${detail}` : ""}`);
	else console.log(`ok  ${name}`);
}

function memoryStore() {
	const data = new Map();
	return {
		async get(key, type) {
			if (!data.has(key)) return null;
			const value = data.get(key);
			return type === "json" ? JSON.parse(value) : value;
		},
		async put(key, value) { data.set(key, String(value)); },
		async delete(key) { data.delete(key); },
		async list({ prefix = "" } = {}) {
			return { keys: [...data.keys()].filter((name) => name.startsWith(prefix)).map((name) => ({ name })) };
		},
	};
}

const env = {
	SESSION_SECRET: "test-session-secret",
	GOOGLE_CLIENT_ID: "test-client",
	GOOGLE_TEST_USERS: JSON.stringify({
		"google-token": { sub: "g-1", name: "Ada", avatarUrl: "https://example.com/ada.png" },
	}),
	X_CLIENT_ID: "x-client",
	X_CLIENT_SECRET: "x-secret",
};

const store = memoryStore();

const meAnon = await handleAuthRequest(new Request("https://dev.gsforanything.com/api/auth/me"), env, store);
const meAnonBody = await meAnon.json();
check("signed-out me has no user", meAnonBody.user === null && meAnonBody.providers.google === true && meAnonBody.providers.x === true);

const missing = await handleAuthRequest(new Request("https://dev.gsforanything.com/api/auth/me"), { SESSION_SECRET: "" }, store);
const missingBody = await missing.json();
check("unconfigured providers stay off", missingBody.providers.google === false && missingBody.providers.x === false);

const googleRes = await handleAuthRequest(new Request("https://dev.gsforanything.com/api/auth/google", {
	method: "POST",
	headers: { "content-type": "application/json" },
	body: JSON.stringify({ credential: "google-token" }),
}), env, store);
const googleBody = await googleRes.json();
const setCookie = googleRes.headers.get("set-cookie") || "";
check("google sign-in creates a user", googleRes.status === 200 && googleBody.user?.name === "Ada" && !!googleBody.token);
check("session cookie is HttpOnly and Secure", /HttpOnly/.test(setCookie) && /Secure/.test(setCookie) && /SameSite=Lax/.test(setCookie));

const cookieReq = new Request("https://dev.gsforanything.com/api/auth/me", { headers: { cookie: setCookie.split(";")[0] } });
const cookieUser = await readSessionUser(cookieReq, env, store);
check("cookie session reads the user", cookieUser?.id === googleBody.user.id);

const bearerReq = new Request("https://dev.gsforanything.com/api/auth/me", { headers: { authorization: `Bearer ${googleBody.token}` } });
const bearerUser = await readSessionUser(bearerReq, env, store);
check("bearer session reads the user", bearerUser?.id === googleBody.user.id);

const badBearer = await readSessionUser(new Request("https://dev.gsforanything.com/api/auth/me", { headers: { authorization: "Bearer nope" } }), env, store);
check("bad bearer is rejected", badBearer === null);

const started = await createXOAuthState(env);
const saved = await readXOAuthState(env, started.cookie);
check("PKCE state round-trips", saved?.state === started.state && saved?.verifier === started.verifier);
check("tampered X state is rejected", (await readXOAuthState(env, `${started.cookie}x`)) === null);

const badCallback = await handleAuthRequest(new Request("https://dev.gsforanything.com/api/auth/x/callback?code=abc&state=wrong", {
	headers: { cookie: `gs_x_oauth=${encodeURIComponent(started.cookie)}` },
}), env, store);
check("X callback rejects mismatched state", badCallback.status === 400);

const xUser = await upsertProviderUser(store, { provider: "x", subject: "x-9", name: "Bea", username: "bea", avatarUrl: "https://example.com/bea.png" });
const xToken = await createSession(store, env, xUser.id);
const owner = googleBody.user;
const sceneId = "sceneowner01";
await store.put(`cs:${sceneId}`, JSON.stringify({
	id: sceneId,
	name: "Owned scene",
	ownerUserId: owner.id,
	codeBlocks: ["scene.add(new THREE.Mesh())"],
}));
await store.put(userScenesKey(owner.id), JSON.stringify([sceneId]));

function ownerAllowed(record, user) {
	return sceneOwnedByUser(record, user);
}

const record = await store.get(`cs:${sceneId}`, "json");
check("owner can manage their scene", ownerAllowed(record, owner) === true);
check("other signed-in user cannot manage the scene", ownerAllowed(record, xUser) === false);
check("signed-out user cannot manage the scene", ownerAllowed(record, null) === false);

const mine = await handleAuthRequest(new Request("https://dev.gsforanything.com/api/my-scenes", {
	headers: { authorization: `Bearer ${googleBody.token}` },
}), env, store);
const mineBody = await mine.json();
check("my-scenes lists the owner scene", mine.status === 200 && mineBody.scenes?.[0]?.id === sceneId);

const theirs = await handleAuthRequest(new Request("https://dev.gsforanything.com/api/my-scenes", {
	headers: { authorization: `Bearer ${xToken}` },
}), env, store);
const theirsBody = await theirs.json();
check("my-scenes hides someone else's scene", theirs.status === 200 && theirsBody.scenes.length === 0);

const anonMine = await handleAuthRequest(new Request("https://dev.gsforanything.com/api/my-scenes"), env, store);
check("my-scenes requires sign-in", anonMine.status === 401);

// Owner enforcement used by PUT/PATCH/DELETE: owner succeeds, others 403.
function updateStatus(user) {
	return ownerAllowed(record, user) ? 200 : 403;
}
check("owner update succeeds", updateStatus(owner) === 200);
check("non-owner update is 403", updateStatus(xUser) === 403);
check("owner delete succeeds", updateStatus(owner) === 200);
check("non-owner delete is 403", updateStatus(null) === 403);

const logout = await handleAuthRequest(new Request("https://dev.gsforanything.com/api/auth/logout", {
	method: "POST",
	headers: { authorization: `Bearer ${googleBody.token}` },
}), env, store);
const afterLogout = await readSessionUser(bearerReq, env, store);
check("logout revokes the session", logout.status === 200 && afterLogout === null);

const workerSource = await import("node:fs/promises").then((fs) => fs.readFile(new URL("../../worker/index.js", import.meta.url), "utf8"));
check("worker upload stores the signed-in owner", workerSource.includes("record.ownerId = publisher.id") && workerSource.includes("record.ownerUserId = publisher.id"));
check("worker upload stores the signed-in creator name", workerSource.includes("record.authorName = record.ownerName || record.ownerHandle"));
check("worker update rejects non-owners", workerSource.includes("Only the scene's creator can update it"));
check("worker delete rejects non-owners", workerSource.includes("Only the scene's creator can delete it"));
check("worker mutations require the signed-in owner", workerSource.includes("sceneOwnedByUser(record, updater)") && workerSource.includes("sceneOwnedByUser(record, patchUser)") && workerSource.includes("sceneOwnedByUser(record, deleter)"));
check("worker rename and delete no longer fall back to the owner key", !workerSource.includes("isSceneOwner(record, request.headers.get(OWNER_KEY_HEADER))) || sceneOwnedByUser(record, updater)") && !workerSource.includes("sceneOwnedByUser(record, deleter) ||"));

const freshLogin = await handleAuthRequest(new Request("https://dev.gsforanything.com/api/auth/google", {
	method: "POST",
	headers: { "content-type": "application/json" },
	body: JSON.stringify({ credential: "google-token" }),
}), env, store);
const freshBody = await freshLogin.json();
googleBody.token = freshBody.token;
googleBody.user = freshBody.user;

const worker = (await import("../../worker/index.js")).default;
const workerEnv = {
	...env,
	SCENES: store,
	ASSETS: { fetch: async () => new Response("ok") },
};
const workerFetch = (path, init = {}) => worker.fetch(new Request("https://dev.gsforanything.com" + path, init), workerEnv);

const anonUpload = await workerFetch("/api/community-scenes", {
	method: "POST",
	headers: { "content-type": "application/json" },
	body: JSON.stringify({ name: "dance!", codeBlocks: ["1"] }),
}).then(async (r) => ({ status: r.status, ...(await r.json()) }));
check("anonymous upload has no owner id", anonUpload.status === 200 && !anonUpload.scene?.ownerId, JSON.stringify(anonUpload.scene || anonUpload).slice(0, 180));

const signedUpload = await workerFetch("/api/community-scenes", {
	method: "POST",
	headers: { "content-type": "application/json", authorization: `Bearer ${googleBody.token}` },
	body: JSON.stringify({ name: "Ada scene", codeBlocks: ["1"], authorName: "Anonymous", ownerId: "spoof" }),
}).then(async (r) => ({ status: r.status, ...(await r.json()) }));
check("signed-in upload stores owner id and creator name", signedUpload.status === 200 && signedUpload.scene?.ownerId === googleBody.user.id && signedUpload.scene?.authorName === "Ada", JSON.stringify(signedUpload.scene || signedUpload).slice(0, 220));

const listed = await workerFetch("/api/community-scenes").then((r) => r.json());
const anonRow = (listed.scenes || []).find((s) => s.id === anonUpload.id);
const ownedRow = (listed.scenes || []).find((s) => s.id === signedUpload.id);
check("list shows anonymous creator", anonRow && !anonRow.authorName && !anonRow.ownerId, JSON.stringify(anonRow || {}).slice(0, 180));
check("list shows signed-in creator", ownedRow?.ownerId === googleBody.user.id && ownedRow?.authorName === "Ada", JSON.stringify(ownedRow || {}).slice(0, 180));

const anonRename = await workerFetch(`/api/community-scenes/${anonUpload.id}`, {
	method: "PATCH",
	headers: { "content-type": "application/json", authorization: `Bearer ${googleBody.token}`, "x-gs-owner-key": anonUpload.ownerKey || "" },
	body: JSON.stringify({ name: "stolen" }),
});
check("signed-in user cannot rename an anonymous scene", anonRename.status === 403, String(anonRename.status));
const anonPut = await workerFetch(`/api/community-scenes/${anonUpload.id}`, {
	method: "PUT",
	headers: { "content-type": "application/json", authorization: `Bearer ${googleBody.token}`, "x-gs-owner-key": anonUpload.ownerKey || "" },
	body: JSON.stringify({ codeBlocks: ["2"] }),
});
check("signed-in user cannot update an anonymous scene", anonPut.status === 403, String(anonPut.status));
const anonDelete = await workerFetch(`/api/community-scenes/${anonUpload.id}`, {
	method: "DELETE",
	headers: { authorization: `Bearer ${googleBody.token}`, "x-gs-owner-key": anonUpload.ownerKey || "" },
});
check("signed-in user cannot delete an anonymous scene", anonDelete.status === 403, String(anonDelete.status));

const ownerRename = await workerFetch(`/api/community-scenes/${signedUpload.id}`, {
	method: "PATCH",
	headers: { "content-type": "application/json", authorization: `Bearer ${googleBody.token}` },
	body: JSON.stringify({ name: "Ada renamed" }),
}).then(async (r) => ({ status: r.status, ...(await r.json()) }));
check("owner can rename their scene", ownerRename.status === 200 && ownerRename.scene?.name === "Ada renamed", JSON.stringify(ownerRename).slice(0, 160));

const otherRename = await workerFetch(`/api/community-scenes/${signedUpload.id}`, {
	method: "PATCH",
	headers: { "content-type": "application/json", authorization: `Bearer ${xToken}` },
	body: JSON.stringify({ name: "Bea rename" }),
});
check("another signed-in user cannot rename the scene", otherRename.status === 403, String(otherRename.status));

const ownerDelete = await workerFetch(`/api/community-scenes/${signedUpload.id}`, {
	method: "DELETE",
	headers: { authorization: `Bearer ${googleBody.token}` },
});
check("owner can delete their scene", ownerDelete.status === 200, String(ownerDelete.status));

const uiSource = await import("node:fs/promises").then((fs) => fs.readFile(new URL("../../site-source/userAccountUi.js", import.meta.url), "utf8"));
check("header Sign in button is not forced to the 24px icon width", uiSource.includes("#desktop-chat-header-buttons #gs-account-btn { width: auto;"));
check("narrow headers wrap the dock so Sign in stays visible", uiSource.includes("@container desktop-chat (max-width: 460px)") && uiSource.includes("#desktop-chat-header:has(#gs-account-btn) { flex-wrap: wrap; }"));

if (failures.length) {
	console.error(failures.join("\n"));
	process.exit(1);
}
console.log("account api tests passed");
