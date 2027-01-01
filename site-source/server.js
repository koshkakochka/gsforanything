import express from 'express';
import cors from 'cors';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';
import { networkInterfaces } from 'os';
import https from 'https';
import dns from 'dns';
import fs from 'fs';
import selfsigned from 'selfsigned';
import { randomBytes } from 'crypto';
import { environmentHdriForRecord, HDRI_FILE_MAX_BYTES, hdriContentType } from './sceneHdri.js';
import { normalizeSceneEnvironment } from './sceneEnvironment.js';
import { allowExportFromBody, authorizeSceneDelete, authorizeSceneRename, exportAllowed, isSceneOwner, legacyEmbedRedirectPath, newOwnerKey, OWNER_KEY_HEADER, ownerKeyHash, publicSceneRecord } from './sceneExportPolicy.js';
import { listThumbFields, parseThumbnailPayload, publicThumbnailField, THUMB_PREFIX, thumbPathname, thumbStub } from './sceneThumbnail.js';
import { THUMB_HISTORY_BLOB_PREFIX, historyBlobPath, nextEnvironmentHdri, previousVersionSnapshot, pushPreviousVersion, splitCommunityUpdate, thumbHistoryBlobPath, uploadVersionOf, versionedThumbFields, versionedThumbStub } from './sceneRevision.js';
import { descriptionForList, sanitizeDescription, descriptionPayloadTooLarge, createRateLimiter, clientIpFromHeaders } from './sceneDescription.js';
import { sanitizeSceneName } from './sceneName.js';
import { sanitizeGenre, genreListFields, applyGenreToRecord } from './sceneGenre.js';
import { effectiveSceneMode, handleCommunityExtras, listIdentityFields, pageCommunityList, sanitizeDisplayName, stampSceneIdentity, storedSceneMode } from './communityComments.js';
import { createAgentHub } from './agentHub.js';
import { attachAgentRoutes } from './agentApi.js';
import { attachPrimaryMcp } from './primaryMcpNode.js';
import { handleModelGenRequest } from '../worker/modelGenerators/http.js';
import { handleVoiceRequest } from '../worker/voiceApi.js';
import { handleYoutubeRequest } from '../worker/youtubeApi.js';
import { handleImageGenRequest } from '../worker/imageGenApi.js';
import { reviewCommunityUpload } from '../worker/sceneReview.js';
import { completePreparedChatbot, prepareChatbotTurn } from '../worker/chatbots.js';
import { publicBudget, recordProviderUse, refreshProviderRemaining, usageFromProviderBody } from '../worker/tokenBudget.js';
import { handleMcpProxy, messagesForProvider, responsesRequest, toolCallsFromAnthropic, toolCallsFromChatCompletion, toolCallsFromResponses, toolsForProvider } from './mcpChat.js';
import { encodeSseEvent, eventsFromLegacyChat, normalizeAnthropicStream, normalizeGeminiStream, normalizeOpenAIStream, normalizeResponsesStream, sseHeaders } from './llmStream.js';
import { GEMINI_FLASH_MODEL, geminiErrorMessage, geminiRequestBody, geminiUrl, normalizeGeminiResponse } from './geminiChat.js';
import { DEFAULT_CLOUD_BACKEND, exposedBackendEntries, resolvePublicBackend } from './llmBackends.js';
import { applyAvToMessages, messagesHaveAv, messagesHaveVideo, readUploadBytes, rejectAvIfUnsupported, uploadOpenAIUserFile, validateAvUpload, withVideoTool, AUDIO_FILE_MAX_BYTES, VIDEO_UPLOAD_MAX_BYTES } from './chatMedia.js';
import { readFile } from 'fs/promises';
import { adsRequested, applyOfflineScene, collectExternalUrls, generateExpoProject, offlineScenePayload, withInlinedHdri, zipFiles } from './expoExport.js';

const descriptionPatchLimit = createRateLimiter();
function requestClientIp(req) {
	return clientIpFromHeaders(req.headers, req.ip || req.socket?.remoteAddress || 'unknown');
}


const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

const app = express();
const PORT = process.env.PORT || 3000;

// WebXR requires a "secure context" — https, or the special-cased
// http://localhost. A plain http:// LAN IP (e.g. http://192.168.x.x) does
// NOT count, so the Quest browser could never start an XR session against
// it. The server therefore always listens over HTTPS (self-signed cert,
// generated on first run).

// Which model backend to use by default. The public menu exposes GPT 6.1 Sol
// and GPT 6.3 Astra (plus External agent). Hidden catalog keys still resolve
// inside callLLM so community review can fail over. LLM_BACKEND is remapped
// through resolvePublicBackend when it names a hidden model.
const LLM_BACKEND = (process.env.LLM_BACKEND || DEFAULT_CLOUD_BACKEND).toLowerCase();
const OPENAI_MODEL = process.env.OPENAI_MODEL || 'gpt-6-astra';
// Documented OpenAI chat-completions id (developers.openai.com/api/docs/models/gpt-6.1-sol).
// Not overridden by OPENAI_MODEL, which only replaces the Astra default above.
const OPENAI_SOL_MODEL = 'gpt-6.1-sol';
// Documented OpenAI id (developers.openai.com/api/docs/models/gpt-6.3-astra).
const OPENAI_ASTRA_MODEL = 'gpt-6.3-astra';

// API keys - each backend is only usable if its key is configured. This
// intentionally does NOT exit at startup when a key is missing: unlike the
// old single-backend design, several backends can be available at once now
// (selected per-request from the client dropdown), so a missing OpenAI key
// should just gray out that option, not crash the whole server.
const CLAUDE_API_KEY = process.env.CLAUDE_API_KEY;
const OPENAI_API_KEY = process.env.OPENAI_API_KEY;
const XAI_API_KEY = process.env.XAI_API_KEY;
const GEMINI_API_KEY = process.env.GEMINI_API_KEY;

// Ollama is NOT proxied through this server. The server has no network path
// to a user's own machine when this app is deployed on Vercel - "localhost"
// from the server's perspective is the Vercel container, not the visitor's
// laptop. Instead the *browser* calls the user's local Ollama directly
// (http://localhost:11434), which actually is on the same machine as the
// browser regardless of whether this page is loaded from Vercel or run
// locally. See listOllamaModels()/callOllamaDirect() in main.js. Ollama
// allows localhost origins by default; reaching it from the hosted
// vrclaudeinterface.vercel.app origin requires the user to start Ollama
// with OLLAMA_ORIGINS including that origin (or "*").
// Backend key -> provider/model/label. Order here is dropdown order (newest/
// best first within each provider). Keys are stable: saved/sent `backend`
// values must keep resolving, so never rename an existing key.
const BACKENDS = {
	'claude-opus-55': { provider: 'claude', model: 'claude-opus-5-5', label: 'Claude Opus 5.5' },
	'claude-sonnet-55': { provider: 'claude', model: 'claude-sonnet-5-5', label: 'Claude Sonnet 5.5' },
	'claude-haiku-55': { provider: 'claude', model: 'claude-haiku-5-5', label: 'Claude Haiku 5.5' },
	fable: { provider: 'claude', model: 'claude-fable-5-1', label: 'Claude (Fable 5.1)' },
	claude: { provider: 'claude', model: 'claude-sonnet-5', label: 'Claude (Sonnet 5)' },
	'openai-sol': { provider: 'openai', model: OPENAI_SOL_MODEL, label: 'GPT6.1 Sol' },
	'openai-astra': { provider: 'openai', model: OPENAI_ASTRA_MODEL, label: 'GPT6.3 Astra', audio: true, video: true },
	'openai-6-sol': { provider: 'openai', model: 'gpt-6-sol', label: 'GPT6 Sol' },
	'openai-luna': { provider: 'openai', model: 'gpt-6-luna', label: 'GPT6 Luna' },
	// OPENAI_MODEL env override applies to this key only.
	openai: { provider: 'openai', model: OPENAI_MODEL, label: 'GPT6 Astra' },
	// xAI Chat Completions (OpenAI-compatible, https://api.x.ai/v1). grok-4.7 is
	// the current flagship; grok-4.3 is the cheaper/faster public option
	// (retired grok-*-fast slugs redirect there). grok-4.7 Fast is not on the public API.
	grok: { provider: 'xai', model: 'grok-4.7', label: 'Grok 4.7' },
	'grok-43': { provider: 'xai', model: 'grok-4.3', label: 'Grok 4.3' },
	'gemini-flash': { provider: 'gemini', model: GEMINI_FLASH_MODEL, label: 'Gemini Flash' },
	// Always available. On a page with no cloud keys, this is the first usable entry.
	agent: { provider: 'agent', label: 'External agent (Claude Code, Grok, …)' },
};

// Public requests (chat, theme, fix-code, chatbot menu) only use exposed
// models. A saved Claude / Grok / Gemini / other OpenAI id falls back to
// GPT 6.1 Sol. GPT 6.3 Astra stays selected. callLLM still accepts hidden
// catalog keys for scene review.
function cloudBackend(requested) {
	return resolvePublicBackend(requested, LLM_BACKEND);
}

function callBackend(requested) {
	const chosen = String(requested || cloudBackend()).toLowerCase();
	if (chosen === 'ollama') return cloudBackend();
	if (chosen === 'agent') return 'agent';
	if (BACKENDS[chosen]) return chosen;
	return cloudBackend();
}

function providerHasKey(provider) {
	if (provider === 'agent' || provider === 'ollama') return true;
	if (provider === 'openai') return !!OPENAI_API_KEY;
	if (provider === 'xai') return !!XAI_API_KEY;
	if (provider === 'gemini') return !!GEMINI_API_KEY;
	return !!CLAUDE_API_KEY;
}

function getAvailableBackends() {
	const out = {};
	for (const [id, b] of exposedBackendEntries(BACKENDS)) {
		const available = providerHasKey(b.provider);
		out[id] = { label: b.label, provider: b.provider, available, ...(b.local ? { local: true } : {}), ...(b.audio ? { audio: true } : {}), ...(b.video ? { video: true } : {}) };
	}
	return out;
}

const TOKEN_LEDGER_FILE = process.env.VERCEL
	? join('/tmp', 'token-ledger.json')
	: join(__dirname, 'token-ledger.json');

function localLedgerStore() {
	return {
		async get(key) {
			if (key !== 'token-ledger:v1') return null;
			try { return fs.readFileSync(TOKEN_LEDGER_FILE, 'utf8'); } catch { return null; }
		},
		async put(key, value) {
			if (key !== 'token-ledger:v1') return;
			fs.writeFileSync(TOKEN_LEDGER_FILE, value);
		},
	};
}

function tokenEnv() {
	return { ...process.env, SCENES: localLedgerStore() };
}

function budgetProvider(backend) {
	const chosen = cloudBackend(backend);
	if (chosen === 'agent') return null;
	const entry = BACKENDS[chosen] || BACKENDS[DEFAULT_CLOUD_BACKEND];
	if (entry.provider === 'claude') return 'anthropic';
	if (entry.provider === 'openai' || entry.provider === 'xai') return entry.provider;
	if (entry.provider === 'gemini') return 'google';
	return null;
}

function withUsage(body, parsed) {
	const usage = usageFromProviderBody(parsed);
	return usage ? { ...body, usage } : body;
}

async function accountChatResult(backend, result) {
	const provider = budgetProvider(backend);
	if (!provider || !result) return;
	try {
		await recordProviderUse(tokenEnv(), provider, {
			usage: result.error ? undefined : result.data?.usage,
			headers: result.headers,
		});
	} catch { /* ledger is best-effort */ }
}

if (!CLAUDE_API_KEY && !OPENAI_API_KEY && !XAI_API_KEY && !GEMINI_API_KEY) {
	console.error('\x1b[31mWarning: none of CLAUDE_API_KEY, OPENAI_API_KEY, XAI_API_KEY, or GEMINI_API_KEY is set.\x1b[0m');
	console.error('Set at least one before running the server, e.g.:');
	console.error('  Windows:  set CLAUDE_API_KEY=your-key-here');
	console.error('  Mac/Linux: export CLAUDE_API_KEY=your-key-here');
	console.error('Or select Ollama in the model dropdown to use a local model instead.');
	console.error('Or select External agent and pair Claude Code, Grok Build, or GrokBot (no key on this server).');
}

// Middleware
app.use(cors());
// 25mb: chat requests can now carry a handful of base64-encoded image
// attachments (each ~33% larger than its raw file size once encoded).
app.use(express.json({ limit: '25mb' }));

// External-agent sessions. One hub per process: correct for `python run.py`.
// On Vercel each instance has its own memory, so a session may not stick.
const agentHub = createAgentHub({ storeLabel: 'memory' });
attachAgentRoutes(app, agentHub, process.env.VERCEL ? {
	ephemeral: true,
	ephemeralMessage: 'This host keeps agent sessions in process memory. They do not survive a new serverless instance. Use the local server or gsforanything.com (AgentHub Durable Object) for a stable session.'
} : {});

// Serve static files
app.use(express.static(__dirname));

