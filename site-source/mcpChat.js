// Remote MCP servers for the in-app chat. The browser keeps the list, the
// optional bearer token or header, and which tools are on. Nothing here is
// written into a scene, a share link, or a community upload.
//
// Streamable HTTP is the normal path (POST JSON-RPC, JSON or SSE response).
// A legacy SSE endpoint is tried when that POST is refused. Browsers often
// cannot read another origin, so the client then asks POST /api/mcp/proxy.
// The proxy forwards one JSON-RPC call and does not store the headers.

export const MCP_STORAGE_KEY = 'gs.mcp.servers.v1';
export const MCP_PROTOCOL = '2025-03-26';
export const MCP_MAX_STEPS = 4;
const TOOL_RESULT_MAX = 8000;
const PROXY_BODY_MAX = 256000;
const PROXY_RESPONSE_MAX = 512000;
const PROXY_TIMEOUT_MS = 20000;
const ALLOWED_RPC = new Set(['initialize', 'notifications/initialized', 'tools/list', 'tools/call', 'ping']);
const HOP_HEADERS = new Set(['host', 'connection', 'content-length', 'transfer-encoding', 'upgrade', 'keep-alive', 'te', 'trailer', 'via', 'forwarded', 'x-forwarded-for', 'x-forwarded-host', 'cf-connecting-ip', 'true-client-ip']);

const mounts = new Set();
const sessions = new Map();

function uid() {
	const bytes = new Uint8Array(6);
	crypto.getRandomValues(bytes);
	return 'mcp_' + [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
}

function clip(value, max) {
	const text = String(value ?? '');
	return text.length > max ? text.slice(0, max) : text;
}

export function redactServer(server) {
	const tools = server?.tools && typeof server.tools === 'object' ? server.tools : {};
	return {
		id: server?.id || '',
		name: server?.name || '',
		url: server?.url || '',
		enabled: !!server?.enabled,
		auth: server?.auth === 'bearer' || server?.auth === 'header' ? server.auth : 'none',
		headerName: clip(server?.headerName || '', 64),
		toolNames: Object.keys(tools),
	};
}

export function loadServers() {
	try {
		const raw = JSON.parse(localStorage.getItem(MCP_STORAGE_KEY) || '[]');
		return Array.isArray(raw) ? raw.filter((row) => row && typeof row === 'object') : [];
	} catch {
		return [];
	}
}

function saveServers(list) {
	try { localStorage.setItem(MCP_STORAGE_KEY, JSON.stringify(list)); } catch { /* storage blocked */ }
	renderAll();
}

function updateServer(id, patch) {
	const list = loadServers();
	const next = list.map((row) => row.id === id ? { ...row, ...patch } : row);
	saveServers(next);
}

function serverMatch(idOrUrl) {
	const key = String(idOrUrl || '').trim();
	if (!key) return [];
	const lower = key.toLowerCase();
	return loadServers().filter((row) => row.id === key || row.url === key || String(row.name || '').toLowerCase() === lower);
}

// The Chat → MCP form and the gs_setting tool both add a server through here,
// so the list, the saved record, and the tool refresh stay the same.
export function addMcpServer(input = {}) {
	const nextUrl = String(input.url || '').trim();
	let parsed = null;
	try { parsed = new URL(nextUrl); } catch { /* filled below */ }
	if (!parsed || (parsed.protocol !== 'http:' && parsed.protocol !== 'https:')) {
		return { ok: false, error: 'Enter a full http or https URL.' };
	}
	const row = {
		id: uid(),
		name: clip(String(input.name || '').trim() || 'MCP', 60),
		url: nextUrl,
		enabled: input.enabled !== false,
		auth: input.auth === 'bearer' || input.auth === 'header' ? input.auth : 'none',
		headerName: clip(String(input.headerName || '').trim() || 'Authorization', 64),
		token: String(input.token || ''),
		tools: {},
		status: 'Not checked yet',
	};
	const list = loadServers();
	list.push(row);
	saveServers(list);
	void refreshServerTools(row.id);
	return { ok: true, server: redactServer(row) };
}

export function removeMcpServer(idOrUrl) {
	const hits = serverMatch(idOrUrl);
	if (hits.length !== 1) {
		return { ok: false, error: hits.length ? 'Several MCP servers match that name.' : 'No MCP server matches that.', matches: hits.map(redactServer) };
	}
	sessions.delete(hits[0].id);
	saveServers(loadServers().filter((row) => row.id !== hits[0].id));
	return { ok: true, server: redactServer(hits[0]) };
}

export function setMcpServerEnabled(idOrUrl, enabled) {
	const hits = serverMatch(idOrUrl);
	if (hits.length !== 1) {
		return { ok: false, error: hits.length ? 'Several MCP servers match that name.' : 'No MCP server matches that.' };
	}
	updateServer(hits[0].id, { enabled: !!enabled });
	return { ok: true, server: redactServer({ ...hits[0], enabled: !!enabled }) };
}

export function mcpToolKey(server, toolName) {
	const slug = String(server?.name || 'mcp').toLowerCase().replace(/[^a-z0-9]+/g, '').slice(0, 24) || 'mcp';
	const tool = String(toolName || '').replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 40);
	return `${slug}__${tool}`.slice(0, 64);
}

