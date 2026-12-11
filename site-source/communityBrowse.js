// One community scene at a time: large preview, title, author, mode,
// description, Play, prev/next, and comments. Search and genre filters stay
// in the host. Backgrounds are solid (no backdrop-filter).

import { COMMENT_MAX, DISPLAY_NAME_MAX, COMMENT_NAME_STORAGE_KEY } from './communityComments.js';

const MODE_LABEL = { '2d': '2D', '2.5d': '2.5D', '3d': '3D' };

export function communityDisplayName() {
	try { return (localStorage.getItem(COMMENT_NAME_STORAGE_KEY) || '').trim(); } catch { return ''; }
}

export function rememberCommunityDisplayName(name) {
	const clean = String(name || '').trim().slice(0, DISPLAY_NAME_MAX);
	try {
		if (clean) localStorage.setItem(COMMENT_NAME_STORAGE_KEY, clean);
		else localStorage.removeItem(COMMENT_NAME_STORAGE_KEY);
	} catch { /* storage blocked */ }
	return clean;
}

function modeOf(cs) {
	const mode = cs && cs.sceneMode;
	return mode === '2d' || mode === '2.5d' || mode === '3d' ? mode : '';
}

function formatWhen(iso, timestamp) {
	const t = Number.isFinite(Number(timestamp)) ? Number(timestamp) : Date.parse(iso || '');
	if (!Number.isFinite(t)) return '';
	try {
		return new Date(t).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
	} catch {
		return '';
	}
}

function typingTarget(el) {
	if (!el || !el.closest) return false;
	return !!el.closest('input, textarea, select, [contenteditable="true"]');
}

function indexFor(container, scenes) {
	const want = container._gsSceneId;
	if (want) {
		const found = scenes.findIndex((s) => s && s.id === want);
		if (found >= 0) return found;
	}
	const i = Number(container._gsPage) || 0;
	if (!scenes.length) return 0;
	return Math.max(0, Math.min(scenes.length - 1, i));
}

function stepPager(container, scenes, delta) {
	if (!scenes.length) return;
	const i = indexFor(container, scenes);
	const next = Math.max(0, Math.min(scenes.length - 1, i + delta));
	container._gsPage = next;
	container._gsSceneId = scenes[next]?.id || '';
	if (typeof container._gsRerender === 'function') container._gsRerender();
}

let keysInstalled = false;
function installKeys() {
	if (keysInstalled || typeof window === 'undefined') return;
	keysInstalled = true;
	window.addEventListener('keydown', (e) => {
		if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
		if (e.altKey || e.metaKey || e.ctrlKey) return;
		if (typingTarget(e.target)) return;
		const panel = document.getElementById('dchat-community');
		if (!panel || panel.offsetParent === null) return;
		const pager = document.querySelector('.dchat-community-section.active .gs-comm-pager');
		if (!pager || typeof pager._gsStep !== 'function') return;
		e.preventDefault();
		e.stopPropagation();
		pager._gsStep(e.key === 'ArrowLeft' ? -1 : 1);
	}, true);
}

function bindSwipe(stage, step) {
	let startX = 0;
	let startY = 0;
	let tracking = false;
	stage.addEventListener('pointerdown', (e) => {
		if (e.button !== 0 && e.pointerType === 'mouse') return;
		tracking = true;
		startX = e.clientX;
		startY = e.clientY;
	});
	stage.addEventListener('pointerup', (e) => {
		if (!tracking) return;
		tracking = false;
		const dx = e.clientX - startX;
		const dy = e.clientY - startY;
		if (Math.abs(dx) < 48 || Math.abs(dx) < Math.abs(dy) * 1.2) return;
		step(dx < 0 ? 1 : -1);
	});
	stage.addEventListener('pointercancel', () => { tracking = false; });
}

