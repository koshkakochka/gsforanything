// Community store: an App Store-style storefront. Home is a featured scene
// plus horizontal shelves. A genre, search, or date filter shows a grid.
// A tile opens a scene page with Play and comments. Backgrounds are solid.

import { COMMENT_MAX, DISPLAY_NAME_MAX, COMMENT_NAME_STORAGE_KEY } from './communityComments.js';
import { formatGenre, storeCategoryById, storeCategoryOf, STORE_CATEGORIES, STORE_OTHER } from './sceneGenre.js';

const MODE_LABEL = { '2d': '2D', '2.5d': '2.5D', '3d': '3D' };
const STORE_PAGE_SIZE = 10;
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

function typingTarget(el) {
	if (!el || !el.closest) return false;
	return !!el.closest('input, textarea, select, [contenteditable="true"]');
}

const SHELF_LIMIT = 8;
const DATE_FILTERS = { week: 7, month: 31, year: 366 };

function createdTime(cs) {
	const t = Date.parse(cs?.createdAt || '');
	return Number.isFinite(t) ? t : 0;
}

function createdLabel(cs) {
	const t = createdTime(cs);
	if (!t) return { text: '', title: '' };
	const date = new Date(t);
	let text = '';
	try {
		text = date.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
	} catch { text = ''; }
	let title = text;
	try {
		title = date.toLocaleString(undefined, { dateStyle: 'full', timeStyle: 'short' });
	} catch { /* the short date is already the hover text */ }
	return { text, title };
}

function authorOf(cs) {
	return (cs && (cs.ownerName || cs.authorName || cs.ownerHandle)) || 'Anonymous';
}

function inDateRange(cs, when) {
	const days = DATE_FILTERS[when];
	if (!days) return true;
	const t = createdTime(cs);
	if (!t) return false;
	return Date.now() - t <= days * 86400000;
}

function sortScenes(list, order) {
	const copy = list.slice();
	copy.sort((a, b) => {
		const d = createdTime(a) - createdTime(b);
		if (d !== 0) return order === 'oldest' ? d : -d;
		const id = String(a?.id || '').localeCompare(String(b?.id || ''));
		return order === 'oldest' ? id : -id;
	});
	return copy;
}

function storeState(container) {
	if (!container._gsStore) container._gsStore = { detailId: '', chip: 'all', grid: false, page: 0 };
	if (!Number.isFinite(container._gsStore.page) || container._gsStore.page < 0) container._gsStore.page = 0;
	return container._gsStore;
}

function resetStorePage(container) {
	if (container) storeState(container).page = 0;
}

function releaseStorePreviews(container) {
	if (!container) return;
	container._gsPreviewEpoch = (container._gsPreviewEpoch || 0) + 1;
	for (const img of container.querySelectorAll('img')) {
		img.onload = null;
		img.onerror = null;
		img.removeAttribute('src');
	}
}

function readOrder() {
	const pressed = document.querySelector('#gs-store-order button[aria-pressed="true"]');
	return pressed && pressed.dataset.order === 'oldest' ? 'oldest' : 'newest';
}

function readWhen() {
	const sel = document.getElementById('gs-store-when');
	return sel && DATE_FILTERS[sel.value] ? sel.value : '';
}

function readQuery() {
	const input = document.getElementById('gs-store-search');
	return input ? input.value.trim() : '';
}

function matchesQuery(cs, query) {
	if (!query) return true;
	const cat = storeCategoryOf(cs);
	const hay = `${cs.name || ''} ${cs.authorName || ''} ${cs.description || ''} ${cat.label} ${formatGenre(cs)}`.toLowerCase();
	return hay.includes(query.toLowerCase());
}

function visibleScenes(container) {
	const scenes = (container._gsScenes || []).filter((cs) => cs);
	if (container._gsHooks?.serverPaged) return scenes;
	const state = storeState(container);
	const query = readQuery();
	let list = scenes.filter((cs) => inDateRange(cs, readWhen()) && matchesQuery(cs, query));
	if (state.chip && state.chip !== 'all' && state.chip !== 'featured') {
		list = list.filter((cs) => storeCategoryOf(cs).id === state.chip);
	}
	return sortScenes(list, readOrder());
}

function requestStoreQuery(container) {
	if (container?._gsHooks?.onQuery) container._gsHooks.onQuery();
	else rerenderStore();
}

