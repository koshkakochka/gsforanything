// Chat and Chatbots: Astra can attach audio/video; Sol hides those controls.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

function loadPuppeteer() {
	const here = path.dirname(fileURLToPath(import.meta.url));
	const bundled = '/tmp/pw-agent/node_modules/puppeteer-core/package.json';
	if (fs.existsSync(bundled)) return createRequire(bundled)('puppeteer-core');
	const desktop = path.join(here, '../desktop-ui/node_modules/puppeteer-core/package.json');
	if (fs.existsSync(desktop)) return createRequire(desktop)('puppeteer-core');
	return createRequire(import.meta.url)('puppeteer-core');
}

const puppeteer = loadPuppeteer();
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../site-source');
const wav = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../chat-files/fixtures/tone.wav');

function contentType(file) {
	const ext = path.extname(file);
	if (ext === '.js' || ext === '.mjs') return 'text/javascript; charset=utf-8';
	if (ext === '.html') return 'text/html; charset=utf-8';
	if (ext === '.json') return 'application/json; charset=utf-8';
	if (ext === '.wav') return 'audio/wav';
	return 'application/octet-stream';
}

async function listen() {
	const uploads = [];
	const chats = [];
	const bots = [];
	const server = http.createServer((req, res) => {
		const url = new URL(req.url || '/', 'http://127.0.0.1');
		if (url.pathname === '/api/chat-media' && req.method === 'POST') {
			const chunks = [];
			req.on('data', (c) => chunks.push(c));
			req.on('end', () => {
				uploads.push({
					kind: req.headers['x-gs-media-kind'],
					name: req.headers['x-gs-filename'],
					bytes: Buffer.concat(chunks).length,
				});
				res.writeHead(200, { 'content-type': 'application/json' });
				res.end(JSON.stringify({ fileId: 'file-testaudio1', kind: req.headers['x-gs-media-kind'], mediaType: req.headers['content-type'], name: req.headers['x-gs-filename'] }));
			});
			return;
		}
		if (url.pathname.startsWith('/api/')) {
			let body = '';
			req.on('data', (c) => { body += c; });
			req.on('end', () => {
				if (url.pathname === '/api/chat' && req.method === 'POST') chats.push(JSON.parse(body || '{}'));
				if (url.pathname === '/api/chatbots' && req.method === 'POST') bots.push(JSON.parse(body || '{}'));
				res.writeHead(200, { 'content-type': 'application/json' });
				const payload = url.pathname === '/api/backends'
					? {
						backends: {
							'openai-sol': { label: 'GPT6.1 Sol', provider: 'openai', available: true },
							'openai-astra': { label: 'GPT6.3 Astra', provider: 'openai', available: true, audio: true, video: true },
							agent: { label: 'External agent', provider: 'agent', available: true },
						},
						default: 'openai-sol',
					}
					: url.pathname === '/api/prompts'
						? { systemPrompt: 's', fixCodePrompt: 'f', themePrompt: 't', chatPromptRequired: 'c', maxCustomPromptChars: 40000 }
						: url.pathname === '/api/chat' || url.pathname === '/api/chatbots'
							? { content: [{ text: 'heard it' }], text: 'heard it' }
							: { scenes: [], themes: [] };
				res.end(JSON.stringify(payload));
			});
			return;
		}
		const rel = decodeURIComponent(url.pathname === '/' ? '/index.html' : url.pathname);
		const file = path.normalize(path.join(root, rel));
		if (!file.startsWith(root) || !fs.existsSync(file) || !fs.statSync(file).isFile()) {
			res.writeHead(404); res.end('not found'); return;
		}
		res.writeHead(200, { 'content-type': contentType(file) });
		fs.createReadStream(file).pipe(res);
	});
	await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
	return { server, base: `http://127.0.0.1:${server.address().port}`, uploads, chats, bots };
}

