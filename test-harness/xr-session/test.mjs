// Live GS Enter VR requestSession config with a mocked navigator.xr.
// BASE=https://localhost:3566 node test.mjs
import puppeteer from 'puppeteer-core';

const BASE = process.env.BASE || 'https://localhost:3566';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let pass = 0, fail = 0;
const check = (n, ok, d = '') => { ok ? pass++ : fail++; console.log(`${ok ? 'PASS' : 'FAIL'} ${n}${!ok && d !== '' ? '  — ' + (typeof d === 'string' ? d : JSON.stringify(d)) : ''}`); };

async function open({ requestImpl } = {}) {
	const b = await puppeteer.launch({
		executablePath: '/usr/bin/google-chrome',
		headless: 'new',
		args: ['--ignore-certificate-errors', '--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
	});
	const p = await b.newPage();
	const errors = [];
	p.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
	p.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push('console: ' + m.text()); });
	p.on('dialog', (d) => { errors.push('native dialog: ' + d.message()); d.dismiss().catch(() => {}); });
	await p.setViewport({ width: 1280, height: 900 });
	await p.evaluateOnNewDocument((impl) => {
		window.__xrRequests = [];
		window.__xrImpl = impl;
		const xr = new EventTarget();
		xr.isSessionSupported = async (m) => m === 'immersive-vr' || m === 'immersive-ar';
		xr.requestSession = async (mode, init) => {
			window.__xrRequests.push({ mode, init: JSON.parse(JSON.stringify(init || {})) });
			if (window.__xrImpl === 'reject-not-supported') throw new DOMException('The specified session configuration is not supported.', 'NotSupportedError');
			if (window.__xrImpl === 'reject-invalid-state') throw new DOMException('There is already an active, immersive XRSession.', 'InvalidStateError');
			if (window.__xrImpl === 'hang') return new Promise(() => {});
			throw new DOMException('mock: no headset', 'NotSupportedError');
		};
		Object.defineProperty(navigator, 'xr', { value: xr, configurable: true });
	}, requestImpl || 'reject-not-supported');
	await p.setRequestInterception(true);
	p.on('request', (req) => {
		const u = new URL(req.url());
		if (u.pathname.startsWith('/api/')) return req.respond({ status: 200, contentType: 'application/json', body: u.pathname === '/api/community-scenes' ? '{"scenes":[]}' : (u.pathname === '/api/backends' ? '{"backends":{"claude":{"label":"Claude","provider":"claude","available":true}},"default":"claude"}' : '{}') });
		req.continue();
	});
	await p.goto(BASE + '/', { waitUntil: 'networkidle2', timeout: 90000 });
	await p.waitForFunction(() => document.getElementById('XRButton') && /ENTER VR/.test(document.getElementById('XRButton').textContent));
	await sleep(400);
	return { b, p, errors };
}

{
	const { b, p, errors } = await open({ requestImpl: 'reject-not-supported' });
	await p.click('#XRButton');
	await sleep(600);
	const reqs = await p.evaluate(() => window.__xrRequests);
	check('Enter VR asks for immersive-vr', reqs.length >= 1 && reqs[0].mode === 'immersive-vr', reqs);
	check('immersive-vr init has no dom-overlay', reqs[0] && !(reqs[0].init.optionalFeatures || []).includes('dom-overlay') && !(reqs[0].init.requiredFeatures || []).includes('dom-overlay'), reqs[0]);
	check('immersive-vr init has no hit-test or domOverlay', reqs[0] && !(reqs[0].init.optionalFeatures || []).includes('hit-test') && reqs[0].init.domOverlay === undefined, reqs[0]);
	check('immersive-vr does not require local-floor', reqs[0] && !(reqs[0].init.requiredFeatures || []).includes('local-floor'), reqs[0]);
	check('NotSupportedError retries with a minimal config', reqs.length === 2 && reqs[1].mode === 'immersive-vr' && !(reqs[1].init.requiredFeatures || []).length && (reqs[1].init.optionalFeatures || []).join() === 'local-floor', reqs);
	await p.waitForFunction(() => /Could not start VR|OpenXR runtime/i.test(document.getElementById('gs-dialog-message')?.textContent || document.getElementById('gs-dialog')?.innerText || ''), { timeout: 5000 }).catch(() => {});
	const dialog = await p.evaluate(() => document.getElementById('gs-dialog-message')?.textContent || document.getElementById('gs-dialog')?.innerText || '');
	check('failed PCVR start shows an in-app message', /OpenXR runtime|Could not start VR/i.test(dialog), dialog.slice(0, 400));
	check('no native dialogs or page errors', errors.length === 0, errors.slice(0, 4));
	await b.close();
}

{
	const { b, p, errors } = await open({ requestImpl: 'hang' });
	await p.click('#XRButton');
	await p.click('#XRButton');
	await p.click('#XRButton');
	await sleep(400);
	const n = await p.evaluate(() => window.__xrRequests.length);
	check('rapid Enter VR clicks issue one requestSession', n === 1, n);
	check('no native dialogs or page errors', errors.length === 0, errors.slice(0, 4));
	await b.close();
}

{
	const { b, p } = await open({ requestImpl: 'reject-not-supported' });
	await p.click('#gs-xr-mode [data-xr-mode="ar"]').catch(() => {});
	await sleep(200);
	await p.evaluate(() => window.gsXrMode.set('ar'));
	await sleep(200);
	await p.click('#XRButton');
	await sleep(600);
	const reqs = await p.evaluate(() => window.__xrRequests);
	check('Enter AR still requests immersive-ar', reqs.length >= 1 && reqs[0].mode === 'immersive-ar', reqs);
	check('immersive-ar still asks for dom-overlay', reqs[0] && (reqs[0].init.optionalFeatures || []).includes('dom-overlay'), reqs[0]);
	await b.close();
}

console.log(`\n${pass}/${pass + fail} passed`);
process.exit(fail ? 1 : 0);