function unwrapIp(host) {
	const mapped = /^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/i.exec(host);
	return mapped ? mapped[1] : host;
}

function ipv4Blocked(host) {
	const match = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
	if (!match) return false;
	const parts = match.slice(1).map((n) => Number(n));
	if (parts.some((n) => n > 255)) return true;
	const [a, b] = parts;
	if (a === 0 || a === 10 || a === 127) return true;
	if (a === 169 && b === 254) return true;
	if (a === 172 && b >= 16 && b <= 31) return true;
	if (a === 192 && b === 168) return true;
	if (a === 100 && b >= 64 && b <= 127) return true;
	if (a >= 224) return true;
	return false;
}

function ipv6Blocked(host) {
	const text = host.toLowerCase();
	if (text === '::1' || text === '::' || text === '0:0:0:0:0:0:0:1') return true;
	if (text.startsWith('fc') || text.startsWith('fd') || text.startsWith('fe8') || text.startsWith('fe9') || text.startsWith('fea') || text.startsWith('feb')) return true;
	return false;
}

// Empty string means the URL is allowed. production rejects localhost and
// every private or internal address. A local dev server can pass
// production:false so a test MCP on localhost can be reached through the proxy.
export function mcpSsrfReason(raw, { production = true } = {}) {
	let url;
	try { url = new URL(String(raw || '')); } catch { return 'Enter a full http or https URL.'; }
	if (url.username || url.password) return 'URLs with a username or password are not allowed.';
	if (url.protocol !== 'http:' && url.protocol !== 'https:') return 'Only http and https MCP servers are supported.';
	let host = url.hostname.replace(/^\[|\]$/g, '').replace(/\.$/, '').toLowerCase();
	host = unwrapIp(host);
	if (!host) return 'That URL has no host.';
	const localName = host === 'localhost' || host === 'localhost.localdomain' || host.endsWith('.localhost') || host.endsWith('.local') || host.endsWith('.internal') || host === 'metadata.google.internal' || host === 'metadata.google.com';
	const localIp = host === '127.0.0.1' || host === '::1' || ipv4Blocked(host) || ipv6Blocked(host);
	if (!production && (host === 'localhost' || host === '127.0.0.1' || host === '::1')) return '';
	if (localName || localIp) return 'Local, private, and internal addresses are blocked.';
	return '';
}

function isIpLiteral(host) {
	return ipv4Blocked(host) || ipv6Blocked(host) || /^(\d{1,3}\.){3}\d{1,3}$/.test(host) || host.includes(':');
}

export function parseMcpHttpBody(text, contentType) {
	const trimmed = String(text || '').trim();
	if (!trimmed) return [];
	const sse = /text\/event-stream/i.test(contentType || '') || trimmed.startsWith('event:') || trimmed.startsWith('data:');
	if (!sse) {
		const parsed = JSON.parse(trimmed);
		return Array.isArray(parsed) ? parsed : [parsed];
	}
	const messages = [];
	for (const block of trimmed.split(/\n\n+/)) {
		const data = block.split('\n').filter((line) => line.startsWith('data:')).map((line) => line.slice(5).trim()).join('\n');
		if (!data || data === '[DONE]') continue;
		try { messages.push(JSON.parse(data)); } catch { /* keep the next event */ }
	}
	return messages;
}

function rpcErrorText(message) {
	if (!message) return 'The MCP server returned an error.';
	if (message.error) return clip(message.error.message || message.error, 300);
	return '';
}