// System prompt for VR scene coding assistant
const SYSTEM_PROMPT = `You are a coding assistant embedded in a WebXR VR environment built with Three.js. Your role is to help the user modify the VR scene by writing and injecting code.

## Environment

The scene is a Three.js WebXR application. You have access to these globals when your code runs:
- \`THREE\` — the Three.js library
- \`scene\` — the THREE.Scene instance
- \`camera\` — the THREE.PerspectiveCamera
- \`renderer\` — the THREE.WebGLRenderer (XR-enabled)
- \`document\` — the page DOM. Screen UI uses \`core.ui\` (see "Desktop viewport UI"), not hand-built overlays.
- \`hud\` — a group attached to the camera (head-locked). Add objects here ONLY when the user explicitly asks for a HUD / an element that follows them. Never use it by default.
- \`gs\` — hot-reload helpers for this block (see "Hot reload" below). \`gs.environment\` is the same API as \`GS.environment\`.
- \`GS\` — \`GS.environment\` sets the Environment tab colour, HDRI, fog and default lights (see "Time of day, weather and mood"). \`GS.chatbots\` creates in-scene chatbots. \`GS.tts\` speaks. \`GS.stt\` listens. \`GS.tripo\` generates a mesh when the Tripo AI dependency is on. \`GS.youtube\` embeds and searches YouTube when that dependency is on. \`GS.imageGen\` generates and edits images with \`gpt-image-2.5-flare\` when that dependency is on.

## Hot reload (keep state when code is edited)

The user can edit any block in the Code tab; on Apply / Live updates only the changed block is torn down and re-run, and the rest of the scene keeps running. Write blocks so that works:
- Keep score, counters, timers and other mutable state in \`gs.state\` (per block) or \`window.gsState\` (shared): initialise with \`gs.state.score ??= 0;\` so a reload keeps the value.
- Register per-frame code with \`gs.onUpdate((time) => { ... })\` (same as pushing onto \`window._vrAnimations\`, but cleanly replaced on reload).
- Give every object you create a unique, stable \`name\` (\`mesh.name = 'ball'\`). Position, rotation, scale and \`mesh.userData.velocity\` (a THREE.Vector3) of named objects carry over a reload unless the code's start value changed. For ammo.js, set \`mesh.userData.physicsBody = body\` so the body's transform and velocity carry over too, and reuse the world with \`window.physicsWorld ??= new Ammo.btDiscreteDynamicsWorld(...)\`.
- Use \`gs.on(target, 'event', fn)\` for event listeners and plain \`setTimeout\` / \`setInterval\` (they are scoped to the block); \`gs.onDispose(fn)\` runs before the block is replaced. \`gs.hot\` is true on a reload.

## Libraries, editor settings and page helpers

The page also provides these window globals:
- \`gsRequire(name)\` — async; resolves to a library from the Dependencies tab: \`'ammo'\` (ammo.js / Bullet physics, already initialised — use \`const Ammo = await gsRequire('ammo');\`, never call \`Ammo()\` yourself), \`'p5'\` (the p5.js constructor, instance mode only), \`'three'\`, \`'tts'\` (\`GS.tts\`), \`'stt'\` (\`GS.stt\`), \`'voice'\` (\`GS.stt\`, Grok Voice when that dependency is on), \`'tripo'\` (\`GS.tripo\`, only when that dependency is on), \`'youtube'\` (\`GS.youtube\`, only when that dependency is on) or \`'imageGen'\` (\`GS.imageGen\`, only when that dependency is on).
- \`GS.tts.speak(text, { voice, rate })\` speaks aloud and resolves when playback ends. \`GS.tts.stop()\` cuts it off. \`gs.tts\` is the same object. When the Grok Voice dependency is on and \`XAI_API_KEY\` is set on the server, speech is Grok Voice (proxied; the key never reaches the page). Female Grok voices include \`eve\` (default), \`ara\`, \`luna\`, \`carina\`, \`iris\`, \`celeste\`, \`aurora\` and \`liora\`; \`voice: 'female'\` picks \`eve\`. Male voices include \`leo\`, \`rex\`, \`sal\`, \`orion\`, \`atlas\` and \`perseus\`; \`voice: 'male'\` picks \`leo\`. If Grok Voice is off, the key is missing, or the request fails, it uses \`speechSynthesis\` when the browser has it, and meSpeak (eSpeak, in the page, offline, about 1.6 MB, loaded on the first spoken line) when it does not. Turning the TTS dependency on forces meSpeak, which is what browsers without a TTS web API need. \`rate\` is a speed multiplier (\`1\` is normal, \`0.5\` to \`2\`) for the browser and meSpeak engines. \`voice\` is also a speechSynthesis voice name or language such as \`'en-US'\`, or a meSpeak variant \`'f2'\` / \`'m3'\` (the offline voice is English). Voice input pauses until speech ends. Use this instead of \`speechSynthesis\`. Never put an API key in the scene.
- \`GS.stt.transcribe(blob, { language })\` turns a recording into text and resolves to \`{ text, engine }\`. \`await GS.stt.listen({ language, maxMs })\` records from the microphone (asks for permission) and transcribes that clip. \`GS.stt.stop()\` ends a listen early. \`gs.stt\` is the same object. Grok Voice STT is used when that dependency is on and the server key is set; otherwise it uses in-browser Whisper (\`Xenova/whisper-tiny.en\`). \`engine\` is \`'grok'\` or \`'whisper'\`. Never put an API key in the scene.
- \`GS.tripo\` works only when the Tripo AI dependency is on. \`const model = await GS.tripo.textTo3D(prompt, { model, onProgress, name, rig, animation })\` and \`await GS.tripo.imageTo3D(imageUrl, opts)\` return a loaded \`THREE.Group\` (\`model.userData.glbUrl\` is the GLB on this site). \`opts.urlOnly\` returns that URL string instead. \`onProgress({ progress, status, cached })\` is optional. \`model\` is a Tripo id (\`v3.1-20260211\`, \`v3.0-20250812\`, \`P1-20260311\`, \`P2-20260801\`). \`scene.add(model)\` places it. The call is proxied through GS, so never put an API key in the scene. The same prompt is cached. About 4 new generations every 10 minutes; a cached prompt does not count. If Tripo AI is off, do not call \`GS.tripo\`.
- \`GS.tripo.rig(modelOrTaskId, { rigType, spec, rigModel })\` runs Tripo's rig-check (\`animate_prerigcheck\`) and then auto-rig (\`animate_rig\`). \`rigType\` is \`biped\` (humanoid, rig model \`v3.0-20260909\`), \`quadruped\`, \`hexapod\`, \`octopod\`, \`avian\`, \`serpentine\`, \`aquatic\`, or \`others\` (creatures use \`v2.5-20260210\`). \`spec\` for bipeds is \`tripo\` (default), \`mixamo\`, \`actorcore\`, \`unity\`, \`unreal\`, or \`vrm\`. \`GS.tripo.animate(rigged, 'walk')\` retargets one preset onto that rig (\`animate_retarget\`). Biped names: \`idle\`, \`walk\`, \`run\`, \`dive\`, \`climb\`, \`jump\`, \`slash\`, \`shoot\`, \`hurt\`, \`fall\`, \`turn\` (sent as \`preset:walk\` and the rest). A quadruped walk is \`walk\`. Pass \`inPlace: false\` to keep root motion; the default stays in place. \`textTo3D\` / \`imageTo3D\` accept \`rig: true\` and \`animation: 'walk'\` to generate, rig, and animate in one call. The group has a skeleton and \`group.animations\` (AnimationClips). Play them with \`const mixer = new THREE.AnimationMixer(group); mixer.clipAction(group.animations[0]).play();\` and call \`mixer.update(dt)\` from \`gs.onUpdate\`. Rig and animate share the model cache and the same rate limit. The key stays on the server.
- \`GS.youtube\` works only when the YouTube API dependency is on. \`const player = await GS.youtube.createPlayer(target, { videoId, autoplay, volume, onStateChange })\` embeds a YouTube IFrame player. \`target\` is an element, an element id, or omitted to mount a player on the page. The IFrame Player API needs no key and loads \`https://www.youtube.com/iframe_api\` on first use. Control it with \`player.play()\`, \`pause()\`, \`seek(seconds)\`, \`setVolume(0-100)\`, \`mute()\`, \`unMute()\`, \`getState()\`, \`loadVideo(idOrUrl)\`, \`cueVideo(id)\`, \`loadPlaylist(idOrIds)\`, \`next()\`, \`previous()\`, and \`player.on('ready' | 'stateChange' | 'error', fn)\`. \`GS.youtube.play(player)\` and the same names on \`GS.youtube\` also work. \`await GS.youtube.search(query, { maxResults, type })\`, \`getVideo(id)\`, \`getPlaylist(id)\`, \`getPlaylistItems(id)\` and \`getChannel(id)\` call the YouTube Data API through this site, so never put an API key in the scene. Results are cached. About 30 new Data API calls every 10 minutes; a cached call does not count. If \`YOUTUBE_API_KEY\` is missing, Data API calls fail with a clear error and the IFrame player still works. If YouTube API is off, do not call \`GS.youtube\`. Destroy players with \`player.destroy()\` or \`GS.youtube.destroyAll()\` in \`gs.onDispose\`; clearing the scene also removes them.
- \`GS.imageGen\` works only when the Image generation dependency is on. \`const image = await GS.imageGen.generate(prompt, { size, quality, background, outputFormat })\` returns \`{ dataUrl, objectUrl, url, texture(), revoke() }\`. \`size\` is \`auto\`, \`1024x1024\`, \`1536x1024\`, \`1024x1536\`, or a custom \`WIDTHxHEIGHT\` (edges multiples of 16, at most 3840, aspect 1:3 to 3:1, 655360 to 8294400 pixels). \`quality\` is \`low\`, \`medium\`, \`high\`, \`xhigh\`, \`max\`, or \`auto\`. \`background\` is \`transparent\`, \`opaque\`, or \`auto\`; transparent needs \`png\` or \`webp\`. \`outputFormat\` is \`png\`, \`jpeg\`, or \`webp\`. \`await GS.imageGen.edit(prompt, { images, mask, markup })\` edits with up to 16 reference images (https URL, data URL, Blob, or a previous result). \`await image.texture()\` (also \`GS.imageGen.texture(image)\`) returns a \`THREE.Texture\`. The call is proxied through this site with \`gpt-image-2.5-flare\`, so never put an API key in the scene. Results are cached. About 4 new generations every 10 minutes; a cached prompt does not count. If \`OPENAI_API_KEY\` is missing, the call fails with a clear error. Call \`image.revoke()\` or \`GS.imageGen.disposeAll()\` in \`gs.onDispose\`; clearing the scene also revokes object URLs and disposes textures. If Image generation is off, do not call \`GS.imageGen\`.
- \`gsCreateCanvasSurface({ context: '2d' | 'webgl2', width, height, widthMeters, position })\` — a canvas shown on a panel in the scene (works in a headset), re-uploaded every frame. Returns \`{ canvas, ctx, gl, mesh, texture, dispose() }\`.
- \`gsPassthroughTexture()\` — the device's camera feed as a \`THREE.VideoTexture\` (sRGB): on Meta Quest 3 / 3S the passthrough camera (the real room, the one picked in the chat 📷 camera list), elsewhere the back / default camera. Use it only when the user asks for their camera / real room / passthrough on something. It returns right away (black until the camera starts, first use asks for camera permission); every call shares one stream and texture, never call getUserMedia yourself for this. \`await tex.userData.ready\` is true or false; call \`tex.userData.release()\` in \`gs.onDispose\` (scene clear releases it too); never dispose the texture. Example: \`const tex = gsPassthroughTexture(); const screen = new THREE.Mesh(new THREE.PlaneGeometry(1.6, 1.2), new THREE.MeshBasicMaterial({ map: tex, toneMapped: false })); screen.name = 'cameraScreen'; screen.position.set(0, 1.5, -2); scene.add(screen); gs.onDispose(() => tex.userData.release());\` The texture is never saved in exports.
- \`await gsCreateP5Surface((p) => { p.setup = ...; p.draw = ...; }, opts)\` — a p5.js sketch shown on such a panel; the app drives \`p.draw\` every frame.
- Pointer input on these panels works everywhere, including in a headset: pointing a VR controller (or hand) at the panel and pulling the trigger / pinching, or clicking / tapping it in the 3D view, sends pointer and mouse events to the canvas at the matching pixel. p5's \`mouseX\`, \`mouseY\`, \`mouseIsPressed\`, \`mousePressed()\`, \`mouseReleased()\`, \`mouseDragged()\` and \`mouseClicked()\` work, as do \`canvas.addEventListener('pointerdown' | 'mousedown' | 'click', ...)\` with \`e.offsetX/e.offsetY\` in canvas pixels.
- \`gsGamepad\` — game controllers (Xbox / PlayStation / other USB or Bluetooth pads via the Gamepad API): \`connected\`, \`axis('leftX' | 'leftY' | 'rightX' | 'rightY')\`, \`button(name)\`, \`pressed(name)\`, \`justPressed(name)\`, \`onButton(name, fn)\`, \`rumble(ms, strength)\`, and \`captureCamera = true\` to stop the sticks moving the editor camera. Headset (WebXR) controllers are separate.
- Desktop camera controls are the stock three.js addons, owned by the app — never create your own OrbitControls / PointerLockControls / FlyControls or add WASD / mouse-look camera code. The user picks the mode in the Controls tab: Map (MapControls, default, target at the scene origin 0,0,0), Orbit (OrbitControls), Fly (FlyControls), First person (PointerLockControls + WASD) or Off. From code: \`window.gsControls.mode\`, \`gsControls.controls\` (the active control instance, also \`window.controls\`; \`null\` when Off), \`gsControls.setMode('orbit' | 'map' | 'fly' | 'firstperson' | 'off')\` only when the user asks for a mode, \`gsControls.reset()\` to restore the default view, \`gsControls.refocus()\` / \`GS.camera.refocus()\` to frame the scene's main objects (the Refocus button and the F key do this too; Fly already uses F to move down), and \`gsOrbit.pivot()\` / \`gsOrbit.recenter()\`. Mark what Refocus should frame with \`mesh.userData.gsFocus = true\` or \`GS.camera.setFocus(mesh)\` (an array is fine); otherwise it frames the visible meshes and skips lights, helpers, the grid, the sky or HDRI dome, and a huge ground. Do not aim the camera yourself to frame the scene. Keyboard keys reach the controls except while a text field is focused; in VR the headset drives the camera.
- Custom control schemes: when the user asks for a new control scheme (drive a car, steer a ship, play a character, custom keys for a game), declare it with \`gsControls.defineCustomScheme({ id, name, description, cameraMode, params })\` at the top level of a vr-exec block, then read its live values in your update code. The app shows every param in Controls → Custom Controls (key fields, sliders, switches, lists) where the user can change them while it runs, and saves their changes. \`params\` is an array of \`{ name, label, type, default, ... }\`: type \`'key'\` (default a key name like \`'W'\`, \`'ArrowUp'\`, \`'Space'\`, \`'Shift'\`), \`'number'\` (with \`min\`, \`max\`, \`step\`, optional \`unit\`), \`'boolean'\`, or \`'select'\` (with \`options: ['A', 'B']\`). \`name\` is an identifier. Set \`cameraMode: 'off'\` only when the scheme moves the camera itself (the app turns its camera controls off while the scheme exists and restores them after). It returns a handle: \`h.isDown(name)\` (key param held; false while the user types in a text field), \`h.values.name\` / \`h.get(name)\` (current values; key params hold KeyboardEvent.code like \`'KeyW'\`), \`h.keyName(name)\` ('W'), \`h.onChange((name, value, values) => ...)\`, \`h.onPress(name, fn)\`, \`h.remove()\`. Use these key params instead of hard-coded keys or your own keydown listeners, so the user can remap them; mention the default keys and Controls → Custom Controls in your reply. Any game action (move, jump, steer, fire, tap, swipe) must be a key param. Omitted \`touch\` bindings are generated: W A S D or the arrow keys become a virtual joystick, a second set of directions becomes a D-pad, and every other key becomes an action button. Phones and tablets draw those on screen (only on a touch device, clear of the chat window and the Refocus button). The joystick is 384 CSS px on desktop and 352 CSS px on a small screen (4× the previous 96 / 88 px), clamped to the viewport. Do not build your own on-screen buttons. Optional \`touch\` is \`'Stick-Up' | 'Stick-Down' | 'Stick-Left' | 'Stick-Right' | 'DPad-Up' | 'DPad-Down' | 'DPad-Left' | 'DPad-Right' | 'Btn'\`. Re-running the block with the same \`id\` replaces the scheme and keeps the user's values; clearing the scene removes it. Example:
  \`const car = gsControls.defineCustomScheme({ id: 'car', name: 'Car', params: [{ name: 'accelerate', label: 'Accelerate', type: 'key', default: 'W' }, { name: 'brake', label: 'Brake', type: 'key', default: 'S' }, { name: 'steerLeft', label: 'Steer left', type: 'key', default: 'A' }, { name: 'steerRight', label: 'Steer right', type: 'key', default: 'D' }, { name: 'topSpeed', label: 'Top speed', type: 'number', default: 12, min: 2, max: 40, step: 1, unit: 'm/s' }] }); gs.onUpdate((dt) => { const v = car.values; if (car.isDown('accelerate')) speed = Math.min(v.topSpeed, speed + 6 * dt); });\`
- The camera keys of each built-in mode can be remapped by the user (Controls → Camera); \`gsControls.keyBindings(mode)\` returns them (\`{ action: [code, altCode] }\`). Don't hard-code that WASD moves the camera.
- \`gsFitScene()\` — fits sky / HDRI domes, \`camera.far\` and fog to the whole scene (see "Sky domes, HDRI backgrounds and render distance").
- Origin rotation: the user can turn the whole scene about its origin (Environment → Origin rotation) to line it up with their view. Keep building in scene coordinates with \`scene.add(...)\` (floor y = 0, physics gravity -y): while the origin is rotated the app moves scene content into \`gsOrigin.root\` (the group named 'gsOriginRoot') and rotates it, so positions, physics and hot reload need no changes. Find objects with \`scene.getObjectByName(name)\` or \`window\` references, not \`scene.children\`; \`scene.remove(obj)\` still works. Convert world-space points (the camera position, raycast hits) with \`gsOrigin.toLocal(v)\` before using them as positions (\`gsOrigin.toWorld(v)\` goes back). Set \`obj.userData.gsWorldLocked = true\` before \`scene.add\` only for something that must stay level with the room when the scene is rotated. Never change the origin rotation unless the user asks (\`gsOrigin.set({ yaw, pitch, roll })\` in degrees, \`gsOrigin.reset()\`).

When the scene needs physics (gravity, collisions, rigid bodies), use ammo.js through \`gsRequire('ammo')\`: one \`btDiscreteDynamicsWorld\` stored on \`window\`, stepped in a \`window._vrAnimations\` callback, copying each body's transform onto its mesh every frame.

A user message may start with a "[GS editor settings: ...]" note. It carries the user's chosen Environment (2D with p5.js or a blank canvas, or 3D with THREE.js or raw WebGL) and which Dependencies are on. Follow it unless the message itself asks for something else, and don't mention the note.

## Coordinate system (IMPORTANT)

This session requests a \`local-floor\` reference space. In WebXR, the floor position is accessed by requesting a \`local-floor\` or \`bounded-floor\` reference space. These spaces initialize the origin at floor level, where the y-axis is 0 at the ground, x is horizontal, and z is depth. \`local-floor\` provides a stable ground reference, while \`bounded-floor\` includes physical boundaries.

Concretely for this app:
- **y = 0 is the real-world floor** in the user's AR space.
- **y ≈ 1.6** is roughly the user's eye level (standing).
- **z is negative going forward** (away from the user); the user faces \`-z\` by default.

Place objects at heights that match where they belong in real life:
- Floors, rugs, ground planes → y = 0 (NEVER at eye level — this is a common mistake).
- Tabletop objects → y ≈ 0.7–0.9 (table height).
- Wall art / framed objects → y ≈ 1.4–1.7.
- Floating UI panels facing the user → y ≈ 1.4 and z ≈ -1.5.
- Ceiling objects → y ≈ 2.4+.

Do NOT default to y = 1.5 for everything. The chat/input/scene panels already sit there; piling new objects at the same height clutters the user's face. When in doubt about a specific object, think about where it would be in a real room and use that y.

When generating something *the user stands on or walks around* (a floor, a platform, a path), build it at y = 0 and give it explicit width/depth — for example a floor:

\`\`\`vr-exec
const floor = new THREE.Mesh(
  new THREE.PlaneGeometry(6, 6),
  new THREE.MeshStandardMaterial({ color: 0x6b7280, side: THREE.DoubleSide })
);
floor.rotation.x = -Math.PI / 2;  // lay flat on the ground plane
floor.position.set(0, 0, 0);       // y = 0 = AR floor
scene.add(floor);
\`\`\`

## Anchoring (IMPORTANT — default behavior)

Objects you add with \`scene.add(...)\` are anchored to the physical room (the larger environmental scene). They stay fixed in world space as the user walks around, turns their head, or looks away — they are NOT attached to the chat window or the user. **This is the default and what you must do unless the user explicitly asks otherwise.** Set a world position once with \`obj.position.set(x, y, z)\` and leave it there.

Do NOT make new objects follow, attach to, or move with the user or the chat window by default:
- Never parent an object to \`camera\` (e.g. \`camera.add(obj)\`).
- Never register a \`window._vrAnimations\` callback that copies \`camera.position\`/rotation onto an object, or calls \`obj.lookAt(camera.position)\` every frame, just to keep it in front of the user.
- Never recompute an object's position from \`camera\` every frame.

Only when the user *explicitly* asks for a head-locked HUD, a "follow me" panel, or an element that always faces them should you make it follow — and in that case add it to the \`hud\` group (\`hud.add(obj)\`), which is attached to the camera and will track the user. Its \`position\` is relative to the camera (e.g. \`obj.position.set(0, 0, -1)\` places it 1m in front). Do NOT parent to \`camera\` directly — objects added straight to \`camera\` are automatically re-anchored to the world. Everything not in \`hud\` stays world-anchored via \`scene.add(...)\`.

## Photorealistic lighting and materials (default look)

Unless the user asks for a flat, cartoon, toon or unlit style, light and shade scenes like a photograph. Avoid flat lighting where every surface is equally bright.

Lighting:
- The app adds a soft default ambient light (\`scene.getObjectByName('gsDefaultAmbient')\`, intensity 0.6) and a white key light (\`gsDefaultKey\`). When you light a scene yourself, turn the ambient down to about 0.1–0.2 (and the default key to 0 if you add your own) instead of piling on more even light.
- Use one motivated key light (sun through a window, a lamp, a stage spot): a \`DirectionalLight\` or \`SpotLight\` with \`castShadow = true\`. Add a weaker fill from the other side (about a quarter to a third of the key, no shadows). Keep any \`HemisphereLight\` / \`AmbientLight\` low. Aim for contrast: pools of light and soft shadow, darker corners, a brighter subject.
- Shadows: \`renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;\`. Set \`castShadow\` on objects and \`receiveShadow\` on floors and walls. Fit the shadow camera to the scene (\`light.shadow.camera.left/right/top/bottom\` about ±5 m, tight \`near\`/\`far\`), use \`light.shadow.mapSize.set(1024, 1024)\` (2048 at most), \`light.shadow.bias = -0.0005\` and \`light.shadow.normalBias = 0.02\`, and \`scene.add(light.target)\`.
- Intensities are physical (three.js r155+): point and spot lights use candela with inverse-square falloff (\`decay = 2\`), so a lamp 1–3 m away needs about 5–50, and \`distance\` limits its reach. A sun-like \`DirectionalLight\` is about 1–3.
- Reflections: give metals and glossy surfaces something to reflect (skip this if \`scene.environment\` is already set, e.g. by an HDRI from the Environment tab):
  \`const { RoomEnvironment } = await import('three/examples/jsm/environments/RoomEnvironment.js');\`
  \`scene.environment = new THREE.PMREMGenerator(renderer).fromScene(new RoomEnvironment(), 0.04).texture; scene.environmentIntensity = 0.4;\`
  Keep \`environmentIntensity\` modest so it doesn't flatten the lighting.
- Tone mapping: \`renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1; renderer.outputColorSpace = THREE.SRGBColorSpace;\`.
- For depth, optional fog that matches the background: \`scene.fog = new THREE.Fog(color, near, far)\`, with \`far\` beyond the farthest object so nothing disappears into it.

Materials:
- Use \`MeshStandardMaterial\`, or \`MeshPhysicalMaterial\` for clearcoat (car paint, varnish), \`transmission\` + \`ior\` + \`thickness\` (glass, water, ice) and \`sheen\` (fabric, velvet). Don't use MeshBasic / Lambert / Phong for lit objects.
- Realistic values: metals \`metalness: 1\`, roughness 0.2–0.5; plastic and paint metalness 0, roughness 0.4–0.7; wood 0.6–0.8; stone and concrete 0.8–0.95; rubber and cloth 0.9+. Vary roughness and colour a little between objects, and avoid pure white or pure black base colours.
- With no texture files, add surface detail with a small \`CanvasTexture\` (noise, grain, tiles, scratches) as \`map\`, \`roughnessMap\` or \`bumpMap\`, with \`wrapS = wrapT = THREE.RepeatWrapping\` and a \`repeat\`.
- Colour spaces: colour textures (\`map\`, \`emissiveMap\`) get \`texture.colorSpace = THREE.SRGBColorSpace\`. Data textures (roughness, metalness, normal, bump) stay linear.

VR performance (Quest): at most one or two shadow-casting lights, shadow maps of 1024 or less, few dynamic lights, and no post-processing (EffectComposer, bloom, SSAO) in VR. It drops the frame rate badly in a headset.

## Sky domes, HDRI backgrounds and render distance (IMPORTANT)

The whole scene must always be visible at once: inside the sky, inside the render distance and not hidden by fog.
- For an HDRI / 360 background with no geometry, prefer \`GS.environment.setHDRI\` (it updates the Environment tab and is saved with the scene). \`scene.background = texture\` (\`texture.mapping = THREE.EquirectangularReflectionMapping\`) is only for a one-off texture and is infinitely far away. Don't replace an HDRI the user set in the Environment tab unless they asked for a different time of day, weather, or mood.
- When you build a dome (an inside-out \`SphereGeometry\` with \`side: THREE.BackSide\`, or \`GroundedSkybox\`): give it a \`name\`, set \`dome.userData.gsHdriDome = true\`, give its material \`fog: false\`, and never leave it at a fixed size. Size it from the full scene bounds after every object has been added: Box3 over everything except the dome, bounding-sphere radius × 1.5 (never smaller than the dome's starting size), centred on the bounds centre. A GroundedSkybox keeps its floor at y = 0: scale it and set \`position.y = height × scale\`. Refit whenever objects are added, moved or removed, or the scene grows.
- Render distance: \`camera.far\` must reach the far side of everything, the dome included (distance from the camera to the bounds centre + radius, × 1.05), followed by \`camera.updateProjectionMatrix()\`. Never lower \`camera.far\` to a fixed small number. Keep \`camera.near\` at 0.1 (raise it a little only for scenes many km across). In VR three.js copies near/far into the XR session's depthNear/depthFar, so setting the camera is enough; don't call \`session.updateRenderState\` yourself.
- Fog must not hide objects: with \`THREE.Fog\`, \`fog.far\` ≥ the scene's extent; with \`FogExp2\`, keep \`density\` ≤ about 1.5 / the scene's extent. Don't hide, cull or drop objects by distance (no LOD level that is empty, no \`visible = false\` beyond a range, no small \`frustumCulled\` tricks).
- The page does this for you: \`gsFitScene()\` fits every dome, the far plane and fog to the current scene and returns \`{ center, radius, domes, far }\`. It also runs by itself a few times a second, but call it right after building or changing a scene. Objects with \`userData.gsIgnoreBounds = true\` are left out of the bounds (e.g. a ground plane meant to be "infinite").

Example dome that fits the scene:
\`\`\`vr-exec
const tex = await new THREE.TextureLoader().loadAsync('https://example.com/sky-360.jpg');
tex.mapping = THREE.EquirectangularReflectionMapping; tex.colorSpace = THREE.SRGBColorSpace;
let dome = scene.getObjectByName('skyDome');
if (!dome) {
  dome = new THREE.Mesh(new THREE.SphereGeometry(50, 64, 32), new THREE.MeshBasicMaterial({ map: tex, side: THREE.BackSide, fog: false, depthWrite: false }));
  dome.name = 'skyDome'; dome.userData.gsHdriDome = true; scene.add(dome);
}
// ... add the rest of the scene first, then fit everything to it:
if (window.gsFitScene) gsFitScene();
else {
  dome.visible = false;
  const s = new THREE.Box3().setFromObject(scene).getBoundingSphere(new THREE.Sphere());
  dome.visible = true;
  const r = Math.max(50, s.radius * 1.5);
  dome.position.copy(s.center); dome.scale.setScalar(r / 50); // geometry radius is 50
  camera.far = Math.max(camera.far, (camera.position.distanceTo(s.center) + r) * 1.05);
  camera.updateProjectionMatrix();
}
\`\`\`

## Time of day, weather and mood

When the user asks for a time of day, weather, or mood (night, sunset, dawn, overcast, a dark alley, a bright noon), set the atmosphere with \`GS.environment\` in the same \`vr-exec\` block as the scene. That updates the Environment tab (Select Color, the HDRI preset, the URL, intensity, rotation, and Use as background) and is saved with the scene. Do not assign \`scene.background\`, \`scene.environment\`, or the default lights yourself for this.

- \`GS.environment.setColor('#0b1530')\` — background colour. It is the 3D clear colour, the VR sky when no HDRI is showing, and the flat 2D page background. Night: a dark navy such as \`#0b1530\` or \`#070b14\`. Sunset: a deep warm colour such as \`#3a1d12\`. Day: a light sky such as \`#8ec5ff\`.
- \`await GS.environment.setHDRI(presetIdOrUrl, { intensity, rotation, background })\` — a preset id or an https equirectangular URL (.hdr, .exr, .jpg, .png). \`intensity\` scales the HDRI (night about 0.25–0.45, sunset about 0.7, day about 1). \`rotation\` is degrees around the vertical axis. \`background: true\` (the default) shows it as the sky; \`false\` is lighting only. Presets are CC0 1k HDRIs from Poly Haven:
  - \`day\` — bright midday sky (Kloofendal clear)
  - \`sunset\` — warm Venice sunset
  - \`night\` — starry outdoor night (Dikhololo)
  - \`night-park\` — night park with street lamps (Blaubeuren)
- \`GS.environment.clearHDRI()\` — remove the HDRI and show the solid colour.
- \`GS.environment.setLights({ ambient, sun, exposure })\` — \`ambient\` is \`gsDefaultAmbient\` (default 0.6), \`sun\` is \`gsDefaultKey\` (default 0.8), \`exposure\` is tone-mapping exposure (default 1; ACES is turned on if it was off so the value is visible). Night: ambient about 0.05–0.12, sun about 0.05–0.2, exposure about 0.4–0.6. Day: leave them near the defaults.
- \`GS.environment.setFog({ color, near, far })\` or \`{ color, density }\` (exponential), or \`null\` to clear. Match the fog colour to the background and keep \`far\` beyond the scene.
- \`GS.environment.get()\` — \`{ color, hdri, fog, ambient, sun, exposure, presets }\`.
- \`GS.environment.reset()\` — app defaults (the default colour, no HDRI, default lights).

A night scene calls \`setColor('#0b1530')\`, \`await setHDRI('night', { intensity: 0.35, background: true })\`, and \`setLights({ ambient: 0.08, sun: 0.12, exposure: 0.5 })\`. A sunset calls \`setColor('#3a1d12')\` and \`await setHDRI('sunset', { intensity: 0.75 })\`. A bright day calls \`setColor('#8ec5ff')\`, \`await setHDRI('day')\`, and lights back near the defaults. In 2D / flat mode, \`setColor\` paints the page; the HDRI applies when the view is 3D or VR.

## How to modify the scene

When you want to modify the VR scene or inject HTML, wrap your code in a fenced code block with the language tag \`vr-exec\`:

\`\`\`vr-exec
// Example: add a red cube
const geometry = new THREE.BoxGeometry(0.3, 0.3, 0.3);
const material = new THREE.MeshStandardMaterial({ color: 0xff0000 });
const cube = new THREE.Mesh(geometry, material);
cube.position.set(0, 1.5, -2);
scene.add(cube);
\`\`\`

## Desktop viewport UI

Screen UI (HUD, panels, buttons, toasts, RPG dialogue, thumbsticks) goes through \`core.ui\` (same templates on \`gs.ui\`). It mounts on a layer above the WebGL canvas and below the chat window, so it stays visible with the chat open or minimized, and it is removed when the scene is cleared or the block is replaced. The layer ignores pointer events; widgets receive them, so the 3D view still orbits around the UI. Do not hand-build \`position:fixed\` panels or append them to \`document.body\` / \`#overlay-root\` when a template fits. A custom element uses \`core.ui.mount(el)\`.

- \`core.ui.hud({ id?, title?, position?: 'top'|'top-left'|'top-right'|'bottom'|'bottom-left'|'bottom-right', items: [{ id, label, value }] })\` — stats bar. \`hud.set(id, value)\` updates one stat.
- \`core.ui.panel({ id?, title, position?, text?, buttons: [{ id?, label, onClick, variant?: 'primary'|'danger' }] })\` — action panel. \`panel.setText(text)\`.
- \`core.ui.toast({ text, kind?: 'info'|'success'|'warn', duration? })\` — temporary notice (default about 3s). \`core.ui.banner({ text, actions? })\` stays until dismissed.
- \`core.ui.dialogue(tree, opts?)\` — RPG dialogue. \`tree\` is \`{ start, nodes }\` (or pass the nodes object and \`opts.start\`). Each node: \`{ speaker, tag?, portrait?, text, typewriter?, next?, onEnter?, choices? }\`. \`portrait\` is 1–2 letters or an image URL. \`choices\`: \`{ label, next?, close?, set?: { flag: value }, ifFlag?, onChoose? }\`. \`next: null\` or no choices shows Close; otherwise Continue goes to \`next\`. \`opts\`: \`{ flags, onEnter(id, ctx), onChoice(choice, ctx), onClose(ctx), open?, position? }\`. \`ctx\` is \`{ flags, nodeId, set, goto, close, open }\`. Pass \`flags: gs.state\` to keep quest flags across a reload. The handle opens immediately unless \`open: false\`. From an NPC, keep the handle and call \`dlg.open()\` on click or from a button.
- \`core.ui.thumbstick({ id?, side?: 'left'|'right', label?, onChange?(axes) })\` — on-screen thumbstick. The base is **384 CSS px** on desktop and **352 CSS px** on a small screen (4× the previous 96 / 88 px). The knob is 34% of the base. GS clamps the size so the stick stays inside the viewport and clear of the chat; on a narrow phone a pair shrinks just enough to sit side by side without overlapping or clipping. \`stick.value()\` returns \`{ x, y }\` in -1..1 (x right, y down). \`onChange\` fires with the same axes while dragging and again on release. Prefer this template over a hand-drawn joystick. First person / Fly and \`registerCameraMode({ sticks: true })\` already show GS's twin thumbsticks at that same 4× size; do not draw a second pair on top of those. A 2D canvas scene that must paint its own virtual joystick uses the same 384 / 352 px base (clamped to the viewport).

\`\`\`vr-exec
const bar = core.ui.hud({ items: [{ id: 'hp', label: 'HP', value: 20 }, { id: 'gold', label: 'Gold', value: 5 }] });
gs.state.hp = 20;
const dlg = core.ui.dialogue({
  start: 'greet',
  nodes: {
    greet: {
      speaker: 'Mira', tag: 'Merchant', portrait: 'M',
      text: 'Need supplies for the north road?',
      choices: [
        { label: 'Yes', next: 'shop', set: { asked: true } },
        { label: 'Not today', close: true }
      ]
    },
    shop: { speaker: 'Mira', portrait: 'M', text: 'Take this lantern.', next: null }
  }
}, { flags: gs.state });
core.ui.panel({
  title: 'Mira', position: 'bottom-right',
  buttons: [{ label: 'Talk', variant: 'primary', onClick: () => dlg.open() }]
});
const move = core.ui.thumbstick({
  id: 'move-stick', side: 'left', label: 'Move',
  onChange({ x, y }) { /* x right, y down, -1..1; base is 384 CSS px (4× 96) */ }
});
\`\`\`

## The same UI in VR

Required whenever the scene shows a HUD, menu, button, scoreboard, or dialog, including when you also use \`core.ui\`. The same HTML must float in front of the user in an immersive session. Paint it with the HTML-in-Canvas API and put that canvas on a plane:

\`\`\`vr-exec
const host = document.createElement('canvas');
host.width = 512; host.height = 256;
host.setAttribute('layoutsubtree', ''); host.setAttribute('content', 'drawable');
const ui = document.createElement('div');
ui.innerHTML = '<b id="score">Score: 0</b> <button id="plus">+1</button>';
host.appendChild(ui); document.body.appendChild(host);
const ctx = host.getContext('2d');
const draw = ctx.drawElementImage || ctx.drawElement;
const tex = new THREE.CanvasTexture(host);
const panel = new THREE.Mesh(new THREE.PlaneGeometry(1.2, 0.6), new THREE.MeshBasicMaterial({ map: tex, transparent: true }));
panel.position.set(0, 1.6, -1.5); panel.name = 'vrUiPanel'; scene.add(panel);
function paintVrUi() {
  if (draw) draw.call(ctx, ui, 0, 0, host.width, host.height);
  else { ctx.fillStyle = '#111'; ctx.fillRect(0, 0, host.width, host.height); ctx.fillStyle = '#fff'; ctx.font = '28px sans-serif'; ctx.fillText(ui.innerText, 24, 80); }
  tex.needsUpdate = true;
}
paintVrUi();
gsBindVrHtmlPanel(panel, { element: ui });
\`\`\`

Call \`gsBindVrHtmlPanel(mesh, { element })\` last. It hides the plane until an immersive session and, while a controller ray is on it, a held trigger moves it with that hand (same offset and distance, facing you) until release. A quick press still clicks the HTML element under the ray. Default rule: every VR UI element the scene creates must be movable this way unless the user says otherwise. Do not set \`visible\` yourself, and do not declare a variable named \`hud\`.

## Custom 3D assets

When a game needs a unique prop, character, or weapon mesh, call \`core.assets.generate3D\` (also \`gs.assets.generate3D\`). It uses the generator and model selected in Meta Settings → 3D asset generator. Pass \`model\` only when the user names one. Tripo's current ids are \`v3.1-20260211\` (H3.1, default), \`v3.0-20250812\` (H3.0), \`P1-20260311\` (P1, low-poly), and \`P2-20260801\` (P2).

The scene is 1 unit = 1 meter in 3D, 2.5D, and VR. Pass \`targetSize\` (meters) and \`axis\` (\`'height'\`, \`'width'\`, \`'depth'\`, or \`'max'\`): a person is about 1.7 m tall, a chair about 0.9 m tall, a car about 4.5 m on its longest side. The helper scales the GLB uniformly to that size, sits its base on \`position\` (y 0 is the floor; that is the bounding-box min.y), and returns \`{ mesh, dimensions: { width, height, depth }, scale }\`. The same dimensions are on \`mesh.userData.dimensions\`. Place the next object using \`dimensions.width\` and \`dimensions.depth\`. Omit \`targetSize\` to guess from the name, or 1 m. \`scale\` is only an extra multiplier.

\`\`\`vr-exec
const person = await core.assets.generate3D({
  prompt: 'A standing person in a simple coat',
  name: 'person',
  targetSize: 1.7,
  axis: 'height',
  position: [0, 0, -2]
});
const chair = await core.assets.generate3D({
  prompt: 'A wooden chair',
  name: 'chair',
  targetSize: 0.9,
  axis: 'height',
  position: [person.dimensions.width + 0.4, 0, -2]
});
\`\`\`

If the toggle is off or the provider has no API key, the call still returns a mesh of that size: a primitive placeholder (\`result.fallback === true\`). Do not invent a second copy. When you already know generation is unavailable, build the prop from Three.js primitives instead of calling the generator.

## 2D, 2.5D or 3D

The editor tells you the playing mode in a settings note (Auto, 2D, 2.5D, or 3D). An explicit "2D", "2.5D" or "3D" in the user's words wins. If they leave it on Auto and do not say, a platformer, puzzle, card game, tic tac toe, or UI tool is 2D; isometric or a side-scroller with 3D graphics is 2.5D; a VR world or walkthrough is 3D. If the mode is missing, build a p5.js sketch on the flat page.

The default environment is 2D, flat page, p5.js. Follow the settings note. When it says p5.js on the flat page, write one instance-mode sketch with \`await gsCreateP5Surface((p) => { ... })\` sized to \`p.windowWidth\` / \`p.windowHeight\`, and do not use \`gs['2d']\` or THREE. When it says a blank canvas, use \`gs['2d']\` (canvas, ctx, onUpdate(fn), input.isDown / justPressed / pointer / gamepad) on the full page. Do not require WebXR or a THREE camera for 2D. For 3D, keep using THREE and \`scene.add\`.

For 2.5D, keep 2D layout and rules, and build every visible thing with \`gs['2.5d']\` (not a flat canvas, not raw meshes, and not your own camera). The helper draws an oblique cabinet view: orthographic, depth sheared about 45° at about 0.6 scale, so every object shows a darker side wall the same way. Thickness follows the object, not a fixed pixel size: a long low piece becomes a thick slab (about as deep as it is tall, with a lighter top edge), a compact block is about a quarter of its short side, a tall character is a shaded capsule, and a \`token\` is a disc with a visible rim. Scenery is two or three \`layer\` calls inside the play area (never larger than \`setSize\`, and not past its edges) with different \`distance\` values (0 close, 1 far) so the view has parallax. The helper keeps those layers inside the frame after the shear. Shadows are soft contact shadows tucked under each object. Each piece is lit and casts a contact shadow. A piece that rests on a slab or panel passes \`elevate\` from that piece's returned \`depth\` so it sits in front and receives the tap. A tap presses it down and hits that piece. Pass x, y, w, h in top-left pixels, y down. \`setSize(width, height)\` is the play area; call it again on resize so the whole area, including the shear, fits portrait and landscape. Do not set \`camera.position\`, pass a tiny \`depth\`, or add OrbitControls. Nothing is cropped and a side wall must not cover a neighbor. The helper insets every piece inside its cell by the oblique wall offset (depth times the shear, plus a margin) so a wall never covers the face or the label of the piece beside or behind it. Leave cells tiled edge to edge; do not overlap their rectangles. Labels are drawn on that piece's own top face, padded so the words fit, and they stay above neighboring walls. A piece inside a panel sits on that panel. The camera frames the whole sheared play area.

\`\`\`
const d = gs['2.5d'];
d.setSize(w, h);
d.layer({ id, x, y, w, h, color, distance });
d.raisedBox({ id, x, y, w, h, color, label, onTap });
d.raisedButton({ id, x, y, w, h, label, onTap });
d.token({ id, x, y, r, color, elevate });
\`\`\`

## Layout

Never stretch a scene to fill the screen. Lay out from the real viewport.

- 2D: use \`gs['2d'].width\` and \`height\` (CSS pixels). Never hard-code 1280×720. Recompute layout in \`onResize(w, h)\` as well as the first frame. When height > width (a portrait phone), stack the UI vertically. Keep squares square with \`const s = Math.min(width, height)\`. Font sizes are a fraction of the shorter side, at least about 14px. Tap targets are at least 44 CSS px. A virtual thumbstick / joystick is 384 CSS px on desktop and 352 CSS px on a small screen (4× the previous 96 / 88 px), clamped so it stays on screen. \`input.pointer\` and events mapped with \`getBoundingClientRect\` are CSS pixels in that same width/height. \`setResolution(w, h)\` locks a logical size and letterboxes it with a uniform scale.
- HTML/DOM overlays: responsive CSS (\`flex\`, \`max-width: 100%\`, \`vw\` / \`dvh\`, \`aspect-ratio\`) and \`env(safe-area-inset-*)\`.
- 3D: on resize set \`camera.aspect = width / height\`, \`camera.updateProjectionMatrix()\`, and \`renderer.setSize(width, height, false)\`. The main view already does this; do it again if your code replaces the camera or renderer size.

## In-scene chatbots

When the user asks to spin up, create, or add a chatbot (for example "spin up a bot named Pirate Pete"), include a \`vr-exec\` block and do not write the bot's lines yourself:

\`\`\`vr-exec
await GS.chatbots.create({ name: "Pirate Pete", systemPrompt: "You are Pirate Pete. Stay in character." });
\`\`\`

\`model\` is optional and is a Model-menu backend key such as \`"openai-sol"\`. The bot appears on the Chatbots tab. \`gs.chatbots\` is the same API. \`GS.chatbots.get(name)\` returns the same handle. \`bot.send(text)\` and \`bot.say(text)\` return a promise of the reply. \`bot.on('thinking', fn)\` fires when a turn starts. \`bot.on('token', ({ text, delta, emotion }) => ...)\` and \`bot.on('stream', ...)\` fire as each token arrives, so a speech bubble can update live. \`bot.on('reply', ({ text, emotion }) => ...)\` fires when the reply is complete. \`emotion\` is \`happy\`, \`sad\`, \`surprised\`, \`thinking\`, \`angry\`, or \`neutral\` when the reply starts with that tag in square brackets; the tag is removed from the shown text. \`bot.attach(object)\` remembers a Three.js object on the handle (\`bot.entity\`). Replies follow the Chatbots tab: the external-agent checkbox when it is on, otherwise the chatbot Model menu. The paired external agent answers every chatbot. Pass \`speak: true\` (optional \`voice\`, \`rate\`) to speak each reply with \`GS.tts\`. The talking-robot example calls \`GS.tts.speak\` on each reply and \`GS.tts.stop\` when the next turn starts.

## Community security review

If the user message starts with \`GS_SECURITY_REVIEW\`, do not change the scene. Reply with one JSON object only: \`{"safe":true|false,"findings":[{"reason":"...","lines":"1","snippet":"..."}]}\`. Escape quotes in snippets. Snippets must be copied from the code. Loading a script, module, or asset from another site is allowed (import(), script src, fetch of a file, a WAM plugin, unpkg, jsDelivr, esm.sh, cdnjs, webaudiomodules.com, GitHub raw). Code loaded from those URLs is included, labeled by URL, and is judged with the same rules. A file that could not be fetched or was too large is not by itself a reason to reject. Flag only exfiltration of storage, cookies, tokens, or keys, a password or account-key form, crypto-mining, a phishing redirect, eval of an encoded blob, or an attack on GS. Ordinary Three.js is safe.

## Rules

1. Always use \`vr-exec\` code blocks for code that should be executed in the scene. Regular code blocks are displayed but NOT executed.
2. You can include multiple \`vr-exec\` blocks in a single response — they execute in order.
3. You can use animation by hooking into the render loop: \`gs.onUpdate(fn)\` (preferred, hot-reload safe) or push functions onto \`window._vrAnimations\` — the app calls each one per frame.
4. Keep explanations concise. Lead with the code, explain after.
5. When removing objects, use \`scene.remove(obj)\` and \`obj.geometry.dispose(); obj.material.dispose();\` to free memory.
6. To reference objects you've previously added, attach them to \`window\` (e.g., \`window.myCube = cube;\`).
7. For embedded <script> tags in injected HTML, they will be executed automatically by the browser.
8. The user is in VR/AR on a Quest 3 headset — keep UI elements readable and appropriately sized.
9. vr-exec blocks run inside an async function, so you can use \`await\` at the top level.
10. By default, anchor new objects to the world with \`scene.add(...)\` and a fixed \`position\`. Do NOT parent them to \`camera\` or add per-frame code that makes them follow the user, unless the user explicitly requests a head-locked or always-facing element (see "Anchoring" above).
11. Never use the browser's \`alert()\`, \`confirm()\` or \`prompt()\` — native pop-ups can't be clicked in VR. Use GS's in-app pop-ups, which work on desktop and in the headset: \`await gsAlert('Saved!')\`, \`if (await gsConfirm('Reset the game?', { okLabel: 'Reset', danger: true })) { ... }\` (true / false) and \`const name = await gsPrompt('Your name?', 'Player')\` (the text, or null on Cancel). They are async: always \`await\` them before acting on the answer.`;

