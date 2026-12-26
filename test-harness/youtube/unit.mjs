// GS.youtube helpers and /api/youtube proxy. No browser, no real YouTube key.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createYoutubeApi, parseVideoId } from '../../site-source/youtubeScene.js';
import { handleYoutubeRequest, resetYoutubeCacheForTests, youtubeStatus } from '../../worker/youtubeApi.js';

let pass = 0;
const ok = (name, cond) => {
	assert.equal(!!cond, true, name);
	pass += 1;
	console.log('PASS', name);
};

function json(body, status = 200) {
	return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
}

ok('parseVideoId reads watch, share, embed and bare ids',
	parseVideoId('dQw4w9wgGcQ') === 'dQw4w9wgGcQ'
	&& parseVideoId('https://www.youtube.com/watch?v=dQw4w9wgGcQ') === 'dQw4w9wgGcQ'
	&& parseVideoId('https://youtu.be/dQw4w9wgGcQ') === 'dQw4w9wgGcQ'
	&& parseVideoId('https://www.youtube.com/embed/dQw4w9wgGcQ') === 'dQw4w9wgGcQ');

ok('status hides the key and reports when it is missing',
	youtubeStatus({ YOUTUBE_API_KEY: 'secret-youtube-key' }).configured === true
	&& youtubeStatus({}).configured === false
	&& youtubeStatus({}).iframe === true
	&& !JSON.stringify(youtubeStatus({ YOUTUBE_API_KEY: 'secret-youtube-key' })).includes('secret-youtube-key'));

{
	const missing = await handleYoutubeRequest({
		method: 'GET',
		path: '/api/youtube/search',
		query: { q: 'cats' },
		env: {},
	});
	ok('Data API without a key is 503 and keeps a clear error',
		missing.status === 503
		&& missing.json.configured === false
		&& /YOUTUBE_API_KEY/.test(missing.json.error)
		&& /IFrame Player API still works/.test(missing.json.error));
	const status = await handleYoutubeRequest({ method: 'GET', path: '/api/youtube', env: {} });
	ok('GET /api/youtube reports that the key is missing', status.status === 200 && status.json.configured === false && status.json.iframe === true);
}

{
	const bad = await handleYoutubeRequest({
		method: 'GET',
		path: '/api/youtube/search',
		query: {},
		env: { YOUTUBE_API_KEY: 'unit-test-youtube-key' },
		allowRequest: () => true,
	});
	ok('search without q is 400', bad.status === 400 && /q is required/.test(bad.json.error));
	const badId = await handleYoutubeRequest({
		method: 'GET',
		path: '/api/youtube/videos',
		query: { id: 'nope' },
		env: { YOUTUBE_API_KEY: 'unit-test-youtube-key' },
		allowRequest: () => true,
	});
	ok('videos rejects an invalid id', badId.status === 400 && /Invalid video id/.test(badId.json.error));
}

{
	resetYoutubeCacheForTests();
	const secret = 'unit-test-youtube-key-value';
	const calls = [];
	const fetchImpl = async (url) => {
		calls.push(String(url));
		if (!String(url).includes(`key=${secret}`)) throw new Error('key missing from upstream url');
		if (String(url).includes('/youtube/v3/search')) {
			return json({
				items: [{
					id: { kind: 'youtube#video', videoId: 'dQw4w9wgGcQ' },
					snippet: { title: 'A video', description: 'Desc', channelId: 'UCabcdefghijklmnopqrstuv', channelTitle: 'Chan', publishedAt: '2020-01-01T00:00:00Z', thumbnails: { medium: { url: 'https://i.ytimg.com/vi/dQw4w9wgGcQ/mqdefault.jpg' } } },
				}],
			});
		}
		throw new Error('unexpected ' + url);
	};
	const cache = new Map();
	const first = await handleYoutubeRequest({
		method: 'GET',
		path: '/api/youtube/search',
		query: { q: 'never gonna', maxResults: '3' },
		env: { YOUTUBE_API_KEY: secret },
		fetchImpl,
		cache,
		allowRequest: () => true,
		clientIp: 'cache-unit',
	});
	ok('search proxies to the Data API and returns public fields',
		first.status === 200
		&& first.json.items[0].id === 'dQw4w9wgGcQ'
		&& first.json.items[0].title === 'A video'
		&& first.json.cached === false
		&& calls.length === 1
		&& !JSON.stringify(first.json).includes(secret));
	const second = await handleYoutubeRequest({
		method: 'GET',
		path: '/api/youtube/search',
		query: { q: 'never gonna', maxResults: '3' },
		env: { YOUTUBE_API_KEY: secret },
		fetchImpl,
		cache,
		allowRequest: () => { throw new Error('cached search must not count against the rate limit'); },
		clientIp: 'cache-unit',
	});
	ok('a repeated search is served from cache', second.status === 200 && second.json.cached === true && calls.length === 1);
}

