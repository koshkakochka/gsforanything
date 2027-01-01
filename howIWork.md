# How GS Works

An overview of the program: what it is, how the pieces fit together, and how a
request flows from your voice/keyboard through Claude and back into the 3D scene.

## What it is

GS is a **WebXR (Meta Quest) app that lets you talk to Claude
inside VR and have Claude modify the 3D scene live**. You type or speak a
request; Claude replies in a floating chat panel and can emit code that runs
immediately in the scene (spawning objects, animating them, injecting UI).

Three moving parts:

1. **`run.py`** — a Python launcher that starts/stops the web server and injects
   your Claude API key.
2. **`site-source/server.js`** — a small Node/Express server that serves the app
   and proxies requests to the Anthropic API (so the key never reaches the
   browser).
3. **`site-source/index.html` + `main.js`** — the browser-side WebXR app
   (Three.js) that renders the scene, panels, and handles all input.

```
  you ── run.py ──► node server.js ──► serves the web app to the Quest browser
                         │
                         └── /api/chat, /api/fix-code ──► api.anthropic.com
                                                          (Claude)
  Quest browser (index.html + main.js, Three.js WebXR)
      ▲  renders scene · panels · HUD · handles controllers/mic
      └── talks only to the local server, never directly to Anthropic
```

The AI loop above is the cloud-model path (and Ollama). A second path treats GS itself as the API and the external tool as the model.

## External agent (the site is the API)

Claude Code, Grok Build, GrokBot, or any other tool can join the live chat. The headset still renders the scene and runs `vr-exec` blocks. The tool writes the replies, so GS does not spend a cloud API key for that turn. The Model menu lists **External agent** next to the existing Claude, OpenAI, xAI, and Ollama entries. Those stay available and stay the default unless `LLM_BACKEND` says otherwise.

1. The GS window creates a session (`POST /api/agent/sessions`) and shows a pairing code.
2. The tool exchanges the code once (`POST /api/agent/pair`) for an agent token.
3. The person talks in the chat. In External agent mode that line is queued for the tool instead of `/api/chat`. The window long-polls `GET /api/agent/sessions/:id/events`.
4. The tool posts an assistant message. GS shows it and runs `vr-exec` blocks the same way it runs a cloud reply. Code errors are posted back as system messages for the tool to fix.
5. The window publishes a scene snapshot (`PUT .../scene`: object names, positions, recent code). The tool reads it with `GET .../scene`.
6. The Chatbots tab uses the same pairing. Chatbot turns carry `botId` so the agent can reply to the right bot.

The installable skill is `skills/gsforanything/` (`SKILL.md` plus `scripts/gs-agent.mjs`). It covers Claude Code, Grok Build, and GrokBot. On the local server the session lives in that process. On Cloudflare it lives in the `AgentHub` Durable Object. See `worker/README.md`.

## File map

