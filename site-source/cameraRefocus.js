// Frame the camera on the scene's subject. Pure maths: the page decides which
// objects count (lights, helpers, the grid, the sky, a huge ground) and this
// module turns their boxes into a camera pose. An empty set is the default view.

export const REFOCUS_PADDING = 1.18;

// Default desktop view: 4 m back from the origin at eye height.
export const DEFAULT_POSE = Object.freeze({
	position: [0, 1.6, 4],
	target: [0, 0, 0],
});

export function boxCenter(box) {
	return [
		(box.min[0] + box.max[0]) / 2,
		(box.min[1] + box.max[1]) / 2,
		(box.min[2] + box.max[2]) / 2,
	];
}

export function boxRadius(box) {
	const sx = box.max[0] - box.min[0];
	const sy = box.max[1] - box.min[1];
	const sz = box.max[2] - box.min[2];
	return 0.5 * Math.hypot(sx, sy, sz);
}

export function unionBoxes(boxes) {
	if (!boxes || !boxes.length) return null;
	const min = [Infinity, Infinity, Infinity];
	const max = [-Infinity, -Infinity, -Infinity];
	for (const b of boxes) {
		if (!b) continue;
		for (let i = 0; i < 3; i++) {
			min[i] = Math.min(min[i], b.min[i]);
			max[i] = Math.max(max[i], b.max[i]);
		}
	}
	if (!Number.isFinite(min[0])) return null;
	return { min, max };
}

function usable(entry) {
	return !!(entry && entry.visible !== false && entry.radius > 0 && Number.isFinite(entry.radius));
}

function rejected(entry) {
	if (!usable(entry)) return true;
	if (entry.noFocus || entry.light || entry.helper || entry.grid || entry.system) return true;
	if (entry.sky || entry.ground) return true;
	return false;
}

/** Marked objects win. Otherwise drop lights, helpers, the grid, the sky,
 *  the ground, and a backdrop that is many times larger than the rest. */
export function selectFocusEntries(entries) {
	const list = Array.isArray(entries) ? entries : [];
	const marked = list.filter((e) => usable(e) && e.marked && !e.noFocus && !e.light && !e.helper);
	if (marked.length) return marked;
	const kept = list.filter((e) => !rejected(e));
	if (kept.length <= 1) return kept;
	const radii = kept.map((e) => e.radius).sort((a, b) => a - b);
	const mid = radii[Math.floor((radii.length - 1) / 2)];
	const cutoff = Math.max(12, mid * 6);
	const compact = kept.filter((e) => e.radius <= cutoff);
	return compact.length ? compact : kept;
}

// Default desktop view direction: from the origin toward (0, 1.6, 4).
export const DEFAULT_DIRECTION = Object.freeze([0, 0.3713906763541037, 0.9284766908852594]);

function unit(dir) {
	if (!dir || dir.length < 3) return DEFAULT_DIRECTION.slice();
	const len = Math.hypot(dir[0], dir[1], dir[2]);
	if (len < 1e-4) return DEFAULT_DIRECTION.slice();
	return [dir[0] / len, dir[1] / len, dir[2] / len];
}

/** Keep a normal orbit view, including a level side view. Straight down or a
 *  camera well under the subject uses the default three-quarter view so
 *  Refocus shows the object's sides, not just its top. */
export function usableRefocusDirection(dir) {
	const u = unit(dir);
	if (u[1] > 0.78 || u[1] < -0.2) return DEFAULT_DIRECTION.slice();
	return u;
}

/** Camera position and look-at target that fit `box` in the view, with padding.
 *  `direction` is from the subject toward the camera (the current view, when
 *  it is usable). No box means the default view. */
export function fitPose({ box, fovDeg = 50, aspect = 1, direction = null, padding = REFOCUS_PADDING } = {}) {
	if (!box) {
		return { position: DEFAULT_POSE.position.slice(), target: DEFAULT_POSE.target.slice(), empty: true, distance: 4 };
	}
	const target = boxCenter(box);
	const radius = Math.max(0.08, boxRadius(box));
	const fov = Math.max(8, Math.min(120, Number(fovDeg) || 50)) * Math.PI / 180;
	const asp = Math.max(0.25, Number(aspect) || 1);
	const hFov = 2 * Math.atan(Math.tan(fov / 2) * asp);
	const limit = Math.min(fov, hFov);
	let dist = (radius / Math.sin(limit / 2)) * (padding > 0 ? padding : REFOCUS_PADDING);
	if (!Number.isFinite(dist) || dist < 0.6) dist = Math.max(0.6, radius * 2.5);
	const dir = usableRefocusDirection(direction);
	return {
		position: [target[0] + dir[0] * dist, target[1] + dir[1] * dist, target[2] + dir[2] * dist],
		target,
		distance: dist,
		empty: false,
	};
}
