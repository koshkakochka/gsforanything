// Community gallery: one full-height scene per snap. Wheel, trackpad and
// touch move a single scene. Prev/Next, arrow keys and "n of N" follow the
// visible slide. Backgrounds are solid (no backdrop-filter).

import { COMMENT_MAX, DISPLAY_NAME_MAX, COMMENT_NAME_STORAGE_KEY } from './communityComments.js';

const MODE_LABEL = { '2d': '2D', '2.5d': '2.5D', '3d': '3D' };
const WHEEL_LOCK_MS = 680;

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

function sheetHost() {
	return document.getElementById('dchat-community') || document.body;
}

function closeSheet() {
	document.querySelectorAll('.gs-comm-sheet').forEach((el) => el.remove());
}

function totalOf(container) {
	const n = container._gsTotal;
	if (Number.isFinite(n) && n > 0) return n;
	return (container._gsScenes || []).length;
}

function syncChrome(container, index) {
	const scenes = container._gsScenes || [];
	const total = totalOf(container);
	const i = Math.max(0, Math.min(Math.max(total, scenes.length) - 1, index));
	container._gsPage = i;
	container._gsSceneId = scenes[i]?.id || container._gsSceneId || '';
	const label = total ? `${i + 1} of ${total}` : '';
	container.querySelectorAll('.gs-comm-slide').forEach((slide) => {
		const n = Number(slide.dataset.index);
		slide.classList.toggle('active', n === i);
		const prev = slide.querySelector('[data-nav="prev"]');
		const next = slide.querySelector('[data-nav="next"]');
		const indicator = slide.querySelector('.gs-comm-indicator');
		if (indicator) indicator.textContent = label;
		if (prev) prev.disabled = i <= 0;
		if (next) next.disabled = total > 0 ? i >= total - 1 : n >= scenes.length - 1;
	});
	if (i >= scenes.length - 2) container._gsNearEnd?.();
	armPreviews(container, i);
	const cs = scenes[i];
	if (cs) {
		ensureDetails(container, cs);
		ensureComments(container, i);
	}
	return i;
}

function ensureComments(container, index) {
	const slide = container.querySelector(`.gs-comm-slide[data-index="${index}"]`);
	const cs = (container._gsScenes || [])[index];
	if (!slide || !cs || slide.dataset.comments === '1') return;
	slide.dataset.comments = '1';
	const host = slide.querySelector('.gs-comm-comments-inline');
	if (host) renderComments(host, cs, container._gsHooks);
}

function scrollToIndex(container, index, smooth) {
	const slides = container.querySelectorAll('.gs-comm-slide');
	const i = Math.max(0, Math.min(slides.length - 1, index));
	const slide = slides[i];
	if (!slide) return;
	container._gsLock = true;
	const top = slide.getBoundingClientRect().top - container.getBoundingClientRect().top + container.scrollTop;
	container.scrollTo({ top: Math.max(0, top), behavior: smooth ? 'smooth' : 'auto' });
	syncChrome(container, i);
	window.setTimeout(() => { container._gsLock = false; }, smooth ? WHEEL_LOCK_MS : 40);
}

function go(container, delta) {
	const scenes = container._gsScenes || [];
	const total = totalOf(container);
	const current = Number.isFinite(container._gsPage) ? container._gsPage : 0;
	const next = Math.max(0, Math.min(Math.max(total, scenes.length) - 1, current + delta));
	if (next === current) return;
	if (next >= container.querySelectorAll('.gs-comm-slide').length) {
		container._gsPendingIndex = next;
		container._gsNearEnd?.();
		return;
	}
	scrollToIndex(container, next, true);
}

