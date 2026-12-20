/**
 * Build a ready-to-run Expo app that opens one shareable GS scene.
 * Used by the Worker download endpoint and by scripts/export-expo.mjs.
 * ZIP writing is plain JavaScript so Cloudflare Workers need no native addon.
 *
 * The generated App.tsx is only a full-screen WebView pointed at /s/<id>.
 */

export const EXPO_SDK = "58.1.4";

const ID_RE = /^[A-Za-z0-9_-]{8,40}$/;

export function parseSceneRef(input, fallbackOrigin = "https://gsforanything.com") {
	const raw = String(input || "").trim();
	if (!raw) return { error: "Pass a scene id or a /s/<id> URL." };
	let url = null;
	try { url = new URL(raw); } catch { url = null; }
	if (url) {
		const match = url.pathname.match(/^\/s\/([A-Za-z0-9_-]+)\/?$/);
		if (!match || !ID_RE.test(match[1])) return { error: "That URL is not a shareable /s/<id> scene link." };
		return { id: match[1], origin: url.origin };
	}
	const id = raw.replace(/^\/s\//, "").replace(/\/+$/, "");
	if (!ID_RE.test(id)) return { error: "That scene id is not valid." };
	return { id, origin: String(fallbackOrigin || "https://gsforanything.com").replace(/\/+$/, "") };
}

export function slugify(name) {
	const slug = String(name || "")
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, "-")
		.replace(/^-+|-+$/g, "")
		.slice(0, 40);
	const safe = slug || "gs-scene";
	return /^[a-z]/.test(safe) ? safe : `scene-${safe}`.slice(0, 40);
}

function cleanName(name) {
	const text = String(name || "").replace(/\s+/g, " ").trim().slice(0, 40);
	return text || "GS Scene";
}

function orientationOf(value) {
	const v = String(value || "default").toLowerCase();
	return v === "portrait" || v === "landscape" ? v : "default";
}

function jsString(value) {
	return JSON.stringify(String(value));
}

export function adsRequested(value) {
	return value === true || value === 1 || value === "1" || value === "true" || value === "yes";
}

export function normalizeExpoOptions(input = {}) {
	const parsed = input.id || input.url
		? parseSceneRef(input.url || input.id, input.origin)
		: { error: "Pass a scene id or a /s/<id> URL." };
	if (parsed.error) return parsed;
	const name = cleanName(input.name);
	const slug = slugify(input.slug || name);
	const bundleId = String(input.bundleId || `com.gsforanything.${slug.replace(/-/g, "")}`).slice(0, 80);
	if (!/^com\.gsforanything\.[a-z][a-z0-9]*$/.test(bundleId)) {
		return { error: "Bundle id must look like com.gsforanything.<slug>." };
	}
	const origin = String(input.origin || parsed.origin).replace(/\/+$/, "");
	return {
		id: parsed.id,
		origin,
		sceneUrl: `${origin}/s/${parsed.id}`,
		name,
		slug,
		bundleId,
		orientation: orientationOf(input.orientation),
		includeAds: adsRequested(input.includeAds),
		mode: String(input.mode || "offline").toLowerCase() === "online" ? "online" : "offline",
		offlineHtml: typeof input.offlineHtml === "string" ? input.offlineHtml : "",
		externalUrls: Array.isArray(input.externalUrls) ? input.externalUrls.filter((u) => typeof u === "string") : [],
		chatbotApiBase: chatbotApiBaseOf(input.chatbotApiBase || input.chatbotApi, origin),
	};
}

function chatbotApiBaseOf(value, fallback) {
	const raw = String(value || fallback || "").trim().replace(/\/+$/, "");
	try {
		const url = new URL(raw);
		if (url.protocol !== "https:" && url.protocol !== "http:") return String(fallback || "").replace(/\/+$/, "");
		return url.origin;
	} catch {
		return String(fallback || "").replace(/\/+$/, "");
	}
}

