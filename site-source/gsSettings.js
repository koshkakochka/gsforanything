// Registers every user-facing GS setting and menu action with settingsRegistry.js.
//
// Every new setting or menu action must be registered in installGsSettings
// in the same change that adds the control, so Scene chat can change it.
// get/set/run must call the same path the control already uses (the DOM
// event, or the function that control calls) so the value is persisted,
// the control updates, and validation stays in one place. See AGENTS.md.

import { HDRI_PRESETS, normalizeHex } from './sceneEnvironment.js';
import { FOV_MIN, FOV_MAX, FOV_DEFAULT } from './sbsRender.js';
import { MRC_MODES, MRC_MODE_LABELS } from './mrc.js';
import { CAMERA_MODES, CAMERA_MODE_LABELS, PLAYER_HEIGHT_MIN, PLAYER_HEIGHT_MAX } from './cameraControls.js';
import { REMAP_STYLES, getKeys, setKey, keyLabel, parseKeyName, normalizeCode, keyOwner, resetStyle } from './controlBindings.js';
import { CONTROLLER_STYLES, normalizePadBinding, normalizeXrBinding } from './inputBindings.js';
import { stockRows, getStock, setStock, stockOwner, resetStock } from './controllerBindings.js';
import { EXPORT_FORMATS } from './exporter.js';
import { setTechnicalMode, isTechnicalMode } from './technicalMode.js';
import * as ChatPrompt from './chatPrompt.js';
import { addMcpServer, removeMcpServer, setMcpServerEnabled, loadServers } from './mcpChat.js';
import {
	registerSetting, registerAction, registerDynamic, catalogText, executeGsSetting, setSetting,
} from './settingsRegistry.js';

export const GS_SETTING_TOOL_NAME = 'gs_setting';

const BLOCK_RE = /```gs-setting[^\n]*\n([\s\S]*?)```/gi;

function el(id) {
	return typeof document === 'undefined' ? null : document.getElementById(id);
}

function missing(label) {
	return { ok: false, error: `${label} is not on the page.` };
}

function setBox(id, on) {
	const node = el(id);
	if (!node) return missing(id);
	const next = !!on;
	if (node.checked !== next) {
		node.checked = next;
		node.dispatchEvent(new Event('change', { bubbles: true }));
	}
	return { ok: true, value: node.checked };
}

function click(selector) {
	const node = typeof document === 'undefined' ? null : document.querySelector(selector);
	if (!node || node.disabled) return false;
	node.click();
	return true;
}

let installed = false;