{
	const secret = 'unit-test-youtube-key-value';
	const fetchImpl = async () => json({ error: { message: `bad credential ${secret}` } }, 403);
	const failed = await handleYoutubeRequest({
		method: 'GET',
		path: '/api/youtube/videos',
		query: { id: 'dQw4w9wgGcQ' },
		env: { YOUTUBE_API_KEY: secret },
		fetchImpl,
		cache: new Map(),
		allowRequest: () => true,
	});
	if (String(failed.json?.error || '').includes(secret)) throw new Error('key leaked in YouTube error');
	ok('YouTube errors are scrubbed', failed.status === 502 && String(failed.json.error).includes('***'));
}

{
	let allows = 0;
	const fetchImpl = async (url) => {
		if (String(url).includes('/videos')) {
			return json({ items: [{ id: 'dQw4w9wgGcQ', snippet: { title: 'A' }, contentDetails: { duration: 'PT1M' }, statistics: { viewCount: '1' } }] });
		}
		throw new Error('unexpected ' + url);
	};
	const cache = new Map();
	async function get(id) {
		return handleYoutubeRequest({
			method: 'GET',
			path: '/api/youtube/videos',
			query: { id },
			env: { YOUTUBE_API_KEY: 'unit-test-youtube-key-value' },
			fetchImpl,
			cache,
			clientIp: 'rate-unit',
			allowRequest: () => { allows += 1; return allows <= 2; },
		});
	}
	const a = await get('dQw4w9wgGcQ');
	const b = await get('oHg5SJYRHA0');
	const c = await get('aaaaaaaaaaa');
	ok('uncached Data API calls are rate limited per client', a.status === 200 && b.status === 200 && c.status === 429 && c.json.code === 'rate_limited' && allows === 3);
}

{
	const fetchImpl = async (url) => {
		const path = String(url);
		if (path.includes('/playlists')) return json({ items: [{ id: 'PLabcdefghij', snippet: { title: 'List' }, contentDetails: { itemCount: 2 } }] });
		if (path.includes('/playlistItems')) return json({ items: [{ id: 'item1', snippet: { title: 'One', resourceId: { videoId: 'dQw4w9wgGcQ' }, position: 0 } }] });
		if (path.includes('/channels')) return json({ items: [{ id: 'UCabcdefghijklmnopqrstuv', snippet: { title: 'Chan' }, statistics: { subscriberCount: '9', videoCount: '3' } }] });
		throw new Error('unexpected ' + path);
	};
	const env = { YOUTUBE_API_KEY: 'unit-test-youtube-key-value' };
	const playlist = await handleYoutubeRequest({ method: 'GET', path: '/api/youtube/playlists', query: { id: 'PLabcdefghij' }, env, fetchImpl, cache: new Map(), allowRequest: () => true });
	const items = await handleYoutubeRequest({ method: 'GET', path: '/api/youtube/playlistItems', query: { playlistId: 'PLabcdefghij' }, env, fetchImpl, cache: new Map(), allowRequest: () => true });
	const channel = await handleYoutubeRequest({ method: 'GET', path: '/api/youtube/channels', query: { id: 'UCabcdefghijklmnopqrstuv' }, env, fetchImpl, cache: new Map(), allowRequest: () => true });
	ok('playlist, playlist items and channel metadata are mapped',
		playlist.json.items[0].itemCount === 2
		&& items.json.items[0].videoId === 'dQw4w9wgGcQ'
		&& channel.json.items[0].subscriberCount === '9');
}