function toolTextFromResult(message) {
	const result = message?.result;
	if (!result) return { text: rpcErrorText(message) || 'Empty MCP response.', isError: true };
	if (result.isError) {
		const text = Array.isArray(result.content) ? result.content.map((part) => part?.text || '').join('\n') : '';
		return { text: clip(text || 'The tool reported an error.', TOOL_RESULT_MAX), isError: true };
	}
	if (Array.isArray(result.tools)) return { text: '', tools: result.tools, isError: false };
	if (typeof result.protocolVersion === 'string' || result.serverInfo || result.capabilities) {
		return { text: '', session: true, isError: false };
	}
	const text = Array.isArray(result.content)
		? result.content.map((part) => (typeof part?.text === 'string' ? part.text : part?.type === 'text' ? '' : JSON.stringify(part))).join('\n')
		: (typeof result === 'string' ? result : JSON.stringify(result));
	return { text: clip(text, TOOL_RESULT_MAX), isError: false };
}

function authHeaders(server) {
	const token = String(server?.token || '');
	if (!token || server.auth === 'none') return {};
	if (server.auth === 'header') {
		const name = clip(server.headerName || 'Authorization', 64);
		if (!name || HOP_HEADERS.has(name.toLowerCase())) return {};
		return { [name]: token };
	}
	return { authorization: token.toLowerCase().startsWith('bearer ') ? token : `Bearer ${token}` };
}

async function readLimited(response, max) {
	if (!response.body || typeof response.body.getReader !== 'function') {
		const text = await response.text();
		if (text.length > max) throw new Error('The MCP server response is too large.');
		return text;
	}
	const reader = response.body.getReader();
	const chunks = [];
	let size = 0;
	while (true) {
		const { done, value } = await reader.read();
		if (done) break;
		size += value.byteLength;
		if (size > max) {
			try { await reader.cancel(); } catch { /* already closed */ }
			throw new Error('The MCP server response is too large.');
		}
		chunks.push(value);
	}
	const buf = new Uint8Array(size);
	let offset = 0;
	for (const chunk of chunks) {
		buf.set(chunk, offset);
		offset += chunk.byteLength;
	}
	return new TextDecoder().decode(buf);
}

function forwardedHeaders(input, sessionId) {
	const out = {
		'content-type': 'application/json',
		accept: 'application/json, text/event-stream',
		'mcp-protocol-version': MCP_PROTOCOL,
	};
	if (sessionId) out['mcp-session-id'] = clip(sessionId, 200);
	if (!input || typeof input !== 'object') return out;
	let count = 0;
	for (const [name, value] of Object.entries(input)) {
		if (count >= 8) break;
		const key = String(name || '').trim();
		if (!/^[A-Za-z0-9-]{1,64}$/.test(key) || HOP_HEADERS.has(key.toLowerCase())) continue;
		if (typeof value !== 'string' || !value || value.length > 4096) continue;
		out[key] = value;
		count++;
	}
	return out;
}

