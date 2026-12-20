#!/usr/bin/env node
/**
 * Generate a ready-to-run Expo project for a shareable GS scene.
 *
 *   npm run export:expo -- <scene-url-or-id> [--name ...] [--orientation portrait|landscape|default] [--ads] [--online] [--out <dir-or-zip>]
 */
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import {
	applyOfflineScene,
	collectExternalUrls,
	generateExpoProject,
	offlineScenePayload,
	parseSceneRef,
	withInlinedHdri,
	zipFiles,
} from "../site-source/expoExport.js";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

function usage(code = 1) {
	console.error(`Usage: npm run export:expo -- <scene-url-or-id> [--name NAME] [--orientation portrait|landscape|default] [--ads] [--online] [--chatbot-api URL] [--out DIR_OR_ZIP] [--origin URL]`);
	process.exit(code);
}

function argValue(args, flag) {
	const i = args.indexOf(flag);
	if (i < 0) return null;
	const value = args[i + 1];
	if (!value || value.startsWith("--")) usage();
	return value;
}

async function ensureOfflinePlayer() {
	const built = join(root, "worker/public/offline-player.html");
	try {
		return await readFile(built, "utf8");
	} catch {
		const tmp = join(root, "worker/public/offline-player.html");
		const run = spawnSync(process.execPath, [join(root, "scripts/build-offline-player.mjs"), tmp], { cwd: root, stdio: "inherit" });
		if (run.status !== 0) throw new Error("Could not build the offline player.");
		return await readFile(tmp, "utf8");
	}
}

async function inlineSceneHdri(scene, origin) {
	const hdri = scene && scene.environmentHdri;
	if (!hdri || typeof hdri.url !== "string") return scene;
	const url = hdri.url.startsWith("/") ? `${origin}${hdri.url}` : hdri.url;
	if (!/^https?:\/\//i.test(url)) return scene;
	try {
		const res = await fetch(url);
		if (!res.ok) return scene;
		const bytes = new Uint8Array(await res.arrayBuffer());
		if (!bytes.byteLength || bytes.byteLength > 8 * 1024 * 1024) return scene;
		return withInlinedHdri(scene, bytes, res.headers.get("content-type") || "application/octet-stream");
	} catch {
		return scene;
	}
}

const args = process.argv.slice(2).filter((a) => a !== "--");
if (!args.length || args.includes("-h") || args.includes("--help")) usage(args.length ? 0 : 1);

const flagged = new Set(["--name", "--orientation", "--out", "--origin", "--slug", "--chatbot-api"]);
const positional = args.filter((a, i) => !a.startsWith("--") && !flagged.has(args[i - 1]));
const sceneRef = positional[0];
if (!sceneRef) usage();

const originFlag = argValue(args, "--origin");
const parsed = parseSceneRef(sceneRef, originFlag || process.env.GS_ORIGIN || "https://gsforanything.com");
if (parsed.error) {
	console.error(parsed.error);
	process.exit(1);
}

const online = args.includes("--online");
let record = null;
try {
	const res = await fetch(`${parsed.origin}/api/community-scenes/${encodeURIComponent(parsed.id)}`);
	if (res.ok) record = await res.json();
	else if (!online) {
		console.error("Scene not found");
		process.exit(1);
	}
} catch (err) {
	if (!online) {
		console.error(err && err.message ? err.message : "Could not load the scene.");
		process.exit(1);
	}
}

let name = argValue(args, "--name");
if (!name && record && typeof record.name === "string" && record.name.trim()) name = record.name.trim();

let offlineHtml = "";
let externalUrls = [];
if (!online) {
	let scene = offlineScenePayload(record, parsed.id);
	scene = await inlineSceneHdri(scene, parsed.origin);
	externalUrls = collectExternalUrls(scene).filter((item) => !item.startsWith("data:"));
	const applied = applyOfflineScene(await ensureOfflinePlayer(), scene, argValue(args, "--chatbot-api") || parsed.origin);
	if (applied.error) {
		console.error(applied.error);
		process.exit(1);
	}
	offlineHtml = applied.html;
}

const generated = generateExpoProject({
	id: parsed.id,
	origin: parsed.origin,
	name: name || "GS Scene",
	slug: argValue(args, "--slug") || undefined,
	orientation: argValue(args, "--orientation") || "default",
	includeAds: args.includes("--ads"),
	mode: online ? "online" : "offline",
	offlineHtml,
	externalUrls,
	chatbotApiBase: argValue(args, "--chatbot-api") || parsed.origin,
});
if (generated.error) {
	console.error(generated.error);
	process.exit(1);
}

const out = resolve(argValue(args, "--out") || `${generated.options.slug}-expo`);
if (out.endsWith(".zip")) {
	await mkdir(dirname(out), { recursive: true });
	await writeFile(out, zipFiles(generated.files));
	console.log(out);
} else {
	for (const [rel, text] of Object.entries(generated.files)) {
		const dest = join(out, rel);
		await mkdir(dirname(dest), { recursive: true });
		await writeFile(dest, text);
	}
	console.log(out);
}