| Path | Role |
| --- | --- |
| `run.py` | Launcher: `start`/`stop`/`status`/`restart`, API-key resolution, streams server output. |
| `site-source/server.js` | Express server: static hosting + `/api/chat`, `/api/fix-code`, `/api/save-scene`, `/api/load-scene`. Holds the system prompts. |
| `site-source/index.html` | DOM shell + styles: chat overlay (input/MIC/Send), status pill, `#ui-toggle`, export modal, and the WebXR `overlay-root`. |
| `site-source/main.js` | The whole client app: scene setup, panels, input, speech, locomotion, and the vr-exec execution engine. |
| `site-source/tts.js` | `GS.tts`: Grok Voice when that dependency is on, otherwise speechSynthesis or meSpeak. |
| `site-source/stt.js` | `GS.stt`: Grok Voice STT when that dependency is on, otherwise in-browser Whisper. |
| `site-source/youtubeScene.js` | `GS.youtube`: IFrame Player helpers and Data API calls when that dependency is on. |
| `site-source/imageGenScene.js` | `GS.imageGen`: generate and edit images when that dependency is on. |
| `worker/voiceApi.js` | Server proxy for `/api/tts` and `/api/stt`. `XAI_API_KEY` never reaches the browser. |
| `worker/youtubeApi.js` | Server proxy for `/api/youtube`. `YOUTUBE_API_KEY` never reaches the browser. The IFrame Player API needs no key. |
| `worker/imageGenApi.js` | Server proxy for `/api/image-gen`. `OPENAI_API_KEY` never reaches the browser. Model id is `gpt-image-2.5-flare`. |
| `site-source/chatPrompt.js` | Chat → Prompt: the editable Scene chat prompt. Loads the default from `/api/prompts`, keeps a saved edit in `localStorage` (`gs.customChatPrompt.v1`) and adds it to `/api/chat` requests as `systemPrompt` (Scene chat and community merges; Ollama gets it directly). Shows the required technical section and the read-only fix-code / theme prompts. |
| `site-source/agentHub.js` | In-memory session hub for the external-agent API (pairing code, transcript, scene snapshot, long-poll). |
| `site-source/agentApi.js` | HTTP routes under `/api/agent`, shared by `server.js` and the Worker. |
| `site-source/agentLink.js` | Browser client: pairing row, long-poll, hands agent replies to the chat. Chatbots use the same pairing. |
| `skills/gsforanything/` | Skill for Claude Code, Grok Build, and GrokBot (`SKILL.md`, `scripts/gs-agent.mjs`). |
| `worker/agentHubObject.js` | Durable Object that persists the same hub on Cloudflare. |
| `site-source/vrWindows.js` | The one VR window path: DOM element → `htmlInCanvas.js` paint → textured plane, plus ray hover/click/drag/scroll and text-field focus for the menu, keyboard and HUD windows. |
| `site-source/htmlInCanvas.js` | Paints a live DOM subtree into a 2D canvas for the VR windows. Prefers the WICG HTML-in-Canvas API (`drawElementImage`) when the browser has it, and falls back to a DOM walker that samples the same node. |
| `site-source/sceneGenre.js` | Community genre + sub-genre list, sanitizer, and the shared picker used by the Publish modal and every Community tile. The Genres tab filters the grid with All / Uncategorized / genre / sub-genre. Stored on scene metadata (Worker KV and Vercel); older scenes are uncategorized. |
| `site-source/sceneEnvironment.js` | Atmosphere saved with a scene and the `GS.environment` helpers: background colour, HDRI presets (CC0 Poly Haven 1k), fog, default light intensities, tone-mapping exposure. |
| `site-source/exporter.js` | Share tab + 3D export: collects user content (plus the scene code's directional/point/spot lights; not GS's default rig, ambient or hemisphere), GLB and self-contained .gltf (GLTFExporter, KHR_lights_punctual), binary FBX 7.4 writer, OBJ+MTL+textures .zip, Blender .zip (.glb + `open_in_blender.py`), the export dialog and the Share tab content. Share link reuses main.js `shareCurrentScene()` → the Community share modal / upload flow. In VR the Share tab is used as-is inside the menu window. |
| `site-source/webglGuard.js` | Creates the one WebGLRenderer: if the browser refuses WebGL it shows a "3D graphics are unavailable" page; on context loss it waits for one restore, then stops with a Reload button instead of looping. |
| `site-source/mrc.js` | PCVR Mixed Reality Capture: calibrated external camera, HMD depth-plane split, Quad-View / webcam composite / spectator output, SteamVR `externalcamera.cfg`. Off by default. |
| `site-source/threejsAddons/ARButton.js` | Enter-session button; requests the immersive WebXR session with `local-floor` + `dom-overlay`. |
| `site-source/node_modules/three` | Three.js (loaded via the import map in `index.html`). |

## Startup & configuration

- **Launch:** `python run.py --api-key sk-ant-...` (or `--api-key-file`, or the
  `CLAUDE_API_KEY` env var, or an interactive hidden prompt). The launcher passes
  the key to the Node child **only** via its environment; it's never written to
  disk or logged. `run.py restart` stops then starts.
- **Server:** `server.js` reads `CLAUDE_API_KEY` from the environment (exits if
  missing), serves `site-source/` statically, and prints a `Local:` and
  `Network:` URL. Open the **Network URL** in the Quest browser (both devices on
  the same Wi-Fi). `PORT` defaults to 3000.

## The AI loop (chat → code → scene)

1. You send a message (typed, spoken, or via the headset system keyboard). `sendMessage`
   in `main.js` sets the loading state, shows **"Claude is thinking..."**, and
   POSTs the conversation to `/api/chat`.