export async function handleMcpProxy(body, { production = true, fetchImpl = fetch, resolveAddresses } = {}) {
	if (!body || typeof body !== 'object') return { status: 400, json: { error: 'Invalid JSON' } };
	const reason = mcpSsrfReason(body.url, { production });
	if (reason) return { status: 400, json: { error: reason } };
	const rpc = body.rpc;
	const method = String(rpc?.method || '');
	if (!ALLOWED_RPC.has(method)) return { status: 400, json: { error: 'That MCP method is not proxied.' } };
	const payload = JSON.stringify(rpc);
	if (payload.length > PROXY_BODY_MAX) return { status: 413, json: { error: 'That MCP request is too large.' } };
	let url;
	try { url = new URL(body.url); } catch { return { status: 400, json: { error: 'Enter a full http or https URL.' } }; }
	const host = unwrapIp(url.hostname.replace(/^\[|\]$/g, '').toLowerCase());
	if (production && !isIpLiteral(host)) {
		if (typeof resolveAddresses !== 'function') return { status: 400, json: { error: 'Cannot verify that host.' } };
		let addresses = [];
		try { addresses = await resolveAddresses(host); } catch { return { status: 400, json: { error: 'Could not resolve that host.' } }; }
		if (!Array.isArray(addresses) || !addresses.length) return { status: 400, json: { error: 'Could not resolve that host.' } };
		for (const address of addresses) {
			const literal = String(address).includes(':') ? `http://[${address}]/` : `http://${address}/`;
			if (mcpSsrfReason(literal, { production: true })) return { status: 400, json: { error: 'That host resolves to a private or internal address.' } };
		}
	}
	const headers = forwardedHeaders(body.headers, body.sessionId);
	let response;
	try {
		response = await fetchImpl(url.toString(), {
			method: 'POST',
			headers,
			body: payload,
			redirect: 'manual',
			signal: AbortSignal.timeout(PROXY_TIMEOUT_MS),
		});
	} catch (err) {
		const timedOut = err?.name === 'TimeoutError' || err?.name === 'AbortError';
		return { status: 502, json: { error: timedOut ? 'The MCP server took too long.' : 'Could not reach that MCP server.' } };
	}
	if (response.status >= 300 && response.status < 400) {
		return { status: 502, json: { error: 'Redirects from an MCP server are not followed.' } };
	}
	let text = '';
	try { text = await readLimited(response, PROXY_RESPONSE_MAX); } catch (err) {
		return { status: 502, json: { error: err.message || 'Could not read the MCP server.' } };
	}
	let messages = [];
	try { messages = parseMcpHttpBody(text, response.headers.get('content-type') || ''); } catch {
		return { status: 502, json: { error: 'The MCP server did not return JSON-RPC.' } };
	}
	return {
		status: 200,
		json: {
			ok: response.ok,
			upstreamStatus: response.status,
			sessionId: response.headers.get('mcp-session-id') || '',
			messages,
		},
	};
}

export async function resolveHostDoh(hostname) {
	const addresses = [];
	for (const type of ['A', 'AAAA']) {
		const response = await fetch(`https://cloudflare-dns.com/dns-query?name=${encodeURIComponent(hostname)}&type=${type}`, {
			headers: { accept: 'application/dns-json' },
			signal: AbortSignal.timeout(5000),
		});
		if (!response.ok) continue;
		const data = await response.json();
		for (const answer of data.Answer || []) {
			if (typeof answer?.data === 'string') addresses.push(answer.data.replace(/\.$/, ''));
		}
	}
	return addresses;
}

function clientHeaders(server) {
	return {
		'content-type': 'application/json',
		accept: 'application/json, text/event-stream',
		'mcp-protocol-version': MCP_PROTOCOL,
		...(sessions.get(server.id) ? { 'mcp-session-id': sessions.get(server.id) } : {}),
		...authHeaders(server),
	};
}

async function directPost(server, rpc) {
	const response = await fetch(server.url, {
		method: 'POST',
		headers: clientHeaders(server),
		body: JSON.stringify(rpc),
		signal: AbortSignal.timeout(PROXY_TIMEOUT_MS),
	});
	const text = await readLimited(response, PROXY_RESPONSE_MAX);
	const sessionId = response.headers.get('mcp-session-id');
	if (sessionId) sessions.set(server.id, sessionId);
	let messages = [];
	try { messages = parseMcpHttpBody(text, response.headers.get('content-type') || ''); } catch { messages = []; }
	return { status: response.status, messages, text };
}

async function legacySsePost(server, rpc) {
	const response = await fetch(server.url, {
		method: 'GET',
		headers: { ...authHeaders(server), accept: 'text/event-stream' },
		signal: AbortSignal.timeout(8000),
	});
	const text = await readLimited(response, 64000);
	const endpoint = (text.match(/^data:\s*(\S+)/im) || [])[1] || '';
	if (!endpoint) throw new Error('This server did not offer an SSE endpoint.');
	const postUrl = new URL(endpoint, server.url).toString();
	const posted = await fetch(postUrl, {
		method: 'POST',
		headers: clientHeaders(server),
		body: JSON.stringify(rpc),
		signal: AbortSignal.timeout(PROXY_TIMEOUT_MS),
	});
	const body = await readLimited(posted, PROXY_RESPONSE_MAX);
	let messages = [];
	try { messages = parseMcpHttpBody(body, posted.headers.get('content-type') || ''); } catch { messages = []; }
	if (!messages.length) messages = parseMcpHttpBody(text, 'text/event-stream').filter((row) => row && (row.result || row.error) && row.id === rpc.id);
	return { status: posted.status, messages };
}