let keysInstalled = false;
function installKeys() {
	if (keysInstalled || typeof window === 'undefined') return;
	keysInstalled = true;
	window.addEventListener('keydown', (e) => {
		const key = e.key;
		const forward = key === 'ArrowRight' || key === 'ArrowDown';
		const back = key === 'ArrowLeft' || key === 'ArrowUp';
		if (!forward && !back) {
			if (key === 'Escape') closeSheet();
			return;
		}
		if (e.altKey || e.metaKey || e.ctrlKey) return;
		if (typingTarget(e.target)) return;
		if (document.querySelector('.gs-comm-sheet')) return;
		const panel = document.getElementById('dchat-community');
		if (!panel || panel.offsetParent === null) return;
		const scroller = document.querySelector('.dchat-community-section.active .gs-comm-scroller');
		if (!scroller || !scroller.querySelector('.gs-comm-slide')) return;
		e.preventDefault();
		e.stopPropagation();
		go(scroller, forward ? 1 : -1);
	}, true);
}

function slideOffset(container, slide) {
	return slide.getBoundingClientRect().top - container.getBoundingClientRect().top + container.scrollTop;
}

function slideFits(container, slide) {
	return !!slide && slide.offsetHeight <= container.clientHeight + 4;
}

function indexAtScroll(container) {
	const slides = [...container.querySelectorAll('.gs-comm-slide')];
	const y = container.scrollTop + 24;
	let index = 0;
	for (let n = 0; n < slides.length; n++) {
		if (slideOffset(container, slides[n]) <= y) index = n;
	}
	return index;
}

function jumpScene(container, delta) {
	if (container._gsLock) return;
	container._gsLock = true;
	go(container, delta);
	window.setTimeout(() => { container._gsLock = false; }, WHEEL_LOCK_MS);
}

function bindTouch(container) {
	let startY = 0;
	let startTop = 0;
	let tracking = false;
	let fitted = false;
	container.addEventListener('pointerdown', (e) => {
		if (e.pointerType === 'mouse') return;
		const slides = [...container.querySelectorAll('.gs-comm-slide')];
		const slide = slides[indexAtScroll(container)];
		tracking = !!slide;
		fitted = slideFits(container, slide);
		startY = e.clientY;
		startTop = container.scrollTop;
	}, { passive: true });
	const end = (e) => {
		if (!tracking) return;
		tracking = false;
		const dy = startY - e.clientY;
		if (!fitted || Math.abs(dy) < 40) return;
		if (Math.abs(container.scrollTop - startTop) > container.clientHeight * 0.5) return;
		jumpScene(container, dy > 0 ? 1 : -1);
	};
	container.addEventListener('pointerup', end);
	container.addEventListener('pointercancel', () => { tracking = false; });
}

function bindWheel(container) {
	container.addEventListener('wheel', (e) => {
		if (!e.deltaY || !container.querySelector('.gs-comm-slide')) return;
		e.preventDefault();
		const slides = [...container.querySelectorAll('.gs-comm-slide')];
		const index = indexAtScroll(container);
		const slide = slides[index];
		if (!slide) return;
		if (slideFits(container, slide)) {
			jumpScene(container, e.deltaY > 0 ? 1 : -1);
			return;
		}
		const top = slideOffset(container, slide);
		const maxTop = Math.max(top, top + slide.offsetHeight - container.clientHeight);
		if (e.deltaY > 0) {
			if (container.scrollTop >= maxTop - 2) jumpScene(container, 1);
			else container.scrollTop = Math.min(maxTop, container.scrollTop + e.deltaY);
		} else if (container.scrollTop <= top + 2) {
			jumpScene(container, -1);
		} else {
			container.scrollTop = Math.max(top, container.scrollTop + e.deltaY);
		}
	}, { passive: false });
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
	for (const ev of ['pointerdown', 'touchstart']) form.addEventListener(ev, stop);

	let token = 0;
	const paint = (comments, count) => {
		cs._commentCount = count;
		list.replaceChildren();
		head.textContent = `Comments (${count})`;
		const opener = document.querySelector(`.gs-comm-comments-open[data-scene="${CSS.escape(cs.id || '')}"]`);
		if (opener) opener.textContent = `Comments (${count})`;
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
		if (!displayName) { name.focus(); return; }
		if (!value) { text.focus(); return; }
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

function openSheet(cs, hooks) {
	closeSheet();
	const sheet = document.createElement('div');
	sheet.className = 'gs-comm-sheet';
	sheet.setAttribute('role', 'dialog');
	sheet.setAttribute('aria-label', `Comments on ${cs.name || 'scene'}`);
	const bar = document.createElement('div');
	bar.className = 'gs-comm-sheet-bar';
	const title = document.createElement('strong');
	title.textContent = cs.name || 'Comments';
	const close = document.createElement('button');
	close.type = 'button';
	close.className = 'dchat-btn secondary';
	close.textContent = 'Close';
	close.addEventListener('click', closeSheet);
	bar.append(title, close);
	const body = document.createElement('div');
	body.className = 'gs-comm-sheet-body';
	renderComments(body, cs, hooks);
	sheet.append(bar, body);
	sheetHost().appendChild(sheet);
}

function ensureDetails(container, cs) {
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
			const slide = container.querySelector(`.gs-comm-slide[data-scene-id="${CSS.escape(cs.id)}"]`);
			if (slide) paintIdentity(slide, cs, container._gsHooks);
		})
		.catch(() => { cs._detailsLoaded = true; });
}

