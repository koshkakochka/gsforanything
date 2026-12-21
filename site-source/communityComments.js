// Community comments and 2D preview backfill.
//
// Shared by the Cloudflare Worker (KV, key scene:<id>:comments) and the
// Vercel server (a JSON blob). The same key the Google-accounts design uses,
// so a later sign-in can set userId on new comments without a new store.
// Clients cannot set userId. Display names are plain text, remembered in
// the browser (localStorage), and escaped when drawn.
//
//   GET    /api/community/:id/comments
//   POST   /api/community/:id/comments
//   DELETE /api/community/:id/comments/:commentId   scene owner key only
//   PUT    /api/community/:id/thumbnail             owner, or a 2D backfill

import { createRateLimiter } from './sceneDescription.js';
import { parseThumbnailPayload } from './sceneThumbnail.js';

export const COMMENT_MAX = 1000;
export const COMMENT_RAW_MAX = 4000;
export const DISPLAY_NAME_MAX = 40;
export const COMMENTS_KEPT = 200;
export const COMMENTS_PAGE = 100;
export const commentsKey = (id) => `scene:${id}:comments`;
export const COMMENT_NAME_STORAGE_KEY = 'gs.communityDisplayName';

const SCENE_ID_RE = /^[A-Za-z0-9_-]{8,40}$/;

const burstLimit = createRateLimiter({ windowMs: 12_000, max: 1 });
const windowLimit = createRateLimiter({ windowMs: 10 * 60_000, max: 6 });
const hourLimit = createRateLimiter({ windowMs: 60 * 60_000, max: 20 });
const thumbLimit = createRateLimiter({ windowMs: 10 * 60_000, max: 12 });

const recentText = new Map();

function stripControls(s) {
	return String(s ?? '').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
}

function stripTags(s) {
	return s
		.replace(/<script[\s\S]*?<\/script>/gi, '')
		.replace(/<style[\s\S]*?<\/style>/gi, '')
		.replace(/<[^>]*>/g, '');
}

export function sanitizeDisplayName(input) {
	const cleaned = stripTags(stripControls(input)).replace(/\s+/g, ' ').trim();
	if (!cleaned) return '';
	if (/https?:|www\./i.test(cleaned)) return '';
	return cleaned.slice(0, DISPLAY_NAME_MAX);
}

export function sanitizeCommentText(input) {
	let s = stripTags(stripControls(input)).trim();
	if (s.length > COMMENT_MAX) s = s.slice(0, COMMENT_MAX);
	return s;
}

export function storedSceneMode(record) {
	const mode = record && record.sceneMode;
	return mode === '2d' || mode === '2.5d' || mode === '3d' ? mode : '';
}

