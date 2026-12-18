/**
 * VR-only scroll gesture: the left index fingertip stroked along the back
 * of the right hand. t = 0 at the wrist, t = 1 at the middle-finger knuckle.
 * Toward the wrist scrolls up; toward the knuckles scrolls down.
 *
 * WebXR hand joints point their local +Y out of the back of the hand. The
 * right hand's middle fingertip is used as a check: a relaxed finger curls
 * onto the palm, so if it sits on the +Y side the normal is flipped and only
 * the back of the hand can start a stroke.
 */

import * as THREE from 'three';

export const DORSAL_ENTER_M = 0.035;
export const DORSAL_EXIT_M = 0.046;
export const DORSAL_ENTER_PALM_M = 0.005;
export const DORSAL_EXIT_PALM_M = 0.012;
export const LATERAL_MARGIN_M = 0.016;
export const STROKE_DEADZONE_M = 0.005;
export const STROKE_MIN_STEP_M = 0.002;
export const STROKE_PX_PER_M = 4800;

const _tip = new THREE.Vector3();
const _knuckle = new THREE.Vector3();
const _index = new THREE.Vector3();
const _pinky = new THREE.Vector3();
const _midTip = new THREE.Vector3();
const _axis = new THREE.Vector3();
const _lat = new THREE.Vector3();
const _rel = new THREE.Vector3();

function ready(joint) {
	return !!(joint && joint.visible !== false);
}

function place(joint, out) {
	joint.updateWorldMatrix(true, false);
	return out.setFromMatrixPosition(joint.matrixWorld);
}

function localY(joint, out) {
	const e = joint.matrixWorld.elements;
	out.set(e[4], e[5], e[6]);
	const len = out.length();
	return len > 1e-6 ? out.multiplyScalar(1 / len) : null;
}

const _sample = {
	t: 0, along: 0, lateral: 0, dorsal: 0, latMin: 0, latMax: 0, ok: false
};

/**
 * Project the left index tip onto the right hand's dorsal palm.
 * Returns a reused sample; null when either hand is missing a joint.
 * `sample.ok` is always false on the returned object when the palm frame
 * cannot be built. Callers must read it synchronously.
 */
export function measureDorsalStroke(rightHand, leftHand) {
	_sample.ok = false;
	const rj = rightHand && rightHand.joints;
	const lj = leftHand && leftHand.joints;
	if (!rj || !lj) return null;
	const wrist = rj.wrist;
	const knuckle = rj['middle-finger-phalanx-proximal'];
	const indexK = rj['index-finger-phalanx-proximal'];
	const pinkyK = rj['pinky-finger-phalanx-proximal'];
	const meta = rj['middle-finger-metacarpal'];
	const midTip = rj['middle-finger-tip'];
	const tip = lj['index-finger-tip'];
	if (![wrist, knuckle, indexK, pinkyK, tip].every(ready)) return null;
	if (rightHand.updateWorldMatrix) rightHand.updateWorldMatrix(true, true);
	if (leftHand.updateWorldMatrix) leftHand.updateWorldMatrix(true, true);

	place(wrist, _sampleOrigin);
	place(knuckle, _knuckle);
	place(indexK, _index);
	place(pinkyK, _pinky);
	place(tip, _tip);

	const orient = ready(meta) ? meta : wrist;
	if (!localY(orient, _axis)) return null;
	// A curled middle finger hangs off the palm. If that tip is on the +Y
	// side, this runtime's +Y points into the palm, so flip it.
	if (ready(midTip)) {
		place(midTip, _midTip);
		const side = _rel.subVectors(_midTip, _sampleOrigin).dot(_axis);
		if (side > 0.012) _axis.negate();
	}

	_lat.subVectors(_knuckle, _sampleOrigin);
	_lat.addScaledVector(_axis, -_lat.dot(_axis));
	const length = _lat.length();
	if (length < 0.02) return null;
	_lat.multiplyScalar(1 / length);
	_sampleLong.copy(_lat);

	_lat.subVectors(_pinky, _index);
	_lat.addScaledVector(_axis, -_lat.dot(_axis));
	_lat.addScaledVector(_sampleLong, -_lat.dot(_sampleLong));
	if (_lat.lengthSq() < 1e-6) return null;
	_lat.normalize();

	const indexLat = _rel.subVectors(_index, _sampleOrigin).dot(_lat);
	const pinkyLat = _rel.subVectors(_pinky, _sampleOrigin).dot(_lat);
	const along = _rel.subVectors(_tip, _sampleOrigin).dot(_sampleLong);

	_sample.t = along / length;
	_sample.along = along;
	_sample.lateral = _rel.subVectors(_tip, _sampleOrigin).dot(_lat);
	_sample.dorsal = _rel.subVectors(_tip, _sampleOrigin).dot(_axis);
	_sample.latMin = Math.min(indexLat, pinkyLat);
	_sample.latMax = Math.max(indexLat, pinkyLat);
	_sample.ok = true;
	return _sample;
}

const _sampleOrigin = new THREE.Vector3();
const _sampleLong = new THREE.Vector3();

function touching(sample, held) {
	const pad = held ? LATERAL_MARGIN_M + 0.008 : LATERAL_MARGIN_M;
	const t0 = held ? -0.12 : -0.05;
	const t1 = held ? 1.12 : 1.05;
	const dLo = held ? -DORSAL_EXIT_PALM_M : -DORSAL_ENTER_PALM_M;
	const dHi = held ? DORSAL_EXIT_M : DORSAL_ENTER_M;
	if (sample.t < t0 || sample.t > t1) return false;
	if (sample.lateral < sample.latMin - pad || sample.lateral > sample.latMax + pad) return false;
	if (sample.dorsal < dLo || sample.dorsal > dHi) return false;
	return true;
}

/** Per-hand-pair stroke. Positive pixels scroll down (scrollTop increases). */
export function createDorsalStroke() {
	let phase = 'idle';
	let anchor = 0;
	let smooth = 0;
	let last = 0;
	const api = {
		get scrolling() { return phase === 'scroll'; },
		// True while the left index is on the back of the right hand, including
		// the moment before the stroke has moved far enough to scroll.
		get active() { return phase !== 'idle'; },
		reset() { phase = 'idle'; },
		update(sample) {
			const held = phase !== 'idle';
			if (!sample || !sample.ok || !touching(sample, held)) {
				api.reset();
				return 0;
			}
			if (!held) {
				phase = 'contact';
				anchor = smooth = last = sample.along;
				return 0;
			}
			smooth += (sample.along - smooth) * 0.62;
			if (phase === 'contact') {
				if (Math.abs(smooth - anchor) < STROKE_DEADZONE_M) return 0;
				phase = 'scroll';
				last = smooth;
				return 0;
			}
			const delta = smooth - last;
			if (Math.abs(delta) < STROKE_MIN_STEP_M) return 0;
			last = smooth;
			return delta * STROKE_PX_PER_M;
		}
	};
	return api;
}