function wantsGrid(container) {
	const state = storeState(container);
	if (state.detailId) return false;
	if (state.chip === 'featured' && !readQuery() && !readWhen()) return false;
	return true;
}

function rerenderStore() {
	const list = document.getElementById('dchat-community-list');
	list?._gsRerender?.();
}

let keysInstalled = false;
function installStoreKeys() {
	if (keysInstalled || typeof window === 'undefined') return;
	keysInstalled = true;
	window.addEventListener('keydown', (e) => {
		if (e.key !== 'Escape' || e.altKey || e.metaKey || e.ctrlKey) return;
		if (typingTarget(e.target)) return;
		const list = document.getElementById('dchat-community-list');
		if (!list || list.offsetParent === null || !storeState(list).detailId) return;
		e.preventDefault();
		storeState(list).detailId = '';
		list._gsRerender?.();
	});
}

function bindStoreChrome() {
	const bar = document.getElementById('gs-store-bar');
	if (!bar || bar.dataset.bound === '1') return;
	bar.dataset.bound = '1';
	const search = document.getElementById('gs-store-search');
	const when = document.getElementById('gs-store-when');
	if (search) search.addEventListener('input', () => {
		const list = document.getElementById('dchat-community-list');
		if (list) {
			storeState(list).detailId = '';
			resetStorePage(list);
		}
		clearTimeout(search._gsTimer);
		search._gsTimer = setTimeout(() => requestStoreQuery(list), 180);
	});
	if (when) when.addEventListener('change', () => {
		const list = document.getElementById('dchat-community-list');
		if (list) {
			storeState(list).detailId = '';
			resetStorePage(list);
		}
		requestStoreQuery(list);
	});
	document.querySelectorAll('#gs-store-order button').forEach((btn) => {
		btn.addEventListener('click', () => {
			document.querySelectorAll('#gs-store-order button').forEach((b) => {
				const on = b === btn;
				b.classList.toggle('active', on);
				b.setAttribute('aria-pressed', on ? 'true' : 'false');
			});
			const list = document.getElementById('dchat-community-list');
			if (list) {
				storeState(list).detailId = '';
				resetStorePage(list);
			}
			requestStoreQuery(list);
		});
	});
	const chips = document.getElementById('gs-store-chips');
	if (!chips || chips.childElementCount) return;
	const add = (id, label) => {
		const b = document.createElement('button');
		b.type = 'button';
		b.className = 'gs-store-chip';
		b.dataset.cat = id;
		b.textContent = label;
		b.setAttribute('role', 'tab');
		b.addEventListener('click', () => {
			const list = document.getElementById('dchat-community-list');
			if (!list) return;
			const state = storeState(list);
			state.chip = id;
			state.grid = false;
			state.detailId = '';
			state.page = 0;
			requestStoreQuery(list);
		});
		chips.appendChild(b);
	};
	add('featured', 'Featured');
	add('all', 'All');
	for (const c of STORE_CATEGORIES) add(c.id, c.label);
	add(STORE_OTHER.id, STORE_OTHER.label);
}

function paintChips(active) {
	document.querySelectorAll('#gs-store-chips .gs-store-chip').forEach((b) => {
		const on = b.dataset.cat === active;
		b.classList.toggle('active', on);
		b.setAttribute('aria-selected', on ? 'true' : 'false');
	});
}

function artBox(cs, hooks, { eager = false, epoch = 0, host = null } = {}) {
	const art = document.createElement('div');
	art.className = 'dchat-community-thumb gs-store-art';
	const mode = modeOf(cs);
	if (mode) {
		const badge = document.createElement('span');
		badge.className = `gs-comm-badge gs-comm-badge-${mode.replace('.', '')}`;
		badge.textContent = MODE_LABEL[mode];
		art.appendChild(badge);
	}
	const url = hooks?.thumbUrl?.(cs) || '';
	if (url) {
		const img = document.createElement('img');
		img.alt = '';
		img.decoding = 'async';
		img.loading = eager ? 'eager' : 'lazy';
		img.dataset.sceneId = cs.id || '';
		const current = () => img.isConnected && (!host || (host._gsPreviewEpoch || 0) === epoch);
		img.addEventListener('load', () => { if (current()) art.classList.add('has-image'); });
		img.addEventListener('error', () => {
			if (!current()) return;
			img.remove();
			art.classList.remove('has-image');
		});
		img.src = url;
		art.appendChild(img);
	}
	return art;
}