async function proxyPost(server, rpc) {
	const response = await fetch('/api/mcp/proxy', {
		method: 'POST',
		headers: { 'content-type': 'application/json' },
		body: JSON.stringify({
			url: server.url,
			rpc,
			headers: authHeaders(server),
			sessionId: sessions.get(server.id) || '',
		}),
		signal: AbortSignal.timeout(PROXY_TIMEOUT_MS + 2000),
	});
	const data = await response.json().catch(() => ({}));
	if (!response.ok) throw new Error(data.error || 'The MCP proxy rejected that server.');
	if (data.sessionId) sessions.set(server.id, data.sessionId);
	return { status: data.upstreamStatus || response.status, messages: data.messages || [] };
}

async function rpc(server, method, params) {
	const message = { jsonrpc: '2.0', id: method.startsWith('notifications/') ? undefined : uid(), method };
	if (params !== undefined) message.params = params;
	if (message.id === undefined) delete message.id;
	if (method.startsWith('notifications/')) {
		try { await directPost(server, message); } catch { try { await proxyPost(server, message); } catch { /* notice is optional */ } }
		return { result: {} };
	}
	let directError = null;
	try {
		const direct = await directPost(server, message);
		if (direct.messages.length) return direct.messages.find((row) => row.id === message.id) || direct.messages[0];
		if (direct.status === 405 || direct.status === 404) {
			const legacy = await legacySsePost(server, message);
			if (legacy.messages.length) return legacy.messages.find((row) => row.id === message.id) || legacy.messages[0];
		}
		if (direct.status >= 400) directError = new Error(`The MCP server returned HTTP ${direct.status}.`);
	} catch (err) {
		directError = err;
	}
	try {
		const proxied = await proxyPost(server, message);
		if (proxied.messages.length) return proxied.messages.find((row) => row.id === message.id) || proxied.messages[0];
		throw new Error(directError?.message || 'The MCP server returned nothing.');
	} catch (err) {
		throw new Error(err.message || directError?.message || 'Could not reach that MCP server.');
	}
}

export async function refreshServerTools(id) {
	const server = loadServers().find((row) => row.id === id);
	if (!server) return;
	updateServer(id, { status: 'Looking up tools…', statusError: false });
	try {
		await rpc(server, 'initialize', {
			protocolVersion: MCP_PROTOCOL,
			capabilities: {},
			clientInfo: { name: 'gsforanything', version: '1.0.0' },
		});
		try { await rpc(server, 'notifications/initialized'); } catch { /* some servers ignore the notice */ }
		const listed = await rpc(server, 'tools/list', {});
		const parsed = toolTextFromResult(listed);
		if (parsed.isError) throw new Error(parsed.text);
		const previous = server.tools || {};
		const tools = {};
		for (const tool of parsed.tools || []) {
			const name = clip(tool?.name, 80);
			if (!name) continue;
			let schema = tool.inputSchema && typeof tool.inputSchema === 'object' ? tool.inputSchema : { type: 'object' };
			if (JSON.stringify(schema).length > 6000) schema = { type: 'object' };
			tools[name] = {
				description: clip(tool.description || '', 500),
				enabled: previous[name] ? previous[name].enabled !== false : true,
				inputSchema: schema,
			};
		}
		updateServer(id, { tools, status: Object.keys(tools).length ? `${Object.keys(tools).length} tools` : 'No tools published', statusError: false });
	} catch (err) {
		updateServer(id, { status: err.message || 'Could not reach that MCP server.', statusError: true });
	}
}

export function enabledToolDefs() {
	const defs = [];
	for (const server of loadServers()) {
		if (!server.enabled) continue;
		for (const [name, tool] of Object.entries(server.tools || {})) {
			if (!tool || tool.enabled === false) continue;
			const qualified = mcpToolKey(server, name);
			if (!/^[A-Za-z0-9_-]{1,64}$/.test(qualified)) continue;
			defs.push({
				name: qualified,
				description: clip(`${server.name || 'MCP'}: ${tool.description || name}`, 500),
				parameters: tool.inputSchema && typeof tool.inputSchema === 'object' ? tool.inputSchema : { type: 'object' },
				serverId: server.id,
				toolName: name,
			});
			if (defs.length >= 32) return defs;
		}
	}
	return defs;
}

