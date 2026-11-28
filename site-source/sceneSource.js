// The code in the Code tab is the scene the agent should build on, including
// after a Community scene is loaded. Chat history is a separate log and is
// often empty or from the scene's original session.

export const SCENE_CODE_LIMITS = {
	maxBlocks: 60,
	maxEach: 20_000,
	maxTotal: 280_000,
};

/**
 * Keep blocks in Code-tab order. Shorten or drop from the end once the
 * budget is used, and say how many were left out.
 */
export function fitSceneCodeBlocks(blocks, limits = {}) {
	const maxBlocks = limits.maxBlocks ?? SCENE_CODE_LIMITS.maxBlocks;
	const maxEach = limits.maxEach ?? SCENE_CODE_LIMITS.maxEach;
	const maxTotal = limits.maxTotal ?? SCENE_CODE_LIMITS.maxTotal;
	const list = Array.isArray(blocks) ? blocks : [];
	const out = [];
	let used = 0;
	let shortened = false;
	for (let i = 0; i < list.length && out.length < maxBlocks; i++) {
		let text = String(list[i] ?? '');
		if (text.length > maxEach) {
			text = `${text.slice(0, maxEach)}\n/* …truncated… */`;
			shortened = true;
		}
		if (used + text.length > maxTotal) {
			shortened = true;
			break;
		}
		out.push(text);
		used += text.length;
	}
	const omittedBlocks = Math.max(0, list.length - out.length);
	return {
		codeBlocks: out,
		omittedBlocks,
		truncated: shortened || omittedBlocks > 0,
		totalBlocks: list.length,
	};
}

/** Text prepended to a chat turn so the model sees the running source. */
export function formatSceneSourceNote(info = {}, { maxChars = 80_000 } = {}) {
	const name = String(info.name || 'Untitled');
	const blocks = Array.isArray(info.codeBlocks) ? info.codeBlocks : [];
	const where = info.source === 'community'
		? `loaded community scene "${name}"${info.communityId ? ` (id ${info.communityId})` : ''}`
		: blocks.length === 0
			? 'an empty scene (the Code tab has no blocks)'
			: `scene "${name}"`;
	const header = [
		'[GS current scene source: the code below is what is running now. It is the same source as the Code tab, including a scene just loaded from Community or a file. It is not a previous session you cannot see. Build on it: change objects with scene.getObjectByName, or add a new vr-exec block on top. Do not start from a blank scene unless this note says the Code tab is empty.]',
		`This is ${where}. ${blocks.length} code block${blocks.length === 1 ? '' : 's'}.`,
	].join('\n');
	if (!blocks.length) return header;
	const fitted = fitSceneCodeBlocks(blocks, { maxTotal: Math.max(1000, maxChars) });
	const body = fitted.codeBlocks.map((code, i) => `Block ${i + 1}:\n${code}`).join('\n\n');
	const tail = fitted.truncated
		? `\n\n[${fitted.omittedBlocks ? `${fitted.omittedBlocks} later block(s) omitted` : 'Some blocks were shortened'} in this note. The Code tab still has every block. An external agent can read the same source with gs_scene.]`
		: '';
	return `${header}\n\n${body}${tail}`;
}
