// Mixed Reality Capture: cfg parse/export, coordinates, depth split, quad layout, persistence.
import * as THREE from '../../site-source/vendor_modules/three/build/three.module.js';
import {
	parseExternalCameraCfg, exportExternalCameraCfg, steamVrCfgToThree, threePoseToSteamVrCfg,
	applyCfgToCamera, cameraToCfg, hmdSplitDistance, splitPlaneParams, pointLayer,
	quadViewLayout, defaultMrcState, normalizeMrcState, loadMrcState, saveMrcState,
	chromaKeyRgba, MRC_STORAGE_KEY,
} from '../../site-source/mrc.js';

let pass = 0, fail = 0;
const check = (name, ok, detail = '') => {
	if (ok) pass++;
	else fail++;
	console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${ok || detail === '' ? '' : ' — ' + detail}`);
};

const sample = `x=0.25
y=1.4
z=2.1
rx=-8.5
ry=12
rz=0.5
fov=72
near=0.08
far=80
`;

{
	const p = parseExternalCameraCfg(sample);
	check('cfg key=value parse', p.ok && p.cfg.x === 0.25 && p.cfg.fov === 72 && p.cfg.near === 0.08 && p.cfg.far === 80, JSON.stringify(p));
	const round = parseExternalCameraCfg(exportExternalCameraCfg(p.cfg));
	check('cfg export round-trip', round.ok && round.cfg.x === 0.25 && round.cfg.ry === 12 && round.cfg.fov === 72, JSON.stringify(round));
}

{
	const p = parseExternalCameraCfg('0.1 1.2 2.3 1 2 3 55 0.1 90');
	check('cfg numeric row parse', p.ok && p.cfg.z === 2.3 && p.cfg.fov === 55 && p.cfg.far === 90, JSON.stringify(p));
}

{
	const p = parseExternalCameraCfg('{"x":1,"y":2,"z":3,"rx":4,"ry":5,"rz":6,"fov":50}');
	check('cfg JSON parse fills near/far defaults', p.ok && p.cfg.x === 1 && p.cfg.near > 0 && p.cfg.far >= 1, JSON.stringify(p));
}

{
	const bad = parseExternalCameraCfg('fov=60');
	check('cfg missing pose is rejected', !bad.ok && /x, y, z/.test(bad.error || ''), JSON.stringify(bad));
}

{
	const pose = steamVrCfgToThree({ x: 1, y: 1.5, z: -2, rx: 10, ry: 90, rz: -5, fov: 60, near: 0.1, far: 40 });
	check('SteamVR→Three position is identity (shared Y-up metres)', pose.position.x === 1 && pose.position.y === 1.5 && pose.position.z === -2);
	check('SteamVR→Three rotation is degrees to radians YXZ', Math.abs(pose.rotation.x - 10 * Math.PI / 180) < 1e-9 && pose.rotation.order === 'YXZ');
	const back = threePoseToSteamVrCfg(pose);
	check('Three→SteamVR round-trip', Math.abs(back.rx - 10) < 1e-6 && Math.abs(back.ry - 90) < 1e-6 && back.z === -2, JSON.stringify(back));
}

{
	const cam = new THREE.PerspectiveCamera();
	applyCfgToCamera(cam, { x: 0.3, y: 1.4, z: 2, rx: -6, ry: 15, rz: 1, fov: 70, near: 0.05, far: 60 });
	const cfg = cameraToCfg(cam);
	check('camera apply/read cfg', Math.abs(cfg.x - 0.3) < 1e-6 && Math.abs(cfg.rx + 6) < 1e-4 && Math.abs(cfg.fov - 70) < 1e-6, JSON.stringify(cfg));
}

{
	const d = hmdSplitDistance({ x: 0, y: 1.5, z: 2 }, { x: 0, y: 1.6, z: 0 }, 0);
	check('HMD split distance is Euclidean camera→headset', Math.abs(d - Math.hypot(0, 0.1, -2)) < 1e-9, String(d));
	const d2 = hmdSplitDistance({ x: 0, y: 1.5, z: 2 }, { x: 0, y: 1.6, z: 0 }, 0.25);
	check('depth offset adds to the split distance', Math.abs(d2 - d - 0.25) < 1e-9, String(d2));
}

{
	const cam = { x: 0, y: 1.5, z: 2 };
	const fwd = { x: 0, y: 0, z: -1 };
	const dist = 2;
	check('point closer than the plane is foreground', pointLayer({ x: 0, y: 1.5, z: 1.2 }, cam, fwd, dist) === 'foreground');
	check('point farther than the plane is background', pointLayer({ x: 0, y: 1.5, z: -0.5 }, cam, fwd, dist) === 'background');
	const fg = splitPlaneParams(cam, fwd, dist, 'foreground');
	const bg = splitPlaneParams(cam, fwd, dist, 'background');
	// Plane point is cam + fwd * dist = (0, 1.5, 0)
	const side = (pl, p) => pl.nx * p.x + pl.ny * p.y + pl.nz * p.z + pl.constant;
	check('foreground plane keeps the camera side (positive)', side(fg, { x: 0, y: 1.5, z: 1 }) > 0 && side(fg, { x: 0, y: 1.5, z: -1 }) < 0);
	check('background plane keeps the far side (positive)', side(bg, { x: 0, y: 1.5, z: -1 }) > 0 && side(bg, { x: 0, y: 1.5, z: 1 }) < 0);
}

{
	const q = quadViewLayout(1920, 1080);
	check('quad layout is 2×2', q.foreground.w === 960 && q.foreground.h === 540 && q.mask.x === 960 && q.background.y === 540 && q.full.x === 960 && q.full.y === 540);
	check('quad GL origins put foreground/mask on the top row', q.foreground.glY === 540 && q.mask.glY === 540 && q.background.glY === 0 && q.full.glY === 0);
	check('LIV order: TL fg, TR mask, BL bg, BR full', q.foreground.x === 0 && q.foreground.y === 0 && q.mask.x === 960 && q.mask.y === 0 && q.background.x === 0 && q.background.y === 540 && q.full.x === 960 && q.full.y === 540);
}

{
	const store = {
		data: {},
		getItem(k) { return this.data[k] ?? null; },
		setItem(k, v) { this.data[k] = String(v); },
	};
	const saved = saveMrcState({ enabled: true, mode: 'quad', fov: 80, chromaColor: '#0f0', depthOffset: 0.2 }, store);
	check('persistence writes gs.mrc.v1', store.data[MRC_STORAGE_KEY] && saved.enabled && saved.mode === 'quad' && saved.fov === 80);
	const loaded = loadMrcState(store);
	check('persistence reloads normalized state', loaded.enabled && loaded.mode === 'quad' && loaded.chromaColor === '#00ff00' && loaded.depthOffset === 0.2);
	check('unknown mode falls back to spectator', normalizeMrcState({ mode: 'nope' }).mode === defaultMrcState().mode);
	check('disabled is the default', defaultMrcState().enabled === false && defaultMrcState().webcam === false);
}

{
	const key = { r: 0, g: 1, b: 0 };
	const keyed = chromaKeyRgba(0.02, 0.98, 0.01, key, 0.4, 0.08, 0.1);
	const kept = chromaKeyRgba(0.8, 0.2, 0.2, key, 0.4, 0.08, 0.1);
	check('chroma key punches green', keyed.a < 0.05, JSON.stringify(keyed));
	check('chroma key keeps non-green', kept.a > 0.95, JSON.stringify(kept));
}

console.log(`${pass}/${pass + fail} passed`);
process.exit(fail ? 1 : 0);