export async function callEnabledTool(qualifiedName, args) {
	const defs = enabledToolDefs();
	let hit = defs.find((tool) => tool.name === qualifiedName);
	if (!hit) {
		const same = defs.filter((tool) => tool.toolName === qualifiedName);
		if (same.length === 1) hit = same[0];
	}
	if (!hit) return { text: `The tool ${qualifiedName} is not enabled.`, isError: true };
	const server = loadServers().find((row) => row.id === hit.serverId);
	if (!server) return { text: 'That MCP server was removed.', isError: true };
	const message = await rpc(server, 'tools/call', { name: hit.toolName, arguments: args && typeof args === 'object' ? args : {} });
	return toolTextFromResult(message);
}

export function summarizeToolResult(text) {
	const line = String(text || '').replace(/\s+/g, ' ').trim();
	if (!line) return 'No result';
	return line.length > 140 ? line.slice(0, 137) + '…' : line;
}

function sanitizeDef(tool) {
	const name = String(tool?.name || '');
	if (!/^[A-Za-z0-9_-]{1,64}$/.test(name)) return null;
	const parameters = tool.parameters && typeof tool.parameters === 'object' && !Array.isArray(tool.parameters) ? tool.parameters : { type: 'object' };
	return { name, description: clip(tool.description || '', 500), parameters };
}

export function toolsForProvider(defs, provider) {
	const list = (defs || []).map(sanitizeDef).filter(Boolean).slice(0, 32);
	if (!list.length) return [];
	if (provider === 'claude') {
		return list.map((tool) => ({ name: tool.name, description: tool.description, input_schema: tool.parameters }));
	}
	return list.map((tool) => ({ type: 'function', function: { name: tool.name, description: tool.description, parameters: tool.parameters } }));
}

export function messagesForProvider(messages, provider) {
	const claude = provider === 'claude';
	const out = [];
	for (const message of messages || []) {
		if (!message) continue;
		if (message.role === 'tool') {
			const text = clip(message.content || '', TOOL_RESULT_MAX);
			if (claude) {
				const block = { type: 'tool_result', tool_use_id: message.toolCallId, content: text, ...(message.isError ? { is_error: true } : {}) };
				const prev = out[out.length - 1];
				if (prev && prev.role === 'user' && Array.isArray(prev.content) && prev.content.every((part) => part.type === 'tool_result')) prev.content.push(block);
				else out.push({ role: 'user', content: [block] });
			} else {
				out.push({ role: 'tool', tool_call_id: message.toolCallId, content: text });
			}
			continue;
		}
		if (message.role === 'assistant' && Array.isArray(message.toolCalls) && message.toolCalls.length) {
			if (claude) {
				const content = [];
				if (message.content) content.push({ type: 'text', text: String(message.content) });
				for (const call of message.toolCalls) {
					content.push({ type: 'tool_use', id: call.id, name: call.name, input: call.arguments && typeof call.arguments === 'object' ? call.arguments : {} });
				}
				out.push({ role: 'assistant', content });
			} else {
				const row = {
					role: 'assistant',
					content: message.content ? String(message.content) : null,
					tool_calls: message.toolCalls.map((call) => ({
						id: call.id,
						type: 'function',
						function: { name: call.name, arguments: JSON.stringify(call.arguments || {}) },
					})),
				};
				if (message.images) row.images = message.images;
				out.push(row);
			}
			continue;
		}
		const row = { role: message.role === 'assistant' ? 'assistant' : 'user', content: message.content };
		if (!claude && message.images) row.images = message.images;
		out.push(row);
	}
	return out;
}

export function toolCallsFromAnthropic(data) {
	const blocks = Array.isArray(data?.content) ? data.content : [];
	return blocks.filter((block) => block && block.type === 'tool_use' && block.name).map((block) => ({
		id: String(block.id || uid()),
		name: String(block.name),
		arguments: block.input && typeof block.input === 'object' ? block.input : {},
	}));
}

