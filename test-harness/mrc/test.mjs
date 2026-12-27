// MRC browser checks: default off, UI, modes, capture toggle, cfg, mocked XR pose.
// BASE=https://localhost:3555 node test.mjs
import fs from 'fs';
import puppeteer from 'puppeteer-core';

const BASE = process.env.BASE || 'https://localhost:3555';
const SHOT_DIR = process.env.SHOT_DIR || '/tmp/gs-mrc-shots';
fs.mkdirSync(SHOT_DIR, { recursive: true });
const IWER = fs.readFileSync(new URL('./node_modules/iwer/build/iwer.min.js', import.meta.url), 'utf8');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let pass = 0, fail = 0;
const check = (n, ok, d = '') => { ok ? pass++ : fail++; console.log(`${ok ? 'PASS' : 'FAIL'} ${n}${!ok && d !== '' ? '  — ' + (typeof d === 'string' ? d : JSON.stringify(d)) : ''}`); };

const b = await puppeteer.launch({
	executablePath: '/usr/bin/google-chrome',
	headless: 'new',
	args: ['--ignore-certificate-errors', '--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'],
});

async function openPage({ viewport, xr = false } = {}) {
	const p = await b.newPage();
	const errors = [];
	p.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
	p.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push('console: ' + m.text()); });
	await p.setViewport(viewport || { width: 1280, height: 900 });
	await p.evaluateOnNewDocument(() => {
		window.__gum = 0;
		const md = navigator.mediaDevices;
		if (md?.getUserMedia) {
			const real = md.getUserMedia.bind(md);
			md.getUserMedia = async (c) => { window.__gum++; return real(c); };
		}
	});
	if (xr) await p.evaluateOnNewDocument(IWER + '\n;window.__xrDevice = new IWER.XRDevice(IWER.metaQuest3); window.__xrDevice.installRuntime({ forceInstall: true });');
	await p.setRequestInterception(true);
	p.on('request', (req) => {
		const u = new URL(req.url());
		if (u.pathname.startsWith('/api/')) return req.respond({ status: 200, contentType: 'application/json', body: u.pathname === '/api/community-scenes' ? '{"scenes":[]}' : (u.pathname === '/api/backends' ? '{"backends":{"claude":{"label":"Claude","provider":"claude","available":true}},"default":"claude"}' : '{}') });
		req.continue();
	});
	await p.goto(BASE + '/', { waitUntil: 'networkidle2', timeout: 90000 });
	await p.waitForFunction(() => typeof window.gsSelectTab === 'function' && window.gsMrc);
	await sleep(500);
	return { p, errors };
}

