// Public model catalog. The full BACKENDS tables in server.js and
// worker/index.js still know Claude, Grok, Gemini, and the other OpenAI
// models so those drivers can be turned back on by editing this list.
// Community scene review still calls the hidden keys directly.

export const DEFAULT_CLOUD_BACKEND = 'openai-sol';

// Dropdown / GET /api/backends order. External agent is not a cloud model.
export const EXPOSED_BACKEND_IDS = ['openai-sol', 'openai-astra', 'agent'];

export function isExposedBackend(id) {
	return EXPOSED_BACKEND_IDS.includes(String(id || '').toLowerCase());
}

export function isPublicCloudBackend(id) {
	const key = String(id || '').toLowerCase();
	return key !== 'agent' && isExposedBackend(key);
}

// Chat, theme, fix-code, chatbots, and saved menu choices land here.
// Hidden or unknown ids fall back to GPT 6.1 Sol. GPT 6.3 Astra stays when chosen. External agent stays.
export function resolvePublicBackend(requested, fallback = DEFAULT_CLOUD_BACKEND) {
	const chosen = String(requested || '').toLowerCase();
	if (chosen === 'agent') return 'agent';
	if (isPublicCloudBackend(chosen)) return chosen;
	const fb = String(fallback || DEFAULT_CLOUD_BACKEND).toLowerCase();
	if (isPublicCloudBackend(fb)) return fb;
	return DEFAULT_CLOUD_BACKEND;
}

export function exposedBackendEntries(all) {
	const out = [];
	for (const id of EXPOSED_BACKEND_IDS) {
		if (all?.[id]) out.push([id, all[id]]);
	}
	return out;
}
