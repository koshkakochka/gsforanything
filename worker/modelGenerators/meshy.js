// Template for another 3D generator. Meshy is not implemented: with no
// MESHY_API_KEY it shows up as "not configured", and with a key it still
// refuses to run so a half-wired provider cannot spend requests by accident.
//
// To add a real provider, copy this file and fill in the four methods.
// Register the object in providers.js. The rest of GS (routes, GLB cache,
// core.assets.generate3D, the editor toggle) picks it up from that list.
//
//   export const exampleProvider = {
//     id: 'example',                          // stable, used in requests and localStorage
//     label: 'Example 3D',                    // shown in the editor dropdown
//     capabilities: { textTo3D: true, imageTo3D: false },
//     defaultModel: 'example-v1',
//     models: [
//       { id: 'example-v1', label: 'Example v1', note: 'Default quality.', default: true },
//       { id: 'example-v2', label: 'Example v2', note: 'Higher detail.' },
//     ],
//     configured(env) {
//       return typeof env.EXAMPLE_API_KEY === 'string' && !!env.EXAMPLE_API_KEY.trim();
//     },
//     async createTask({ prompt, image, opts }, { env, fetch }) {
//       const res = await fetch('https://api.example.com/v1/jobs', {
//         method: 'POST',
//         headers: { authorization: `Bearer ${env.EXAMPLE_API_KEY}`, 'content-type': 'application/json' },
//         body: JSON.stringify({ prompt }),
//       });
//       const data = await res.json();
//       if (!res.ok) throw new Error(data.error || 'Example rejected the task.');
//       return { providerTaskId: data.id };
//     },
//     async getTask(providerTaskId, { env, fetch }) {
//       const res = await fetch(`https://api.example.com/v1/jobs/${providerTaskId}`, {
//         headers: { authorization: `Bearer ${env.EXAMPLE_API_KEY}` },
//       });
//       const data = await res.json();
//       // Map the vendor status onto queued | running | success | failed | cancelled.
//       return {
//         status: data.status === 'succeeded' ? 'success' : data.status,
//         progress: data.progress || 0,
//         glbUrl: data.glb_url || null,       // short-lived URLs are fine; GS downloads them
//         previewUrl: data.preview_url || null,
//         error: data.error || null,
//       };
//     },
//   };
//
// Then: builtinProviders() in providers.js returns [tripoProvider, exampleProvider].
// Set the secret with `npx wrangler secret put EXAMPLE_API_KEY` (add `--env dev`
// for gs-dev). Do not send the key to the browser.

export const meshyProvider = {
	id: 'meshy',
	label: 'Meshy',
	capabilities: { textTo3D: true, imageTo3D: true },
	configured(env) {
		const value = env && env.MESHY_API_KEY;
		return typeof value === 'string' && !!value.trim();
	},
	async createTask() {
		throw new Error('Meshy is a stub. Copy worker/modelGenerators/meshy.js and implement createTask and getTask before selecting it.');
	},
	async getTask() {
		throw new Error('Meshy is a stub.');
	},
};