const EXTERNAL_URL_RE = /https?:\/\/[^\s"'`<>\\)]+/gi;

export function collectExternalUrls(scene) {
	const found = new Set();
	const texts = [];
	if (scene && Array.isArray(scene.codeBlocks)) {
		for (const block of scene.codeBlocks) texts.push(typeof block === "string" ? block : JSON.stringify(block));
	}
	if (scene && scene.environmentHdri && typeof scene.environmentHdri.url === "string") texts.push(scene.environmentHdri.url);
	for (const text of texts) {
		for (const match of String(text).match(EXTERNAL_URL_RE) || []) {
			const url = match.replace(/[.,;]+$/, "");
			if (!/^https?:\/\/([^/]+\.)?gsforanything\.com(\/|$)/i.test(url)) found.add(url);
		}
	}
	return [...found];
}

export function applyOfflineScene(template, scene, chatbotApiBase) {
	if (!template || !template.includes("/*__GS_OFFLINE_SCENE__*/null")) {
		return { error: "Offline player template is missing." };
	}
	if (template.includes("/*__GS_CHATBOT_API_BASE__*/\"\"")) {
		const baseJson = JSON.stringify(chatbotApiBaseOf(chatbotApiBase, ""));
		template = template.replace("/*__GS_CHATBOT_API_BASE__*/\"\"", () => baseJson);
	}
	const json = JSON.stringify(scene)
		.replace(/<\/script/gi, "<\\/script")
		.replace(/</g, "\\u003c")
		.replace(/\u2028/g, "\\u2028")
		.replace(/\u2029/g, "\\u2029");
	return { html: template.replace("/*__GS_OFFLINE_SCENE__*/null", () => json) };
}

export function bytesToBase64(bytes) {
	const chunk = 0x8000;
	let binary = "";
	for (let i = 0; i < bytes.length; i += chunk) {
		binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
	}
	return btoa(binary);
}

export function withInlinedHdri(scene, bytes, contentType) {
	if (!scene || !bytes || !bytes.length) return scene;
	const next = { ...scene, environmentHdri: { ...(scene.environmentHdri || {}) } };
	next.environmentHdri.url = `data:${contentType || "application/octet-stream"};base64,${bytesToBase64(bytes)}`;
	return next;
}

export function offlineScenePayload(record, id) {
	const scene = { ...(record || {}) };
	scene.id = id || scene.id;
	delete scene.ownerKeyHash;
	delete scene.creationContext;
	delete scene.thumbnail;
	delete scene.thumbUrl;
	delete scene.editorUrl;
	delete scene.viewUrl;
	delete scene.url;
	return scene;
}

function packageJson(opts) {
	const deps = {
		expo: EXPO_SDK,
		react: "19.3.0",
		"react-native": "0.88.2",
		"react-native-webview": "14.0.1",
	};
	if (opts.includeAds) {
		deps["expo-dev-client"] = "~58.0.23";
		deps["react-native-google-mobile-ads"] = "17.6.1";
	}
	return JSON.stringify({
		name: opts.slug,
		version: "1.0.0",
		private: true,
		main: "index.js",
		scripts: {
			start: "expo start",
			android: "expo start --android",
			ios: "expo start --ios",
		},
		dependencies: deps,
		devDependencies: {
			"@types/react": "~19.2.0",
			typescript: "~5.9.2",
		},
	}, null, 2) + "\n";
}

function appConfig(opts) {
	const plugins = opts.includeAds
		? `,\n  plugins: [\n    "expo-dev-client",\n    [\n      "react-native-google-mobile-ads",\n      {\n        androidAppId: "ca-app-pub-3940256099942544~3347511713",\n        iosAppId: "ca-app-pub-3940256099942544~1458002511"\n      }\n    ]\n  ]`
		: "";
	return `import type { ExpoConfig } from "expo/config";

const config: ExpoConfig = {
  name: ${jsString(opts.name)},
  slug: ${jsString(opts.slug)},
  version: "1.0.0",
  orientation: ${jsString(opts.orientation)},
  scheme: ${jsString(opts.slug)},
  userInterfaceStyle: "automatic",
  ios: {
    bundleIdentifier: ${jsString(opts.bundleId)},
    supportsTablet: true
  },
  android: {
    package: ${jsString(opts.bundleId)}
  }${plugins}
};

export default config;
`;
}

function adsConfig() {
	return `// Google official test ad unit ids. The app screen stays a full-screen WebView;
// these ids are here for a later native build. Replace them before a store release.
export const ADS_ENABLED = true;
export const BANNER_AD_UNIT_ID = {
  ios: "ca-app-pub-3940256099942544/2934735716",
  android: "ca-app-pub-3940256099942544/6300978111"
};
`;
}

function appTsx(opts) {
	if (opts.mode !== "online") {
		return `import { WebView } from "react-native-webview";
import { SCENE_HTML } from "./src/sceneHtml";
import { CHATBOT_API_BASE } from "./src/config";

const SCENE_BASE = "https://offline.gs.local/";

const LOCK_ZOOM = \`
(function () {
  var meta = document.querySelector('meta[name="viewport"]');
  if (!meta) {
    meta = document.createElement('meta');
    meta.setAttribute('name', 'viewport');
    document.head.appendChild(meta);
  }
  meta.setAttribute('content', 'width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no');
})();
true;
\`;

export default function App() {
  return (
    <WebView
      source={{ html: SCENE_HTML, baseUrl: SCENE_BASE }}
      originWhitelist={["*"]}
      style={{ flex: 1 }}
      javaScriptEnabled
      domStorageEnabled
      allowsInlineMediaPlayback
      mediaPlaybackRequiresUserAction={false}
      allowsBackForwardNavigationGestures={false}
      setBuiltInZoomControls={false}
      setDisplayZoomControls={false}
      scalesPageToFit={false}
      injectedJavaScriptBeforeContentLoaded={"window.__GS_CHATBOT_API_BASE__=" + JSON.stringify(CHATBOT_API_BASE) + ";"}
      injectedJavaScript={LOCK_ZOOM}
    />
  );
}
`;
	}
	return `import { WebView } from "react-native-webview";

const SCENE_URL = ${jsString(opts.sceneUrl)};

const LOCK_ZOOM = \`
(function () {
  var meta = document.querySelector('meta[name="viewport"]');
  if (!meta) {
    meta = document.createElement('meta');
    meta.setAttribute('name', 'viewport');
    document.head.appendChild(meta);
  }
  meta.setAttribute('content', 'width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no');
})();
true;
\`;

export default function App() {
  return (
    <WebView
      source={{ uri: SCENE_URL }}
      style={{ flex: 1 }}
      javaScriptEnabled
      domStorageEnabled
      allowsInlineMediaPlayback
      mediaPlaybackRequiresUserAction={false}
      allowsBackForwardNavigationGestures={false}
      setBuiltInZoomControls={false}
      setDisplayZoomControls={false}
      scalesPageToFit={false}
      injectedJavaScript={LOCK_ZOOM}
    />
  );
}
`;
}

function readme(opts) {
	const adsNote = opts.includeAds
		? "\nAdMob is configured with Google test ids in `src/config/ads.ts`. That native module needs a development build, not Expo Go:\n\n```bash\nnpx eas build --profile development --platform android\n```\n"
		: "\nThis project runs in Expo Go.\n";
	const offlineNote = opts.mode === "online"
		? `\nThis build loads the live scene at ${opts.sceneUrl}.\n`
		: `\nThis build is offline. The scene and the GS runtime are inside \`src/sceneHtml.ts\`.\n\nIn-scene chatbots call \`CHATBOT_API_BASE\` in \`src/config.ts\` (currently ${opts.chatbotApiBase}). Change that value to use another chatbot API. Scene loading stays local.\n`;
	const externalNote = opts.externalUrls && opts.externalUrls.length
		? `\nThese scene URLs could not be inlined and still need a network connection:\n\n${opts.externalUrls.map((u) => `- ${u}`).join("\n")}\n`
		: "";
	return `# ${opts.name}

Expo app that shows the GS scene ${opts.sceneUrl} full screen.
${offlineNote}${externalNote}

## Expo Go

\`\`\`bash
npm install
npx expo start
\`\`\`

Scan the QR code with Expo Go.
${adsNote}
## EAS Build

\`\`\`bash
npx eas build --profile preview --platform android
npx eas build --profile production --platform ios
\`\`\`
`;
}

export function generateExpoProject(input) {
	const opts = normalizeExpoOptions(input);
	if (opts.error) return opts;
	const files = {
		"package.json": packageJson(opts),
		"app.config.ts": appConfig(opts),
		"tsconfig.json": JSON.stringify({
			extends: "expo/tsconfig.base",
			compilerOptions: { strict: true },
			include: ["**/*.ts", "**/*.tsx"],
		}, null, 2) + "\n",
		"eas.json": JSON.stringify({
			cli: { version: ">= 16.0.0" },
			build: {
				development: { developmentClient: true, distribution: "internal" },
				preview: { distribution: "internal" },
				production: {},
			},
		}, null, 2) + "\n",
		"babel.config.js": "module.exports = function (api) {\n  api.cache(true);\n  return { presets: [\"babel-preset-expo\"] };\n};\n",
		"index.js": "import { registerRootComponent } from \"expo\";\nimport App from \"./App\";\nregisterRootComponent(App);\n",
		"App.tsx": appTsx(opts),
		"README.md": readme(opts),
		".gitignore": "node_modules/\n.expo/\ndist/\n",
	};
	if (opts.includeAds) files["src/config/ads.ts"] = adsConfig();
	if (opts.mode !== "online") {
		if (!opts.offlineHtml) return { error: "Offline export needs the bundled scene HTML." };
		files["src/sceneHtml.ts"] = `export const SCENE_HTML = ${JSON.stringify(opts.offlineHtml)};\n`;
		files["src/config.ts"] = `export const CHATBOT_API_BASE = ${JSON.stringify(opts.chatbotApiBase)};\n`;
	}
	return { options: opts, files };
}

const CRC_TABLE = (() => {
	const table = new Uint32Array(256);
	for (let i = 0; i < 256; i++) {
		let c = i;
		for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
		table[i] = c >>> 0;
	}
	return table;
})();

function crc32(bytes) {
	let c = 0xffffffff;
	for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
	return (c ^ 0xffffffff) >>> 0;
}

function u16(n) { return [n & 255, (n >>> 8) & 255]; }
function u32(n) { return [n & 255, (n >>> 8) & 255, (n >>> 16) & 255, (n >>> 24) & 255]; }

/** Uncompressed ZIP. Works in the browser, Node, and Cloudflare Workers. */
export function zipFiles(files) {
	const encoder = new TextEncoder();
	const locals = [];
	const centrals = [];
	let offset = 0;
	for (const [name, text] of Object.entries(files)) {
		const nameBytes = encoder.encode(name);
		const data = encoder.encode(String(text));
		const crc = crc32(data);
		const local = new Uint8Array([
			0x50, 0x4b, 0x03, 0x04,
			...u16(20), ...u16(0x0800), ...u16(0), ...u16(0), ...u16(0),
			...u32(crc), ...u32(data.length), ...u32(data.length),
			...u16(nameBytes.length), ...u16(0),
			...nameBytes, ...data,
		]);
		const central = new Uint8Array([
			0x50, 0x4b, 0x01, 0x02,
			...u16(20), ...u16(20), ...u16(0x0800), ...u16(0), ...u16(0), ...u16(0),
			...u32(crc), ...u32(data.length), ...u32(data.length),
			...u16(nameBytes.length), ...u16(0), ...u16(0), ...u16(0), ...u16(0), ...u32(0),
			...u32(offset),
			...nameBytes,
		]);
		locals.push(local);
		centrals.push(central);
		offset += local.length;
	}
	const centralSize = centrals.reduce((n, part) => n + part.length, 0);
	const end = new Uint8Array([
		0x50, 0x4b, 0x05, 0x06,
		...u16(0), ...u16(0), ...u16(centrals.length), ...u16(centrals.length),
		...u32(centralSize), ...u32(offset), ...u16(0),
	]);
	const out = new Uint8Array(offset + centralSize + end.length);
	let at = 0;
	for (const part of locals) { out.set(part, at); at += part.length; }
	for (const part of centrals) { out.set(part, at); at += part.length; }
	out.set(end, at);
	return out;
}

export function expoExportQuery(opts) {
	const params = new URLSearchParams();
	params.set("id", opts.id);
	if (opts.name) params.set("name", opts.name);
	if (opts.orientation && opts.orientation !== "default") params.set("orientation", opts.orientation);
	params.set("ads", opts.includeAds ? "1" : "0");
	return params.toString();
}