{
	const { p, errors } = await openPage();
	const off = await p.evaluate(() => ({
		enabled: window.gsMrc.isEnabled(),
		stats: window.gsMrc.stats(),
		gum: window.__gum,
		checked: document.getElementById('dchat-mrc-enabled')?.checked,
		bodyHidden: document.getElementById('dchat-mrc-body')?.hidden,
		stored: localStorage.getItem('gs.mrc.v1'),
	}));
	check('MRC is off by default', off.enabled === false && off.checked === false && off.bodyHidden === true, off);
	check('default off: no extra MRC passes', (off.stats.extraPasses || 0) === 0, off.stats);
	check('default off: webcam is not requested', off.gum === 0 && off.stats.webcamRequested === 0, off);

	await p.evaluate(() => window.gsSelectTab('render'));
	await sleep(250);
	const ui = await p.evaluate(() => ({
		panel: document.getElementById('dchat-panel-render')?.classList.contains('active'),
		section: !!document.getElementById('dchat-mrc'),
		mode: !!document.getElementById('dchat-mrc-mode'),
		importBtn: !!document.getElementById('dchat-mrc-import'),
		exportBtn: !!document.getElementById('dchat-mrc-export'),
		capture: !!document.getElementById('dchat-mrc-capture'),
	}));
	check('Render tab shows Mixed Reality Capture controls', ui.panel && ui.section && ui.mode && ui.importBtn && ui.exportBtn && ui.capture, ui);

	await p.click('#dchat-mrc-enabled');
	await p.waitForFunction(() => (window.renderer?.domElement?.width || 0) > 2 && window.gsMrc?.stats?.().extraPasses > 0, { timeout: 8000 }).catch(() => {});
	await sleep(400);
	const on = await p.evaluate(() => ({
		enabled: window.gsMrc.isEnabled(),
		bodyHidden: document.getElementById('dchat-mrc-body')?.hidden,
		stats: window.gsMrc.stats(),
		gum: window.__gum,
		stored: JSON.parse(localStorage.getItem('gs.mrc.v1') || '{}'),
	}));
	check('enabling MRC shows calibration controls and persists', on.enabled && on.bodyHidden === false && on.stored.enabled === true, on);
	check('spectator preview runs extra MRC passes', (on.stats.extraPasses || 0) > 0, on.stats);
	check('enabling MRC still does not open the webcam', on.gum === 0, on);

	await p.select('#dchat-mrc-mode', 'quad');
	await p.evaluate(() => window.gsRequestFrames?.(800));
	await sleep(500);
	const quad = await p.evaluate(() => ({
		mode: window.gsMrc.state().mode,
		sample: window.gsMrc.sampleLayout(),
		stats: window.gsMrc.stats(),
	}));
	check('mode switch to Quad-View', quad.mode === 'quad' && (quad.stats.extraPasses || 0) >= 4, quad.stats);
	const mask = quad.sample?.mask;
	const fg = quad.sample?.foreground;
	check('Quad-View foreground quadrant is chroma green on an empty foreground', fg && fg.g > 200 && fg.r < 40 && fg.b < 40, fg);
	check('Quad-View mask is black where the foreground is empty', mask && (mask.r + mask.g + mask.b) < 40, mask);

	await p.evaluate(() => {
		window.gsMrc.importCfgText('x=0.4\ny=1.55\nz=2.4\nrx=-5\nry=8\nrz=0\nfov=65\nnear=0.05\nfar=90\n');
		window.gsMrc.syncUi();
	});
	const imported = await p.evaluate(() => ({
		x: document.getElementById('dchat-mrc-x')?.value,
		fov: document.getElementById('dchat-mrc-fov')?.value,
		state: window.gsMrc.state(),
		exported: window.gsMrc.exportCfg({ download: false }),
	}));
	check('cfg import updates calibration fields', Number(imported.x) === 0.4 && Number(imported.fov) === 65 && imported.state.z === 2.4, imported);
	check('cfg export writes SteamVR keys', /x=0\.4/.test(imported.exported) && /fov=65/.test(imported.exported) && /ry=8/.test(imported.exported), imported.exported);

	await p.evaluate(() => { window.gsMrc.setMockHmd({ x: 0, y: 1.6, z: 0 }); window.gsRequestFrames?.(500); });
	await sleep(300);
	const split = await p.evaluate(() => window.gsMrc.state().splitDistance);
	check('depth-plane split uses camera→HMD distance', split > 1.5 && split < 4, split);

	await p.click('#dchat-mrc-capture');
	await sleep(200);
	const cap = await p.evaluate(() => ({
		capture: document.body.classList.contains('gs-mrc-capture'),
		chat: getComputedStyle(document.getElementById('desktop-chat')).display,
		exitHidden: document.getElementById('gs-mrc-exit-capture')?.hidden,
		mode: window.gsMrc.isCaptureMode(),
	}));
	check('Capture Mode hides editor chrome', cap.capture && cap.chat === 'none' && cap.mode && cap.exitHidden === false, cap);
	await p.keyboard.press('Escape');
	await sleep(200);
	const capOff = await p.evaluate(() => ({
		capture: document.body.classList.contains('gs-mrc-capture'),
		mode: window.gsMrc.isCaptureMode(),
	}));
	check('Esc leaves Capture Mode', !capOff.capture && !capOff.mode, capOff);

	await p.select('#dchat-mrc-mode', 'webcam');
	await sleep(300);
	const beforeCam = await p.evaluate(() => ({
		mode: window.gsMrc.state().mode,
		gum: window.__gum,
		chromaVisible: document.getElementById('dchat-mrc-chroma-block')?.hidden === false,
	}));
	check('webcam mode shows chroma controls without opening the camera yet', beforeCam.mode === 'webcam' && beforeCam.gum === 0 && beforeCam.chromaVisible, beforeCam);
	await p.click('#dchat-mrc-webcam');
	await sleep(800);
	const cam = await p.evaluate(() => ({
		mode: window.gsMrc.state().mode,
		gum: window.__gum,
		active: window.gsMrc.state().webcamActive,
	}));
	check('Start webcam requests the camera only after that click', cam.mode === 'webcam' && cam.gum >= 1 && cam.active, cam);
	await p.evaluate(() => window.gsRequestFrames?.(800));
	await sleep(500);
	const keyed = await p.evaluate(() => {
		const c = renderer.domElement;
		const probe = document.createElement('canvas');
		probe.width = c.width; probe.height = c.height;
		const ctx = probe.getContext('2d');
		ctx.drawImage(c, 0, 0);
		const d = ctx.getImageData(200, 200, 1, 1).data;
		return { r: d[0], g: d[1], b: d[2] };
	});
	check('webcam chroma key punches the green feed so the 3D background shows', !(keyed.g > 200 && keyed.r < 40 && keyed.b < 40), keyed);

	await p.screenshot({ path: `${SHOT_DIR}/desktop-mrc-render-tab.png` });
	check('no console errors (desktop)', errors.length === 0, errors);
	await p.close();
}