function openDetail(container, id) {
	storeState(container).detailId = id || '';
	container._gsRerender?.();
	container.scrollTop = 0;
}

function createdEl(cs, className) {
	const when = document.createElement('span');
	when.className = className;
	const label = createdLabel(cs);
	when.textContent = label.text || 'Unknown date';
	if (label.title) when.title = label.title;
	if (cs.createdAt) when.dataset.created = cs.createdAt;
	return when;
}

function makeTile(cs, hooks, container) {
	const btn = document.createElement('button');
	btn.type = 'button';
	btn.className = 'gs-store-tile dchat-community-scene';
	btn.dataset.sceneId = cs.id || '';
	if (cs.createdAt) btn.dataset.created = cs.createdAt;
	const cat = storeCategoryOf(cs);
	btn.appendChild(artBox(cs, hooks, { eager: true, epoch: container?._gsPreviewEpoch || 0, host: container }));
	const name = document.createElement('span');
	name.className = 'gs-store-tile-name';
	name.textContent = cs.name || 'Untitled';
	const meta = document.createElement('span');
	meta.className = 'gs-store-tile-meta';
	meta.textContent = `by ${authorOf(cs)} · ${cat.label}`;
	btn.append(name, meta, createdEl(cs, 'gs-store-tile-when'));
	btn.addEventListener('click', () => openDetail(container, cs.id));
	return btn;
}

function shelf(title, scenes, hooks, container, onSeeAll) {
	const block = document.createElement('section');
	block.className = 'gs-store-shelf';
	const head = document.createElement('div');
	head.className = 'gs-store-shelf-head';
	const h = document.createElement('h3');
	h.textContent = title;
	head.appendChild(h);
	if (onSeeAll && scenes.length > SHELF_LIMIT) {
		const see = document.createElement('button');
		see.type = 'button';
		see.className = 'gs-store-seeall';
		see.textContent = 'See All';
		see.addEventListener('click', onSeeAll);
		head.appendChild(see);
	}
	const row = document.createElement('div');
	row.className = 'gs-store-shelf-row';
	row.setAttribute('tabindex', '0');
	row.setAttribute('aria-label', title);
	for (const cs of scenes.slice(0, SHELF_LIMIT)) row.appendChild(makeTile(cs, hooks, container));
	block.append(head, row);
	return block;
}

function renderHero(parent, cs, hooks, container) {
	const hero = document.createElement('article');
	hero.className = 'gs-store-hero';
	const art = artBox(cs, hooks, { eager: true, epoch: container?._gsPreviewEpoch || 0, host: container });
	art.classList.add('gs-store-hero-art');
	art.tabIndex = 0;
	art.setAttribute('role', 'link');
	art.setAttribute('aria-label', `Open ${cs.name || 'scene'}`);
	const open = () => openDetail(container, cs.id);
	art.addEventListener('click', open);
	art.addEventListener('keydown', (e) => {
		if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(); }
	});
	const copy = document.createElement('div');
	copy.className = 'gs-store-hero-copy';
	const kicker = document.createElement('p');
	kicker.className = 'gs-store-kicker';
	kicker.textContent = 'Featured';
	const title = document.createElement('h2');
	title.className = 'gs-store-hero-title';
	title.textContent = cs.name || 'Untitled';
	const by = document.createElement('p');
	by.className = 'gs-store-byline';
	const cat = storeCategoryOf(cs);
	const made = createdLabel(cs);
	by.textContent = `by ${authorOf(cs)} · ${cat.label}${made.text ? ` · ${made.text}` : ''}`;
	if (made.title) by.title = made.title;
	const blurb = document.createElement('p');
	blurb.className = 'gs-store-blurb';
	const desc = String(cs.description || '').trim();
	blurb.textContent = desc ? desc.slice(0, 180) : 'A community scene, ready to play.';
	const row = document.createElement('div');
	row.className = 'gs-store-hero-actions';
	const play = document.createElement('button');
	play.type = 'button';
	play.className = 'dchat-btn accent gs-store-play gs-comm-play';
	play.textContent = 'Play';
	play.addEventListener('click', () => hooks.onPlay(cs));
	const view = document.createElement('button');
	view.type = 'button';
	view.className = 'dchat-btn secondary';
	view.textContent = 'View';
	view.addEventListener('click', open);
	row.append(play, view);
	copy.append(kicker, title, by, blurb, row);
	hero.append(art, copy);
	parent.appendChild(hero);
}