function responsesContent(content) {
	if (typeof content === 'string') return content;
	if (!Array.isArray(content)) return content ? String(content) : '';
	return content.map((part) => {
		if (typeof part === 'string') return { type: 'input_text', text: part };
		if (part?.type === 'text' || part?.type === 'input_text') return { type: 'input_text', text: part.text || '' };
		if (part?.type === 'input_image' && part.image_url) return { type: 'input_image', image_url: part.image_url };
		if (part?.type === 'input_audio' && (part.file_id || part.audio_url)) return part.file_id ? { type: 'input_audio', file_id: part.file_id } : { type: 'input_audio', audio_url: part.audio_url, ...(part.format ? { format: part.format } : {}) };
		if (part?.type === 'input_video_reference' && part.file_id) return { type: 'input_video_reference', execution: 'server', file_id: part.file_id };
		const url = part?.image_url?.url || (typeof part?.image_url === 'string' ? part.image_url : '');
		if (url) return { type: 'input_image', image_url: url };
		return { type: 'input_text', text: '' };
	}).filter((part) => part.text || part.image_url || part.file_id || part.audio_url);
}

// GPT-6.1 Sol, GPT-6 Astra, and GPT-6.3 Astra only accept function tools on /v1/responses.
export function responsesRequest(systemPrompt, messages, tools) {
	const input = [];
	if (systemPrompt) input.push({ role: 'system', content: systemPrompt });
	for (const message of messages || []) {
		if (!message) continue;
		if (message.role === 'tool') {
			input.push({ type: 'function_call_output', call_id: message.toolCallId, output: clip(message.content || '', TOOL_RESULT_MAX) });
			continue;
		}
		if (message.role === 'assistant' && Array.isArray(message.toolCalls) && message.toolCalls.length) {
			if (message.content) input.push({ role: 'assistant', content: responsesContent(message.content) });
			for (const call of message.toolCalls) {
				input.push({
					type: 'function_call',
					call_id: call.id,
					name: call.name,
					arguments: JSON.stringify(call.arguments || {}),
				});
			}
			continue;
		}
		input.push({
			role: message.role === 'assistant' ? 'assistant' : 'user',
			content: responsesContent(message.content),
		});
	}
	const flatTools = toolsForProvider(tools, 'openai').map((tool) => ({
		type: 'function',
		name: tool.function.name,
		description: tool.function.description,
		parameters: tool.function.parameters,
	}));
	return { input, tools: flatTools };
}

export function toolCallsFromResponses(data) {
	const output = Array.isArray(data?.output) ? data.output : [];
	const text = output.filter((item) => item && item.type === 'message').map((item) => (
		(item.content || []).map((part) => part?.text || '').join('')
	)).join('\n');
	const toolCalls = output.filter((item) => item && item.type === 'function_call' && item.name).map((item) => {
		let args = {};
		try { args = JSON.parse(item.arguments || '{}'); } catch { args = {}; }
		return { id: String(item.call_id || item.id || ''), name: String(item.name), arguments: args && typeof args === 'object' ? args : {} };
	});
	return { text, toolCalls };
}

export function toolCallsFromChatCompletion(data) {
	const message = data?.choices?.[0]?.message;
	const calls = Array.isArray(message?.tool_calls) ? message.tool_calls : [];
	return calls.filter((call) => call && (call.function || call.name)).map((call) => {
		let args = {};
		const raw = call.function?.arguments ?? call.arguments;
		if (raw && typeof raw === 'object') args = raw;
		else {
			try { args = JSON.parse(raw || '{}'); } catch { args = {}; }
		}
		return {
			id: String(call.id || uid()),
			name: String(call.function?.name || call.name || ''),
			arguments: args && typeof args === 'object' ? args : {},
		};
	}).filter((call) => call.name);
}

function el(tag, attrs, children) {
	const node = document.createElement(tag);
	for (const [key, value] of Object.entries(attrs || {})) {
		if (value == null || value === false) continue;
		if (key === 'class') node.className = value;
		else if (key === 'text') node.textContent = value;
		else node.setAttribute(key, value);
	}
	for (const child of children || []) if (child) node.appendChild(child);
	return node;
}