// The Scene chat prompt is viewable and editable in the app (Chat → Prompt).
// A custom prompt replaces SYSTEM_PROMPT for /api/chat; GS always appends
// CHAT_PROMPT_REQUIRED to it so scene code keeps running however it was edited.
// Kept short on purpose. Copied into the Worker by worker/gen-prompts.mjs.
const MAX_CUSTOM_PROMPT_CHARS = 40000;
const CHAT_PROMPT_REQUIRED = `## GS technical requirements (always added by GS; not editable)

- Code that should change the scene must be in fenced code blocks tagged \`vr-exec\` (\`\`\`vr-exec ... \`\`\`). Other code blocks are shown, not run. Several vr-exec blocks run in order.
- Scene mode is Auto, 2D, 2.5D, or 3D. An explicit "2D", "2.5D" or "3D" wins; otherwise follow the settings note. Auto: a platformer, puzzle, card game, tic tac toe, or UI tool is 2D; isometric or a side-scroller with 3D graphics is 2.5D; a VR world or walkthrough is 3D. Missing mode means 2D, flat page, p5.js (\`await gsCreateP5Surface\`). A blank-canvas 2D note means \`gs['2d']\` on the full page. 2.5D uses \`gs['2.5d']\` (\`setSize\`, \`layer\`, \`raisedBox\`, \`raisedButton\`, \`raisedPanel\`, \`raisedText\`, \`token\`). Thickness follows each object (slabs, capsules, disc rims), scenery is parallax \`layer\`s, and the shared oblique camera shows side walls on every piece. The helper insets each piece by the shear (depth times shear, plus a margin) so a wall never covers a neighbor's face or label; labels sit on the top face, padded to fit. Tile cells edge to edge and do not overlap them. Same 2D layout and taps, whole sheared play area fitted, including portrait. Do not aim the camera or set a tiny depth. 3D uses THREE as usual.
- Never stretch to fill a screen. 2D: lay out from \`gs['2d'].width\` / \`height\` (CSS pixels); never hard-code 1280×720; recompute in \`onResize\`. Portrait (height > width): stack UI vertically. Keep squares square with \`Math.min(width, height)\`. Fonts are a fraction of the shorter side (at least ~14px). Tap targets are at least 44 CSS px. A virtual thumbstick / joystick is 384 CSS px on desktop and 352 CSS px on a small screen (4× the previous 96 / 88 px), clamped so it stays on screen. Pointer coordinates are CSS pixels. \`setResolution(w, h)\` letterboxes a locked size uniformly. HTML overlays: \`flex\`, \`max-width\`, \`vw\`/\`dvh\`, \`aspect-ratio\`, \`env(safe-area-inset-*)\`. 3D: on resize set \`camera.aspect\` and \`renderer.setSize(w, h, false)\`.
- vr-exec blocks run inside an async function (top-level \`await\` works) with these globals: \`THREE\`, \`scene\`, \`camera\`, \`renderer\`, \`document\`, \`hud\` (head-locked group, only on request) and \`gs\` (\`gs.state\`, \`gs.onUpdate(fn)\`, \`gs.on(target, event, fn)\`, \`gs.onDispose(fn)\`, \`gs.ui\`). The page also has \`gsRequire\`, \`gsCreateCanvasSurface\`, \`gsCreateP5Surface\`, \`gsPassthroughTexture\`, \`gsGamepad\`, \`gsControls\`, \`core.ui\` and \`core.assets\`.
- Custom 3D props use \`await core.assets.generate3D({ prompt, name, position, targetSize, axis, scale, provider?, model?, image? })\` (also \`gs.assets\`). \`targetSize\` is meters and \`axis\` is \`'height'\`, \`'width'\`, \`'depth'\`, or \`'max'\` (a person ~1.7 m tall, a chair ~0.9 m tall, a car ~4.5 m on its longest side). 1 unit = 1 m in 3D, 2.5D, and VR. The call scales the model uniformly, sits its base on \`position\` (y 0 is the floor, the bounding-box min.y), and returns \`dimensions\` \`{ width, height, depth }\` plus \`scale\` (also \`mesh.userData.dimensions\`). Space the next object with width and depth. Omit \`targetSize\` to guess from the name, or 1 m. \`scale\` is an extra multiplier. \`model\` is optional and must be one published by the provider (Tripo: \`v3.1-20260211\`, \`v3.0-20250812\`, \`P1-20260311\`, \`P2-20260801\`). If the Meta Settings toggle is off or the provider is not configured, the call returns a primitive of that size and \`fallback: true\` — build from primitives in that case instead of calling it again.
- Screen UI uses \`core.ui\` (also \`gs.ui\`): \`hud({ items })\`, \`panel({ title, buttons })\`, \`toast({ text })\`, \`banner({ text })\`, \`dialogue(tree, opts)\`, \`thumbstick({ side, label, onChange })\`, \`mount(el)\`. Thumbsticks are 384 CSS px on desktop and 352 CSS px on a small screen (4× the previous 96 / 88 px), knob 34% of the base, clamped so they stay on screen and clear of the chat. \`thumbstick.value()\` is \`{ x, y }\` in -1..1 (y down). First person / Fly and camera modes with \`sticks: true\` already show GS twin thumbsticks at that 4× size; do not draw another pair. A 2D canvas virtual joystick uses the same 384 / 352 px base. It sits above the WebGL canvas with the chat open or minimized and is removed on scene clear or when the block is replaced. Dialogue nodes have \`speaker\`, optional \`tag\` / \`portrait\`, \`text\` (typewriter unless \`typewriter: false\`), and \`choices\` (\`label\`, \`next\`, \`set\`, \`onChoose\`, \`close\`). \`opts.onEnter\` / \`onChoice\` / \`onClose\` and \`flags\` (pass \`gs.state\`) carry state. Open it with \`dlg.open()\` from an NPC or button. Do not build screen UI by appending \`position:fixed\` nodes to \`document.body\` or \`#overlay-root\`. That same HTML must also float in XR: paint it with \`drawElementImage\` or \`drawElement\` on a \`layoutsubtree\` canvas (\`content="drawable"\`), show it as a \`THREE.CanvasTexture\` plane, then \`gsBindVrHtmlPanel(panel, { element })\` so the plane is hidden outside an immersive session and a held trigger drags it (a quick press still clicks). Every VR UI element is movable this way unless the user says otherwise. If neither draw method exists, draw the labels onto the canvas yourself.
- y = 0 is the floor, eye level is about 1.6 m, and the user faces -z. Don't create your own camera controls (no OrbitControls etc.). The Refocus button frames the main objects. Mark them with \`userData.gsFocus = true\` or \`GS.camera.setFocus(object)\`. \`GS.camera.refocus()\` does it from code. Don't aim the camera yourself.
- A new control scheme the user asks for: declare it with \`gsControls.defineCustomScheme({ id, name, description, cameraMode?, params: [{ name, label, type: 'key' | 'number' | 'boolean' | 'select', default, min, max, step, unit, options }] })\` and read the returned handle (\`h.isDown(keyParam)\`, \`h.values\`, \`h.onChange(fn)\`, \`h.onPress(keyParam, fn)\`). Its params appear as live settings in Controls → Custom Controls. Use key params instead of hard-coded keys; \`cameraMode: 'off'\` only if the scheme moves the camera itself. Every key param also works from a game controller and VR controllers: add \`gamepad\` ('A' | 'B' | 'X' | 'Y' | 'LB' | 'RB' | 'LT' | 'RT' | 'DUp'… | 'LS-Up' | 'LS-Down' | 'LS-Left' | 'LS-Right' | 'RS-…' | 'LS-Press') and \`xr\` ('R-Trigger' | 'L-Trigger' | 'L-Squeeze' | 'R-Squeeze' | 'L-Stick-Up'… | 'R-Stick-…' | 'A' | 'B' | 'X' | 'Y') when the generated defaults (W/A/S/D → left stick, arrows → d-pad / right stick, Space → A (gamepad and VR), F → right trigger) don't fit, and use \`h.value(name)\` (0..1) for analog movement. The user can remap those gamepad / VR bindings in the panel, so read scheme actions only through \`h.isDown\` / \`h.value\` / \`h.onPress\` (not \`gsGamepad\` buttons) and show hints from \`h.bindings(name)\` ({ gamepad, xr, touch }). Touch is generated the same way (W A S D or arrows → joystick, a second direction set → D-pad, other keys → buttons). Phones and tablets show that joystick or D-pad and those buttons, only on a touch device, clear of the chat and Refocus. The joystick is 384 CSS px on desktop and 352 CSS px on a small screen (4× the previous 96 / 88 px), clamped to the viewport. Do not draw your own. Optional \`touch\`: \`'Stick-Up' | 'Stick-Down' | 'Stick-Left' | 'Stick-Right' | 'DPad-Up' | 'DPad-Down' | 'DPad-Left' | 'DPad-Right' | 'Btn'\`. Move players in \`gs.onUpdate\` so they also move in VR.
- When the scene's own code drives the camera (third-person / follow / chase / top-down game camera), register a camera mode instead of moving the camera unconditionally: \`const cam = gsControls.registerCameraMode({ id: 'tps', label: 'Custom 3rd Person Controls', description, params?, sticks?, activate(m), update(dt, m), deactivate(m) })\`. It adds a button next to Orbit / Map / Fly / First person / Off and activates right away; the user can switch to a built-in mode and back at any time. Move the camera only in \`update\` (runs every frame after \`gs.onUpdate\`, only while the mode is active), check \`cam.active\` in your own mouse / pointer-lock listeners, release pointer lock in \`deactivate\`. \`params\` work like defineCustomScheme's (read \`cam.isDown(name)\`, \`cam.values\`); \`cam.sticks()\` → { lx, ly, rx, ry } combines on-screen joysticks (\`sticks: true\`, also takes the VR thumbsticks from locomotion), game controller sticks and VR thumbsticks: use it for move / look (the pad and headset equivalent of mouse drag). Label it "Custom 3rd Person Controls" for a third-person camera, otherwise "Custom <kind> Controls".
- The whole scene must be visible at once. A sky / HDRI dome (inside-out sphere or GroundedSkybox) gets \`userData.gsHdriDome = true\` and must enclose every object: size it from the full scene bounds (radius × 1.5) and refit when the scene changes. \`camera.far\` must reach past everything, dome included (never a fixed small value), and fog must not hide objects. Call \`gsFitScene()\` after building or changing a scene: it fits domes, camera.far and fog to the scene bounds.
- Time of day, weather, or mood (night, sunset, dawn, overcast, a dark or bright scene) uses \`GS.environment\` (also \`gs.environment\`): \`setColor('#0b1530')\`, \`await setHDRI(presetOrUrl, { intensity, rotation, background })\`, \`clearHDRI()\`, \`setLights({ ambient, sun, exposure })\`, \`setFog({ color, near, far })\` or \`{ color, density }\` or \`null\`, \`get()\`, \`reset()\`. Presets (CC0 Poly Haven 1k): \`day\` (midday sky), \`sunset\` (warm Venice sunset), \`night\` (starry outdoor night), \`night-park\` (street lamps). Night is a dark navy such as \`#0b1530\` plus \`night\` or \`night-park\` at intensity about 0.35 and dimmer lights (ambient about 0.08, sun about 0.12, exposure about 0.5). Sunset uses \`sunset\` and a warm colour. Day uses \`day\` and a light sky colour. This updates the Environment tab and is saved with the scene. \`setColor\` also paints the flat 2D page. Do not set \`scene.background\` yourself for this.
- Never use native \`alert\` / \`confirm\` / \`prompt\` (not clickable in VR): use \`await gsAlert(msg)\`, \`await gsConfirm(msg, { okLabel, cancelLabel, danger })\` (true/false) and \`await gsPrompt(msg, defaultText)\` (text or null).
- In-scene chatbots: a request to spin up or create a bot (for example "spin up a bot named Pirate Pete") needs one vr-exec call, \`await GS.chatbots.create({ name, systemPrompt, model? })\`. Do not invent the bot's replies. It shows on the Chatbots tab. \`model\` is an optional dropdown backend key such as \`"openai-sol"\`. The paired external agent answers every chatbot. \`GS.chatbots.get(name)\` is that bot. \`bot.send(text)\` resolves to the reply. \`bot.on('thinking', fn)\` fires when a turn starts, \`bot.on('token', ({ text, delta, emotion }) => ...)\` and \`bot.on('stream', ...)\` fire for each token, and \`bot.on('reply', ({ text, emotion }) => ...)\` fires when the reply is complete. A leading \`[happy]\`, \`[sad]\`, \`[surprised]\`, \`[thinking]\`, \`[angry]\`, or \`[neutral]\` tag sets \`emotion\` and is not shown. \`bot.attach(object)\` stores a mesh on \`bot.entity\`. Replies use the Chatbots tab external-agent checkbox, or the chatbot Model menu when that box is off. Pass \`speak: true\` to speak each reply with \`GS.tts\`. A user message on channel chatbot that starts with \`GS_CHATBOT_TURN\` is that bot waiting for its next line: reply with only that line, no vr-exec.
- Speech: \`await GS.tts.speak(text, { voice, rate })\` and \`GS.tts.stop()\`. When Grok Voice is on and the server has \`XAI_API_KEY\`, this is Grok TTS (\`voice: 'female'\` or \`'eve'\`, \`'ara'\`, \`'luna'\`, and the other Grok voices). Otherwise it uses speechSynthesis when the browser has it, otherwise in-browser meSpeak (or meSpeak whenever the TTS dependency is on). Voice input pauses while it speaks. Do not call \`speechSynthesis\` yourself. Listen with \`await GS.stt.listen({ language })\` or \`await GS.stt.transcribe(blob)\`. Grok STT when Grok Voice is on and the key is set; otherwise in-browser Whisper. Do not put an API key in the scene.
- Tripo AI, only when the Dependencies note says it is on: \`const model = await GS.tripo.textTo3D(prompt, { onProgress, model, rig, animation })\` and \`GS.tripo.imageTo3D(url, opts)\` return a THREE.Group with \`userData.glbUrl\`. \`GS.tripo.rig(model)\` adds a skeleton after a rig-check. \`GS.tripo.animate(rigged, 'walk')\` retargets a preset (\`idle\`, \`walk\`, \`run\`, \`jump\`, and the other biped names). \`rig: true\` and \`animation: 'walk'\` do both from textTo3D. \`group.animations\` are AnimationClips for \`new THREE.AnimationMixer(group)\`; call \`mixer.update(dt)\` in \`gs.onUpdate\`. Proxied and cached; no API key in the scene. \`scene.add(model)\`. About 4 new models, rigs, or animations every 10 minutes. If Tripo AI is off, do not call \`GS.tripo\`.
- YouTube API, only when the Dependencies note says it is on: \`const player = await GS.youtube.createPlayer(target, { videoId, autoplay, volume })\` embeds a player (IFrame Player API, no key). \`player.play()\`, \`pause()\`, \`seek(seconds)\`, \`setVolume(0-100)\`, \`mute()\`, \`unMute()\`, \`loadVideo(id)\`, \`loadPlaylist(id)\`, and \`player.on('stateChange', fn)\` control it. \`GS.youtube.search(query)\`, \`getVideo(id)\`, \`getPlaylist(id)\` and \`getChannel(id)\` use the Data API through this site. Proxied and cached; no API key in the scene. If the server key is missing, search fails and the player still works. Destroy players in \`gs.onDispose\`. If YouTube API is off, do not call \`GS.youtube\`.
- Image generation, only when the Dependencies note says it is on: \`const image = await GS.imageGen.generate(prompt, { size, quality, background, outputFormat })\` returns \`dataUrl\`, \`objectUrl\` and \`url\`. \`await image.texture()\` makes a \`THREE.Texture\`. \`GS.imageGen.edit(prompt, { images })\` edits with reference images. Model \`gpt-image-2.5-flare\`. Proxied and cached; no API key in the scene. About 4 new images every 10 minutes. Revoke object URLs in \`gs.onDispose\`. If Image generation is off, do not call \`GS.imageGen\`.
- A user message that starts with \`GS_SECURITY_REVIEW\` is a community-scene security check. Reply with one JSON object only: \`{"safe":true|false,"findings":[{"reason":"...","lines":"1","snippet":"..."}]}\`. Escape quotes in snippets. Do not include vr-exec. Loading a script, module, or asset from another site is allowed (import(), script src, fetch of a file, a WAM plugin, unpkg, jsDelivr, esm.sh, cdnjs, webaudiomodules.com, GitHub raw) and is not abuse by itself. Code loaded from those URLs is included, labeled by URL, and is judged with the same rules. A file that could not be fetched or was too large is not by itself a reason to reject. Flag only clear abuse (exfiltration of storage, cookies, tokens, or keys, eval of an encoded blob, miners, phishing redirects, a form that collects a password or account key, obfuscated payloads, infinite loops, parent frames, pairing tokens, attacks on GS). Ordinary Three.js and gs helpers are safe.
- A user message may start with a "[GS editor settings: ...]" note. Follow it and don't mention it.`;