function renderComments(host, cs, hooks) {
	host.replaceChildren();
	const head = document.createElement('h3');
	head.className = 'gs-comm-comments-title';
	head.textContent = 'Comments';
	host.appendChild(head);
	const list = document.createElement('div');
	list.className = 'gs-comm-comments-list';
	host.appendChild(list);
	const status = document.createElement('p');
	status.className = 'gs-comm-comments-status';
	status.textContent = 'Loading comments…';
	list.appendChild(status);

	const form = document.createElement('form');
	form.className = 'gs-comm-comment-form';
	form.noValidate = true;
	const name = document.createElement('input');
	name.type = 'text';
	name.maxLength = DISPLAY_NAME_MAX;
	name.required = true;
	name.autocomplete = 'nickname';
	name.placeholder = 'Display name';
	name.setAttribute('aria-label', 'Display name');
	name.value = communityDisplayName();
	const text = document.createElement('textarea');
	text.maxLength = COMMENT_MAX;
	text.required = true;
	text.rows = 3;
	text.placeholder = 'Write a comment';
	text.setAttribute('aria-label', 'Comment');
	const hp = document.createElement('input');
	hp.type = 'text';
	hp.name = 'website';
	hp.tabIndex = -1;
	hp.autocomplete = 'off';
	hp.className = 'gs-comm-hp';
	hp.setAttribute('aria-hidden', 'true');
	const submit = document.createElement('button');
	submit.type = 'submit';
	submit.className = 'dchat-btn gs-comm-comment-submit';
	submit.textContent = 'Post comment';
	form.append(name, text, hp, submit);
	host.appendChild(form);

	const stop = (e) => e.stopPropagation();
	for (const ev of ['click', 'pointerdown', 'mousedown', 'touchstart']) {
		form.addEventListener(ev, stop);
	}

	let token = 0;
	const paint = (comments, count) => {
		list.replaceChildren();
		head.textContent = `Comments (${count})`;
		if (!comments.length) {
			const empty = document.createElement('p');
			empty.className = 'gs-comm-comments-status';
			empty.textContent = 'No comments yet.';
			list.appendChild(empty);
			return;
		}
		const owned = hooks.isOwner(cs);
		for (const c of comments) {
			const row = document.createElement('article');
			row.className = 'gs-comm-comment';
			const who = document.createElement('div');
			who.className = 'gs-comm-comment-who';
			const nm = document.createElement('strong');
			nm.textContent = c.displayName || 'Anonymous';
			const when = document.createElement('time');
			when.dateTime = c.createdAt || '';
			when.textContent = formatWhen(c.createdAt, c.timestamp);
			who.append(nm, when);
			if (owned) {
				const del = document.createElement('button');
				del.type = 'button';
				del.className = 'dchat-btn secondary gs-comm-comment-delete';
				del.textContent = 'Delete';
				del.addEventListener('click', async () => {
					del.disabled = true;
					try {
						const res = await fetch(`/api/community/${encodeURIComponent(cs.id)}/comments/${encodeURIComponent(c.id)}`, {
							method: 'DELETE',
							headers: hooks.ownerHeaders(cs.id),
						});
						const data = await res.json().catch(() => ({}));
						if (!res.ok) throw new Error(data.error || 'Could not delete');
						load();
					} catch (err) {
						del.disabled = false;
						status.textContent = err.message || 'Could not delete';
						list.appendChild(status);
					}
				});
				who.appendChild(del);
			}
			const body = document.createElement('p');
			body.className = 'gs-comm-comment-text';
			body.textContent = c.text || '';
			row.append(who, body);
			list.appendChild(row);
		}
	};

	const load = () => {
		const mine = ++token;
		if (!cs.id) {
			paint([], 0);
			return;
		}
		fetch(`/api/community/${encodeURIComponent(cs.id)}/comments`)
			.then((r) => r.json().then((data) => ({ ok: r.ok, data })))
			.then(({ ok, data }) => {
				if (mine !== token) return;
				if (!ok) throw new Error(data.error || 'Could not load comments');
				paint(Array.isArray(data.comments) ? data.comments : [], Number(data.count) || 0);
			})
			.catch((err) => {
				if (mine !== token) return;
				list.replaceChildren();
				head.textContent = 'Comments';
				status.textContent = err.message || 'Could not load comments';
				list.appendChild(status);
			});
	};

	form.addEventListener('submit', async (e) => {
		e.preventDefault();
		if (hp.value) return;
		const displayName = rememberCommunityDisplayName(name.value);
		const value = text.value.trim();
		if (!displayName) {
			name.focus();
			return;
		}
		if (!value) {
			text.focus();
			return;
		}
		submit.disabled = true;
		try {
			const res = await fetch(`/api/community/${encodeURIComponent(cs.id)}/comments`, {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ displayName, text: value, website: hp.value }),
			});
			const data = await res.json().catch(() => ({}));
			if (!res.ok) throw new Error(data.error || 'Could not post');
			text.value = '';
			load();
		} catch (err) {
			status.textContent = err.message || 'Could not post';
			if (!list.contains(status)) list.prepend(status);
		} finally {
			submit.disabled = false;
		}
	});

	load();
}