{
	const { p, errors } = await openPage({ viewport: { width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 2 } });
	await p.evaluate(() => window.gsSelectTab('render'));
	await sleep(250);
	const ui = await p.evaluate(() => {
		const en = document.getElementById('dchat-mrc-enabled');
		return { panel: document.getElementById('dchat-panel-render')?.classList.contains('active'), hasMrc: !!en };
	});
	check('Phone: Render tab still opens with MRC controls present', ui.panel && ui.hasMrc, ui);
	check('no console errors (phone)', errors.length === 0, errors);
	await p.close();
}

{
	const { p, errors } = await openPage({ viewport: { width: 1400, height: 900 }, xr: true });
	await p.evaluate(() => { const d = window.__xrDevice; d.position.set(0, 1.6, 0); d.quaternion.set(0, 0, 0, 1); window.gsXrMode.set('vr'); });
	await p.click('#XRButton').catch(() => {});
	for (let i = 0; i < 40 && !(await p.evaluate(() => window.renderer?.xr?.isPresenting)); i++) await sleep(250);
	const presenting = await p.evaluate(() => !!window.renderer?.xr?.isPresenting);
	check('[VR] in an IWER Quest 3 VR session', presenting);
	if (presenting) {
		await p.evaluate(() => {
			window.gsMrc.setEnabled(true);
			window.gsMrc.setMode('spectator');
			window.gsMrc.setMockHmd({ x: 0.1, y: 1.6, z: 0 });
			window.gsMrc.syncUi();
		});
		await p.waitForFunction(() => window.gsMrc?.stats?.().extraPasses > 0, { timeout: 8000 }).catch(() => {});
		await sleep(400);
		const st = await p.evaluate(() => ({
			presenting: renderer.xr.isPresenting,
			enabled: window.gsMrc.isEnabled(),
			passes: window.gsMrc.stats().extraPasses,
			split: window.gsMrc.state().splitDistance,
			gum: window.__gum,
		}));
		check('[VR] MRC render loop runs without ending the XR session', st.presenting && st.enabled && st.passes > 0, st);
		check('[VR] mocked HMD pose feeds the depth split', st.split > 0.5, st);
		check('[VR] spectator MRC does not request the webcam', st.gum === 0, st);
		await p.evaluate(() => window.gsMrc.setMode('quad'));
		await sleep(500);
		const quad = await p.evaluate(() => ({ presenting: renderer.xr.isPresenting, mode: window.gsMrc.state().mode, passes: window.gsMrc.stats().extraPasses }));
		check('[VR] Quad-View keeps the headset session', quad.presenting && quad.mode === 'quad' && quad.passes >= 4, quad);
	}
	check('[VR] no console errors', errors.length === 0, errors);
	await p.close();
}

await b.close();
console.log(`${pass}/${pass + fail} passed`);
process.exit(fail ? 1 : 0);