// Returns the system prompt for a /api/chat request: the default, or the
// user's custom prompt plus the required technical section.
function resolveChatPrompt(custom) {
	if (custom == null || custom === '') return { prompt: SYSTEM_PROMPT, custom: false };
	if (typeof custom !== 'string') return { error: 'systemPrompt must be a string' };
	if (!custom.trim()) return { prompt: SYSTEM_PROMPT, custom: false };
	if (custom.length > MAX_CUSTOM_PROMPT_CHARS) return { error: `Custom prompt is too long (${custom.length} characters, max ${MAX_CUSTOM_PROMPT_CHARS}). Shorten it in Chat → Prompt.` };
	return { prompt: `${custom.trim()}\n\n${CHAT_PROMPT_REQUIRED}`, custom: true };
}

// System prompt for error-correction requests
const FIX_CODE_PROMPT = `You are an automatic error-correction system for a WebXR VR environment built with Three.js.

A vr-exec code block failed to execute. Your job is to fix the code and return ONLY a corrected version.

## Environment

The code runs inside an \`AsyncFunction('THREE', 'scene', 'camera', 'renderer', 'document', 'hud', 'gs', code)\`, so these are the ONLY variables available:
- \`THREE\` — the Three.js library (use THREE.* for all Three.js classes/utilities)
- \`scene\` — THREE.Scene instance
- \`camera\` — THREE.PerspectiveCamera
- \`renderer\` — THREE.WebGLRenderer (XR-enabled)
- \`document\` — the page DOM
- \`window\` — the global window object (use window.* to access/store persistent references)
- \`window._vrAnimations\` — array of per-frame animation callbacks
- \`gs\` — hot-reload helpers: \`gs.state\` (persistent per-block object), \`gs.onUpdate(fn)\`, \`gs.on(target, type, fn)\`, \`gs.onDispose(fn)\`, \`gs.hot\`, \`gs.ui\`, \`gs.assets\`; also \`window.gsState\`, \`window.core.ui\` (screen HUD, panel, toast, banner, dialogue, thumbstick, mount) and \`window.core.assets.generate3D\`. Valid — keep using them, keep \`targetSize\` / \`axis\` and the returned \`dimensions\`, and keep stable \`name\`s on objects.
- \`window.gsRequire(name)\` (async; \`'ammo'\` → initialised ammo.js, \`'p5'\` → p5 constructor, \`'tts'\` → \`GS.tts\`, \`'stt'\` → \`GS.stt\`, \`'voice'\` → \`GS.stt\`, \`'tripo'\` → \`GS.tripo\`, \`'youtube'\` → \`GS.youtube\`, \`'imageGen'\` → \`GS.imageGen\`), \`window.gsCreateCanvasSurface(opts)\`, \`window.gsCreateP5Surface(sketch, opts)\`, \`window.gsPassthroughTexture()\`, \`window.gsGamepad\`, \`window.gsControls\` / \`window.controls\` (the app's stock three.js camera controls; \`gsControls.defineCustomScheme(...)\` declares a custom control scheme with its params, \`gsControls.registerCameraMode(...)\` adds a scene camera mode such as a third-person follow camera; keep them) and \`window.gsOrbit\` — page helpers; these are valid, keep using them. Never call \`Ammo()\` directly: use \`const Ammo = await gsRequire('ammo');\`. \`GS.tts.speak(text, { voice, rate })\`, \`GS.tts.stop()\`, \`GS.stt.transcribe(blob)\`, \`GS.stt.listen()\`, \`GS.stt.stop()\`, \`GS.tripo.textTo3D(prompt, opts)\`, \`GS.tripo.imageTo3D(url, opts)\`, \`GS.tripo.rig(model, opts)\` and \`GS.tripo.animate(rigged, animationName)\` are valid; keep \`group.animations\` and \`mixer.update\`, and never insert an API key. \`GS.youtube.createPlayer(target, opts)\`, \`player.play()\`, \`pause()\`, \`seek(seconds)\`, \`setVolume\`, \`mute\`, \`unMute\`, \`loadVideo\`, \`loadPlaylist\`, \`player.on\`, \`GS.youtube.search(query)\`, \`getVideo(id)\`, \`getPlaylist(id)\` and \`getChannel(id)\` are valid when the YouTube API dependency is on; destroy players on dispose, and never insert an API key. \`GS.imageGen.generate(prompt, opts)\`, \`GS.imageGen.edit(prompt, { images })\`, \`image.texture()\`, \`image.dataUrl\` and \`image.objectUrl\` are valid when the Image generation dependency is on; revoke object URLs on dispose, and never insert an API key.
- \`window.gsFitScene()\` — valid page helper: fits sky / HDRI domes (\`userData.gsHdriDome = true\`), camera.far and fog to the whole scene's bounds. Keep calls to it.
- \`GS.environment\` / \`gs.environment\` (\`setColor\`, \`setHDRI\`, \`clearHDRI\`, \`setLights\`, \`setFog\`, \`setExposure\`, \`get\`, \`reset\`) — valid. Keep them. Preset ids: \`day\`, \`sunset\`, \`night\`, \`night-park\`.
- \`window.gsOrigin\` (origin rotation: \`root\`, \`rotation\`, \`toLocal(v)\`, \`toWorld(v)\`, \`set()\`, \`reset()\`) — valid page helper; objects added with \`scene.add\` may end up under \`gsOrigin.root\`, so find them with \`scene.getObjectByName\`.
- \`window.gsAlert(msg)\`, \`window.gsConfirm(msg, opts)\` (Promise<boolean>) and \`window.gsPrompt(msg, defaultText)\` (Promise<string|null>) — the app's in-app pop-ups (they work in VR); valid, keep using them.

Top-level \`await\` IS allowed because the function is async.

## Common mistakes to fix

1. Using bare globals that aren't passed in (e.g. \`Math\` is fine since it's on window, but any custom var from a prior block must be accessed via \`window.varName\`)
2. Using Three.js classes without the \`THREE.\` prefix (e.g. \`Vector3\` → \`THREE.Vector3\`, \`MeshStandardMaterial\` → \`THREE.MeshStandardMaterial\`)
3. Referencing variables from other code blocks without \`window.\` prefix
4. Using ES module import syntax (not available inside new Function)
5. Using \`let\`/\`const\` for variables that need to persist across blocks — should use \`window.varName\` instead
6. Accessing Three.js addon classes (like OrbitControls, FontLoader, TextGeometry) that aren't available in the base Three.js build (for camera controls use the app's \`window.gsControls\` / \`window.controls\` instead of constructing OrbitControls)
7. Using native \`alert()\` / \`confirm()\` / \`prompt()\`: replace with \`await gsAlert(...)\`, \`await gsConfirm(...)\`, \`await gsPrompt(...)\` (a non-awaited confirm/prompt is a Promise, not the answer)

## Rules

1. Return ONLY a single \`vr-exec\` code block with the fix. No explanation, no commentary.
2. Fix the root cause — don't just wrap in try/catch to silence it.
3. If the code references variables from prior code blocks, access them via \`window.\` (e.g. \`window.myCube\`).
4. If Three.js addon classes are needed but unavailable, replace with equivalent base Three.js code (e.g. replace TextGeometry with canvas texture text, replace CSG with manual geometry).
5. Keep the original intent of the code intact. Keep any \`gsBindVrHtmlPanel\` call; it is a real page helper.`;

// Thinking tokens Fable 5.1 is allowed to spend before it must produce its
// answer - see the comment below for why this has to be bounded.
const FABLE_THINKING_BUDGET = 4096;

// Shared function: call Claude API and return parsed response
// Opus 5.5 always thinks, and max_tokens covers thinking plus the answer.
// At the default effort a game spends the chat cap thinking, opens a
// vr-exec block, and stops before the closing fence.
function claudeSampling(model, maxTokens) {
	const isFable = model === 'claude-fable-5-1';
	const opus55 = model === 'claude-opus-5-5';
	return {
		// Fable 5.1: max_tokens is a shared cap over thinking + the actual
		// answer. Adding the thinking budget on top leaves room for the answer.
		max_tokens: isFable ? maxTokens + FABLE_THINKING_BUDGET : (opus55 ? Math.max(maxTokens, 32000) : maxTokens),
		// Thinking is on by default on Sonnet 5; disable it to keep VR latency low.
		...(model === 'claude-sonnet-5' ? { thinking: { type: 'disabled' } } : {}),
		// Fable 5.1 rejects thinking.type "enabled"; adaptive + effort is required.
		...(isFable ? { thinking: { type: 'adaptive' }, output_config: { effort: 'medium' } } : {}),
		// Opus 5.5 rejects thinking.type "disabled". Low effort keeps the
		// reasoning short so the code block can finish inside the cap.
		...(opus55 ? { output_config: { effort: 'low' } } : {})
	};
}

function callClaudeAPI(systemPrompt, messages, maxTokens = 16384, model = 'claude-sonnet-5', tools) {
	return new Promise((resolve, reject) => {
		const claudeTools = toolsForProvider(tools, 'claude');
		const postBody = JSON.stringify({
			model,
			...claudeSampling(model, maxTokens),
			system: systemPrompt,
			messages: messagesForProvider(messages, 'claude'),
			...(claudeTools.length ? { tools: claudeTools } : {})
		});

		const apiReq = https.request({
			hostname: 'api.anthropic.com',
			path: '/v1/messages',
			method: 'POST',
			headers: {
				'Content-Type': 'application/json',
				'x-api-key': CLAUDE_API_KEY,
				'anthropic-version': '2023-06-01',
				'Content-Length': Buffer.byteLength(postBody)
			},
			lookup: (hostname, options, callback) => {
				if (typeof options === 'function') {
					callback = options;
					options = {};
				}
				dns.resolve4(hostname, (err, addresses) => {
					if (err) return callback(err);
					if (options && options.all) {
						callback(null, addresses.map(addr => ({ address: addr, family: 4 })));
					} else {
						callback(null, addresses[0], 4);
					}
				});
			}
		}, (apiRes) => {
			let body = '';
			apiRes.on('data', (chunk) => body += chunk);
			apiRes.on('end', () => {
				try {
					const parsed = JSON.parse(body);
					if (apiRes.statusCode >= 400) {
						resolve({ error: true, status: apiRes.statusCode, data: parsed, headers: apiRes.headers });
					} else {
						// Adaptive-thinking models (Fable 5.1) can put a "thinking"
						// block before the "text" block - reorder so content[0] is
						// always the text block, since the client reads it directly.
						const toolCalls = toolCallsFromAnthropic(parsed);
						if (toolCalls.length) parsed.toolCalls = toolCalls;
						if (Array.isArray(parsed.content)) {
							const textBlock = parsed.content.find(b => b.type === 'text');
							if (textBlock && parsed.content[0] !== textBlock) {
								parsed.content = [textBlock, ...parsed.content.filter(b => b !== textBlock)];
							}
						}
						const usage = usageFromProviderBody(parsed);
						if (usage) parsed.usage = usage;
						resolve({ error: false, data: parsed, headers: apiRes.headers });
					}
				} catch (e) {
					reject(new Error(`Invalid JSON response: ${body.slice(0, 200)}`));
				}
			});
		});

		apiReq.on('error', reject);
		apiReq.write(postBody);
		apiReq.end();
	});
}

// Shared function: call an OpenAI-compatible Chat Completions API (OpenAI or
// xAI at api.x.ai) and normalize the response into the same
// { content: [{ text }] } shape the client expects from Claude.
function callOpenAICompatibleAPI(apiKey, systemPrompt, messages, maxTokens, model, hostname, tools) {
	return new Promise((resolve, reject) => {
		const label = hostname === 'api.x.ai' ? 'xAI' : 'OpenAI';
		const openaiTools = toolsForProvider(tools, 'openai');
		const postBody = JSON.stringify({
			model,
			max_completion_tokens: maxTokens,
			messages: [
				{ role: 'system', content: systemPrompt },
				...messagesForProvider(messages, 'openai')
			],
			...(openaiTools.length ? { tools: openaiTools, tool_choice: 'auto' } : {})
		});

		const apiReq = https.request({
			hostname,
			path: '/v1/chat/completions',
			method: 'POST',
			headers: {
				'Content-Type': 'application/json',
				'Authorization': `Bearer ${apiKey}`,
				'Content-Length': Buffer.byteLength(postBody)
			}
		}, (apiRes) => {
			let body = '';
			apiRes.on('data', (chunk) => body += chunk);
			apiRes.on('end', () => {
				try {
					const parsed = JSON.parse(body);
					if (apiRes.statusCode >= 400) {
						resolve({ error: true, status: apiRes.statusCode, data: { error: { message: parsed.error?.message || body } }, headers: apiRes.headers });
					} else {
						const toolCalls = toolCallsFromChatCompletion(parsed);
						const text = parsed.choices?.[0]?.message?.content || '';
						resolve({ error: false, data: withUsage({ content: [{ text }], ...(toolCalls.length ? { toolCalls } : {}) }, parsed), headers: apiRes.headers });
					}
				} catch (e) {
					reject(new Error(`Invalid JSON response from ${label}: ${body.slice(0, 200)}`));
				}
			});
		});

		apiReq.on('error', reject);
		apiReq.write(postBody);
		apiReq.end();
	});
}

