#!/usr/bin/env node
/**
 * Build a self-contained GS player HTML file for offline Expo exports.
 * The scene payload is injected later at the __GS_OFFLINE_SCENE__ placeholder.
 */
import { createRequire } from "node:module";
import { mkdir, readFile, writeFile, readdir, stat } from "node:fs/promises";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";

const require = createRequire(import.meta.url);
const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const site = join(root, "site-source");
const outFile = process.argv[2] || join(root, "worker/public/offline-player.html");

async function loadEsbuild() {
	try {
		return await import("esbuild");
	} catch {
		const local = join(root, "node_modules/esbuild");
		try {
			return await import(local);
		} catch {
			const installed = spawnSync("npm", ["install", "-D", "esbuild@0.28.2"], { cwd: root, stdio: "inherit" });
			if (installed.status !== 0) throw new Error("esbuild is required to build the offline player");
			return await import("esbuild");
		}
	}
}

function dataUrl(mime, buf) {
	return `data:${mime};base64,${Buffer.from(buf).toString("base64")}`;
}

async function walkFiles(dir, acc = []) {
	let entries = [];
	try { entries = await readdir(dir, { withFileTypes: true }); } catch { return acc; }
	for (const entry of entries) {
		const path = join(dir, entry.name);
		if (entry.isDirectory()) await walkFiles(path, acc);
		else acc.push(path);
	}
	return acc;
}

async function tryFetchText(url) {
	try {
		const res = await fetch(url);
		if (!res.ok) return null;
		return await res.text();
	} catch {
		return null;
	}
}

