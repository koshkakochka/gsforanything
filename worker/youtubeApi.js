// YouTube Data API v3 proxy. YOUTUBE_API_KEY stays on the server.
// Shared by site-source/server.js (Express) and worker/index.js (Cloudflare).
// Browser clients call /api/youtube/*. They never see the key.
// The IFrame Player API does not use this proxy and needs no key.

import { createRateLimiter } from '../site-source/sceneDescription.js';

export const YOUTUBE_DATA_ORIGIN = 'https://www.googleapis.com/youtube/v3';
export const SEARCH_QUERY_MAX = 200;
export const CACHE_TTL_MS = 10 * 60 * 1000;
export const CACHE_MAX_ENTRIES = 200;
export const DATA_API_WINDOW_MS = 10 * 60 * 1000;
export const DATA_API_MAX_PER_WINDOW = 30;

const VIDEO_ID_RE = /^[A-Za-z0-9_-]{11}$/;
const PLAYLIST_ID_RE = /^[A-Za-z0-9_-]{10,64}$/;
const CHANNEL_ID_RE = /^UC[A-Za-z0-9_-]{22}$/;
const SEARCH_TYPES = new Set(['video', 'playlist', 'channel']);

const dataLimit = createRateLimiter({ windowMs: DATA_API_WINDOW_MS, max: DATA_API_MAX_PER_WINDOW });
const memoryCache = new Map();

const CORS = {
	'access-control-allow-origin': '*',
	'access-control-allow-methods': 'GET, POST, OPTIONS',
	'access-control-allow-headers': 'content-type',
	'cache-control': 'no-store',
};

function jsonResult(body, status = 200) {
	return { status, headers: { ...CORS, 'content-type': 'application/json; charset=utf-8' }, json: body };
}

export function youtubeConfigured(env) {
	return !!(env && typeof env.YOUTUBE_API_KEY === 'string' && env.YOUTUBE_API_KEY.trim());
}

export function youtubeStatus(env) {
	return {
		configured: youtubeConfigured(env),
		iframe: true,
		dataApi: youtubeConfigured(env),
	};
}

function scrubSecrets(message, env) {
	let text = String(message || 'YouTube request failed.');
	const key = env && env.YOUTUBE_API_KEY;
	if (typeof key === 'string' && key.length >= 8) text = text.split(key).join('***');
	text = text.replace(/([?&]key=)[^&\s]+/gi, '$1***');
	return text.replace(/Bearer\s+\S+/gi, 'Bearer ***').slice(0, 300);
}

function cacheGet(cache, key, now) {
	const store = cache || memoryCache;
	const hit = store.get(key);
	if (!hit) return null;
	if (hit.expires <= now) {
		store.delete(key);
		return null;
	}
	return hit.value;
}

function cachePut(cache, key, value, now) {
	const store = cache || memoryCache;
	store.set(key, { value, expires: now + CACHE_TTL_MS });
	if (store.size > CACHE_MAX_ENTRIES) {
		for (const [id, entry] of store) {
			if (entry.expires <= now) store.delete(id);
		}
		while (store.size > CACHE_MAX_ENTRIES) {
			const first = store.keys().next().value;
			if (first == null) break;
			store.delete(first);
		}
	}
}

function queryOf(query, body) {
	const out = {};
	if (query && typeof query === 'object') {
		for (const [k, v] of Object.entries(query)) {
			if (v == null) continue;
			out[k] = Array.isArray(v) ? String(v[0] ?? '') : String(v);
		}
	}
	if (body && typeof body === 'object') {
		for (const [k, v] of Object.entries(body)) {
			if (v == null || out[k]) continue;
			out[k] = Array.isArray(v) ? v.join(',') : String(v);
		}
	}
	return out;
}

function clampMaxResults(raw, fallback = 5) {
	const n = Number(raw);
	if (!Number.isFinite(n)) return fallback;
	return Math.max(1, Math.min(25, Math.round(n)));
}

function splitIds(raw, test, label) {
	const ids = String(raw || '').split(',').map((id) => id.trim()).filter(Boolean);
	if (!ids.length) return { error: `${label} is required.` };
	if (ids.length > 25) return { error: `At most 25 ${label}s per request.` };
	for (const id of ids) {
		if (!test(id)) return { error: `Invalid ${label}: ${id}` };
	}
	return { ids };
}