function paintIdentity(slide, cs, hooks) {
	const mode = modeOf(cs);
	const stage = slide.querySelector('.gs-comm-stage');
	if (stage && mode) {
		let badge = stage.querySelector('.gs-comm-badge');
		if (!badge) {
			badge = document.createElement('span');
			stage.appendChild(badge);
		}
		badge.className = `gs-comm-badge gs-comm-badge-${mode.replace('.', '')}`;
		badge.textContent = MODE_LABEL[mode];
	}
	const author = slide.querySelector('.gs-comm-author');
	if (author) author.textContent = `by ${cs.authorName || 'Anonymous'}`;
	const ta = slide.querySelector('.dchat-community-desc');
	if (ta && ta.readOnly && !ta.value && cs.description) {
		ta.value = cs.description;
		ta.classList.remove('is-empty');
	}
	const url = hooks?.thumbUrl?.(cs) || '';
	if (url && stage) ensurePreview(stage, cs, url);
}

function ensurePreview(stage, cs, url) {
	let img = stage.querySelector('img');
	if (!img) {
		img = document.createElement('img');
		img.alt = '';
		img.decoding = 'async';
		img.addEventListener('load', () => stage.classList.add('has-image'));
		img.addEventListener('error', () => { img.remove(); stage.classList.remove('has-image'); });
		stage.prepend(img);
	}
	if (img.dataset.src !== url && img.getAttribute('src') !== url) img.dataset.src = url;
	if (stage.dataset.near === '1' && img.getAttribute('src') !== url) img.src = url;
}

function armPreviews(container, index) {
	const hooks = container._gsHooks;
	container.querySelectorAll('.gs-comm-slide').forEach((slide) => {
		const n = Number(slide.dataset.index);
		const near = Math.abs(n - index) <= 1;
		slide.dataset.near = near ? '1' : '0';
		const stage = slide.querySelector('.gs-comm-stage');
		const img = stage?.querySelector('img');
		if (!near || !img?.dataset.src) return;
		if (img.getAttribute('src') !== img.dataset.src) img.src = img.dataset.src;
		if (!img.getAttribute('src')) {
			const cs = (container._gsScenes || [])[n];
			const live = cs && hooks?.liveThumb?.(cs);
			if (live) img.src = live;
		}
	});
}