export function installGsSettings() {
	if (installed || typeof document === 'undefined') return;
	installed = true;

	registerSetting({
		id: 'env.sceneMode',
		group: 'Environment',
		label: 'Scene mode',
		type: 'enum',
		aliases: ['scene mode', '2d or 3d', 'dimension'],
		options: [
			{ id: 'auto', label: 'Auto' },
			{ id: '2d', label: '2D', aliases: ['2d'] },
			{ id: '2.5d', label: '2.5D', aliases: ['2.5d', 'isometric'] },
			{ id: '3d', label: '3D' },
		],
		get: () => document.querySelector('#dchat-dim-mode [data-dim].active')?.dataset.dim || 'auto',
		set: (id) => {
			if (!click(`#dchat-dim-mode [data-dim="${CSS.escape(id)}"]`)) return missing('Scene mode');
			return id;
		},
	});

	registerSetting({
		id: 'env.view2d',
		group: 'Environment',
		label: '2D view',
		type: 'enum',
		aliases: ['2d view', 'flat page', 'in 3d view'],
		options: [
			{ id: 'flat', label: 'Flat page', aliases: ['flat', 'page'] },
			{ id: 'window', label: 'In 3D', aliases: ['window', 'in 3d', 'in the scene'] },
		],
		get: () => document.querySelector('#dchat-2d-view [data-view].active')?.dataset.view || 'flat',
		set: (id) => {
			const btn = document.querySelector(`#dchat-2d-view [data-view="${CSS.escape(id)}"]`);
			if (!btn) return missing('2D view');
			if (document.getElementById('dchat-2d-view')?.hidden) click('#dchat-dim-mode [data-dim="2d"]');
			btn.click();
			return id;
		},
	});

	registerSetting({
		id: 'env.library',
		group: 'Environment',
		label: 'Rendering library',
		type: 'enum',
		aliases: ['rendering library', 'scene library', 'graphics library'],
		options: [
			{ id: 'p5', label: 'p5.js', aliases: ['p5', 'p5js'] },
			{ id: 'canvas', label: 'Blank canvas', aliases: ['canvas', 'blank canvas'] },
			{ id: 'three', label: 'THREE.js', aliases: ['three', 'threejs', 'three.js'] },
			{ id: 'webgl', label: 'WebGL', aliases: ['webgl', 'raw webgl'] },
		],
		get: () => document.querySelector('#dchat-dim-sub [data-dim-lib].active')?.dataset.dimLib || 'three',
		set: (id) => {
			const btn = document.querySelector(`#dchat-dim-sub [data-dim-lib="${CSS.escape(id)}"]`);
			if (!btn) return { ok: false, error: 'Unknown rendering library.' };
			if (btn.hidden) click(`#dchat-dim-mode [data-dim="${btn.dataset.forDim}"]`);
			btn.click();
			return id;
		},
	});

	registerSetting({
		id: 'env.backgroundColor',
		group: 'Environment',
		label: 'Background color',
		type: 'string',
		aliases: ['background colour', 'background color', 'sky color', 'clear color'],
		coerce: (raw) => normalizeHex(raw),
		get: () => el('dchat-color-picker')?.value || '',
		set: (hex) => {
			const input = el('dchat-color-picker');
			if (!input) return missing('Background color');
			input.value = hex;
			input.dispatchEvent(new Event('input', { bubbles: true }));
			const hidden = document.getElementById('dchat-env-controls')?.classList.contains('disabled');
			return { value: input.value, note: hidden ? 'It is saved and shows again outside a VR session.' : '' };
		},
	});

	registerSetting({
		id: 'env.hdri',
		group: 'Environment',
		label: 'HDRI',
		description: 'preset or https URL',
		type: 'url',
		aliases: ['hdri', '360 environment', 'environment hdri', 'night hdri', 'day hdri', 'sunset hdri', 'load hdri', 'load the night hdri'],
		options: HDRI_PRESETS.map((preset) => ({
			id: preset.id,
			label: preset.label,
			aliases: [preset.id, preset.label, ...(preset.mood || '').split(',').map((word) => word.trim())],
		})),
		get: () => window.GS?.environment?.get?.().hdri?.preset || window.GS?.environment?.get?.().hdri?.url || 'none',
		set: async (id) => {
			if (!window.GS?.environment?.setHDRI) return missing('HDRI');
			await window.GS.environment.setHDRI(id, { persist: true });
			const snap = window.GS.environment.get();
			const preset = snap.hdri?.preset;
			return { value: preset || id, label: preset ? (HDRI_PRESETS.find((p) => p.id === preset)?.label || preset) : id };
		},
	});

	registerSetting({
		id: 'env.hdriIntensity',
		group: 'Environment',
		label: 'HDRI intensity',
		type: 'number',
		min: 0,
		max: 8,
		step: 0.05,
		aliases: ['hdri brightness', 'environment intensity'],
		get: () => Number(el('dchat-hdri-intensity')?.value ?? 1),
		set: (n) => {
			const input = el('dchat-hdri-intensity');
			if (!input) return missing('HDRI intensity');
			input.value = String(n);
			input.dispatchEvent(new Event('input', { bubbles: true }));
			return Number(input.value);
		},
	});

	registerSetting({
		id: 'env.hdriRotation',
		group: 'Environment',
		label: 'HDRI rotation',
		type: 'number',
		min: -180,
		max: 180,
		unit: 'degrees',
		aliases: ['hdri rotation', 'environment rotation'],
		get: () => Number(el('dchat-hdri-rotation')?.value ?? 0),
		set: (n) => {
			const input = el('dchat-hdri-rotation');
			if (!input) return missing('HDRI rotation');
			input.value = String(n);
			input.dispatchEvent(new Event('input', { bubbles: true }));
			return Number(input.value);
		},
	});

	registerSetting({
		id: 'env.hdriBackground',
		group: 'Environment',
		label: 'HDRI as background',
		type: 'boolean',
		aliases: ['use hdri as background', 'hdri background', 'lighting only'],
		get: () => !!el('dchat-hdri-bg')?.checked,
		set: (on) => setBox('dchat-hdri-bg', on),
	});

	registerAction({
		id: 'env.hdriClear',
		group: 'Environment',
		label: 'Clear HDRI',
		aliases: ['clear hdri', 'remove hdri', 'no hdri'],
		run: () => {
			if (!click('#dchat-hdri-clear')) return { ok: false, error: 'HDRI clear is not on the page.' };
			return 'Cleared the HDRI. The Environment tab shows no preset.';
		},
	});

	registerSetting({
		id: 'env.locomotion',
		group: 'Environment',
		label: 'VR locomotion',
		type: 'enum',
		aliases: ['locomotion', 'navigation', 'vr movement', 'thumbstick movement'],
		options: [
			{ id: 'free', label: 'WASD fly', aliases: ['free', 'wasd', 'fly'] },
			{ id: 'planar', label: 'Ground-locked', aliases: ['planar', 'ground', 'ground locked'] },
			{ id: 'off', label: 'Off', aliases: ['off', 'scroll'] },
		],
		get: () => window.gsLocomotion?.get?.() || el('dchat-nav-type')?.value || 'free',
		set: (id) => {
			const applied = window.gsLocomotion?.set?.(id);
			if (!applied) return { ok: false, error: 'Locomotion must be free, planar, or off.' };
			return applied;
		},
	});

	registerSetting({
		id: 'env.renderDistance',
		group: 'Environment',
		label: 'Render distance',
		type: 'raw',
		min: 1,
		max: 100000,
		unit: 'm',
		aliases: ['render distance', 'far plane', 'draw distance'],
		description: 'metres, 1–100000',
		get: () => el('dchat-render-distance-input')?.getAttribute('aria-valuenow') || el('dchat-render-distance-input')?.value || '',
		set: (raw) => {
			const input = el('dchat-render-distance-input');
			if (!input) return missing('Render distance');
			const before = input.getAttribute('aria-valuenow');
			input.value = String(raw);
			input.dispatchEvent(new Event('change', { bubbles: true }));
			const after = Number(input.getAttribute('aria-valuenow'));
			const requested = Number(String(raw).trim().toLowerCase().replace(/m$/, ''));
			if (input.getAttribute('aria-valuenow') === before && !(Number.isFinite(requested) && Math.abs(requested - after) < 0.001)) {
				return { ok: false, error: 'Enter a render distance in metres, from 1 to 100000.' };
			}
			const clamped = Number.isFinite(requested) && Math.abs(requested - after) > 0.001;
			return { value: after, label: `${after} m`, clamped, requested: raw };
		},
	});

	registerSetting({
		id: 'env.foveation',
		group: 'Environment',
		label: 'Foveated rendering',
		type: 'boolean',
		aliases: ['foveation', 'foveated rendering', 'foveated'],
		get: () => !!el('dchat-foveation')?.checked,
		set: (on) => setBox('dchat-foveation', on),
	});

	for (const axis of ['yaw', 'pitch', 'roll']) {
		const range = axis === 'pitch' ? [-90, 90] : [-180, 180];
		registerSetting({
			id: `env.origin.${axis}`,
			group: 'Environment',
			label: `Origin ${axis}`,
			type: 'number',
			min: range[0],
			max: range[1],
			clamp: false,
			unit: 'degrees',
			aliases: [`origin ${axis}`, `scene ${axis}`],
			get: () => window.gsOrigin?.rotation?.[axis] ?? 0,
			set: (n) => {
				if (!window.gsOrigin?.set) return missing('Origin rotation');
				const applied = window.gsOrigin.set({ ...window.gsOrigin.rotation, [axis]: n });
				return { value: applied[axis], requested: n };
			},
		});
	}

	registerSetting({
		id: 'env.origin.snap',
		group: 'Environment',
		label: 'Origin snap',
		type: 'boolean',
		aliases: ['origin snap', 'snap 15', 'rotation snap'],
		get: () => !!window.gsOrigin?._gizmo?.snap,
		set: (on) => {
			if (!window.gsOrigin?._gizmo) return missing('Origin snap');
			window.gsOrigin._gizmo.snap = !!on;
			return !!window.gsOrigin._gizmo.snap;
		},
	});

	registerAction({
		id: 'env.originReset',
		group: 'Environment',
		label: 'Reset origin',
		aliases: ['reset origin', 'clear origin rotation'],
		run: () => {
			if (!click('#dchat-origin-reset')) return { ok: false, error: 'Origin reset is not on the page.' };
			return 'Reset origin rotation to 0, 0, 0.';
		},
	});

	registerAction({
		id: 'env.resetCamera',
		group: 'Environment',
		label: 'Reset camera view',
		aliases: ['reset camera', 'reset view', 'default camera'],
		run: () => {
			if (!click('#dchat-reset-camera')) return { ok: false, error: 'Reset camera is not on the page.' };
			return 'Reset the camera to the start view.';
		},
	});

	registerAction({
		id: 'env.clearScene',
		group: 'Scene',
		label: 'Clear scene',
		aliases: ['clear scene', 'clear all from scene', 'empty the scene'],
		run: () => {
			if (!click('#dchat-clear-scene-btn')) return { ok: false, error: 'Clear scene is not on the page.' };
			return 'Opened the Clear scene confirmation, the same one as the top-bar Clear all from scene button.';
		},
	});

	registerSetting({
		id: 'controls.cameraMode',
		group: 'Controls',
		label: 'Camera mode',
		type: 'enum',
		aliases: ['camera mode', 'camera controls', 'desktop camera'],
		options: () => {
			const live = window.gsControls?.cameraModes;
			if (Array.isArray(live) && live.length) return live.map((mode) => ({ id: mode.mode, label: mode.label || mode.mode }));
			return CAMERA_MODES.map((mode) => ({ id: mode, label: CAMERA_MODE_LABELS[mode] || mode }));
		},
		get: () => window.gsControls?.mode || 'map',
		set: (id) => {
			const btn = document.querySelector(`#dchat-camera-mode [data-camera-mode="${CSS.escape(id)}"]`);
			if (!btn) return { ok: false, error: 'That camera mode is not in the Controls tab.' };
			btn.click();
			return window.gsControls?.mode || id;
		},
	});

	registerSetting({
		id: 'controls.playerHeight',
		group: 'Controls',
		label: 'Player height',
		type: 'raw',
		min: PLAYER_HEIGHT_MIN,
		max: PLAYER_HEIGHT_MAX,
		aliases: ['player height', 'eye height', 'walking height'],
		description: `${PLAYER_HEIGHT_MIN}–${PLAYER_HEIGHT_MAX} m, or cm / ft`,
		get: () => el('dchat-player-height-input')?.getAttribute('aria-valuenow') || '',
		set: (raw) => {
			const input = el('dchat-player-height-input');
			if (!input) return missing('Player height');
			const text = String(raw).trim().toLowerCase().replace(',', '.');
			const match = text.match(/^(-?\d*\.?\d+)\s*(m|cm|ft|')?$/);
			if (!match) return { ok: false, error: 'Use a height like 1.75, 175cm, or 5.8ft.' };
			let metres = parseFloat(match[1]);
			if (match[2] === 'cm') metres /= 100;
			else if (match[2] === 'ft' || match[2] === "'") metres *= 0.3048;
			input.value = String(metres);
			input.dispatchEvent(new Event('change', { bubbles: true }));
			const applied = Number(input.getAttribute('aria-valuenow'));
			return { value: applied, clamped: Math.abs(applied - metres) > 0.001, requested: raw };
		},
	});

	registerSetting({
		id: 'controls.twinSticks',
		group: 'Controls',
		label: 'On-screen joysticks',
		type: 'boolean',
		aliases: ['twin sticks', 'on-screen joysticks', 'joysticks'],
		get: () => !!el('dchat-twin-sticks')?.checked,
		set: (on) => setBox('dchat-twin-sticks', on),
	});

	registerSetting({
		id: 'controls.windowAnchor',
		group: 'Controls',
		label: 'VR windows',
		type: 'enum',
		aliases: ['vr windows', 'window anchor', 'windows follow', 'windows fixed'],
		options: [
			{ id: 'fixed', label: 'Fixed in place', aliases: ['fixed'] },
			{ id: 'follow', label: 'Follow headset', aliases: ['follow', 'follow head', 'follow headset'] },
		],
		get: () => document.querySelector('#dchat-window-anchor [data-window-anchor].active')?.dataset.windowAnchor || 'fixed',
		set: (id) => {
			if (!click(`#dchat-window-anchor [data-window-anchor="${CSS.escape(id)}"]`)) return missing('VR windows');
			return id;
		},
	});

	registerAction({
		id: 'controls.refocus',
		group: 'Controls',
		label: 'Refocus camera',
		aliases: ['refocus', 'refocus camera'],
		run: () => {
			if (!click('#gs-refocus')) return { ok: false, error: 'Refocus is not on the page.' };
			return 'Refocused the camera on the scene.';
		},
	});

	for (const [style, def] of Object.entries(REMAP_STYLES)) {
		def.actions.forEach((action) => {
			for (let slot = 0; slot < 2; slot++) {
				const which = slot === 0 ? 'primary' : 'alternate';
				registerSetting({
					id: `keys.${style}.${action.id}.${which}`,
					group: 'Camera keys',
					label: `${def.label} ${action.label} (${which})`,
					type: 'string',
					prompt: 'index',
					aliases: slot === 0 ? [`${style} ${action.label} key`, `${def.label} ${action.label}`] : [`${style} ${action.label} alternate key`],
					coerce: (raw) => {
						const text = String(raw ?? '').trim();
						if (!text || /^(none|clear)$/i.test(text)) return '';
						return parseKeyName(text) || normalizeCode(text) || null;
					},
					get: () => getKeys(style, action.id)[slot] || '',
					set: (code) => {
						if (!setKey(style, action.id, slot, code)) {
							const owner = code ? keyOwner(style, action.id, code) : null;
							return { ok: false, error: owner ? `${keyLabel(code)} is already ${owner.label}. Change that one first.` : 'That key was refused.' };
						}
						return { value: getKeys(style, action.id)[slot] || 'none', label: code ? keyLabel(code) : 'none' };
					},
				});
			}
		});
		registerAction({
			id: `keys.${style}.reset`,
			group: 'Camera keys',
			label: `Reset ${def.label} keys`,
			prompt: 'index',
			aliases: [`reset ${style} keys`, `reset ${def.label} keys`],
			run: () => {
				resetStyle(style);
				return `Reset ${def.label} keys to the defaults.`;
			},
		});
	}

	const bindDevices = [
		['gamepad', 'pad', 'Gamepad', normalizePadBinding, 'LS-Up, A, RT, or none'],
		['xr', 'xr', 'VR controller', normalizeXrBinding, 'L-Stick-Up, R-Trigger, A, or none'],
	];
	for (const [device, prefix, title, normalize, hint] of bindDevices) {
		const styles = [...Object.keys(CONTROLLER_STYLES), 'global'];
		for (const style of styles) {
			for (const row of stockRows(style, device)) {
				const label = row.label || REMAP_STYLES[style]?.actions.find((action) => action.id === row.id)?.label || row.id;
				registerSetting({
					id: `${prefix}.${style}.${row.id}`,
					group: device === 'gamepad' ? 'Gamepad bindings' : 'VR controller bindings',
					label: `${title} ${style} ${label}`,
					type: 'string',
					prompt: 'index',
					description: hint,
					aliases: [`${style} ${title} ${label}`, `${device} ${style} ${row.id}`],
					coerce: (raw) => {
						const text = String(raw ?? '').trim();
						if (!text || /^(none|clear|off)$/i.test(text)) return '';
						return normalize(text);
					},
					get: () => getStock(style, device, row.id) || '',
					set: (binding) => {
						if (binding == null) return { ok: false, error: `${title} binding was not recognised. Use ${hint}.` };
						if (!setStock(style, device, row.id, binding)) {
							const owner = binding ? stockOwner(style, device, row.id, binding) : null;
							return { ok: false, error: owner ? `That input is already ${owner.label}.` : 'That binding was refused.' };
						}
						return getStock(style, device, row.id) || 'none';
					},
				});
			}
			if (stockRows(style, device).length) {
				registerAction({
					id: `${prefix}.${style}.reset`,
					group: device === 'gamepad' ? 'Gamepad bindings' : 'VR controller bindings',
					label: `Reset ${style} ${title} bindings`,
					prompt: 'index',
					run: () => {
						resetStock(style, device);
						return `Reset ${style} ${title} bindings to the defaults.`;
					},
				});
			}
		}
	}

	const deps = window.GS_DEPS?.list || [];
	for (const dep of deps) {
		const aliases = [dep.name, `${dep.name} dependency`];
		if (dep.id === 'tts') aliases.push('in-browser tts', 'in-browser tts dependency', 'tts dependency', 'mespeak', 'use the in-browser tts');
		if (dep.id === 'ammo') aliases.push('physics', 'ammo.js', 'bullet physics');
		if (dep.id === 'p5') aliases.push('p5 dependency');
		if (dep.id === 'tripo') aliases.push('tripo', 'tripo ai');
		if (dep.id === 'voice') aliases.push('grok voice', 'grok tts', 'grok stt', 'voice api', 'speech api');
		if (dep.id === 'youtube') aliases.push('youtube', 'youtube api', 'youtube player', 'iframe player');
		if (dep.id === 'imageGen') aliases.push('image generation', 'image gen', 'gpt-image', 'gpt-image-2.5-flare', 'flare', 'generate image');
		registerSetting({
			id: `deps.${dep.id}`,
			group: 'Dependencies',
			label: dep.name,
			description: dep.description || '',
			type: 'boolean',
			readOnly: !!dep.builtIn,
			aliases,
			get: () => !!window.GS_DEPS?.isEnabled?.(dep.id),
			set: (on) => {
				if (dep.builtIn) return { ok: false, error: `${dep.name} is built in and stays loaded.` };
				const box = document.querySelector(`[data-dep-toggle="${CSS.escape(dep.id)}"]`);
				if (box) {
					if (box.checked !== !!on) {
						box.checked = !!on;
						box.dispatchEvent(new Event('change', { bubbles: true }));
					}
				} else window.GS_DEPS?.setEnabled?.(dep.id, !!on);
				return !!window.GS_DEPS?.isEnabled?.(dep.id);
			},
		});
	}

	registerSetting({
		id: 'render.fov',
		group: 'Render',
		label: 'VR field of view',
		type: 'number',
		min: FOV_MIN,
		max: FOV_MAX,
		unit: 'degrees',
		aliases: ['vr field of view', 'vr fov', 'field of view', 'sbs field of view', 'sbs fov', 'render fov'],
		description: `Side-by-side capture field of view, default ${FOV_DEFAULT}`,
		get: () => Number(el('dchat-render-fov')?.value ?? FOV_DEFAULT),
		set: (n) => {
			const input = el('dchat-render-fov');
			if (!input) return missing('Field of view');
			input.value = String(n);
			input.dispatchEvent(new Event('input', { bubbles: true }));
			input.dispatchEvent(new Event('change', { bubbles: true }));
			const applied = Number(input.value);
			return { value: applied, label: `${applied}°` };
		},
	});

	registerAction({
		id: 'render.screenshot',
		group: 'Render',
		label: 'SBS screenshot',
		aliases: ['sbs screenshot', 'vr screenshot', 'take screenshot', 'side by side screenshot'],
		run: async (args) => {
			if (args?.fov != null) {
				const set = await setSetting('render.fov', args.fov);
				if (!set.ok) return set;
			}
			if (!click('#dchat-render-screenshot')) return { ok: false, error: 'The screenshot button is not available.' };
			return `Started an SBS screenshot at ${el('dchat-render-fov')?.value || FOV_DEFAULT}°.`;
		},
	});

	registerAction({
		id: 'render.record',
		group: 'Render',
		label: 'SBS recording',
		aliases: ['sbs recording', 'vr recording', 'start recording', 'stop recording'],
		run: async (args) => {
			if (args?.fov != null && !window.gsSbsRender?.isRecording?.()) {
				const set = await setSetting('render.fov', args.fov);
				if (!set.ok) return set;
			}
			const btn = el('dchat-render-record');
			if (!btn) return { ok: false, error: 'The recording button is not available.' };
			const was = window.gsSbsRender?.isRecording?.();
			btn.click();
			return was ? 'Stopped the SBS recording.' : `Started an SBS recording at ${el('dchat-render-fov')?.value || FOV_DEFAULT}°.`;
		},
	});

	registerSetting({
		id: 'mrc.enabled',
		group: 'Render',
		label: 'Mixed Reality Capture',
		type: 'boolean',
		aliases: ['mixed reality capture', 'mrc', 'pcvr mrc', 'enable mrc'],
		get: () => !!el('dchat-mrc-enabled')?.checked,
		set: (on) => setBox('dchat-mrc-enabled', on),
	});

	registerSetting({
		id: 'mrc.mode',
		group: 'Render',
		label: 'MRC output mode',
		type: 'enum',
		aliases: ['mrc mode', 'mrc output', 'quad view', 'webcam composite', 'spectator camera'],
		options: MRC_MODES.map((id) => ({ id, label: MRC_MODE_LABELS[id] })),
		get: () => el('dchat-mrc-mode')?.value || 'spectator',
		set: (id) => {
			const sel = el('dchat-mrc-mode');
			if (!sel) return missing('MRC output mode');
			if (![...sel.options].some((o) => o.value === id)) return { ok: false, error: 'Unknown MRC output mode.' };
			sel.value = id;
			sel.dispatchEvent(new Event('change', { bubbles: true }));
			return id;
		},
	});

	for (const axis of [
		{ id: 'mrc.x', key: 'x', el: 'dchat-mrc-x', label: 'MRC camera X', aliases: ['mrc x', 'mrc camera x'] },
		{ id: 'mrc.y', key: 'y', el: 'dchat-mrc-y', label: 'MRC camera Y', aliases: ['mrc y', 'mrc camera y'] },
		{ id: 'mrc.z', key: 'z', el: 'dchat-mrc-z', label: 'MRC camera Z', aliases: ['mrc z', 'mrc camera z'] },
		{ id: 'mrc.rx', key: 'rx', el: 'dchat-mrc-rx', label: 'MRC camera pitch', aliases: ['mrc pitch', 'mrc rx'] },
		{ id: 'mrc.ry', key: 'ry', el: 'dchat-mrc-ry', label: 'MRC camera yaw', aliases: ['mrc yaw', 'mrc ry'] },
		{ id: 'mrc.rz', key: 'rz', el: 'dchat-mrc-rz', label: 'MRC camera roll', aliases: ['mrc roll', 'mrc rz'] },
	]) {
		registerSetting({
			id: axis.id,
			group: 'Render',
			label: axis.label,
			type: 'number',
			aliases: axis.aliases,
			get: () => Number(el(axis.el)?.value ?? 0),
			set: (n) => {
				const input = el(axis.el);
				if (!input) return missing(axis.label);
				input.value = String(n);
				input.dispatchEvent(new Event('change', { bubbles: true }));
				return Number(input.value);
			},
		});
	}

	registerSetting({
		id: 'mrc.fov',
		group: 'Render',
		label: 'MRC camera FOV',
		type: 'number',
		min: 10,
		max: 170,
		unit: 'degrees',
		aliases: ['mrc fov', 'external camera fov', 'mrc field of view'],
		get: () => Number(el('dchat-mrc-fov')?.value ?? 60),
		set: (n) => {
			const input = el('dchat-mrc-fov');
			if (!input) return missing('MRC camera FOV');
			input.value = String(n);
			input.dispatchEvent(new Event('change', { bubbles: true }));
			return Number(input.value);
		},
	});

	registerSetting({
		id: 'mrc.depthOffset',
		group: 'Render',
		label: 'MRC depth offset',
		type: 'number',
		unit: 'metres',
		aliases: ['mrc depth offset', 'depth plane offset', 'mrc depth'],
		get: () => Number(el('dchat-mrc-depth')?.value ?? 0),
		set: (n) => {
			const input = el('dchat-mrc-depth');
			if (!input) return missing('MRC depth offset');
			input.value = String(n);
			input.dispatchEvent(new Event('change', { bubbles: true }));
			return Number(input.value);
		},
	});

	registerSetting({
		id: 'mrc.chromaColor',
		group: 'Render',
		label: 'MRC chroma key color',
		type: 'string',
		aliases: ['mrc chroma', 'chroma key', 'mrc key color'],
		get: () => el('dchat-mrc-chroma')?.value || '#00ff00',
		set: (v) => {
			const input = el('dchat-mrc-chroma');
			if (!input) return missing('MRC chroma key color');
			input.value = String(v);
			input.dispatchEvent(new Event('input', { bubbles: true }));
			return input.value;
		},
	});

	registerSetting({
		id: 'mrc.captureMode',
		group: 'Render',
		label: 'MRC capture mode',
		type: 'boolean',
		aliases: ['mrc capture mode', 'hide ui capture', 'mrc hide ui', 'clean capture'],
		get: () => !!window.gsMrc?.isCaptureMode?.(),
		set: (on) => {
			window.gsMrc?.setCaptureMode?.(!!on);
			window.gsMrc?.syncUi?.();
			return !!window.gsMrc?.isCaptureMode?.();
		},
	});

	registerAction({
		id: 'mrc.importCfg',
		group: 'Render',
		label: 'Import externalcamera.cfg',
		aliases: ['import externalcamera.cfg', 'import mrc camera', 'load external camera'],
		run: async (args) => {
			if (args?.text) {
				const r = window.gsMrc?.importCfgText?.(args.text);
				window.gsMrc?.syncUi?.();
				return r?.ok ? 'Imported the external camera calibration.' : (r?.error || 'Import failed.');
			}
			if (!click('#dchat-mrc-import')) return { ok: false, error: 'The import button is not available.' };
			return 'Choose an externalcamera.cfg file.';
		},
	});

	registerAction({
		id: 'mrc.exportCfg',
		group: 'Render',
		label: 'Export externalcamera.cfg',
		aliases: ['export externalcamera.cfg', 'export mrc camera', 'save external camera'],
		run: async () => {
			if (!click('#dchat-mrc-export')) return { ok: false, error: 'The export button is not available.' };
			return 'Exported externalcamera.cfg.';
		},
	});

	registerAction({
		id: 'mrc.useDesktopCamera',
		group: 'Render',
		label: 'Use current desktop camera',
		aliases: ['use current desktop camera', 'mrc use desktop camera'],
		run: async () => {
			if (!click('#dchat-mrc-use-desktop')) return { ok: false, error: 'The desktop camera button is not available.' };
			return 'MRC camera matched the desktop view.';
		},
	});

	registerAction({
		id: 'mrc.lookAtHeadset',
		group: 'Render',
		label: 'Look at headset',
		aliases: ['look at headset', 'mrc look at headset', 'aim mrc camera'],
		run: async () => {
			if (!click('#dchat-mrc-look-at')) return { ok: false, error: 'The look-at-headset button is not available.' };
			return 'MRC camera is looking at the headset.';
		},
	});

	registerAction({
		id: 'export',
		group: 'Share',
		label: 'Export scene',
		aliases: ['export', 'export scene', 'export model', 'download model', 'export fbx', 'export glb', 'export gltf', 'export obj', 'export blender', 'save fbx', 'save as fbx'],
		description: EXPORT_FORMATS.map((format) => format.id).join(', '),
		run: async (args) => {
			const asked = String(args?.format || args?.value || 'glb').toLowerCase();
			const format = EXPORT_FORMATS.find((item) => item.id === asked || item.label.toLowerCase() === asked);
			if (!format) return { ok: false, error: `Export format must be one of ${EXPORT_FORMATS.map((item) => item.id).join(', ')}.` };
			const api = window.gsSceneExport;
			if (!api?.exportNow) return { ok: false, error: 'Export is not ready.' };
			const res = await api.exportNow(format.id, args?.name);
			if (!res) return { ok: false, error: 'Export did not run. Exports may be turned off for this scene, or another export is still going.' };
			return res.message || `Exported ${format.label}.`;
		},
	});

	registerSetting({
		id: 'share.allowExport',
		group: 'Share',
		label: 'Allow others to export',
		type: 'boolean',
		aliases: ['allow export', 'allow others to export', 'export permission'],
		get: () => !!document.querySelector('[data-share="allow-export"]')?.checked,
		set: (on) => {
			const box = document.querySelector('[data-share="allow-export"]');
			if (!box) return { ok: false, error: 'Allow export is not on the Share tab.' };
			if (box.checked !== !!on) {
				box.checked = !!on;
				box.dispatchEvent(new Event('change', { bubbles: true }));
			}
			return box.checked;
		},
	});

	registerAction({
		id: 'share.link',
		group: 'Share',
		label: 'Share scene link',
		aliases: ['share link', 'share scene', 'copy scene link'],
		run: () => {
			if (!click('[data-share="link"]')) return { ok: false, error: 'Share link is not on the page.' };
			return 'Started the same share-link flow as Share & Export.';
		},
	});

	registerSetting({
		id: 'share.expoName',
		group: 'Share',
		label: 'Expo app name',
		type: 'string',
		aliases: ['expo app name', 'expo name', 'mobile app name'],
		get: () => document.querySelector('[data-share="expo-name"]')?.value || '',
		set: (value) => {
			const input = document.querySelector('[data-share="expo-name"]');
			if (!input) return { ok: false, error: 'Expo export is not on the Share tab.' };
			input.value = String(value || '').slice(0, 40);
			input.dispatchEvent(new Event('input', { bubbles: true }));
			return input.value;
		},
	});

	registerSetting({
		id: 'share.expoOrientation',
		group: 'Share',
		label: 'Expo orientation',
		type: 'enum',
		aliases: ['expo orientation', 'app orientation', 'mobile orientation'],
		options: [
			{ id: 'default', label: 'Default' },
			{ id: 'portrait', label: 'Portrait' },
			{ id: 'landscape', label: 'Landscape' },
		],
		get: () => document.querySelector('[data-share="expo-orientation"]')?.value || 'default',
		set: (value) => {
			const select = document.querySelector('[data-share="expo-orientation"]');
			if (!select) return { ok: false, error: 'Expo export is not on the Share tab.' };
			const next = String(value || 'default').toLowerCase();
			if (![...select.options].some((opt) => opt.value === next)) return { ok: false, error: 'Orientation must be default, portrait, or landscape.' };
			select.value = next;
			select.dispatchEvent(new Event('change', { bubbles: true }));
			return select.value;
		},
	});

	registerSetting({
		id: 'share.expoAds',
		group: 'Share',
		label: 'Expo AdMob test ads',
		type: 'boolean',
		aliases: ['expo ads', 'admob', 'include ads'],
		get: () => !!document.querySelector('[data-share="expo-ads"]')?.checked,
		set: (on) => {
			const box = document.querySelector('[data-share="expo-ads"]');
			if (!box) return { ok: false, error: 'Expo export is not on the Share tab.' };
			if (box.checked !== !!on) {
				box.checked = !!on;
				box.dispatchEvent(new Event('change', { bubbles: true }));
			}
			return box.checked;
		},
	});

	registerSetting({
		id: 'share.expoShell',
		group: 'Share',
		label: 'Expo command shell',
		type: 'enum',
		aliases: ['expo command', 'expo shell', 'powershell command', 'windows expo command'],
		options: [
			{ id: 'powershell', label: 'Windows', aliases: ['windows', 'powershell'] },
			{ id: 'bash', label: 'macOS / Linux', aliases: ['mac', 'macos', 'linux', 'bash'] },
		],
		get: () => window.gsExpoExport?.getShell?.() || 'bash',
		set: (value) => {
			const api = window.gsExpoExport;
			if (!api?.setShell) return { ok: false, error: 'Expo export is not on the Share tab.' };
			return api.setShell(value);
		},
	});

	registerAction({
		id: 'account.open',
		group: 'Account',
		label: 'Open account',
		aliases: ['sign in', 'account', 'my scenes', 'open account'],
		run: () => {
			if (!window.gsAccount?.open) return { ok: false, error: 'Account is not ready.' };
			window.gsAccount.open();
			return 'Opened the account panel.';
		},
	});

	registerAction({
		id: 'share.exportExpo',
		group: 'Share',
		label: 'Export Expo app',
		aliases: ['export expo', 'export expo app', 'expo app', 'mobile app', 'download expo'],
		description: 'args.name, args.orientation (default|portrait|landscape), args.ads (boolean)',
		run: async (args) => {
			const details = document.querySelector('[data-share="expo"]');
			if (details) details.open = true;
			if (args?.name != null) {
				const set = await setSetting('share.expoName', args.name);
				if (!set.ok) return set;
			}
			if (args?.orientation != null) {
				const set = await setSetting('share.expoOrientation', args.orientation);
				if (!set.ok) return set;
			}
			if (args?.ads != null) {
				const set = await setSetting('share.expoAds', args.ads);
				if (!set.ok) return set;
			}
			const api = window.gsExpoExport;
			if (!api?.download) return { ok: false, error: 'Expo export is not ready.' };
			const res = await api.download();
			if (!res?.ok) return { ok: false, error: res?.error || 'Expo export did not start.' };
			const command = window.gsExpoExport?.command?.() || '';
			return command
				? `Started the Expo app download for ${res.sceneUrl}. One-shot command: ${command}`
				: `Started the Expo app download for ${res.sceneUrl}.`;
		},
	});

	registerAction({
		id: 'mcp.add',
		group: 'MCP',
		label: 'Add MCP server',
		aliases: ['add mcp', 'set up an mcp', 'setup mcp', 'mcp server', 'add mcp server', 'new mcp'],
		description: 'args.url is the http(s) endpoint',
		run: (args) => {
			const added = addMcpServer({
				url: args?.url || args?.value,
				name: args?.name,
				auth: args?.auth,
				headerName: args?.headerName,
				token: args?.token,
			});
			if (!added.ok) return added;
			return `Added MCP server “${added.server.name}” (${added.server.url}) to the MCP list. GS is loading its tools.`;
		},
	});

	registerAction({
		id: 'mcp.remove',
		group: 'MCP',
		label: 'Remove MCP server',
		aliases: ['remove mcp', 'delete mcp server'],
		run: (args) => {
			const removed = removeMcpServer(args?.id || args?.url || args?.name || args?.value);
			if (!removed.ok) return { ok: false, error: removed.error };
			return `Removed MCP server “${removed.server.name}”.`;
		},
	});

	registerDynamic(() => loadServers().map((server) => ({
		id: `mcp.${server.id}.enabled`,
		group: 'MCP',
		label: `MCP ${server.name || server.url} enabled`,
		type: 'boolean',
		aliases: [`mcp ${server.name || ''}`.trim(), server.url],
		get: () => !!loadServers().find((row) => row.id === server.id)?.enabled,
		set: (on) => {
			const result = setMcpServerEnabled(server.id, on);
			if (!result.ok) return result;
			return !!on;
		},
	})));

	registerSetting({
		id: 'chat.model',
		group: 'Chat',
		label: 'Chat model',
		type: 'enum',
		aliases: ['chat model', 'model', 'llm', 'backend'],
		options: () => [...(el('desktop-model-select')?.options || [])].filter((opt) => !opt.disabled).map((opt) => ({
			id: opt.value,
			label: opt.dataset.gsLabel || opt.textContent,
		})),
		get: () => el('desktop-model-select')?.value || '',
		set: (id) => {
			const select = el('desktop-model-select');
			if (!select) return missing('Chat model');
			const opt = [...select.options].find((option) => option.value === id);
			if (!opt || opt.disabled) return { ok: false, error: 'That model is not available. It needs an API key on this server, or it is not in the list.' };
			select.value = id;
			select.dispatchEvent(new Event('change', { bubbles: true }));
			return id;
		},
	});

	registerSetting({
		id: 'chat.prompt',
		group: 'Chat',
		label: 'Scene chat prompt',
		type: 'string',
		catalogValue: false,
		aliases: ['chat prompt', 'system prompt', 'scene prompt'],
		description: 'saved Scene chat prompt, or empty to use the default',
		get: () => (ChatPrompt.isCustom() ? `custom (${ChatPrompt.currentText().length} characters)` : 'default'),
		set: (text) => {
			const editor = el('dchat-prompt-editor');
			const save = el('dchat-prompt-save');
			if (!editor || !save) return missing('Scene chat prompt');
			editor.value = String(text ?? '');
			editor.dispatchEvent(new Event('input', { bubbles: true }));
			if (save.disabled) return { ok: false, error: 'That prompt cannot be saved (too long, or the default is still loading).' };
			save.click();
			return { value: ChatPrompt.isCustom() ? 'custom' : 'default', label: ChatPrompt.isCustom() ? 'a custom prompt' : 'the default prompt' };
		},
	});

	registerAction({
		id: 'chat.promptReset',
		group: 'Chat',
		label: 'Reset chat prompt',
		aliases: ['reset prompt', 'reset chat prompt', 'default prompt'],
		run: () => {
			if (!click('#dchat-prompt-reset')) return { ok: false, error: 'Reset prompt is not on the page.' };
			return 'Opened the Reset prompt confirmation, the same one as Chat → Prompt.';
		},
	});

	registerSetting({
		id: 'chat.themeRemember',
		group: 'Chat',
		label: 'Remember theme',
		type: 'boolean',
		aliases: ['remember theme', 'save theme'],
		get: () => !!el('dchat-theme-remember')?.checked,
		set: (on) => setBox('dchat-theme-remember', on),
	});

	registerSetting({
		id: 'chat.mic',
		group: 'Chat',
		label: 'Always-on microphone',
		type: 'boolean',
		aliases: ['microphone', 'always on mic', 'voice input', 'mic'],
		get: () => window.__gsMic?.state?.().micMode === 'always',
		set: async (on) => {
			const want = !!on;
			const current = window.__gsMic?.state?.().micMode === 'always';
			if (current !== want) el('desktop-mic-button')?.click();
			await new Promise((resolve) => setTimeout(resolve, 40));
			const now = window.__gsMic?.state?.().micMode === 'always';
			if (now !== want) return { ok: false, error: 'The microphone did not switch. Voice input may be unavailable in this browser.' };
			return now;
		},
	});

	registerAction({
		id: 'chat.rerun',
		group: 'Chat',
		label: 'Re-run scene',
		aliases: ['rerun', 're-run scene', 'run scene again'],
		run: () => {
			const btn = el('gs-rerun-btn');
			if (!btn) return { ok: false, error: 'Re-run is not on the page.' };
			if (btn.disabled) return { ok: false, error: 'There is no scene to re-run yet.' };
			btn.click();
			return 'Re-ran the current scene.';
		},
	});

	registerSetting({
		id: 'chatbots.model',
		group: 'Chatbots',
		label: 'Chatbot model',
		type: 'enum',
		aliases: ['chatbot model', 'bot model'],
		options: () => [...(el('gs-chatbots-model')?.options || [])].filter((opt) => !opt.disabled).map((opt) => ({
			id: opt.value,
			label: opt.dataset.gsLabel || opt.textContent,
		})),
		get: () => el('gs-chatbots-model')?.value || '',
		set: (id) => {
			const select = el('gs-chatbots-model');
			if (!select) return missing('Chatbot model');
			const opt = [...select.options].find((option) => option.value === id);
			if (!opt || opt.disabled) return { ok: false, error: 'That chatbot model is not available.' };
			select.value = id;
			select.dispatchEvent(new Event('change', { bubbles: true }));
			return id;
		},
	});

	registerAction({
		id: 'chat.recordAudio',
		group: 'Chat',
		label: 'Record audio',
		aliases: ['record audio', 'record a voice clip', 'record scene audio'],
		run: () => {
			const btn = el('desktop-record-audio');
			if (!btn || btn.hidden || btn.disabled) return { ok: false, error: 'Audio recording needs GPT 6.3 Astra.' };
			btn.click();
			return 'Recording audio.';
		},
	});

	registerAction({
		id: 'chat.recordVideo',
		group: 'Chat',
		label: 'Record video',
		aliases: ['record video', 'record a clip', 'record scene video'],
		run: () => {
			const btn = el('desktop-record-video');
			if (!btn || btn.hidden || btn.disabled) return { ok: false, error: 'Video recording needs GPT 6.3 Astra.' };
			btn.click();
			return 'Recording video.';
		},
	});

	registerAction({
		id: 'chatbots.recordAudio',
		group: 'Chatbots',
		label: 'Record chatbot audio',
		aliases: ['record chatbot audio', 'record audio for chatbots'],
		run: () => {
			const btn = el('gs-chatbots-record-audio');
			if (!btn || btn.hidden || btn.disabled) return { ok: false, error: 'Audio recording needs GPT 6.3 Astra.' };
			btn.click();
			return 'Recording chatbot audio.';
		},
	});

	registerAction({
		id: 'chatbots.recordVideo',
		group: 'Chatbots',
		label: 'Record chatbot video',
		aliases: ['record chatbot video', 'record video for chatbots'],
		run: () => {
			const btn = el('gs-chatbots-record-video');
			if (!btn || btn.hidden || btn.disabled) return { ok: false, error: 'Video recording needs GPT 6.3 Astra.' };
			btn.click();
			return 'Recording chatbot video.';
		},
	});

	registerSetting({
		id: 'chatbots.useAgent',
		group: 'Chatbots',
		label: 'Chatbots use external agent',
		type: 'boolean',
		aliases: ['chatbots use external agent', 'bots use agent'],
		get: () => !!el('gs-chatbots-use-agent')?.checked,
		set: (on) => setBox('gs-chatbots-use-agent', on),
	});

	registerAction({
		id: 'chatbots.pairAgent',
		group: 'Chatbots',
		label: 'Pair agent',
		aliases: ['pair chatbot agent', 'pair a chatbot agent', 'pair agent'],
		run: () => {
			if (!click('#gs-chatbots-pair')) return { ok: false, error: 'Pair agent is not on the page.' };
			return 'Started agent pairing. Enter the code in the agent tool.';
		},
	});

	registerSetting({
		id: 'chatbots.useMcp',
		group: 'Chatbots',
		label: 'Chatbots use MCP tools',
		type: 'boolean',
		aliases: ['chatbots use mcp', 'bots use mcp tools'],
		get: () => !!el('gs-chatbots-use-mcp')?.checked,
		set: (on) => setBox('gs-chatbots-use-mcp', on),
	});

	registerSetting({
		id: 'meta.modelGen',
		group: 'Meta',
		label: '3D asset generator',
		type: 'boolean',
		aliases: ['3d asset generator', 'generate 3d assets', 'model generator'],
		get: () => !!el('dchat-model-gen-enabled')?.checked,
		set: (on) => setBox('dchat-model-gen-enabled', on),
	});

	registerSetting({
		id: 'meta.modelGenProvider',
		group: 'Meta',
		label: '3D generator provider',
		type: 'enum',
		aliases: ['3d provider', 'model gen provider', 'asset provider'],
		options: () => [...(el('dchat-model-gen-provider')?.options || [])].filter((opt) => opt.value).map((opt) => ({ id: opt.value, label: opt.textContent })),
		get: () => el('dchat-model-gen-provider')?.value || '',
		set: (id) => {
			const select = el('dchat-model-gen-provider');
			if (!select) return missing('3D generator provider');
			if (![...select.options].some((opt) => opt.value === id)) return { ok: false, error: 'That 3D generator is not installed on this server.' };
			select.value = id;
			select.dispatchEvent(new Event('change', { bubbles: true }));
			return select.value;
		},
	});

	registerSetting({
		id: 'meta.modelGenModel',
		group: 'Meta',
		label: '3D generator model',
		type: 'enum',
		aliases: ['3d model', 'generator model', 'asset model'],
		options: () => [...(el('dchat-model-gen-model')?.options || [])].filter((opt) => opt.value).map((opt) => ({ id: opt.value, label: opt.textContent })),
		get: () => el('dchat-model-gen-model')?.value || '',
		set: (id) => {
			const select = el('dchat-model-gen-model');
			if (!select) return missing('3D generator model');
			if (![...select.options].some((opt) => opt.value === id)) return { ok: false, error: 'That model is not in the selected 3D generator.' };
			select.value = id;
			select.dispatchEvent(new Event('change', { bubbles: true }));
			return select.value;
		},
	});

	registerSetting({
		id: 'meta.xrMode',
		group: 'Meta',
		label: 'Headset mode',
		type: 'enum',
		aliases: ['headset mode', 'xr mode', 'ar or vr', 'passthrough mode'],
		options: [
			{ id: 'vr', label: 'VR', aliases: ['vr', 'virtual reality'] },
			{ id: 'ar', label: 'AR', aliases: ['ar', 'augmented reality', 'passthrough'] },
		],
		get: () => window.gsXrMode?.preferred || 'vr',
		set: (id) => {
			const btn = document.querySelector(`#gs-xr-mode [data-xr-mode="${CSS.escape(id)}"]`);
			if (btn) btn.click();
			else window.gsXrMode?.choose?.(id);
			return window.gsXrMode?.preferred || id;
		},
	});

	registerAction({
		id: 'meta.exitVr',
		group: 'Meta',
		label: 'Exit VR',
		aliases: ['exit vr', 'leave vr', 'exit headset'],
		run: () => {
			if (!click('#gs-exit-vr-btn')) return { ok: false, error: 'Exit VR is only available during a headset session.' };
			return 'Left the VR session.';
		},
	});

	registerAction({
		id: 'meta.cardboard',
		group: 'Meta',
		label: 'Cardboard VR',
		aliases: ['cardboard', 'cardboard vr'],
		run: () => {
			const btn = el('cardboard-btn');
			if (!btn || btn.hidden) return { ok: false, error: 'Cardboard VR is only shown on a phone that does not support WebXR.' };
			btn.click();
			return 'Started Cardboard VR.';
		},
	});

	registerSetting({
		id: 'technical.mode',
		group: 'Technical',
		label: 'Technical mode',
		type: 'boolean',
		aliases: ['technical mode', 'advanced mode', 'developer mode'],
		get: () => isTechnicalMode(),
		set: async (on) => setTechnicalMode(!!on, { confirm: false }),
	});

	registerSetting({
		id: 'code.live',
		group: 'Code',
		label: 'Live code updates',
		type: 'boolean',
		aliases: ['live updates', 'live code', 'code live'],
		get: () => !!el('dchat-code-live')?.checked,
		set: (on) => setBox('dchat-code-live', on),
	});

	registerAction({
		id: 'code.apply',
		group: 'Code',
		label: 'Apply code',
		aliases: ['apply code', 'apply edits'],
		run: () => {
			if (!click('#dchat-code-apply')) return { ok: false, error: 'Apply is not on the page.' };
			return 'Applied the code editor, the same as Code → Apply.';
		},
	});

	registerAction({
		id: 'code.revert',
		group: 'Code',
		label: 'Revert code',
		aliases: ['revert code', 'undo code edits'],
		run: () => {
			if (!click('#dchat-code-revert')) return { ok: false, error: 'Revert is not on the page.' };
			return 'Reverted the code editor.';
		},
	});

	registerAction({
		id: 'code.reset',
		group: 'Code',
		label: 'Full code reset',
		aliases: ['full reset', 'reset code', 'rebuild scene from code'],
		run: () => {
			if (!click('#dchat-code-reset')) return { ok: false, error: 'Full reset is not on the page.' };
			return 'Ran a full code reset, the same as Code → Full reset.';
		},
	});

	registerSetting({
		id: 'community.search',
		group: 'Community',
		label: 'Community search',
		type: 'string',
		aliases: ['search scenes', 'community search', 'store search'],
		get: () => el('gs-store-search')?.value || '',
		set: (text) => {
			const input = el('gs-store-search');
			if (!input) return missing('Community search');
			input.value = String(text ?? '');
			input.dispatchEvent(new Event('input', { bubbles: true }));
			return input.value;
		},
	});

	registerSetting({
		id: 'community.order',
		group: 'Community',
		label: 'Community sort',
		type: 'enum',
		aliases: ['sort scenes', 'community sort', 'newest first'],
		options: [
			{ id: 'newest', label: 'Newest first', aliases: ['newest'] },
			{ id: 'oldest', label: 'Oldest first', aliases: ['oldest'] },
		],
		get: () => document.querySelector('#gs-store-order button[aria-pressed="true"]')?.dataset.order || 'newest',
		set: (id) => {
			if (!click(`#gs-store-order button[data-order="${CSS.escape(id)}"]`)) return missing('Community sort');
			return id;
		},
	});

	registerSetting({
		id: 'community.when',
		group: 'Community',
		label: 'Community created filter',
		type: 'enum',
		aliases: ['created filter', 'community date', 'this week'],
		options: [
			{ id: '', label: 'Any time', aliases: ['any', 'any time', 'all time'] },
			{ id: 'week', label: 'This week', aliases: ['week'] },
			{ id: 'month', label: 'This month', aliases: ['month'] },
			{ id: 'year', label: 'This year', aliases: ['year'] },
		],
		get: () => el('gs-store-when')?.value || '',
		set: (id) => {
			const select = el('gs-store-when');
			if (!select) return missing('Community date filter');
			select.value = id;
			select.dispatchEvent(new Event('change', { bubbles: true }));
			return select.value;
		},
	});

	registerSetting({
		id: 'community.genre',
		group: 'Community',
		label: 'Community genre chip',
		type: 'enum',
		aliases: ['genre chip', 'store genre', 'community category'],
		options: () => [...document.querySelectorAll('#gs-store-chips .gs-store-chip')].map((btn) => ({ id: btn.dataset.cat || '', label: btn.textContent.trim() })),
		get: () => document.querySelector('#gs-store-chips .gs-store-chip.active')?.dataset.cat || '',
		set: (id) => {
			const btn = document.querySelector(`#gs-store-chips .gs-store-chip[data-cat="${CSS.escape(id)}"]`);
			if (!btn) return { ok: false, error: 'That genre is not in the Community chips.' };
			btn.click();
			return id;
		},
	});

	registerAction({
		id: 'community.upload',
		group: 'Community',
		label: 'Upload current scene',
		aliases: ['upload scene', 'publish scene', 'upload to community'],
		run: () => {
			window.gsChatPanel?.action?.('community:upload');
			return 'Started Upload Current Scene, the same as Community → Upload.';
		},
	});

	registerAction({
		id: 'community.refresh',
		group: 'Community',
		label: 'Refresh community',
		aliases: ['refresh community', 'reload store'],
		run: () => {
			window.gsChatPanel?.action?.('community:refresh');
			return 'Refreshed the community list.';
		},
	});

	registerAction({
		id: 'scenes.exampleRobot',
		group: 'Scenes',
		label: 'Load talking robot example',
		aliases: ['talking robot', 'example robot', 'load example'],
		run: () => {
			window.gsChatPanel?.action?.('scenes:exampleRobot');
			return 'Loaded the Talking robot example.';
		},
	});

	registerAction({
		id: 'scenes.import',
		group: 'Scenes',
		label: 'Import scene file',
		aliases: ['import scene', 'import vrscene', 'open scene file'],
		run: () => {
			window.gsChatPanel?.action?.('scenes:importFile');
			return 'Opened the scene file picker.';
		},
	});

	registerAction({
		id: 'scenes.saveVrscene',
		group: 'Scenes',
		label: 'Save .vrscene.json',
		aliases: ['save scene', 'save vrscene', 'download scene', 'save scene file', 'download vrscene'],
		run: () => {
			window.gsChatPanel?.action?.('scenes:downloadVrscene');
			return 'Saved the current scene as a .vrscene.json file.';
		},
	});

	registerAction({
		id: 'scenes.importModel',
		group: 'Scenes',
		label: 'Import 3D model',
		aliases: ['import model', 'import glb', 'import 3d model'],
		run: () => {
			window.gsChatPanel?.action?.('scenes:importModel');
			return 'Opened the 3D model import picker.';
		},
	});

	registerAction({
		id: 'scenes.restoreAutosave',
		group: 'Scenes',
		label: 'Restore autosave',
		aliases: ['restore autosave', 'load autosave', 'recover autosave', 'restore scene'],
		run: async () => {
			const entry = document.getElementById('dchat-autosave-entry');
			if (entry) {
				entry.click();
				return 'Loaded the autosave from the Scenes tab.';
			}
			if (!window.gsAutosave?.restore) return { ok: false, error: 'Autosave is not ready.' };
			const loaded = await window.gsAutosave.restore();
			if (!loaded) return { ok: false, error: 'There is no autosave to restore.' };
			return 'Restored the autosaved scene.';
		},
	});

	registerAction({
		id: 'scenes.dismissAutosave',
		group: 'Scenes',
		label: 'Dismiss autosave prompt',
		aliases: ['dismiss autosave', 'hide restore prompt', 'dismiss restore'],
		run: async () => {
			const btn = document.getElementById('gs-autosave-dismiss');
			if (btn && window.gsAutosave?.promptVisible?.()) {
				btn.click();
				return 'Dismissed the restore prompt. The autosave is still on the Scenes tab.';
			}
			if (!window.gsAutosave?.dismissPrompt) return { ok: false, error: 'Autosave is not ready.' };
			await window.gsAutosave.dismissPrompt();
			return 'Dismissed the restore prompt. The autosave is still on the Scenes tab.';
		},
	});

	registerAction({
		id: 'themes.reset',
		group: 'Community',
		label: 'Reset theme',
		aliases: ['reset theme', 'default theme'],
		run: () => {
			window.gsChatPanel?.action?.('themes:reset');
			return 'Reset the editor theme to the default.';
		},
	});

	registerAction({
		id: 'themes.upload',
		group: 'Community',
		label: 'Upload theme',
		aliases: ['upload theme', 'share theme'],
		run: () => {
			window.gsChatPanel?.action?.('themes:upload');
			return 'Started Upload Current Theme.';
		},
	});

	registerDynamic(() => {
		const schemes = window.gsControls?.customSchemes || [];
		const out = [];
		for (const scheme of schemes) {
			for (const param of scheme.params || []) {
				const type = param.type === 'boolean' ? 'boolean' : param.type === 'number' ? 'number' : param.type === 'select' ? 'enum' : 'string';
				out.push({
					id: `custom.${scheme.id}.${param.name}`,
					group: 'Custom Controls',
					label: `${scheme.name}: ${param.label || param.name}`,
					type,
					min: param.min,
					max: param.max,
					step: param.step,
					options: type === 'enum' ? (param.options || []).map((opt) => ({ id: opt.value || opt, label: opt.label || opt.value || opt })) : undefined,
					aliases: [`${scheme.name} ${param.label || param.name}`],
					get: () => scheme.values?.[param.name],
					set: (value) => {
						const handle = window.gsControls?.getCustomScheme?.(scheme.id);
						if (!handle?.set) return { ok: false, error: 'That custom control is gone.' };
						if (!handle.set(param.name, value)) return { ok: false, error: `${param.label || param.name} did not accept that value.` };
						return handle.get(param.name);
					},
				});
			}
		}
		return out;
	});

	window.gsSettings = gsSettingsApi;
}

export function gsSettingToolDef() {
	return {
		name: GS_SETTING_TOOL_NAME,
		description: 'Read or change a GS editor setting, or run a menu action (HDRI, VR field of view, TTS and other dependencies, camera, export, MCP, and the rest of the settings list in the user message). Use this instead of vr-exec for editor settings. After it returns, tell the user the confirmation, including a value that was clamped or the choice that was matched. If it says several settings match, ask which one.',
		parameters: {
			type: 'object',
			additionalProperties: true,
			properties: {
				op: { type: 'string', enum: ['list', 'get', 'set', 'action'], description: 'list, get, set, or action' },
				id: { type: 'string', description: 'Setting or action id, or a plain name such as "night hdri" or "vr field of view".' },
				value: { anyOf: [{ type: 'string' }, { type: 'number' }, { type: 'boolean' }], description: 'New value for op set.' },
				args: { type: 'object', additionalProperties: true, description: 'Arguments for an action, such as {"url":"https://example.com/mcp"} or {"format":"fbx"}.' },
			},
			required: ['op'],
		},
	};
}

export function sceneToolDefs(mcpDefs) {
	const rest = Array.isArray(mcpDefs) ? mcpDefs.filter((tool) => tool && tool.name !== GS_SETTING_TOOL_NAME) : [];
	return [gsSettingToolDef(), ...rest];
}

export async function runSceneTool(args) {
	try {
		return await executeGsSetting(args || {});
	} catch (err) {
		return { text: err?.message || 'The setting change failed.', isError: true };
	}
}

export function settingsPromptSection() {
	return [
		'GS settings you can change from this chat: call the gs_setting tool (op list, get, set, or action). Do not use vr-exec for editor settings, HDRI, field of view, dependencies, export, or MCP. If you cannot call tools, reply with one fenced block whose language tag is gs-setting and whose body is JSON: {"op":"set","id":"env.hdri","value":"night"}. Then tell the user exactly what was set. If the result says a value was clamped or a close name was chosen, repeat that. If several settings match, ask which one instead of guessing.',
		catalogText(),
	].join('\n');
}

export async function applyGsSettingText(text) {
	const notes = [];
	const re = new RegExp(BLOCK_RE.source, BLOCK_RE.flags);
	let match;
	while ((match = re.exec(String(text || '')))) {
		const body = match[1].trim();
		if (!body) continue;
		let parsed;
		try { parsed = JSON.parse(body); }
		catch {
			notes.push({ ok: false, text: 'A gs-setting block was not valid JSON, so nothing was changed.', args: {} });
			continue;
		}
		const calls = Array.isArray(parsed) ? parsed : [parsed];
		for (const call of calls) {
			const result = await runSceneTool(call);
			notes.push({ ok: !result.isError, text: result.text, args: call });
		}
	}
	return notes;
}

export const gsSettingsApi = {
	list: (query) => executeGsSetting({ op: 'list', id: query || '' }),
	get: (id) => executeGsSetting({ op: 'get', id }),
	set: (id, value) => executeGsSetting({ op: 'set', id, value }),
	run: (id, args) => executeGsSetting({ op: 'action', id, args }),
	catalog: () => catalogText(),
	execute: (input) => executeGsSetting(input),
};