2. `server.js` forwards it to Anthropic with the **`claude-sonnet-5`** model and a
   system prompt (`SYSTEM_PROMPT`) that teaches Claude the scene's globals and
   coordinate system. The key stays server-side.
   If you edited the prompt in **Chat → Prompt**, the request carries it as
   `systemPrompt` (max 40,000 characters); the server uses it instead of
   `SYSTEM_PROMPT` and always appends `CHAT_PROMPT_REQUIRED`, a short
   non-editable section (vr-exec blocks, globals, floor / facing, editor
   settings note) so scene code keeps running. Reset to default deletes the
   edit. The default prompt includes a photorealistic lighting and materials
   section (one motivated shadow-casting key light, weak fill and ambient,
   RoomEnvironment reflections, ACES tone mapping, physical intensities, PBR
   material values, colour spaces, VR limits). GS's own default lights are named
   `gsDefaultAmbient` and `gsDefaultKey` so scene code can dim them.
3. Claude's reply is shown in the chat panel. Any fenced ` ```vr-exec ` code
   blocks are extracted (`parseVrExecBlocks`) and executed in order.
4. **Execution** (`executeVrCode`): the code runs inside an `AsyncFunction` with
   these injected globals — `THREE`, `scene`, `camera`, `renderer`, `document`,
   `hud`. So `scene.add(obj)` drops objects into the world.
5. **Auto-fix:** if a block throws, the app sends the failing code + error to
   `/api/fix-code` (a second Claude call with `FIX_CODE_PROMPT`) and retries up to
   3 times, reporting the outcome in chat.

### Scene atmosphere (colour, HDRI, lights)

Chat code sets the time of day with `GS.environment` (also `gs.environment`). It goes through the Environment tab, so Select Color, the HDRI preset buttons, the URL, intensity, rotation, and Use as background stay in sync.

- `GS.environment.setColor('#0b1530')` — 3D clear colour, the VR sky when no HDRI is showing, and the flat 2D page background.
- `await GS.environment.setHDRI('night', { intensity: 0.35, rotation: 0, background: true })` — a preset id or an https equirectangular URL. Presets (CC0, Poly Haven, 1k): `day`, `sunset`, `night`, `night-park`.
- `GS.environment.clearHDRI()`, `setLights({ ambient, sun, exposure })`, `setFog({ color, near, far })` or `{ color, density }` or `null`, `setExposure(n)`, `get()`, `reset()`.

Night is a dark navy plus the `night` or `night-park` preset and dimmer default lights. Sunset uses `sunset`. A scene file stores `environment` (colour, fog, lights, exposure, preset, intensity, rotation) and `environmentHdri` (the URL). Loading a scene that doesn't set one restores the default colour, fog, and lights; a previous scene's HDRI is dropped and the viewer's own saved URL comes back if they have one. External agents can call the `gs_environment` MCP tool, which posts the same `vr-exec`. `gs_scene` includes the current atmosphere.

### Environment, Dependencies & game controllers

- **Dependencies tab** lists THREE.js r180 (built in), **ammo.js** (off by
  default), **p5.js 1.11.13** (off by default), In-browser TTS, Grok Voice,
  Tripo AI, **YouTube API** and **Image generation (gpt-image-2.5-flare)** (all off by default). The loader is a classic
  `<script>` in `index.html` that runs before `main.js` and injects a script
  tag for each library that is on (choices saved in `localStorage`
  `gs.dependencies`). ammo.js comes from the vendored
  `vendor_modules/three/examples/jsm/libs/ammo.wasm.js` with a jsDelivr
  fallback; p5.js from jsDelivr with an unpkg fallback. YouTube stays lazy:
  the IFrame Player script loads on first `GS.youtube.createPlayer`, and
  Data API calls go through `/api/youtube`. Image generation stays lazy:
  `/api/image-gen` is called on the first `GS.imageGen.generate`.
- Scene code gets libraries with `await gsRequire('ammo' | 'p5' | 'three' | 'tts' | 'stt' | 'voice' | 'tripo' | 'youtube' | 'imageGen')`
  (ammo.js is initialised once and cached), so saved scenes still work if a
  library is switched off.
- **Environment → 2D / 3D** (`gs.sceneEnvironment`): 2D → p5.js or blank
  canvas, 3D → THREE.js (default) or raw WebGL. 2D/WebGL content goes on an
  in-scene panel via `gsCreateCanvasSurface()` / `gsCreateP5Surface()`, so it
  also shows in a headset.