function videoIdOk(id) { return VIDEO_ID_RE.test(id); }
function playlistIdOk(id) { return PLAYLIST_ID_RE.test(id); }
function channelIdOk(id) { return CHANNEL_ID_RE.test(id); }

function pickThumb(snippet) {
	const thumbs = snippet && snippet.thumbnails;
	if (!thumbs || typeof thumbs !== 'object') return '';
	return thumbs.medium?.url || thumbs.high?.url || thumbs.default?.url || '';
}

function publicSnippet(item) {
	const snippet = item?.snippet || {};
	return {
		id: typeof item?.id === 'string' ? item.id : (item?.id?.videoId || item?.id?.playlistId || item?.id?.channelId || snippet.resourceId?.videoId || ''),
		kind: item?.id?.kind || item?.kind || '',
		title: snippet.title || '',
		description: snippet.description || '',
		channelId: snippet.channelId || '',
		channelTitle: snippet.channelTitle || '',
		publishedAt: snippet.publishedAt || '',
		thumbnail: pickThumb(snippet),
	};
}

function publicVideo(item) {
	const base = publicSnippet(item);
	return {
		...base,
		id: item?.id || base.id,
		duration: item?.contentDetails?.duration || '',
		viewCount: item?.statistics?.viewCount || '',
		likeCount: item?.statistics?.likeCount || '',
	};
}

function publicPlaylist(item) {
	const base = publicSnippet(item);
	return {
		...base,
		id: item?.id || base.id,
		itemCount: item?.contentDetails?.itemCount ?? null,
	};
}

function publicChannel(item) {
	const base = publicSnippet(item);
	return {
		...base,
		id: item?.id || base.id,
		subscriberCount: item?.statistics?.subscriberCount || '',
		videoCount: item?.statistics?.videoCount || '',
	};
}

function publicPlaylistItem(item) {
	const snippet = item?.snippet || {};
	return {
		id: item?.id || '',
		videoId: snippet.resourceId?.videoId || item?.contentDetails?.videoId || '',
		title: snippet.title || '',
		description: snippet.description || '',
		channelId: snippet.channelId || snippet.videoOwnerChannelId || '',
		channelTitle: snippet.channelTitle || snippet.videoOwnerChannelTitle || '',
		position: snippet.position ?? null,
		thumbnail: pickThumb(snippet),
	};
}

async function readUpstreamError(response, env) {
	let message = `YouTube Data API failed (${response.status}).`;
	try {
		const data = await response.json();
		const upstream = data?.error?.message || data?.error_description || data?.message;
		if (upstream) message = String(upstream);
	} catch { /* keep the status text */ }
	return scrubSecrets(message, env);
}

async function fetchYoutube(fetchFn, path, params, env) {
	const key = String(env.YOUTUBE_API_KEY || '').trim();
	const url = new URL(`${YOUTUBE_DATA_ORIGIN}/${path}`);
	for (const [name, value] of Object.entries(params)) {
		if (value == null || value === '') continue;
		url.searchParams.set(name, String(value));
	}
	url.searchParams.set('key', key);
	const upstream = await fetchFn(url.toString(), {
		method: 'GET',
		headers: { Accept: 'application/json' },
		signal: AbortSignal.timeout(15000),
	});
	if (!upstream.ok) {
		const error = await readUpstreamError(upstream, env);
		const status = upstream.status === 401 || upstream.status === 403 ? 502 : (upstream.status >= 400 ? upstream.status : 502);
		return { error, status };
	}
	const data = await upstream.json();
	return { data };
}

function missingKey() {
	return jsonResult({
		error: 'YOUTUBE_API_KEY is not configured on the server. The YouTube IFrame Player API still works without a key.',
		configured: false,
	}, 503);
}