function buildSlide(cs, index, hooks) {
	const slide = document.createElement('article');
	slide.className = 'dchat-scene-item dchat-community-scene gs-comm-pager gs-comm-slide';
	slide.dataset.sceneId = cs.id || '';
	slide.dataset.index = String(index);
	if (hooks.isActive(cs)) slide.classList.add('is-loaded');

	const inner = document.createElement('div');
	inner.className = 'gs-comm-slide-inner';

	const stage = document.createElement('div');
	stage.className = 'dchat-community-thumb gs-comm-stage';
	stage.tabIndex = 0;
	stage.setAttribute('role', 'img');
	stage.setAttribute('aria-label', `${cs.name || 'Scene'} preview`);
	const stored = hooks.thumbUrl(cs) || '';
	if (stored) ensurePreview(stage, cs, stored);
	const mode = modeOf(cs);
	if (mode) {
		const badge = document.createElement('span');
		badge.className = `gs-comm-badge gs-comm-badge-${mode.replace('.', '')}`;
		badge.textContent = MODE_LABEL[mode];
		stage.appendChild(badge);
	}
	stage.addEventListener('click', () => hooks.onPlay(cs));
	stage.addEventListener('keydown', (e) => { if (e.key === 'Enter') hooks.onPlay(cs); });

	const main = document.createElement('div');
	main.className = 'gs-comm-main';

	const nav = document.createElement('div');
	nav.className = 'gs-comm-nav';
	const prev = document.createElement('button');
	prev.type = 'button';
	prev.className = 'dchat-btn secondary gs-comm-nav-btn';
	prev.dataset.nav = 'prev';
	prev.textContent = 'Prev';
	prev.addEventListener('click', () => go(slide.parentElement, -1));
	const indicator = document.createElement('span');
	indicator.className = 'gs-comm-indicator';
	const next = document.createElement('button');
	next.type = 'button';
	next.className = 'dchat-btn secondary gs-comm-nav-btn';
	next.dataset.nav = 'next';
	next.textContent = 'Next';
	next.addEventListener('click', () => go(slide.parentElement, 1));
	nav.append(prev, indicator, next);

	const nameRow = document.createElement('div');
	nameRow.className = 'dchat-scene-info dchat-community-scene-name-row';
	const title = document.createElement('h2');
	title.className = 'dchat-scene-name gs-comm-title';
	title.textContent = cs.name || 'Untitled';
	title.title = (cs.name || '') + (cs.id ? ` (${cs.id})` : '');
	nameRow.appendChild(title);
	hooks.appendDates(nameRow, cs);

	const by = document.createElement('p');
	by.className = 'gs-comm-author';
	by.textContent = `by ${cs.authorName || 'Anonymous'}`;

	const descWrap = document.createElement('div');
	descWrap.className = 'dchat-community-desc-wrap';
	hooks.bindDescription(descWrap, cs);

	const genreWrap = document.createElement('div');
	genreWrap.className = 'dchat-community-genre-wrap';
	hooks.bindGenre(genreWrap, cs);

	const comments = document.createElement('section');
	comments.className = 'gs-comm-comments gs-comm-comments-inline';
	comments.setAttribute('aria-label', 'Comments');

	main.append(nav, nameRow, by, descWrap, genreWrap, comments);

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
	const opener = document.createElement('button');
	opener.type = 'button';
	opener.className = 'dchat-btn gs-comm-comments-open';
	opener.dataset.scene = cs.id || '';
	opener.textContent = Number.isFinite(cs._commentCount) ? `Comments (${cs._commentCount})` : 'Comments';
	opener.addEventListener('click', () => openSheet(cs, hooks));
	actions.append(play, share, rename, opener);
	hooks.fillActions(actions, cs);

	inner.append(stage, main, actions);
	slide.appendChild(inner);
	return slide;
}

function bindScroller(container) {
	if (container._gsBound) return;
	container._gsBound = true;
	bindWheel(container);
	bindTouch(container);
	container.addEventListener('scroll', () => {
		if (container._gsLock) return;
		const index = indexAtScroll(container);
		if (index !== container._gsPage) syncChrome(container, index);
		else armPreviews(container, index);
	}, { passive: true });
	container._gsObserver = new IntersectionObserver((entries) => {
		entries.forEach((entry) => {
			if (entry.isIntersecting) entry.target.dataset.near = '1';
		});
		armPreviews(container, Number(container._gsPage) || 0);
	}, { root: container, rootMargin: '100% 0px', threshold: 0.01 });
	if (typeof ResizeObserver === 'function') {
		container._gsResize = new ResizeObserver(() => {
			const i = Number(container._gsPage) || 0;
			const slide = container.querySelectorAll('.gs-comm-slide')[i];
			if (!slide || !slideFits(container, slide)) return;
			const top = slideOffset(container, slide);
			if (Math.abs(container.scrollTop - top) > 2) container.scrollTo({ top: Math.max(0, top), behavior: 'auto' });
		});
		container._gsResize.observe(container);
	}
}