- Every `/api/chat` request adds a short "[GS editor settings]" note to the
  newest user message (only on the copy that is sent), with the environment,
  which dependencies are on, the ammo.js physics recipe and the `gsGamepad`
  API. `/api/fix-code` sends the same note as `sceneContext`. This works on
  hosts whose system prompt has not been updated yet.
- **Phones** (`html.gs-phone`: touch screen, short side <= 600px; set in
  main.js): 44px tap targets, one scrollable tab row, attach / camera / mic /
  history behind a "+" button, landscape panel on the left with the dock on
  the right. While the on-screen keyboard is up (`html.gs-kb` / `gs-kb-chat`,
  detected from `visualViewport`), the panel fills the area above the keyboard
  with just the messages (or Code editor) and the input row; the dock, tabs,
  Hide UI and joysticks hide, and the canvas is not resized. Desktop and VR
  are unaffected. Test: `test-harness/mobile-layout`.
- **Desktop camera controls** (`site-source/cameraControls.js`): the stock
  three.js r180 addons from `vendor_modules/three/examples/jsm/controls/`:
  Map (MapControls, default, target at the origin), Orbit (OrbitControls),
  Fly (FlyControls), First person (PointerLockControls + WASD as in
  the three.js pointerlock example) and Off, picked in the Controls tab. Only
  focused text fields block keys; VR uses head tracking. Scenes see
  `window.gsControls` / `window.controls` / `window.gsOrbit`.
- **Key remapping** (`site-source/controlBindings.js`, Controls → Camera):
  every keyboard action of Map, Orbit, Fly and First person has a primary and
  an alternate key field (click it and press the key; phone soft keyboards
  can type a name like `W`, `ArrowUp`, `Space`, `Shift`). Keys are stored as `KeyboardEvent.code`; a pressed key is
  translated to the stock key of its action before it reaches the stock
  three.js control, so the defaults behave exactly as before. Duplicate keys
  in a style are refused with a notice ("W is already Move forward"), so a
  key pressed into a focused field can't silently take another action's key;
  Reset to defaults per style. Mouse / touch gestures are listed read-only.
  A key field captures the pressed key (letters too, by `code`) and gives
  focus back at once; a press anywhere outside it releases it too. Clearing
  every key of an action restores its defaults. The mode help text shows the
  keys as bound now. Saved per style in localStorage `gs.controlKeys.v3`
  (validated on load: names like `d` become `KeyD`, blank actions fall back
  to their defaults, a key saved on two actions stays on the first and the
  other gets its default back; the v1 / v2 layouts of the dev builds are
  dropped). Not in scenes: a keyboard preference, like the camera mode. Scenes read them
  with `gsControls.keyBindings(mode)`.
- **Player height** (Controls → Camera → First person): eye height for
  walking, 0.3–5 m (default 1.6), text field (accepts `1.75`, `175cm`,
  `5.8ft`) with ▲ / ▼ (0.1 m, hold to repeat). Applies live, kept by Reset
  Camera View, saved in localStorage `gs.playerHeight`. Fly has no fixed
  height (R / F move up and down).
- **On-screen thumbsticks** (`site-source/twinSticks.js`, `touchGameControls.js`, `core.ui.thumbstick` in `desktopUi.js`, shared size in `thumbstickLayout.js`): 4× the previous bases — 384 CSS px on desktop and 352 CSS px when the short side is under 520 (were 96 / 88). The knob scales with the base. Size is clamped so a pair stays inside the viewport and clear of the chat. The Scene chat prompt documents the same sizes so generated scenes match.
- **Custom Controls** (`site-source/customControls.js`, Controls → Custom
  Controls): scene code — normally a chat reply, when the user asks for a new
  control scheme — calls `gsControls.defineCustomScheme({ id, name,
  description, cameraMode?, params })` with params of type `key`, `number`
  (min / max / step / unit), `boolean` or `select` (options). The tab shows
  them as key fields, slider + number, switch and list, live-updating the
  handle the code reads (`h.isDown(key)`, `h.values`, `h.onChange`,
  `h.onPress`). Same id again replaces the scheme and keeps the user's
  values; clearing / loading a scene removes all schemes; `cameraMode: 'off'`
  turns the camera controls off while the scheme exists and restores them
  after. Changed values are saved in localStorage `gs.customControls.v1` per
  scheme id and in scene files as `customControls: { id: { param: value } }`.
  The chat prompt (server.js, copied to worker/prompts.js) documents the API.
  Test: `test-harness/controls-remap`.