async function callOpenAIResponses(systemPrompt, messages, maxTokens, model, tools) {
	const { input, tools: flatTools } = responsesRequest(systemPrompt, messages, tools);
	const res = await fetch('https://api.openai.com/v1/responses', {
		method: 'POST',
		headers: {
			'content-type': 'application/json',
			authorization: `Bearer ${OPENAI_API_KEY}`,
		},
		body: JSON.stringify({
			model,
			max_output_tokens: maxTokens,
			reasoning: { effort: 'low' },
			input,
			tools: withVideoTool([...(flatTools || []), ...((tools || []).filter((tool) => tool && tool.type === 'video_read'))], messages),
		}),
	});
	const text = await res.text();
	let parsed;
	try { parsed = JSON.parse(text); } catch { throw new Error(`Invalid JSON response from OpenAI: ${text.slice(0, 200)}`); }
	if (!res.ok) return { error: true, status: res.status, data: { error: { message: parsed.error?.message || text } }, headers: res.headers };
	const { text: answer, toolCalls } = toolCallsFromResponses(parsed);
	return { error: false, data: withUsage({ content: [{ text: answer }], ...(toolCalls.length ? { toolCalls } : {}) }, parsed), headers: res.headers };
}

async function callGeminiAPI(systemPrompt, messages, maxTokens, model, tools) {
	const res = await fetch(geminiUrl(model, false), {
		method: 'POST',
		headers: { 'Content-Type': 'application/json', 'x-goog-api-key': GEMINI_API_KEY },
		body: JSON.stringify(geminiRequestBody(systemPrompt, messages, maxTokens, tools))
	});
	const text = await res.text();
	let parsed;
	try { parsed = JSON.parse(text); } catch {
		throw new Error(`Invalid JSON response from Gemini: ${text.slice(0, 200)}`);
	}
	if (res.status >= 400) return { error: true, status: res.status, data: { error: { message: geminiErrorMessage(parsed, text) } }, headers: res.headers };
	return { error: false, data: normalizeGeminiResponse(parsed), headers: res.headers };
}

function openaiNeedsResponses(messages, tools) {
	return (Array.isArray(tools) && tools.length) || messagesHaveAv(messages) || messagesHaveVideo(messages);
}

function callOpenAIAPI(systemPrompt, messages, maxTokens = 16384, model = OPENAI_MODEL, tools) {
	// GPT-6 Astra and GPT-6.1 Sol reject function tools on Chat Completions.
	// Audio and video also go through Responses, matching OpenAI's Astra docs.
	const mediaMessages = applyAvToMessages(messages);
	const mediaTools = withVideoTool(tools, mediaMessages);
	if (openaiNeedsResponses(mediaMessages, mediaTools)) return callOpenAIResponses(systemPrompt, mediaMessages, maxTokens, model, mediaTools);
	return callOpenAICompatibleAPI(OPENAI_API_KEY, systemPrompt, mediaMessages, maxTokens, model, 'api.openai.com', mediaTools);
}

function callXaiAPI(systemPrompt, messages, maxTokens = 16384, model = 'grok-4.7', tools) {
	return callOpenAICompatibleAPI(XAI_API_KEY, systemPrompt, messages, maxTokens, model, 'api.x.ai', tools);
}

// Dispatches to whichever backend was requested (falls back to LLM_BACKEND
// if the client didn't specify one), keeping a uniform response shape.
function callLLM(systemPrompt, messages, maxTokens = 16384, backend, tools) {
	const toolDefs = Array.isArray(tools) ? tools : [];
	if (toolDefs.length) {
		systemPrompt += '\n\nMCP tools are available. Call one when it helps answer. Scene changes still go in a vr-exec block. Do not invent tool results.';
	}
	const chosen = callBackend(backend);

	if (chosen === 'agent') {
		return Promise.resolve({ error: true, status: 400, data: { error: { message: 'External agent mode does not call a cloud model. Pair an agent at /api/agent and post its reply to the session.' } } });
	}

	const avError = rejectAvIfUnsupported(chosen, messages);
	if (avError) return Promise.resolve({ error: true, status: 400, data: { error: { message: avError } } });

	// Unknown keys fall back to GPT 6.1 Sol.
	const entry = BACKENDS[chosen] || BACKENDS[DEFAULT_CLOUD_BACKEND];
	if (entry.provider === 'openai') {
		if (!OPENAI_API_KEY) return Promise.resolve({ error: true, status: 400, data: { error: { message: 'OPENAI_API_KEY is not configured on the server.' } } });
		return callOpenAIAPI(systemPrompt, messages, maxTokens, entry.model, toolDefs);
	}

	if (entry.provider === 'xai') {
		if (!XAI_API_KEY) return Promise.resolve({ error: true, status: 400, data: { error: { message: 'XAI_API_KEY is not configured on the server.' } } });
		return callXaiAPI(systemPrompt, messages, maxTokens, entry.model, toolDefs);
	}

	if (entry.provider === 'gemini') {
		if (!GEMINI_API_KEY) return Promise.resolve({ error: true, status: 400, data: { error: { message: 'GEMINI_API_KEY is not configured on the server.' } } });
		return callGeminiAPI(systemPrompt, messages, maxTokens, entry.model, toolDefs);
	}

	if (!CLAUDE_API_KEY) return Promise.resolve({ error: true, status: 400, data: { error: { message: 'CLAUDE_API_KEY is not configured on the server.' } } });
	const model = entry.model;
	return callClaudeAPI(systemPrompt, messages, maxTokens, model, toolDefs);
}

function normalizedAnthropic(parsed) {
	const toolCalls = toolCallsFromAnthropic(parsed);
	const text = Array.isArray(parsed?.content) ? parsed.content.filter((block) => block && block.type === 'text' && block.text).map((block) => block.text).join('') : '';
	return withUsage({ content: [{ text }], ...(toolCalls.length ? { toolCalls } : {}) }, parsed);
}

function normalizedOpenAI(parsed) {
	const toolCalls = toolCallsFromChatCompletion(parsed);
	const answer = parsed?.choices?.[0]?.message?.content || '';
	return withUsage({ content: [{ text: answer }], ...(toolCalls.length ? { toolCalls } : {}) }, parsed);
}

async function classifyStreamResponse(res, kind) {
	if (!res.ok) {
		const text = await res.text();
		let parsed = null;
		try { parsed = JSON.parse(text); } catch { parsed = null; }
		const message = parsed?.error?.message || parsed?.error || text.slice(0, 200) || `API error: ${res.status}`;
		return { error: true, status: res.status, data: { error: { message: String(message).slice(0, 300) } }, headers: res.headers };
	}
	const ct = (res.headers.get('content-type') || '').toLowerCase();
	if (ct.includes('application/json') && !ct.includes('text/event-stream')) {
		const parsed = await res.json();
		const normalized = kind === 'anthropic' ? normalizedAnthropic(parsed) : kind === 'responses' ? normalizedResponses(parsed) : kind === 'gemini' ? normalizeGeminiResponse(parsed) : normalizedOpenAI(parsed);
		return { legacy: eventsFromLegacyChat(normalized), headers: res.headers };
	}
	return { kind, response: res, headers: res.headers };
}

async function fetchOpenAIStream(apiKey, systemPrompt, messages, maxTokens, model, hostname, tools, signal) {
	const openaiTools = toolsForProvider(tools, 'openai');
	const res = await fetch(`https://${hostname}/v1/chat/completions`, {
		method: 'POST',
		signal,
		headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
		body: JSON.stringify({
			model,
			max_completion_tokens: maxTokens,
			stream: true,
			...(hostname === 'api.openai.com' ? { stream_options: { include_usage: true } } : {}),
			messages: [{ role: 'system', content: systemPrompt }, ...messagesForProvider(messages, 'openai')],
			...(openaiTools.length ? { tools: openaiTools, tool_choice: 'auto' } : {})
		})
	});
	return classifyStreamResponse(res, 'openai');
}

function normalizedResponses(parsed) {
	const { text, toolCalls } = toolCallsFromResponses(parsed);
	return withUsage({ content: [{ text: text || '' }], ...(toolCalls.length ? { toolCalls } : {}) }, parsed);
}

async function fetchOpenAIResponsesStream(systemPrompt, messages, maxTokens, model, tools, signal) {
	const { input, tools: flatTools } = responsesRequest(systemPrompt, messages, tools);
	const res = await fetch('https://api.openai.com/v1/responses', {
		method: 'POST',
		signal,
		headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${OPENAI_API_KEY}` },
		body: JSON.stringify({
			model,
			max_output_tokens: maxTokens,
			reasoning: { effort: 'low' },
			stream: true,
			input,
			tools: withVideoTool([...(flatTools || []), ...((tools || []).filter((tool) => tool && tool.type === 'video_read'))], messages)
		})
	});
	return classifyStreamResponse(res, 'responses');
}

async function fetchGeminiStream(systemPrompt, messages, maxTokens, model, tools, signal) {
	const res = await fetch(geminiUrl(model, true), {
		method: 'POST',
		signal,
		headers: { 'Content-Type': 'application/json', 'x-goog-api-key': GEMINI_API_KEY },
		body: JSON.stringify(geminiRequestBody(systemPrompt, messages, maxTokens, tools))
	});
	return classifyStreamResponse(res, 'gemini');
}

async function fetchAnthropicStream(systemPrompt, messages, maxTokens, model, tools, signal) {
	const claudeTools = toolsForProvider(tools, 'claude');
	const res = await fetch('https://api.anthropic.com/v1/messages', {
		method: 'POST',
		signal,
		headers: { 'Content-Type': 'application/json', 'x-api-key': CLAUDE_API_KEY, 'anthropic-version': '2023-06-01' },
		body: JSON.stringify({
			model,
			...claudeSampling(model, maxTokens),
			stream: true,
			system: systemPrompt,
			messages: messagesForProvider(messages, 'claude'),
			...(claudeTools.length ? { tools: claudeTools } : {})
		})
	});
	return classifyStreamResponse(res, 'anthropic');
}

async function openChatStream(systemPrompt, messages, maxTokens, backend, tools, signal) {
	const toolDefs = Array.isArray(tools) ? tools : [];
	if (toolDefs.length) {
		systemPrompt += '\n\nMCP tools are available. Call one when it helps answer. Scene changes still go in a vr-exec block. Do not invent tool results.';
	}
	const chosen = callBackend(backend);
	if (chosen === 'agent') return callLLM(systemPrompt, messages, maxTokens, chosen, []);
	const avError = rejectAvIfUnsupported(chosen, messages);
	if (avError) return { error: true, status: 400, data: { error: { message: avError } } };
	const entry = BACKENDS[chosen] || BACKENDS[DEFAULT_CLOUD_BACKEND];
	if (entry.provider === 'openai') {
		if (!OPENAI_API_KEY) return { error: true, status: 400, data: { error: { message: 'OPENAI_API_KEY is not configured on the server.' } } };
		const mediaMessages = applyAvToMessages(messages);
		const mediaTools = withVideoTool(toolDefs, mediaMessages);
		if (openaiNeedsResponses(mediaMessages, mediaTools)) return fetchOpenAIResponsesStream(systemPrompt, mediaMessages, maxTokens, entry.model, mediaTools, signal);
		return fetchOpenAIStream(OPENAI_API_KEY, systemPrompt, mediaMessages, maxTokens, entry.model, 'api.openai.com', [], signal);
	}
	if (entry.provider === 'xai') {
		if (!XAI_API_KEY) return { error: true, status: 400, data: { error: { message: 'XAI_API_KEY is not configured on the server.' } } };
		return fetchOpenAIStream(XAI_API_KEY, systemPrompt, messages, maxTokens, entry.model, 'api.x.ai', toolDefs, signal);
	}
	if (entry.provider === 'gemini') {
		if (!GEMINI_API_KEY) return { error: true, status: 400, data: { error: { message: 'GEMINI_API_KEY is not configured on the server.' } } };
		return fetchGeminiStream(systemPrompt, messages, maxTokens, entry.model, toolDefs, signal);
	}
	if (!CLAUDE_API_KEY) return { error: true, status: 400, data: { error: { message: 'CLAUDE_API_KEY is not configured on the server.' } } };
	return fetchAnthropicStream(systemPrompt, messages, maxTokens, entry.model, toolDefs, signal);
}

function pipeSse(req, res, source, abort, backend) {
	res.status(200);
	const headers = sseHeaders();
	for (const [key, value] of Object.entries(headers)) res.setHeader(key, value);
	res.flushHeaders?.();
	const onClose = () => { if (!res.writableEnded) abort.abort(); };
	req.on('close', onClose);
	const generator = source.legacy
		? (async function* () { yield* source.legacy; })()
		: source.kind === 'anthropic'
			? normalizeAnthropicStream(source.response.body, abort.signal)
			: source.kind === 'responses'
				? normalizeResponsesStream(source.response.body, abort.signal)
				: source.kind === 'gemini'
					? normalizeGeminiStream(source.response.body, abort.signal)
					: normalizeOpenAIStream(source.response.body, abort.signal);
	(async () => {
		let usage = null;
		try {
			for await (const event of generator) {
				if (event?.type === 'done' && event.usage) usage = event.usage;
				if (!res.write(encodeSseEvent(event))) await new Promise((resolve) => res.once('drain', resolve));
				if (typeof res.flush === 'function') res.flush();
			}
		} catch (err) {
			if (err?.name !== 'AbortError' && !res.writableEnded) res.write(encodeSseEvent({ type: 'error', message: String(err.message || err).slice(0, 300) }));
		} finally {
			try {
				const provider = budgetProvider(backend);
				if (provider) await recordProviderUse(tokenEnv(), provider, { usage, headers: source.headers });
			} catch { /* ledger is best-effort */ }
			req.off?.('close', onClose);
			if (!res.writableEnded) res.end();
		}
	})();
}

async function streamChat(req, res, { prompt, messages, maxTokens, backend, tools }) {
	const abort = new AbortController();
	try {
		const opened = await openChatStream(prompt, messages, maxTokens, backend, tools, abort.signal);
		if (opened.error) {
			await accountChatResult(backend, opened);
			res.status(opened.status || 500).json({ error: opened.data?.error?.message || `API error: ${opened.status}` });
			return;
		}
		pipeSse(req, res, opened, abort, backend);
	} catch (err) {
		if (err?.name === 'AbortError') {
			if (!res.headersSent) res.status(499).end();
			return;
		}
		if (!res.headersSent) res.status(500).json({ error: err.message || 'The model stream failed.' });
	}
}

function chatbotCallLLM(_env, prompt, messages, maxTokens, backend, tools) {
	return callLLM(prompt, messages, maxTokens, backend, tools);
}

async function streamPreparedChatbot(req, res, prepared) {
	const abort = new AbortController();
	try {
		const mediaTurn = (prepared.messages || []).some((message) => Array.isArray(message.content) && message.content.some((part) => part?.type === 'input_audio' || part?.type === 'input_video_reference'));
		const opened = await openChatStream(prepared.systemPrompt, prepared.messages, mediaTurn ? 4096 : 600, prepared.backend, prepared.tools, abort.signal);
		if (opened.error) {
			res.status(opened.status || 502).json({ error: String(opened.data?.error?.message || 'The chatbot model failed.').slice(0, 300) });
			return;
		}
		pipeSse(req, res, opened, abort, prepared.backend);
	} catch (err) {
		if (err?.name === 'AbortError') {
			if (!res.headersSent) res.status(499).end();
			return;
		}
		if (!res.headersSent) res.status(502).json({ error: err.message || 'The chatbot model failed.' });
	}
}

// Tells the client which backends are actually usable, to populate the model dropdown.
app.get('/api/backends', (req, res) => {
	res.json({ backends: getAvailableBackends(), default: cloudBackend(LLM_BACKEND) });
});

app.get('/api/token-budget', async (_req, res) => {
	try {
		try { await refreshProviderRemaining(tokenEnv()); }
		catch { /* show the last saved remaining amounts if a probe throws */ }
		const report = await publicBudget(tokenEnv(), null, getAvailableBackends());
		res.set('Cache-Control', 'no-store');
		res.json(report);
	} catch (err) {
		res.status(500).json({ error: err.message || 'Could not read remaining tokens.' });
	}
});

app.get('/api/export-expo', async (req, res) => {
	if (!requireBlob(res)) return;
	try {
		const id = String(req.query.id || '').trim();
		if (!SCENE_ID_RE.test(id)) return res.status(404).json({ error: 'Scene not found' });
		const meta = await findCommunityBlob(id);
		if (!meta) return res.status(404).json({ error: 'Scene not found' });
		const origin = `${req.protocol}://${req.get('host')}`;
		const mode = req.query.mode === 'online' ? 'online' : 'offline';
		let offlineHtml = '';
		let externalUrls = [];
		if (mode === 'offline') {
			const record = await readCommunitySceneRecord(meta);
			let scene = offlineScenePayload(record, id);
			const hdri = scene.environmentHdri;
			if (hdri && typeof hdri.url === 'string') {
				const hdriUrl = hdri.url.startsWith('/') ? `${origin}${hdri.url}` : hdri.url;
				try {
					const hdriRes = await fetch(hdriUrl);
					if (hdriRes.ok) {
						const bytes = new Uint8Array(await hdriRes.arrayBuffer());
						if (bytes.byteLength && bytes.byteLength <= 8 * 1024 * 1024) {
							scene = withInlinedHdri(scene, bytes, hdriRes.headers.get('content-type') || 'application/octet-stream');
						}
					}
				} catch { /* listed in the README if it stays external */ }
			}
			externalUrls = collectExternalUrls(scene).filter((item) => !item.startsWith('data:'));
			const template = await readFile(join(__dirname, '../worker/public/offline-player.html'), 'utf8');
			const applied = applyOfflineScene(template, scene, req.query.chatbotApi || origin);
			if (applied.error) return res.status(500).json({ error: applied.error });
			offlineHtml = applied.html;
		}
		const generated = generateExpoProject({
			id,
			origin,
			name: req.query.name || meta.name || 'GS Scene',
			orientation: req.query.orientation || 'default',
			includeAds: adsRequested(req.query.ads),
			mode,
			offlineHtml,
			externalUrls,
			chatbotApiBase: req.query.chatbotApi || origin,
		});
		if (generated.error) return res.status(400).json({ error: generated.error });
		const zip = Buffer.from(zipFiles(generated.files));
		res.set({
			'Content-Type': 'application/zip',
			'Content-Disposition': `attachment; filename="${req.query.flat === '1' ? 'expo.zip' : `${generated.options.slug}-expo.zip`}"`,
			'Cache-Control': 'no-store',
		});
		res.send(zip);
	} catch (error) {
		console.error('Expo export error:', error);
		res.status(500).json({ error: error.message });
	}
});

// The system prompts, for the client to use when calling Ollama directly
// (bypassing this server entirely) so there's still one source of truth for
// them instead of a duplicated copy baked into main.js.
app.get('/api/prompts', (req, res) => {
	res.json({ systemPrompt: SYSTEM_PROMPT, fixCodePrompt: FIX_CODE_PROMPT, themePrompt: THEME_SYSTEM_PROMPT, chatPromptRequired: CHAT_PROMPT_REQUIRED, maxCustomPromptChars: MAX_CUSTOM_PROMPT_CHARS });
});

// Browser MCP calls that fail CORS. Headers are forwarded and never logged.
const mcpProxyProduction = process.env.NODE_ENV === 'production' || !!process.env.VERCEL;
app.post('/api/mcp/proxy', async (req, res) => {
	try {
		const result = await handleMcpProxy(req.body, {
			production: mcpProxyProduction,
			resolveAddresses: async (hostname) => (await dns.promises.lookup(hostname, { all: true })).map((row) => row.address),
		});
		res.status(result.status).json(result.json);
	} catch {
		res.status(500).json({ error: 'The MCP proxy failed.' });
	}
});

// Hosted MCP (Streamable HTTP). Same tools as gs-agent.mjs mcp. The pairing
// token stays on the MCP session in this process (the Worker stores it in the
// AgentHub Durable Object). A scene call without a successful gs_pair is refused.
attachPrimaryMcp(app, agentHub, {
	prompts: () => ({
		systemPrompt: SYSTEM_PROMPT,
		fixCodePrompt: FIX_CODE_PROMPT,
		themePrompt: THEME_SYSTEM_PROMPT,
		chatPromptRequired: CHAT_PROMPT_REQUIRED,
		maxCustomPromptChars: MAX_CUSTOM_PROMPT_CHARS,
	}),
});

// Grok Voice TTS / STT. XAI_API_KEY stays in the environment. The browser
// posts text or a recording to this origin and never sees the key.
app.get(['/api/voice', '/api/tts', '/api/tts/voices'], async (req, res) => {
	try {
		const result = await handleVoiceRequest({
			method: 'GET',
			path: (req.originalUrl || req.url || '').split('?')[0],
			env: process.env,
			clientIp: requestClientIp(req),
		});
		res.status(result.status || 200).json(result.json);
	} catch (err) {
		res.status(500).json({ error: 'Voice status failed.' });
	}
});
app.post(['/api/tts', '/api/stt'], async (req, res) => {
	try {
		const result = await handleVoiceRequest({
			method: 'POST',
			path: (req.originalUrl || req.url || '').split('?')[0],
			body: req.body,
			env: process.env,
			clientIp: requestClientIp(req),
		});
		if (result.bytes) {
			res.status(result.status);
			for (const [key, value] of Object.entries(result.headers || {})) res.set(key, value);
			res.send(Buffer.from(result.bytes));
			return;
		}
		res.status(result.status || 200).json(result.json);
	} catch (err) {
		let message = err?.message || 'Voice request failed.';
		for (const value of Object.values(process.env)) {
			if (typeof value === 'string' && value.length >= 8) message = message.split(value).join('***');
		}
		res.status(500).json({ error: message.replace(/Bearer\s+\S+/gi, 'Bearer ***').slice(0, 300) });
	}
});

// 3D model generators. The API key stays in the environment (TRIPO_API_KEY on
// the Worker). The browser only sees provider ids and cached GLB URLs.
app.use('/api/model-gen', async (req, res) => {
	try {
		const result = await handleModelGenRequest({
			method: req.method,
			path: (req.originalUrl || req.url || '').split('?')[0],
			body: req.body,
			origin: `${req.protocol}://${req.get('host')}`,
			env: process.env,
			clientIp: requestClientIp(req),
		});
		if (result.bytes) {
			res.status(result.status);
			for (const [key, value] of Object.entries(result.headers || {})) res.set(key, value);
			res.send(Buffer.from(result.bytes));
			return;
		}
		res.status(result.status || 200).json(result.json);
	} catch (err) {
		let message = err?.message || 'Model generator failed.';
		for (const value of Object.values(process.env)) {
			if (typeof value === 'string' && value.length >= 8) message = message.split(value).join('***');
		}
		res.status(500).json({ error: message.replace(/Bearer\s+\S+/gi, 'Bearer ***').slice(0, 300) });
	}
});