function observeSlides(container) {
	const observer = container._gsObserver;
	if (!observer) return;
	container.querySelectorAll('.gs-comm-slide').forEach((slide) => observer.observe(slide));
}

function finishBuild(container, smoothPending) {
	bindScroller(container);
	observeSlides(container);
	const scenes = container._gsScenes || [];
	let index = 0;
	if (Number.isFinite(container._gsPendingIndex)) {
		index = container._gsPendingIndex;
		container._gsPendingIndex = null;
	} else if (container._gsSceneId) {
		const found = scenes.findIndex((s) => s && s.id === container._gsSceneId);
		if (found >= 0) index = found;
	}
	const mounted = container.querySelectorAll('.gs-comm-slide').length;
	if (index >= mounted) {
		container._gsPendingIndex = index;
		container._gsNearEnd?.();
		index = Math.max(0, mounted - 1);
	}
	scrollToIndex(container, index, !!smoothPending);
	syncChrome(container, index);
}

/**
 * hooks: thumbUrl, isActive, isOwner, onPlay, onShare, onRename, bindDescription,
 * bindGenre, appendDates, fillActions, ownerHeaders, liveThumb, emptyText,
 * totalCount, onNearEnd
 */
export function renderCommunityPager(container, scenes, hooks) {
	installKeys();
	if (!container) return;
	const list = Array.isArray(scenes) ? scenes : [];
	const prev = container._gsIds || [];
	const ids = list.map((s) => (s && s.id) || '');
	const extended = prev.length > 0 && ids.length >= prev.length && prev.every((id, i) => id === ids[i]);
	const hasSlides = !!container.querySelector('.gs-comm-slide');
	container._gsScenes = list;
	container._gsIds = ids;
	container._gsHooks = hooks;
	container._gsTotal = Number.isFinite(hooks.totalCount) ? hooks.totalCount : list.length;
	container._gsNearEnd = hooks.onNearEnd;
	container._gsRerender = () => renderCommunityPager(container, container._gsScenes || [], container._gsHooks || hooks);
	container.classList.add('gs-comm-scroller');

	if (!list.length) {
		closeSheet();
		container.classList.remove('gs-comm-scroller');
		container.replaceChildren();
		const empty = document.createElement('div');
		empty.className = 'dchat-scene-empty';
		empty.textContent = hooks.emptyText || 'No community scenes yet. Be the first to upload one!';
		container.appendChild(empty);
		container._gsIds = [];
		return;
	}

	if (extended && hasSlides) {
		for (let i = prev.length; i < list.length; i++) container.appendChild(buildSlide(list[i], i, hooks));
		observeSlides(container);
		const pending = container._gsPendingIndex;
		syncChrome(container, Number.isFinite(container._gsPage) ? container._gsPage : 0);
		if (Number.isFinite(pending) && pending < container.querySelectorAll('.gs-comm-slide').length) {
			container._gsPendingIndex = null;
			scrollToIndex(container, pending, true);
		}
		return;
	}

	container.replaceChildren();
	list.forEach((cs, i) => container.appendChild(buildSlide(cs, i, hooks)));
	finishBuild(container, false);
}

if (typeof window !== 'undefined') {
	window.__gsCommunityShowScene = (id) => {
		const lists = [document.getElementById('dchat-community-list'), document.getElementById('dchat-community-genres-list')];
		for (const el of lists) {
			if (!el) continue;
			el._gsSceneId = id;
			const scenes = el._gsScenes || [];
			const index = scenes.findIndex((s) => s && s.id === id);
			if (index >= 0 && el.querySelector('.gs-comm-slide')) {
				if (index >= el.querySelectorAll('.gs-comm-slide').length) {
					el._gsPendingIndex = index;
					el._gsNearEnd?.();
				} else {
					scrollToIndex(el, index, true);
				}
			} else {
				el._gsRerender?.();
			}
		}
	};
}
