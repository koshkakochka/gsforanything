import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import * as THREE from '../../site-source/vendor_modules/three/build/three.module.js';
import { faceMeshYawOnly } from '../../site-source/vrWindows.js';

function yawError(mesh, cameraWorld) {
	const local = cameraWorld.clone();
	if (mesh.parent) mesh.parent.worldToLocal(local);
	const dx = local.x - mesh.position.x;
	const dz = local.z - mesh.position.z;
	const want = Math.atan2(dx, dz);
	return Math.atan2(Math.sin(mesh.rotation.y - want), Math.cos(mesh.rotation.y - want));
}

test('a window yaws toward the camera and stays upright', () => {
	const parent = new THREE.Group();
	const mesh = new THREE.Mesh();
	mesh.position.set(0, 1.4, -1.5);
	parent.add(mesh);
	const camera = new THREE.Vector3(1.2, 2.4, 0.4);
	faceMeshYawOnly(mesh, camera);
	assert.ok(Math.abs(mesh.rotation.x) < 1e-6);
	assert.ok(Math.abs(mesh.rotation.z) < 1e-6);
	assert.ok(Math.abs(yawError(mesh, camera)) < 1e-6);
	mesh.updateMatrixWorld(true);
	const front = new THREE.Vector3(0, 0, 1).transformDirection(mesh.matrixWorld);
	const toCam = camera.clone().sub(mesh.getWorldPosition(new THREE.Vector3()));
	toCam.y = 0;
	assert.ok(front.dot(toCam.normalize()) > 0.99);
	const placed = mesh.position.clone();
	const side = new THREE.Vector3(-0.8, 0.2, 1.1);
	faceMeshYawOnly(mesh, side);
	assert.ok(mesh.position.distanceTo(placed) < 1e-6);
	assert.ok(Math.abs(mesh.rotation.x) < 1e-6);
	assert.ok(Math.abs(mesh.rotation.z) < 1e-6);
	mesh.updateMatrixWorld(true);
	const frontSide = new THREE.Vector3(0, 0, 1).transformDirection(mesh.matrixWorld);
	const toSide = side.clone().sub(mesh.getWorldPosition(new THREE.Vector3()));
	toSide.y = 0;
	assert.ok(frontSide.dot(toSide.normalize()) > 0.99);
});

test('hand tracking is optional and pinch uses the same select path', () => {
	const main = readFileSync(new URL('../../site-source/main.js', import.meta.url), 'utf8');
	assert.match(main, /optionalFeatures:\s*\[[^\]]*['"]hand-tracking['"]/);
	assert.match(main, /addEventListener\('pinchstart',\s*onXRSelectStart\)/);
	assert.match(main, /addEventListener\('pinchend',\s*onXRSelectEnd\)/);
	assert.match(main, /createHandModel\(hand,\s*'spheres'\)/);
	const button = readFileSync(new URL('../../site-source/threejsAddons/XRButton.js', import.meta.url), 'utf8');
	assert.doesNotMatch(button, /requiredFeatures:\s*\[[^\]]*hand-tracking/);
});