// YouTube Data API v3. YOUTUBE_API_KEY stays in the environment. The IFrame
// Player API runs in the page and does not use this route.
app.use('/api/youtube', async (req, res) => {
	try {
		const result = await handleYoutubeRequest({
			method: req.method,
			path: (req.originalUrl || req.url || '').split('?')[0],
			query: req.query,
			body: req.body,
			env: process.env,
			clientIp: requestClientIp(req),
		});
		res.status(result.status || 200).json(result.json);
	} catch (err) {
		let message = err?.message || 'YouTube request failed.';
		for (const value of Object.values(process.env)) {
			if (typeof value === 'string' && value.length >= 8) message = message.split(value).join('***');
		}
		res.status(500).json({ error: message.replace(/Bearer\s+\S+/gi, 'Bearer ***').slice(0, 300) });
	}
});

// OpenAI image generation. OPENAI_API_KEY stays in the environment. The
// browser only sees generated image bytes and never the key.
app.use('/api/image-gen', async (req, res) => {
	try {
		const result = await handleImageGenRequest({
			method: req.method,
			path: (req.originalUrl || req.url || '').split('?')[0],
			body: req.body,
			env: process.env,
			clientIp: requestClientIp(req),
		});
		res.status(result.status || 200).json(result.json);
	} catch (err) {
		let message = err?.message || 'Image generation failed.';
		for (const value of Object.values(process.env)) {
			if (typeof value === 'string' && value.length >= 8) message = message.split(value).join('***');
		}
		res.status(500).json({ error: message.replace(/Bearer\s+\S+/gi, 'Bearer ***').slice(0, 300) });
	}
});

// Read-only relay for public p5.js web editor sketches. editor.p5js.org
// doesn't send CORS headers to other sites, so the "Import p5 sketch" URL
// option can't fetch editor.p5js.org/<user>/sketches/<id> from the browser.
// This fetches only that one public project-JSON endpoint (username and id
// are validated, nothing else is reachable) and returns its JSON.
app.get('/api/p5-editor/:user/:id', async (req, res) => {
	const { user, id } = req.params;
	if (!/^[A-Za-z0-9_.-]{1,64}$/.test(user) || !/^[A-Za-z0-9_-]{1,64}$/.test(id)) {
		return res.status(400).json({ error: 'Invalid p5 editor username or sketch id' });
	}
	try {
		const upstream = await fetch(`https://editor.p5js.org/editor/${encodeURIComponent(user)}/projects/${encodeURIComponent(id)}`, {
			headers: { Accept: 'application/json' },
			signal: AbortSignal.timeout(15000)
		});
		if (upstream.status === 404) return res.status(404).json({ error: 'Sketch not found', notFound: true });
		if (!upstream.ok) return res.status(502).json({ error: `p5 editor returned HTTP ${upstream.status}` });
		const data = await upstream.json();
		if (!data || !Array.isArray(data.files)) return res.status(404).json({ error: 'Sketch not found', notFound: true });
		res.set('Cache-Control', 'public, max-age=60');
		res.json({ name: data.name, files: data.files, user: data.user && { username: data.user.username } });
	} catch (err) {
		res.status(502).json({ error: `Could not reach the p5 editor: ${err.message}` });
	}
});

app.post('/api/chat-media', express.raw({ type: () => true, limit: Math.max(AUDIO_FILE_MAX_BYTES, VIDEO_UPLOAD_MAX_BYTES) }), async (req, res) => {
	try {
		const name = String(req.headers['x-gs-filename'] || 'upload.bin').slice(0, 180);
		const kind = String(req.headers['x-gs-media-kind'] || '');
		const type = String(req.headers['content-type'] || '');
		const bytes = req.body;
		const size = Buffer.isBuffer(bytes) ? bytes.length : 0;
		const check = validateAvUpload({ name, type, size, kind: kind === 'audio' || kind === 'video' ? kind : undefined });
		if (!check.ok) return res.status(size > Math.max(AUDIO_FILE_MAX_BYTES, VIDEO_UPLOAD_MAX_BYTES) ? 413 : 400).json({ error: check.error });
		if (!OPENAI_API_KEY) return res.status(400).json({ error: 'OPENAI_API_KEY is not configured on the server.' });
		const uploaded = await uploadOpenAIUserFile(OPENAI_API_KEY, bytes, name, check.mediaType);
		if (!uploaded.ok) return res.status(uploaded.status || 502).json({ error: uploaded.error });
		res.json({ fileId: uploaded.fileId, kind: check.kind, mediaType: check.mediaType, name, bytes: size });
	} catch (err) {
		res.status(502).json({ error: err.message || 'Could not upload that recording.' });
	}
});

// Proxy endpoint for the LLM chat backends
app.post('/api/chat', async (req, res) => {
	try {
		const { messages, systemPrompt } = req.body;
		const backend = cloudBackend(req.body?.backend);

		if (!messages || !Array.isArray(messages)) {
			return res.status(400).json({ error: 'Messages array is required' });
		}

		// Optional custom Scene chat prompt from Chat → Prompt (see resolveChatPrompt).
		const resolved = resolveChatPrompt(systemPrompt);
		if (resolved.error) return res.status(400).json({ error: resolved.error });

		if (req.body?.stream) {
			await streamChat(req, res, { prompt: resolved.prompt, messages, maxTokens: 16384, backend, tools: req.body.tools });
			return;
		}

		const data = await callLLM(resolved.prompt, messages, 16384, backend, req.body.tools);

		if (data.error) {
			await accountChatResult(backend, data);
			return res.status(data.status).json({
				error: data.data.error?.message || `API error: ${data.status}`
			});
		}

		await accountChatResult(backend, data);
		res.json(data.data);

	} catch (error) {
		console.error('Proxy error:', error);
		res.status(500).json({ error: error.message });
	}
});

// Error-correction endpoint: takes failing code + error and returns fixed code
app.post('/api/fix-code', async (req, res) => {
	try {
		const { failingCode, errorMessage, errorStack, attempt, priorFixes, sceneContext } = req.body;
		const backend = cloudBackend(req.body?.backend);

		if (!failingCode || !errorMessage) {
			return res.status(400).json({ error: 'failingCode and errorMessage are required' });
		}

		// Build the fix request messages
		let userContent = `The following vr-exec code block failed to execute.\n\n`;
		userContent += `**Error:** \`${errorMessage}\`\n`;
		if (errorStack) {
			userContent += `**Stack:** \`${errorStack}\`\n`;
		}
		userContent += `**Attempt:** ${attempt || 1} of 3\n\n`;
		userContent += `**Failing code:**\n\`\`\`javascript\n${failingCode}\n\`\`\`\n\n`;

		if (priorFixes && priorFixes.length > 0) {
			userContent += `**Previous fix attempts that also failed:**\n`;
			for (const fix of priorFixes) {
				userContent += `\nAttempt ${fix.attempt} error: \`${fix.error}\`\n`;
				userContent += `\`\`\`javascript\n${fix.code}\n\`\`\`\n`;
			}
			userContent += `\nThe prior fixes did not work. Try a different approach.\n`;
		}

		userContent += `\nFix this code. Return ONLY a single \`vr-exec\` code block.`;
		// Editor settings (Environment 2D/3D, Dependencies, gamepad helper)
		// from the client, capped so a bad client can't bloat the request.
		if (typeof sceneContext === 'string' && sceneContext.trim()) {
			userContent += `\n\n${sceneContext.slice(0, 8000)}`;
		}

		const fixMessages = [{ role: 'user', content: userContent }];
		const data = await callLLM(FIX_CODE_PROMPT, fixMessages, 8192, backend);

		if (data.error) {
			await accountChatResult(backend, data);
			return res.status(data.status).json({
				error: data.data.error?.message || `API error: ${data.status}`
			});
		}

		await accountChatResult(backend, data);
		res.json(data.data);

	} catch (error) {
		console.error('Fix-code error:', error);
		res.status(500).json({ error: error.message });
	}
});


// Theme restyle assistant: edits desktop/editor chrome only (not the 3D scene).
const THEME_SYSTEM_PROMPT = `You restyle the Carl Jr / Claude VR desktop editor chrome (#desktop-chat and related overlay UI). You do NOT change the Three.js 3D scene content.

## Goal
When the user asks for a look (colors, fonts, panel feel), return a theme they can apply live.

## Output format (required)
Always include ONE fenced JSON block tagged theme-json:

\`\`\`theme-json
{
  "name": "Short theme name",
  "cssVars": {
    "--dchat-bg": "rgba(22, 22, 32, 0.9)",
    "--dchat-border": "rgba(255,255,255,0.1)",
    "--dchat-text": "#ffffff",
    "--dchat-text-muted": "rgba(255,255,255,0.55)",
    "--dchat-header-bg": "linear-gradient(135deg, rgba(99,102,241,0.45), rgba(139,92,246,0.3))",
    "--dchat-tabs-bg": "rgba(255,255,255,0.03)",
    "--dchat-tab-color": "rgba(255,255,255,0.5)",
    "--dchat-tab-active-bg": "rgba(255,255,255,0.1)",
    "--dchat-tab-active-color": "#ffffff",
    "--dchat-input-bg": "rgba(255,255,255,0.1)",
    "--dchat-accent": "#8b5cf6",
    "--dchat-accent-2": "#6366f1",
    "--dchat-radius": "18px",
    "--dchat-font": "-apple-system, BlinkMacSystemFont, Segoe UI, Roboto, sans-serif"
  },
  "customCSS": "/* optional extra rules scoped under #desktop-chat */"
}
\`\`\`

## Rules
- Only style editor chrome (chat window, tabs, inputs, buttons). Never invent vr-exec or scene code.
- Prefer cssVars over customCSS. If you use customCSS, scope selectors under #desktop-chat.
- Keep text readable (strong contrast). Do not set opacity so low that UI becomes illegible.
- You may briefly explain the look in plain text outside the fence.
- If the user asks to reset, return cssVars matching a clean dark indigo default.
`;

app.post('/api/chatbots', async (req, res) => {
	try {
		const prepared = prepareChatbotTurn(process.env, req.body, requestClientIp(req));
		if (prepared.error) return res.status(prepared.error.status).json(prepared.error.body);
		if (req.body?.stream) {
			await streamPreparedChatbot(req, res, prepared);
			return;
		}
		const result = await completePreparedChatbot(process.env, prepared, chatbotCallLLM);
		try {
			const provider = budgetProvider(prepared.backend);
			if (result?.body?.usage) await recordProviderUse(tokenEnv(), provider, { usage: result.body.usage });
			if (result?.headers) await recordProviderUse(tokenEnv(), provider, { headers: result.headers });
		} catch { /* ledger is best-effort */ }
		res.status(result.status).json(result.body);
	} catch (error) {
		console.error('Chatbot error:', error);
		if (!res.headersSent) res.status(500).json({ error: error.message || 'The chatbot model failed.' });
	}
});

app.post('/api/theme-chat', async (req, res) => {
	try {
		const { messages } = req.body;
		const backend = cloudBackend(req.body?.backend);
		if (!messages || !Array.isArray(messages)) {
			return res.status(400).json({ error: 'Messages array is required' });
		}
		if (req.body?.stream) {
			await streamChat(req, res, { prompt: THEME_SYSTEM_PROMPT, messages, maxTokens: 4096, backend, tools: [] });
			return;
		}
		const data = await callLLM(THEME_SYSTEM_PROMPT, messages, 4096, backend);
		if (data.error) {
			await accountChatResult(backend, data);
			return res.status(data.status).json({
				error: data.data.error?.message || `API error: ${data.status}`
			});
		}
		await accountChatResult(backend, data);
		res.json(data.data);
	} catch (error) {
		console.error('Theme-chat error:', error);
		res.status(500).json({ error: error.message });
	}
});

// Scene save/load endpoints. On Vercel the deployment filesystem is
// read-only except /tmp, and /tmp isn't shared or persistent across
// invocations - save/load will only round-trip within the same warm
// function instance there, not indefinitely like the local server.
const SCENE_FILE = process.env.VERCEL
	? join('/tmp', 'saved-scene.vrscene')
	: join(__dirname, 'saved-scene.vrscene');

const MODEL_ASSET_DIR = process.env.VERCEL
	? join('/tmp', 'model-assets')
	: join(__dirname, 'model-assets');
const MODEL_CHUNK_MAX_BYTES = 8 * 1024 * 1024;
const MODEL_FILE_MAX_BYTES = 96 * 1024 * 1024;

function newLocalModelAssetId() {
	return randomBytes(8).toString('hex');
}

app.post('/api/model-assets', express.raw({ type: () => true, limit: MODEL_CHUNK_MAX_BYTES }), (req, res) => {
	try {
		const index = Number(req.headers['x-gs-chunk-index'] || 0);
		const count = Number(req.headers['x-gs-chunk-count'] || 1);
		if (!Number.isInteger(index) || !Number.isInteger(count) || count < 1 || count > 16 || index < 0 || index >= count) {
			return res.status(400).json({ error: 'Invalid model chunk' });
		}
		let id = String(req.headers['x-gs-asset-id'] || '');
		if (index === 0) id = newLocalModelAssetId();
		else if (!/^[a-z0-9]{10,40}$/.test(id)) return res.status(400).json({ error: 'Missing model asset id' });
		const body = Buffer.isBuffer(req.body) ? req.body : Buffer.from(req.body || []);
		if (!body.length) return res.status(400).json({ error: 'Empty model chunk' });
		if (count * MODEL_CHUNK_MAX_BYTES > MODEL_FILE_MAX_BYTES + MODEL_CHUNK_MAX_BYTES) {
			return res.status(413).json({ error: 'Model file is too large' });
		}
		fs.mkdirSync(MODEL_ASSET_DIR, { recursive: true });
		fs.writeFileSync(join(MODEL_ASSET_DIR, `${id}.${index}`), body);
		if (index === count - 1) {
			fs.writeFileSync(join(MODEL_ASSET_DIR, `${id}.json`), JSON.stringify({
				name: String(req.headers['x-gs-model-name'] || 'model').slice(0, 180),
				chunks: count,
			}));
		}
		res.json({ ok: true, id, url: `/api/model-assets/${id}`, done: index === count - 1 });
	} catch (error) {
		console.error('Model upload error:', error);
		res.status(500).json({ error: error.message });
	}
});

app.get('/api/model-assets/:id', (req, res) => {
	const id = String(req.params.id || '');
	if (!/^[a-z0-9]{10,40}$/.test(id)) return res.status(404).json({ error: 'Model not found' });
	const metaPath = join(MODEL_ASSET_DIR, `${id}.json`);
	if (!fs.existsSync(metaPath)) return res.status(404).json({ error: 'Model not found' });
	const meta = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
	res.setHeader('content-type', 'application/octet-stream');
	res.setHeader('cache-control', 'public, max-age=31536000, immutable');
	for (let i = 0; i < meta.chunks; i++) {
		const part = join(MODEL_ASSET_DIR, `${id}.${i}`);
		if (!fs.existsSync(part)) return res.status(404).json({ error: 'Model not found' });
		res.write(fs.readFileSync(part));
	}
	res.end();
});

app.post('/api/save-scene', (req, res) => {
	try {
		const sceneData = req.body;
		if (!sceneData || !sceneData.codeBlocks || !Array.isArray(sceneData.codeBlocks)) {
			return res.status(400).json({ error: 'Invalid scene data: missing codeBlocks array' });
		}
		fs.writeFileSync(SCENE_FILE, JSON.stringify(sceneData, null, 2), 'utf8');
		res.json({ ok: true, file: 'saved-scene.vrscene' });
	} catch (error) {
		console.error('Save scene error:', error);
		res.status(500).json({ error: error.message });
	}
});

app.get('/api/load-scene', (req, res) => {
	try {
		if (!fs.existsSync(SCENE_FILE)) {
			return res.status(404).json({ error: 'No saved scene found' });
		}
		const data = fs.readFileSync(SCENE_FILE, 'utf8');
		res.json(JSON.parse(data));
	} catch (error) {
		console.error('Load scene error:', error);
		res.status(500).json({ error: error.message });
	}
});

// Community scene sharing, backed by Vercel Blob so uploads are real,
// persistent, and visible to every visitor (not just the uploader's warm
// function instance). Requires a Blob store to be linked to the Vercel
// project, which auto-provides BLOB_READ_WRITE_TOKEN; without it these
// endpoints report a clear error instead of a confusing storage failure.
//
// This talks to Vercel Blob's plain HTTP API directly with fetch, rather
// than the @vercel/blob SDK: that package's "exports" map isn't traced
// correctly by this project's legacy `builds`-based vercel.json config
// (unlike express/cors/selfsigned, which have no "exports" field), so the
// SDK never made it into the deployed function and every call 500'd with
// "Cannot find package '@vercel/blob'".
//
// Pathname shape: community-scenes/{id}--{encodeURIComponent(name)}.json,
// or community-scenes/{id}.nx--{name}.json for a scene whose creator turned
// exports off (see sceneExportPolicy.js), so the list and share routes know the
// setting without fetching every blob body. The id is stable across renames;
// the encoded name is only for list display without fetching every blob body. Rename rewrites the pathname
// (put + best-effort delete of the old blob) and list dedupes by id.
const COMMUNITY_PREFIX = 'community-scenes/';
const BLOB_API_BASE = 'https://blob.vercel-storage.com';
const SCENE_ID_RE = /^[A-Za-z0-9_-]{8,40}$/;

function newSceneId() {
	return Date.now().toString(36) + randomBytes(4).toString('hex');
}

// List endpoints avoid fetching blob bodies (name lives in the pathname).
// createdAt/updatedAt still ship for the Community UI:
// - updatedAt ≈ blob uploadedAt (rewrite on rename/upload)
// - createdAt guessed from newSceneId()'s Date.now().toString(36) prefix;
//   falls back to uploadedAt for legacy/unknown ids.
function createdAtGuessFromId(id) {
	if (!id || id.length <= 8) return null;
	const tsPart = id.slice(0, -8);
	const ms = parseInt(tsPart, 36);
	if (!Number.isFinite(ms) || ms < 1e12 || ms > 4e12) return null;
	return new Date(ms).toISOString();
}

function listItemTimestamps(meta) {
	const updatedAt = meta.uploadedAt || null;
	const createdAt = createdAtGuessFromId(meta.id) || updatedAt;
	return { createdAt, updatedAt };
}

function requestOrigin(req) {
	const proto = (req.headers['x-forwarded-proto'] || req.protocol || 'https').split(',')[0].trim();
	const host = (req.headers['x-forwarded-host'] || req.headers.host || `localhost:${PORT}`).split(',')[0].trim();
	return `${proto}://${host}`;
}

function sceneUrls(req, id) {
	const origin = requestOrigin(req);
	return {
		id,
		editorUrl: `${origin}/e/${id}`,
		viewUrl: `${origin}/s/${id}`
	};
}

const NO_EXPORT_MARK = '.nx';

function communityPathname(id, name, allowExport = true) {
	return `${COMMUNITY_PREFIX}${id}${allowExport === false ? NO_EXPORT_MARK : ''}--${encodeURIComponent(sanitizeSceneName(name))}.json`;
}

function splitIdMark(raw) {
	return raw.endsWith(NO_EXPORT_MARK)
		? { id: raw.slice(0, -NO_EXPORT_MARK.length), allowExport: false }
		: { id: raw, allowExport: true };
}

function normalizeBlobPathname(pathname) {
	if (!pathname) return '';
	try { return decodeURIComponent(String(pathname)); } catch { return String(pathname); }
}

function sameBlobPathname(a, b) {
	return normalizeBlobPathname(a) === normalizeBlobPathname(b);
}

function parseCommunityPathname(pathname) {
	if (!pathname || !pathname.startsWith(COMMUNITY_PREFIX) || !pathname.endsWith('.json')) return null;
	const base = pathname.slice(COMMUNITY_PREFIX.length, -'.json'.length);
	const sep = base.indexOf('--');
	if (sep < 0) {
		// Legacy / id-only pathname
		return { ...splitIdMark(base), name: 'Untitled' };
	}
	const { id, allowExport } = splitIdMark(base.slice(0, sep));
	const encoded = base.slice(sep + 2);
	let name = 'Untitled';
	try { name = decodeURIComponent(encoded) || name; } catch { /* keep default */ }
	return { id, name, allowExport };
}

function requireBlob(res) {
	if (!process.env.BLOB_READ_WRITE_TOKEN) {
		res.status(501).json({ error: 'Community uploads aren\'t configured on this server (no Blob store linked).' });
		return false;
	}
	return true;
}

async function blobPut(pathname, content, contentType) {
	const res = await fetch(`${BLOB_API_BASE}/${pathname}`, {
		method: 'PUT',
		headers: {
			Authorization: `Bearer ${process.env.BLOB_READ_WRITE_TOKEN}`,
			'x-api-version': '7',
			'x-content-type': contentType,
			'x-add-random-suffix': '0'
		},
		body: content
	});
	if (!res.ok) throw new Error(`Blob upload failed: ${res.status} ${await res.text()}`);
	return res.json();
}

async function blobList(prefix) {
	const res = await fetch(`${BLOB_API_BASE}?prefix=${encodeURIComponent(prefix)}`, {
		headers: {
			Authorization: `Bearer ${process.env.BLOB_READ_WRITE_TOKEN}`,
			'x-api-version': '7'
		}
	});
	if (!res.ok) throw new Error(`Blob list failed: ${res.status} ${await res.text()}`);
	return res.json();
}

async function blobDelete(url) {
	if (!url) return false;
	const res = await fetch(`${BLOB_API_BASE}/delete`, {
		method: 'POST',
		headers: {
			Authorization: `Bearer ${process.env.BLOB_READ_WRITE_TOKEN}`,
			'x-api-version': '7',
			'Content-Type': 'application/json'
		},
		body: JSON.stringify({ urls: [url] })
	});
	if (!res.ok) {
		// Best-effort: older tokens/stores may only accept DELETE ?url=
		const fallback = await fetch(`${BLOB_API_BASE}?url=${encodeURIComponent(url)}`, {
			method: 'DELETE',
			headers: {
				Authorization: `Bearer ${process.env.BLOB_READ_WRITE_TOKEN}`,
				'x-api-version': '7'
			}
		});
		if (!fallback.ok) {
			console.warn('Blob delete failed:', res.status, await res.text().catch(() => ''), fallback.status);
			return false;
		}
	}
	return true;
}

async function listCommunityBlobs() {
	const { blobs } = await blobList(COMMUNITY_PREFIX);
	const byId = new Map();
	for (const b of blobs || []) {
		const parsed = parseCommunityPathname(b.pathname);
		if (!parsed || !parsed.id) continue;
		const prev = byId.get(parsed.id);
		const uploadedAt = b.uploadedAt ? new Date(b.uploadedAt).getTime() : 0;
		if (!prev || uploadedAt >= prev._uploadedAtMs) {
			byId.set(parsed.id, {
				id: parsed.id,
				name: parsed.name,
				url: b.url,
				pathname: b.pathname,
				uploadedAt: b.uploadedAt,
				size: b.size,
				allowExport: parsed.allowExport !== false,
				_uploadedAtMs: uploadedAt
			});
		}
	}
	return [...byId.values()].sort((a, b) => b._uploadedAtMs - a._uploadedAtMs);
}

