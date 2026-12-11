import { decideSceneMode, explicitSceneMode, playbackSceneMode, codeRequestsScene2d, rememberedSceneView, sceneViewSignature } from '../../site-source/sceneMode.js';

let fails = 0, n = 0;
const ok = (name, cond, extra = '') => { n++; if (!cond) fails++; console.log(`${cond ? 'PASS' : 'FAIL'} ${name}${extra ? ' — ' + extra : ''}`); };

ok('explicit 2.5D', explicitSceneMode('make it 2.5D') === '2.5d');
ok('2.5D is not read as 2D', explicitSceneMode('a 2.5D isometric town') === '2.5d');
ok('explicit 2D', explicitSceneMode('make it 2D') === '2d');
ok('explicit 3D', explicitSceneMode('a 3D sculpture') === '3d');
ok('last explicit wins', explicitSceneMode('start in 3D then switch to 2D') === '2d');
ok('no explicit', explicitSceneMode('a red cube on the floor') === null);

ok('prompt beats the 3D toggle', decideSceneMode({ prompt: 'a 2D platformer', preference: '3d' }).mode === '2d');
ok('prompt beats Auto', decideSceneMode({ prompt: 'build this in 3D', preference: 'auto' }).source === 'prompt');
ok('2D toggle wins when the prompt is vague', decideSceneMode({ prompt: 'add a box', preference: '2d' }).mode === '2d' && decideSceneMode({ prompt: 'add a box', preference: '2d' }).source === 'toggle');
ok('3D toggle wins when the prompt is vague', decideSceneMode({ prompt: 'add a box', preference: '3d' }).mode === '3d');
ok('2.5D toggle wins when the prompt is vague', decideSceneMode({ prompt: 'add a box', preference: '2.5d' }).mode === '2.5d' && decideSceneMode({ prompt: 'add a box', preference: '2.5d' }).source === 'toggle');
ok('isometric is 2.5D', decideSceneMode({ prompt: 'an isometric town', preference: 'auto' }).mode === '2.5d');
ok('side-scroller with 3D graphics is 2.5D', decideSceneMode({ prompt: 'a side-scroller with 3D graphics', preference: 'auto' }).mode === '2.5d');

for (const prompt of ['a platformer like Mario', 'a puzzle', 'a UI tool', 'a card game', 'Can you create a tic tac toe game?', 'tic-tac-toe']) {
	const d = decideSceneMode({ prompt, preference: 'auto' });
	ok(`auto → 2D: ${prompt}`, d.mode === '2d' && d.source === 'classifier', d.mode + ' ' + d.source);
}
for (const prompt of ['a VR world I can walk through', 'a museum walkthrough', 'a walk through of a house', 'a first person maze']) {
	const d = decideSceneMode({ prompt, preference: 'auto' });
	ok(`auto → 3D: ${prompt}`, d.mode === '3d' && (d.source === 'classifier' || d.source === 'prompt'), d.mode + ' ' + d.source);
}
ok('vague prompt defaults to 3D', decideSceneMode({ prompt: 'something nice', preference: 'auto' }).source === 'default');
ok('missing mode plays as 3D', playbackSceneMode(undefined) === '3d' && playbackSceneMode('nope') === '3d' && playbackSceneMode('2d') === '2d' && playbackSceneMode('2.5d') === '2.5d');
ok('a scene saved before view memory has no snapshot', rememberedSceneView({ sceneMode: '2d', sceneModePreference: '2d', scene2dView: 'flat' }) === null && rememberedSceneView({ name: 'Old' }) === null && rememberedSceneView(null) === null);
ok('a saved explicit 2D flat view round-trips', (() => {
	const view = rememberedSceneView({ sceneMode: '2d', sceneModePreference: '2d', scene2dView: 'flat', sceneModeChosen: true });
	return view && view.mode === '2d' && view.preference === '2d' && view.view === 'flat' && view.chosen === true;
})());
ok('a saved Auto preference keeps the playing mode', (() => {
	const view = rememberedSceneView({ sceneMode: '3d', sceneModePreference: 'auto', scene2dView: 'window', sceneModeChosen: false });
	return view && view.mode === '3d' && view.preference === 'auto' && view.view === 'window' && view.chosen === false;
})());
ok('2.5D and In 3D are kept', (() => {
	const half = rememberedSceneView({ sceneMode: '2.5d', sceneModePreference: '2.5d', scene2dView: 'flat', sceneModeChosen: true });
	const win = rememberedSceneView({ sceneMode: '2d', sceneModePreference: '2d', scene2dView: 'window', sceneModeChosen: true });
	return half.mode === '2.5d' && half.chosen === true && win.view === 'window' && sceneViewSignature(half) !== sceneViewSignature(win);
})());
ok('gs 2d access is detected', codeRequestsScene2d("const { canvas } = gs['2d'];") && codeRequestsScene2d('gs["2d"].ctx.fillRect(0,0,1,1)'));
ok('plain THREE code is not 2D', codeRequestsScene2d('scene.add(new THREE.Mesh())') === false);

console.log(`\n${n - fails}/${n} passed`);
process.exit(fails ? 1 : 0);