class FakePlayer {
	constructor(el, opts) {
		this.el = el;
		this.opts = opts;
		this.state = -1;
		this.volume = 100;
		this.muted = false;
		this.videoId = opts.videoId || '';
		this.time = 0;
		this.destroyed = false;
		this.listeners = [];
		queueMicrotask(() => opts.events?.onReady?.({ target: this }));
	}
	playVideo() { this.state = 1; }
	pauseVideo() { this.state = 2; }
	stopVideo() { this.state = 0; }
	seekTo(seconds) { this.time = seconds; }
	setVolume(v) { this.volume = v; }
	getVolume() { return this.volume; }
	mute() { this.muted = true; }
	unMute() { this.muted = false; }
	isMuted() { return this.muted; }
	getPlayerState() { return this.state; }
	getCurrentTime() { return this.time; }
	getDuration() { return 120; }
	getVideoData() { return { video_id: this.videoId }; }
	loadVideoById(id) { this.videoId = id; this.state = 1; }
	cueVideoById(id) { this.videoId = id; this.state = 5; }
	loadPlaylist(list) { this.playlist = list; }
	nextVideo() { this.nexted = true; }
	previousVideo() { this.preved = true; }
	addEventListener(name, fn) { this.listeners.push([name, fn]); }
	removeEventListener(name, fn) { this.listeners = this.listeners.filter((row) => row[1] !== fn); }
	getIframe() { return this.el; }
	destroy() { this.destroyed = true; this.el?.remove?.(); }
}

function fakeDom() {
	const make = (tag) => {
		const el = {
			tagName: String(tag).toUpperCase(),
			children: [],
			dataset: {},
			style: {},
			className: '',
			nodeType: 1,
			parent: null,
			appendChild(child) { child.parent = this; this.children.push(child); return child; },
			remove() {
				if (!this.parent) return;
				this.parent.children = this.parent.children.filter((c) => c !== this);
				this.parent = null;
			},
		};
		return el;
	};
	const body = make('body');
	const head = make('head');
	return {
		body,
		head,
		documentElement: make('html'),
		createElement: make,
		getElementById: () => null,
		querySelector: () => null,
	};
}

{
	const doc = fakeDom();
	const host = doc.createElement('div');
	doc.body.appendChild(host);
	let loads = 0;
	const api = createYoutubeApi({
		isEnabled: () => true,
		document: doc,
		window: {},
		loadIframeApi: async () => {
			loads += 1;
			return { Player: FakePlayer };
		},
		fetchImpl: async () => json({ items: [] }),
	});
	const player = await api.createPlayer(host, { videoId: 'https://youtu.be/dQw4w9wgGcQ', volume: 40 });
	ok('createPlayer loads the IFrame API once and returns a controllable handle',
		loads === 1 && player.getVolume() === 40 && player.raw.videoId === 'dQw4w9wgGcQ');
	player.play();
	ok('play, pause, seek, mute and state work', player.getState() === 1 && (player.pause(), player.getState() === 2) && (player.seek(12), player.getCurrentTime() === 12) && (player.mute(), player.isMuted() === true));
	player.loadVideo('oHg5SJYRHA0');
	ok('loadVideo accepts a bare id', player.raw.videoId === 'oHg5SJYRHA0');
	let heard = 0;
	player.on('stateChange', () => { heard += 1; });
	player.raw.listeners.find((row) => row[0] === 'onStateChange')[1]({ data: 1 });
	ok('stateChange hooks fire', heard === 1);
	player.destroy();
	ok('destroy tears down the player and drops it from the list', player.raw.destroyed === true && api.players().length === 0);
}

