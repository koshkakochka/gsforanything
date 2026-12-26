// Scene API for the YouTube API dependency.
// GS.youtube.createPlayer uses the IFrame Player API (no key). Search and
// metadata go through /api/youtube so YOUTUBE_API_KEY stays on the server.

const IFRAME_API_SRC = 'https://www.youtube.com/iframe_api';
const VIDEO_ID_RE = /^[A-Za-z0-9_-]{11}$/;

export const PlayerState = Object.freeze({
	UNSTARTED: -1,
	ENDED: 0,
	PLAYING: 1,
	PAUSED: 2,
	BUFFERING: 3,
	CUED: 5,
});

export function parseVideoId(value) {
	const raw = String(value || '').trim();
	if (!raw) return '';
	if (VIDEO_ID_RE.test(raw)) return raw;
	try {
		const u = new URL(raw, 'https://www.youtube.com');
		const host = u.hostname.replace(/^www\./, '');
		let id = '';
		if (host === 'youtu.be') id = u.pathname.split('/').filter(Boolean)[0] || '';
		else if (host === 'youtube.com' || host === 'm.youtube.com' || host === 'music.youtube.com' || host === 'youtube-nocookie.com') {
			if (u.pathname.startsWith('/embed/') || u.pathname.startsWith('/shorts/')) id = u.pathname.split('/')[2] || '';
			else id = u.searchParams.get('v') || '';
		}
		id = String(id || '').replace(/[^\w-]/g, '').slice(0, 11);
		return VIDEO_ID_RE.test(id) ? id : '';
	} catch {
		const m = raw.match(/(?:v=|youtu\.be\/|embed\/|shorts\/)([\w-]{11})/);
		return m && VIDEO_ID_RE.test(m[1]) ? m[1] : '';
	}
}

function disabledError() {
	const err = new Error('YouTube API is off. Turn it on in the Dependencies tab.');
	err.code = 'disabled';
	return err;
}

function asPlayer(value) {
	if (!value) throw new Error('Pass a player from GS.youtube.createPlayer.');
	if (value.__gsYoutube) return value;
	throw new Error('Pass a player from GS.youtube.createPlayer.');
}

function clampVolume(value) {
	const n = Number(value);
	if (!Number.isFinite(n)) return 100;
	return Math.max(0, Math.min(100, Math.round(n)));
}