/** What the gallery badge should say. Missing mode is inferred from the code. */
export function effectiveSceneMode(record) {
	const stored = storedSceneMode(record);
	if (stored) return stored;
	const blocks = record && Array.isArray(record.codeBlocks) ? record.codeBlocks : [];
	const code = blocks.map((b) => String(b || '')).join('\n');
	if (/gs\s*\[\s*['"]2\.5d['"]\s*\]/.test(code)) return '2.5d';
	if (/gs\s*\[\s*['"]2d['"]\s*\]/.test(code)) return '2d';
	return '3d';
}

/** Optional `limit`/`offset` on the community list. No limit returns every scene. */
export function pageCommunityList(scenes, query) {
	const list = Array.isArray(scenes) ? scenes : [];
	const q = query || {};
	if (q.limit == null || q.limit === '') return { scenes: list };
	const total = list.length;
	const offset = Math.max(0, Number.parseInt(q.offset, 10) || 0);
	let limit = Number.parseInt(q.limit, 10);
	if (!Number.isFinite(limit) || limit < 1) limit = 8;
	limit = Math.min(24, limit);
	const slice = list.slice(offset, offset + limit);
	const next = offset + slice.length < total ? offset + slice.length : null;
	return { scenes: slice, total, offset, nextOffset: next };
}

export function listIdentityFields(item) {
	const out = {};
	const mode = storedSceneMode(item);
	if (mode) out.sceneMode = mode;
	const author = typeof item?.authorName === 'string' ? sanitizeDisplayName(item.authorName) : '';
	if (author) out.authorName = author;
	const ownerId = String(item?.ownerId || item?.ownerUserId || '').trim();
	if (ownerId) out.ownerId = ownerId;
	const ownerName = sanitizeDisplayName(item?.ownerName || '');
	if (ownerName) out.ownerName = ownerName;
	return out;
}

/** Keep a short author name and a real scene mode; drop anything else. */
export function stampSceneIdentity(record) {
	if (!record || typeof record !== 'object') return record;
	const author = sanitizeDisplayName(record.authorName);
	if (author) record.authorName = author;
	else delete record.authorName;
	const mode = storedSceneMode(record);
	if (mode) record.sceneMode = mode;
	else delete record.sceneMode;
	return record;
}

export function publicComment(c) {
	const createdAt = typeof c?.createdAt === 'string' ? c.createdAt : null;
	const timestamp = Number.isFinite(Number(c?.timestamp)) ? Number(c.timestamp) : (createdAt ? Date.parse(createdAt) : null);
	return {
		id: c.id,
		sceneId: c.sceneId,
		displayName: sanitizeDisplayName(c.displayName) || 'Anonymous',
		text: sanitizeCommentText(c.text),
		createdAt,
		timestamp: Number.isFinite(timestamp) ? timestamp : null,
		userId: typeof c?.userId === 'string' && c.userId ? c.userId : null,
	};
}

function newId() {
	const buf = new Uint8Array(9);
	crypto.getRandomValues(buf);
	let bin = '';
	for (let i = 0; i < buf.length; i++) bin += String.fromCharCode(buf[i]);
	return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function decodeId(raw) {
	try { return decodeURIComponent(String(raw || '')); } catch { return ''; }
}

function fail(status, error) {
	return { status, body: { error } };
}

function urlCount(text) {
	const m = String(text).match(/https?:\/\/|www\./gi);
	return m ? m.length : 0;
}

function looksLikeSpam(text) {
	if (urlCount(text) > 2) return 'Too many links';
	const compact = text.replace(/\s+/g, '');
	if (compact.length >= 12 && /^(.)\1{11,}$/.test(compact)) return 'That comment was blocked';
	if (/(.)\1{29,}/.test(text)) return 'That comment was blocked';
	return '';
}

function rememberText(ip, sceneId, text) {
	const key = `${ip}|${sceneId}|${text}`;
	const now = Date.now();
	const prev = recentText.get(key) || 0;
	recentText.set(key, now);
	if (recentText.size > 4000) {
		for (const [k, t] of recentText) {
			if (now - t > 10 * 60_000) recentText.delete(k);
		}
	}
	return now - prev < 10 * 60_000 && prev > 0;
}

function allowComment(ip) {
	if (!burstLimit(ip)) return 'Please wait a few seconds before commenting again';
	if (!windowLimit(ip)) return 'Too many comments, try again in a few minutes';
	if (!hourLimit(ip)) return 'Too many comments, try again later';
	return '';
}

/**
 * @param {object} ctx
 * @param {string} ctx.method
 * @param {string} ctx.path
 * @param {object|null} ctx.body
 * @param {string} ctx.ip
 * @param {string} ctx.ownerKey
 * @param {(id: string) => Promise<object|null>} ctx.getScene
 * @param {(record: object, key: string) => Promise<boolean>} ctx.isOwner
 * @param {(id: string) => Promise<object[]>} ctx.loadComments
 * @param {(id: string, list: object[]) => Promise<void>} ctx.saveComments
 * @param {(id: string, record: object) => Promise<{hasThumbnail: boolean, mode: string}>} ctx.thumbState
 * @param {(id: string, record: object, parsed: {bytes: Uint8Array, contentType: string}, mode: string) => Promise<{thumbUrl: string, thumbRev: number}>} ctx.saveThumbnail
 * @returns {Promise<{status: number, body: object}|null>}
 */
export async function handleCommunityExtras(ctx) {
	const path = ctx.path || '';
	const method = String(ctx.method || '').toUpperCase();
	const commentOne = path.match(/^\/api\/community\/([^/]+)\/comments\/([^/]+)$/);
	const commentCol = path.match(/^\/api\/community\/([^/]+)\/comments$/);
	const thumb = path.match(/^\/api\/community\/([^/]+)\/thumbnail$/);
	if (!commentOne && !commentCol && !thumb) return null;

	const sceneId = decodeId((commentOne || commentCol || thumb)[1]);
	if (!SCENE_ID_RE.test(sceneId)) return fail(404, 'Scene not found');
	const record = await ctx.getScene(sceneId);
	if (!record) return fail(404, 'Scene not found');
	record.id = record.id || sceneId;

	if (thumb && method === 'PUT') return putThumbnail(ctx, record);
	if (commentCol && method === 'GET') return getComments(ctx, record);
	if (commentCol && method === 'POST') return postComment(ctx, record);
	if (commentOne && method === 'DELETE') return deleteComment(ctx, record, decodeId(commentOne[2]));
	if (thumb || commentCol || commentOne) return fail(405, 'Method not allowed');
	return null;
}

async function getComments(ctx, record) {
	const all = (await ctx.loadComments(record.id)) || [];
	const list = Array.isArray(all) ? all : [];
	return {
		status: 200,
		body: {
			comments: list.slice(0, COMMENTS_PAGE).map(publicComment),
			count: list.length,
		},
	};
}

async function postComment(ctx, record) {
	const body = ctx.body;
	if (body == null || typeof body !== 'object') return fail(400, 'Invalid JSON');
	if (body.website || body.url || body.company) return fail(400, 'Could not post that comment');
	if (body.text != null && String(body.text).length > COMMENT_RAW_MAX) return fail(413, 'Comment is too large');
	if (body.displayName != null && String(body.displayName).length > 200) return fail(413, 'Display name is too large');
	const displayName = sanitizeDisplayName(body.displayName);
	if (!displayName) return fail(400, 'Add a display name');
	const text = sanitizeCommentText(body.text);
	if (!text) return fail(400, 'Comment cannot be empty');
	const spam = looksLikeSpam(text);
	if (spam) return fail(400, spam);
	const limited = allowComment(ctx.ip || 'unknown');
	if (limited) return fail(429, limited);
	if (rememberText(ctx.ip || 'unknown', record.id, text)) return fail(429, 'That comment was just posted');
	const all = (await ctx.loadComments(record.id)) || [];
	const list = Array.isArray(all) ? all : [];
	const copies = list.filter((c) => c && c.text === text).length;
	if (copies >= 3) return fail(429, 'That comment was just posted');
	const now = new Date();
	const comment = {
		id: newId(),
		sceneId: record.id,
		displayName,
		authorName: displayName,
		text,
		createdAt: now.toISOString(),
		timestamp: now.getTime(),
		// SB-12 sets this from the signed-in account. Anonymous comments stay null.
		userId: null,
	};
	const next = [comment, ...list].slice(0, COMMENTS_KEPT);
	await ctx.saveComments(record.id, next);
	return { status: 201, body: { ok: true, comment: publicComment(comment), count: next.length } };
}

async function deleteComment(ctx, record, commentId) {
	if (!commentId || commentId.length > 40) return fail(404, 'Comment not found');
	const owner = await ctx.isOwner(record, ctx.ownerKey || '');
	if (!owner) return fail(403, 'Only the uploader can delete comments');
	const all = (await ctx.loadComments(record.id)) || [];
	const list = Array.isArray(all) ? all : [];
	if (!list.some((c) => c && c.id === commentId)) return fail(404, 'Comment not found');
	const next = list.filter((c) => c && c.id !== commentId);
	await ctx.saveComments(record.id, next);
	return { status: 200, body: { ok: true, count: next.length } };
}

async function putThumbnail(ctx, record) {
	const body = ctx.body;
	if (body == null || typeof body !== 'object') return fail(400, 'Invalid JSON');
	const parsed = parseThumbnailPayload(body.thumbnail);
	if (!parsed || parsed.error) {
		const status = parsed && parsed.error === 'too large' ? 413 : 400;
		return fail(status, parsed && parsed.error === 'too large' ? 'Preview is too large' : 'Preview image is invalid');
	}
	if (!thumbLimit(ctx.ip || 'unknown')) return fail(429, 'Too many preview updates, try again later');
	const mode = effectiveSceneMode(record);
	const state = await ctx.thumbState(record.id, record);
	const has = !!(state && state.hasThumbnail);
	const existingMode = state && (state.mode === '2d' || state.mode === '2.5d' || state.mode === '3d') ? state.mode : '';
	const owner = await ctx.isOwner(record, ctx.ownerKey || '');
	if (!owner) {
		if (mode !== '2d' && mode !== '2.5d') return fail(403, 'Only the uploader can set this preview');
		if (has && existingMode === mode) return fail(409, 'This scene already has a preview');
	}
	const saved = await ctx.saveThumbnail(record.id, record, parsed, mode);
	return {
		status: 200,
		body: {
			ok: true,
			sceneMode: mode,
			hasThumbnail: true,
			thumbUrl: saved.thumbUrl,
			thumbRev: saved.thumbRev,
		},
	};
}