function renderHome(container, scenes, hooks) {
	const home = document.createElement('div');
	home.className = 'gs-store-home';
	const newest = sortScenes(scenes, 'newest');
	const featured = newest.find((cs) => hooks.thumbUrl(cs)) || newest[0];
	if (featured) renderHero(home, featured, hooks, container);
	const noteworthy = newest.filter((cs) => cs !== featured);
	if (noteworthy.length) {
		home.appendChild(shelf('New & Noteworthy', noteworthy, hooks, container, () => {
			const state = storeState(container);
			state.chip = 'all';
			state.detailId = '';
			state.page = 0;
			requestStoreQuery(container);
		}));
	}
	const groups = new Map();
	for (const cs of newest) {
		const cat = storeCategoryOf(cs);
		if (!groups.has(cat.id)) groups.set(cat.id, []);
		groups.get(cat.id).push(cs);
	}
	const order = [...STORE_CATEGORIES.map((c) => c.id), STORE_OTHER.id];
	for (const id of order) {
		const items = groups.get(id);
		if (!items || !items.length) continue;
		const label = storeCategoryById(id).label;
		home.appendChild(shelf(label, items, hooks, container, () => {
			const state = storeState(container);
			state.chip = id;
			state.grid = false;
			state.detailId = '';
			state.page = 0;
			requestStoreQuery(container);
		}));
	}
	return home;
}

function gridTitle(container) {
	const state = storeState(container);
	const query = readQuery();
	const when = readWhen();
	const parts = [];
	const wholeCatalog = !state.chip || state.chip === 'all' || state.chip === 'featured';
	if (wholeCatalog) parts.push(readOrder() === 'oldest' ? 'All · Oldest first' : 'All · Newest first');
	else parts.push(storeCategoryById(state.chip).label);
	if (when) parts.push({ week: 'This week', month: 'This month', year: 'This year' }[when]);
	if (query) parts.push(`“${query}”`);
	return parts.join(' · ');
}

function pageCount(total) {
	return Math.max(1, Math.ceil(Math.max(0, total) / STORE_PAGE_SIZE));
}

function renderPager(container, page, pages) {
	const nav = document.createElement('nav');
	nav.className = 'gs-store-pager';
	nav.setAttribute('aria-label', 'Scene pages');
	const go = (nextPage) => {
		storeState(container).page = nextPage;
		container.scrollTop = 0;
		if (container._gsHooks?.onPage) container._gsHooks.onPage(nextPage + 1);
		else container._gsRerender?.();
	};
	const prev = document.createElement('button');
	prev.type = 'button';
	prev.className = 'dchat-btn secondary gs-store-page-prev';
	prev.textContent = 'Prev';
	prev.disabled = page <= 0;
	prev.addEventListener('click', () => {
		if (storeState(container).page <= 0) return;
		go(storeState(container).page - 1);
	});
	const label = document.createElement('span');
	label.className = 'gs-store-page-label';
	label.textContent = `Page ${page + 1} of ${pages}`;
	const next = document.createElement('button');
	next.type = 'button';
	next.className = 'dchat-btn secondary gs-store-page-next';
	next.textContent = 'Next';
	next.disabled = page >= pages - 1;
	next.addEventListener('click', () => {
		const state = storeState(container);
		if (state.page >= pages - 1) return;
		go(state.page + 1);
	});
	nav.append(prev, label, next);
	return nav;
}