test('Chat and Chatbots attach audio on Astra and hide it on Sol', { timeout: 120000 }, async () => {
	const { server, base, uploads, chats, bots } = await listen();
	const browser = await puppeteer.launch({
		executablePath: process.env.CHROME || '/usr/bin/google-chrome',
		headless: 'new',
		args: ['--no-sandbox', '--disable-dev-shm-usage', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
	});
	try {
		const page = await browser.newPage();
		await page.setViewport({ width: 1400, height: 900 });
		await page.goto(base + '/', { waitUntil: 'domcontentloaded', timeout: 90000 });
		await page.waitForFunction(() => document.getElementById('desktop-model-select')?.options.length > 0, { timeout: 60000 });
		await page.evaluate(() => {
			localStorage.setItem('gs.chatbots.model', 'openai-sol');
			localStorage.setItem('gs.chatbots.useAgent', '0');
		});
		await page.reload({ waitUntil: 'domcontentloaded', timeout: 90000 });
		await page.waitForFunction(() => document.getElementById('gs-chatbots-model')?.options.length > 0, { timeout: 60000 });

		await page.select('#desktop-model-select', 'openai-sol');
		const solChat = await page.evaluate(() => ({
			audioHidden: document.getElementById('desktop-record-audio')?.hidden,
			videoHidden: document.getElementById('desktop-record-video')?.hidden,
			note: document.getElementById('desktop-av-note')?.textContent || '',
			noteHidden: document.getElementById('desktop-av-note')?.hidden,
		}));
		assert.equal(solChat.audioHidden, true);
		assert.equal(solChat.videoHidden, true);
		assert.equal(solChat.noteHidden, false);
		assert.match(solChat.note, /GPT 6.3 Astra/);

		await page.select('#desktop-model-select', 'openai-astra');
		const astraChat = await page.evaluate(() => ({
			audioHidden: document.getElementById('desktop-record-audio')?.hidden,
			videoHidden: document.getElementById('desktop-record-video')?.hidden,
			noteHidden: document.getElementById('desktop-av-note')?.hidden,
		}));
		assert.equal(astraChat.audioHidden, false);
		assert.equal(astraChat.videoHidden, false);
		assert.equal(astraChat.noteHidden, true);

		const chatInput = await page.$('#desktop-attach-input');
		await chatInput.uploadFile(wav);
		await page.waitForFunction(() => document.querySelector('#desktop-attachments .dchat-attach-thumb[data-kind="audio"]'), { timeout: 15000 });
		await page.type('#desktop-chat-input', 'What is in this clip?');
		await page.$eval('#desktop-send-button', (el) => el.click());
		await page.waitForFunction(() => true);
		for (let i = 0; i < 40 && uploads.length === 0; i++) await new Promise((r) => setTimeout(r, 150));
		assert.equal(uploads.length >= 1, true, JSON.stringify(uploads));
		for (let i = 0; i < 40 && chats.length === 0; i++) await new Promise((r) => setTimeout(r, 150));
		assert.equal(chats.length >= 1, true, JSON.stringify(chats));
		assert.equal(chats.at(-1).backend, 'openai-astra');
		const chatContent = chats.at(-1).messages?.at(-1)?.content;
		assert.equal(Array.isArray(chatContent) && chatContent.some((part) => part.type === 'input_audio' && part.file_id === 'file-testaudio1'), true, JSON.stringify(chatContent));

		await page.$eval('.dchat-tab[data-tab="chatbots"]', (el) => el.click());
		await page.waitForFunction(() => document.getElementById('gs-chatbots-model')?.value, { timeout: 15000 });
		await page.select('#gs-chatbots-model', 'openai-sol');
		const solBots = await page.evaluate(() => ({
			audioHidden: document.getElementById('gs-chatbots-record-audio')?.hidden,
			videoHidden: document.getElementById('gs-chatbots-record-video')?.hidden,
			note: document.getElementById('gs-chatbots-av-note')?.textContent || '',
		}));
		assert.equal(solBots.audioHidden, true);
		assert.equal(solBots.videoHidden, true);
		assert.match(solBots.note, /GPT 6.3 Astra/);

		await page.select('#gs-chatbots-model', 'openai-astra');
		const astraBots = await page.evaluate(() => ({
			audioHidden: document.getElementById('gs-chatbots-record-audio')?.hidden,
			videoHidden: document.getElementById('gs-chatbots-record-video')?.hidden,
		}));
		assert.equal(astraBots.audioHidden, false);
		assert.equal(astraBots.videoHidden, false);

		await page.evaluate(() => {
			window.GS = window.GS || {};
			if (!window.GS.chatbots?.list?.()?.length) {
				window.GS.chatbots?.create?.({ name: 'Nova', systemPrompt: 'Be brief.' });
			}
		});
		const botInput = await page.$('#gs-chatbots-attach-input');
		await botInput.uploadFile(wav);
		await page.waitForFunction(() => document.querySelector('#gs-chatbots-attachments .dchat-attach-thumb[data-kind="audio"]'), { timeout: 15000 });
		await page.type('#gs-chatbots-input', 'What do you hear?');
		await page.$eval('#gs-chatbots-send', (el) => el.click());
		for (let i = 0; i < 40 && bots.length === 0; i++) await new Promise((r) => setTimeout(r, 150));
		assert.equal(bots.length >= 1, true, JSON.stringify({ bots, uploads }));
		assert.equal(bots.at(-1).model, 'openai-astra');
		assert.equal(bots.at(-1).messages?.at(-1)?.attachments?.some((att) => att.kind === 'audio' && att.fileId === 'file-testaudio1'), true, JSON.stringify(bots.at(-1)));

		await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
		const mobile = await page.evaluate(() => ({
			chatAudio: !!document.getElementById('desktop-record-audio'),
			botAudio: !!document.getElementById('gs-chatbots-record-audio'),
		}));
		assert.equal(mobile.chatAudio && mobile.botAudio, true);
	} finally {
		await browser.close();
		server.close();
	}
});
