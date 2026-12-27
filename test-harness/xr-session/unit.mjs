// XRButton immersive-vr session creation: mode-specific features, fallback,
// in-flight lock, and cleanup. node unit.mjs
import { XRButton, sessionOptionsFor } from '../../site-source/threejsAddons/XRButton.js';

let pass = 0, fail = 0;
const check = (name, ok, detail = '') => {
	if (ok) pass++;
	else fail++;
	console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${ok || detail === '' ? '' : ' — ' + (typeof detail === 'string' ? detail : JSON.stringify(detail))}`);
};

function installDom() {
	const makeEl = (tag) => {
		const el = {
			tagName: String(tag).toUpperCase(),
			style: {},
			classList: { add() {} },
			textContent: '',
			id: '',
			onclick: null,
			onmouseenter: null,
			onmouseleave: null,
		};
		return el;
	};
	globalThis.document = {
		createElement: makeEl,
		location: { href: 'https://localhost/' },
	};
	globalThis.window = { isSecureContext: true };
}

function makeSession(features = ['local-floor']) {
	const listeners = { end: [] };
	return {
		enabledFeatures: features,
		ended: false,
		addEventListener(type, fn) { (listeners[type] ||= []).push(fn); },
		removeEventListener(type, fn) { listeners[type] = (listeners[type] || []).filter((f) => f !== fn); },
		async end() {
			this.ended = true;
			for (const fn of [...(listeners.end || [])]) fn();
		},
	};
}

function makeRenderer({ setSession } = {}) {
	return {
		xr: {
			referenceSpace: null,
			session: null,
			setReferenceSpaceType(type) { this.referenceSpace = type; },
			async setSession(session) {
				if (setSession) return setSession(session);
				this.session = session;
			},
		},
	};
}

async function readyButton(renderer, sessionInit, xr) {
	Object.defineProperty(globalThis, 'navigator', { value: { xr }, configurable: true });
	const button = XRButton.createButton(renderer, sessionInit);
	for (let i = 0; i < 20 && !button.onclick; i++) await Promise.resolve();
	if (!button.onclick) throw new Error('XRButton did not become ready');
	return button;
}

installDom();

{
	const vr = sessionOptionsFor('immersive-vr', {
		optionalFeatures: ['hit-test', 'dom-overlay', 'hand-tracking'],
		domOverlay: { root: { id: 'overlay-root' } },
		requiredFeatures: ['local-floor'],
	}, false);
	check('immersive-vr omits domOverlay', vr.domOverlay === undefined, vr);
	check('immersive-vr omits AR-only optional features', !(vr.optionalFeatures || []).includes('dom-overlay') && !(vr.optionalFeatures || []).includes('hit-test'), vr);
	check('immersive-vr keeps hand-tracking as optional', (vr.optionalFeatures || []).includes('hand-tracking'), vr);
	check('immersive-vr does not require local-floor', !(vr.requiredFeatures || []).includes('local-floor'), vr);
	check('immersive-vr still asks for local-floor optionally', (vr.optionalFeatures || []).includes('local-floor'), vr);

	const ar = sessionOptionsFor('immersive-ar', {
		optionalFeatures: ['hit-test', 'dom-overlay', 'hand-tracking'],
		domOverlay: { root: { id: 'overlay-root' } },
	}, false);
	check('immersive-ar keeps dom-overlay and hit-test', (ar.optionalFeatures || []).includes('dom-overlay') && (ar.optionalFeatures || []).includes('hit-test'), ar);
	check('immersive-ar keeps the domOverlay root', ar.domOverlay && ar.domOverlay.root && ar.domOverlay.root.id === 'overlay-root', ar);
}

{
	const calls = [];
	const session = makeSession();
	const renderer = makeRenderer();
	const button = await readyButton(renderer, {
		optionalFeatures: ['hit-test', 'dom-overlay', 'hand-tracking'],
		domOverlay: { root: { id: 'overlay-root' } },
		getMode: () => 'immersive-vr',
	}, {
		isSessionSupported: async (m) => m === 'immersive-vr' || m === 'immersive-ar',
		requestSession: async (mode, init) => { calls.push({ mode, init }); return session; },
	});
	button.onclick();
	await Promise.resolve();
	await Promise.resolve();
	await new Promise((r) => setTimeout(r, 0));
	check('ENTER VR requestSession mode is immersive-vr', calls.length === 1 && calls[0].mode === 'immersive-vr', calls);
	check('ENTER VR request has no dom-overlay or domOverlay', calls[0] && !(calls[0].init.optionalFeatures || []).includes('dom-overlay') && calls[0].init.domOverlay === undefined, calls[0]);
	check('successful VR start sets EXIT VR and local-floor', button.textContent === 'EXIT VR' && renderer.xr.referenceSpace === 'local-floor' && renderer.xr.session === session, { text: button.textContent, space: renderer.xr.referenceSpace });
}

{
	const calls = [];
	const session = makeSession(['local']);
	const renderer = makeRenderer();
	const button = await readyButton(renderer, { getMode: () => 'immersive-vr' }, {
		isSessionSupported: async () => true,
		requestSession: async (mode, init) => {
			calls.push({ mode, init });
			if (calls.length === 1) throw new DOMException('The specified session configuration is not supported.', 'NotSupportedError');
			return session;
		},
	});
	button.onclick();
	await new Promise((r) => setTimeout(r, 0));
	await Promise.resolve();
	check('NotSupportedError retries requestSession once', calls.length === 2, calls);
	check('fallback request is a minimal immersive-vr config', calls[1] && calls[1].mode === 'immersive-vr' && !(calls[1].init.requiredFeatures || []).length && (calls[1].init.optionalFeatures || []).join() === 'local-floor' && calls[1].init.domOverlay === undefined, calls[1]);
	check('fallback success still enters VR', button.textContent === 'EXIT VR' && renderer.xr.session === session, { text: button.textContent });
	check('missing local-floor falls back to local reference space', renderer.xr.referenceSpace === 'local', renderer.xr.referenceSpace);
}

{
	let calls = 0;
	let release;
	const pending = new Promise((resolve) => { release = resolve; });
	const session = makeSession();
	const renderer = makeRenderer();
	const button = await readyButton(renderer, { getMode: () => 'immersive-vr' }, {
		isSessionSupported: async () => true,
		requestSession: async () => { calls++; return pending; },
	});
	button.onclick();
	button.onclick();
	button.onclick();
	await Promise.resolve();
	check('in-flight lock ignores extra Enter VR clicks', calls === 1, calls);
	release(session);
	await new Promise((r) => setTimeout(r, 0));
	await Promise.resolve();
	check('session starts after the in-flight request resolves', button.textContent === 'EXIT VR', button.textContent);
}

{
	const calls = [];
	const session = makeSession();
	let setCalls = 0;
	const renderer = makeRenderer({
		setSession: async () => {
			setCalls++;
			throw new Error('makeXRCompatible failed');
		},
	});
	const errors = [];
	const button = await readyButton(renderer, {
		getMode: () => 'immersive-vr',
		onSessionError: (err) => errors.push(err),
	}, {
		isSessionSupported: async () => true,
		requestSession: async (mode, init) => { calls.push({ mode, init }); return session; },
	});
	button.onclick();
	await new Promise((r) => setTimeout(r, 0));
	await Promise.resolve();
	check('setSession failure ends the dangling XR session', session.ended === true, { ended: session.ended, setCalls });
	check('setSession failure reports onSessionError', errors.length === 1 && /makeXRCompatible/.test(errors[0].message), errors);
	check('button returns to ENTER VR after setSession failure', button.textContent === 'ENTER VR', button.textContent);

	session.ended = false;
	renderer.xr.setSession = async (s) => { renderer.xr.session = s; };
	button.onclick();
	await new Promise((r) => setTimeout(r, 0));
	await Promise.resolve();
	check('a later click can requestSession again after cleanup', calls.length === 2 && button.textContent === 'EXIT VR', { calls: calls.length, text: button.textContent });
}

{
	const session = makeSession();
	const renderer = makeRenderer();
	const button = await readyButton(renderer, { getMode: () => 'immersive-vr' }, {
		isSessionSupported: async () => true,
		requestSession: async () => session,
	});
	button.onclick();
	await new Promise((r) => setTimeout(r, 0));
	await Promise.resolve();
	await session.end();
	check('session end clears EXIT VR and tracking', button.textContent === 'ENTER VR', button.textContent);
	const calls = [];
	navigator.xr.requestSession = async (mode, init) => { calls.push({ mode, init }); return makeSession(); };
	button.onclick();
	await new Promise((r) => setTimeout(r, 0));
	await Promise.resolve();
	check('after end, Enter VR can start a new session', calls.length === 1 && button.textContent === 'EXIT VR', { calls: calls.length, text: button.textContent });
}

{
	const errors = [];
	const renderer = makeRenderer();
	const button = await readyButton(renderer, {
		getMode: () => 'immersive-vr',
		onSessionError: (err, mode) => errors.push({ name: err.name, mode }),
	}, {
		isSessionSupported: async () => true,
		requestSession: async () => { throw new DOMException('There is already an active, immersive XRSession.', 'InvalidStateError'); },
	});
	button.onclick();
	await new Promise((r) => setTimeout(r, 0));
	await Promise.resolve();
	check('InvalidStateError is not retried as a fallback', errors.length === 1 && errors[0].name === 'InvalidStateError' && errors[0].mode === 'immersive-vr', errors);
	check('InvalidStateError leaves the button on ENTER VR', button.textContent === 'ENTER VR', button.textContent);
}

console.log(`\n${pass}/${pass + fail} passed`);
process.exit(fail ? 1 : 0);
