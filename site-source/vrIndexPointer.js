/**
 * Right-hand VR pointer. The index finger aims the cursor. A tap of the
 * thumb tip against the middle fingertip clicks. Both are VR-only; the
 * caller does not run them outside an immersive session.
 */

import * as THREE from 'three';

// Low-pass on the aim so tracking noise does not shiver the cursor.
export const INDEX_AIM_ALPHA = 0.35;
// Surface gap (centre distance minus the two joint radii) for a tap.
// With typical ~0.8 cm tips this is about 2.2 cm to press and 3.2 cm to release.
export const THUMB_MIDDLE_ENTER_GAP_M = 0.006;
export const THUMB_MIDDLE_EXIT_GAP_M = 0.016;
export const THUMB_MIDDLE_ENTER_M = 0.022;
export const THUMB_MIDDLE_EXIT_M = 0.032;

export function thumbMiddleGap(distance, thumbRadius, middleRadius) {
	const radii = Math.max(0, thumbRadius || 0) + Math.max(0, middleRadius || 0);
	return radii > 0.004 ? distance - radii : distance;
}

/** Whether the thumb and middle fingertip count as touching. */
export function thumbMiddleTouching(distance, thumbRadius, middleRadius, held) {
	if (!(distance >= 0)) return false;
	const radii = Math.max(0, thumbRadius || 0) + Math.max(0, middleRadius || 0);
	const gap = thumbMiddleGap(distance, thumbRadius, middleRadius);
	const enter = radii > 0.004 ? THUMB_MIDDLE_ENTER_GAP_M : THUMB_MIDDLE_ENTER_M;
	const exit = radii > 0.004 ? THUMB_MIDDLE_EXIT_GAP_M : THUMB_MIDDLE_EXIT_M;
	return held ? gap <= exit : gap <= enter;
}

/** Smoothed ray from the index fingertip along the finger. */
export function createIndexAim() {
	const origin = new THREE.Vector3();
	const dir = new THREE.Vector3();
	let active = false;
	return {
		origin,
		dir,
		get active() { return active; },
		reset() { active = false; },
		update(rawOrigin, rawDir) {
			if (!rawOrigin || !rawDir || rawDir.lengthSq() < 1e-8) {
				active = false;
				return false;
			}
			if (!active) {
				origin.copy(rawOrigin);
				dir.copy(rawDir).normalize();
				active = true;
				return true;
			}
			origin.lerp(rawOrigin, INDEX_AIM_ALPHA);
			dir.lerp(rawDir, INDEX_AIM_ALPHA);
			if (dir.lengthSq() < 1e-8) return false;
			dir.normalize();
			return true;
		}
	};
}

/** Edge detector for the thumb–middle tap. 'down' / 'up' / null. */
export function createThumbMiddleTap() {
	let held = false;
	return {
		get held() { return held; },
		reset() { held = false; },
		update(distance, thumbRadius, middleRadius) {
			const next = thumbMiddleTouching(distance, thumbRadius, middleRadius, held);
			if (next === held) return null;
			held = next;
			return next ? 'down' : 'up';
		}
	};
}
