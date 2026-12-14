// Personalize the bundled stdio server and pack a Claude Desktop extension.
// The token is substituted into the file the user downloads. Callers must
// not log the result.

const SENTINELS = ["__GS_HOST__", "__GS_TOKEN__", "__GS_SESSION__"];

export function personalizeMcpServer(template, { host, token, sessionId }) {
	const source = String(template || "");
	const replacements = {
		"__GS_HOST__": String(host || "").replace(/\/+$/, ""),
		"__GS_TOKEN__": String(token || ""),
		"__GS_SESSION__": String(sessionId || ""),
	};
	let out = source;
	for (const key of SENTINELS) {
		const quoted = JSON.stringify(key);
		if (!out.includes(quoted)) throw new Error("The MCP server template is missing a field.");
		out = out.split(quoted).join(JSON.stringify(replacements[key]));
	}
	return out;
}

export function localMcpConfig(filePath = "/absolute/path/to/gsforanything-mcp.mjs") {
	return {
		mcpServers: {
			gsforanything: {
				command: "node",
				args: [filePath],
			},
		},
	};
}

export function mcpbManifest() {
	return {
		manifest_version: "0.3",
		name: "gsforanything",
		display_name: "GS",
		version: "1.0.0",
		description: "Drive a live GS WebXR scene from Claude Desktop. This extension is the window that downloaded it.",
		author: { name: "GS" },
		server: {
			type: "node",
			entry_point: "server/gsforanything-mcp.mjs",
			mcp_config: {
				command: "node",
				args: ["${__dirname}/server/gsforanything-mcp.mjs"],
			},
		},
		compatibility: {
			platforms: ["darwin", "win32", "linux"],
			runtimes: { node: ">=18" },
		},
	};
}

const CRC_TABLE = (() => {
	const table = new Uint32Array(256);
	for (let n = 0; n < 256; n++) {
		let c = n;
		for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
		table[n] = c >>> 0;
	}
	return table;
})();

function crc32(bytes) {
	let c = 0xffffffff;
	for (const b of bytes) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
	return (c ^ 0xffffffff) >>> 0;
}

function u16(n) { return Uint8Array.of(n & 255, (n >>> 8) & 255); }
function u32(n) { return Uint8Array.of(n & 255, (n >>> 8) & 255, (n >>> 16) & 255, (n >>> 24) & 255); }

function concatBytes(parts) {
	let len = 0;
	for (const part of parts) len += part.length;
	const out = new Uint8Array(len);
	let offset = 0;
	for (const part of parts) { out.set(part, offset); offset += part.length; }
	return out;
}

export function zipStore(files) {
	const locals = [];
	const centrals = [];
	let offset = 0;
	for (const file of files) {
		const name = new TextEncoder().encode(file.name);
		const data = file.data instanceof Uint8Array ? file.data : new TextEncoder().encode(file.data);
		const crc = crc32(data);
		const local = concatBytes([
			u32(0x04034b50), u16(20), u16(0), u16(0), u16(0), u16(0),
			u32(crc), u32(data.length), u32(data.length), u16(name.length), u16(0),
			name, data,
		]);
		const central = concatBytes([
			u32(0x02014b50), u16(20), u16(20), u16(0), u16(0), u16(0), u16(0),
			u32(crc), u32(data.length), u32(data.length), u16(name.length), u16(0), u16(0),
			u16(0), u16(0), u32(0), u32(offset), name,
		]);
		locals.push(local);
		centrals.push(central);
		offset += local.length;
	}
	const centralDir = concatBytes(centrals);
	const end = concatBytes([
		u32(0x06054b50), u16(0), u16(0), u16(files.length), u16(files.length),
		u32(centralDir.length), u32(offset), u16(0),
	]);
	return concatBytes([...locals, centralDir, end]);
}

export function mcpbZip(serverSource) {
	const manifest = JSON.stringify(mcpbManifest(), null, 2) + "\n";
	return zipStore([
		{ name: "manifest.json", data: manifest },
		{ name: "server/gsforanything-mcp.mjs", data: serverSource },
	]);
}