const esbuild = await loadEsbuild();
const bundled = await esbuild.build({
	absWorkingDir: site,
	entryPoints: [join(site, "main.js")],
	bundle: true,
	format: "esm",
	platform: "browser",
	target: ["es2020"],
	write: false,
	logLevel: "silent",
	alias: {
		three: join(site, "vendor_modules/three/build/three.module.js"),
		"three/examples/jsm": join(site, "vendor_modules/three/examples/jsm"),
		"three/addons": join(site, "vendor_modules/three/examples/jsm"),
		"@sparkjsdev/spark": join(site, "vendor_modules/spark/spark.module.js"),
	},
	banner: {
		js: "/* GS offline runtime bundle */",
	},
});
const runtimeJs = bundled.outputFiles[0].text;
if (/\bfrom\s*["']three["']/.test(runtimeJs) || /import\(["']three["']\)/.test(runtimeJs)) {
	console.warn("offline player: bundled runtime still references bare three imports");
}

let html = await readFile(join(site, "index.html"), "utf8");
const versions = (await readFile(join(site, "versions.json"), "utf8")).replace(/https?:\/\/(?:www\.)?(?:dev\.)?gsforanything\.com[^"\s]*/g, "");
const ammoJs = await readFile(join(site, "vendor_modules/three/examples/jsm/libs/ammo.wasm.js"));
const ammoWasm = await readFile(join(site, "vendor_modules/three/examples/jsm/libs/ammo.wasm.wasm"));
const mespeakJs = await readFile(join(site, "vendor_modules/mespeak/mespeak.js"));
const mespeakCore = await readFile(join(site, "vendor_modules/mespeak/mespeak-core.js"));
const voiceFiles = await walkFiles(join(site, "vendor_modules/mespeak"));
const voices = {};
for (const file of voiceFiles) {
	const rel = relative(join(site, "vendor_modules/mespeak"), file).replace(/\\/g, "/");
	if (rel.endsWith(".json") || rel.endsWith(".js")) voices[rel] = await readFile(file, "utf8");
}

const p5 = await tryFetchText("https://cdn.jsdelivr.net/npm/p5@1.11.13/lib/p5.min.js");

const assets = {
	versions,
	ammoJs: dataUrl("text/javascript", ammoJs),
	ammoWasm: dataUrl("application/wasm", ammoWasm),
	mespeakJs: dataUrl("text/javascript", mespeakJs),
	mespeakCore: mespeakCore.toString("utf8"),
	voices,
	p5: p5 || "",
};

const boot = `
<script>
window.__GS_OFFLINE__ = true;
window.__GS_CHATBOT_API_BASE__ = /*__GS_CHATBOT_API_BASE__*/"";
window.__GS_OFFLINE_SCENE__ = /*__GS_OFFLINE_SCENE__*/null;
window.__GS_OFFLINE_ASSETS__ = ${JSON.stringify(assets).replace(/<\/script/gi, "<\\/script").replace(/</g, "\\u003c").replace(/\u2028/g, "\\u2028").replace(/\u2029/g, "\\u2029")};
(function () {
  var scene = window.__GS_OFFLINE_SCENE__;
  var assets = window.__GS_OFFLINE_ASSETS__ || {};
  var nativeFetch = window.fetch.bind(window);
  function json(data, status) {
    return new Response(JSON.stringify(data), { status: status || 200, headers: { "content-type": "application/json" } });
  }
  function dataResponse(dataUrl, mime) {
    var comma = dataUrl.indexOf(",");
    var raw = atob(dataUrl.slice(comma + 1));
    var bytes = new Uint8Array(raw.length);
    for (var i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
    return new Response(bytes, { status: 200, headers: { "content-type": mime } });
  }
  window.fetch = function (input, init) {
    var raw = typeof input === "string" ? input : (input && input.url) || "";
    var url;
    var base = /^https?:/i.test(location.href) ? location.href : "https://offline.gs.local/";
    try { url = new URL(raw, base); } catch (e) { return nativeFetch(input, init); }
    var path = url.pathname.replace(/\\/+$/, "") || "/";
    if (path === "/versions.json" || path.endsWith("/versions.json")) {
      return Promise.resolve(new Response(assets.versions || "{}", { headers: { "content-type": "application/json" } }));
    }
    if (/ammo\\.wasm\\.wasm$/.test(path) && assets.ammoWasm) return Promise.resolve(dataResponse(assets.ammoWasm, "application/wasm"));
    if (scene && path === "/api/community-scenes/" + scene.id) return Promise.resolve(json(scene));
    if (path === "/api/community-scenes") return Promise.resolve(json({ scenes: [], total: 0, offset: 0 }));
    if (path === "/api/community-review") return Promise.resolve(json({ pass: true }));
    if (scene && scene.environmentHdri && scene.environmentHdri.url && raw.indexOf(scene.environmentHdri.url) !== -1 && String(scene.environmentHdri.url).indexOf("data:") === 0) {
      return Promise.resolve(nativeFetch(scene.environmentHdri.url));
    }
    if (path === "/api/chatbots") {
      var chatbotBase = String(window.__GS_CHATBOT_API_BASE__ || "").replace(/\\/+$/, "");
      if (!chatbotBase) return Promise.resolve(json({ error: "The chatbot is offline. Connect to the internet and try again." }, 503));
      var target = chatbotBase + path + url.search;
      var forwarded = init;
      if (!forwarded && input && typeof input === "object") forwarded = input;
      return nativeFetch(target, forwarded).catch(function () {
        return json({ error: "The chatbot is offline. Connect to the internet and try again." }, 503);
      });
    }
    if (path.indexOf("/api/") === 0) return Promise.resolve(json({ error: "offline", unavailable: true }, 503));
    if (/gsforanything\\.com$/i.test(url.hostname)) return Promise.resolve(json({ error: "offline" }, 503));
    return nativeFetch(input, init);
  };
})();
</script>
`;

html = html.replace(/<script type="importmap">[\s\S]*?<\/script>/, "<!-- offline export: modules are bundled -->");
html = html.replace(
	"<!--\n\t\tGS dependencies",
	() => `${boot}<!--\n\t\tGS dependencies`,
);
html = html.replace(
	"src: './vendor_modules/three/examples/jsm/libs/ammo.wasm.js'",
	"src: window.__GS_OFFLINE_ASSETS__.ammoJs",
);
html = html.replace(
	"fallbackSrc: 'https://cdn.jsdelivr.net/npm/three@0.180.0/examples/jsm/libs/ammo.wasm.js'",
	"fallbackSrc: window.__GS_OFFLINE_ASSETS__.ammoJs",
);
if (p5) {
	html = html.replace(
		"src: 'https://cdn.jsdelivr.net/npm/p5@1.11.13/lib/p5.min.js'",
		"src: URL.createObjectURL(new Blob([window.__GS_OFFLINE_ASSETS__.p5], { type: 'text/javascript' }))",
	);
	html = html.replace(
		"fallbackSrc: 'https://unpkg.com/p5@1.11.13/lib/p5.min.js'",
		"fallbackSrc: URL.createObjectURL(new Blob([window.__GS_OFFLINE_ASSETS__.p5], { type: 'text/javascript' }))",
	);
}
html = html.replace(
	"src: './vendor_modules/mespeak/mespeak.js'",
	"src: window.__GS_OFFLINE_ASSETS__.mespeakJs",
);
const runtimeOffline = runtimeJs.replace(
	'if (!list.length) list.push("https://cdn.jsdelivr.net/npm/p5@1.11.13/lib/p5.min.js");',
	() => 'if (!list.length && window.__GS_OFFLINE_ASSETS__ && window.__GS_OFFLINE_ASSETS__.p5) list.push(URL.createObjectURL(new Blob([window.__GS_OFFLINE_ASSETS__.p5], { type: "text/javascript" })));',
);
html = html.replace('<script type="module" src="./main.js"></script>', () => `<script type="module">\n${runtimeOffline}\n</script>`);
if (!html.includes("__GS_OFFLINE_SCENE__")) throw new Error("offline player placeholder missing");

await mkdir(dirname(outFile), { recursive: true });
await writeFile(outFile, html);
const bytes = (await stat(outFile)).size;
console.log(`offline player ${outFile} (${bytes} bytes)`);
void require;