function ensureDetails(container, cs, scenes) {
	if (!cs?.id || cs.sceneMode || cs._detailsLoaded) return;
	cs._detailsLoaded = 'loading';
	fetch(`/api/community-scenes/${encodeURIComponent(cs.id)}`)
		.then((r) => r.json().then((data) => ({ ok: r.ok, data })))
		.then(({ ok, data }) => {
			cs._detailsLoaded = true;
			if (!ok || !data) return;
			if (data.sceneMode === '2d' || data.sceneMode === '2.5d' || data.sceneMode === '3d') cs.sceneMode = data.sceneMode;
			else cs.sceneMode = '3d';
			if (!cs.authorName && data.authorName) cs.authorName = data.authorName;
			if (!cs.description && typeof data.description === 'string') cs.description = data.description;
			if (data.hasThumbnail && data.thumbUrl) {
				cs.hasThumbnail = true;
				cs.thumbUrl = data.thumbUrl;
			}
			if (container._gsSceneId === cs.id || scenes[indexFor(container, scenes)]?.id === cs.id) {
				container._gsRerender?.();
			}
		})
		.catch(() => { cs._detailsLoaded = true; });
}

/**
 * Replace the scrolling community grid with one scene.
 * hooks: thumbUrl, isActive, isOwner, onPlay, onShare, onRename, bindDescription,
 * bindGenre, appendDates, fillActions, ownerHeaders, liveThumb, emptyText
 */
