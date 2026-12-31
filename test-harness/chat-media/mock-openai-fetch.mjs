// Preload: answer OpenAI Files API uploads locally.
const realFetch = globalThis.fetch;
globalThis.fetch = async (input, init) => {
	const req = new Request(input, init);
	const url = new URL(req.url);
	if (url.hostname === 'api.openai.com' && url.pathname === '/v1/files') {
		return new Response(JSON.stringify({ id: 'file-serverwav1', bytes: 12 }), { headers: { 'content-type': 'application/json' } });
	}
	return realFetch(req);
};
