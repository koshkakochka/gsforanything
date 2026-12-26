// Headless YouTube dependency: default off, lazy iframe_api, toggle, player
// helpers, Data API proxy, cleanup on Full reset, desktop and mobile layout.
//   node test-harness/youtube/browser.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

function loadPuppeteer() {
	const candidates = [
		path.resolve(path.dirname(fileURLToPath(import.meta.url)), 'node_modules/puppeteer-core/package.json'),
		path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../model-gen/node_modules/puppeteer-core/package.json'),
		path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../desktop-ui/node_modules/puppeteer-core/package.json'),
	];
	for (const file of candidates) {
		if (fs.existsSync(file)) return createRequire(file)('puppeteer-core');
	}
	throw new Error('puppeteer-core is not installed');
}
const puppeteer = loadPuppeteer();
const site = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../site-source');

function contentType(file) {
	const ext = path.extname(file);
	if (ext === '.js' || ext === '.mjs') return 'text/javascript; charset=utf-8';
	if (ext === '.html') return 'text/html; charset=utf-8';
	if (ext === '.json') return 'application/json; charset=utf-8';
	if (ext === '.css') return 'text/css; charset=utf-8';
	if (ext === '.wasm') return 'application/wasm';
	return 'application/octet-stream';
}

async function listen() {
	const searches = [];
	const server = http.createServer((req, res) => {
		const url = new URL(req.url || '/', 'http://127.0.0.1');
		if (url.pathname === '/api/youtube') {
			res.writeHead(200, { 'content-type': 'application/json' });
			res.end(JSON.stringify({ configured: true, iframe: true, dataApi: true }));
			return;
		}
		if (url.pathname === '/api/youtube/search') {
			searches.push(url.searchParams.get('q'));
			res.writeHead(200, { 'content-type': 'application/json' });
			res.end(JSON.stringify({ items: [{ id: 'dQw4w9wgGcQ', title: 'Mock video', kind: 'video' }], cached: false }));
			return;
		}
		if (url.pathname.startsWith('/api/')) {
			res.writeHead(200, { 'content-type': 'application/json' });
			const body = url.pathname === '/api/backends'
				? { backends: { claude: { label: 'Claude', provider: 'claude', available: true } }, default: 'claude' }
				: url.pathname === '/api/prompts'
					? { systemPrompt: 's', fixCodePrompt: 'f', themePrompt: 't', chatPromptRequired: 'c', maxCustomPromptChars: 40000 }
					: { scenes: [], themes: [] };
			res.end(JSON.stringify(body));
			return;
		}
		const rel = decodeURIComponent(url.pathname === '/' ? '/index.html' : url.pathname);
		const file = path.normalize(path.join(site, rel));
		if (!file.startsWith(site) || !fs.existsSync(file) || !fs.statSync(file).isFile()) {
			res.writeHead(404); res.end('not found'); return;
		}
		res.writeHead(200, { 'content-type': contentType(file) });
		fs.createReadStream(file).pipe(res);
	});
	await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
	return { server, base: `http://127.0.0.1:${server.address().port}`, searches };
}

async function installFakeYt(page) {
	await page.evaluate(() => {
		window.__ytLoads = window.__ytLoads || 0;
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
				const iframe = document.createElement('iframe');
				iframe.dataset.gsFakeYt = '1';
				el.replaceWith?.(iframe);
				this.iframe = iframe;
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
			getDuration() { return 90; }
			getVideoData() { return { video_id: this.videoId }; }
			loadVideoById(id) { this.videoId = id; }
			cueVideoById(id) { this.videoId = id; }
			loadPlaylist() {}
			nextVideo() {}
			previousVideo() {}
			addEventListener(name, fn) { this.listeners.push([name, fn]); }
			removeEventListener() {}
			getIframe() { return this.iframe; }
			destroy() { this.destroyed = true; this.iframe?.remove(); }
		}
		window.YT = { Player: FakePlayer };
	});
}