function renderGrid(container, scenes, hooks) {
	const wrap = document.createElement('div');
	wrap.className = 'gs-store-grid-wrap';
	const head = document.createElement('div');
	head.className = 'gs-store-shelf-head';
	const h = document.createElement('h2');
	h.textContent = gridTitle(container);
	const loaded = (container._gsScenes || []).length;
	const total = Number(hooks.totalCount) || loaded;
	const count = document.createElement('span');
	count.className = 'gs-store-count';
	count.textContent = total === 1 ? '1 scene' : `${total} scenes`;
	head.append(h, count);
	const state = storeState(container);
	const serverPaged = !!hooks.serverPaged;
	const pages = serverPaged ? Math.max(1, Number(hooks.totalPages) || 1) : pageCount(scenes.length);
	if (serverPaged) state.page = Math.max(0, (Number(hooks.page) || 1) - 1);
	if (state.page >= pages) state.page = pages - 1;
	const start = serverPaged ? 0 : state.page * STORE_PAGE_SIZE;
	const pageScenes = serverPaged ? scenes.slice(0, STORE_PAGE_SIZE) : scenes.slice(start, start + STORE_PAGE_SIZE);
	const grid = document.createElement('div');
	grid.className = 'gs-store-grid';
	grid.dataset.order = readOrder();
	grid.dataset.loaded = String(loaded);
	grid.dataset.total = String(total);
	grid.dataset.page = String(state.page + 1);
	grid.dataset.pages = String(pages);
	if (!scenes.length) {
		const empty = document.createElement('p');
		empty.className = 'dchat-scene-empty';
		empty.textContent = 'Nothing matches. Try another genre, date, or search.';
		wrap.append(head, empty);
		return wrap;
	}
	for (const cs of pageScenes) grid.appendChild(makeTile(cs, hooks, container));
	wrap.append(head, grid);
	if ((serverPaged ? total : scenes.length) > STORE_PAGE_SIZE) wrap.appendChild(renderPager(container, state.page, pages));
	return wrap;
}

function mountCategorySelect(parent, cs, hooks) {
	const field = document.createElement('label');
	field.className = 'gs-store-genre-field';
	const cap = document.createElement('span');
	cap.textContent = 'Genre';
	const sel = document.createElement('select');
	sel.className = 'gs-genre-select';
	sel.setAttribute('aria-label', 'Genre');
	const cat = storeCategoryOf(cs);
	const add = (id, label) => {
		const opt = document.createElement('option');
		opt.value = id;
		opt.textContent = label;
		sel.appendChild(opt);
	};
	for (const c of STORE_CATEGORIES) add(c.id, c.label);
	add(STORE_OTHER.id, STORE_OTHER.label);
	sel.value = cat.id;
	const hint = document.createElement('span');
	hint.className = 'gs-store-suggest';
	if (cat.inferred) hint.textContent = 'Suggested from the title';
	else if (formatGenre(cs) && formatGenre(cs) !== 'Uncategorized' && formatGenre(cs) !== cat.label) hint.textContent = formatGenre(cs);
	let saving = false;
	sel.addEventListener('change', async () => {
		if (saving || typeof hooks.onGenre !== 'function') return;
		const next = storeCategoryById(sel.value);
		saving = true;
		sel.disabled = true;
		const ok = await hooks.onGenre(cs, next.storage);
		saving = false;
		sel.disabled = false;
		if (!ok) sel.value = storeCategoryOf(cs).id;
		else hint.textContent = '';
	});
	const stop = (e) => e.stopPropagation();
	sel.addEventListener('pointerdown', stop);
	field.append(cap, sel);
	parent.append(field, hint);
}