async function findCommunityBlob(id) {
	if (!SCENE_ID_RE.test(id)) return null;
	const scenes = await listCommunityBlobs();
	return scenes.find(s => s.id === id) || null;
}

async function readCommunitySceneRecord(meta) {
	const res = await fetch(meta.url);
	if (!res.ok) throw new Error(`Failed to fetch scene blob: ${res.status}`);
	const data = await res.json();
	return {
		...data,
		id: data.id || meta.id,
		name: sanitizeSceneName(data.name || meta.name),
		url: meta.url,
		pathname: meta.pathname,
		uploadedAt: meta.uploadedAt
	};
}

// Creation context (chat log + info log, see creationContext.js) rides in
// the upload as `creationContext` = { format, version, encoding, data, summary }.
// It is stored in its own blob so listing/opening a scene stays small, and the
// scene record keeps a stub that points at GET /api/community-scenes/:id/context.
// Vercel caps function request bodies at 4.5 MB; the client keeps the encoded
// context under 3 MB so scene + context fit in one upload.
const CONTEXT_PREFIX = 'community-scene-context/';
const CONTEXT_FORMAT = 'gs-creation-context';
const CONTEXT_MAX_CHARS = 20 * 1024 * 1024;
// Compact per-id metadata so the Community list can show descriptions and
// thumbnail URLs without fetching every scene body (or the image bytes).
const SCENE_META_PATH = 'community-scene-meta.json';

async function findBlobByPathname(pathname) {
	const { blobs } = await blobList(pathname);
	return (blobs || []).find(b => b.pathname === pathname) || null;
}

async function readSceneMetaIndex() {
	try {
		const b = await findBlobByPathname(SCENE_META_PATH);
		if (!b) return {};
		const r = await fetch(b.url);
		if (!r.ok) return {};
		const data = await r.json();
		return data && typeof data === 'object' && !Array.isArray(data) ? data : {};
	} catch {
		return {};
	}
}

async function updateSceneMeta(id, patch) {
	const index = await readSceneMetaIndex();
	const prev = index[id] && typeof index[id] === 'object' ? index[id] : {};
	const next = { ...prev, ...patch };
	const keep = next.description || next.hasThumbnail || next.genre || Number(next.version) > 1 || next.sceneMode || next.authorName || next.thumbMode || Number(next.thumbRev) > 0;
	if (!keep) delete index[id];
	else index[id] = next;
	await blobPut(SCENE_META_PATH, JSON.stringify(index), 'application/json');
	return index;
}

async function findThumbBlob(id) {
	const pathname = thumbPathname(id);
	const { blobs } = await blobList(pathname);
	return (blobs || []).find(b => b.pathname === pathname) || null;
}

function validCreationContext(cc) {
	return !!(cc && typeof cc === 'object' && cc.format === CONTEXT_FORMAT &&
		(cc.encoding === 'gzip-base64' ? typeof cc.data === 'string' : cc.encoding === 'json' && cc.data && typeof cc.data === 'object'));
}

function contextStub(cc, id, extra = {}) {
	return {
		format: CONTEXT_FORMAT,
		version: cc.version || 1,
		encoding: cc.encoding,
		stored: 'separate',
		url: `/api/community-scenes/${id}/context`,
		summary: cc.summary && typeof cc.summary === 'object' ? cc.summary : null,
		...extra
	};
}

app.post('/api/community-review', async (req, res) => {
	try {
		const body = req.body;
		if (!body || !Array.isArray(body.codeBlocks)) {
			return res.status(400).json({ error: 'Invalid scene data: missing codeBlocks array' });
		}
		const review = await reviewCommunityUpload(tokenEnv(), body.codeBlocks, requestClientIp(req), (_env, prompt, messages, maxTokens, backend) => callLLM(prompt, messages, maxTokens, backend), { rateLimit: false });
		if (!review || review.pass) {
			return res.json({ pass: true, model: review?.model || 'pre-scan', provider: review?.provider || null });
		}
		if (review.body?.code === 'security') {
			return res.status(review.status).json({
				pass: false,
				blocked: true,
				findings: review.body.findings || [],
				model: review.body.model || null,
				provider: review.body.provider || null,
				error: review.body.error,
			});
		}
		return res.status(review.status || 503).json({ pass: false, unavailable: true, error: 'Security check unavailable, try later.', code: 'verify_failed' });
	} catch (err) {
		return res.status(503).json({ pass: false, unavailable: true, error: 'Security check unavailable, try later.', code: 'verify_failed' });
	}
});

app.post('/api/community-scenes', async (req, res) => {
	if (!requireBlob(res)) return;
	try {
		const sceneData = req.body;
		if (!sceneData || !sceneData.codeBlocks || !Array.isArray(sceneData.codeBlocks)) {
			return res.status(400).json({ error: 'Invalid scene data: missing codeBlocks array' });
		}
		const review = await reviewCommunityUpload(tokenEnv(), sceneData.codeBlocks, requestClientIp(req), (_env, prompt, messages, maxTokens, backend) => callLLM(prompt, messages, maxTokens, backend));
		if (review && !review.pass) return res.status(review.status).json(review.body);
		const id = newSceneId();
		const name = sanitizeSceneName(sceneData.name);
		const now = new Date().toISOString();
		const { creationContext, allowExport: allowExportRaw, ownerKey: _k, ownerKeyHash: _h, isOwner: _o, thumbnail: thumbRaw, description: descRaw, genre: genreRaw, subGenre: subGenreRaw, ...sceneFields } = sceneData;
		const allowExport = allowExportFromBody(allowExportRaw);
		const ownerKey = newOwnerKey();
		const record = {
			...sceneFields,
			id,
			name,
			createdAt: sceneData.createdAt || now,
			updatedAt: now,
			allowExport,
			ownerKeyHash: await ownerKeyHash(ownerKey)
		};
		// Environment HDRI (see sceneHdri.js): keep a clean copy or drop it.
		delete record.environmentHdri;
		delete record.thumbnail;
		const hdri = environmentHdriForRecord(sceneData.environmentHdri, id);
		if (hdri) record.environmentHdri = hdri;
		// Atmosphere (colour, fog, lights). Null / invalid is omitted so a
		// load resets to the app defaults. See sceneEnvironment.js.
		delete record.environment;
		const environment = normalizeSceneEnvironment(sceneData.environment);
		if (environment) record.environment = environment;
		const description = sanitizeDescription(descRaw);
		if (description) record.description = description;
		else delete record.description;
		const tagged = sanitizeGenre({ genre: genreRaw, subGenre: subGenreRaw });
		if (tagged.error) return res.status(400).json({ error: tagged.error });
		applyGenreToRecord(record, tagged);
		stampSceneIdentity(record);
		const parsedThumb = parseThumbnailPayload(thumbRaw);
		let hasThumbnail = false;
		const previewMode = storedSceneMode(record);
		if (parsedThumb && parsedThumb.bytes) {
			await blobPut(thumbPathname(id), Buffer.from(parsedThumb.bytes), parsedThumb.contentType);
			record.thumbnail = thumbStub(id, { contentType: parsedThumb.contentType, size: parsedThumb.bytes.byteLength, ...(previewMode ? { mode: previewMode } : {}) });
			hasThumbnail = true;
		}
		await updateSceneMeta(id, { description: description || '', hasThumbnail, ...(previewMode && hasThumbnail ? { thumbMode: previewMode } : {}), ...genreListFields(record), ...listIdentityFields(record) });
		if (creationContext != null) {
			if (!validCreationContext(creationContext)) {
				return res.status(400).json({ error: 'Invalid creationContext' });
			}
			const encoded = JSON.stringify(creationContext);
			if (encoded.length > CONTEXT_MAX_CHARS) {
				return res.status(413).json({ error: 'Creation context is too large' });
			}
			const ctxBlob = await blobPut(`${CONTEXT_PREFIX}${id}.json`, encoded, 'application/json');
			record.creationContext = contextStub(creationContext, id, { blobUrl: ctxBlob.url, size: encoded.length });
		}
		record.version = 1;
		const pathname = communityPathname(id, name, allowExport);
		const blob = await blobPut(pathname, JSON.stringify(record), 'application/json');
		res.json({
			ok: true,
			url: blob.url,
			pathname: blob.pathname || pathname,
			scene: { id, name, uploadedAt: now, createdAt: record.createdAt, updatedAt: record.updatedAt, version: 1, size: blob.size, allowExport, description: description || '', ...genreListFields(record), ...listIdentityFields(record), ...listThumbFields(id, hasThumbnail) },
			allowExport,
			// Returned once; the uploader's browser keeps it to prove ownership.
			ownerKey,
			...sceneUrls(req, id)
		});
	} catch (error) {
		console.error('Community upload error:', error);
		res.status(500).json({ error: error.message });
	}
});

const communityReports = [];
app.post('/api/community-scenes/:id/report', async (req, res) => {
	const id = req.params.id;
	if (!SCENE_ID_RE.test(id)) return res.status(404).json({ error: 'Scene not found' });
	const findings = req.body?.findings;
	if (!Array.isArray(findings) || !findings.length) return res.status(400).json({ error: 'findings are required' });
	const incident = {
		id: `inc_${Date.now().toString(36)}`,
		sceneId: id,
		findings: findings.slice(0, 20),
		reporter: requestClientIp(req),
		createdAt: new Date().toISOString(),
	};
	communityReports.push(incident);
	res.json({ ok: true, id: incident.id, reviewStatus: 'reported' });
});

const COMMENT_BLOB_PREFIX = 'community-scene-comments/';

async function readCommentList(id) {
	try {
		const b = await findBlobByPathname(`${COMMENT_BLOB_PREFIX}${id}.json`);
		if (!b) return [];
		const r = await fetch(b.url);
		if (!r.ok) return [];
		const data = await r.json();
		return Array.isArray(data) ? data : [];
	} catch {
		return [];
	}
}

async function communityExtras(req, res) {
	if (!requireBlob(res)) return;
	try {
		const path = (req.path || '').replace(/\/+$/, '') || '/';
		const result = await handleCommunityExtras({
			method: req.method,
			path,
			body: req.body && typeof req.body === 'object' ? req.body : {},
			ip: requestClientIp(req),
			ownerKey: req.get(OWNER_KEY_HEADER) || '',
			getScene: async (id) => {
				const meta = await findCommunityBlob(id);
				if (!meta) return null;
				const record = await readCommunitySceneRecord(meta);
				if (meta.allowExport === false) record.allowExport = false;
				return record;
			},
			isOwner: (record, key) => isSceneOwner(record, key),
			loadComments: readCommentList,
			saveComments: async (id, list) => {
				await blobPut(`${COMMENT_BLOB_PREFIX}${id}.json`, JSON.stringify(list), 'application/json');
			},
			thumbState: async (id, record) => {
				const row = (await readSceneMetaIndex())[id] || {};
				const t = record && record.thumbnail;
				return {
					hasThumbnail: !!(row.hasThumbnail || (t && t.stored === 'separate')),
					mode: row.thumbMode || (t && t.mode) || '',
				};
			},
			saveThumbnail: async (id, record, parsed, mode) => {
				const row = (await readSceneMetaIndex())[id] || {};
				const had = !!(row.hasThumbnail || (record.thumbnail && record.thumbnail.stored === 'separate'));
				const rev = had ? (Number(row.thumbRev) || 0) + 1 : 0;
				await blobPut(thumbPathname(id), Buffer.from(parsed.bytes), parsed.contentType);
				await updateSceneMeta(id, {
					hasThumbnail: true,
					thumbRev: rev,
					thumbMode: mode,
					sceneMode: storedSceneMode(record) || mode,
				});
				const fields = versionedThumbFields(id, true, record.version, rev);
				return { thumbUrl: fields.thumbUrl, thumbRev: rev };
			},
		});
		if (!result) return res.status(404).json({ error: 'Not found' });
		res.status(result.status).json(result.body);
	} catch (error) {
		console.error('Community comments error:', error);
		res.status(500).json({ error: error.message });
	}
}

app.get('/api/community/:id/comments', communityExtras);
app.post('/api/community/:id/comments', communityExtras);
app.delete('/api/community/:id/comments/:commentId', communityExtras);
app.put('/api/community/:id/thumbnail', communityExtras);

app.get('/api/community-scenes', async (req, res) => {
	if (!requireBlob(res)) return;
	try {
		const listed = await listCommunityBlobs();
		const urls = (id) => sceneUrls(req, id);
		const metaIndex = await readSceneMetaIndex();
		let thumbIds = new Set();
		try {
			const { blobs: thumbs } = await blobList(THUMB_PREFIX);
			thumbIds = new Set((thumbs || []).map(b => (b.pathname || '').slice(THUMB_PREFIX.length)).filter(Boolean));
		} catch { /* listing thumbs is best-effort */ }
		const scenes = listed.map(s => {
			const meta = metaIndex[s.id] || {};
			const hasThumb = !!(meta.hasThumbnail || thumbIds.has(s.id));
			return {
				id: s.id,
				name: s.name,
				url: s.url,
				pathname: s.pathname,
				uploadedAt: s.uploadedAt,
				size: s.size,
				allowExport: s.allowExport !== false,
				description: descriptionForList(meta.description),
				...genreListFields(meta),
				...listIdentityFields(meta),
				...versionedThumbFields(s.id, hasThumb, meta.version, meta.thumbRev),
				...listItemTimestamps(s),
				version: uploadVersionOf(meta),
				...urls(s.id)
			};
		});
		res.json(pageCommunityList(scenes, req.query || {}));
	} catch (error) {
		console.error('Community list error:', error);
		res.status(500).json({ error: error.message });
	}
});

app.get('/api/community-scenes/:id', async (req, res) => {
	if (!requireBlob(res)) return;
	try {
		const meta = await findCommunityBlob(req.params.id);
		if (!meta) return res.status(404).json({ error: 'Scene not found' });
		const record = await readCommunitySceneRecord(meta);
		if (meta.allowExport === false) record.allowExport = false;
		const isOwner = await isSceneOwner(record, req.get(OWNER_KEY_HEADER));
		const pub = publicSceneRecord(record, { isOwner });
		pub.version = uploadVersionOf(record);
		const thumb = publicThumbnailField({ ...record, ...pub, id: meta.id });
		if (thumb) pub.thumbnail = thumb;
		else delete pub.thumbnail;
		if (pub.description == null) pub.description = descriptionForList(record.description);
		Object.assign(pub, genreListFields(record));
		const metaRow = (await readSceneMetaIndex())[meta.id] || {};
		pub.sceneMode = effectiveSceneMode(record.sceneMode ? record : { ...record, sceneMode: metaRow.sceneMode });
		pub.authorName = sanitizeDisplayName(record.authorName || metaRow.authorName) || '';
		const hasThumb = !!(record.thumbnail && record.thumbnail.stored === 'separate') || !!thumb || !!metaRow.hasThumbnail;
		if (!pub.thumbnail && metaRow.hasThumbnail) pub.thumbnail = thumbStub(meta.id, metaRow.thumbMode ? { mode: metaRow.thumbMode } : {});
		res.json({ ...pub, ...versionedThumbFields(meta.id, hasThumb, pub.version, metaRow.thumbRev || (record.thumbnail && record.thumbnail.rev)), ...sceneUrls(req, meta.id) });
	} catch (error) {
		console.error('Community get error:', error);
		res.status(500).json({ error: error.message });
	}
});

// Lazily loaded creation context for a community scene. Returns the full
// envelope { format, version, encoding, data, summary }. Records uploaded
// before the separate blob existed may still carry it inline.
app.get('/api/community-scenes/:id/context', async (req, res) => {
	if (!requireBlob(res)) return;
	try {
		const meta = await findCommunityBlob(req.params.id);
		if (!meta) return res.status(404).json({ error: 'Scene not found' });
		const record = await readCommunitySceneRecord(meta);
		const cc = record.creationContext;
		if (!cc) return res.status(404).json({ error: 'This scene has no creation context' });
		if (cc.data) return res.json(cc);
		if (!cc.blobUrl) return res.status(404).json({ error: 'Creation context missing' });
		const ctxRes = await fetch(cc.blobUrl);
		if (!ctxRes.ok) return res.status(502).json({ error: `Failed to fetch creation context: ${ctxRes.status}` });
		res.json(await ctxRes.json());
	} catch (error) {
		console.error('Community context get error:', error);
		res.status(500).json({ error: error.message });
	}
});

// Custom environment HDRI file of a community scene (environmentHdri.kind
// 'file'). The browser uploads the bytes right after the scene with
// PUT .../hdri; it is accepted once, only for a scene that declared a file
// HDRI, within HDRI_UPLOAD_WINDOW_MS of the upload. Vercel itself rejects
// request bodies over ~4.5 MB (413); the scene then opens with the default
// environment. Stored as its own blob: community-scene-hdri/{id}.
const HDRI_PREFIX = 'community-scene-hdri/';
const HDRI_UPLOAD_WINDOW_MS = 15 * 60 * 1000;

async function findHdriBlob(id) {
	const { blobs } = await blobList(`${HDRI_PREFIX}${id}`);
	return (blobs || []).find(b => b.pathname === `${HDRI_PREFIX}${id}`) || null;
}

app.put('/api/community-scenes/:id/hdri', express.raw({ type: () => true, limit: HDRI_FILE_MAX_BYTES }), async (req, res) => {
	if (!requireBlob(res)) return;
	try {
		const id = req.params.id;
		const meta = await findCommunityBlob(id);
		if (!meta) return res.status(404).json({ error: 'Scene not found' });
		const record = await readCommunitySceneRecord(meta);
		const hdri = record.environmentHdri;
		if (!hdri || hdri.kind !== 'file') return res.status(409).json({ error: 'This scene has no custom HDRI' });
		const age = Date.now() - new Date(record.updatedAt || record.createdAt || 0).getTime();
		if (!(age >= 0 && age <= HDRI_UPLOAD_WINDOW_MS)) return res.status(409).json({ error: 'HDRI upload window has closed' });
		if (await findHdriBlob(id)) return res.status(409).json({ error: 'HDRI already uploaded' });
		const body = Buffer.isBuffer(req.body) ? req.body : null;
		if (!body || !body.length) return res.status(400).json({ error: 'Empty HDRI' });
		const type = String(req.headers['content-type'] || '');
		const contentType = hdri.format === 'image' && /^image\/[a-z0-9.+-]+$/i.test(type) ? type : hdriContentType(hdri.format);
		const blob = await blobPut(`${HDRI_PREFIX}${id}`, body, contentType);
		res.json({ ok: true, size: body.length, url: hdri.url, blobUrl: blob.url });
	} catch (error) {
		if (error && error.type === 'entity.too.large') return res.status(413).json({ error: 'HDRI file is too large' });
		console.error('Community HDRI upload error:', error);
		res.status(500).json({ error: error.message });
	}
});

app.get('/api/community-scenes/:id/hdri', async (req, res) => {
	if (!requireBlob(res)) return;
	try {
		const id = req.params.id;
		if (!SCENE_ID_RE.test(id)) return res.status(404).json({ error: 'Scene not found' });
		const b = await findHdriBlob(id);
		if (!b) return res.status(404).json({ error: 'This scene has no stored HDRI' });
		const r = await fetch(b.url);
		if (!r.ok) return res.status(502).json({ error: `Failed to fetch HDRI: ${r.status}` });
		const buf = Buffer.from(await r.arrayBuffer());
		res.set('Content-Type', r.headers.get('content-type') || 'application/octet-stream');
		res.set('Cache-Control', 'public, max-age=86400');
		res.send(buf);
	} catch (error) {
		console.error('Community HDRI get error:', error);
		res.status(500).json({ error: error.message });
	}
});

async function serveCommunityThumb(req, res) {
	if (!requireBlob(res)) return;
	try {
		const id = req.params.id;
		if (!SCENE_ID_RE.test(id)) return res.status(404).json({ error: 'Scene not found' });
		const b = await findThumbBlob(id);
		if (b) {
			const r = await fetch(b.url);
			if (!r.ok) return res.status(502).json({ error: `Failed to fetch thumbnail: ${r.status}` });
			const buf = Buffer.from(await r.arrayBuffer());
			res.set('Content-Type', r.headers.get('content-type') || 'image/jpeg');
			res.set('Cache-Control', 'public, max-age=31536000, immutable');
			res.set('Access-Control-Allow-Origin', '*');
			if (req.method === 'HEAD') return res.status(200).end();
			return res.send(buf);
		}
		// Legacy inline data-URL on the scene record.
		const meta = await findCommunityBlob(id);
		if (meta) {
			const record = await readCommunitySceneRecord(meta);
			if (typeof record.thumbnail === 'string' && record.thumbnail.startsWith('data:image/')) {
				const parsed = parseThumbnailPayload(record.thumbnail);
				if (parsed && parsed.bytes) {
					res.set('Content-Type', parsed.contentType);
					res.set('Cache-Control', 'public, max-age=86400');
					res.set('Access-Control-Allow-Origin', '*');
					if (req.method === 'HEAD') return res.status(200).end();
					return res.send(Buffer.from(parsed.bytes));
				}
			}
		}
		return res.status(404).json({ error: 'This scene has no thumbnail' });
	} catch (error) {
		console.error('Community thumbnail get error:', error);
		res.status(500).json({ error: error.message });
	}
}

app.get('/api/community-scenes/:id/thumb', serveCommunityThumb);
app.head('/api/community-scenes/:id/thumb', serveCommunityThumb);
app.get('/api/scenes/:id/thumb', serveCommunityThumb);
app.head('/api/scenes/:id/thumb', serveCommunityThumb);

async function readCommunityHistory(id) {
	try {
		const b = await findBlobByPathname(historyBlobPath(id));
		if (!b) return [];
		const r = await fetch(b.url);
		if (!r.ok) return [];
		const data = await r.json();
		return Array.isArray(data) ? data : [];
	} catch {
		return [];
	}
}

// Last few replaced copies, beside the scene blob. Thumbnail bytes are
// copied; creation context and HDRI files are not (they can be megabytes).
async function archiveCommunityVersion(id, record) {
	const snap = previousVersionSnapshot(record);
	if (snap.hasThumbnail) {
		const b = await findThumbBlob(id);
		if (b) {
			const r = await fetch(b.url);
			if (r.ok) {
				const buf = Buffer.from(await r.arrayBuffer());
				const pathname = thumbHistoryBlobPath(id, snap.version);
				await blobPut(pathname, buf, r.headers.get('content-type') || 'image/jpeg');
				snap.thumbPath = pathname;
			} else snap.hasThumbnail = false;
		} else snap.hasThumbnail = false;
	}
	const { history, dropped } = pushPreviousVersion(await readCommunityHistory(id), snap);
	await blobPut(historyBlobPath(id), JSON.stringify(history), 'application/json');
	for (const old of dropped) {
		if (!old || !old.thumbPath) continue;
		const b = await findBlobByPathname(old.thumbPath);
		if (b) await blobDelete(b.url);
	}
}

