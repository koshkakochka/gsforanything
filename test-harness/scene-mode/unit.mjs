import { decideSceneMode, explicitSceneMode, playbackSceneMode } from '../../site-source/sceneMode.js';

let fails = 0, n = 0;
const ok = (name, cond, extra = '') => { n++; if (!cond) fails++; console.log(`${cond ? 'PASS' : 'FAIL'} ${name}${extra ? ' — ' + extra : ''}`); };

ok('explicit 2D', explicitSceneMode('make it 2D') === '2d');
ok('explicit 3D', explicitSceneMode('a 3D sculpture') === '3d');
ok('last explicit wins', explicitSceneMode('start in 3D then switch to 2D') === '2d');
ok('no explicit', explicitSceneMode('a red cube on the floor') === null);

ok('prompt beats the 3D toggle', decideSceneMode({ prompt: 'a 2D platformer', preference: '3d' }).mode === '2d');
ok('prompt beats Auto', decideSceneMode({ prompt: 'build this in 3D', preference: 'auto' }).source === 'prompt');
ok('2D toggle wins when the prompt is vague', decideSceneMode({ prompt: 'add a box', preference: '2d' }).mode === '2d' && decideSceneMode({ prompt: 'add a box', preference: '2d' }).source === 'toggle');
ok('3D toggle wins when the prompt is vague', decideSceneMode({ prompt: 'add a box', preference: '3d' }).mode === '3d');

for (const prompt of ['a platformer like Mario', 'a puzzle', 'a UI tool', 'a card game']) {
	const d = decideSceneMode({ prompt, preference: 'auto' });
	ok(`auto → 2D: ${prompt}`, d.mode === '2d' && d.source === 'classifier', d.mode + ' ' + d.source);
}
for (const prompt of ['a VR world I can walk through', 'a museum walkthrough', 'a walk through of a house', 'a first person maze']) {
	const d = decideSceneMode({ prompt, preference: 'auto' });
	ok(`auto → 3D: ${prompt}`, d.mode === '3d' && (d.source === 'classifier' || d.source === 'prompt'), d.mode + ' ' + d.source);
}
ok('vague prompt defaults to 3D', decideSceneMode({ prompt: 'something nice', preference: 'auto' }).source === 'default');
ok('missing mode plays as 3D', playbackSceneMode(undefined) === '3d' && playbackSceneMode('nope') === '3d' && playbackSceneMode('2d') === '2d');

console.log(`\n${n - fails}/${n} passed`);
process.exit(fails ? 1 : 0);
