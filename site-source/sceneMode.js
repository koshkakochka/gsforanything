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

const LEAN_3D = [
	[/\bvr\b|\bwebxr\b|\bheadset\b|\bquest\b/, 3],
	[/walk[- ]?through|first[- ]person|\bfps\b/, 3],
	[/3d world|walk around|room-scale|explore the/, 2],
];

export function explicitSceneMode(prompt) {
	const text = String(prompt || '');
	let found = null;
	let at = -1;
	for (const { mode, re } of EXPLICIT) {
		re.lastIndex = 0;
		let match;
		while ((match = re.exec(text))) {
			if (match.index >= at) {
				at = match.index;
				found = mode;
			}
		}
	}
	return found;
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
	const two = score(text, LEAN_2D);
	const three = score(text, LEAN_3D);
	if (two > three && two > 0) return '2d';
	if (three > two && three > 0) return '3d';
	return '3d';
}

/**
 * @param {{ prompt?: string, preference?: 'auto'|'2d'|'3d' }} input
 * @returns {{ mode: '2d'|'3d', source: 'prompt'|'toggle'|'classifier'|'default' }}
 */
export function decideSceneMode({ prompt = '', preference = 'auto' } = {}) {
	const explicit = explicitSceneMode(prompt);
	if (explicit) return { mode: explicit, source: 'prompt' };
	if (preference === '2d' || preference === '3d') return { mode: preference, source: 'toggle' };
	const two = score(String(prompt || '').toLowerCase(), LEAN_2D);
	const three = score(String(prompt || '').toLowerCase(), LEAN_3D);
	if (two > three && two > 0) return { mode: '2d', source: 'classifier' };
	if (three > two && three > 0) return { mode: '3d', source: 'classifier' };
	return { mode: '3d', source: 'default' };
}

/** Stored scene field → what to play. Missing or junk is 3D. */
export function playbackSceneMode(value) {
	return value === '2d' ? '2d' : '3d';
}

export function normalizeSceneModePreference(value) {
	return value === '2d' || value === '3d' || value === 'auto' ? value : 'auto';
}

export function normalizeScene2dView(value) {
	return value === 'window' ? 'window' : 'flat';
}

/** True when a vr-exec block reads the 2D surface, including gs["2d"]. */
export function codeRequestsScene2d(code) {
	return /gs\s*\[\s*['"]2d['"]\s*\]/.test(String(code || ''));
}
