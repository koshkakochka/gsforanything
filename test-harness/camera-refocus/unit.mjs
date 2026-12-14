import { selectFocusEntries, fitPose, unionBoxes, DEFAULT_POSE } from '../../site-source/cameraRefocus.js';

let fails = 0, n = 0;
const ok = (name, cond, extra = '') => { n++; if (!cond) fails++; console.log(`${cond ? 'PASS' : 'FAIL'} ${name}${extra ? ' — ' + extra : ''}`); };

const box = (cx, cy, cz, r) => ({
	min: [cx - r, cy - r, cz - r],
	max: [cx + r, cy + r, cz + r],
});
const entry = (over) => ({ visible: true, radius: 1, box: box(0, 1, 0, 1), ...over });

ok('empty scene has no subject', selectFocusEntries([]).length === 0);
ok('lights, helpers, the grid, the sky and the ground are skipped', selectFocusEntries([
	entry({ light: true, radius: 2 }),
	entry({ helper: true }),
	entry({ grid: true, radius: 20, box: box(0, 0, 0, 20) }),
	entry({ sky: true, radius: 80, box: box(0, 0, 0, 80) }),
	entry({ ground: true, radius: 40, box: box(0, 0, 0, 40) }),
	entry({ radius: 0.5, box: box(1, 0.5, -2, 0.5) }),
]).length === 1);
ok('a huge backdrop loses to the smaller subject', (() => {
	const kept = selectFocusEntries([
		entry({ radius: 0.6, box: box(0, 0.5, 0, 0.6) }),
		entry({ radius: 50, box: box(0, 0, 0, 50) }),
	]);
	return kept.length === 1 && kept[0].radius === 0.6;
})());
ok('a marked object wins over the rest of the scene', (() => {
	const kept = selectFocusEntries([
		entry({ radius: 1, box: box(0, 1, 0, 1) }),
		entry({ marked: true, radius: 0.4, box: box(3, 1, 0, 0.4) }),
	]);
	return kept.length === 1 && kept[0].marked === true;
})());
ok('one huge object is still framed when it is the scene', selectFocusEntries([
	entry({ radius: 30, box: box(0, 5, 0, 30) }),
]).length === 1);

const pose = fitPose({ box: unionBoxes([box(0, 1, -2, 0.5)]), fovDeg: 50, aspect: 16 / 9, direction: [0, 0, 1] });
ok('fit looks at the subject from in front', pose.empty === false && Math.abs(pose.target[0]) < 0.01 && pose.target[1] === 1 && pose.position[2] > pose.target[2], JSON.stringify(pose));
ok('a wide view still keeps the subject in frame', pose.distance > 1);
const portrait = fitPose({ box: unionBoxes([box(0, 1, 0, 1)]), fovDeg: 50, aspect: 0.5, direction: [0, 0, 1] });
const landscape = fitPose({ box: unionBoxes([box(0, 1, 0, 1)]), fovDeg: 50, aspect: 2, direction: [0, 0, 1] });
ok('a narrow aspect stands further back', portrait.distance > landscape.distance, `${portrait.distance} vs ${landscape.distance}`);
const empty = fitPose({ box: null });
ok('no subject uses the default view', empty.empty === true && empty.position.join(',') === DEFAULT_POSE.position.join(',') && empty.target.join(',') === '0,0,0');

console.log(`\n${n - fails}/${n} passed`);
process.exit(fails ? 1 : 0);