{
	const api = createYoutubeApi({
		isEnabled: () => false,
		loadIframeApi: async () => { throw new Error('must not load iframe api when off'); },
		fetchImpl: async () => { throw new Error('must not call data api when off'); },
	});
	await assert.rejects(() => api.createPlayer(null, { videoId: 'dQw4w9wgGcQ' }), /Dependencies tab/);
	await assert.rejects(() => api.search('cats'), /Dependencies tab/);
	ok('YouTube helpers refuse to run when the dependency is off', true);
}

{
	const calls = [];
	const api = createYoutubeApi({
		isEnabled: () => true,
		fetchImpl: async (url) => {
			calls.push(String(url));
			if (String(url).startsWith('/api/youtube/search')) return json({ items: [{ id: 'dQw4w9wgGcQ', title: 'A' }], cached: false });
			if (String(url).startsWith('/api/youtube/videos')) return json({ items: [{ id: 'dQw4w9wgGcQ', title: 'A' }] });
			return json({ error: 'YOUTUBE_API_KEY is not configured on the server. The YouTube IFrame Player API still works without a key.', configured: false }, 503);
		},
	});
	const found = await api.search('cats', { maxResults: 2 });
	ok('search is proxied through /api/youtube with no key field', found.items[0].id === 'dQw4w9wgGcQ' && calls[0].includes('/api/youtube/search') && !calls[0].includes('key='));
	await assert.rejects(() => api.getChannel('UCabcdefghijklmnopqrstuv'), (err) => err.code === 'not_configured');
	ok('a missing server key is a clear Data API error', true);
}

{
	const doc = fakeDom();
	const host = doc.createElement('div');
	doc.body.appendChild(host);
	const api = createYoutubeApi({
		isEnabled: () => true,
		document: doc,
		window: {},
		loadIframeApi: async () => ({ Player: FakePlayer }),
	});
	await api.createPlayer(host, { videoId: 'dQw4w9wgGcQ' });
	await api.createPlayer(host, { videoId: 'oHg5SJYRHA0' });
	ok('two players can be live at once', api.players().length === 2);
	api.destroyAll();
	ok('destroyAll removes every player', api.players().length === 0 && host.children.length === 0);
}

{
	const server = fs.readFileSync(new URL('../../site-source/server.js', import.meta.url), 'utf8');
	const html = fs.readFileSync(new URL('../../site-source/index.html', import.meta.url), 'utf8');
	const prompts = fs.readFileSync(new URL('../../worker/prompts.js', import.meta.url), 'utf8');
	const sync = fs.readFileSync(new URL('../../worker/sync-public.sh', import.meta.url), 'utf8');
	const main = fs.readFileSync(new URL('../../site-source/main.js', import.meta.url), 'utf8');
	ok('system prompt documents GS.youtube', server.includes('GS.youtube.createPlayer') && server.includes('GS.youtube.search'));
	ok('always-on technical section documents GS.youtube', server.includes('YouTube API, only when the Dependencies note says it is on'));
	ok('fix-code prompt documents GS.youtube', server.includes("'youtube'") && server.includes('GS.youtube.createPlayer'));
	ok('worker prompts were regenerated from server.js', prompts.includes('GS.youtube.createPlayer') && prompts.includes('GS.youtube.search'));
	ok('Dependencies tab lists YouTube API off by default', html.includes("id: 'youtube'") && html.includes("name: 'YouTube API'") && html.includes('defaultEnabled: false, lazy: true, kind: \'api\''));
	ok('youtubeScene.js is shipped to the Worker assets', sync.includes('youtubeScene.js'));
	ok('scene clear destroys YouTube players', main.includes('GS?.youtube?.destroyAll'));
}

console.log(`\n${pass} passed`);