export function renderCommunityPager(container, scenes, hooks) {
	installKeys();
	if (!container) return;
	const list = Array.isArray(scenes) ? scenes : [];
	container._gsScenes = list;
	container._gsRerender = () => renderCommunityPager(container, container._gsScenes || [], hooks);
	container.innerHTML = '';
	if (!list.length) {
		const empty = document.createElement('div');
		empty.className = 'dchat-scene-empty';
		empty.textContent = hooks.emptyText || 'No community scenes yet. Be the first to upload one!';
		container.appendChild(empty);
		return;
	}
	const index = indexFor(container, list);
	const cs = list[index];
	container._gsPage = index;
	container._gsSceneId = cs.id || '';

	const card = document.createElement('article');
	card.className = 'dchat-scene-item dchat-community-scene gs-comm-pager';
	card.dataset.sceneId = cs.id || '';
	if (hooks.isActive(cs)) card.classList.add('active');
	card._gsStep = (delta) => stepPager(container, list, delta);

	const stage = document.createElement('div');
	stage.className = 'dchat-community-thumb gs-comm-stage';
	stage.tabIndex = 0;
	stage.setAttribute('role', 'img');
	stage.setAttribute('aria-label', `${cs.name || 'Scene'} preview`);
	const stored = hooks.thumbUrl(cs);
	const live = !stored && hooks.liveThumb ? hooks.liveThumb(cs) : '';
	const src = stored || live;
	if (src) {
		const img = document.createElement('img');
		img.alt = '';
		img.src = src;
		img.decoding = 'async';
		img.addEventListener('load', () => stage.classList.add('has-image'));
		img.addEventListener('error', () => { img.remove(); stage.classList.remove('has-image'); });
		stage.appendChild(img);
	}
	const mode = modeOf(cs);
	if (mode) {
		const badge = document.createElement('span');
		badge.className = `gs-comm-badge gs-comm-badge-${mode.replace('.', '')}`;
		badge.textContent = MODE_LABEL[mode];
		stage.appendChild(badge);
	}
	stage.addEventListener('click', () => hooks.onPlay(cs));
	stage.addEventListener('keydown', (e) => {
		if (e.key === 'Enter') hooks.onPlay(cs);
	});
	bindSwipe(stage, (delta) => stepPager(container, list, delta));

	const nav = document.createElement('div');
	nav.className = 'gs-comm-nav';
	const prev = document.createElement('button');
	prev.type = 'button';
	prev.className = 'dchat-btn secondary gs-comm-nav-btn';
	prev.textContent = 'Prev';
	prev.disabled = index <= 0;
	prev.addEventListener('click', () => stepPager(container, list, -1));
	const indicator = document.createElement('span');
	indicator.className = 'gs-comm-indicator';
	indicator.textContent = `${index + 1} of ${list.length}`;
	const next = document.createElement('button');
	next.type = 'button';
	next.className = 'dchat-btn secondary gs-comm-nav-btn';
	next.textContent = 'Next';
	next.disabled = index >= list.length - 1;
	next.addEventListener('click', () => stepPager(container, list, 1));
	nav.append(prev, indicator, next);

	const body = document.createElement('div');
	body.className = 'dchat-community-scene-body gs-comm-body';
	const nameRow = document.createElement('div');
	nameRow.className = 'dchat-scene-info dchat-community-scene-name-row';
	const title = document.createElement('h2');
	title.className = 'dchat-scene-name gs-comm-title';
	title.textContent = cs.name || 'Untitled';
	title.title = cs.name + (cs.id ? ` (${cs.id})` : '');
	nameRow.appendChild(title);
	hooks.appendDates(nameRow, cs);
	const by = document.createElement('p');
	by.className = 'gs-comm-author';
	by.textContent = `by ${cs.authorName || 'Anonymous'}`;

	const descWrap = document.createElement('div');
	descWrap.className = 'dchat-community-desc-wrap';
	hooks.bindDescription(descWrap, cs);

	const actions = document.createElement('div');
	actions.className = 'dchat-scene-actions dchat-community-scene-actions-row gs-comm-actions';
	const play = document.createElement('button');
	play.type = 'button';
	play.className = 'dchat-btn accent gs-comm-play';
	play.dataset.communityPlay = cs.id || '';
	play.textContent = 'Play';
	play.addEventListener('click', () => hooks.onPlay(cs));
	const share = document.createElement('button');
	share.type = 'button';
	share.className = 'dchat-btn';
	share.textContent = 'Share';
	share.addEventListener('click', () => hooks.onShare(cs));
	const rename = document.createElement('button');
	rename.type = 'button';
	rename.className = 'dchat-btn';
	rename.textContent = 'Rename';
	rename.addEventListener('click', () => hooks.onRename(cs));
	actions.append(play, share, rename);
	hooks.fillActions(actions, cs);

	const genreWrap = document.createElement('div');
	genreWrap.className = 'dchat-community-genre-wrap';
	hooks.bindGenre(genreWrap, cs);

	const comments = document.createElement('section');
	comments.className = 'gs-comm-comments';
	comments.setAttribute('aria-label', 'Comments');
	renderComments(comments, cs, hooks);

	body.append(nameRow, by, descWrap, actions, genreWrap, comments);
	card.append(stage, nav, body);
	container.appendChild(card);
	ensureDetails(container, cs, list);
}

if (typeof window !== 'undefined') {
	window.__gsCommunityShowScene = (id) => {
		const lists = [document.getElementById('dchat-community-list'), document.getElementById('dchat-community-genres-list')];
		for (const el of lists) {
			if (!el) continue;
			el._gsSceneId = id;
			el._gsRerender?.();
		}
	};
}