export async function handleYoutubeRequest({
	method,
	path,
	query,
	body,
	env,
	fetchImpl,
	clientIp,
	allowRequest,
	cache,
	now,
} = {}) {
	const verb = String(method || 'GET').toUpperCase();
	const clean = String(path || '/').replace(/\/+$/, '') || '/';
	const fetchFn = fetchImpl || fetch;
	const clock = typeof now === 'function' ? now : () => Date.now();
	const params = queryOf(query, verb === 'POST' ? body : null);

	if (verb === 'OPTIONS') return jsonResult({ ok: true }, 204);

	if ((verb === 'GET' || verb === 'POST') && clean === '/api/youtube') {
		return jsonResult(youtubeStatus(env));
	}

	const routes = {
		'/api/youtube/search': 'search',
		'/api/youtube/videos': 'videos',
		'/api/youtube/playlists': 'playlists',
		'/api/youtube/playlistItems': 'playlistItems',
		'/api/youtube/channels': 'channels',
	};
	const kind = routes[clean];
	if (!kind || (verb !== 'GET' && verb !== 'POST')) return jsonResult({ error: 'Not found' }, 404);

	if (!youtubeConfigured(env)) return missingKey();

	let request;
	if (kind === 'search') {
		const q = String(params.q || params.query || '').replace(/\s+/g, ' ').trim();
		if (!q) return jsonResult({ error: 'q is required.' }, 400);
		if (q.length > SEARCH_QUERY_MAX) return jsonResult({ error: `q is too long (max ${SEARCH_QUERY_MAX} characters).` }, 400);
		const type = String(params.type || 'video').trim().toLowerCase() || 'video';
		if (!SEARCH_TYPES.has(type)) return jsonResult({ error: 'type must be video, playlist, or channel.' }, 400);
		request = {
			path: 'search',
			params: { part: 'snippet', q, type, maxResults: clampMaxResults(params.maxResults, 5), safeSearch: 'moderate' },
			map: (data) => ({
				items: (data.items || []).map((item) => {
					const row = publicSnippet(item);
					if (item?.id?.videoId) row.id = item.id.videoId;
					else if (item?.id?.playlistId) row.id = item.id.playlistId;
					else if (item?.id?.channelId) row.id = item.id.channelId;
					row.kind = type;
					return row;
				}),
				nextPageToken: data.nextPageToken || null,
			}),
		};
	} else if (kind === 'videos') {
		const parsed = splitIds(params.id || params.ids, videoIdOk, 'video id');
		if (parsed.error) return jsonResult({ error: parsed.error }, 400);
		request = {
			path: 'videos',
			params: { part: 'snippet,contentDetails,statistics', id: parsed.ids.join(',') },
			map: (data) => ({ items: (data.items || []).map(publicVideo) }),
		};
	} else if (kind === 'playlists') {
		const parsed = splitIds(params.id || params.ids, playlistIdOk, 'playlist id');
		if (parsed.error) return jsonResult({ error: parsed.error }, 400);
		request = {
			path: 'playlists',
			params: { part: 'snippet,contentDetails', id: parsed.ids.join(',') },
			map: (data) => ({ items: (data.items || []).map(publicPlaylist) }),
		};
	} else if (kind === 'playlistItems') {
		const playlistId = String(params.playlistId || params.id || '').trim();
		if (!playlistIdOk(playlistId)) return jsonResult({ error: 'A valid playlistId is required.' }, 400);
		request = {
			path: 'playlistItems',
			params: { part: 'snippet,contentDetails', playlistId, maxResults: clampMaxResults(params.maxResults, 10) },
			map: (data) => ({
				items: (data.items || []).map(publicPlaylistItem),
				nextPageToken: data.nextPageToken || null,
			}),
		};
	} else {
		const parsed = splitIds(params.id || params.ids, channelIdOk, 'channel id');
		if (parsed.error) return jsonResult({ error: parsed.error }, 400);
		request = {
			path: 'channels',
			params: { part: 'snippet,statistics', id: parsed.ids.join(',') },
			map: (data) => ({ items: (data.items || []).map(publicChannel) }),
		};
	}

	const cacheKey = `${request.path}?${new URLSearchParams(request.params).toString()}`;
	const cached = cacheGet(cache, cacheKey, clock());
	if (cached) return jsonResult({ ...cached, cached: true });

	const allowed = typeof allowRequest === 'function' ? allowRequest(clientIp || 'unknown') : dataLimit(clientIp || 'unknown');
	if (!allowed) {
		return jsonResult({ error: 'Too many YouTube Data API requests. Wait a few minutes and try again.', code: 'rate_limited' }, 429);
	}

	try {
		const upstream = await fetchYoutube(fetchFn, request.path, request.params, env);
		if (upstream.error) return jsonResult({ error: upstream.error, configured: true }, upstream.status);
		const mapped = { ...request.map(upstream.data || {}), cached: false };
		cachePut(cache, cacheKey, mapped, clock());
		return jsonResult(mapped);
	} catch (err) {
		return jsonResult({ error: scrubSecrets(err?.message || 'YouTube Data API failed.', env) }, 502);
	}
}

export function resetYoutubeCacheForTests() {
	memoryCache.clear();
}
