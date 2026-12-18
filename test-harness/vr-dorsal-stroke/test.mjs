import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from '../../site-source/vendor_modules/three/build/three.module.js';
import { createDorsalStroke, measureDorsalStroke } from '../../site-source/vrDorsalStroke.js';

// A flat right hand, fingers toward +X, back toward +Z. Joint +Y is the
// dorsal normal, matching the WebXR hand joint frame.
function pose(tip) {
	const parent = new THREE.Group();
	const dorsal = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, 1));
	const add = (name, x, y, z, joints, orient) => {
		const o = new THREE.Object3D();
		o.position.set(x, y, z);
		if (orient) o.quaternion.copy(dorsal);
		o.visible = true;
		parent.add(o);
		joints[name] = o;
	};
	const right = {};
	add('wrist', 0, 0, 0, right, true);
	add('middle-finger-metacarpal', 0.04, 0, 0, right, true);
	add('middle-finger-phalanx-proximal', 0.09, 0, 0, right, true);
	add('index-finger-phalanx-proximal', 0.08, 0.03, 0, right, true);
	add('pinky-finger-phalanx-proximal', 0.08, -0.03, 0, right, true);
	// Curled middle fingertip on the palm side (world -Z).
	add('middle-finger-tip', 0.12, 0, -0.02, right, true);
	const left = {};
	add('index-finger-tip', tip[0], tip[1], tip[2], left, false);
	parent.updateWorldMatrix(true, true);
	return {
		rightHand: { joints: right, updateWorldMatrix: (a, b) => parent.updateWorldMatrix(a, b) },
		leftHand: { joints: left, updateWorldMatrix: (a, b) => parent.updateWorldMatrix(a, b) },
		setTip(p) { left['index-finger-tip'].position.set(p[0], p[1], p[2]); parent.updateWorldMatrix(true, true); }
	};
}

test('the back of the hand is a contact and the palm is not', () => {
	const onBack = pose([0.04, 0, 0.02]);
	const back = measureDorsalStroke(onBack.rightHand, onBack.leftHand);
	assert.equal(back.ok, true);
	assert.ok(back.dorsal > 0.01 && back.dorsal < 0.035, back.dorsal);
	assert.ok(back.t > 0.3 && back.t < 0.6, back.t);

	const onPalm = pose([0.04, 0, -0.02]);
	const palm = measureDorsalStroke(onPalm.rightHand, onPalm.leftHand);
	assert.equal(palm.ok, true);
	assert.ok(palm.dorsal < -0.01, palm.dorsal);
	const stroke = createDorsalStroke();
	assert.equal(stroke.update(palm), 0);
	onPalm.setTip([0.08, 0, -0.02]);
	assert.equal(stroke.update(measureDorsalStroke(onPalm.rightHand, onPalm.leftHand)), 0);
	assert.equal(stroke.scrolling, false);
});

test('wrist toward knuckles scrolls down and knuckles toward wrist scrolls up', () => {
	const rig = pose([0.01, 0, 0.02]);
	const stroke = createDorsalStroke();
	const step = (x) => {
		rig.setTip([x, 0, 0.02]);
		return stroke.update(measureDorsalStroke(rig.rightHand, rig.leftHand));
	};
	assert.equal(step(0.01), 0);
	let down = 0;
	for (let x = 0.02; x <= 0.085; x += 0.008) down += step(x);
	assert.ok(down > 50, down);
	assert.equal(stroke.scrolling, true);
	let up = 0;
	for (let x = 0.077; x >= 0.01; x -= 0.008) up += step(x);
	assert.ok(up < -50, up);
});

test('a finger resting on the back does not scroll', () => {
	const rig = pose([0.04, 0, 0.02]);
	const stroke = createDorsalStroke();
	let moved = 0;
	for (let i = 0; i < 8; i++) {
		rig.setTip([0.04 + (i % 2 ? 0.001 : -0.001), 0, 0.02]);
		moved += stroke.update(measureDorsalStroke(rig.rightHand, rig.leftHand));
	}
	assert.equal(moved, 0);
	assert.equal(stroke.scrolling, false);
});

test('a touch past the side of the hand is ignored', () => {
	const rig = pose([0.04, 0.08, 0.02]);
	const sample = measureDorsalStroke(rig.rightHand, rig.leftHand);
	const stroke = createDorsalStroke();
	assert.equal(stroke.update(sample), 0);
	rig.setTip([0.08, 0.08, 0.02]);
	assert.equal(stroke.update(measureDorsalStroke(rig.rightHand, rig.leftHand)), 0);
	assert.equal(stroke.scrolling, false);
});