export function createYoutubeApi({
	fetchImpl = globalThis.fetch,
	isEnabled = () => true,
	loadIframeApi,
	document: doc = typeof document !== 'undefined' ? document : null,
	window: win = typeof window !== 'undefined' ? window : null,
	mountHost,
} = {}) {
	const players = new Set();
	let iframeReady = null;
	let seq = 0;

	function requireEnabled() {
		if (!isEnabled()) throw disabledError();
	}

	async function readJson(res) {
		try { return await res.json(); } catch { return {}; }
	}

	async function dataGet(path, params) {
		requireEnabled();
		const search = new URLSearchParams();
		for (const [key, value] of Object.entries(params || {})) {
			if (value == null || value === '') continue;
			search.set(key, String(value));
		}
		const url = search.toString() ? `${path}?${search}` : path;
		const res = await fetchImpl(url);
		const body = await readJson(res);
		if (res.status === 429 || body.code === 'rate_limited') {
			const err = new Error(body.error || 'Too many YouTube Data API requests. Wait a few minutes and try again.');
			err.code = 'rate_limited';
			throw err;
		}
		if (res.status === 503 || body.configured === false) {
			const err = new Error(body.error || 'YOUTUBE_API_KEY is not configured on the server. The YouTube IFrame Player API still works without a key.');
			err.code = 'not_configured';
			throw err;
		}
		if (!res.ok) throw new Error(body.error || 'YouTube Data API request failed.');
		return body;
	}

	function defaultLoadIframeApi() {
		if (iframeReady) return iframeReady;
		iframeReady = new Promise((resolve, reject) => {
			if (!win || !doc) {
				reject(new Error('YouTube IFrame Player API needs a browser page.'));
				return;
			}
			if (win.YT && typeof win.YT.Player === 'function') {
				resolve(win.YT);
				return;
			}
			const previous = win.onYouTubeIframeAPIReady;
			let settled = false;
			const finish = (fn, value) => {
				if (settled) return;
				settled = true;
				fn(value);
			};
			win.onYouTubeIframeAPIReady = () => {
				try { if (typeof previous === 'function') previous(); } catch { /* a prior hook must not block GS */ }
				if (win.YT && typeof win.YT.Player === 'function') finish(resolve, win.YT);
				else finish(reject, new Error('YouTube IFrame Player API loaded without YT.Player.'));
			};
			const existing = doc.querySelector('script[data-gs-youtube-api="1"]');
			if (!existing) {
				const script = doc.createElement('script');
				script.src = IFRAME_API_SRC;
				script.async = true;
				script.dataset.gsYoutubeApi = '1';
				script.onerror = () => {
					iframeReady = null;
					finish(reject, new Error('Failed to load the YouTube IFrame Player API.'));
				};
				(doc.head || doc.documentElement).appendChild(script);
			}
			const started = Date.now();
			const poll = () => {
				if (settled) return;
				if (win.YT && typeof win.YT.Player === 'function') {
					finish(resolve, win.YT);
					return;
				}
				if (Date.now() - started > 15000) {
					iframeReady = null;
					finish(reject, new Error('Timed out loading the YouTube IFrame Player API.'));
					return;
				}
				setTimeout(poll, 50);
			};
			poll();
		});
		return iframeReady;
	}

	function resolveTarget(target) {
		if (!doc) throw new Error('YouTube players need a document.');
		if (!target) {
			const host = doc.createElement('div');
			host.className = 'gs-youtube-player';
			host.dataset.gsYoutubeHost = '1';
			host.style.cssText = 'width:min(640px,100%);aspect-ratio:16/9;background:#000;';
			if (typeof mountHost === 'function') mountHost(host);
			else if (win?.core?.ui?.mount) win.core.ui.mount(host, { id: `gs-youtube-${++seq}` });
			else (doc.getElementById('overlay-root') || doc.body).appendChild(host);
			return { host, owned: true };
		}
		if (typeof target === 'string') {
			const el = doc.getElementById(target) || doc.querySelector(target);
			if (!el) throw new Error(`No element matches "${target}".`);
			return { host: el, owned: false };
		}
		if (target && target.nodeType === 1) return { host: target, owned: false };
		throw new Error('Pass an element, an element id, or omit the target to mount a player.');
	}

	function wrapPlayer(raw, host, mount, owned) {
		const listeners = [];
		const handle = {
			__gsYoutube: true,
			id: `gs-yt-${++seq}`,
			element: host,
			iframe: null,
			raw,
			play() { raw.playVideo?.(); return handle; },
			pause() { raw.pauseVideo?.(); return handle; },
			stop() { raw.stopVideo?.(); return handle; },
			seek(seconds, allowSeekAhead = true) {
				raw.seekTo?.(Number(seconds) || 0, allowSeekAhead !== false);
				return handle;
			},
			setVolume(volume) { raw.setVolume?.(clampVolume(volume)); return handle; },
			getVolume() { return raw.getVolume?.() ?? 0; },
			mute() { raw.mute?.(); return handle; },
			unMute() { raw.unMute?.(); return handle; },
			unmute() { return handle.unMute(); },
			isMuted() { return !!raw.isMuted?.(); },
			getState() { return raw.getPlayerState?.() ?? PlayerState.UNSTARTED; },
			getCurrentTime() { return raw.getCurrentTime?.() ?? 0; },
			getDuration() { return raw.getDuration?.() ?? 0; },
			getVideoId() { return raw.getVideoData?.()?.video_id || ''; },
			loadVideo(videoId, startSeconds) {
				const id = parseVideoId(videoId);
				if (!id) throw new Error('A YouTube video id or URL is required.');
				raw.loadVideoById?.(id, Number(startSeconds) || 0);
				return handle;
			},
			cueVideo(videoId, startSeconds) {
				const id = parseVideoId(videoId);
				if (!id) throw new Error('A YouTube video id or URL is required.');
				raw.cueVideoById?.(id, Number(startSeconds) || 0);
				return handle;
			},
			loadPlaylist(playlist, index, startSeconds) {
				raw.loadPlaylist?.(playlist, index, startSeconds);
				return handle;
			},
			next() { raw.nextVideo?.(); return handle; },
			previous() { raw.previousVideo?.(); return handle; },
			on(event, fn) {
				if (typeof fn !== 'function') return handle;
				const name = String(event || '');
				const mapped = name === 'ready' ? 'onReady'
					: name === 'stateChange' || name === 'state' ? 'onStateChange'
					: name === 'error' ? 'onError'
					: name === 'playbackQualityChange' ? 'onPlaybackQualityChange'
					: name === 'playbackRateChange' ? 'onPlaybackRateChange'
					: name === 'apiChange' ? 'onApiChange'
					: name;
				const wrapped = (ev) => { try { fn(ev); } catch (err) { console.error(err); } };
				raw.addEventListener?.(mapped, wrapped);
				listeners.push([mapped, wrapped]);
				return handle;
			},
			destroy() {
				for (const [name, fn] of listeners) {
					try { raw.removeEventListener?.(name, fn); } catch { /* player already gone */ }
				}
				listeners.length = 0;
				try { raw.stopVideo?.(); } catch { /* ignore */ }
				try { raw.destroy?.(); } catch { /* ignore */ }
				try { mount?.remove?.(); } catch { /* ignore */ }
				if (owned) {
					try { host?.remove?.(); } catch { /* ignore */ }
				}
				handle.iframe = null;
				players.delete(handle);
			},
		};
		handle.iframe = typeof raw.getIframe === 'function' ? raw.getIframe() : mount;
		players.add(handle);
		return handle;
	}

	async function createPlayer(target, opts = {}) {
		requireEnabled();
		const options = opts && typeof opts === 'object' ? opts : {};
		const YT = await (typeof loadIframeApi === 'function' ? loadIframeApi() : defaultLoadIframeApi());
		if (!YT || typeof YT.Player !== 'function') throw new Error('YouTube IFrame Player API is not available.');
		const { host, owned } = resolveTarget(target);
		const mount = doc.createElement('div');
		mount.dataset.gsYoutubeMount = '1';
		host.appendChild(mount);
		const videoId = parseVideoId(options.videoId || options.video || options.url || '');
		const playerVars = {
			rel: 0,
			modestbranding: 1,
			playsinline: 1,
			...(options.playerVars && typeof options.playerVars === 'object' ? options.playerVars : {}),
		};
		if (options.autoplay) playerVars.autoplay = 1;
		if (options.mute) playerVars.mute = 1;
		const width = options.width || '100%';
		const height = options.height || '100%';

		const handle = await new Promise((resolve, reject) => {
			let wrapped = null;
			let readyEvent = null;
			let settled = false;
			let timer = 0;
			const finishReady = (ev) => {
				if (!wrapped || settled) {
					readyEvent = ev || readyEvent || {};
					return;
				}
				settled = true;
				if (timer) clearTimeout(timer);
				try { options.onReady?.(ev, wrapped); } catch (err) { console.error(err); }
				try { options.events?.onReady?.(ev); } catch (err) { console.error(err); }
				resolve(wrapped);
			};
			const events = {
				onReady: (ev) => finishReady(ev),
				onStateChange: (ev) => {
					try { options.onStateChange?.(ev, wrapped); } catch (err) { console.error(err); }
					try { options.events?.onStateChange?.(ev); } catch (err) { console.error(err); }
				},
				onError: (ev) => {
					try { options.onError?.(ev, wrapped); } catch (err) { console.error(err); }
					try { options.events?.onError?.(ev); } catch (err) { console.error(err); }
				},
			};
			try {
				const raw = new YT.Player(mount, {
					width,
					height,
					videoId: videoId || undefined,
					playerVars,
					events,
				});
				wrapped = wrapPlayer(raw, host, mount, owned);
				if (options.playlist) wrapped.loadPlaylist(options.playlist);
				if (typeof options.volume === 'number') wrapped.setVolume(options.volume);
				if (readyEvent) finishReady(readyEvent);
				else {
					timer = setTimeout(() => {
						if (settled) return;
						settled = true;
						try { wrapped.destroy(); } catch { /* ignore */ }
						reject(new Error('Timed out waiting for the YouTube player.'));
					}, 15000);
				}
			} catch (err) {
				try { mount.remove(); } catch { /* ignore */ }
				reject(err);
			}
		});
		return handle;
	}

	function destroyAll() {
		for (const player of [...players]) {
			try { player.destroy(); } catch { /* ignore */ }
		}
		players.clear();
	}

	const api = {
		PlayerState,
		parseVideoId,
		loadApi() {
			requireEnabled();
			return typeof loadIframeApi === 'function' ? loadIframeApi() : defaultLoadIframeApi();
		},
		createPlayer,
		embed: createPlayer,
		play(player) { return asPlayer(player).play(); },
		pause(player) { return asPlayer(player).pause(); },
		stop(player) { return asPlayer(player).stop(); },
		seek(player, seconds, allowSeekAhead) { return asPlayer(player).seek(seconds, allowSeekAhead); },
		setVolume(player, volume) { return asPlayer(player).setVolume(volume); },
		getVolume(player) { return asPlayer(player).getVolume(); },
		mute(player) { return asPlayer(player).mute(); },
		unMute(player) { return asPlayer(player).unMute(); },
		unmute(player) { return asPlayer(player).unmute(); },
		isMuted(player) { return asPlayer(player).isMuted(); },
		getState(player) { return asPlayer(player).getState(); },
		getCurrentTime(player) { return asPlayer(player).getCurrentTime(); },
		getDuration(player) { return asPlayer(player).getDuration(); },
		loadVideo(player, videoId, startSeconds) { return asPlayer(player).loadVideo(videoId, startSeconds); },
		cueVideo(player, videoId, startSeconds) { return asPlayer(player).cueVideo(videoId, startSeconds); },
		loadPlaylist(player, playlist, index, startSeconds) { return asPlayer(player).loadPlaylist(playlist, index, startSeconds); },
		next(player) { return asPlayer(player).next(); },
		previous(player) { return asPlayer(player).previous(); },
		on(player, event, fn) { return asPlayer(player).on(event, fn); },
		destroy(player) { asPlayer(player).destroy(); },
		destroyAll,
		players() { return [...players]; },
		search(query, opts = {}) {
			return dataGet('/api/youtube/search', {
				q: query,
				maxResults: opts.maxResults,
				type: opts.type,
			});
		},
		getVideo(id) {
			return dataGet('/api/youtube/videos', { id: parseVideoId(id) || id });
		},
		getVideos(ids) {
			const list = Array.isArray(ids) ? ids.map((id) => parseVideoId(id) || id).join(',') : ids;
			return dataGet('/api/youtube/videos', { id: list });
		},
		getPlaylist(id) {
			return dataGet('/api/youtube/playlists', { id });
		},
		getPlaylistItems(playlistId, opts = {}) {
			return dataGet('/api/youtube/playlistItems', { playlistId, maxResults: opts.maxResults });
		},
		getChannel(id) {
			return dataGet('/api/youtube/channels', { id });
		},
		status() {
			return fetchImpl('/api/youtube').then(readJson);
		},
	};
	return api;
}

export function installYoutube({ isEnabled, mountHost } = {}) {
	if (typeof window === 'undefined') return null;
	const api = createYoutubeApi({
		isEnabled: isEnabled || (() => !!window.GS_DEPS?.isEnabled?.('youtube')),
		mountHost,
	});
	window.GS = window.GS || {};
	window.GS.youtube = api;
	window.__gsProvideDep = window.__gsProvideDep || {};
	window.__gsProvideDep.youtube = () => api;
	return api;
}
