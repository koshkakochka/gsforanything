// Registry: resolve, clamp, ambiguity, and the five plain-language examples.
import {
	clearRegistry, registerSetting, registerAction, executeGsSetting, setSetting,
} from '../../site-source/settingsRegistry.js';

let pass = 0, fail = 0;
const check = (name, ok, detail = '') => {
	if (ok) pass++;
	else fail++;
	console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${ok || detail === '' ? '' : ' — ' + detail}`);
};

clearRegistry();
const store = { fov: 180, tts: false, hdri: 'none', mode: 'map' };
registerSetting({
	id: 'render.fov',
	label: 'VR field of view',
	type: 'number',
	min: 30,
	max: 360,
	aliases: ['vr field of view', 'vr fov', 'field of view', 'sbs fov'],
	get: () => store.fov,
	set: (n) => { store.fov = n; return n; },
});
registerSetting({
	id: 'deps.tts',
	label: 'In-browser TTS',
	type: 'boolean',
	aliases: ['in-browser tts', 'in-browser tts dependency', 'tts dependency', 'mespeak'],
	get: () => store.tts,
	set: (on) => { store.tts = !!on; return store.tts; },
});
registerSetting({
	id: 'env.hdri',
	label: 'HDRI',
	type: 'url',
	aliases: ['hdri', 'night hdri', 'load hdri', '360 environment'],
	options: [
		{ id: 'day', label: 'Day', aliases: ['day', 'sunny'] },
		{ id: 'sunset', label: 'Sunset' },
		{ id: 'night', label: 'Night', aliases: ['night', 'stars'] },
		{ id: 'night-park', label: 'Night park', aliases: ['night park'] },
	],
	get: () => store.hdri,
	set: async (id) => { store.hdri = id; return id; },
});
registerSetting({
	id: 'controls.cameraMode',
	label: 'Camera mode',
	type: 'enum',
	aliases: ['camera mode', 'camera controls'],
	options: [
		{ id: 'orbit', label: 'Orbit' },
		{ id: 'map', label: 'Map' },
		{ id: 'fly', label: 'Fly' },
	],
	get: () => store.mode,
	set: (id) => { store.mode = id; return id; },
});
registerSetting({
	id: 'env.sceneMode',
	label: 'Scene mode',
	type: 'enum',
	aliases: ['scene mode'],
	options: [{ id: '2d', label: '2D' }, { id: '3d', label: '3D' }],
	get: () => '3d',
	set: () => '3d',
});
registerAction({
	id: 'export',
	label: 'Export scene',
	aliases: ['export', 'export scene', 'export fbx', 'export glb', 'save as fbx'],
	run: async (args) => `Exported ${args.format || 'glb'}.`,
});
registerAction({
	id: 'mcp.add',
	label: 'Add MCP server',
	aliases: ['add mcp', 'set up an mcp', 'mcp server'],
	run: async (args) => args.url ? `Added MCP server “MCP” (${args.url}).` : { ok: false, error: 'Enter a full http or https URL.' },
});

const night = await executeGsSetting({ op: 'set', id: 'load in the night hdri' });
check('night hdri phrase sets Night', night.text.includes('Night') && store.hdri === 'night', night.text);

const fov = await executeGsSetting({ op: 'set', id: 'set the VR field of view to 200 degrees' });
check('vr fov phrase sets 200', store.fov === 200 && /200/.test(fov.text), fov.text);

const fovHi = await setSetting('render.fov', 500);
check('fov 500 clamps to 360 and says so', store.fov === 360 && /360/.test(fovHi.message) && /clamped/i.test(fovHi.message), fovHi.message);

const fovBad = await setSetting('render.fov', 'lots');
check('fov rejects a non-number', !fovBad.ok && store.fov === 360, fovBad.message);

const tts = await executeGsSetting({ op: 'set', id: 'use the in-browser tts dependency' });
check('tts phrase turns the dependency on', store.tts === true && /on/i.test(tts.text), tts.text);

const exported = await executeGsSetting({ op: 'action', id: 'export the scene as an fbx' });
check('export phrase names fbx', /fbx/i.test(exported.text), exported.text);

const mcp = await executeGsSetting({ op: 'action', id: 'set up an MCP at https://mcp.deepwiki.com/mcp for GS to use' });
check('mcp phrase keeps the url', /mcp\.deepwiki\.com/.test(mcp.text), mcp.text);

const ambiguous = await setSetting('mode', 'fly');
check('bare mode is ambiguous and does not change the camera', !ambiguous.ok && ambiguous.ambiguous && store.mode === 'map', ambiguous.message);

const exact = await setSetting('controls.cameraMode', 'fly');
check('exact camera id sets Fly', exact.ok && store.mode === 'fly', exact.message);

const listed = await executeGsSetting({ op: 'list' });
check('list includes the registered settings', /render\.fov/.test(listed.text) && /deps\.tts/.test(listed.text) && /mcp\.add/.test(listed.text), listed.text.slice(0, 180));

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
