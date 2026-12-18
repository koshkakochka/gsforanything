import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from '../../site-source/vendor_modules/three/build/three.module.js';
import { createIndexAim, createThumbMiddleTap, INDEX_AIM_ALPHA } from '../../site-source/vrIndexPointer.js';

test('index aim eases toward the finger instead of jumping', () => {
	const aim = createIndexAim();
	assert.equal(aim.update(new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, 0, -1)), true);
	assert.ok(Math.abs(aim.origin.x) < 1e-6);
	aim.update(new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 1, 0));
	assert.ok(Math.abs(aim.origin.x - INDEX_AIM_ALPHA) < 1e-6);
	assert.ok(aim.dir.y > 0.2 && aim.dir.z < -0.2);
	assert.ok(Math.abs(aim.dir.length() - 1) < 1e-6);
});

test('thumb and middle finger tap uses press and release hysteresis', () => {
	const tap = createThumbMiddleTap();
	const thumb = 0.009;
	const middle = 0.007;
	assert.equal(tap.update(0.05, thumb, middle), null);
	assert.equal(tap.held, false);
	assert.equal(tap.update(0.02, thumb, middle), 'down');
	assert.equal(tap.update(0.028, thumb, middle), null);
	assert.equal(tap.held, true);
	assert.equal(tap.update(0.04, thumb, middle), 'up');
	assert.equal(tap.held, false);
});

test('a tap without joint radii still presses near 2.2 cm and releases near 3.2 cm', () => {
	const tap = createThumbMiddleTap();
	assert.equal(tap.update(0.03, 0, 0), null);
	assert.equal(tap.update(0.021, 0, 0), 'down');
	assert.equal(tap.update(0.03, 0, 0), null);
	assert.equal(tap.update(0.034, 0, 0), 'up');
});
