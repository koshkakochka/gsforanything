#!/usr/bin/env node
/**
 * Generate a ready-to-run Expo project for a shareable GS scene.
 *
 *   npm run export:expo -- <scene-url-or-id> [--name ...] [--orientation portrait|landscape|default] [--ads] [--out <dir-or-zip>]
 */
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { generateExpoProject, parseSceneRef, zipFiles } from "../site-source/expoExport.js";

function usage(code = 1) {
	console.error(`Usage: npm run export:expo -- <scene-url-or-id> [--name NAME] [--orientation portrait|landscape|default] [--ads] [--out DIR_OR_ZIP] [--origin URL]`);
	process.exit(code);
}

function argValue(args, flag) {
	const i = args.indexOf(flag);
	if (i < 0) return null;
	const value = args[i + 1];
	if (!value || value.startsWith("--")) usage();
	return value;
}

const args = process.argv.slice(2).filter((a) => a !== "--");
if (!args.length || args.includes("-h") || args.includes("--help")) usage(args.length ? 0 : 1);

const positional = args.filter((a, i) => !a.startsWith("--") && args[i - 1] !== "--name" && args[i - 1] !== "--orientation" && args[i - 1] !== "--out" && args[i - 1] !== "--origin" && args[i - 1] !== "--slug");
const sceneRef = positional[0];
if (!sceneRef) usage();

const originFlag = argValue(args, "--origin");
const parsed = parseSceneRef(sceneRef, originFlag || process.env.GS_ORIGIN || "https://gsforanything.com");
if (parsed.error) {
	console.error(parsed.error);
	process.exit(1);
}

let name = argValue(args, "--name");
if (!name) {
	try {
		const res = await fetch(`${parsed.origin}/api/community-scenes/${encodeURIComponent(parsed.id)}`);
		if (res.ok) {
			const data = await res.json();
			if (data && typeof data.name === "string" && data.name.trim()) name = data.name.trim();
		}
	} catch {
		// Scene title is optional; the generator falls back to "GS Scene".
	}
}

const generated = generateExpoProject({
	id: parsed.id,
	origin: parsed.origin,
	name: name || "GS Scene",
	slug: argValue(args, "--slug") || undefined,
	orientation: argValue(args, "--orientation") || "default",
	includeAds: args.includes("--ads"),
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
