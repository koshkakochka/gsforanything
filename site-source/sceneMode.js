// Decide whether a prompt should build a 2D or 3D scene.
//
// Order:
// 1. An explicit "2D" or "3D" in the prompt (the last one, if both appear).
// 2. The UI toggle when it is 2D or 3D (not Auto).
// 3. A small keyword classifier (platformer, puzzle, card game, UI tool → 2D;
//    VR, walkthrough, first person → 3D).
// 4. 3D when nothing leans either way, so older scenes and vague prompts
//    stay on the existing Three.js path.

const EXPLICIT = [
	{ mode: '2.5d', re: /\b2\.5[-\s]?d\b|\bisometric\b|side[-\s]?scroll(?:er|ing)? with 3[-\s]?d|top[-\s]?down (?:with )?3[-\s]?d/gi },
	{ mode: '2d', re: /\b(?:2d|2-d|two[-\s]?dimensional)\b/gi },
	{ mode: '3d', re: /\b(?:3d|3-d|three[-\s]?dimensional)\b/gi },
];

const LEAN_2D = [
	[/platformer|side[- ]?scroll/, 3],
	[/\bmario\b|\bsonics?\b|\bmetroid\b/, 3],
	[/\bpuzzle\b/, 2],
	[/card game|\bsolitaire\b|\bpoker\b|\bblackjack\b|\bhearts\b/, 3],
	[/\btetris\b|match-?3|\bflappy\b|\bsnake\b|\bpong\b/, 3],
	[/tic[- ]?tac[- ]?toe|noughts and crosses|connect[- ]?four|\bcheckers\b|\bchess\b/, 3],
	[/ui tool|user interface|\bdashboard\b|\bwidget\b/, 2],
	[/\bpixel\b|\bsprite\b|board game/, 1],
];

const LEAN_25D = [
	[/isometric|\bdiorama\b|2\.5[-\s]?d/, 4],
	[/side[-\s]?scroll(?:er|ing)? with 3[-\s]?d|top[-\s]?down 3[-\s]?d|3[-\s]?d platformer|platformer with 3[-\s]?d/, 4],
];

const LEAN_3D = [
	[/\bvr\b|\bwebxr\b|\bheadset\b|\bquest\b/, 3],
	[/walk[- ]?through|first[- ]person|\bfps\b/, 3],
	[/3d world|walk around|room-scale|explore the/, 2],
];

export function explicitSceneMode(prompt) {
	const text = String(prompt || '');
	const hits = [];
	for (const { mode, re } of EXPLICIT) {
		re.lastIndex = 0;
		let match;
		while ((match = re.exec(text))) hits.push({ mode, index: match.index, end: match.index + match[0].length });
	}
	// "side-scroller with 3D" is one 2.5D phrase, not a later explicit 3D.
	const half = hits.filter((h) => h.mode === '2.5d');
	const visible = hits.filter((h) => h.mode === '2.5d' || !half.some((c) => h.index >= c.index && h.index < c.end));
	if (!visible.length) return null;
	visible.sort((a, b) => a.index - b.index);
	return visible[visible.length - 1].mode;
}

function score(text, table) {
	let total = 0;
	for (const [re, weight] of table) {
		if (re.test(text)) total += weight;
	}
	return total;
}

export function classifySceneMode(prompt) {
	const text = String(prompt || '').toLowerCase();
	return pickMode(text).mode;
}

function pickMode(text) {
	const two = score(text, LEAN_2D);
	const half = score(text, LEAN_25D);
	const three = score(text, LEAN_3D);
	if (half > two && half > three && half > 0) return { mode: '2.5d', source: 'classifier' };
	if (two > three && two > half && two > 0) return { mode: '2d', source: 'classifier' };
	if (three > two && three > half && three > 0) return { mode: '3d', source: 'classifier' };
	return { mode: '3d', source: 'default' };
}

/**
 * @param {{ prompt?: string, preference?: 'auto'|'2d'|'3d' }} input
 * @returns {{ mode: '2d'|'3d', source: 'prompt'|'toggle'|'classifier'|'default' }}
 */
export function decideSceneMode({ prompt = '', preference = 'auto' } = {}) {
	const explicit = explicitSceneMode(prompt);
	if (explicit) return { mode: explicit, source: 'prompt' };
	if (preference === '2d' || preference === '2.5d' || preference === '3d') return { mode: preference, source: 'toggle' };
	return pickMode(String(prompt || '').toLowerCase());
}

/** Stored scene field → what to play. Missing or junk is 3D. */
export function playbackSceneMode(value) {
	return value === '2d' || value === '2.5d' ? value : '3d';
}

export function normalizeSceneModePreference(value) {
	return value === '2d' || value === '2.5d' || value === '3d' || value === 'auto' ? value : 'auto';
}

export function normalizeScene2dView(value) {
	return value === 'window' ? 'window' : 'flat';
}

/**
 * View settings written with a scene (mode, 2D presentation, explicit choice).
 * Records saved before this have no `sceneModeChosen` and return null, so
 * load keeps the auto-switch. Never writes the viewer's global default.
 * @returns {{ mode: '2d'|'2.5d'|'3d', preference: 'auto'|'2d'|'2.5d'|'3d', view: 'flat'|'window', chosen: boolean } | null}
 */
export function rememberedSceneView(data) {
	if (!data || typeof data !== 'object' || typeof data.sceneModeChosen !== 'boolean') return null;
	const mode = playbackSceneMode(data.sceneMode);
	const preference = data.sceneModePreference === 'auto' || data.sceneModePreference === '2d' || data.sceneModePreference === '2.5d' || data.sceneModePreference === '3d'
		? data.sceneModePreference
		: mode;
	return {
		mode,
		preference,
		view: data.scene2dView === 'window' ? 'window' : 'flat',
		chosen: data.sceneModeChosen === true,
	};
}

/** Stable string for "did the view change since this scene was shared?" */
export function sceneViewSignature(view) {
	if (!view) return null;
	return JSON.stringify({
		mode: view.mode,
		preference: view.preference,
		view: view.view,
		chosen: view.chosen === true,
	});
}

/** True when a vr-exec block reads the 2D surface, including gs["2d"]. */
export function codeRequestsScene2d(code) {
	return /gs\s*\[\s*['"]2d['"]\s*\]/.test(String(code || ''));
}