function renderDetail(container, cs, hooks) {
	const page = document.createElement('article');
	page.className = 'gs-store-detail gs-comm-slide';
	const back = document.createElement('button');
	back.type = 'button';
	back.className = 'gs-store-back';
	back.setAttribute('aria-label', 'Back to store');
	const backIcon = document.createElement('span');
	backIcon.className = 'gs-store-back-icon';
	backIcon.setAttribute('aria-hidden', 'true');
	backIcon.textContent = '←';
	const backLabel = document.createElement('span');
	backLabel.textContent = 'Back to store';
	back.append(backIcon, backLabel);
	back.addEventListener('click', () => {
		storeState(container).detailId = '';
		rerenderStore();
	});
	const layout = document.createElement('div');
	layout.className = 'gs-store-detail-layout';
	const art = artBox(cs, hooks, { eager: true, epoch: container?._gsPreviewEpoch || 0, host: container });
	art.classList.add('gs-store-detail-art');
	const main = document.createElement('div');
	main.className = 'gs-store-detail-main gs-comm-main';
	const title = document.createElement('h2');
	title.className = 'gs-store-detail-title gs-comm-title';
	title.textContent = cs.name || 'Untitled';
	const by = document.createElement('p');
	by.className = 'gs-store-byline gs-comm-author';
	by.textContent = `by ${authorOf(cs)}`;
	const created = document.createElement('p');
	created.className = 'gs-store-created';
	const made = createdLabel(cs);
	created.textContent = made.text ? `Created ${made.text}` : 'Created date unknown';
	if (made.title) created.title = made.title;
	if (cs.createdAt) created.dataset.created = cs.createdAt;
	const dates = document.createElement('div');
	hooks.appendDates?.(dates, cs);
	const genreRow = document.createElement('div');
	genreRow.className = 'gs-store-genre-row';
	if (hooks.isOwner?.(cs)) mountCategorySelect(genreRow, cs, hooks);
	else {
		const genre = document.createElement('p');
		genre.className = 'gs-store-genre-label';
		genre.textContent = storeCategoryOf(cs).label;
		genreRow.appendChild(genre);
	}
	const actions = document.createElement('div');
	actions.className = 'dchat-scene-actions dchat-community-scene-actions-row gs-store-actions';
	const play = document.createElement('button');
	play.type = 'button';
	play.className = 'dchat-btn accent gs-store-play gs-comm-play';
	play.textContent = 'Play';
	play.addEventListener('click', () => hooks.onPlay(cs));
	const share = document.createElement('button');
	share.type = 'button';
	share.className = 'dchat-btn';
	share.textContent = 'Share';
	share.addEventListener('click', () => hooks.onShare(cs));
	actions.append(play, share);
	if (hooks.isOwner?.(cs)) {
		const rename = document.createElement('button');
		rename.type = 'button';
		rename.className = 'dchat-btn';
		rename.dataset.communityRename = cs.id || '';
		rename.textContent = 'Rename';
		rename.addEventListener('click', () => hooks.onRename(cs));
		actions.appendChild(rename);
	}
	hooks.fillActions?.(actions, cs);
	const descWrap = document.createElement('div');
	descWrap.className = 'dchat-community-desc-wrap';
	hooks.bindDescription?.(descWrap, cs);
	const comments = document.createElement('section');
	comments.className = 'gs-comm-comments gs-comm-comments-inline';
	comments.setAttribute('aria-label', 'Comments');
	main.append(title, by, created, dates, genreRow, actions, descWrap, comments);
	layout.append(art, main);
	page.append(back, layout);
	renderComments(comments, cs, hooks);
	return page;
}

function renderStoreBody(container, hooks) {
	const state = storeState(container);
	const scenes = visibleScenes(container);
	paintChips(state.chip || 'all');
	if (state.detailId) {
		const cs = (container._gsScenes || []).find((s) => s && s.id === state.detailId);
		if (cs) return renderDetail(container, cs, hooks);
		state.detailId = '';
	}
	if (!scenes.length) {
		const empty = document.createElement('div');
		empty.className = 'dchat-scene-empty';
		empty.textContent = (container._gsScenes || []).length
			? 'Nothing matches. Try another genre, date, or search.'
			: (hooks.emptyText || 'No community scenes yet. Be the first to upload one!');
		return empty;
	}
	if (wantsGrid(container)) return renderGrid(container, scenes, hooks);
	return renderHome(container, scenes, hooks);
}

/**
 * hooks: thumbUrl, isActive, isOwner, onPlay, onShare, onRename, onGenre,
 * bindDescription, appendDates, fillActions, ownerHeaders, emptyText, onNearEnd
 */
export function renderCommunityPager(container, scenes, hooks) {
	installStoreKeys();
	bindStoreChrome();
	if (!container) return;
	const list = Array.isArray(scenes) ? scenes : [];
	const prevTop = container.scrollTop;
	const prevShown = container._gsShownDetail || '';
	container._gsScenes = list;
	container._gsHooks = hooks;
	container._gsRerender = () => renderCommunityPager(container, container._gsScenes || [], container._gsHooks || hooks);
	container.classList.add('gs-store');
	container.classList.remove('gs-comm-scroller');
	releaseStorePreviews(container);
	const view = renderStoreBody(container, hooks);
	const shown = storeState(container).detailId || '';
	container._gsShownDetail = shown;
	container.replaceChildren(view);
	container.scrollTop = shown === prevShown ? prevTop : 0;
}

if (typeof window !== 'undefined') {
	window.__gsCommunityShowScene = (id) => {
		const el = document.getElementById('dchat-community-list');
		if (!el) return;
		storeState(el).detailId = id || '';
		if (el._gsRerender) el._gsRerender();
		else el._gsPendingDetail = id;
	};
}