test('YouTube dependency stays off, lazy, and cleans up', { timeout: 120000 }, async () => {
	const { server, base, searches } = await listen();
	const browser = await puppeteer.launch({
		executablePath: process.env.CHROME || '/usr/bin/google-chrome',
		headless: 'new',
		args: ['--no-sandbox', '--disable-dev-shm-usage', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
	});
	const errors = [];
	const iframeApi = [];
	try {
		const page = await browser.newPage();
		page.on('pageerror', (err) => errors.push(err.message));
		page.on('request', (req) => {
			if (req.url().includes('youtube.com/iframe_api')) iframeApi.push(req.url());
		});
		await page.setViewport({ width: 1280, height: 800 });
		await page.goto(base + '/', { waitUntil: 'domcontentloaded', timeout: 90000 });
		await page.waitForFunction(() => window.GS_DEPS && window.GS?.youtube && window.gsSelectTab, { timeout: 30000 });

		const fresh = await page.evaluate(() => ({
			enabled: GS_DEPS.isEnabled('youtube'),
			status: GS_DEPS.status('youtube'),
			listed: GS_DEPS.list.some((d) => d.id === 'youtube' && d.defaultEnabled === false),
			scripts: [...document.scripts].some((s) => (s.src || '').includes('youtube.com/iframe_api')),
		}));
		assert.equal(fresh.enabled, false);
		assert.equal(fresh.status, 'idle');
		assert.equal(fresh.listed, true);
		assert.equal(fresh.scripts, false);
		assert.equal(iframeApi.length, 0);

		await assert.rejects(() => page.evaluate(() => GS.youtube.search('cats')), /Dependencies tab/);

		await page.evaluate(() => window.gsSelectTab('deps'));
		await page.waitForSelector('.dchat-dep[data-dep="youtube"]');
		const row = await page.evaluate(() => {
			const el = document.querySelector('.dchat-dep[data-dep="youtube"]');
			const box = el.querySelector('[data-dep-toggle]');
			return { name: el.querySelector('.dchat-dep-name')?.textContent, checked: !!box?.checked };
		});
		assert.equal(row.name, 'YouTube API');
		assert.equal(row.checked, false);

		await page.setViewport({ width: 390, height: 844 });
		const mobile = await page.evaluate(() => {
			const el = document.querySelector('.dchat-dep[data-dep="youtube"]');
			const r = el.getBoundingClientRect();
			return { w: Math.round(r.width), h: Math.round(r.height), visible: r.width > 40 && r.height > 20 };
		});
		assert.equal(mobile.visible, true);
		await page.setViewport({ width: 1280, height: 800 });

		await page.click('.dchat-dep[data-dep="youtube"] [data-dep-toggle]');
		const on = await page.evaluate(() => GS_DEPS.isEnabled('youtube'));
		assert.equal(on, true);
		assert.equal(iframeApi.length, 0, 'turning the dependency on does not load iframe_api yet');

		await installFakeYt(page);
		const played = await page.evaluate(async () => {
			const host = document.createElement('div');
			host.id = 'yt-host';
			document.body.appendChild(host);
			const player = await GS.youtube.createPlayer(host, { videoId: 'dQw4w9wgGcQ', volume: 25 });
			player.play();
			player.seek(8);
			player.mute();
			const found = await GS.youtube.search('mock');
			return {
				state: player.getState(),
				time: player.getCurrentTime(),
				muted: player.isMuted(),
				volume: player.getVolume(),
				count: GS.youtube.players().length,
				title: found.items[0].title,
			};
		});
		assert.equal(played.state, 1);
		assert.equal(played.time, 8);
		assert.equal(played.muted, true);
		assert.equal(played.volume, 25);
		assert.equal(played.count, 1);
		assert.equal(played.title, 'Mock video');
		assert.equal(searches.at(-1), 'mock');

		await page.evaluate(() => {
			const ed = document.getElementById('dchat-code-editor');
			if (ed) {
				ed.value = '';
				ed.dispatchEvent(new Event('input', { bubbles: true }));
			}
			document.getElementById('dchat-code-reset')?.click();
		});
		await page.waitForFunction(() => (window.GS?.youtube?.players?.() || []).length === 0, { timeout: 10000 });
		const gone = await page.evaluate(() => ({
			players: GS.youtube.players().length,
			iframes: document.querySelectorAll('iframe[data-gs-fake-yt]').length,
		}));
		assert.equal(gone.players, 0);
		assert.equal(gone.iframes, 0);
		assert.deepEqual(errors, []);
	} finally {
		await browser.close();
		await new Promise((resolve) => server.close(resolve));
	}
});