- **Custom camera modes** (`site-source/customCameraModes.js`, Controls →
  Camera): scene code that drives the camera (e.g. a third-person follow
  camera) calls `gsControls.registerCameraMode({ id, label, description,
  params?, sticks?, active?, activate, update(dt), deactivate, reset? })`. It
  gets a button after Orbit / Map / Fly / First person / Off (mode key
  `custom:<id>`) and is activated right away unless `active: false`. Picking
  a built-in mode runs `deactivate`, re-attaches the camera to the rig if the
  scene re-parented it, and the stock control takes over; the custom button
  switches back (`activate` again). `update` runs every frame after
  `gs.onUpdate`. `params` become a Custom Controls card read through the
  handle (`isDown`, `values`, …); `sticks: true` shows the on-screen
  joysticks (`h.sticks()`). Custom modes are never saved in
  `gs.cameraControlMode`; clearing / loading a scene removes them and returns
  to the saved built-in mode (a stale `custom:*` value loads as Map). Same id
  again (hot reload) swaps the hooks and keeps whether it is active. Test:
  `test-harness/dynamic-camera-modes`.
- **Game controller and VR bindings** (`site-source/inputBindings.js`):
  every keyboard / mouse control has a pad (Gamepad API standard mapping) and
  a headset equivalent, shown under each key field and in a
  "Game controller and VR controllers" list per style (remappable, below).
  Built-in styles (`CONTROLLER_STYLES`, `GLOBAL_PAD_ROWS`): Orbit / Map pan keys →
  d-pad, Fly roll → d-pad ←/→, Fly Slow → left stick press, plus the stick /
  trigger / bumper mapping below; in a headset the camera follows the head
  and locomotion (thumbsticks) is the equivalent. Custom Controls key params
  take `gamepad` / `xr` bindings (generated from the key when omitted:
  W/A/S/D → left stick, arrows → d-pad / right thumbstick, Space → A on both,
  F → X / right trigger, …; shown as Key | Gamepad | VR columns in the Custom
  Controls card, auto and explicit alike); `isDown()`, `value()` (0..1 analog) and `onPress()` answer for
  keys, pad and VR. A scheme's pad inputs stop driving the camera; a bound
  headset thumbstick is taken from locomotion and a bound A/B/X/Y from GS's
  own use (push-to-talk, pointer rays) while the scheme exists. A hand whose
  ray is on a VR window keeps its buttons for the menu, a stick scrolling a
  window keeps it; nothing fires while typing. `window.gsXrInput` exposes the
  headset controllers; `m.sticks()` of a custom camera mode merges on-screen,
  pad and headset sticks. Test: `test-harness/gamepad-xr-bindings`.