function renderInto(root) {
	const servers = loadServers();
	root.replaceChildren();
	root.appendChild(el('div', { class: 'gs-mcp-note', text: 'Add a Streamable HTTP MCP server. A token stays in this browser only and is not saved with scenes or community uploads. OAuth-only servers need a bearer token you already have.' }));
	const form = el('form', { class: 'gs-mcp-add' });
	const name = el('input', { type: 'text', name: 'name', placeholder: 'Name', 'aria-label': 'MCP server name', maxlength: '60' });
	const url = el('input', { type: 'url', name: 'url', placeholder: 'https://example.com/mcp', 'aria-label': 'MCP server URL' });
	const auth = el('select', { name: 'auth', 'aria-label': 'MCP auth' }, [
		el('option', { value: 'none', text: 'No auth' }),
		el('option', { value: 'bearer', text: 'Bearer token' }),
		el('option', { value: 'header', text: 'Header' }),
	]);
	const headerName = el('input', { type: 'text', name: 'headerName', placeholder: 'Header name', 'aria-label': 'Auth header name', value: 'Authorization' });
	headerName.hidden = true;
	const token = el('input', { type: 'password', name: 'token', placeholder: 'Token', 'aria-label': 'MCP token', autocomplete: 'off' });
	token.hidden = true;
	auth.addEventListener('change', () => {
		token.hidden = auth.value === 'none';
		headerName.hidden = auth.value !== 'header';
		token.placeholder = auth.value === 'header' ? 'Header value' : 'Bearer token';
	});
	const add = el('button', { type: 'submit', class: 'dchat-btn accent', text: 'Add server' });
	form.append(name, url, auth, headerName, token, add);
	form.addEventListener('submit', (event) => {
		event.preventDefault();
		const added = addMcpServer({
			name: name.value,
			url: url.value,
			auth: auth.value,
			headerName: headerName.value,
			token: token.value,
		});
		if (!added.ok) url.focus();
	});
	root.appendChild(form);
	if (!servers.length) {
		root.appendChild(el('p', { class: 'gs-mcp-empty', text: 'No MCP servers yet.' }));
		return;
	}
	for (const server of servers) {
		const card = el('section', { class: 'gs-mcp-server' });
		const head = el('div', { class: 'gs-mcp-server-head' });
		const toggle = el('input', { type: 'checkbox', 'aria-label': `Enable ${server.name || 'server'}` });
		toggle.checked = !!server.enabled;
		toggle.addEventListener('change', () => setMcpServerEnabled(server.id, toggle.checked));
		head.append(toggle, el('strong', { text: server.name || 'MCP' }), el('span', { class: 'gs-mcp-url', text: server.url || '' }));
		const actions = el('div', { class: 'gs-mcp-actions' });
		const refresh = el('button', { type: 'button', class: 'dchat-btn', text: 'Refresh tools' });
		refresh.addEventListener('click', () => { void refreshServerTools(server.id); });
		const remove = el('button', { type: 'button', class: 'dchat-btn', text: 'Remove' });
		remove.addEventListener('click', () => { removeMcpServer(server.id); });
		actions.append(refresh, remove);
		const status = el('p', { class: 'gs-mcp-status' + (server.statusError ? ' error' : ''), text: server.status || 'Not checked yet' });
		card.append(head, actions, status);
		const tools = Object.entries(server.tools || {});
		if (tools.length) {
			const list = el('ul', { class: 'gs-mcp-tools' });
			for (const [name, tool] of tools) {
				const item = el('li');
				const box = el('input', { type: 'checkbox', 'aria-label': `Enable tool ${name}` });
				box.checked = tool.enabled !== false;
				box.addEventListener('change', () => {
					const current = loadServers().find((row) => row.id === server.id);
					const nextTools = { ...(current?.tools || {}) };
					if (nextTools[name]) nextTools[name] = { ...nextTools[name], enabled: box.checked };
					updateServer(server.id, { tools: nextTools });
				});
				const label = el('span');
				label.append(el('b', { text: name }));
				if (tool.description) label.append(document.createTextNode(' — ' + tool.description));
				item.append(box, label);
				list.appendChild(item);
			}
			card.appendChild(list);
		}
		root.appendChild(card);
	}
}

function renderAll() {
	for (const root of mounts) renderInto(root);
}

export function mountMcpSettings(root) {
	if (!root) return;
	mounts.add(root);
	renderInto(root);
}

export function fillMcpCall(details, call) {
	details.className = 'dchat-mcp-call';
	details.open = false;
	const summary = document.createElement('summary');
	const name = call?.name || 'tool';
	summary.textContent = call?.error ? `${name} failed — ${summarizeToolResult(call.result)}` : `${name} — ${summarizeToolResult(call.result)}`;
	const args = document.createElement('pre');
	args.textContent = JSON.stringify(call?.args || {}, null, 2);
	const result = document.createElement('pre');
	result.textContent = String(call?.result || '');
	details.append(summary, args, result);
}