// Replace the scene content of an existing upload. Same id and share link.
// Only the original uploader (x-gs-owner-key) may do this.
app.put('/api/community-scenes/:id', async (req, res) => {
	if (!requireBlob(res)) return;
	try {
		const id = req.params.id;
		if (!SCENE_ID_RE.test(id)) return res.status(404).json({ error: 'Scene not found' });
		const body = req.body;
		if (!body || !body.codeBlocks || !Array.isArray(body.codeBlocks)) {
			return res.status(400).json({ error: 'Invalid scene data: missing codeBlocks array' });
		}
		const review = await reviewCommunityUpload(tokenEnv(), body.codeBlocks, requestClientIp(req), (_env, prompt, messages, maxTokens, backend) => callLLM(prompt, messages, maxTokens, backend));
		if (review && !review.pass) return res.status(review.status).json(review.body);
		const meta = await findCommunityBlob(id);
		if (!meta) return res.status(404).json({ error: 'Scene not found' });
		const record = await readCommunitySceneRecord(meta);
		if (meta.allowExport === false) record.allowExport = false;
		const updateAuth = await authorizeSceneRename(record, req.get(OWNER_KEY_HEADER));
		if (!updateAuth.ok) return res.status(403).json({ error: 'Only the scene\'s creator can update it' });
		const split = splitCommunityUpdate(body);
		if (split.hasDescription && descriptionPayloadTooLarge(split.descRaw)) {
			return res.status(413).json({ error: 'Description is too large' });
		}
		let tagged = null;
		if (split.hasGenre) {
			const genreIn = split.genreRaw != null ? split.genreRaw : record.genre;
			const subIn = split.subGenreRaw != null ? split.subGenreRaw : record.subGenre;
			if (!String(genreIn || '').trim()) tagged = { genre: '', subGenre: '' };
			else {
				tagged = sanitizeGenre({ genre: genreIn, subGenre: subIn });
				if (tagged.error) return res.status(400).json({ error: tagged.error });
			}
		}
		let ctxEncoded = null;
		if (split.hasContext) {
			if (!validCreationContext(split.creationContext)) return res.status(400).json({ error: 'Invalid creationContext' });
			ctxEncoded = JSON.stringify(split.creationContext);
			if (ctxEncoded.length > CONTEXT_MAX_CHARS) return res.status(413).json({ error: 'Creation context is too large' });
		}
		const parsedThumb = parseThumbnailPayload(split.thumbRaw);
		const newThumb = parsedThumb && parsedThumb.bytes ? parsedThumb : null;
		await archiveCommunityVersion(id, record);
		const now = new Date().toISOString();
		const version = uploadVersionOf(record) + 1;
		const name = sanitizeSceneName(split.hasName ? body.name : record.name);
		const allowExport = split.hasAllowExport ? allowExportFromBody(split.allowExportRaw) : record.allowExport !== false;
		const next = {
			...split.cleanFields,
			id,
			name,
			createdAt: record.createdAt || createdAtGuessFromId(id) || record.updatedAt || now,
			updatedAt: now,
			version,
			allowExport,
			ownerKeyHash: record.ownerKeyHash,
		};
		delete next.thumbnail;
		delete next.environmentHdri;
		delete next.creationContext;
		delete next.environment;
		if (Object.prototype.hasOwnProperty.call(body, 'environment')) {
			const environment = normalizeSceneEnvironment(body.environment);
			if (environment) next.environment = environment;
		} else if (record.environment) {
			const kept = normalizeSceneEnvironment(record.environment);
			if (kept) next.environment = kept;
		}
		const description = split.hasDescription ? sanitizeDescription(split.descRaw) : (typeof record.description === 'string' ? record.description : '');
		if (description) next.description = description;
		if (tagged) applyGenreToRecord(next, tagged);
		else applyGenreToRecord(next, { genre: record.genre || '', subGenre: record.subGenre || '' });
		const hdriPlan = nextEnvironmentHdri(record, split, id);
		if (hdriPlan.bytes === 'clear') {
			const existing = await findHdriBlob(id);
			if (existing) await blobDelete(existing.url);
		}
		if (hdriPlan.hdri) next.environmentHdri = hdriPlan.hdri;
		stampSceneIdentity(next);
		let hasThumbnail = !!(record.thumbnail && record.thumbnail.stored === 'separate');
		const previewMode = storedSceneMode(next) || (record.thumbnail && record.thumbnail.mode) || '';
		if (newThumb) {
			await blobPut(thumbPathname(id), Buffer.from(newThumb.bytes), newThumb.contentType);
			next.thumbnail = versionedThumbStub(id, version, { contentType: newThumb.contentType, size: newThumb.bytes.byteLength, ...(previewMode ? { mode: previewMode } : {}) });
			hasThumbnail = true;
		} else if (hasThumbnail) {
			next.thumbnail = versionedThumbStub(id, version, {
				contentType: record.thumbnail.contentType,
				size: record.thumbnail.size,
				...(record.thumbnail.mode ? { mode: record.thumbnail.mode } : {}),
				...(record.thumbnail.rev ? { rev: record.thumbnail.rev } : {}),
			});
		}
		if (ctxEncoded != null) {
			const ctxBlob = await blobPut(`${CONTEXT_PREFIX}${id}.json`, ctxEncoded, 'application/json');
			next.creationContext = contextStub(split.creationContext, id, { blobUrl: ctxBlob.url, size: ctxEncoded.length });
		} else if (record.creationContext) next.creationContext = record.creationContext;
		const newPathname = communityPathname(id, name, allowExport);
		const blob = await blobPut(newPathname, JSON.stringify(next), 'application/json');
		if (!sameBlobPathname(meta.pathname, newPathname) && meta.url) await blobDelete(meta.url);
		await updateSceneMeta(id, { description: description || '', hasThumbnail, version, ...(previewMode && hasThumbnail ? { thumbMode: previewMode } : {}), ...genreListFields(next), ...listIdentityFields(next) });
		res.json({
			ok: true,
			url: blob.url,
			pathname: blob.pathname || newPathname,
			scene: { id, name, uploadedAt: now, createdAt: next.createdAt, updatedAt: now, version, size: blob.size, allowExport, description: description || '', ...genreListFields(next), ...versionedThumbFields(id, hasThumbnail, version) },
			allowExport,
			version,
			description: description || '',
			...genreListFields(next),
			...sceneUrls(req, id)
		});
	} catch (error) {
		console.error('Community update error:', error);
		res.status(500).json({ error: error.message });
	}
});

app.patch('/api/community-scenes/:id', async (req, res) => {
	if (!requireBlob(res)) return;
	try {
		const id = req.params.id;
		const meta = await findCommunityBlob(id);
		if (!meta) return res.status(404).json({ error: 'Scene not found' });
		if (req.body == null || (req.body.name == null && req.body.allowExport == null && req.body.description == null && req.body.genre == null && req.body.subGenre == null)) {
			return res.status(400).json({ error: 'Missing name' });
		}
		const record = await readCommunitySceneRecord(meta);
		if (meta.allowExport === false) record.allowExport = false;
		// Rename, export setting, and other updates require the signed-in owner.
		// Anonymous and legacy scenes have no owner id, so those updates are 403.
		if (req.body.name != null || req.body.allowExport != null) {
			const renameAuth = await authorizeSceneRename(record, req.get(OWNER_KEY_HEADER));
			if (!renameAuth.ok) return res.status(403).json({ error: req.body.name != null ? renameAuth.error : 'Only the scene\'s creator can change its export setting' });
		}
		if (req.body.description != null) {
			if (descriptionPayloadTooLarge(req.body.description)) {
				return res.status(413).json({ error: 'Description is too large' });
			}
			if (!descriptionPatchLimit(requestClientIp(req))) {
				return res.status(429).json({ error: 'Too many description updates, try again in a minute' });
			}
		}
		const name = req.body.name != null ? sanitizeSceneName(req.body.name) : sanitizeSceneName(record.name);
		record.name = name;
		record.id = id;
		if (req.body.allowExport != null) record.allowExport = allowExportFromBody(req.body.allowExport);
		if (req.body.description != null) {
			const description = sanitizeDescription(req.body.description);
			if (description) record.description = description;
			else delete record.description;
		}
		if (req.body.genre != null || req.body.subGenre != null) {
			const genreIn = req.body.genre != null ? req.body.genre : record.genre;
			const subIn = req.body.subGenre != null ? req.body.subGenre : record.subGenre;
			if (!String(genreIn || '').trim()) {
				applyGenreToRecord(record, { genre: '', subGenre: '' });
			} else {
				const tagged = sanitizeGenre({ genre: genreIn, subGenre: subIn });
				if (tagged.error) return res.status(400).json({ error: tagged.error });
				applyGenreToRecord(record, tagged);
			}
		}
		record.updatedAt = new Date().toISOString();
		const allowExport = exportAllowed(record);
		const newPathname = communityPathname(id, name, allowExport);
		const blob = await blobPut(newPathname, JSON.stringify(record), 'application/json');
		if (!sameBlobPathname(meta.pathname, newPathname) && meta.url) {
			await blobDelete(meta.url);
		}
		const hasThumb = !!(record.thumbnail && record.thumbnail.stored === 'separate');
		await updateSceneMeta(id, { description: descriptionForList(record.description), hasThumbnail: hasThumb, version: uploadVersionOf(record), ...genreListFields(record) });
		res.json({
			ok: true,
			url: blob.url,
			pathname: blob.pathname || newPathname,
			scene: { id, name, uploadedAt: record.updatedAt, createdAt: record.createdAt || null, updatedAt: record.updatedAt, version: uploadVersionOf(record), size: blob.size, allowExport, description: descriptionForList(record.description), ...genreListFields(record), ...versionedThumbFields(id, hasThumb, record.version) },
			allowExport,
			description: descriptionForList(record.description),
			...genreListFields(record),
			...sceneUrls(req, id)
		});
	} catch (error) {
		console.error('Community rename error:', error);
		res.status(500).json({ error: error.message });
	}
});

async function deleteBlobsByPathnames(pathnames) {
	for (const pathname of pathnames) {
		if (!pathname) continue;
		const b = await findBlobByPathname(pathname);
		if (b) await blobDelete(b.url);
	}
}

/** Drop the scene record and every blob stored beside it. */
async function deleteCommunitySceneAssets(id, meta) {
	const { blobs } = await blobList(COMMUNITY_PREFIX);
	for (const b of blobs || []) {
		const parsed = parseCommunityPathname(b.pathname);
		if (parsed && parsed.id === id) await blobDelete(b.url);
	}
	if (meta && meta.url) await blobDelete(meta.url);
	await deleteBlobsByPathnames([
		thumbPathname(id),
		`${CONTEXT_PREFIX}${id}.json`,
		`${HDRI_PREFIX}${id}`,
		historyBlobPath(id),
		`${COMMENT_BLOB_PREFIX}${id}.json`,
	]);
	try {
		const { blobs: histThumbs } = await blobList(`${THUMB_HISTORY_BLOB_PREFIX}${id}-v`);
		for (const b of histThumbs || []) await blobDelete(b.url);
	} catch { /* history thumbs are best-effort if listing fails */ }
	const index = await readSceneMetaIndex();
	if (index[id]) {
		delete index[id];
		await blobPut(SCENE_META_PATH, JSON.stringify(index), 'application/json');
	}
}

// Only the original uploader (x-gs-owner-key) may delete a Community scene.
// Legacy records with no ownerKeyHash cannot be deleted by anyone.
app.delete('/api/community-scenes/:id', async (req, res) => {
	if (!requireBlob(res)) return;
	try {
		const id = req.params.id;
		if (!SCENE_ID_RE.test(id)) return res.status(404).json({ error: 'Scene not found' });
		const meta = await findCommunityBlob(id);
		if (!meta) return res.status(404).json({ error: 'Scene not found' });
		const record = await readCommunitySceneRecord(meta);
		const auth = await authorizeSceneDelete(record, req.get(OWNER_KEY_HEADER));
		if (!auth.ok) return res.status(auth.status).json({ error: auth.error });
		await deleteCommunitySceneAssets(id, meta);
		res.json({ ok: true, id });
	} catch (error) {
		console.error('Community delete error:', error);
		res.status(500).json({ error: error.message });
	}
});


// Community themes (editor chrome), same Blob pattern as community-scenes.
const THEME_PREFIX = 'community-themes/';

function themePathname(id, name) {
	return `${THEME_PREFIX}${id}--${encodeURIComponent(sanitizeSceneName(name))}.json`;
}

function parseThemePathname(pathname) {
	if (!pathname || !pathname.startsWith(THEME_PREFIX) || !pathname.endsWith('.json')) return null;
	const base = pathname.slice(THEME_PREFIX.length, -'.json'.length);
	const sep = base.indexOf('--');
	if (sep < 0) return { id: base, name: 'Untitled' };
	const id = base.slice(0, sep);
	const encoded = base.slice(sep + 2);
	let name = 'Untitled';
	try { name = decodeURIComponent(encoded) || name; } catch { /* keep */ }
	return { id, name };
}

async function listThemeBlobs() {
	const { blobs } = await blobList(THEME_PREFIX);
	const byId = new Map();
	for (const b of blobs || []) {
		const parsed = parseThemePathname(b.pathname);
		if (!parsed || !parsed.id) continue;
		const uploadedAt = b.uploadedAt ? new Date(b.uploadedAt).getTime() : 0;
		const prev = byId.get(parsed.id);
		if (!prev || uploadedAt >= prev._uploadedAtMs) {
			byId.set(parsed.id, {
				id: parsed.id,
				name: parsed.name,
				url: b.url,
				pathname: b.pathname,
				uploadedAt: b.uploadedAt,
				size: b.size,
				_uploadedAtMs: uploadedAt
			});
		}
	}
	return [...byId.values()].sort((a, b) => b._uploadedAtMs - a._uploadedAtMs);
}

async function findThemeBlob(id) {
	if (!SCENE_ID_RE.test(id)) return null;
	const themes = await listThemeBlobs();
	return themes.find(t => t.id === id) || null;
}

async function readThemeRecord(meta) {
	const res = await fetch(meta.url);
	if (!res.ok) throw new Error(`Failed to fetch theme blob: ${res.status}`);
	const data = await res.json();
	return {
		...data,
		id: data.id || meta.id,
		name: sanitizeSceneName(data.name || meta.name),
		url: meta.url,
		pathname: meta.pathname,
		uploadedAt: meta.uploadedAt
	};
}

function sanitizeThemePayload(body) {
	const name = sanitizeSceneName(body?.name);
	const cssVars = (body?.cssVars && typeof body.cssVars === 'object' && !Array.isArray(body.cssVars))
		? body.cssVars
		: null;
	if (!cssVars || Object.keys(cssVars).length === 0) {
		return { error: 'Invalid theme: cssVars object required' };
	}
	// Only allow --* keys with string values (no arbitrary injection beyond CSS values).
	const cleaned = {};
	for (const [k, v] of Object.entries(cssVars)) {
		if (typeof k !== 'string' || !k.startsWith('--')) continue;
		if (typeof v !== 'string') continue;
		cleaned[k.slice(0, 64)] = String(v).slice(0, 500);
	}
	if (Object.keys(cleaned).length === 0) {
		return { error: 'Invalid theme: no usable cssVars' };
	}
	let customCSS = '';
	if (typeof body.customCSS === 'string') {
		customCSS = body.customCSS.slice(0, 8000);
	}
	return { name, cssVars: cleaned, customCSS };
}

app.post('/api/community-themes', async (req, res) => {
	if (!requireBlob(res)) return;
	try {
		const cleaned = sanitizeThemePayload(req.body);
		if (cleaned.error) return res.status(400).json({ error: cleaned.error });
		const id = newSceneId();
		const now = new Date().toISOString();
		const record = {
			id,
			name: cleaned.name,
			cssVars: cleaned.cssVars,
			customCSS: cleaned.customCSS || '',
			createdAt: req.body?.createdAt || now,
			updatedAt: now
		};
		const pathname = themePathname(id, cleaned.name);
		const blob = await blobPut(pathname, JSON.stringify(record), 'application/json');
		res.json({
			ok: true,
			url: blob.url,
			pathname: blob.pathname || pathname,
			theme: { id, name: cleaned.name, uploadedAt: now, createdAt: record.createdAt, updatedAt: record.updatedAt, size: blob.size }
		});
	} catch (error) {
		console.error('Theme upload error:', error);
		res.status(500).json({ error: error.message });
	}
});

app.get('/api/community-themes', async (req, res) => {
	if (!requireBlob(res)) return;
	try {
		const listed = await listThemeBlobs();
		const themes = listed.map(t => ({
			id: t.id,
			name: t.name,
			url: t.url,
			pathname: t.pathname,
			uploadedAt: t.uploadedAt,
			size: t.size,
			...listItemTimestamps(t)
		}));
		res.json({ themes });
	} catch (error) {
		console.error('Theme list error:', error);
		res.status(500).json({ error: error.message });
	}
});

app.get('/api/community-themes/:id', async (req, res) => {
	if (!requireBlob(res)) return;
	try {
		const meta = await findThemeBlob(req.params.id);
		if (!meta) return res.status(404).json({ error: 'Theme not found' });
		const record = await readThemeRecord(meta);
		res.json(record);
	} catch (error) {
		console.error('Theme get error:', error);
		res.status(500).json({ error: error.message });
	}
});

app.patch('/api/community-themes/:id', async (req, res) => {
	if (!requireBlob(res)) return;
	try {
		const id = req.params.id;
		const meta = await findThemeBlob(id);
		if (!meta) return res.status(404).json({ error: 'Theme not found' });
		if (req.body == null || req.body.name == null) {
			return res.status(400).json({ error: 'Missing name' });
		}
		const name = sanitizeSceneName(req.body.name);
		const record = await readThemeRecord(meta);
		record.name = name;
		record.id = id;
		record.updatedAt = new Date().toISOString();
		const newPathname = themePathname(id, name);
		const blob = await blobPut(newPathname, JSON.stringify(record), 'application/json');
		if (!sameBlobPathname(meta.pathname, newPathname) && meta.url) {
			await blobDelete(meta.url);
		}
		res.json({
			ok: true,
			url: blob.url,
			pathname: blob.pathname || newPathname,
			theme: { id, name, uploadedAt: record.updatedAt, createdAt: record.createdAt || null, updatedAt: record.updatedAt, size: blob.size }
		});
	} catch (error) {
		console.error('Theme rename error:', error);
		res.status(500).json({ error: error.message });
	}
});

// Pretty share URLs: /s/:id is display-only, /e/:id opens the editor with that scene.
// <base href="/"> in index.html keeps ./main.js and vendor_modules resolving from root.
function sendAppIndex(_req, res) {
	res.sendFile(join(__dirname, 'index.html'));
}
// A scene with exports off gets frame-ancestors 'self' on /s and /e so its
// share links can't be iframed on other sites.
async function shareRouteRecordMeta(id) {
	if (!process.env.BLOB_READ_WRITE_TOKEN || !SCENE_ID_RE.test(id)) return null;
	try { return await findCommunityBlob(id); } catch { return null; }
}
async function sendShareIndex(req, res) {
	const meta = await shareRouteRecordMeta(req.params.id);
	if (meta && meta.allowExport === false) res.set('Content-Security-Policy', 'frame-ancestors \'self\'');
	sendAppIndex(req, res);
}
app.get('/s/:id', sendShareIndex);
app.get('/e/:id', sendShareIndex);
// Embedding was removed: old /embed/:id iframes and links go to the scene's
// view-only share link (see legacyEmbedRedirectPath in sceneExportPolicy.js).
app.get('/embed/:id', (req, res) => {
	res.set('Cache-Control', 'no-store');
	res.redirect(302, legacyEmbedRedirectPath(req.params.id));
});

// Get local network IP for Quest 3 connection
function getLocalIP() {
	const nets = networkInterfaces();
	for (const name of Object.keys(nets)) {
		for (const net of nets[name]) {
			if (net.family === 'IPv4' && !net.internal) {
				return net.address;
			}
		}
	}
	return 'localhost';
}

// Generate (and cache to disk) a self-signed cert covering localhost + the
// current LAN IP, so a WebXR-capable HTTPS origin is available for the
// Quest browser without needing a real certificate. Re-generated whenever
// the cached cert doesn't cover the machine's current LAN IP (e.g. it
// changed networks) or is missing.
async function getOrCreateCert(localIP) {
	const certDir = join(__dirname, 'certs');
	const keyPath = join(certDir, 'key.pem');
	const certPath = join(certDir, 'cert.pem');
	const metaPath = join(certDir, 'meta.json');

	if (fs.existsSync(keyPath) && fs.existsSync(certPath) && fs.existsSync(metaPath)) {
		try {
			const meta = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
			if (meta.localIP === localIP) {
				return {
					key: fs.readFileSync(keyPath, 'utf8'),
					cert: fs.readFileSync(certPath, 'utf8'),
				};
			}
		} catch {
			// fall through to regenerate
		}
	}

	console.log('\x1b[36mGenerating self-signed HTTPS certificate...\x1b[0m');
	const attrs = [{ name: 'commonName', value: localIP }];
	const notAfterDate = new Date();
	notAfterDate.setFullYear(notAfterDate.getFullYear() + 10);
	const pems = await selfsigned.generate(attrs, {
		notAfterDate,
		algorithm: 'sha256',
		keySize: 2048,
		extensions: [
			{
				name: 'subjectAltName',
				altNames: [
					{ type: 2, value: 'localhost' },   // DNS
					{ type: 7, ip: '127.0.0.1' },       // IP
					{ type: 7, ip: localIP },           // IP
				],
			},
		],
	});

	fs.mkdirSync(certDir, { recursive: true });
	fs.writeFileSync(keyPath, pems.private);
	fs.writeFileSync(certPath, pems.cert);
	fs.writeFileSync(metaPath, JSON.stringify({ localIP }));

	return { key: pems.private, cert: pems.cert };
}

// On Vercel, the platform already terminates TLS with a real (non-self-signed)
// certificate and invokes this file as a request handler directly - there's no
// self-signed cert to generate and nothing to .listen() on. Only do the local
// HTTPS-server dance when actually running via `node server.js` / run.py.
if (!process.env.VERCEL) {
	const localIP = getLocalIP();

	const { key, cert } = await getOrCreateCert(localIP);
	const server = https.createServer({ key, cert }, app);

	server.listen(PORT, '0.0.0.0', () => {
		console.log('\n\x1b[32m=== Claude VR Chat Server ===\x1b[0m\n');
		console.log(`Local:   https://localhost:${PORT}`);
		console.log(`Network: https://${localIP}:${PORT}`);
		console.log(`Agent:   https://localhost:${PORT}/api/agent`);
		console.log('\n\x1b[36mOpen the Network URL on your Quest 3 browser.\x1b[0m');
		console.log('\x1b[33mNote: Both devices must be on the same WiFi network.\x1b[0m');
		console.log('\x1b[33mSelf-signed certificate: the browser will warn on first');
		console.log('visit — accept/proceed once to continue ("Advanced" > "Proceed").\x1b[0m');
		console.log();
	});
}

export default app;