- **Remapping gamepad / VR bindings** (`site-source/controllerBindings.js`):
  every Gamepad / VR field (Controls → Camera rows of `CONTROLLER_STYLES` +
  the global Y / View buttons; every Custom Controls key param, custom camera
  mode params included) is a button: click it and it listens ("Press…") with
  a picker of every input (+ None, Cancel) under the row for people without
  the device. The next input pushed from rest past the threshold (buttons /
  triggers ½, sticks ¾ in one direction) is assigned; one already held must
  be let go first; the assigned input is ignored by GS and the scene until
  released. Esc, a click elsewhere or Cancel stops listening. VR: the trigger
  of a hand whose ray is on a menu window is never captured (it is the menu's
  click: pick / Cancel / clicking elsewhere cancels); every other input of
  either hand counts after 300 ms. While listening the camera, locomotion,
  stick scrolling, push-to-talk / ray / UI toggles and scene bindings pause.
  An input another row of the same style (+ the global buttons) / the same
  scheme uses is refused, like keys. Reset gamepad / Reset VR per style and
  per scheme. Stored in localStorage `gs.controllerBindings.v1`
  (`{ styles: { style: { gamepad, xr } }, schemes: { id: { gamepad, xr } } }`,
  only differences; scheme overrides also go into the scene file as
  `customControllerBindings`). Runtime reads the live bindings every frame:
  `updateGamepadCamera`, `updateLocomotion` (VR column = locomotion; a
  remapped VR button steps GS's own use of it aside), `isDown` / `value` /
  `onPress` / `bindings()`. Test: `test-harness/controller-remap`.
- **Game controllers** (Gamepad API, `window.gsGamepad`): Xbox Series X|S
  and other standard pads over USB or Bluetooth drive the desktop/phone
  camera through the stock three.js control picked in the Controls tab
  (Orbit / Map: right stick orbits, left stick pans / dollies, LT/RT zoom;
  First person: left stick walks, right stick looks; Fly: left stick moves,
  right stick yaw/pitch, LB/RB down/up; Off: not used; Y
  toggles Orbit / First person, View resets). Scenes read the pad with `gsGamepad.axis()`,
  `button()`, `justPressed()`, `onButton()`, and set
  `gsGamepad.captureCamera = true` to take the sticks over. WebXR headset
  controllers are separate (XR `inputSources`).

### Anchoring rules (important)

- Objects added via `scene.add(...)` are anchored to the **room/world**, not the
  UI — they stay put as you move. This is the default the system prompt enforces.
- `hud` is a group attached to the camera (head-locked). Claude only uses it when
  you explicitly ask for a follow-me/HUD element.
- A safety net (`reanchorStrayObjects`) runs after every block: anything
  accidentally parented to the camera or a UI panel is re-parented back into the
  world (world transform preserved), except intentional `hud` content.

## The WebXR front-end (`main.js`)

### Scene graph

```
scene
├── lights, vrSkybox
├── player (rig / "dolly")            ← moves for locomotion
│   ├── camera
│   │   └── hud                        ← head-locked
│   │       └── vrWindow:hud           ← Hide/Show-UI button (#gs-vr-hud)
│   └── controller 0 / controller 1    ← with ray lines
├── panelAnchor (identity when Fixed, eases after the head when Follow)
│   ├── vrWindow:menu      ← the same #desktop-chat menu as desktop (all tabs)
│   └── vrWindow:keyboard  ← unused in-scene QWERTY (#gs-vr-keyboard); focusing a field opens the headset system keyboard
└── reticles (amber cursor rings)
```

Every VR window is an **html-in-canvas window** (`vrWindows.js` +
`htmlInCanvas.js`): a real DOM element is painted into a 2D `<canvas>`
(`paintElementToCanvas`, opaque) and shown on a plane with a `CanvasTexture`.
`paintElementToCanvas` uses the WICG HTML-in-Canvas API (`drawElementImage`)
when the browser exposes it and has a paint snapshot of that same node;
otherwise it uses a DOM walker. The walker paints siblings in CSS stacking
order (not DOM order), so overlays such as the hamburger section list
(`#desktop-chat-tabs`, z-index 40) stay on top of tab panels in the texture;
ray hits use the same stacking. There is no second, hand-drawn canvas UI,
so VR shows exactly the desktop menu, with the same styles. All windows share one CSS-px→metre scale
(head-locked ones scaled by distance), the same frame, and the same ray
behaviour: hover (amber `.gs-ray-hover` ring + amber reticle), trigger click,
trigger-drag scroll, thumbstick scroll (locomotion off), and text fields that
open the headset system keyboard (cyan `.gs-vr-typing` ring). Repaints are throttled
(~15/s while the DOM changes, every 2 s otherwise); p5/2D surfaces are scene
content and still redraw every frame. `layoutVrWindows()` places the menu
1.5 m ahead at eye level, the keyboard under it, the HUD top-right.

### Input & interaction

- **Raycasting:** each controller casts a ray; a **reticle** ring shows the hit
  point and changes color by target. `onXRSelectStart` (trigger) dispatches a
  click to the DOM element under the hit (via the VR window); the render loop builds the hit-target
  list each frame and drives the reticle + hover highlight.
- **Controller buttons:**

  | Input | Action |
  | --- | --- |
  | Trigger | Select / press panels, keys, buttons |
  | A / X (hold) | Push-to-talk voice |
  | B / Y | Toggle pointer ray *lines* (cursor stays) |
  | Thumbstick press | Collapse / restore all UI |
  | Right grip | Cycle locomotion mode (off → planar → free-roam) |
  | Left thumbstick | Move (when locomotion on) / scroll what's under the ray (when off) |
  | Right thumbstick | Turn (when locomotion on) / scroll what's under the ray (when off) |

### Locomotion

The camera + controllers live in a `player` rig. Moving/rotating that group is the
WebXR-correct way to move the user (three.js composes the rig transform with the
live headset pose). Modes cycle with the right grip button:

- **off** — thumbsticks scroll whatever window content is under that hand's ray.
- **planar** — left stick moves on the horizontal plane (in/out + strafe) relative
  to where you look; no vertical.
- **free** — left stick flies in the full look direction, including up/down.

Right stick turns (yaw), pivoting around your head so the view doesn't swing.
Speeds are the `MOVE_SPEED` / `TURN_SPEED` constants.

### Text & voice input

- **Headset system keyboard**: clicking a text field in VR focuses a real
  in-viewport proxy (`#gs-xr-kb-proxy`) so the headset / browser keyboard
  opens. Typed text, edits, backspace and Enter sync back into the painted
  field. The painted field itself stays parked off-screen (focusing it would
  scroll the page). Focusing a text field does not open the in-scene QWERTY.
- **Speech-to-text** prefers the browser Web Speech API
  (`SpeechRecognition` / `webkitSpeechRecognition`): continuous recognition,
  interim results, each final phrase sent to chat. If that API is missing
  (Firefox, Quest Browser, most headsets) or it fails with `network` or
  `service-not-allowed`, GS falls back to in-browser Whisper Tiny
  (transformers.js, loaded only then) with MediaRecorder and a voice-activity
  meter. Push-to-talk (A/X) uses whichever engine is active. The meter runs
  only while Whisper is listening.

### HUD & UI management

- **Status badge** (`hudStatusPanel`): a small head-locked notification in the
  lower-right periphery that mirrors the DOM status pill ("Transcribing…",
  "Sending…", errors), shown only for active states.
- **Collapse all UI**: the head-locked **Hide/Show-UI** button, the DOM `#ui-toggle`
  button (windowed), or thumbstick-press hide every main panel for an
  unobstructed scene; the toggle and status badge always stay reachable.

## Scenes & persistence

- vr-exec code blocks from the session are remembered (`executedCodeBlocks`) so the
  scene can be rebuilt.
- **Save/Load/Export:** `/api/save-scene` and `/api/load-scene` persist a scene as
  a `.vrscene` (JSON of code blocks). The scene manager panel lists imported
  scenes, toggles them active, and rebuilds the scene from the active set.
- `snapshotSystemObjects()` records the app's own objects at startup so
  `clearUserObjects()` can wipe only user/generated content.

## Rendering loop

`renderer.setAnimationLoop` runs every frame (in both windowed and immersive
modes) and: computes frame `dt`, billboards panels, updates
reticles/hover, polls controller buttons, applies locomotion or scrolling, runs
any user animation callbacks in `window._vrAnimations`, and renders the scene.

## Platform gotchas (Meta Quest)

- **Secure context required:** WebXR *and* the microphone need HTTPS (or
  localhost). If XR runs, the mic generally can too.
- **`dom-overlay` is unreliable on Quest 3**, so critical feedback is mirrored into
  the 3D scene by painting the DOM itself into the VR windows (`vrWindows.js`)
  rather than relying on DOM elements being visible in-headset.
- **System keyboard in immersive sessions:** Quest Browser opens it when an
  HTML field is focused (`XRSession.isSystemKeyboardSupported`). GS focuses a
  viewport proxy because VR window sources are parked off-screen. The proxy
  is a real focusable field in the viewport, not a 2px hidden control. While
  the keyboard is up the session is `visible-blurred`. DOM overlay is not
  required for this path and is unreliable on Quest 3. Focusing a text field
  opens that system keyboard and does not open the in-scene QWERTY.
- **`window.requestAnimationFrame` is paused during immersive sessions** — anything
  frame-driven (VAD, locomotion) runs from `renderer.setAnimationLoop` instead.
- **Head-locked content** (`hud` children) relies on camera-child rendering; the
  thumbstick/DOM fallbacks exist in case a given headset renders it oddly.

## Key knobs (constants in `main.js` / model in `server.js`)

- Panel sizes/gaps: `*_PANEL_WIDTH/HEIGHT/GAP`.
- Movement: `MOVE_SPEED`, `TURN_SPEED`; scrolling: `SCROLL_SPEED`,
  `THUMBSTICK_DEADZONE`.
- Speech: Web Speech API, language `navigator.language`. No model constant.
- Model: `model: 'claude-sonnet-5'` in `server.js` (`callClaudeAPI`).
