import * as THREE from 'three';
import { XRButton } from './threejsAddons/XRButton.js';
import { TransformControls } from 'three/examples/jsm/controls/TransformControls.js';
import { mountButtonsToDOM } from './menuSystem.js';
import { paintElementToCanvas } from './htmlInCanvas.js';
import { createVrWindowManager, createVrHtmlPanelBinder, faceMeshYawOnly, isHtmlTextField, scrollBoxTo, setHtmlTextFieldFocusHandler, VR_WINDOW_DISTANCE, VR_PANEL_CLICK_MOVE } from './vrWindows.js';
import { measureDorsalStroke, createDorsalStroke } from './vrDorsalStroke.js';
import { XRHandModelFactory } from './vendor_modules/three/examples/jsm/webxr/XRHandModelFactory.js';
import { mountCodeHighlight } from './syntaxHighlight.js';
import {
	GS_VERSION,
	GS_BUILD,
	formatGsVersion,
	loadVersionManifest,
	mergeVersionList,
	isCurrentVersionEntry
} from './version.js';
import * as GSContext from './creationContext.js';
import * as GSMerge from './communityMerge.js';
import { renderCommunityPager, communityDisplayName } from './communityBrowse.js';
import { normalizeEnvironmentHdri, environmentHdriLoadUrl, environmentHdriSignature, hdriFormatFromName, HDRI_FILE_MAX_BYTES } from './sceneHdri.js';
import {
	HDRI_PRESETS, DEFAULT_BG_HSL, DEFAULT_AMBIENT, DEFAULT_SUN, DEFAULT_EXPOSURE,
	normalizeHex, normalizeSceneEnvironment, normalizeFog, sceneEnvironmentSignature,
	resolveHdriSource, presetIdFromUrl
} from './sceneEnvironment.js';
import * as ChatPrompt from './chatPrompt.js';
import { gsAlert, gsConfirm, gsPrompt, configureDialogs, dialogCard, refreshDialogMode, installDialogGlobals } from './gsDialog.js';
import { describeCommunityUploadFailure, parseCommunityUploadBody, publishedWithProblems } from './communityUploadError.js';
import { completeSnippets, dedupeFindings, formatLineLabel, scanSceneCode, sceneSource } from './sceneSecurity.js';
import { installChatbots } from './chatbots.js';
import { backendSupportsAv, classifyAv, AV_UNSUPPORTED_MESSAGE } from './chatMedia.js';
import { ensureAvUploaded, recordClip, rejectAvFiles, syncAvControls } from './chatMediaUi.js';
import { installTts } from './tts.js';
import { installStt } from './stt.js';
import { installTripo } from './tripoScene.js';
import { installYoutube } from './youtubeScene.js';
import { installImageGen } from './imageGenScene.js';
import { mountMcpSettings, fillMcpCall, enabledToolDefs, callEnabledTool, messagesForProvider, toolsForProvider, toolCallsFromChatCompletion, MCP_MAX_STEPS } from './mcpChat.js';
import { installGsSettings, sceneToolDefs, runSceneTool, GS_SETTING_TOOL_NAME, settingsPromptSection, applyGsSettingText } from './gsSettings.js';
import { installAccountUi } from './userAccountUi.js';
import { TALKING_ROBOT_CODE } from './examples/talkingRobot.js';
import { openGsModal, closeGsModal, currentModal, configureModals, refreshModalMode, ensureGsModalShell } from './gsModal.js';
import { closeXrSelect } from './xrSelect.js';
import { createRendererOrExplain, watchContextLoss } from './webglGuard.js';
import { EXPORTS_OFF_MESSAGE, OWNER_KEY_HEADER } from './sceneExportPolicy.js';
import { uploadVersionOf } from './sceneRevision.js';
import { decideSceneMode, normalizeScene2dView, normalizeSceneModePreference, playbackSceneMode, codeRequestsScene2d, rememberedSceneView, sceneViewSignature } from './sceneMode.js';
import { createScene2dRuntime } from './scene2d.js';
import { createScene25d } from './scene25d.js';
import { HDRLoader } from 'three/examples/jsm/loaders/HDRLoader.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { EXRLoader } from 'three/examples/jsm/loaders/EXRLoader.js';
import { initSceneExport } from './exporter.js';
import { initUiToggleDrag } from './uiToggleDrag.js';
import { createTwinSticks } from './twinSticks.js';
import { createCameraControls, CAMERA_MODES, CAMERA_MODE_LABELS, STICK_MODES, normalizeCameraMode, isCustomCameraMode, ORBIT_TARGET, DEFAULT_CAMERA_POSITION, isTextEntry, clampPlayerHeight, PLAYER_HEIGHT_DEFAULT, PLAYER_HEIGHT_STEP, PLAYER_HEIGHT_MIN, PLAYER_HEIGHT_MAX } from './cameraControls.js';
import { selectFocusEntries, fitPose, unionBoxes, DEFAULT_POSE } from './cameraRefocus.js';
import * as gsKeyBindings from './controlBindings.js';
import { createCustomControls } from './customControls.js';
import { createTouchGameControls } from './touchGameControls.js';
import { createCustomCameraModes } from './customCameraModes.js';
import { CONTROLLER_STYLES, GLOBAL_PAD_ROWS, DEFAULT_LOCOMOTION, padValue, xrButtonOf, xrStickOf } from './inputBindings.js';
import * as gsPadXrBindings from './controllerBindings.js';
import { sanitizeDescription, DESCRIPTION_MAX_CHARS, DESCRIPTION_PLACEHOLDER } from './sceneDescription.js';
import {
	mountGenrePicker, genreForList, sceneMatchesGenreFilter, COMMUNITY_GENRES,
	UNCATEGORIZED_LABEL, ALL_GENRES_LABEL, sanitizeGenre, applyGenreToRecord
} from './sceneGenre.js';
import { THUMB_WIDTH, THUMB_HEIGHT, THUMB_MAX_BYTES } from './sceneThumbnail.js';
import { createOriginRotation, normalizeOriginRotation, isIdentityOriginRotation } from './originGizmo.js';
import { createSceneFit, DOME_MARGIN, FAR_MARGIN, isDomeObject } from './sceneFit.js';
import { createPhotoCapture, askCameraBeforeXr, registerQuestPassthroughItem } from './photoCapture.js';
import { createSbsRenderer, mountRenderTab } from './sbsRender.js';
import { createMrcController, mountMrcUi } from './mrc.js';
import * as gsTechnicalMode from './technicalMode.js';
import * as gsCamPipeline from './passthroughTexture.js';
// p5.js sketch import (paste / file / zip / URL -> panel in the scene). Self-contained;
// it only uses the window.gs* hooks set up next to gsCreateP5Surface below.
import './p5Import.js';
import { initModelImport } from './modelImport.js';
import { createAgentLink } from './agentLink.js';
import { extractVrExecBlocks, fillChatBubbleText } from './chatCodeBlocks.js';
import { closedThemeBlocks, createVrExecQueue, eventsFromLegacyChat, isAbortError, iterateNormalizedSse, liveSceneDisplay, normalizeOllamaStream, openVrExecPreview } from './llmStream.js';
import { fitSceneCodeBlocks, formatSceneSourceNote } from './sceneSource.js';
import { createDesktopUi } from './desktopUi.js';
import { createModelAssets, initModelGenPanel, readModelGenSettings } from './modelGen.js';
import { installSceneAutosave, shareSceneIdFromLocation } from './sceneAutosave.js';

// Paste a YouTube link here to show it in the startup support modal.
// A normal watch URL (https://www.youtube.com/watch?v=...), a youtu.be link,
// or an embed URL all work. Leave it empty to hide the video.
const STARTUP_YOUTUBE_URL = 'https://youtu.be/ZbzBKS8MG2I?si=MNQqyplpEObNkCil';
const STARTUP_KOFI_URL = 'https://ko-fi.com/koshkakochka';
let startupSupportHandle = null;

// Screen UI for the desktop 3D view. Above the WebGL canvas, below the chat
// window, and cleared with the scene (see clearUserObjects / teardownBlock).
const gsDesktopUi = createDesktopUi();
const gsAssets = createModelAssets({
	THREE,
	getParent: () => getWorldContentParent(),
	ui: () => window.core?.ui,
});
window.core.assets = gsAssets;

// ============================================================================
// Configuration
// ============================================================================
const THUMBSTICK_DEADZONE = 0.15;
const STICK_SCROLL_PX_PER_S = 900; // VR window scroll at full thumbstick deflection (locomotion off)
const MOVE_SPEED = 1.5;  // metres/second at full left-thumbstick deflection
const TURN_SPEED = 1.8;  // radians/second at full right-thumbstick deflection
const VR_KEYBOARD_GAP = 0.03; // metres between the menu window and the keyboard window

// ============================================================================
// Scene Setup
// ============================================================================
const appElement = document.getElementById('app');

const scene = new THREE.Scene();
scene.background = null; // transparent for passthrough

// Render distance, shared by desktop, phone and VR. VR and the windowed view use
// this same camera: three.js copies camera.near/far into the XR session's
// depthNear/depthFar every frame, so VR draws RENDER_NEAR..RENDER_FAR metres from
// the headset. See syncRenderDistance() for how desktop matches it.
const RENDER_NEAR = 0.1;
const RENDER_FAR = 100;
const RENDER_FAR_MIN = 1;
const RENDER_FAR_MAX = 100000;
const RENDER_DISTANCE_STORAGE_KEY = 'gs.renderDistance';
function clampRenderDistance(v) {
	const t = String(v ?? '').trim().toLowerCase().replace(',', '.');
	const m = t.match(/^(-?\d*\.?\d+)\s*m?$/);
	if (!m) return null;
	const n = parseFloat(m[1]);
	if (!Number.isFinite(n)) return null;
	return Math.min(RENDER_FAR_MAX, Math.max(RENDER_FAR_MIN, n));
}
const RENDER_EYE_HEIGHT = 1.6; // where the VR view starts in the player rig (local-floor)
const camera = new THREE.PerspectiveCamera(70, window.innerWidth / window.innerHeight, RENDER_NEAR, RENDER_FAR);
camera.position.set(0, 1.6, 0);

// ============================================================================
// In-world menu render priority (Three.js layer 1)
// ============================================================================
// The VR windows, head-locked HUD, and aim reticles must draw above every mesh
// the user or injected code adds. Those meshes stay on layer 0 (the default).
// The menu is taken off layer 0 and placed on layer 1.
//
// Layer 1 is not a depth override: WebXR renders the scene layer and the eye
// layer in one pass, so a closer mesh would still win the depth test. Menu
// materials therefore also get depthTest/depthWrite off, transparent:true (so
// they sort in the late transparent pass), and a high renderOrder.
//
// Three r180 reserves layer 1 for the LEFT eye and layer 2 for the RIGHT eye
// (WebXRManager masks the right eye to layers 0 and 2; StereoCamera does the
// same for cardboard). The menu is also enabled on layer 2 so it does not
// vanish in the right eye. Scene objects are never put on layer 1 or 2.
const MENU_LAYER = 1;
const MENU_RIGHT_EYE_LAYER = 2;
const MENU_RENDER_ORDER = 10000;
const MENU_RETICLE_RENDER_ORDER = 10001;
const menuPriorityRoots = [];

let _menuLayerDirty = true;
let _menuLayerAt = 0;
function registerMenuRoot(object, renderOrder = MENU_RENDER_ORDER) {
	if (!object || menuPriorityRoots.indexOf(object) !== -1) return;
	object.userData.menuRenderOrder = renderOrder;
	menuPriorityRoots.push(object);
	_menuLayerDirty = true;
}

function applyMenuLayerPriority() {
	// Desktop camera only tests layer 0 unless layer 1 is enabled. Enabling it
	// does not disable layer 0, so windowed mode still draws the scene. XR eye
	// cameras force layers 1 and 2 themselves; cardboard stereo cameras are
	// re-enabled here in case something clears their masks.
	camera.layers.enable(MENU_LAYER);
	stereoCam.cameraL.layers.enable(MENU_LAYER);
	stereoCam.cameraR.layers.enable(MENU_RIGHT_EYE_LAYER);

	// Raycasters default to layer 0. Menu meshes are not on layer 0, so the
	// UI rays must test layer 1 or panel hits/reticles stop registering.
	raycaster.layers.enable(MENU_LAYER);
	_hitRaycaster.layers.enable(MENU_LAYER);

	// Traversing every menu root and rewriting layers/materials every frame is
	// wasted work once the graph is stable. Re-run when a root is registered,
	// when scene animations may have parented into the menu, or at 5 Hz as a
	// safety net for attach() that does not go through registerMenuRoot.
	const now = performance.now();
	const animating = window._vrAnimations && window._vrAnimations.length > 0;
	if (!animating && !_menuLayerDirty && now - _menuLayerAt < 200) return;
	_menuLayerDirty = false;
	_menuLayerAt = now;

	for (let i = 0; i < menuPriorityRoots.length; i++) {
		const root = menuPriorityRoots[i];
		if (!root) continue;
		const rootOrder = root.userData.menuRenderOrder || MENU_RENDER_ORDER;
		root.traverse((obj) => {
			// set() drops every other layer, including 0. Layer 2 keeps the
			// right eye. Children parented under a menu root later (injected
			// code, hud.add, panel.add, ...) are picked up by this traverse.
			obj.layers.set(MENU_LAYER);
			obj.layers.enable(MENU_RIGHT_EYE_LAYER);
			const order = obj.userData.menuRenderOrder || rootOrder;
			if (obj.renderOrder < order) obj.renderOrder = order;
			const mats = obj.material;
			if (!mats) return;
			const list = Array.isArray(mats) ? mats : [mats];
			for (let m = 0; m < list.length; m++) {
				const mat = list[m];
				if (!mat) continue;
				// transparent:true puts the menu in the transparent pass so it
				// paints after opaque AND after ordinary transparent scene meshes.
				mat.transparent = true;
				mat.depthTest = false;
				mat.depthWrite = false;
			}
		});
	}
}

// One WebGLRenderer for the whole page (never recreated). If the browser
// refuses WebGL (e.g. Chrome blocked the site after a GPU reset), show a
// clear message instead of a half-built page; on context loss, wait for one
// restore and otherwise stop with a Reload button (webglGuard.js).
// Phones pay for every shaded pixel. Multisampling and a high-power GPU
// preference are the desktop path; a touch screen skips antialiasing.
const _touchScreen = window.matchMedia('(pointer: coarse)').matches;
const renderer = createRendererOrExplain(THREE, {
	antialias: !_touchScreen,
	alpha: true,
	preserveDrawingBuffer: true,
	powerPreference: _touchScreen ? 'low-power' : 'default',
});
window.gsContextWatch = watchContextLoss(renderer);
// Drawing-buffer size is kept in sync by applyRendererSize(); pass false so
// the CSS (position:fixed; inset:0; 100%/100dvh) keeps the canvas covering
// the visible page instead of being locked to stale inline pixel sizes.
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, _touchScreen ? 1.5 : 2));
renderer.setSize(window.innerWidth, window.innerHeight, false);
renderer.xr.enabled = true;

// Declared here so a presentation change during startup can wake the loop.
// The frame function itself is installed further down, once the scene exists.
let _renderLoopOn = false;
let _wakeUntil = 0;
let _loopGen = 0;
let _webglParked = false;
function gsRequestFrames(ms = 1000) {
	_loopGen++;
	_wakeUntil = Math.max(_wakeUntil, performance.now() + ms);
	// The flat page covers the canvas. Don't start a draw, and drop the
	// framebuffer so iOS is not compositing a full-screen WebGL layer.
	if (webglCoveredByFlatPage()) {
		parkWebglCanvas(true);
		return;
	}
	parkWebglCanvas(false);
	if (!_renderLoopOn) {
		_renderLoopOn = true;
		renderer.setAnimationLoop(onRenderFrame);
	}
}
window.gsRequestFrames = gsRequestFrames;

// iOS keeps a visible WebGL canvas on the GPU even when nothing is drawn,
// and a transparent canvas is blended every refresh. While the flat page
// covers it, hide the canvas and shrink the buffer to one pixel.
function parkWebglCanvas(park) {
	const canvas = renderer.domElement;
	if (!canvas) return;
	if (park) {
		if (_webglParked) return;
		_webglParked = true;
		canvas.classList.add('gs-webgl-parked');
		renderer.setSize(1, 1, false);
		return;
	}
	if (!_webglParked) return;
	_webglParked = false;
	canvas.classList.remove('gs-webgl-parked');
	applyRendererSize();
}

// XR compositor foveation (Quest): edges render at lower resolution when on.
// Default on; stored in localStorage like render distance. 1 = max, 0 = off.
const FOVEATION_STORAGE_KEY = 'gs.foveation';
const FOVEATION_ON = 1;
const FOVEATION_OFF = 0;
function readStoredFoveation() {
	try {
		const v = localStorage.getItem(FOVEATION_STORAGE_KEY);
		if (v == null || v === '') return true;
		return !/^(0|false|off|no)$/i.test(String(v).trim());
	} catch { return true; }
}
let foveationEnabled = readStoredFoveation();
function applyFoveation() {
	if (typeof renderer.xr.setFoveation !== 'function') return false;
	try {
		renderer.xr.setFoveation(foveationEnabled ? FOVEATION_ON : FOVEATION_OFF);
		return true;
	} catch { return false; }
}
function setFoveationEnabled(on, { persist = true } = {}) {
	foveationEnabled = !!on;
	applyFoveation();
	if (persist) {
		try {
			if (foveationEnabled) localStorage.removeItem(FOVEATION_STORAGE_KEY);
			else localStorage.setItem(FOVEATION_STORAGE_KEY, '0');
		} catch { /* storage blocked */ }
	}
	const box = document.getElementById('dchat-foveation');
	if (box && box.checked !== foveationEnabled) box.checked = foveationEnabled;
	if (renderer?.xr?.isPresenting) vrWindows?.byName('menu')?.markDirty();
	return foveationEnabled;
}
applyFoveation();
window.gsFoveation = {
	get enabled() { return foveationEnabled; },
	set enabled(v) { setFoveationEnabled(v); },
	set: (v, opts) => setFoveationEnabled(v, opts),
	apply: applyFoveation,
	storageKey: FOVEATION_STORAGE_KEY,
	defaults: { enabled: true }
};
appElement.appendChild(renderer.domElement);
renderer.setClearColor(0x000000, 0.0);
renderer.domElement.style.touchAction = 'none';

// Touch drags (one finger and two) were panning/overscrolling the browser
// page instead of orbiting the scene. touch-action:none on #app/canvas
// (index.html) opts the browser out; preventDefault on touchmove covers
// Safari, which still moves the visual viewport. Skip editable fields and
// any element that can actually scroll (chat lists, code editor) so typing
// and in-panel scrolling keep working. Buttons still receive taps — this
// does not call preventDefault on touchstart/click. Desktop mouse is untouched.
function touchTargetAllowsBrowserScroll(target) {
	if (!(target instanceof Element)) return false;
	if (target.closest('input, textarea, select, [contenteditable="true"]')) return true;
	let el = target;
	while (el && el !== document.body && el !== document.documentElement) {
		const style = window.getComputedStyle(el);
		const oy = style.overflowY;
		const ox = style.overflowX;
		const scrollsY = (oy === 'auto' || oy === 'scroll' || oy === 'overlay') && el.scrollHeight > el.clientHeight + 1;
		const scrollsX = (ox === 'auto' || ox === 'scroll' || ox === 'overlay') && el.scrollWidth > el.clientWidth + 1;
		if (scrollsY || scrollsX) return true;
		el = el.parentElement;
	}
	return false;
}
function preventPagePanFromTouch(e) {
	if (touchTargetAllowsBrowserScroll(e.target)) return;
	if (e.cancelable) e.preventDefault();
}
document.addEventListener('touchmove', preventPagePanFromTouch, { passive: false, capture: true });
// iOS two-finger drag/pinch moves the page frame via gesture events, which
// touchmove preventDefault does not cover.
document.addEventListener('gesturestart', preventPagePanFromTouch, { passive: false });
document.addEventListener('gesturechange', preventPagePanFromTouch, { passive: false });

// Desktop (non-XR) camera controls are the stock three.js addons (Map
// (default), Orbit, Fly, First person); see cameraControls.js and the Controls
// tab section below. They are disabled while WebXR or Cardboard drives the camera.

// Walk-in-AR only: finger-driven transform gizmos for arPlacementRoot (not WebXR).
// Three controls so "All" can show translate + rotate + scale handles together.
let arGizmoVisible = false;
let arGizmoDragging = false;
let arGizmoMode = 'all'; // 'all' | 'translate' | 'rotate' | 'scale'
const arGizmoHelpers = [];
const arTransformByMode = {};
for (const mode of ['translate', 'rotate', 'scale']) {
	const ctrl = new TransformControls(camera, renderer.domElement);
	ctrl.enabled = false;
	ctrl.setMode(mode);
	ctrl.setSize(mode === 'scale' ? 1.2 : 1.35);
	ctrl.space = 'world';
	ctrl.showX = true;
	ctrl.showY = true;
	ctrl.showZ = true;
	ctrl.addEventListener('dragging-changed', (e) => {
		arGizmoDragging = !!e.value;
		// While one handle is grabbed, silence the sibling gizmos so they don't fight.
		for (const other of Object.values(arTransformByMode)) {
			if (other === ctrl) continue;
			if (e.value) {
				other.enabled = false;
			} else if (arGizmoVisible) {
				other.enabled = (arGizmoMode === 'all' || other.getMode() === arGizmoMode);
			}
		}
	});
	const helper = ctrl.getHelper();
	helper.name = `arTransformHelper-${mode}`;
	helper.visible = false;
	scene.add(helper);
	arGizmoHelpers.push(helper);
	arTransformByMode[mode] = ctrl;
}
// Back-compat aliases used by gather/system-object skips
const arTransformControls = arTransformByMode.translate;
const arTransformHelper = arGizmoHelpers[0];

// ============================================================================
// DOM Elements
// ============================================================================
const overlayRoot = document.getElementById('overlay-root');
const chatInput = document.getElementById('chat-input');
const sendButton = document.getElementById('send-button');
const statusElement = document.getElementById('status');
const desktopChat = document.getElementById('desktop-chat');
const desktopChatHeader = document.getElementById('desktop-chat-header');
const desktopChatMessages = document.getElementById('desktop-chat-messages');
const desktopChatInput = document.getElementById('desktop-chat-input');
const desktopSendButton = document.getElementById('desktop-send-button');
const desktopMicButton = document.getElementById('desktop-mic-button');
const desktopAttachButton = document.getElementById('desktop-attach-button');
const desktopAttachInput = document.getElementById('desktop-attach-input');
const desktopAttachmentsRow = document.getElementById('desktop-attachments');
const themeAttachButton = document.getElementById('theme-attach-button');
const themeAttachInput = document.getElementById('theme-attach-input');
const dchatThemeAttachmentsRow = document.getElementById('dchat-theme-attachments');
const desktopModelSelect = document.getElementById('desktop-model-select');
const desktopChatMinimizeBtn = document.getElementById('desktop-chat-minimize');
const desktopChatExpandBtn = document.getElementById('desktop-chat-expand');
const desktopChatReopenBtn = null; // Show Chat removed — restore via the Show UI button after minimize
const chatOverlayBar = document.getElementById('chat-overlay');
const dchatEnvModeMount = document.getElementById('dchat-env-mode');
const dchatEnvControls = document.getElementById('dchat-env-controls');
const dchatColorPicker = document.getElementById('dchat-color-picker');
const dchatColorPreview = document.getElementById('dchat-color-preview');
const dchatResetCameraBtn = document.getElementById('dchat-reset-camera');
const dchatNavType = document.getElementById('dchat-nav-type');
const dchatScenesButtonsMount = document.getElementById('dchat-scenes-buttons');
const dchatCurrentScene = document.getElementById('dchat-current-scene');
const dchatCommunityButtonsMount = document.getElementById('dchat-community-buttons');
const dchatCommunityList = document.getElementById('dchat-community-list');
const dchatThemesButtonsMount = document.getElementById('dchat-themes-buttons');
const dchatThemesList = document.getElementById('dchat-themes-list');
const dchatThemeChatMessages = document.getElementById('dchat-theme-chat-messages');
const dchatThemeChatInput = document.getElementById('dchat-theme-chat-input');
const dchatThemeChatSend = document.getElementById('dchat-theme-chat-send');
const dchatThemeRemember = document.getElementById('dchat-theme-remember');
const dchatThemeRememberCommunity = document.getElementById('dchat-theme-remember-community');
const dchatCodeEditor = document.getElementById('dchat-code-editor');
const dchatCodeLive = document.getElementById('dchat-code-live');
const dchatCodeApply = document.getElementById('dchat-code-apply');
const dchatCodeRevert = document.getElementById('dchat-code-revert');
const dchatCodeStatus = document.getElementById('dchat-code-status');
const dchatCodeHint = document.getElementById('dchat-code-hint');
const dchatCodeHighlight = document.getElementById('dchat-code-highlight');
const dchatHdriFile = document.getElementById('dchat-hdri-file');
const dchatHdriPick = document.getElementById('dchat-hdri-pick');
const dchatHdriClear = document.getElementById('dchat-hdri-clear');
const dchatHdriUrl = document.getElementById('dchat-hdri-url');
const dchatHdriUrlLoad = document.getElementById('dchat-hdri-url-load');
const dchatHdriBg = document.getElementById('dchat-hdri-bg');
const dchatHdriStatus = document.getElementById('dchat-hdri-status');
const dchatHdriPresets = document.getElementById('dchat-hdri-presets');
const dchatHdriIntensity = document.getElementById('dchat-hdri-intensity');
const dchatHdriRotation = document.getElementById('dchat-hdri-rotation');


// ============================================================================
// Shared menu button specs (menuSystem.js), mounted as live <svg> buttons in
// the menu. In VR the same menu is painted into the headset (vrWindows.js),
// so there is one definition and one rendering path. All clicks (mouse,
// touch, controller ray) funnel into handleMenuAction() below.
// ============================================================================
// AR / VR / Exit VR used to be Environment-tab buttons. They now live only
// in the window top bar (#gs-xr-mode + #XRButton + #gs-exit-vr-btn). The
// env:ar / env:vr / env:exit actions in handleMenuAction still work if
// something calls them.
const SCENES_BUTTONS = [
	{ id: 'exampleRobot', label: 'Example: Talking robot', action: 'scenes:exampleRobot', variant: 'accent' },
	{ id: 'importFile', label: 'Import .vrscene.json', action: 'scenes:importFile' },
	{ id: 'saveVrscene', label: 'Save .vrscene.json', action: 'scenes:downloadVrscene' },
	{ id: 'importModel', label: 'Import model', action: 'scenes:importModel' }
];
// Share & Export lives on its own menu tab (data-tab="share"). "Export" (save
// to the server slot) and "Load Saved" stay as handleMenuAction cases for tests
// and programmatic use; they are not buttons on this tab.
const COMMUNITY_BUTTONS = [
	{ id: 'upload', label: 'Upload Current Scene', action: 'community:upload', variant: 'accent' },
	{ id: 'refresh', label: 'Refresh', action: 'community:refresh' }
];
const THEME_BUTTONS = [
	{ id: 'uploadTheme', label: 'Upload Current Theme', action: 'themes:upload', variant: 'accent' },
	{ id: 'refreshThemes', label: 'Refresh', action: 'themes:refresh' },
	{ id: 'resetTheme', label: 'Reset Default', action: 'themes:reset' }
];

// Routes both a desktop SVG click and an XR controller-ray/touch hit to the
// same behavior, so the behavior itself is written exactly once.
function handleMenuAction(action) {
	switch (action) {
		case 'env:vr':
			chooseXrMode('vr');
			break;
		case 'env:ar':
			chooseXrMode('ar');
			break;
		case 'env:exit':
			exitXrToDesktop();
			break;
		case 'env:windowAnchor':
			setWindowAnchorMode(windowAnchorMode === 'follow' ? 'fixed' : 'follow');
			break;
		case 'env:nav:free':
			locomotionMode = 'free';
			if (dchatNavType) dchatNavType.value = 'free';
			updateStatus('Locomotion: WASD/free-fly', 'connected');
			renderDomEnv();
			break;
		case 'env:nav:planar':
			locomotionMode = 'planar';
			if (dchatNavType) dchatNavType.value = 'planar';
			updateStatus('Locomotion: First Person', 'connected');
			renderDomEnv();
			break;
		case 'scenes:export':
			if (!sceneExportsAllowed()) { showExportsBlocked(); break; }
			showExportModal();
			break;
		case 'scenes:exportModel:glb':
		case 'scenes:exportModel:gltf':
		case 'scenes:exportModel:fbx':
		case 'scenes:exportModel:obj':
		case 'scenes:exportModel:blender':
			sceneModelExport.open(action.split(':')[2]);
			break;
		case 'scenes:shareLink':
			shareCurrentScene();
			break;
		case 'scenes:openShareTab':
			document.querySelector('.dchat-tab[data-tab="share"]')?.click();
			break;
		case 'scenes:downloadVrscene':
			downloadVrsceneJson();
			break;
		case 'scenes:exampleRobot':
			loadSceneData({ name: 'Talking robot', codeBlocks: [TALKING_ROBOT_CODE], allowExport: true }, 'Talking robot')
				.then(reportSceneLoaded)
				.catch((err) => updateStatus(err.message || 'Could not load the example', 'error'));
			break;
		case 'scenes:importFile':
			fileInput.click();
			break;
		case 'scenes:importModel':
			window.gsModelImport?.openPicker?.();
			break;
		case 'scenes:loadSaved':
			loadSceneFromServer();
			break;
		case 'scenes:clear':
			clearSceneContent();
			break;
		case 'code:toggleLive':
			if (dchatCodeLive) {
				dchatCodeLive.checked = !dchatCodeLive.checked;
				if (dchatCodeLive.checked && codeEditorDirty) scheduleLiveCodeApply();
			}
			renderDomSceneList();
			break;
		case 'code:apply':
			// Apply hot reloads (changed blocks only, state kept).
			hotReloadFromEditor({ fromLive: false });
			break;
		case 'code:reset':
			// Old behavior: clear the scene and re-run every block from scratch.
			applyCodeFromEditor({ fromLive: false });
			break;
		case 'code:revert':
			revertCodeEditor();
			renderDomSceneList();
			break;
		case 'community:upload':
			uploadCurrentSceneToCommunity();
			break;
		case 'community:refresh':
			refreshCommunityScenes();
			break;
		case 'themes:upload':
			uploadCurrentThemeToCommunity();
			break;
		case 'themes:refresh':
			refreshCommunityThemes();
			break;
		case 'themes:reset':
			applyTheme(DEFAULT_THEME, { announce: true });
			break;
		case 'theme:toggleRemember':
			setRememberTheme(!rememberTheme);
			break;
		case 'communitySection:scenes':
			setCommunitySection('scenes');
			renderDomSceneList();
			break;
		case 'communitySection:themes':
			setCommunitySection('themes');
			renderDomSceneList();
			break;
		case 'communitySection:genres':
			setCommunitySection('scenes');
			renderDomSceneList();
			break;
		case 'chatSection:scene':
			setChatSection('scene');
			break;
		case 'chatSection:theme':
			setChatSection('theme');
			break;
		case 'chatSection:prompt':
			setChatSection('prompt');
			break;
		case 'chatSection:mcp':
			setChatSection('mcp');
			break;
	}
}

/** End the active WebXR session (or mobile pseudo-XR) and return to the desktop DOM UI. */
function exitXrToDesktop() {
	if (mobileXRMode) {
		exitMobileXRMode();
		updateStatus('Exited to desktop', 'connected');
		return;
	}
	const session = renderer?.xr?.getSession?.();
	if (session) {
		session.end().catch((err) => {
			console.warn('XR session end failed:', err);
			updateStatus(`Could not exit XR: ${err?.message || err}`, 'error');
		});
		return;
	}
	updateStatus('Not in an XR session', '');
}

// ============================================================================
// State
// ============================================================================
let messages = [];       // Full messages for API context (includes raw code blocks)
let displayMessages = []; // Cleaned messages for canvas display
const WELCOME_MSG = 'VR Code Assistant ready. Ask me to add objects, modify the scene, or inject HTML — I\'ll write and execute the code live.';
let isLoading = false;
let sceneAbort = null;
let sceneStreamLive = false;
let streamCodePreview = null;
// Scene messages sent while a reply is in flight. The input is cleared by the
// caller, so each one is drawn immediately and sent, in order, when the
// current request finishes.
let sceneSendQueue = [];
let selectedBackend = null; // backend key from /api/backends (e.g. 'claude', 'openai-sol', 'ollama', 'agent')
let agentLink = null; // external-agent session (Claude Code / Grok Build / GrokBot); set during startup
function sceneAgent() {
	return agentLink;
}
installChatbots({ getBackend: () => selectedBackend, getAgent: () => agentLink });
installTts({ onStart: () => pauseVoiceForTts(), onEnd: () => resumeVoiceAfterTts() });
installStt();
installTripo({
	async loadGltf(url) {
		const gltf = await new GLTFLoader().loadAsync(url);
		const loaded = gltf.scene || gltf.scenes?.[0];
		if (!loaded) throw new Error('The GLB did not contain a scene.');
		loaded.traverse((obj) => {
			if (obj.isMesh) {
				obj.castShadow = true;
				obj.receiveShadow = true;
			}
		});
		loaded.animations = gltf.animations || [];
		return loaded;
	},
});
installYoutube();
installImageGen();
mountMcpSettings(document.getElementById('gs-mcp-panel'));
mountMcpSettings(document.getElementById('gs-chatbots-mcp'));
let backendLabels = {}; // id -> display label from /api/backends
let backendProviders = {}; // id -> 'claude' | 'openai' | 'xai' | 'ollama' from /api/backends

/** Provider for a backend key; falls back to the key prefix for older servers. */
function backendProvider(id) {
	if (backendProviders[id]) return backendProviders[id];
	if (id === 'ollama') return 'ollama';
	if (id === 'agent') return 'agent';
	if (/^openai/.test(id || '')) return 'openai';
	if (/^grok/.test(id || '')) return 'xai';
	if (/^gemini/.test(id || '')) return 'gemini';
	return 'openai';
}

/** Human-readable name for the currently selected model/provider. */
function getActiveModelDisplayName() {
	if (selectedBackend === 'agent') return sceneAgent()?.connectedName() || 'External agent';
	const fromMap = backendLabels[selectedBackend];
	if (fromMap) return fromMap;
	const opt = desktopModelSelect?.selectedOptions?.[0];
	if (opt?.textContent) {
		return opt.textContent.split('—')[0].trim() || 'Assistant';
	}
	const fallbacks = {
		claude: 'Claude',
		fable: 'Claude Fable',
		openai: 'GPT6 Astra',
		'openai-sol': 'GPT6.1 Sol',
		'openai-astra': 'GPT6.3 Astra',
		'openai-6-sol': 'GPT6 Sol',
		'openai-luna': 'GPT6 Luna',
		'claude-opus-55': 'Claude Opus 5.5',
		'claude-sonnet-55': 'Claude Sonnet 5.5',
		'claude-haiku-55': 'Claude Haiku 5.5',
		grok: 'Grok 4.7',
		'grok-43': 'Grok 4.3',
		'gemini-flash': 'Gemini Flash',
		ollama: 'Ollama',
		agent: 'External agent'
	};
	return fallbacks[selectedBackend] || 'Assistant';
}

function thinkingStatusText() {
	return `${getActiveModelDisplayName()} is thinking...`;
}

// Theme chat has no model of its own. A paired agent answers it even when
// Scene is still on a cloud model. External agent selected, with nobody
// paired yet, also takes this path so the send does not fall through to a provider.
function themeAnswersWithAgent() {
	return !!(sceneAgent()?.isPaired() || agentLink?.isPaired() || selectedBackend === 'agent');
}

function themeAgentWaitMs() {
	const n = Number(globalThis.__gsThemeAgentWaitMs);
	return Number.isFinite(n) && n >= 200 ? n : 120000;
}

function themeAgentWaitLabel(ms = themeAgentWaitMs()) {
	if (ms >= 60000 && ms % 60000 === 0) {
		const minutes = ms / 60000;
		return `${minutes} minute${minutes === 1 ? '' : 's'}`;
	}
	const seconds = Math.max(1, Math.round(ms / 1000));
	return `${seconds} second${seconds === 1 ? '' : 's'}`;
}

function syncThemeAgentNote() {
	const note = document.getElementById('dchat-theme-agent-note');
	if (!note) return;
	const model = getActiveModelDisplayName();
	const name = sceneAgent()?.connectedName?.() || 'the external agent';
	if (sceneAgent()?.isPaired()) {
		note.textContent = selectedBackend === 'agent'
			? `Theme chat is answered by ${name}.`
			: `Theme chat is answered by ${name}. Scene chat still uses ${model}.`;
	} else if (selectedBackend === 'agent') {
		note.textContent = 'Pair an agent above, then ask.';
	} else {
		note.textContent = `Theme chat uses ${model}, the same model as Scene.`;
	}
	if (dchatThemeChatInput) {
		const agentPlaceholder = 'Ask the paired agent to restyle the theme...';
		if (themeAnswersWithAgent() && sceneAgent()?.isPaired()) dchatThemeChatInput.placeholder = agentPlaceholder;
		else if (dchatThemeChatInput.placeholder === agentPlaceholder) dchatThemeChatInput.placeholder = 'e.g. dark emerald glass, soft rounded tabs...';
	}
}

function clearThemePending() {
	dchatThemeChatMessages?.querySelector('.gs-theme-pending')?.remove();
}
let selectedOllamaModel = null; // e.g. 'llama3.2:latest' - set once the Ollama model list loads
let cachedPrompts = null; // { systemPrompt, fixCodePrompt, themePrompt } - fetched once from /api/prompts
let pendingAttachments = []; // files staged via 📎 / drag-drop / paste, sent with the next scene message - see buildUserContent()
let pendingThemeAttachments = []; // files staged for theme chat

// Ollama always runs on the SAME machine as the browser (this is what makes
// it "local"), regardless of whether this page itself was loaded from
// Vercel or from `python run.py`. So instead of proxying through this app's
// own server (which, when deployed, has no network path to the visitor's
// laptop at all), the browser talks to the user's Ollama directly.
//
// This only actually works when THIS PAGE is also served from localhost
// (i.e. via `python run.py`, not the hosted Vercel site). Reaching a
// loopback address (127.0.0.1/localhost) from a page loaded off a public
// origin is blocked by the browser's Private Network Access policy - unlike
// ordinary CORS, this can't be opted into via Ollama's OLLAMA_ORIGINS
// setting (Ollama doesn't send the special Access-Control-Allow-Private-
// Network response header the preflight requires), so the request just
// hangs/never resolves rather than failing fast. Confirmed empirically:
// identical fetch from https://localhost:PORT succeeds instantly, the same
// fetch from the hosted Vercel origin never settles at all.
const OLLAMA_BASE_URL = 'http://localhost:11434';
const IS_LOCAL_PAGE = ['localhost', '127.0.0.1'].includes(location.hostname);
const OLLAMA_UNAVAILABLE_HOSTED_MSG =
	'Ollama only works when this app is run locally, not from the hosted site: browsers block a ' +
	'public page like this one from reaching a service on your own machine (Private Network Access) - ' +
	'this is a browser security rule, not something Ollama\'s settings can override. Run `python run.py` ' +
	'locally to use Ollama models.';

function fetchWithTimeout(url, options, ms) {
	const controller = new AbortController();
	const timer = setTimeout(() => controller.abort(), ms);
	return fetch(url, { ...options, signal: controller.signal }).finally(() => clearTimeout(timer));
}

async function listOllamaModels() {
	if (!IS_LOCAL_PAGE) throw new Error(OLLAMA_UNAVAILABLE_HOSTED_MSG);
	let res;
	try {
		res = await fetchWithTimeout(`${OLLAMA_BASE_URL}/api/tags`, {}, 4000);
	} catch (e) {
		throw new Error(`Could not reach Ollama at ${OLLAMA_BASE_URL}. Make sure Ollama is running.`);
	}
	if (!res.ok) throw new Error(`Ollama responded with ${res.status}`);
	const data = await res.json();
	return (data.models || []).map(m => m.name);
}

// Calls Ollama directly from the browser and normalizes the response into
// the same { content: [{ text }] } shape the rest of the chat code expects
// from the server-proxied backends.
async function callOllamaDirect(systemPrompt, chatMessages, model, maxTokens = 16384, tools) {
	if (!IS_LOCAL_PAGE) throw new Error(OLLAMA_UNAVAILABLE_HOSTED_MSG);
	if (!model) throw new Error('No Ollama model selected.');
	const ollamaTools = toolsForProvider(tools, 'ollama');
	let res;
	try {
		res = await fetchWithTimeout(`${OLLAMA_BASE_URL}/api/chat`, {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({
				model,
				stream: false,
				options: { num_predict: maxTokens },
				messages: messagesForProvider([{ role: 'system', content: systemPrompt }, ...chatMessages], 'ollama'),
				...(ollamaTools.length ? { tools: ollamaTools } : {})
			})
		}, 120000); // generous - local inference can be slow, especially cold-loading a model
	} catch (networkErr) {
		throw new Error(`Could not reach Ollama at ${OLLAMA_BASE_URL}. Make sure Ollama is running.`);
	}
	const text = await res.text();
	let data;
	try {
		data = JSON.parse(text);
	} catch {
		throw new Error(`Ollama returned non-JSON (${res.status}): ${text.slice(0, 150)}`);
	}
	if (!res.ok) throw new Error(data.error || `Ollama error: ${res.status}`);
	const toolCalls = toolCallsFromChatCompletion({ choices: [{ message: data.message }] });
	return { content: [{ text: data.message?.content || '' }], ...(toolCalls.length ? { toolCalls } : {}) };
}

// Token stream from the local Ollama daemon. A JSON body (stream ignored, or an
// error object) is still delivered as one delta so the caller can fall back.
async function* iterateOllamaChat(systemPrompt, chatMessages, model, maxTokens, tools, signal) {
	if (!IS_LOCAL_PAGE) throw new Error(OLLAMA_UNAVAILABLE_HOSTED_MSG);
	if (!model) throw new Error('No Ollama model selected.');
	const ollamaTools = toolsForProvider(tools, 'ollama');
	let res;
	try {
		res = await fetch(`${OLLAMA_BASE_URL}/api/chat`, {
			method: 'POST',
			signal,
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({
				model,
				stream: true,
				options: { num_predict: maxTokens },
				messages: messagesForProvider([{ role: 'system', content: systemPrompt }, ...chatMessages], 'ollama'),
				...(ollamaTools.length ? { tools: ollamaTools } : {})
			})
		});
	} catch (err) {
		if (isAbortError(err)) throw err;
		throw new Error(`Could not reach Ollama at ${OLLAMA_BASE_URL}. Make sure Ollama is running.`);
	}
	if (!res.ok) {
		const text = await res.text();
		let data;
		try { data = JSON.parse(text); } catch { data = { error: text.slice(0, 150) }; }
		throw new Error(data.error || `Ollama error: ${res.status}`);
	}
	const ct = (res.headers.get('content-type') || '').toLowerCase();
	if (ct.includes('application/json') && !ct.includes('ndjson') && !ct.includes('stream')) {
		const data = await res.json();
		if (data.error) throw new Error(typeof data.error === 'string' ? data.error : 'Ollama error');
		const calls = toolCallsFromChatCompletion({ choices: [{ message: data.message }] });
		yield* eventsFromLegacyChat({ content: [{ text: data.message?.content || '' }], ...(calls.length ? { toolCalls: calls } : {}) });
		return;
	}
	yield* normalizeOllamaStream(res.body, signal);
}

function sceneStoppable() {
	return !!(isLoading && sceneAbort && selectedBackend !== 'agent');
}

function syncSceneSendButtons() {
	const stop = sceneStoppable();
	for (const btn of [sendButton, desktopSendButton]) {
		if (!btn) continue;
		btn.textContent = stop ? 'Stop' : 'Send';
		btn.disabled = !!(isLoading && !stop);
		btn.setAttribute('aria-label', stop ? 'Stop' : 'Send');
	}
}

function themeStoppable() {
	return !!(themeChatLoading && themeAbort);
}

function syncThemeSendButton() {
	if (!dchatThemeChatSend) return;
	const stop = themeStoppable();
	dchatThemeChatSend.textContent = stop ? 'Stop' : 'Send';
	dchatThemeChatSend.setAttribute('aria-label', stop ? 'Stop' : 'Send');
}
let keyboardShift = false;    // uppercase next character key
let keyboardSymbols = false;  // symbol layer toggled on
// VR windows (vrWindows.js). Every in-headset window is a live DOM element
// painted by htmlInCanvas.js: the menu (#desktop-chat), the keyboard
// (#gs-vr-keyboard) and the head-locked Hide/Show UI button (#gs-vr-hud).
// Created in initVrWindows(); null until then.
let vrWindows = null;
let vrMainWindow = null;
let photoCapture = null; // 📷 camera preview (photoCapture.js), set up with the chat input
let vrKeyboardWindow = null;
let vrHudWindow = null;
let vrDialogWindow = null;   // in-app dialog (gsDialog.js) as a VR window
let vrKeyboardOpen = false;   // a text field is being typed into with the headset system keyboard
let vrKeyboardTarget = null;  // the <input>/<textarea> VR typing edits
let vrSystemKeyboard = false; // headset/system keyboard is the active VR text path
let rayVisible = true;        // controller ray lines shown (cursor always shows)
let uiCollapsed = false;      // all main panels hidden for an unobstructed scene
let uiToggleDrag = null;      // hold-and-drag placement for #ui-toggle (set up later)

// Menu light: a point light just above the VR menu window (a child of
// panelAnchor, so it follows the menu in Fixed and Follow modes) that lights
// the menu's surroundings and the user's immediate area in dark scenes. The
// windows themselves are unlit (MeshBasicMaterial, toneMapped: false, fog:
// false), so they read the same in any lighting; the light is for the space
// around them. No shadows (Quest). Added on sessionstart, removed on
// sessionend; while the menu is hidden in XR its intensity is 0 instead of
// toggling visibility, because changing the number of lights recompiles
// every lit material (a hitch on Quest). Lives under panelAnchor, a system
// object, so Clear scene / exports / saved scenes never see it; also tagged
// gsNoExport for the 3D exporters.
const VR_MENU_LIGHT_INTENSITY = 1.6; // candela (physically based lights, three r180)
const VR_MENU_LIGHT_DISTANCE = 4;    // metres: menu, floor and the user, not the whole scene
const VR_MENU_LIGHT_ABOVE = 0.18;    // metres above the menu's top edge
const VR_MENU_LIGHT_FORWARD = 0.3;   // metres toward the user, so it lights the menu's front side
const vrMenuLight = new THREE.PointLight(0xfff4e0, VR_MENU_LIGHT_INTENSITY, VR_MENU_LIGHT_DISTANCE, 2);
vrMenuLight.name = 'gsMenuLight';
vrMenuLight.castShadow = false;
vrMenuLight.userData.gsNoExport = true;
vrMenuLight.userData.gsSystem = true;

let player = null;            // rig holding the camera + controllers (locomotion)
let viewOffset = null;        // child of player holding camera + controllers (identity transform)
let locomotionMode = 'free';  // 'off' (thumbsticks scroll) | 'planar' (First Person) | 'free' (WASD) - see dchat-nav-type
let _locoPrevTime = 0;        // previous frame timestamp for dt

// Speech-to-text: Web Speech API (SpeechRecognition). No recorder, no Whisper.
let speechSupported = false;
let micMode = 'off';           // 'off' | 'always' | 'ptt'
let pttHand = null;
let micListening = false;
let micStatusTimer = null;
let micTransient = null;
const micStatusEl = document.getElementById('gs-mic-status');
const vrHudMicEl = document.getElementById('gs-vr-hud-mic');
let isVRMode = true;
let vrBgHue = DEFAULT_BG_HSL.h;       // 0-360
let vrBgSat = DEFAULT_BG_HSL.s;      // 0-1
let vrBgLight = DEFAULT_BG_HSL.l;    // 0-1
let vrSkybox = null;     // inverted sphere to block passthrough in VR mode
let executedCodeBlocks = [];  // vr-exec code blocks from current chat session
// The one scene in the world. null = a blank scene (chat-built code only).
// { id, name, thumbnail, codeBlocks, createdAt, mergedFrom?, community*? }.
// Loading any scene replaces it (see replaceActiveScene); there is no list of
// stacked scenes. Chat history belongs to it and is reset with it.
let activeScene = null;
// Bumped every time the active scene is replaced; async work (community
// fetches, chat replies) started for an older scene checks it and drops out.
let sceneEpoch = 0;
let sceneFileExtension = 'vrscene';
let scenePanelSubTab = 'scenes'; // 'scenes' | 'code' | 'community' - see SCENE_PANEL_SUB_TABS
let communityScenesCache = []; // last-fetched list
let communityListTotal = 0;
let communityListPage = 1;
let communityListPages = 1;
let communityListTicket = 0;
const COMMUNITY_PAGE_SIZE = 10;
let communityThemesCache = [];
let communitySection = 'scenes'; // Community tab: 'scenes' | 'genres' | 'themes'
let communityGenreFilter = { mode: 'all' };
// In-flight fetches keyed by communityKey so spam-clicks share one apply.
const communityLoadInflight = new Map();
// Bumped by every Community click and every scene change; a fetch that lands
// with an older ticket is dropped (see loadCommunityScene).
let communityLoadTicket = 0;
// Applies run one at a time so two loads can't scene.add while the other is still executing.
let communityApplyChain = Promise.resolve();
let chatSection = 'scene'; // Chat tab: 'scene' | 'theme' | 'prompt' | 'mcp'
let displayOnlyMode = false; // share URL opened with editor chrome stripped
let pendingShare = null; // share modal payload { id, name, editorUrl, viewUrl }
// Community upload: "Allow others to export this scene" (Publish to Community
// modal and Share tab checkboxes). Starts at Allow on every page load.
let uploadAllowExport = true;
let lastUploadedName = ''; // name chosen in the last Community upload (prefills the next one)
let codeEditorDirty = false; // user has unsaved edits in Code tab
let codeHighlightApi = null; // set when Code tab highlight layer mounts
// HDRI state (textures filled later by initHdriControls; checked in applyEnvironmentMode)
let hdriEquirect = null;
let hdriPMREM = null;
let hdriObjectUrl = null;
let hdriPersistUrl = null;
let hdriUseAsBackground = true;
let hdriCurrentUrl = null; // http(s) or /api/... URL of the active HDRI (null for a local file)
let hdriFormat = null; // 'hdr' | 'exr' | 'image' of the active HDRI
let hdriLocalFile = null; // File picked from this computer (uploaded with Community scenes)
let hdriSceneDesc = null; // environmentHdri of the scene that set the active HDRI, else null
let hdriApplySeq = 0; // newest applyHdriFromUrl call wins
let hdriIntensity = 1; // scene.environmentIntensity and backgroundIntensity
let hdriRotationDeg = 0; // degrees around Y
let hdriPresetId = null; // HDRI_PRESETS id when the URL is one of them
let exposureOwnsToneMapping = false; // setExposure turned ACES on; reset may turn it off
let pmremGenerator = null;
const HDRI_URL_STORAGE_KEY = 'gs-hdri-url';
let codeEditorApplying = false;
let codeEditorLiveTimer = null;
let codeEditorLastApplied = ''; // last successfully applied / synced source
const CODE_EDITOR_LIVE_DEBOUNCE_MS = 500;

let pendingRename = null;
let pendingRenameKind = 'scene'; // 'scene' | 'theme'
let currentTheme = null; // last applied theme object { name, cssVars, customCSS }
let themeChatMessages = []; // API context for /api/theme-chat
let themeChatLoading = false;
let themeAbort = null;
let themeSendQueue = [];
let systemObjectIds = new Set();
let systemOverlayIds = new Set();
// A mesh added after the render loop has gone idle (a model that finishes
// downloading, a block that didn't await) still has to show up. The flat
// page parks WebGL on purpose; gsRequestFrames leaves it parked then.
{
	const sceneAdd = scene.add.bind(scene);
	scene.add = function (...objs) {
		const result = sceneAdd(...objs);
		for (const obj of objs) {
			if (!obj || systemObjectIds.has(obj.uuid)) continue;
			try { gsRequestFrames(1500); } catch { /* view mode is not ready during startup */ }
			break;
		}
		return result;
	};
}

// ============================================================================
// Expose globals for vr-exec code injection
// ============================================================================
window.THREE = THREE;
window.scene = scene;
window.camera = camera;
window.renderer = renderer;
window._vrAnimations = [];
// Canvas surfaces made by gsCreateCanvasSurface / gsCreateP5Surface (see the
// Environment + Dependencies section); disposed when the scene is cleared.
const gsSurfaces = new Set();

// Head-locked anchor for HUD elements the user *explicitly* asks to follow them.
// It is a child of the camera, so its origin matches the camera's translation.
const hud = new THREE.Group();
hud.name = 'hud';
camera.add(hud);

// Player rig ("dolly"): the camera (and, later, the controllers) ride inside it.
// Moving/rotating this group is the WebXR-correct way to move the user — three.js
// composes the rig's transform with the live headset pose. The camera must be in
// the scene graph for the HUD's children to render, which it now is via `player`.
// viewOffset sits between player and camera/controllers. It stays the identity
// (the old lay-down pitch was removed); injected scene code may still use it.
player = new THREE.Group();
player.name = 'player';
viewOffset = new THREE.Group();
viewOffset.name = 'viewOffset';
viewOffset.add(camera);
player.add(viewOffset);
scene.add(player);

window.hud = hud;

// World-anchored content root used in Walk-in-AR: scene content sits here on a
// ground plane and can be dragged with a finger. Outside AR it stays at origin
// and is unused (content lives directly under `scene`).
const arPlacementRoot = new THREE.Group();
arPlacementRoot.name = 'arPlacementRoot';
scene.add(arPlacementRoot);
window.arPlacementRoot = arPlacementRoot;

// Origin rotation (Environment tab, originGizmo.js): the frame the scene's
// content lives in. It sits at the origin inside arPlacementRoot, so Walk-in-AR
// still moves it as a whole. While it is rotated, everything scene code adds to
// `scene` is moved in here every frame (keeping its local transform, so code
// keeps working in scene coordinates); the player rig, panels, system lights
// and `hud` stay outside. Identity rotation leaves content directly under `scene`.
const gsOriginRoot = new THREE.Group();
gsOriginRoot.name = 'gsOriginRoot';
arPlacementRoot.add(gsOriginRoot);
window.gsOriginRoot = gsOriginRoot;
let originRotation = null; // createOriginRotation(), set up with the Environment tab below
let customControls = null; // createCustomControls(), set up with the Controls tab below
let customCameraModes = null; // createCustomCameraModes(), set up with the camera controls below
// Scene code removes with scene.remove(obj); that must still work for objects
// that were moved into the origin / AR placement group.
{
	const sceneRemove = scene.remove;
	scene.remove = function (...objects) {
		for (const o of objects) {
			if (o && o.parent && o.parent !== this && (o.parent === gsOriginRoot || o.parent === arPlacementRoot)) o.parent.remove(o);
			else sceneRemove.call(this, o);
		}
		return this;
	};
}

let arPlacementMarker = null; // subtle ring shown only in Walk-in-AR
let arDragging = false;
let arDragPointerId = null;
const _arGroundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
const _arRaycaster = new THREE.Raycaster();
const _arNdc = new THREE.Vector2();
const _arHit = new THREE.Vector3();
const _arLastHit = new THREE.Vector3();
const _arFwd = new THREE.Vector3();
const _arCamPos = new THREE.Vector3();

// ============================================================================
// XR Button Setup — immersive-vr or immersive-ar, picked by the AR / VR
// toggle next to it (Cardboard is separate, below).
// ============================================================================
// AR / VR mode. 'ar' = immersive-ar: the real room (Quest 3 passthrough, an
// ARCore phone's camera) behind the scene, so the colour skybox, the HDRI
// background and scene sky domes are hidden while it is on. 'vr' =
// immersive-vr with the colour skybox. Unsupported modes are disabled; the
// choice is remembered (gs.xrMode).
const XR_MODE_KEY = 'gs.xrMode';
let xrModePref = 'vr';
try { if (localStorage.getItem(XR_MODE_KEY) === 'ar') xrModePref = 'ar'; } catch { /* storage blocked */ }
const xrModeSupport = { vr: null, ar: null }; // null = still asking
let xrSessionMode = null; // 'immersive-vr' | 'immersive-ar' while presenting
let _xrSwitching = false; // a VR -> AR session switch is in flight (chooseXrMode)
function describeXrStartFailure(err, mode) {
	const label = mode === 'immersive-ar' ? 'AR' : 'VR';
	const name = err && err.name;
	if (name === 'InvalidStateError') {
		return `Could not start ${label}: a headset session is already starting or running. Wait a few seconds and tap Enter ${label} again. If it stays stuck, reload the page. On Windows PCVR, confirm SteamVR, Meta Quest Link, or Virtual Desktop is running and is the active OpenXR runtime.`;
	}
	if (name === 'NotAllowedError' || name === 'SecurityError') {
		return `The browser blocked the ${label} session. Tap Enter ${label} again to allow it.`;
	}
	if (name === 'NotSupportedError') {
		return `Could not start ${label}. The browser or OpenXR runtime rejected the session. Connect the headset, start SteamVR / Meta Quest Link / Virtual Desktop, and set that app as the active OpenXR runtime. Then tap Enter ${label} again.`;
	}
	return `Could not start ${label}: ${(err && err.message) || err || 'unknown error'}`;
}
const xrEntryButton = XRButton.createButton(renderer, {
	optionalFeatures: ['hit-test', 'dom-overlay', 'hand-tracking'],
	domOverlay: { root: overlayRoot },
	getMode: () => (effectiveXrMode() === 'ar' ? 'immersive-ar' : 'immersive-vr'),
	onSupport: (sup) => { xrModeSupport.vr = !!sup.vr; xrModeSupport.ar = !!sup.ar; renderXrModeToggle(); renderDomEnv(); },
	onSessionMode: (mode) => { xrSessionMode = mode; },
	onSessionError: (err, mode) => {
		const msg = describeXrStartFailure(err, mode);
		updateStatus(msg, 'error');
		gsAlert(msg, { title: mode === 'immersive-ar' ? 'Could not enter AR' : 'Could not enter VR' });
	}
});
if (!('xr' in navigator)) { xrModeSupport.vr = false; xrModeSupport.ar = false; }
// No-WebXR fallback is an <a> without an id; give it the same id for styling.
if (!xrEntryButton.id) xrEntryButton.id = 'XRButton';
// Lives in the window's top bar (#gs-dock in #desktop-chat-header), right
// before Exit VR (see index.html). Version and Cardboard are in Meta Settings.
const gsDock = document.getElementById('gs-dock');
if (gsDock) {
	gsDock.insertBefore(xrEntryButton, document.getElementById('gs-exit-vr-btn'));
} else {
	document.body.appendChild(xrEntryButton);
}
// AR | VR segmented toggle, right before Enter VR / Enter AR.
const xrModeToggle = document.createElement('div');
xrModeToggle.id = 'gs-xr-mode';
xrModeToggle.setAttribute('role', 'radiogroup');
xrModeToggle.setAttribute('aria-label', 'Immersive mode');
xrModeToggle.hidden = true;
for (const [id, text, title] of [['ar', 'AR', 'Augmented reality: your room (passthrough) behind the scene'], ['vr', 'VR', 'Virtual reality: the scene with a colour sky']]) {
	const b = document.createElement('button');
	b.type = 'button';
	b.dataset.xrMode = id;
	b.setAttribute('role', 'radio');
	b.textContent = text;
	b.title = title;
	b.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); chooseXrMode(id); });
	xrModeToggle.appendChild(b);
}
xrEntryButton.parentNode.insertBefore(xrModeToggle, xrEntryButton);
// 2D / 2.5D / 3D is chosen in Environment settings, not in this top bar.
const sceneViewStatus = document.createElement('div');
sceneViewStatus.id = 'gs-scene-view-status';
sceneViewStatus.setAttribute('role', 'status');
sceneViewStatus.hidden = true;
document.body.appendChild(sceneViewStatus);
const rerunBtn = document.createElement('button');
rerunBtn.type = 'button';
rerunBtn.id = 'gs-rerun-btn';
rerunBtn.className = 'gs-dock-btn';
rerunBtn.title = 'Re-run scene';
rerunBtn.setAttribute('aria-label', 'Re-run scene');
rerunBtn.textContent = 'Re-run';
rerunBtn.disabled = true;
rerunBtn.addEventListener('click', (e) => {
	e.stopPropagation();
	rerunCurrentScene();
});
const refocusBtn = document.createElement('button');
refocusBtn.type = 'button';
refocusBtn.id = 'gs-refocus';
refocusBtn.className = 'gs-dock-btn';
refocusBtn.title = 'Refocus the camera on the scene (F)';
refocusBtn.setAttribute('aria-label', 'Refocus camera');
refocusBtn.setAttribute('aria-keyshortcuts', 'F');
refocusBtn.textContent = 'Refocus';
refocusBtn.addEventListener('click', (e) => {
	e.stopPropagation();
	refocusCamera();
});
xrModeToggle.parentNode.insertBefore(rerunBtn, xrModeToggle);
if (gsDock) gsDock.insertBefore(refocusBtn, rerunBtn);
const clearSceneBtn = document.getElementById('dchat-clear-scene-btn');
if (gsDock && clearSceneBtn) gsDock.insertBefore(clearSceneBtn, rerunBtn.nextSibling);
// The mode Enter will start: the saved choice when this device supports it,
// else the one it does support.
function effectiveXrMode() {
	const { vr, ar } = xrModeSupport;
	if (xrModePref === 'ar') return ar === false && vr ? 'vr' : 'ar';
	return vr === false && ar ? 'ar' : 'vr';
}
// What the toggle shows as selected: inside a session, what you see now (an
// AR session shows the room, or the colour sky after "VR"); otherwise the
// mode Enter will start.
function currentXrModeShown() {
	if (renderer && renderer.xr && renderer.xr.isPresenting && xrSessionMode) {
		return xrSessionMode === 'immersive-ar' && !isVRMode ? 'ar' : 'vr';
	}
	return effectiveXrMode();
}
function renderXrModeToggle() {
	const known = xrModeSupport.vr !== null;
	xrModeToggle.hidden = !known || (!xrModeSupport.vr && !xrModeSupport.ar);
	const eff = currentXrModeShown();
	xrModeToggle.dataset.active = eff;
	xrModeToggle.classList.toggle('gs-xr-switching', _xrSwitching);
	for (const b of xrModeToggle.querySelectorAll('button')) {
		const id = b.dataset.xrMode;
		const ok = !!xrModeSupport[id];
		b.disabled = !ok;
		b.setAttribute('aria-checked', String(ok && id === eff));
		b.title = ok ? b.title.replace(/ \(not supported.*\)$/, '') : b.title.replace(/ \(not supported.*\)$/, '') + ` (not supported on this device/browser)`;
	}
	if (xrEntryButton.gsRefreshMode) xrEntryButton.gsRefreshMode();
}
function setXrModePref(mode) {
	if (mode !== 'ar' && mode !== 'vr') return;
	if (xrModeSupport[mode] === false) {
		updateStatus(mode === 'ar' ? 'AR (passthrough) isn’t supported on this device' : 'VR isn’t supported on this device', 'error');
		renderXrModeToggle();
		return;
	}
	xrModePref = mode;
	try { localStorage.setItem(XR_MODE_KEY, mode); } catch { /* storage blocked */ }
	renderXrModeToggle();
	renderDomEnv();
}
// AR | VR choice from the top-bar toggle or the Env tab (desktop, phone and
// the VR menu, which is the same DOM painted into the headset).
//  - Not in a session: remember it; Enter starts that mode.
//  - In an immersive-ar session: switch live. "VR" covers the room with the
//    colour sky, "AR" shows the room again. No new session, so no headset
//    fade, no permission prompt, nothing to go wrong.
//  - In an immersive-vr session, "AR": a VR session can't show passthrough
//    and the mode is fixed at requestSession, so end it and start
//    immersive-ar straight away (the controller click is the user gesture).
//    If the browser refuses (no gesture left, permission, not supported), the
//    choice is kept and an in-app dialog offers one tap to enter it.
function chooseXrMode(mode) {
	if (mode !== 'ar' && mode !== 'vr') return;
	const session = renderer && renderer.xr && renderer.xr.isPresenting ? xrSessionMode : null;
	if (!session) { setXrModePref(mode); return; }
	if (_xrSwitching) return;
	if (xrModeSupport[mode] === false) {
		gsAlert(mode === 'ar'
			? 'AR (passthrough) isn’t supported on this headset or browser, so GS stays in VR.'
			: 'VR isn’t supported on this headset or browser.', { title: 'Can’t switch mode' });
		return;
	}
	setXrModePref(mode);
	if (session === 'immersive-ar') {
		isVRMode = mode === 'vr';
		updateStatus(mode === 'vr' ? 'VR: colour sky' : 'AR: passthrough', 'connected');
		applyEnvironmentMode();
		renderDomEnv();
		renderXrModeToggle();
		return;
	}
	if (mode === 'vr') { renderXrModeToggle(); return; } // already in VR
	switchXrSession('immersive-ar');
}
async function switchXrSession(mode) {
	const name = mode === 'immersive-ar' ? 'AR' : 'VR';
	_xrSwitching = true;
	renderXrModeToggle();
	updateStatus(`Switching to ${name}…`, '');
	try {
		await xrEntryButton.gsSwitchTo(mode);
		updateStatus(`${name} started`, 'connected');
	} catch (err) {
		console.warn(`Switch to ${name} failed:`, err);
		const unsupported = err && err.name === 'NotSupportedError';
		if (unsupported) {
			if (mode === 'immersive-ar') xrModeSupport.ar = false;
			setXrModePref(mode === 'immersive-ar' ? 'vr' : 'ar');
		}
		_xrSwitching = false;
		renderXrModeToggle();
		renderDomEnv();
		const back = effectiveXrMode() === 'ar' ? 'AR' : 'VR';
		const presentingNow = renderer.xr.isPresenting;
		if (presentingNow) { updateStatus(`Couldn’t switch to ${name}`, 'error'); return; }
		// The old session has ended, so this is the normal page dialog; its
		// button is a real tap, which requestSession accepts.
		const ok = await gsConfirm(unsupported
			? `This headset or browser couldn’t start ${name}${err.message ? ` (${err.message})` : ''}. Go back into ${back}?`
			: `Switching to ${name} needs one more tap: the browser didn’t let GS start it straight away. ${name} is selected, so Enter ${name} starts it.`,
			{ title: `Switch to ${name}`, okLabel: `Enter ${back}`, cancelLabel: 'Not now' });
		if (ok && !renderer.xr.isPresenting) xrEntryButton.click();
	} finally {
		_xrSwitching = false;
		renderXrModeToggle();
	}
}
renderXrModeToggle();
window.gsXrMode = {
	get preferred() { return xrModePref; },
	get effective() { return effectiveXrMode(); },
	get support() { return { ...xrModeSupport }; },
	get session() { return xrSessionMode; },
	get passthrough() { return arPassthroughActive(); },
	get switching() { return _xrSwitching; },
	set: setXrModePref,
	choose: chooseXrMode
};

// Exit VR: shown only inside a VR session, in the same top bar, which is the
// top of the VR menu (CSS: body.gs-xr-presenting #gs-exit-vr-btn). One press
// ends the session; sessionend brings the desktop view back.
document.getElementById('gs-exit-vr-btn')?.addEventListener('click', (e) => {
	e.preventDefault();
	e.stopPropagation();
	exitXrToDesktop();
});
// XRButton rewrites textContent (ENTER VR / EXIT VR / VR NOT SUPPORTED);
// mirror that into data-xr-state so the dock can style usable vs. not.
function syncXrEntryButtonState() {
	const t = (xrEntryButton.textContent || '').toLowerCase();
	xrEntryButton.dataset.xrState = t.includes('exit') ? 'exit' : t.includes('enter') ? 'enter' : 'unavailable';
}
syncXrEntryButtonState();
new MutationObserver(syncXrEntryButtonState).observe(xrEntryButton, { childList: true, characterData: true, subtree: true });

// ============================================================================
// Mobile pseudo-XR: Google Cardboard (stereo + gyro) for phones that can't
// do immersive-vr (iPhone Safari has no WebXR; some Android browsers don't
// either). No 6DOF. Gyro matches look to the phone. Hold-to-walk nudges the
// camera; touch never orbits/rotates the view. AR / Walk-in-AR is not offered.
// ============================================================================
let mobileXRMode = null; // null | 'cardboard'
let mobileMoveHeld = false;
let arVideoStream = null;
const stereoCam = new THREE.StereoCamera();
stereoCam.eyeSep = 0.064; // average human interpupillary distance, metres

const cardboardBtn = document.getElementById('cardboard-btn');
const mobileXRExitBtn = document.getElementById('mobile-xr-exit');
const mobileXRWalkBtn = document.getElementById('mobile-xr-walk');
const mobileXrGizmoBar = document.getElementById('mobile-xr-gizmo-bar');
const mobileXrGizmoToggle = document.getElementById('mobile-xr-gizmo-toggle');
const mobileXrGizmoModes = document.getElementById('mobile-xr-gizmo-modes');
const mobileXrGizmoAll = document.getElementById('mobile-xr-gizmo-all');
const mobileXrGizmoTranslate = document.getElementById('mobile-xr-gizmo-translate');
const mobileXrGizmoRotate = document.getElementById('mobile-xr-gizmo-rotate');
const mobileXrGizmoScale = document.getElementById('mobile-xr-gizmo-scale');
const arVideoEl = document.getElementById('ar-camera-feed');

const isMobileUA = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);

// Cardboard only when immersive-vr isn't available. immersive-ar is not checked.
async function refreshMobileXRButtons() {
	if (!cardboardBtn) return;
	if (!isMobileUA || mobileXRMode) {
		cardboardBtn.hidden = true;
		return;
	}
	let vrOk = false;
	if ('xr' in navigator) {
		try { vrOk = await navigator.xr.isSessionSupported('immersive-vr'); } catch { /* unsupported */ }
	}
	cardboardBtn.hidden = vrOk;
	const note = document.getElementById('dchat-meta-cardboard-note');
	if (note) note.hidden = !cardboardBtn.hidden;
}

// Keep the Cardboard close X above the canvas, chat window, and modals.
function raiseMobileXRExitButton() {
	if (!mobileXRExitBtn) return;
	mobileXRExitBtn.style.zIndex = '2147483647';
	mobileXRExitBtn.style.pointerEvents = 'auto';
	document.body.appendChild(mobileXRExitBtn);
}
refreshMobileXRButtons();

// --- Device orientation → camera rotation (standard three.js algorithm) ---
const _doZee = new THREE.Vector3(0, 0, 1);
const _doEuler = new THREE.Euler();
const _doQ0 = new THREE.Quaternion();
const _doQ1 = new THREE.Quaternion(-Math.sqrt(0.5), 0, 0, Math.sqrt(0.5)); // -PI/2 around X
let _doAlpha = 0, _doBeta = 0, _doGamma = 0, _doOrient = 0;

function onDeviceOrientation(e) {
	_doAlpha = THREE.MathUtils.degToRad(e.alpha || 0);
	_doBeta = THREE.MathUtils.degToRad(e.beta || 0);
	_doGamma = THREE.MathUtils.degToRad(e.gamma || 0);
}
function onScreenOrientationChange() {
	_doOrient = (screen.orientation && typeof screen.orientation.angle === 'number')
		? THREE.MathUtils.degToRad(screen.orientation.angle)
		: 0;
}
function updateCameraFromDeviceOrientation() {
	_doEuler.set(_doBeta, _doAlpha, -_doGamma, 'YXZ');
	camera.quaternion.setFromEuler(_doEuler);
	camera.quaternion.multiply(_doQ1);
	camera.quaternion.multiply(_doQ0.setFromAxisAngle(_doZee, -_doOrient));
}

// iOS 13+ requires an explicit user-gesture-triggered permission prompt for
// motion/orientation events; every other platform just works.
async function requestDeviceOrientationPermission() {
	if (typeof DeviceOrientationEvent !== 'undefined' && typeof DeviceOrientationEvent.requestPermission === 'function') {
		try {
			return (await DeviceOrientationEvent.requestPermission()) === 'granted';
		} catch (err) {
			console.error('Device orientation permission error:', err);
			return false;
		}
	}
	return true;
}

function ensureArPlacementMarker() {
	if (arPlacementMarker) return arPlacementMarker;
	const ring = new THREE.Mesh(
		new THREE.RingGeometry(0.28, 0.34, 48),
		new THREE.MeshBasicMaterial({
			color: 0xffffff,
			transparent: true,
			opacity: 0.55,
			side: THREE.DoubleSide,
			depthWrite: false
		})
	);
	ring.rotation.x = -Math.PI / 2;
	ring.position.y = 0.01;
	ring.name = 'arPlacementMarker';
	ring.renderOrder = 5;
	arPlacementRoot.add(ring);
	arPlacementMarker = ring;
	return ring;
}

function isArUiTouchTarget(target) {
	if (!target || !target.closest) return false;
	return !!(
		target.closest('#mobile-xr-exit') ||
		target.closest('#mobile-xr-walk') ||
		target.closest('#mobile-xr-gizmo-bar') ||
		target.closest('#desktop-chat') ||
		target.closest('#export-modal') ||
		target.closest('#share-modal') ||
		target.closest('#rename-modal') ||
		target.closest('#gs-dialog-root') ||
		target.closest('#XRButton') ||
		target.closest('#gs-dock') ||
		target.closest('.mobile-xr-btn')
	);
}

function raycastGround(clientX, clientY, out) {
	_arNdc.x = (clientX / window.innerWidth) * 2 - 1;
	_arNdc.y = -(clientY / window.innerHeight) * 2 + 1;
	_arRaycaster.setFromCamera(_arNdc, camera);
	return _arRaycaster.ray.intersectPlane(_arGroundPlane, out) !== null;
}

/** Parent for world content: the origin root while it is rotated or Walk-in-AR is active. */
function getWorldContentParent() {
	return mobileXRMode === 'ar' || originRotationActive() ? gsOriginRoot : scene;
}

function originRotationActive() {
	return !!originRotation && !originRotation.isIdentity();
}

/** Every top-level user object: under the scene root, the AR placement group
 *  and the origin root (clear, export, hot-reload attribution all use this). */
function userContentRoots() {
	const out = [];
	for (const child of scene.children) {
		if (child === player || child === arPlacementRoot || systemObjectIds.has(child.uuid)) continue;
		out.push(child);
	}
	for (const parent of [arPlacementRoot, gsOriginRoot]) {
		for (const child of parent.children) {
			if (child === arPlacementMarker || child === gsOriginRoot || systemObjectIds.has(child.uuid)) continue;
			out.push(child);
		}
	}
	return out;
}

/** Move scene-root content into the (rotated) origin root, keeping each
 *  object's local transform: scene code places things in scene coordinates,
 *  so they land where the code meant inside the rotated frame. */
function adoptSceneContentIntoOrigin() {
	for (const child of gatherMovableSceneRoots()) {
		if (child.userData && child.userData.gsWorldLocked) continue;
		if (menuPriorityRoots.includes(child)) continue;
		gsOriginRoot.add(child);
	}
}

function gatherMovableSceneRoots() {
	const roots = [];
	for (const child of [...scene.children]) {
		if (child === player || child === arPlacementRoot) continue;
		if (arGizmoHelpers.includes(child)) continue;
		if (systemObjectIds.has(child.uuid)) continue;
		roots.push(child);
	}
	// Also pull any user content that somehow stayed under scene while marker/root exist
	return roots;
}

function adoptSceneContentIntoArPlacement() {
	for (const child of gatherMovableSceneRoots()) {
		gsOriginRoot.attach(child);
	}
}

function releaseArPlacementContentToScene() {
	for (const child of [...arPlacementRoot.children]) {
		if (child === arPlacementMarker || child === gsOriginRoot) continue;
		scene.attach(child);
	}
	// A rotated origin keeps its content (it is the scene's frame); otherwise
	// hand it back to the scene root where the AR placement left it.
	if (!originRotationActive()) {
		for (const child of [...gsOriginRoot.children]) scene.attach(child);
	}
}

function placeArAnchorInFrontOfCamera(distance = 1.6) {
	camera.getWorldPosition(_arCamPos);
	camera.getWorldDirection(_arFwd);
	_arFwd.y = 0;
	if (_arFwd.lengthSq() < 1e-6) _arFwd.set(0, 0, -1);
	_arFwd.normalize();
	arPlacementRoot.position.set(
		_arCamPos.x + _arFwd.x * distance,
		0,
		_arCamPos.z + _arFwd.z * distance
	);
	// Keep yaw so the scene faces the user
	arPlacementRoot.rotation.set(0, Math.atan2(_arFwd.x, _arFwd.z), 0);
}

function applyArGizmoAttachment() {
	for (const [mode, ctrl] of Object.entries(arTransformByMode)) {
		const helper = ctrl.getHelper();
		const want = arGizmoVisible && (arGizmoMode === 'all' || arGizmoMode === mode);
		if (want) {
			ctrl.attach(arPlacementRoot);
			ctrl.enabled = !arGizmoDragging || ctrl.dragging;
			ctrl.showX = true;
			ctrl.showY = true;
			ctrl.showZ = true;
			helper.visible = true;
		} else {
			ctrl.detach();
			ctrl.enabled = false;
			helper.visible = false;
		}
	}
}

function setArGizmoVisible(visible) {
	// Smartphones/tablets Walk-in-AR only — never in WebXR.
	if (renderer.xr.isPresenting || mobileXRMode !== 'ar') visible = false;
	arGizmoVisible = !!visible;
	if (!arGizmoVisible) arGizmoDragging = false;
	applyArGizmoAttachment();
	if (mobileXrGizmoToggle) {
		mobileXrGizmoToggle.textContent = arGizmoVisible ? 'Hide Gizmo' : 'Show Gizmo';
		mobileXrGizmoToggle.classList.toggle('active', arGizmoVisible);
	}
	if (mobileXrGizmoModes) mobileXrGizmoModes.classList.toggle('visible', arGizmoVisible);
}

function setArGizmoMode(mode) {
	const m = (mode === 'all' || mode === 'rotate' || mode === 'scale') ? mode : 'translate';
	arGizmoMode = m;
	applyArGizmoAttachment();
	for (const btn of [mobileXrGizmoAll, mobileXrGizmoTranslate, mobileXrGizmoRotate, mobileXrGizmoScale]) {
		if (!btn) continue;
		btn.classList.toggle('active', btn.dataset.mode === m);
	}
}

function setArPlacementActive(active) {
	ensureArPlacementMarker();
	if (arPlacementMarker) arPlacementMarker.visible = !!active;
	if (active) {
		adoptSceneContentIntoArPlacement();
		placeArAnchorInFrontOfCamera();
		// Touch must move the scene, never orbit/pan the camera (controls are
		// suspended while mobileXRMode is set).
		refreshCameraControls();
		renderer.domElement.style.touchAction = 'none';
		if (mobileXrGizmoBar) mobileXrGizmoBar.classList.add('visible');
		setArGizmoMode('all');
		setArGizmoVisible(true);
	} else {
		setArGizmoVisible(false);
		if (mobileXrGizmoBar) mobileXrGizmoBar.classList.remove('visible');
		releaseArPlacementContentToScene();
		arPlacementRoot.position.set(0, 0, 0);
		arPlacementRoot.rotation.set(0, 0, 0);
		arPlacementRoot.scale.set(1, 1, 1);
		arDragging = false;
		arDragPointerId = null;
		refreshCameraControls();
		renderer.domElement.style.touchAction = 'none';
	}
}

function onArPointerDown(e) {
	if (mobileXRMode !== 'ar' || renderer.xr.isPresenting) return;
	if (isArUiTouchTarget(e.target)) return;
	// When the transform gizmo is shown, placement goes through gizmo handles —
	// free ground drag is off so it doesn't fight axis grabs.
	if (arGizmoVisible || arGizmoDragging) return;
	if (!raycastGround(e.clientX, e.clientY, _arLastHit)) return;
	arDragging = true;
	arDragPointerId = e.pointerId;
	try { renderer.domElement.setPointerCapture(e.pointerId); } catch { /* ignore */ }
	e.preventDefault();
}

function onArPointerMove(e) {
	if (!arDragging || mobileXRMode !== 'ar') return;
	if (arDragPointerId != null && e.pointerId !== arDragPointerId) return;
	if (!raycastGround(e.clientX, e.clientY, _arHit)) return;
	const dx = _arHit.x - _arLastHit.x;
	const dz = _arHit.z - _arLastHit.z;
	arPlacementRoot.position.x += dx;
	arPlacementRoot.position.z += dz;
	_arLastHit.copy(_arHit);
	e.preventDefault();
}

function onArPointerUp(e) {
	if (!arDragging) return;
	if (arDragPointerId != null && e.pointerId !== arDragPointerId) return;
	arDragging = false;
	arDragPointerId = null;
}

renderer.domElement.addEventListener('pointerdown', onArPointerDown, { passive: false });
renderer.domElement.addEventListener('pointermove', onArPointerMove, { passive: false });
renderer.domElement.addEventListener('pointerup', onArPointerUp);
renderer.domElement.addEventListener('pointercancel', onArPointerUp);
renderer.domElement.addEventListener('pointerleave', onArPointerUp);

async function enterMobileXRMode(mode) {
	// AR / Walk-in-AR entry removed. Cardboard only.
	if (mode !== 'cardboard') return;

	const granted = await requestDeviceOrientationPermission();
	if (!granted) {
		updateStatus('Motion access denied - needed to look around', 'error');
		return;
	}

	isVRMode = true;

	window.addEventListener('deviceorientation', onDeviceOrientation);
	window.addEventListener('orientationchange', onScreenOrientationChange);
	onScreenOrientationChange();

	try { await document.documentElement.requestFullscreen(); } catch { /* best-effort */ }
	if (screen.orientation && screen.orientation.lock) {
		try { await screen.orientation.lock('landscape'); } catch { /* not all browsers allow this */ }
	}

	mobileXRMode = 'cardboard';
	refreshCameraControls();
	document.body.classList.add('gs-cardboard-active');
	if (cardboardBtn) cardboardBtn.hidden = true;
	mobileXRExitBtn.hidden = false;
	raiseMobileXRExitButton();
	mobileXRWalkBtn.hidden = false;
	updateStatus('Cardboard VR active', 'connected');
	applyEnvironmentMode();
	renderDomEnv();
}

function exitMobileXRMode() {
	if (!mobileXRMode) return;

	window.removeEventListener('deviceorientation', onDeviceOrientation);
	window.removeEventListener('orientationchange', onScreenOrientationChange);

	if (arVideoStream) {
		for (const track of arVideoStream.getTracks()) track.stop();
		arVideoStream = null;
	}
	if (arVideoEl) {
		arVideoEl.classList.remove('active');
		arVideoEl.srcObject = null;
	}

	if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
	if (screen.orientation && screen.orientation.unlock) {
		try { screen.orientation.unlock(); } catch { /* ignore */ }
	}

	const wasAr = mobileXRMode === 'ar';
	mobileXRMode = null;
	document.body.classList.remove('gs-cardboard-active');
	mobileMoveHeld = false;
	if (wasAr) setArPlacementActive(false);
	refreshCameraControls();
	resetCameraView(); // back to the default desktop view
	mobileXRExitBtn.hidden = true;
	mobileXRWalkBtn.hidden = true;
	isVRMode = true;
	applyEnvironmentMode();
	renderDomEnv();
	updateStatus('Ready', '');
	refreshMobileXRButtons();
}

cardboardBtn.addEventListener('click', () => enterMobileXRMode('cardboard'));
mobileXRExitBtn.addEventListener('click', exitMobileXRMode);
raiseMobileXRExitButton();

// touchstart/touchend (mobile) and mousedown/mouseup (desktop testing) both
// wired so this works whether it's a real touchscreen or a mouse.
mobileXRWalkBtn.addEventListener('touchstart', (e) => { e.preventDefault(); mobileMoveHeld = true; });
mobileXRWalkBtn.addEventListener('touchend', (e) => { e.preventDefault(); mobileMoveHeld = false; });
mobileXRWalkBtn.addEventListener('touchcancel', (e) => { e.preventDefault(); mobileMoveHeld = false; });
mobileXRWalkBtn.addEventListener('mousedown', () => { mobileMoveHeld = true; });
mobileXRWalkBtn.addEventListener('mouseup', () => { mobileMoveHeld = false; });
mobileXRWalkBtn.addEventListener('mouseleave', () => { mobileMoveHeld = false; });

mobileXrGizmoToggle?.addEventListener('click', () => {
	if (mobileXRMode !== 'ar' || renderer.xr.isPresenting) return;
	setArGizmoVisible(!arGizmoVisible);
});
mobileXrGizmoAll?.addEventListener('click', () => setArGizmoMode('all'));
mobileXrGizmoTranslate?.addEventListener('click', () => setArGizmoMode('translate'));
mobileXrGizmoRotate?.addEventListener('click', () => setArGizmoMode('rotate'));
mobileXrGizmoScale?.addEventListener('click', () => setArGizmoMode('scale'));


// ============================================================================
// Lighting
// ============================================================================
// Named so AI scene code can find and dim them (see the photorealistic
// lighting section of SYSTEM_PROMPT in server.js).
const ambientLight = new THREE.AmbientLight(0xffffff, DEFAULT_AMBIENT);
ambientLight.name = 'gsDefaultAmbient';
scene.add(ambientLight);

const directionalLight = new THREE.DirectionalLight(0xffffff, DEFAULT_SUN);
directionalLight.name = 'gsDefaultKey';
directionalLight.position.set(0, 2, 1);
scene.add(directionalLight);

// VR skybox: large inverted sphere to block passthrough when in VR mode
const skyboxGeo = new THREE.SphereGeometry(50, 32, 16);
const skyboxMat = new THREE.MeshBasicMaterial({ side: THREE.BackSide, color: 0x1a1a2e });
vrSkybox = new THREE.Mesh(skyboxGeo, skyboxMat);
vrSkybox.visible = false;
scene.add(vrSkybox);

// Renders the same message list into the desktop (non-XR) DOM chat window.
function renderDomChat() {
	if (!desktopChatMessages) return;

	desktopChatMessages.innerHTML = '';
	for (const msg of displayMessages) {
		if (msg.mcpCall) {
			const details = document.createElement('details');
			fillMcpCall(details, msg.mcpCall);
			desktopChatMessages.appendChild(details);
			continue;
		}
		const bubble = document.createElement('div');
		bubble.className = 'dchat-msg ' + (msg.role === 'user' ? 'user' : 'assistant');
		const text = document.createElement('div');
		text.className = 'dchat-msg-text';
		// Kept on the message so expand/wrap survive the innerHTML rebuild (desktop and the VR menu share this DOM).
		if (!msg.execBlockUi || typeof msg.execBlockUi !== 'object') msg.execBlockUi = Object.create(null);
		fillChatBubbleText(text, msg.content, msg.executedBlocks, msg.execBlockUi);
		bubble.appendChild(text);
		if (msg.attachments && msg.attachments.length) {
			const strip = document.createElement('div');
			strip.className = 'dchat-attach-strip';
			for (const att of msg.attachments) strip.appendChild(renderAttachmentThumb(att, { removable: false }));
			bubble.appendChild(strip);
		}
		if (msg.streaming) bubble.classList.add('streaming');
		if (msg.history) GSContext.decorateBubble(bubble, msg); // restored creation history
		desktopChatMessages.appendChild(bubble);
	}
	if (isLoading && !sceneStreamLive) {
		const thinking = document.createElement('div');
		thinking.className = 'dchat-msg thinking';
		thinking.textContent = thinkingStatusText();
		desktopChatMessages.appendChild(thinking);
	}
	desktopChatMessages.scrollTop = desktopChatMessages.scrollHeight;
}

// ============================================================================
// VR text entry (headset system keyboard)
// ============================================================================
// Clicking a text field in a VR window focuses a real in-viewport HTML field
// so the headset system keyboard opens (WebXR: focus() on an HTML field while
// the session is presenting). The painted field stays the source of truth:
// proxy input/blur sync typing, editing, backspace and Enter back into that
// field. Focusing a text field never opens the in-scene QWERTY window.
//
// Each row is laid out left-to-right; a key's `w` is a relative width weight. A
// plain string is a character key; an object declares a control key or a char key
// with a custom label.
const KB_ROWS_LETTERS = [
	['1', '2', '3', '4', '5', '6', '7', '8', '9', '0'],
	['q', 'w', 'e', 'r', 't', 'y', 'u', 'i', 'o', 'p'],
	['a', 's', 'd', 'f', 'g', 'h', 'j', 'k', 'l'],
	[{ label: '⇧', action: 'shift', w: 1.5 }, 'z', 'x', 'c', 'v', 'b', 'n', 'm', { label: '⌫', action: 'backspace', w: 1.5 }],
	[{ label: '?123', action: 'symbols', w: 2 }, { label: 'space', action: 'space', w: 5 }, '.', { label: 'Send', action: 'enter', w: 2 }]
];
const KB_ROWS_SYMBOLS = [
	['1', '2', '3', '4', '5', '6', '7', '8', '9', '0'],
	['!', '@', '#', '$', '%', '&', '*', '(', ')', '/'],
	['-', '_', '=', '+', ':', ';', ',', '?', '\''],
	[{ label: '"', action: 'char' }, '[', ']', '{', '}', '<', '>', '~', { label: '⌫', action: 'backspace', w: 1.5 }],
	[{ label: 'abc', action: 'symbols', w: 2 }, { label: 'space', action: 'space', w: 5 }, '.', { label: 'Send', action: 'enter', w: 2 }]
];

function normalizeKey(key) {
	if (typeof key === 'string') {
		return { label: key, value: key, action: 'char', w: 1 };
	}
	return {
		label: key.label,
		value: key.value !== undefined ? key.value : key.label,
		action: key.action || 'char',
		w: key.w || 1
	};
}

// The chat field that speech-to-text and the VR keyboard's Send target: the
// Theme chat input when that sub-tab is showing, else the Scene chat input.
function activeChatField() {
	return chatSection === 'theme' && dchatThemeChatInput ? dchatThemeChatInput : desktopChatInput;
}

// Put dictated text into the active chat field (and the legacy hidden input).
function setInputText(text) {
	const field = activeChatField();
	if (field) {
		field.value = text;
		field.dispatchEvent(new Event('input', { bubbles: true }));
	}
	if (chatInput) chatInput.value = text;
	syncXrKeyboardProxyFromTarget();
}

// Send whatever is in the active chat field (VR keyboard Send / voice auto-send).
function sendActiveChatField() {
	if (chatSection === 'theme' && dchatThemeChatInput) sendThemeChat();
	else if (desktopSendButton) desktopSendButton.click();
}

// ============================================================================
// Pointer Ray Visibility Toggle
// ============================================================================
// Hide the ray *lines* for an unobstructed view while keeping the intersection
// cursor (reticle) so the user can still aim. Bound to the B/Y controller button.
function toggleRayVisibility() {
	rayVisible = !rayVisible;
	for (const ray of controllerRays) {
		if (ray) ray.visible = rayVisible;
	}
	updateStatus(rayVisible ? 'Pointer lines on' : 'Pointer lines off (cursor only)', '');
}

// ============================================================================
// Speech-to-text (Web Speech API only)
// ============================================================================
// Always-on (the mic button) and controller push-to-talk both use
// SpeechRecognition / webkitSpeechRecognition. There is no recorder and no
// Whisper model. Browsers without the API (Firefox, and most headset
// browsers) get the mic controls disabled and a short note.
//   • Always-on: continuous recognition, interim text in the status line,
//     each final phrase is sent to the active chat. Restarts after onend
//     and soft errors, with backoff. no-speech is ignored. not-allowed stops.
//   • iOS: start() runs inside the mic-button click. The session ends when
//     the page is hidden; coming back resumes it.
//   • Push-to-talk (A/X): the same recognizer, started on press and stopped
//     on release. A controller press is not a click, so the first start can
//     fail until the mic button has been used.
//   • If the page speaks (speechSynthesis or GS.tts), recognition pauses until
//     the utterance ends so the mic does not hear itself.
const VOICE_UNSUPPORTED = "Voice input isn't supported in this browser";

function micInXr() {
	return !!(renderer && renderer.xr && renderer.xr.isPresenting);
}

function micSteadyStatus() {
	if (voiceEngine === 'unsupported') return { state: 'unsupported', text: VOICE_UNSUPPORTED, hud: 'No voice' };
	if (voiceEngine === 'whisper') {
		const loading = !sttModelReady && (micMode !== 'off' || sttWaiting > 0);
		const loadText = `Loading speech model… ${sttPct}%` + (sttTotalMb() ? ` of ${sttTotalMb()} MB` : '') + ' (first time only)';
		if (micMode === 'always') {
			if (micListening) return { state: 'listening', text: 'Listening — speak, then pause to send', hud: 'Listening' };
			if (loading) return { state: 'loading', text: loadText, hud: `Loading ${sttPct}%` };
			return { state: 'starting', text: 'Starting microphone…', hud: 'Starting…' };
		}
		if (micMode === 'ptt') {
			if (micListening && sttModelReady) return { state: 'listening', text: 'Listening — release to send', hud: 'Listening' };
			if (micListening) return { state: 'loading', text: loadText + ' — keep holding, then release', hud: `Loading ${sttPct}%` };
			return { state: 'starting', text: 'Starting microphone…', hud: 'Starting…' };
		}
		if (loading) return { state: 'loading', text: loadText, hud: `Loading ${sttPct}%` };
		return { state: 'idle', text: '', hud: '' };
	}
	if (micMode === 'always') {
		if (micListening) return { state: 'listening', text: 'Listening — speak, then pause to send', hud: 'Listening' };
		return { state: 'starting', text: 'Starting voice input…', hud: 'Starting…' };
	}
	if (micMode === 'ptt') {
		if (micListening) return { state: 'listening', text: 'Listening — release to send', hud: 'Listening' };
		return { state: 'starting', text: 'Starting voice input…', hud: 'Starting…' };
	}
	return { state: 'idle', text: '', hud: '' };
}

function renderMicStatus() {
	const s = micTransient || micSteadyStatus();
	if (micStatusEl) {
		micStatusEl.textContent = s.text || '';
		micStatusEl.hidden = !s.text;
		micStatusEl.dataset.state = s.state;
	}
	if (vrHudMicEl) {
		vrHudMicEl.textContent = s.hud ? '🎤 ' + s.hud : '';
		vrHudMicEl.hidden = !s.hud;
		vrHudMicEl.dataset.state = s.state;
	}
}

function setMicStatus(state, text, { hud = null, autoHideMs = 0 } = {}) {
	clearTimeout(micStatusTimer);
	micTransient = text ? { state, text, hud: hud == null ? text : hud } : null;
	renderMicStatus();
	if (text) updateStatus(text, state === 'error' || state === 'blocked' ? 'error' : '');
	if (micTransient && autoHideMs) {
		const mine = micTransient;
		micStatusTimer = setTimeout(() => { if (micTransient === mine) { micTransient = null; renderMicStatus(); } }, autoHideMs);
	}
}

function clearMicTransient() {
	clearTimeout(micStatusTimer);
	micTransient = null;
	renderMicStatus();
}

let voiceEngine = 'unsupported'; // 'web-speech' | 'unsupported'
let recognition = null;
let voiceSuppressRestart = false;
let voiceRestartTimer = 0;
let voiceBackoff = 300;
let voiceHidden = false;
let voicePausedForTts = false;
let voiceInGesture = false;
let voiceInterim = '';
let voicePttText = '';
let voicePttSend = false;
let voiceLastSent = '';
let voiceLastSentAt = 0;
// Whisper fallback state. Nothing here is loaded until the fallback is chosen.
let sttPipelinePromise = null;
let sttModelReady = false;
let sttRun = null;
let sttWorker = null;
let sttWorkerBroken = false;
let sttFiles = {};
let sttPct = 0;
let sttWaiting = 0;
let sttQueue = Promise.resolve();
let sttBusy = false;
let micStream = null;
let mediaRecorder = null;
let micReleaseTimer = null;
let vadContext = null;
let vadAnalyser = null;
let vadData = null;
let vadSpeaking = false;
let vadSilenceMs = 0;
let vadLastTime = 0;
let vadNoise = null;
let vadSpeechMs = 0;
let vadSegStart = 0;
let vadRaf = 0;
const micStats = { segments: 0, rotations: 0, lastSegmentMs: 0, dropped: 0 };

function speechRecognitionCtor() {
	if (typeof window === 'undefined') return null;
	return window.SpeechRecognition || window.webkitSpeechRecognition || null;
}

function voiceLang() {
	const lang = (navigator.language || '').trim();
	return lang || 'en-US';
}

function ttsSpeaking() {
	try {
		if (window.GS?.tts?.speaking) return true;
		return !!(window.speechSynthesis && window.speechSynthesis.speaking);
	} catch { return false; }
}

let voiceMicMutedForTts = false;

function muteMicForTts(muted) {
	if (!micStream) return;
	for (const track of micStream.getAudioTracks()) track.enabled = !muted;
}

// Pauses Web Speech and the Whisper fallback while anything is speaking,
// including meSpeak. Idempotent: speechSynthesis.speak and GS.tts both call it.
function pauseVoiceForTts() {
	voicePausedForTts = true;
	if (micMode !== 'off' && !voiceMicMutedForTts) {
		muteMicForTts(true);
		voiceMicMutedForTts = true;
	}
	if (micMode !== 'always') return;
	voiceSuppressRestart = true;
	if (recognition) { try { recognition.stop(); } catch { /* already stopped */ } }
	if (voiceEngine === 'whisper') {
		resetVadSegment();
		const old = mediaRecorder;
		mediaRecorder = null;
		if (old) stopRecorder(old);
	}
}

function resumeVoiceAfterTts() {
	if (!voicePausedForTts) return;
	const restart = micMode === 'always';
	voicePausedForTts = false;
	if (voiceMicMutedForTts) {
		muteMicForTts(false);
		voiceMicMutedForTts = false;
	}
	if (!restart) return;
	voiceSuppressRestart = false;
	resetVadSegment();
	if (voiceEngine === 'whisper' && micListening && micStreamLive() && !mediaRecorder) startUtterance();
	if (voiceEngine === 'web-speech' && document.visibilityState !== 'hidden') startRecognition();
}

function hookSpeechSynthesis() {
	const synth = window.speechSynthesis;
	if (!synth || synth.__gsHooked || typeof synth.speak !== 'function') return;
	const orig = synth.speak.bind(synth);
	synth.speak = (utterance) => {
		pauseVoiceForTts();
		const resume = () => resumeVoiceAfterTts();
		try {
			utterance.addEventListener('end', resume);
			utterance.addEventListener('error', resume);
		} catch { /* not an EventTarget */ }
		return orig(utterance);
	};
	synth.__gsHooked = true;
}

function whisperCaptureOk() {
	return !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia && window.MediaRecorder);
}

function initSpeech() {
	const web = !!speechRecognitionCtor();
	const whisper = whisperCaptureOk();
	speechSupported = web || whisper;
	voiceEngine = web ? 'web-speech' : (whisper ? 'whisper' : 'unsupported');
	console.info('[GS] voice engine: ' + voiceEngine);
	if (web) hookSpeechSynthesis();
	document.addEventListener('visibilitychange', onVoiceVisibility);
	applyVoiceAvailability();
}

function voiceEngineLabel() {
	if (voiceEngine === 'web-speech') return 'Voice input: Web Speech API (' + voiceLang() + ').';
	if (voiceEngine === 'whisper') return 'Voice input: Whisper (in-browser fallback).';
	return VOICE_UNSUPPORTED + '.';
}

function applyVoiceAvailability() {
	const ok = voiceEngine !== 'unsupported';
	for (const btn of [document.getElementById('mic-button'), document.getElementById('desktop-mic-button')]) {
		if (!btn) continue;
		btn.disabled = !ok;
		btn.title = ok ? 'Toggle always-on voice input' : VOICE_UNSUPPORTED;
	}
	const note = document.getElementById('gs-voice-engine');
	if (note) note.textContent = voiceEngineLabel();
	if (!ok) setMicStatus('unsupported', VOICE_UNSUPPORTED, { hud: 'No voice' });
}

function cleanTranscript(text) {
	const t = String(text || '')
		.replace(/\[[^\]]*\]|\([^)]*\)|\*[^*]*\*|<[^>]*>|[♪♫♩♬]+/g, ' ')
		.replace(/\s+/g, ' ')
		.trim();
	return /[\p{L}\p{N}]/u.test(t) ? t : '';
}

function clipQuote(text) {
	return text.length > 60 ? text.slice(0, 57) + '…' : text;
}

function deliverTranscript(text) {
	const clean = cleanTranscript(text);
	if (!clean) return;
	const now = Date.now();
	if (clean === voiceLastSent && now - voiceLastSentAt < 1500) return;
	voiceLastSent = clean;
	voiceLastSentAt = now;
	voiceBackoff = 300;
	setInputText(clean);
	// A phrase spoken while a reply is in flight is queued by sendMessage, same as a typed one.
	sendActiveChatField();
	setMicStatus('sent', `Sent: “${clipQuote(clean)}”`, { hud: 'Sent', autoHideMs: 2500 });
}

function ensureRecognition() {
	if (recognition) return recognition;
	const Ctor = speechRecognitionCtor();
	if (!Ctor) return null;
	const rec = new Ctor();
	rec.continuous = true;
	rec.interimResults = true;
	rec.lang = voiceLang();
	rec.onstart = () => {
		micListening = true;
		voiceBackoff = 300;
		clearMicTransient();
		updateMicButtonDOM();
	};
	rec.onresult = (ev) => {
		if (ttsSpeaking() || voicePausedForTts) return;
		let finalText = '';
		let interimText = '';
		const list = ev.results || [];
		const from = ev.resultIndex || 0;
		for (let i = from; i < list.length; i++) {
			const row = list[i];
			const said = row && row[0] && row[0].transcript ? row[0].transcript : '';
			if (row && row.isFinal) finalText += said;
			else interimText += said;
		}
		voiceInterim = cleanTranscript(interimText);
		if (voiceInterim && !finalText) {
			setMicStatus('listening', `Hearing: “${clipQuote(voiceInterim)}”`, { hud: '…' });
		}
		const finals = cleanTranscript(finalText);
		if (!finals) return;
		if (micMode === 'ptt') {
			voicePttText = cleanTranscript(`${voicePttText} ${finals}`);
			return;
		}
		voiceInterim = '';
		deliverTranscript(finals);
	};
	rec.onerror = (ev) => {
		const err = (ev && ev.error) || '';
		if (err === 'no-speech' || err === 'aborted') return;
		if (err === 'not-allowed') {
			voiceSuppressRestart = true;
			micMode = 'off';
			micListening = false;
			pttHand = null;
			updateMicButtonDOM();
			setMicStatus('blocked', 'Microphone blocked. Allow it for this site, then press the mic button again.', { hud: 'Mic blocked' });
			return;
		}
		if (err === 'service-not-allowed' || err === 'network') {
			voiceSuppressRestart = true;
			fallBackToWhisper(err);
			return;
		}
		console.warn('[GS] speech recognition:', err || 'error');
	};
	rec.onend = () => {
		micListening = false;
		updateMicButtonDOM();
		if (voicePttSend) {
			finishPushToTalk();
			return;
		}
		if (voiceSuppressRestart || voicePausedForTts || voiceHidden) return;
		if (micMode !== 'always') return;
		if (document.visibilityState === 'hidden') {
			voiceHidden = true;
			return;
		}
		scheduleVoiceRestart();
	};
	recognition = rec;
	return rec;
}

function scheduleVoiceRestart() {
	clearTimeout(voiceRestartTimer);
	const wait = voiceBackoff;
	voiceBackoff = Math.min(4000, Math.round(voiceBackoff * 1.8));
	voiceRestartTimer = setTimeout(() => {
		if (micMode === 'always' && !voiceSuppressRestart && !voicePausedForTts && document.visibilityState !== 'hidden') {
			startRecognition();
		}
	}, wait);
}

function startRecognition() {
	const rec = ensureRecognition();
	if (!rec) return false;
	rec.continuous = true;
	rec.interimResults = true;
	rec.lang = voiceLang();
	try {
		rec.start();
		micListening = true;
		return true;
	} catch (err) {
		if (err && err.name === 'InvalidStateError') return true;
		if (!voiceInGesture) {
			setMicStatus('info', 'Tap the mic button to keep listening.', { hud: 'Tap mic', autoHideMs: 4000 });
			return false;
		}
		setMicStatus('error', 'Could not start voice input.', { hud: 'Voice failed', autoHideMs: 4000 });
		return false;
	}
}

function stopRecognition() {
	voiceSuppressRestart = true;
	clearTimeout(voiceRestartTimer);
	if (!recognition) return;
	try { recognition.stop(); } catch { /* already stopped */ }
}

function onVoiceVisibility() {
	if (!speechSupported || micMode !== 'always') return;
	if (document.visibilityState === 'hidden') {
		voiceHidden = true;
		voiceSuppressRestart = true;
		if (recognition) { try { recognition.stop(); } catch { /* ignore */ } }
		return;
	}
	if (!voiceHidden) return;
	voiceHidden = false;
	voiceSuppressRestart = false;
	voiceBackoff = 300;
	startRecognition();
}

async function toggleMicAlwaysOn() {
	if (voiceEngine === 'unsupported') {
		setMicStatus('unsupported', VOICE_UNSUPPORTED, { hud: 'No voice' });
		return;
	}
	if (micMode === 'always') { stopAlwaysOn(); return; }
	if (micMode === 'ptt') return;
	if (voiceEngine === 'whisper') { await beginWhisperAlways(); return; }
	voiceSuppressRestart = false;
	voiceHidden = false;
	voicePausedForTts = false;
	voiceBackoff = 300;
	voiceInterim = '';
	micMode = 'always';
	micListening = false;
	clearMicTransient();
	updateMicButtonDOM();
	voiceInGesture = true;
	try { startRecognition(); }
	finally { voiceInGesture = false; }
	updateMicButtonDOM();
}

function stopMicCapture() {
	voiceSuppressRestart = true;
	voicePttSend = false;
	clearTimeout(voiceRestartTimer);
	whisperVadStop();
	micMode = 'off';
	micListening = false;
	pttHand = null;
	voiceInterim = '';
	voicePttText = '';
	if (recognition) { try { recognition.stop(); } catch { /* ignore */ } }
	if (typeof stopVad === 'function') stopVad();
	const rec = mediaRecorder;
	mediaRecorder = null;
	if (rec && rec.state !== 'inactive') { try { rec.stop(); } catch { /* ignore */ } }
	if (typeof releaseMicStream === 'function') releaseMicStream();
	updateMicButtonDOM();
}

function stopAlwaysOn() {
	stopMicCapture();
	setMicStatus('off', 'Mic off', { hud: '', autoHideMs: 2000 });
}

async function startPTT(hand) {
	if (voiceEngine === 'unsupported') {
		setMicStatus('unsupported', VOICE_UNSUPPORTED, { hud: 'No voice' });
		return;
	}
	if (voiceEngine === 'whisper') { await startWhisperPTT(hand); return; }
	if (micMode !== 'off') return;
	micMode = 'ptt';
	pttHand = hand;
	voicePttText = '';
	voiceInterim = '';
	voicePttSend = false;
	voiceSuppressRestart = true;
	micListening = false;
	clearMicTransient();
	updateMicButtonDOM();
	const started = startRecognition();
	if (!started) {
		micMode = 'off';
		pttHand = null;
		updateMicButtonDOM();
	}
}

function finishPushToTalk() {
	const text = cleanTranscript(`${voicePttText} ${voiceInterim}`);
	voicePttSend = false;
	voicePttText = '';
	voiceInterim = '';
	micMode = 'off';
	micListening = false;
	pttHand = null;
	voiceSuppressRestart = true;
	updateMicButtonDOM();
	if (text) deliverTranscript(text);
	else renderMicStatus();
}

async function stopPTT(hand) {
	if (micMode !== 'ptt' || hand !== pttHand) return;
	if (voiceEngine === 'whisper') { await stopWhisperPTT(hand); return; }
	voicePttSend = true;
	voiceSuppressRestart = true;
	if (recognition) {
		try { recognition.stop(); return; } catch { /* fall through */ }
	}
	finishPushToTalk();
}

function updateMicButtonDOM() {
	const on = micMode !== 'off';
	const listening = on && micListening;
	for (const btn of [document.getElementById('mic-button'), desktopMicButton]) {
		if (!btn || btn.disabled && !speechSupported) continue;
		btn.classList.toggle('listening', listening);
		btn.classList.toggle('mic-pending', on && !listening);
		btn.setAttribute('aria-pressed', String(on));
	}
	renderMicStatus();
}

const STT_CDN = 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@3/+esm';
const STT_MODEL = 'Xenova/whisper-tiny.en';
// Adaptive voice-activity detection: speech is energy well above a running
// noise floor, so a fan / headset hiss neither counts as speech nor keeps a
// segment open forever.
const VAD_MIN_THRESHOLD = 0.008;   // never treat less than this RMS as speech
const VAD_FLOOR_FACTOR = 2.0;      // speech threshold = floor * factor + margin
const VAD_FLOOR_MARGIN = 0.004;
const VAD_HOLD_RATIO = 0.7;        // once speaking, stay "speaking" down to 70% of the threshold
const VAD_SILENCE_MS = 800;        // trailing silence that ends an utterance
const VAD_MIN_SPEECH_MS = 200;     // shorter bursts (clicks, bumps) are dropped
const VAD_MAX_SEGMENT_MS = 15000;  // a segment is cut and sent after this long
const VAD_IDLE_ROTATE_MS = 5000;   // silent recording is restarted so segments stay short
const MIC_USED_KEY = 'gs.micUsed'; // set once the mic has worked; gates the Enter VR permission ask
const MIC_RELEASE_MS = 30000;      // keep the stream this long after push-to-talk for quick re-press
const MIC_PROMPT_HINT_MS = 7000;   // no answer to the permission ask by then: explain where to look
const IS_QUEST_BROWSER = /OculusBrowser|Quest/i.test(navigator.userAgent || '');

function sttTotalMb() {
	let t = 0;
	for (const f of Object.values(sttFiles)) t += f.total || 0;
	return t ? Math.round(t / 1048576) : 0;
}

function onSttProgress(p) {
	if (!p || !p.file) return;
	if (p.status === 'progress' && p.total) sttFiles[p.file] = { loaded: p.loaded || 0, total: p.total };
	else if (p.status === 'done' && sttFiles[p.file]) sttFiles[p.file].loaded = sttFiles[p.file].total;
	let l = 0, t = 0;
	for (const f of Object.values(sttFiles)) { l += f.loaded; t += f.total; }
	const pct = t ? Math.min(99, Math.floor((l / t) * 100)) : 0;
	if (pct !== sttPct) { sttPct = pct; if (!micTransient) renderMicStatus(); }
}

// ---- Whisper (worker first, main thread fallback) ---------------------------
const STT_WORKER_SRC = `
let asr = null;
self.onmessage = async (e) => {
	const m = e.data;
	try {
		if (m.type === 'load') {
			const { pipeline, env } = await import(m.cdn);
			env.allowLocalModels = false;
			asr = await pipeline('automatic-speech-recognition', m.model, {
				progress_callback: (p) => { try { self.postMessage({ type: 'progress', p: { status: p.status, file: p.file, loaded: p.loaded, total: p.total } }); } catch (err) {} }
			});
			self.postMessage({ type: 'ready' });
		} else if (m.type === 'run') {
			const out = await asr(m.audio);
			self.postMessage({ type: 'result', id: m.id, text: out && out.text ? out.text : '' });
		}
	} catch (err) {
		self.postMessage({ type: 'error', id: m.id, name: err && err.name, message: String((err && err.message) || err) });
	}
};`;

const STT_WORKER_STALL_MS = 45000;

function loadSttInWorker() {
	return new Promise((resolve, reject) => {
		let w;
		try {
			const url = URL.createObjectURL(new Blob([STT_WORKER_SRC], { type: 'text/javascript' }));
			w = new Worker(url, { type: 'module' });
			URL.revokeObjectURL(url);
		} catch (e) { reject(e); return; }
		const pending = new Map();
		let nextId = 1;
		let ready = false;
		// Watchdog: if the worker goes quiet while loading (no progress or ready
		// for STT_WORKER_STALL_MS), give up on it and fall back to the main thread
		// rather than sitting at "Loading… 99%" forever.
		let stall = 0;
		const armStall = () => {
			clearTimeout(stall);
			if (!ready) stall = setTimeout(() => fail(new Error('speech worker stalled while loading')), STT_WORKER_STALL_MS);
		};
		const fail = (err) => {
			clearTimeout(stall);
			for (const p of pending.values()) p.reject(err);
			pending.clear();
			if (!ready) reject(err);
		};
		w.onerror = (ev) => { ev.preventDefault?.(); fail(new Error(ev.message || 'speech worker failed')); };
		w.onmessage = (ev) => {
			const m = ev.data || {};
			if (m.type === 'progress') { onSttProgress(m.p); armStall(); }
			else if (m.type === 'ready') {
				ready = true;
				clearTimeout(stall);
				resolve((audio) => new Promise((res, rej) => {
					const id = nextId++;
					pending.set(id, { resolve: res, reject: rej });
					w.postMessage({ type: 'run', id, audio }, [audio.buffer]);
				}));
			} else if (m.type === 'result') {
				const p = pending.get(m.id); pending.delete(m.id); if (p) p.resolve(m.text);
			} else if (m.type === 'error') {
				const err = Object.assign(new Error(m.message), { sttName: m.name });
				if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); p.reject(err); }
				else fail(err);
			}
		};
		sttWorker = w;
		armStall();
		w.postMessage({ type: 'load', cdn: STT_CDN, model: STT_MODEL });
	});
}

async function loadSttOnMainThread() {
	const { pipeline, env } = await import(/* @vite-ignore */ STT_CDN);
	env.allowLocalModels = false; // fetch from the HF hub, not a local path
	const asr = await pipeline('automatic-speech-recognition', STT_MODEL, { progress_callback: onSttProgress });
	return async (audio) => {
		const out = await asr(audio);
		return out && out.text ? out.text : '';
	};
}

// Lazily download + build the Whisper pipeline (cached in the browser after the
// first run). Returned promise is memoized; on failure it resets so we can retry.
function loadSttPipeline() {
	if (!sttPipelinePromise) {
		sttFiles = {};
		sttPct = 0;
		renderMicStatus();
		const viaWorker = sttWorkerBroken ? Promise.reject(new Error('worker disabled')) : loadSttInWorker();
		sttPipelinePromise = viaWorker
			.catch((e) => {
				if (!sttWorkerBroken) console.warn('Speech worker unavailable, transcribing on the main thread:', e && e.message);
				sttWorkerBroken = true;
				if (sttWorker) { try { sttWorker.terminate(); } catch (err) { /* ignore */ } sttWorker = null; }
				sttFiles = {};
				return loadSttOnMainThread();
			})
			.then((run) => {
				sttRun = run;
				sttModelReady = true;
				sttPct = 100;
				renderMicStatus();
				return run;
			})
			.catch((e) => {
				sttPipelinePromise = null; // allow a later retry
				e.sttModelLoad = true;
				throw e;
			});
	}
	return sttPipelinePromise;
}

// ---- microphone -----------------------------------------------------------
async function micPermissionState() {
	try {
		if (!navigator.permissions || !navigator.permissions.query) return 'unknown';
		const r = await navigator.permissions.query({ name: 'microphone' });
		return r.state; // 'granted' | 'denied' | 'prompt'
	} catch (e) {
		return 'unknown';
	}
}

function micStreamLive() {
	return !!(micStream && micStream.getAudioTracks().some((t) => t.readyState === 'live'));
}

async function ensureMicStream() {
	clearTimeout(micReleaseTimer);
	if (micStreamLive()) return micStream;
	micStream = null;
	// A permission ask nobody answers (or that a headset never shows) would
	// otherwise look like a dead button: say where to look after a few seconds.
	const hint = setTimeout(() => {
		if (micMode === 'off' || micListening) return;
		setMicStatus('starting', micInXr() || IS_QUEST_BROWSER
			? 'Waiting for microphone permission. No prompt? Exit VR, press 🎤 once and allow it, then come back.'
			: 'Waiting for microphone permission — allow it in the browser prompt.', { hud: 'Allow mic…' });
	}, MIC_PROMPT_HINT_MS);
	try {
		const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
		micStream = stream;
	} finally {
		clearTimeout(hint);
	}
	try { localStorage.setItem(MIC_USED_KEY, '1'); } catch (e) { /* ignore */ }
	for (const t of micStream.getAudioTracks()) {
		t.addEventListener('ended', () => {
			if (micMode === 'off') return;
			stopMicCapture();
			setMicStatus('error', 'Microphone disconnected. Plug it back in and press 🎤 again.', { hud: 'Mic disconnected', autoHideMs: 15000 });
		});
	}
	return micStream;
}

function releaseMicStream() {
	clearTimeout(micReleaseTimer);
	if (micStream) { for (const t of micStream.getTracks()) { try { t.stop(); } catch (e) { /* ignore */ } } }
	micStream = null;
}

function scheduleMicRelease(ms) {
	clearTimeout(micReleaseTimer);
	micReleaseTimer = setTimeout(() => { if (micMode === 'off') releaseMicStream(); }, ms);
}

// Decode an encoded audio blob (webm/ogg/mp4) to a mono 16 kHz Float32Array,
// which is what Whisper expects.
async function decodeTo16kMono(blob) {
	const AC = window.AudioContext || window.webkitAudioContext;
	const buf = await blob.arrayBuffer();
	const tmp = new AC();
	let decoded;
	try {
		decoded = await tmp.decodeAudioData(buf);
	} finally {
		tmp.close();
	}
	const rate = 16000;
	const offline = new OfflineAudioContext(1, Math.max(1, Math.ceil(decoded.duration * rate)), rate);
	const src = offline.createBufferSource();
	src.buffer = decoded;
	src.connect(offline.destination);
	src.start(0);
	const rendered = await offline.startRendering();
	return rendered.getChannelData(0);
}

async function transcribeBlob(blob) {
	if (!blob || blob.size < 1200) return ''; // effectively empty
	const run = await loadSttPipeline();
	const audio = await decodeTo16kMono(blob);
	if (!audio || audio.length < 1600) return ''; // < ~0.1s
	// Copy: the worker takes ownership of the buffer it is sent.
	return (await run(new Float32Array(audio))).trim();
}

// One MediaRecorder per utterance; each keeps its own chunks so a new one can
// start before the old one has flushed (no gap between segments).
function startUtterance() {
	const rec = new MediaRecorder(micStream);
	const chunks = [];
	rec.ondataavailable = (e) => { if (e.data && e.data.size) chunks.push(e.data); };
	rec._gsChunks = chunks;
	rec.start();
	mediaRecorder = rec;
	vadSegStart = performance.now();
	return rec;
}

function stopRecorder(rec) {
	return new Promise((resolve) => {
		if (!rec || rec.state === 'inactive') { resolve(null); return; }
		rec.onstop = () => {
			const c = rec._gsChunks || [];
			resolve(c.length ? new Blob(c, { type: c[0].type || 'audio/webm' }) : null);
		};
		try { rec.stop(); } catch (e) { resolve(null); }
	});
}

function stopUtterance() {
	const rec = mediaRecorder;
	mediaRecorder = null;
	return stopRecorder(rec);
}

// Transcriptions run one at a time, in order.
function transcribeAndDeliver(blob, autoSend) {
	if (!blob) return Promise.resolve();
	sttWaiting++;
	const job = sttQueue.then(() => deliverOne(blob, autoSend)).finally(() => { sttWaiting--; renderMicStatus(); });
	sttQueue = job.catch(() => {});
	return job;
}

async function deliverOne(blob, autoSend) {
	sttBusy = true;
	if (sttModelReady) setMicStatus('transcribing', 'Transcribing…');
	else renderMicStatus(); // model still loading: show its progress
	try {
		const raw = await transcribeBlob(blob);
		const text = cleanTranscript(raw);
		if (!text) {
			micStats.dropped++;
			setMicStatus('info', raw ? 'Heard only noise — nothing sent' : 'No speech heard — nothing sent', { hud: 'Nothing heard', autoHideMs: 2500 });
			return;
		}
		setInputText(text);
		if (autoSend) {
			sendActiveChatField();
			setMicStatus('sent', `Sent: “${text.length > 60 ? text.slice(0, 57) + '…' : text}”`, { hud: 'Sent', autoHideMs: 2500 });
		} else {
			setMicStatus('info', 'Transcribed into the message box — press Send when the reply is done', { hud: 'Transcribed', autoHideMs: 6000 });
		}
	} catch (e) {
		micError(e);
	} finally {
		sttBusy = false;
	}
}

function micError(e) {
	console.error('Speech error:', e);
	const name = (e && (e.name || e.sttName)) || '';
	const msg = e && e.message ? e.message : '';
	const quest = micInXr() || IS_QUEST_BROWSER;
	if (name === 'NotAllowedError' || name === 'SecurityError' || name === 'PermissionDeniedError') {
		setMicStatus('blocked', quest
			? 'Microphone blocked. On Quest: Settings › Apps › Browser › Microphone on, and allow it for this site in Browser › Settings › Site permissions. Then press 🎤 again.'
			: 'Microphone blocked. Allow it for this site (the icon left of the address bar › Microphone), then press 🎤 again.',
		{ hud: 'Mic blocked — see menu' });
	} else if (name === 'NotFoundError' || name === 'DevicesNotFoundError' || name === 'OverconstrainedError') {
		setMicStatus('nomic', 'No microphone found. Connect one (or check your system sound input), then press 🎤 again.', { hud: 'No mic found' });
	} else if (name === 'NotReadableError' || name === 'TrackStartError' || name === 'AbortError') {
		setMicStatus('error', 'The microphone is busy or failed to start (another app may be using it).', { hud: 'Mic busy' });
	} else if (e && e.sttModelLoad) {
		setMicStatus('error', 'Couldn’t load the speech model (needs internet the first time): ' + (msg || name || 'unknown error'), { hud: 'Speech model failed' });
	} else {
		setMicStatus('error', 'Speech error: ' + (msg || name || 'unknown'), { hud: 'Speech error' });
	}
	updateMicButtonDOM();
}

// --- Voice-activity detection (always-on mode) ---
// IMPORTANT: this is pumped from the main XR animation loop (pumpVad), NOT from
// window.requestAnimationFrame — the latter does not fire during an immersive
// WebXR session, which is why always-on transcription was dead in MR.
function startVad() {
	const AC = window.AudioContext || window.webkitAudioContext;
	vadContext = new AC();
	const source = vadContext.createMediaStreamSource(micStream);
	vadAnalyser = vadContext.createAnalyser();
	vadAnalyser.fftSize = 1024;
	source.connect(vadAnalyser);
	vadData = new Float32Array(vadAnalyser.fftSize);
	vadSpeaking = false;
	vadSilenceMs = 0;
	vadSpeechMs = 0;
	vadNoise = null;
	vadLastTime = performance.now();
}

function vadThreshold() {
	return Math.max(VAD_MIN_THRESHOLD, (vadNoise || 0) * VAD_FLOOR_FACTOR + VAD_FLOOR_MARGIN);
}

// One VAD step. Called every frame from renderer.setAnimationLoop so it runs in
// both the windowed view and immersive MR.
function pumpVad() {
	if (voicePausedForTts || ttsSpeaking()) return;
	if (micMode !== 'always' || !micListening || !vadAnalyser) return;
	vadAnalyser.getFloatTimeDomainData(vadData);
	let sum = 0;
	for (let i = 0; i < vadData.length; i++) sum += vadData[i] * vadData[i];
	const rms = Math.sqrt(sum / vadData.length);
	const now = performance.now();
	const dt = Math.min(100, now - vadLastTime);
	vadLastTime = now;
	if (vadNoise == null) vadNoise = rms;
	const thr = vadThreshold();
	if (rms > (vadSpeaking ? thr * VAD_HOLD_RATIO : thr)) {
		vadSpeaking = true;
		vadSpeechMs += dt;
		vadSilenceMs = 0;
	} else if (vadSpeaking) {
		vadSilenceMs += dt;
	} else {
		// Noise floor: falls fast, rises slowly (a steady fan becomes "silence").
		const k = rms < vadNoise ? Math.min(1, dt / 300) : Math.min(1, dt / 3000);
		vadNoise += (rms - vadNoise) * k;
	}
	if (sttBusy) return;
	const age = now - vadSegStart;
	if (vadSpeaking && vadSilenceMs >= VAD_SILENCE_MS) {
		if (vadSpeechMs >= VAD_MIN_SPEECH_MS) segmentUtterance(); else rotateIdleUtterance();
	} else if (vadSpeaking && age >= VAD_MAX_SEGMENT_MS) {
		segmentUtterance();
	} else if (!vadSpeaking && age >= VAD_IDLE_ROTATE_MS) {
		rotateIdleUtterance();
	}
}

function resetVadSegment() {
	vadSpeaking = false;
	vadSilenceMs = 0;
	vadSpeechMs = 0;
}

function stopVad() {
	if (vadContext) { try { vadContext.close(); } catch (e) { /* ignore */ } vadContext = null; }
	vadAnalyser = null;
	vadData = null;
	resetVadSegment();
}

// End the current utterance, immediately begin capturing the next, and transcribe
// the finished one in the background.
async function segmentUtterance() {
	micStats.segments++;
	micStats.lastSegmentMs = Math.round(performance.now() - vadSegStart);
	resetVadSegment();
	const old = mediaRecorder;
	if (micMode === 'always' && micStreamLive()) startUtterance(); else mediaRecorder = null;
	const blob = await stopRecorder(old);
	await transcribeAndDeliver(blob, true);
}

// Nothing (or only a blip) was said: start a fresh recording and drop the old one.
function rotateIdleUtterance() {
	micStats.rotations++;
	resetVadSegment();
	const old = mediaRecorder;
	if (micMode === 'always' && micStreamLive()) startUtterance(); else mediaRecorder = null;
	stopRecorder(old);
}


// Windowed Whisper listening uses its own animation frame. The WebGL loop
// only pumps the meter during an immersive session (rAF is paused there).
function whisperVadActive() {
	return voiceEngine === 'whisper' && micMode === 'always' && micListening && vadAnalyser;
}
function whisperVadKick() {
	if (vadRaf || (renderer && renderer.xr && renderer.xr.isPresenting)) return;
	if (!whisperVadActive()) return;
	vadRaf = requestAnimationFrame(function whisperVadStep() {
		vadRaf = 0;
		if (!whisperVadActive() || (renderer && renderer.xr && renderer.xr.isPresenting)) return;
		pumpVad();
		whisperVadKick();
	});
}
function whisperVadStop() {
	if (!vadRaf) return;
	cancelAnimationFrame(vadRaf);
	vadRaf = 0;
}

async function beginWhisperAlways() {
	micMode = 'always';
	micListening = false;
	clearMicTransient();
	updateMicButtonDOM();
	try {
		await ensureMicStream();
		if (micMode !== 'always' || voiceEngine !== 'whisper') return;
		clearMicTransient();
		await loadSttPipeline();
		if (micMode !== 'always' || voiceEngine !== 'whisper') return;
		startVad();
		startUtterance();
		micListening = true;
		whisperVadKick();
		clearMicTransient();
		updateMicButtonDOM();
	} catch (e) {
		stopMicCapture();
		micError(e);
	}
}

async function fallBackToWhisper(reason) {
	if (voiceEngine === 'whisper') return;
	if (!whisperCaptureOk()) {
		voiceSuppressRestart = true;
		stopMicCapture();
		setMicStatus('error', 'Voice input failed and this browser has no microphone capture for the offline model.', { hud: 'Voice failed' });
		return;
	}
	console.info('[GS] voice engine: whisper (' + reason + ')');
	voiceEngine = 'whisper';
	voiceSuppressRestart = true;
	clearTimeout(voiceRestartTimer);
	if (recognition) {
		const rec = recognition;
		recognition = null;
		try { rec.onend = null; rec.onerror = null; rec.onresult = null; rec.stop(); } catch { /* ignore */ }
	}
	applyVoiceAvailability();
	await beginWhisperAlways();
}

async function startWhisperPTT(hand) {
	if (micMode !== 'off') return;
	micMode = 'ptt';
	pttHand = hand;
	micListening = false;
	clearMicTransient();
	updateMicButtonDOM();
	const perm = await micPermissionState();
	if (micMode !== 'ptt' || pttHand !== hand) return;
	if (perm === 'denied') {
		stopMicCapture();
		micError({ name: 'NotAllowedError', message: 'Permission denied' });
		return;
	}
	if (perm === 'prompt' && !micStreamLive()) {
		setMicStatus('starting', 'Push-to-talk needs microphone permission: allow it if asked, or press the mic button once.', { hud: 'Allow mic…' });
	}
	try {
		await ensureMicStream();
		if (micMode !== 'ptt' || pttHand !== hand) { if (micMode === 'off') scheduleMicRelease(MIC_RELEASE_MS); return; }
		startUtterance();
		micListening = true;
		clearMicTransient();
		updateMicButtonDOM();
		loadSttPipeline().catch(() => {});
	} catch (e) {
		stopMicCapture();
		micError(e);
	}
}

async function stopWhisperPTT(hand) {
	if (micMode !== 'ptt' || hand !== pttHand) return;
	const wasListening = micListening;
	micMode = 'off';
	micListening = false;
	pttHand = null;
	updateMicButtonDOM();
	const blob = await stopUtterance();
	scheduleMicRelease(MIC_RELEASE_MS);
	if (!wasListening) { renderMicStatus(); return; }
	await transcribeAndDeliver(blob, true);
}

function onEnterVrClickForMic() {
	if (voiceEngine !== 'whisper' || micInXr()) return;
	let used = false;
	try { used = localStorage.getItem(MIC_USED_KEY) === '1'; } catch { /* ignore */ }
	if (!used) return;
	micPermissionState().then((state) => {
		if (state === 'prompt' && !micStreamLive()) {
			navigator.mediaDevices.getUserMedia({ audio: true })
				.then((s) => { for (const t of s.getTracks()) t.stop(); })
				.catch(() => {});
		}
		if (state !== 'denied') loadSttPipeline().catch(() => {});
	});
}

function hslToHex(h, s, l) {
	const c = new THREE.Color();
	c.setHSL(h / 360, s, l);
	return '#' + c.getHexString();
}

// Black or white label text on the Background Color bar, by relative luminance
// (WCAG-style sRGB). A text-shadow in CSS covers the in-between greys.
function contrastTextOn(hex) {
	const c = new THREE.Color(hex);
	const lin = (v) => (v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4));
	const L = 0.2126 * lin(c.r) + 0.7152 * lin(c.g) + 0.0722 * lin(c.b);
	return L > 0.55 ? '#111111' : '#ffffff';
}

function syncBgColorPreview(hex) {
	if (dchatColorPicker) dchatColorPicker.value = hex;
	if (dchatColorPreview) {
		dchatColorPreview.style.background = hex;
		dchatColorPreview.style.color = contrastTextOn(hex);
	}
}

// Environment tab: background colour controls (and HDRI, origin, etc.).
// AR / VR / Exit VR are not on this tab; they live in the window top bar.
// Safe to call before the DOM exists.
function renderDomEnv() {
	const envSection = document.getElementById('dchat-env-mode-section');
	if (envSection) envSection.hidden = true;
	if (dchatEnvModeMount) dchatEnvModeMount.replaceChildren();
	const colorEnabled = envColorControlsEnabled();
	if (dchatEnvControls) dchatEnvControls.classList.toggle('disabled', !colorEnabled);
	const note = dchatEnvControls && dchatEnvControls.querySelector('.dchat-disabled-note');
	if (note) {
		note.style.display = colorEnabled ? 'none' : '';
		note.textContent = colorEnabled
			? ''
			: 'Background color is unavailable while a VR session is active.';
	}
	syncBgColorPreview(hslToHex(vrBgHue, vrBgSat, vrBgLight));
}

/**
 * Background colour controls work on desktop and phone via the "Select Color"
 * bar (a native <input type=color>). The same menu is painted in the headset
 * (htmlInCanvas.js / vrWindows.js); a ray click on the bar is forwarded to the
 * color input. The OS colour dialog itself cannot appear inside a WebXR
 * session. Phone cardboard/AR has no menu on screen.
 */
function envColorControlsEnabled() {
	if (typeof mobileXRMode !== 'undefined' && mobileXRMode) return false;
	return true;
}

function applyEnvironmentMode() {
	const color = new THREE.Color();
	color.setHSL(vrBgHue / 360, vrBgSat, vrBgLight);
	// Flat 2D page (and the letterbox around a locked 2D resolution) follows
	// the same colour as the Environment tab. The 3D view uses it below.
	document.documentElement.style.setProperty('--gs-env-color', '#' + color.getHexString());

	const inMobileXR = typeof mobileXRMode !== 'undefined' && !!mobileXRMode;
	const inWebXR = !!(renderer && renderer.xr && renderer.xr.isPresenting);

	// AR passthrough: nothing may cover the room (see enforceArPassthrough).
	if (arPassthroughActive()) {
		if (vrSkybox) vrSkybox.visible = false;
		scene.background = null;
		renderer.setClearColor(0x000000, 0.0);
		enforceArPassthrough(true);
		return;
	}
	restoreArHidden();

	// Active equirect HDRI as background wins over solid color / skybox.
	if (hdriEquirect && hdriUseAsBackground) {
		scene.background = hdriEquirect;
		if (vrSkybox) vrSkybox.visible = false;
		if (!inWebXR && !inMobileXR) renderer.setClearColor(0x000000, 1);
		else renderer.setClearColor(0x000000, 0.0);
		return;
	}

	// Desktop / mobile browser (not in an XR session): solid scene background
	// so Environment tab color changes are visible immediately.
	if (!inWebXR && !inMobileXR) {
		scene.background = color.clone();
		if (vrSkybox) vrSkybox.visible = false;
		renderer.setClearColor(color, 1);
		return;
	}

	// Immersive VR / Cardboard: colored skybox.
	if (vrSkybox) {
		vrSkybox.material.color.copy(color);
		vrSkybox.visible = true;
	}
	scene.background = null;
	renderer.setClearColor(0x000000, 0.0);
}

/**
 * "Use as background" means the HDRI is the background. Scene code often sets
 * its own (`scene.background = new THREE.Color(...)`), and it runs after (or,
 * when the HDRI is still downloading, before) the HDRI is applied, so the box
 * stayed checked while a solid colour showed until it was toggled off and on.
 * Called every frame before rendering: puts the HDRI back if anything replaced
 * it. With the box off, scene code / the background colour keep control.
 */
function keepHdriBackground() {
	if (arPassthroughActive()) { enforceArPassthrough(false); return; }
	if (hdriEquirect && hdriUseAsBackground && scene.background !== hdriEquirect) applyEnvironmentMode();
}

// AR passthrough is on: an immersive-ar session showing the room (not the
// VR colour skybox, which the Environment tab's "VR (color)" switches back to).
function arPassthroughActive() {
	return !!(renderer && renderer.xr && renderer.xr.isPresenting) && xrSessionMode === 'immersive-ar' && !isVRMode;
}
// Scene code can set scene.background or build a sky / HDRI dome at any time;
// in AR passthrough both would hide the room. Every frame the background is
// stashed and cleared; about twice a second (and right away when AR starts)
// dome meshes (sceneFit.js isDomeObject) are hidden. Both come back when AR
// ends or VR (color) is picked.
const _arHidden = new Set();
let _arStashedBackground;
let _arDomeScanAt = 0;
function enforceArPassthrough(scanNow) {
	if (scene.background) { _arStashedBackground = scene.background; scene.background = null; }
	const now = performance.now();
	if (!scanNow && now - _arDomeScanAt < 500) return;
	_arDomeScanAt = now;
	scene.traverse((o) => {
		if (o === vrSkybox || !o.visible || !o.isMesh) return;
		if (isDomeObject(o)) { _arHidden.add(o); o.visible = false; }
	});
}
function restoreArHidden() {
	for (const o of _arHidden) o.visible = true;
	_arHidden.clear();
	if (_arStashedBackground !== undefined) {
		if (scene.background == null) scene.background = _arStashedBackground;
		_arStashedBackground = undefined;
	}
}

// ============================================================================
// Scene Manager
// ============================================================================
const fileInput = document.getElementById('scene-file-input');
const exportModal = document.getElementById('export-modal');
const exportNameInput = document.getElementById('export-name');
const exportExtInput = document.getElementById('export-ext');
const exportPreview = document.getElementById('export-preview');
const exportScreenshotBtn = document.getElementById('export-screenshot-btn');
const exportCancelBtn = document.getElementById('export-cancel-btn');
const exportConfirmBtn = document.getElementById('export-confirm-btn');
const exportDownloadBtn = document.getElementById('export-download-btn');

let pendingExportThumbnail = null;

// GLB / FBX export (exporter.js). Roots = everything clearUserObjects would
// remove: user content under the scene root and the Walk-in-AR placement group.
const sceneModelExport = initSceneExport({
	// World transforms are exported, so a rotated origin is baked in (the file
	// matches what is on screen).
	getRoots: () => userContentRoots(),
	getSceneName: () => activeScene?.name || 'GS scene',
	notify: (text, kind) => updateStatus(text, kind),
	isImmersive: () => renderer.xr.isPresenting,
	canExport: () => sceneExportsAllowed(),
	onBlocked: () => showExportsBlocked()
});
window.gsSceneExport = sceneModelExport;
sceneModelExport.mountShareTab(document.getElementById('dchat-share'), {
	onShareLink: () => shareCurrentScene(),
	allowExport: { get: () => uploadAllowExport, set: (v) => setUploadAllowExport(v) },
	getSceneName: () => activeScene?.name || 'GS Scene',
	ensureShare: async () => {
		if (displayOnlyMode) {
			const route = parseShareRoute();
			if (!route.sceneId) return null;
			return sharePayloadFromMeta({ id: route.sceneId, name: activeScene?.name || 'GS Scene' });
		}
		const existing = existingShareForCurrentScene();
		if (existing) return existing;
		return uploadCurrentSceneToCommunity({ showShare: false });
	}
});

// --- Export permission (see sceneExportPolicy.js) ---
// A Community scene whose creator chose "Don't allow exports" is loaded with
// exportLocked (communitySceneFields) for everyone but its creator. The flag
// stays on the active scene through chat edits, so editing it doesn't unlock
// it. The creator is whoever holds the owner key the server returned at
// upload (kept in this browser's localStorage; GS has no accounts).
const OWNED_SCENES_KEY = 'gs.ownedScenes';
function ownedSceneKeys() {
	try { return JSON.parse(localStorage.getItem(OWNED_SCENES_KEY) || '{}') || {}; } catch { return {}; }
}
function ownerKeyFor(id) { return id ? ownedSceneKeys()[id] || null : null; }
function rememberOwnerKey(id, key) {
	if (!id || !key) return;
	const all = ownedSceneKeys();
	all[id] = key;
	try { localStorage.setItem(OWNED_SCENES_KEY, JSON.stringify(all)); } catch { /* storage blocked */ }
}
function ownerHeaders(id, extra = {}) {
	const key = ownerKeyFor(id);
	return key ? { ...extra, [OWNER_KEY_HEADER]: key } : extra;
}
function sceneOwnerId(cs) {
	return String(cs?.ownerId || cs?.ownerUserId || '').trim();
}
function listedCommunityScene(id) {
	if (!id) return null;
	const listed = communityScenesCache.find((s) => s && s.id === id);
	if (listed) return listed;
	if (activeScene?.communityId === id) return activeScene;
	return null;
}
function communitySceneOwned(cs) {
	const user = window.gsAccount?.user?.();
	const ownerId = sceneOwnerId(cs);
	return !!(ownerId && user?.id && ownerId === user.id);
}
function forgetOwnerKey(id) {
	if (!id) return;
	const all = ownedSceneKeys();
	if (!(id in all)) return;
	delete all[id];
	try { localStorage.setItem(OWNED_SCENES_KEY, JSON.stringify(all)); } catch { /* storage blocked */ }
}
/** The community upload this scene was loaded from, when this browser holds its owner key. */
function ownedUploadTarget() {
	const id = activeScene?.communityId;
	if (!id || !communitySceneOwned(listedCommunityScene(id))) return null;
	const listed = communityScenesCache.find((s) => s.id === id) || null;
	const version = listed?.version || activeScene.communityVersion || 1;
	return {
		id,
		name: (listed && listed.name) || activeScene.name || 'this upload',
		version: uploadVersionOf({ version }),
		allowExport: listed ? listed.allowExport !== false : activeScene.communityAllowExport !== false,
		genre: (listed && listed.genre) || activeScene.communityGenre || '',
		subGenre: (listed && listed.subGenre) || activeScene.communitySubGenre || '',
	};
}
function sceneExportsAllowed() { return !activeScene?.exportLocked; }
function showExportsBlocked() {
	updateStatus('Exports are off for this scene', 'error');
	gsAlert(EXPORTS_OFF_MESSAGE, { title: 'Exports turned off' });
}
function setUploadAllowExport(v) {
	uploadAllowExport = v !== false;
	const box = document.getElementById('dchat-upload-allow-export');
	if (box) box.checked = uploadAllowExport;
	sceneModelExport.refreshShareTab();
}
function refreshExportPermissionUi() {
	sceneModelExport.refreshShareTab();
	document.body.classList.toggle('gs-exports-locked', !sceneExportsAllowed());
}

function snapshotSystemObjects() {
	systemObjectIds.clear();
	scene.traverse(obj => systemObjectIds.add(obj.uuid));
	if (scene2dSurface?.mesh) systemObjectIds.add(scene2dSurface.mesh.uuid);
	for (const helper of arGizmoHelpers) {
		helper.traverse(obj => systemObjectIds.add(obj.uuid));
	}
	systemOverlayIds.clear();
	const overlay = document.getElementById('overlay-root');
	for (const child of overlay.children) {
		if (child.id) systemOverlayIds.add(child.id);
	}
}

function captureScreenshot() {
	const size = 256;
	const rt = new THREE.WebGLRenderTarget(size, size);
	renderer.setRenderTarget(rt);
	keepHdriBackground();
	renderer.render(scene, camera);
	renderer.setRenderTarget(null);

	const pixels = new Uint8Array(size * size * 4);
	renderer.readRenderTargetPixels(rt, 0, 0, size, size, pixels);

	const cvs = document.createElement('canvas');
	cvs.width = size;
	cvs.height = size;
	const c = cvs.getContext('2d');
	const imgData = c.createImageData(size, size);
	for (let y = 0; y < size; y++) {
		for (let x = 0; x < size; x++) {
			const src = ((size - 1 - y) * size + x) * 4;
			const dst = (y * size + x) * 4;
			imgData.data[dst] = pixels[src];
			imgData.data[dst + 1] = pixels[src + 1];
			imgData.data[dst + 2] = pixels[src + 2];
			imgData.data[dst + 3] = 255;
		}
	}
	c.putImageData(imgData, 0, 0);
	rt.dispose();
	return cvs.toDataURL('image/jpeg', 0.7);
}

function pixelsToCanvas(pixels, w, h) {
	const cvs = document.createElement('canvas');
	cvs.width = w;
	cvs.height = h;
	const c = cvs.getContext('2d');
	const imgData = c.createImageData(w, h);
	for (let y = 0; y < h; y++) {
		for (let x = 0; x < w; x++) {
			const src = ((h - 1 - y) * w + x) * 4;
			const dst = (y * w + x) * 4;
			imgData.data[dst] = pixels[src];
			imgData.data[dst + 1] = pixels[src + 1];
			imgData.data[dst + 2] = pixels[src + 2];
			imgData.data[dst + 3] = 255;
		}
	}
	c.putImageData(imgData, 0, 0);
	return cvs;
}

function encodeCommunityThumb(cvs) {
	const dataBytes = (url) => {
		const i = url.indexOf(',');
		if (i < 0) return Infinity;
		const b64 = url.slice(i + 1);
		return Math.floor(b64.length * 3 / 4) - (b64.endsWith('==') ? 2 : b64.endsWith('=') ? 1 : 0);
	};
	const tryEncode = (src, type, q) => {
		const url = src.toDataURL(type, q);
		if (!url.startsWith(`data:${type}`)) return null;
		return { url, bytes: dataBytes(url) };
	};
	for (const type of ['image/webp', 'image/jpeg']) {
		for (const q of [0.82, 0.68, 0.52, 0.4, 0.3]) {
			const r = tryEncode(cvs, type, q);
			if (r && r.bytes <= THUMB_MAX_BYTES) return r.url;
		}
	}
	// Last resort: shrink and JPEG.
	const small = document.createElement('canvas');
	small.width = 320;
	small.height = 180;
	small.getContext('2d').drawImage(cvs, 0, 0, 320, 180);
	for (const q of [0.55, 0.4, 0.28]) {
		const r = tryEncode(small, 'image/jpeg', q);
		if (r && r.bytes <= THUMB_MAX_BYTES) return r.url;
	}
	const last = small.toDataURL('image/jpeg', 0.22);
	return last.startsWith('data:image/') ? last : '';
}

function hideSystemObjectsForThumb() {
	const hidden = [];
	const hide = (obj) => {
		if (!obj) return;
		obj.traverse((o) => {
			if (o.visible) { o.visible = false; hidden.push(o); }
		});
	};
	for (const root of menuPriorityRoots) hide(root);
	if (vrWindows) {
		for (const w of vrWindows.windows) hide(w.mesh);
	}
	if (renderer && renderer.xr) {
		for (let i = 0; i < 2; i++) {
			hide(renderer.xr.getController?.(i));
			hide(renderer.xr.getControllerGrip?.(i));
			hide(renderer.xr.getHand?.(i));
			// Controller rays are children of the controller; reticles are
			// already in menuPriorityRoots.
		}
	}
	scene.traverse((o) => {
		if (!o.visible) return;
		if (o.userData && (o.userData.gsNoExport || o.userData.vrWindow)) {
			o.visible = false;
			hidden.push(o);
		}
	});
	return hidden;
}

/** Offscreen screenshot of the WebGL view. System UI (menus, controllers,
 *  gsNoExport) is hidden. Pass { initial: false } to keep the current camera
 *  (the framed 2.5D view, or tests). */
function captureWebglThumbnail({ initial = true } = {}) {
	if (!renderer || !scene || !camera) return '';
	const w = THUMB_WIDTH;
	const h = THUMB_HEIGHT;
	const saved = {
		pos: camera.position.clone(),
		quat: camera.quaternion.clone(),
		up: camera.up.clone(),
		aspect: camera.aspect,
		near: camera.near,
		far: camera.far,
		fov: camera.fov
	};
	const hidden = hideSystemObjectsForThumb();
	const prevTarget = renderer.getRenderTarget();
	const prevXr = renderer.xr ? renderer.xr.enabled : false;
	let rt = null;
	try {
		if (initial) {
			camera.position.copy(DEFAULT_CAMERA_POSITION);
			camera.up.set(0, 1, 0);
			camera.quaternion.identity();
			camera.lookAt(ORBIT_TARGET);
		}
		camera.aspect = w / h;
		camera.updateProjectionMatrix();
		if (renderer.xr) renderer.xr.enabled = false;
		rt = new THREE.WebGLRenderTarget(w, h);
		if ('colorSpace' in rt.texture && renderer.outputColorSpace) {
			rt.texture.colorSpace = renderer.outputColorSpace;
		}
		renderer.setRenderTarget(rt);
		keepHdriBackground();
		renderer.render(scene, camera);
		const pixels = new Uint8Array(w * h * 4);
		renderer.readRenderTargetPixels(rt, 0, 0, w, h, pixels);
		const cvs = pixelsToCanvas(pixels, w, h);
		return encodeCommunityThumb(cvs);
	} catch (err) {
		console.warn('Community thumbnail capture failed:', err);
		return '';
	} finally {
		renderer.setRenderTarget(prevTarget);
		if (renderer.xr) renderer.xr.enabled = prevXr;
		if (rt) rt.dispose();
		camera.position.copy(saved.pos);
		camera.quaternion.copy(saved.quat);
		camera.up.copy(saved.up);
		camera.aspect = saved.aspect;
		camera.near = saved.near;
		camera.far = saved.far;
		camera.fov = saved.fov;
		camera.updateProjectionMatrix();
		for (const o of hidden) o.visible = true;
	}
}

function drawThumbContain(ctx, source, w, h) {
	const sw = source.width || source.videoWidth || 0;
	const sh = source.height || source.videoHeight || 0;
	if (!sw || !sh) return false;
	const scale = Math.min(w / sw, h / sh);
	const dw = Math.max(1, Math.round(sw * scale));
	const dh = Math.max(1, Math.round(sh * scale));
	ctx.drawImage(source, Math.round((w - dw) / 2), Math.round((h - dh) / 2), dw, dh);
	return true;
}

function bitmapThumb(source) {
	if (!source) return '';
	const cvs = document.createElement('canvas');
	cvs.width = THUMB_WIDTH;
	cvs.height = THUMB_HEIGHT;
	const ctx = cvs.getContext('2d');
	ctx.fillStyle = '#12141c';
	ctx.fillRect(0, 0, THUMB_WIDTH, THUMB_HEIGHT);
	if (!drawThumbContain(ctx, source, THUMB_WIDTH, THUMB_HEIGHT)) return '';
	return encodeCommunityThumb(cvs);
}

/** The flat 2D page or its canvas. A DOM page is painted as the page; a
 *  sketch is the canvas bitmap. p5 planes are the last resort. */
function captureFlatPreview() {
	const runtime = scene2dRuntime;
	if (!runtime?.api?.hasContent) return captureSurfacePreview();
	const root = runtime.root;
	const canvas = runtime.canvas;
	const hasDom = root && [...root.childNodes].some((node) => node !== canvas);
	if (hasDom && root) {
		const snap = document.createElement('canvas');
		try {
			paintElementToCanvas(root, snap, { maxSize: 1024, opaque: true, pixelScale: 1 });
			const painted = bitmapThumb(snap);
			if (painted) return painted;
		} catch (err) {
			console.warn('2D page preview failed:', err);
		}
	}
	if (canvas && canvas.width > 1 && canvas.height > 1) {
		const painted = bitmapThumb(canvas);
		if (painted) return painted;
	}
	return captureSurfacePreview();
}

function captureSurfacePreview() {
	let best = null;
	let area = 0;
	for (const surface of gsSurfaces) {
		const canvas = surface?.canvas;
		const mesh = surface?.mesh;
		if (!canvas || !mesh || !mesh.visible) continue;
		if (mesh.name === 'gs-2d-window' || mesh.name === 'gs-25d-board') continue;
		const a = (canvas.width || 0) * (canvas.height || 0);
		if (a > area) { area = a; best = canvas; }
	}
	return best ? bitmapThumb(best) : '';
}

/** Preview for the scene that is actually playing. 2D uses the canvas or
 *  flat page. 2.5D uses the framed camera. 3D uses the spawn camera. */
function captureCommunityThumbnail({ initial = true } = {}) {
	const mode = playbackSceneMode(typeof sceneEnv !== 'undefined' && sceneEnv ? sceneEnv.dim : '3d');
	if (mode === '2d') {
		const flat = captureFlatPreview();
		if (flat) return flat;
	}
	if (mode === '2.5d') {
		const shot = captureWebglThumbnail({ initial: false });
		if (shot) return shot;
		return captureFlatPreview();
	}
	const shot = captureWebglThumbnail({ initial });
	if (shot) return shot;
	return captureSurfacePreview();
}
window.__gsCaptureCommunityThumbnail = (opts) => captureCommunityThumbnail(opts);
window.__gsPaintElementToCanvas = paintElementToCanvas;

function disposeMaterial(mat) {
	if (!mat || mat.isMaterial !== true) return;
	for (const key of ['map', 'lightMap', 'aoMap', 'emissiveMap', 'bumpMap', 'normalMap', 'displacementMap', 'roughnessMap', 'metalnessMap', 'alphaMap', 'envMap', 'specularMap', 'gradientMap']) {
		const tex = mat[key];
		if (tex && tex.isTexture) tex.dispose();
	}
	mat.dispose();
}

function disposeRecursive(obj) {
	if (!obj) return;
	if (obj.isAudio) { try { obj.stop(); } catch { /* already stopped */ } }
	if (obj.geometry) obj.geometry.dispose();
	if (obj.material) {
		if (Array.isArray(obj.material)) obj.material.forEach(disposeMaterial);
		else disposeMaterial(obj.material);
	}
	for (const child of [...obj.children]) {
		disposeRecursive(child);
	}
}


// ============================================================================
// Code tab — view/edit generated VR program (active scene + session blocks)
// ============================================================================
function setCodeEditorStatus(text, kind) {
	if (!dchatCodeStatus) return;
	dchatCodeStatus.textContent = text || '';
	dchatCodeStatus.className = kind || '';
}

function buildCodeEditorSource() {
	const chunks = [];
	const sc = activeScene;
	if (sc) {
		const name = String(sc.name || 'Scene').replace(/\n/g, ' ');
		(sc.codeBlocks || []).forEach((code, i) => {
			chunks.push(`// --- scene[${sc.id}] #${i} ${name} ---\n${String(code).trim()}`);
		});
	}
	executedCodeBlocks.forEach((code, i) => {
		chunks.push(`// --- block ${i} ---\n${String(code).trim()}`);
	});
	if (streamCodePreview) chunks.push(`// --- streaming ---\n${String(streamCodePreview).replace(/\s+$/, '')}`);
	return chunks.join('\n\n');
}

/** Editor text -> { sceneBlocks, sessionBlocks }. sceneBlocks is null when the
 *  text has no `scene[<active id>]` markers (the scene's code is left as is). */
function parseCodeEditorSource(text) {
	let sceneBlocks = null;
	const sessionBlocks = [];
	const trimmed = (text || '').trim();
	if (!trimmed) return { sceneBlocks, sessionBlocks };

	const parts = trimmed.split(/(?=^\/\/ --- .+? ---$)/m);
	for (const part of parts) {
		const m = part.match(/^\/\/ --- (.+?) ---\r?\n?([\s\S]*)$/);
		if (!m) {
			const orphan = part.trim();
			if (orphan) sessionBlocks.push(orphan);
			continue;
		}
		const label = m[1].trim();
		const code = (m[2] || '').trim();
		if (!code) continue;
		if (label === 'streaming' || label.startsWith('streaming ')) continue;
		const sceneMatch = label.match(/^scene\[([^\]]+)\]/);
		if (sceneMatch) {
			if (activeScene && sceneMatch[1] === activeScene.id) (sceneBlocks ||= []).push(code);
		} else {
			sessionBlocks.push(code);
		}
	}
	return { sceneBlocks, sessionBlocks };
}

function sceneBlockKey(sc, i) { return `scene:${sc.id}#${i}`; }
function sessionBlockKey(i) { return `block:${i}`; }

/** Editor text -> ordered [{key, code, sceneId}] using the // --- markers. */
function parseCodeEditorBlocks(text) {
	const { sceneBlocks, sessionBlocks } = parseCodeEditorSource(text);
	const blocks = [];
	const sc = activeScene;
	if (sc) {
		(sceneBlocks || sc.codeBlocks || []).forEach((code, i) => blocks.push({ key: sceneBlockKey(sc, i), code, sceneId: sc.id }));
	}
	sessionBlocks.forEach((code, i) => blocks.push({ key: sessionBlockKey(i), code, sceneId: null }));
	return { blocks, sceneBlocks, sessionBlocks };
}

function blockLabel(key) {
	return key.startsWith('block:') ? `block ${key.slice(6)}` : `scene block ${key.split('#')[1] || ''}`.trim();
}

/**
 * Hot reload: re-run only the blocks whose code changed and keep the rest of
 * the world running. Objects a changed block made are snapshotted (position,
 * rotation, scale, userData.velocity, ammo body velocity) by name, torn down
 * with that block's callbacks/timers/listeners, and restored onto the new
 * objects with the same names. gs.state / window.gsState are untouched.
 * A syntax error changes nothing; a runtime error rolls that block back to
 * its last working code. Only if the rollback fails too does it fall back to
 * a full clear-and-re-run.
 */
async function hotReloadFromEditor({ fromLive = false } = {}) {
	if (!dchatCodeEditor || codeEditorApplying) return;
	codeEditorApplying = true;
	if (dchatCodeApply) dchatCodeApply.disabled = true;
	const text = dchatCodeEditor.value;
	try {
		const { blocks, sceneBlocks, sessionBlocks } = parseCodeEditorBlocks(text);
		const wanted = new Map(blocks.map((b) => [b.key, b]));
		const changed = [];
		for (const b of blocks) {
			const rt = _blockRuntimes.get(b.key);
			if (!rt || rt.code.trim() !== b.code.trim()) changed.push(b);
		}
		const removed = [..._blockRuntimes.values()].filter((rt) => !rt.key.startsWith('adhoc:') && !wanted.has(rt.key));
		if (!changed.length && !removed.length) {
			codeEditorDirty = false;
			setCodeEditorStatus('Hot reload: no code changes', 'ok');
			return;
		}
		// 1. Compile every changed block first: a typo must not touch the scene.
		const compiled = new Map();
		for (const b of changed) {
			try {
				compiled.set(b.key, compileVrBlock(b.code));
			} catch (err) {
				codeEditorDirty = true;
				setCodeEditorStatus(`Syntax error in ${blockLabel(b.key)}: ${err.message} (scene unchanged)`, 'error');
				return;
			}
		}
		setCodeEditorStatus(fromLive ? 'Hot reloading…' : 'Applying (hot reload)…', 'pending');
		// 2. Commit the new code to the model.
		if (activeScene && sceneBlocks) activeScene.codeBlocks = sceneBlocks;
		executedCodeBlocks = sessionBlocks;
		// 3. Drop blocks that were deleted from the editor.
		for (const rt of removed) teardownBlock(rt);
		// 4. Swap each changed block in place.
		const errors = [];
		let restoredCount = 0;
		for (const b of changed) {
			const old = _blockRuntimes.get(b.key) || null;
			const snap = old ? snapshotBlockState(old) : null;
			if (old) teardownBlock(old);
			try {
				const rt = await runTrackedBlock(b.code, b.key, { hot: true, compiled: compiled.get(b.key) });
				restoredCount += restoreBlockState(snap, rt);
			} catch (err) {
				console.error(`Hot reload: ${blockLabel(b.key)} failed`, err);
				const partial = _blockRuntimes.get(b.key);
				if (partial) teardownBlock(partial);
				if (!old) { errors.push({ b, err, rolledBack: false }); continue; }
				// Roll this block back to its last working code, state intact.
				try {
					const rt = await runTrackedBlock(old.code, b.key, { hot: true });
					restoreBlockState(snap, rt);
					setModelBlockCode(b, old.code);
					errors.push({ b, err, rolledBack: true });
				} catch (rollbackErr) {
					throw new Error(`${blockLabel(b.key)}: ${err.message}; rollback also failed (${rollbackErr.message})`);
				}
			}
		}
		updateCodeEditorHint();
		renderDomSceneList();
		if (errors.length) {
			const e = errors[0];
			codeEditorDirty = true;
			setCodeEditorStatus(
				`Error in ${blockLabel(e.b.key)}: ${e.err?.message || e.err}` +
				(e.rolledBack ? ' (kept the previous version running)' : ''),
				'error'
			);
			return;
		}
		codeEditorLastApplied = buildCodeEditorSource();
		// Creation context: a hot-reloaded edit is a code edit like a full Apply.
		GSContext.recordCodeEdit({ code: codeEditorLastApplied, source: fromLive ? 'live' : 'apply' });
		codeEditorDirty = false;
		const n = changed.length;
		setCodeEditorStatus(
			`Hot reloaded ${n} block${n === 1 ? '' : 's'}` +
			(removed.length ? `, removed ${removed.length}` : '') +
			(restoredCount ? ' · state kept' : ''),
			'ok'
		);
	} catch (err) {
		// Last resort: the old clear-and-re-run of everything.
		console.error('Hot reload failed, doing a full reset:', err);
		codeEditorApplying = false;
		await applyCodeFromEditor({ fromLive });
		const cur = dchatCodeStatus ? dchatCodeStatus.textContent : '';
		setCodeEditorStatus(`Hot reload failed (${err.message}) · did a full reset. ${cur}`, dchatCodeStatus?.className || 'error');
		return;
	} finally {
		codeEditorApplying = false;
		if (dchatCodeApply) dchatCodeApply.disabled = false;
		revealSceneAfterCode();
	}
}

function setModelBlockCode(b, code) {
	if (b.sceneId) {
		const sc = activeScene && activeScene.id === b.sceneId ? activeScene : null;
		const i = Number(b.key.split('#').pop());
		if (sc && sc.codeBlocks && i < sc.codeBlocks.length) sc.codeBlocks[i] = code;
	} else {
		const i = Number(b.key.slice(6));
		if (i < executedCodeBlocks.length) executedCodeBlocks[i] = code;
	}
}

function updateCodeEditorHint() {
	if (!dchatCodeHint) return;
	const sceneCount = activeScene?.codeBlocks?.length || 0;
	const sessionCount = executedCodeBlocks.length;
	dchatCodeHint.textContent =
		`Scene: ${sceneCount} block${sceneCount === 1 ? '' : 's'} · Session: ${sessionCount} block${sessionCount === 1 ? '' : 's'}. ` +
		`Apply / Live hot reload only changed blocks and keep state; Full reset re-runs everything. ` +
		`Markers like // --- block N --- separate blocks.`;
}

function syncCodeEditorFromState({ force = false } = {}) {
	if (!dchatCodeEditor) return;
	if (codeEditorDirty && !force) return;
	const src = buildCodeEditorSource();
	dchatCodeEditor.value = src;
	codeHighlightApi?.refresh();
	codeEditorLastApplied = src;
	codeEditorDirty = false;
	updateCodeEditorHint();
	if (!codeEditorApplying) setCodeEditorStatus(src ? 'Synced' : 'Empty', '');
}

function notifyCodeEditorExternalChange() {
	// Refresh when chat/scenes change, unless the user is mid-edit.
	syncCodeEditorFromState({ force: false });
	updateCodeEditorHint();
}

function markCodeEditorDirty() {
	codeEditorDirty = true;
	setCodeEditorStatus('Edited', 'pending');
	if (dchatCodeLive && dchatCodeLive.checked) scheduleLiveCodeApply();
}

function scheduleLiveCodeApply() {
	if (codeEditorLiveTimer) clearTimeout(codeEditorLiveTimer);
	codeEditorLiveTimer = setTimeout(() => {
		codeEditorLiveTimer = null;
		hotReloadFromEditor({ fromLive: true });
	}, CODE_EDITOR_LIVE_DEBOUNCE_MS);
}

async function applyCodeFromEditor({ fromLive = false } = {}) {
	if (!dchatCodeEditor || codeEditorApplying) return;
	codeEditorApplying = true;
	setCodeEditorStatus(fromLive ? 'Live applying…' : 'Applying…', 'pending');
	if (dchatCodeApply) dchatCodeApply.disabled = true;
	try {
		const text = dchatCodeEditor.value;
		const { sceneBlocks, sessionBlocks } = parseCodeEditorSource(text);

		if (activeScene && sceneBlocks) activeScene.codeBlocks = sceneBlocks;
		executedCodeBlocks = sessionBlocks;

		// Rebuilt from the code: a removed setColor / setLights / setFog must
		// not leave the previous atmosphere behind. HDRI stays (the Clear
		// button and GS.environment.clearHDRI own that) and the blocks run next.
		resetSceneLookDefaults();
		clearUserObjects();
		const sc = activeScene;
		const codes = sc?.codeBlocks || [];
		const sessionCodes = executedCodeBlocks;
		const sceneImports = importedModelFirstIndexes(codes).filter((i) => isImportedModelBlock(codes[i]));
		const sessionImports = importedModelFirstIndexes(sessionCodes).filter((i) => isImportedModelBlock(sessionCodes[i]));
		for (const i of sceneImports) await executeVrCode(codes[i], sceneBlockKey(sc, i));
		for (const i of sessionImports) await executeVrCode(sessionCodes[i], sessionBlockKey(i));
		// Large imports have no code block. Put those back from the in-memory copy.
		if (typeof window.gsModelImport?.restoreMissing === 'function') await window.gsModelImport.restoreMissing();
		for (let i = 0; i < codes.length; i++) {
			if (isImportedModelBlock(codes[i])) continue;
			await executeVrCode(codes[i], sceneBlockKey(sc, i));
		}
		for (let i = 0; i < sessionCodes.length; i++) {
			if (isImportedModelBlock(sessionCodes[i])) continue;
			await executeVrCode(sessionCodes[i], sessionBlockKey(i));
		}

		const normalized = buildCodeEditorSource();
		codeEditorLastApplied = normalized;
		GSContext.recordCodeEdit({ code: normalized, source: fromLive ? 'live' : 'apply' });
		// Keep caret-friendly: only rewrite textarea if markers/order changed meaningfully
		if (!codeEditorDirty || dchatCodeEditor.value.trim() === text.trim()) {
			dchatCodeEditor.value = normalized;
			codeHighlightApi?.refresh();
			codeEditorDirty = false;
		} else {
			codeEditorDirty = false;
		}
		updateCodeEditorHint();
		setCodeEditorStatus('Full reset: scene rebuilt from code', 'ok');
		renderDomSceneList();
	} catch (err) {
		console.error('Code editor apply error:', err);
		setCodeEditorStatus(`Error: ${err?.message || err}`, 'error');
		// Don't crash the app; scene may be partially rebuilt — leave editor dirty
		codeEditorDirty = true;
	} finally {
		codeEditorApplying = false;
		if (dchatCodeApply) dchatCodeApply.disabled = false;
		revealSceneAfterCode();
	}
}

function revertCodeEditor() {
	if (!dchatCodeEditor) return;
	if (codeEditorLiveTimer) {
		clearTimeout(codeEditorLiveTimer);
		codeEditorLiveTimer = null;
	}
	const src = codeEditorLastApplied || buildCodeEditorSource();
	dchatCodeEditor.value = src;
	codeHighlightApi?.refresh();
	codeEditorDirty = false;
	updateCodeEditorHint();
	setCodeEditorStatus('Reverted', '');
}

// True once scene code has touched gs['2d']. A 2.5D switch then keeps that
// canvas instead of building a different scene.
let scene2dLive = false;
let scene25dLive = false;
let _rerunHoldMode = false;
let gs25dApi = null;

function clearUserObjects() {
	// Full reset: stop every block's timers/listeners/dispose hooks and forget
	// hot-reload state (scene objects are removed wholesale below).
	// Dispose hooks run first so they can still see their widgets. The desktop
	// overlay is then emptied. Clear scene and Code tab Full reset both come
	// through here; hot reload uses teardownBlock instead.
	for (const rt of _blockRuntimes.values()) {
		releaseRuntimeMedia(rt);
		for (const fn of rt.disposers) { try { fn(); } catch { /* ignore */ } }
		for (const id of rt.timeouts) window.clearTimeout(id);
		for (const id of rt.intervals) window.clearInterval(id);
		for (const id of rt.rafs) window.cancelAnimationFrame(id);
		for (const [target, type, fn, opts] of rt.listeners) { try { target.removeEventListener(type, fn, opts); } catch { /* ignore */ } }
	}
	try { window.GS?.chatbots?.clear?.(); } catch (e) { console.error('chatbots clear failed:', e); }
	try { window.GS?.youtube?.destroyAll?.(); } catch (e) { console.error('youtube clear failed:', e); }
	try { window.GS?.imageGen?.disposeAll?.(); } catch (e) { console.error('image generation clear failed:', e); }
	try { gsDesktopUi.clear(); } catch (e) { console.error('desktop ui clear failed:', e); }
	try { scene2dRuntime?.resetContent(); } catch (e) { console.error('2d reset failed:', e); }
	scene2dLive = false;
	scene25dLive = false;
	try { gs25dApi?.clear(); } catch (e) { console.error('2.5d reset failed:', e); }
	cameraFocusObjects = [];
	refocusAnim = null;
	try { gsAssets.clear(); } catch (e) { console.error('model gen clear failed:', e); }
	_blockRuntimes.clear();
	_blockStates.clear();
	window.gsState = {};
	// Stop p5 sketches / drop canvas surfaces and scene-owned gamepad hooks
	// before the meshes and _vrAnimations they live in are thrown away.
	for (const surf of [...gsSurfaces]) {
		if (surf.persistent) continue;
		try { surf.dispose(); } catch (e) { console.error('surface dispose failed:', e); }
	}
	if (typeof gsGamepad !== 'undefined') gsGamepad._reset();
	customCameraModes?.reset(); // so do the camera modes it registered (back to the saved built-in mode)
	customControls?.reset(); // custom control schemes belong to the scene code
	for (let i = scene.children.length - 1; i >= 0; i--) {
		const child = scene.children[i];
		if (!systemObjectIds.has(child.uuid)) {
			scene.remove(child);
			disposeRecursive(child);
		}
	}
	// Walk-in-AR / the origin rotation may have adopted user meshes under
	// arPlacementRoot or gsOriginRoot (system objects), so also strip those —
	// keep the placement marker and the origin root itself.
	for (const child of userContentRoots()) {
		if (child.parent) child.parent.remove(child);
		disposeRecursive(child);
	}
	window._vrAnimations = [];
	// Scene code's gsPassthroughTexture() no longer holds the camera (the chat preview may).
	gsCamPipeline.resetScene();
	const overlay = document.getElementById('overlay-root');
	for (let i = overlay.children.length - 1; i >= 0; i--) {
		const child = overlay.children[i];
		if (child.id && !systemOverlayIds.has(child.id)) {
			overlay.removeChild(child);
		}
	}
}

/** Clear scene = start a new blank scene: every user-placed object, the
 *  loaded scene and its chat history go. Community uploads
 *  are not affected. */
async function clearSceneContent() {
	if (!activeScene && userContentRoots().length === 0 && executedCodeBlocks.length === 0 && messages.length === 0) {
		recenterOrbitPivot();
		updateStatus('Scene is already empty', '');
		return;
	}
	if (!await gsConfirm(
		'Clear the scene? All objects and this scene\'s chat history are removed. Community uploads are not affected.',
		{ title: 'Clear scene', okLabel: 'Clear scene', danger: true }
	)) return;

	setActiveScene(null);
	try { originRotation?.reset(); } catch { /* origin controls not ready */ }
	resetSceneLookDefaults();
	hdriIntensity = 1;
	hdriRotationDeg = 0;
	syncHdriLookControls();
	applyHdriIntensityRotation();
	// A HDRI the previous scene installed goes away. The viewer's own saved
	// URL (Environment tab → Load URL) comes back, same as loading a scene
	// that doesn't set one.
	restoreUserHdri();
	recenterOrbitPivot();
	agentLink?.publishSceneLoaded?.();
	try { window.gsModelImport?.clearAll?.(); } catch (err) { console.error('imported model clear failed:', err); }
	try { window.gsAutosave?.onClear?.(); } catch (err) { console.error('autosave clear failed:', err); }
	updateStatus('Scene cleared', 'connected');
}

/** Make `sc` (a scene record, or null for a blank scene) the one active
 *  scene. Everything the old scene made is stopped and removed, its
 *  chat-built blocks are dropped and the chat starts over, so the chat only
 *  ever shows the active scene's history. Callers then run the new scene's
 *  code and restore its creation history (loadSceneData). */
function setActiveScene(sc) {
	sceneEpoch += 1;
	communityLoadTicket += 1; // a slower Community fetch must not replace this scene
	sceneModeHold = false;
	sceneViewLocked = false;
	sceneViewRemembered = false;
	restoreSavedPlayback();
	clearUserObjects();
	// Drop the previous scene's in-memory import copies. IndexedDB stays so a
	// saved scene can restore its own large models by id after its code runs.
	try { window.gsModelImport?.dropMemory?.(); } catch (err) { console.error('imported model reset failed:', err); }
	executedCodeBlocks = [];
	activeScene = sc;
	resetSceneChat();
	syncCodeEditorFromState({ force: true });
	renderDomSceneList();
	refreshExportPermissionUi();
	syncRerunButton();
}

/** Chat back to a fresh start: API history, bubbles (desktop + VR) and the
 *  creation-context session log. */
function resetSceneChat() {
	sceneSendQueue = [];
	messages = [];
	displayMessages = [{ role: 'assistant', content: WELCOME_MSG }];
	GSContext.resetSession();
	renderDomChat();
}

let exportHandle = null;
function fillExportModalBody(host) {
	host.replaceChildren();
	const nameLab = document.createElement('label');
	nameLab.htmlFor = 'export-name';
	nameLab.textContent = 'Scene Name';
	const name = document.createElement('input');
	name.type = 'text';
	name.id = 'export-name';
	name.value = activeScene?.name || 'My Scene';
	name.autocomplete = 'off';
	const extLab = document.createElement('label');
	extLab.htmlFor = 'export-ext';
	extLab.textContent = 'File Extension';
	const ext = document.createElement('input');
	ext.type = 'text';
	ext.id = 'export-ext';
	ext.value = sceneFileExtension;
	ext.autocomplete = 'off';
	const shotLab = document.createElement('label');
	shotLab.textContent = 'Screenshot';
	const area = document.createElement('div');
	area.id = 'export-preview-area';
	const preview = document.createElement('div');
	preview.id = 'export-preview';
	preview.innerHTML = '<span style="color:rgba(255,255,255,0.4);font-size:12px;text-align:center">No screenshot</span>';
	const cap = document.createElement('button');
	cap.type = 'button';
	cap.id = 'export-screenshot-btn';
	cap.textContent = '📸 Capture';
	cap.addEventListener('click', () => {
		pendingExportThumbnail = captureScreenshot();
		preview.innerHTML = `<img src="${pendingExportThumbnail}" style="width:80px;height:80px;border-radius:8px;object-fit:cover;">`;
	});
	area.append(preview, cap);
	host.append(nameLab, name, extLab, ext, shotLab, area);
}

function showExportModal() {
	if (!sceneExportsAllowed()) {
		const m = document.getElementById('export-modal');
		if (m) { m.classList.remove('visible'); m.style.display = 'none'; m.hidden = true; }
		showExportsBlocked();
		return;
	}
	pendingExportThumbnail = null;
	const root = document.getElementById('export-modal');
	if (root) root.style.display = '';
	exportHandle = openGsModal({
		id: 'export-modal',
		cardId: 'export-modal-inner',
		title: 'Export Scene',
		body: fillExportModalBody,
		closeOnBackdrop: true,
		initialFocus: () => document.getElementById('export-name'),
		xrInput: () => document.getElementById('export-name'),
		actions: [
			{ id: 'export-cancel-btn', label: 'Cancel', close: true },
			{ id: 'export-download-btn', label: 'Save to Device', close: false, onClick: () => { doDownloadExport(); return false; } },
			{ id: 'export-confirm-btn', label: 'Export', variant: 'primary', close: false, onClick: () => { doExport(); return false; } }
		],
		onClose: () => { exportHandle = null; }
	});
}

function hideExportModal() {
	if (exportHandle) { exportHandle.close('hide'); exportHandle = null; }
	const m = document.getElementById('export-modal');
	if (m) { m.classList.remove('visible'); m.style.display = 'none'; m.hidden = true; }
}

// Gathers the current exportable scene (the active scene + the code chat
// added to it) into the on-disk/on-wire scene format.
// Shared by "Export" (save to server), "Save .vrscene.json" (local download),
// and "Upload Current Scene" (community).
function persistImportedModelTransforms() {
	const list = (typeof window.gsImportModel?.list === 'function') ? window.gsImportModel.list() : [];
	for (const handle of list) {
		if (handle?.id) window.gsModelImport?.persist?.(handle.id);
	}
}

function buildSceneData(name) {
	// Write the live pose back into each gsImportModel block before the
	// scene is saved, uploaded, or downloaded.
	persistImportedModelTransforms();
	const codeBlocks = [...(activeScene?.codeBlocks || []), ...executedCodeBlocks];
	const importedModels = (typeof window.gsModelImport?.manifest === 'function') ? window.gsModelImport.manifest() : [];

	return {
		version: 1,
		name,
		...(importedModels.length ? { importedModels } : {}),
		sceneMode: playbackSceneMode(sceneEnv.dim),
		sceneModePreference: normalizeSceneModePreference(sceneModePreference),
		scene2dView: normalizeScene2dView(scene2dView),
		// Present only on saves from this version. Load uses it to restore the
		// view for this scene and to skip auto-detect. Older files omit it.
		sceneModeChosen: sceneModeHold === true,
		createdAt: new Date().toISOString(),
		thumbnail: pendingExportThumbnail || '',
		environment: captureSceneEnvironment(), // null at the app defaults, so a load resets
		...environmentHdriForScene(), // { environmentHdri } when an HDRI is active (URL ones; files on upload)
		codeBlocks,
		...originRotationForScene(), // { originRotation } only when rotated
		...renderDistanceForScene(), // { renderDistance } when not the default 100 m
		showOnScreenJoysticks: twinSticksEnabled,
		...customControls.forScene(), // { customControls: { schemeId: changed values } } when set
		...GSMerge.sceneCredits(activeScene) // mergedFrom / credits of a merged scene
	};
}

/** Thumbnail + local HDRI descriptor that Community upload attaches after
 *  buildSceneData(). Local .vrscene.json save uses the same extras so the
 *  file matches the uploaded scene document. */
function attachSceneUploadExtras(sceneData) {
	const hdriFile = hdriFileForUpload();
	if (hdriFile) sceneData = { ...sceneData, environmentHdri: hdriFile.desc };
	let thumb = '';
	let thumbWarning = '';
	try { thumb = captureCommunityThumbnail({ initial: true }) || ''; } catch (err) {
		console.warn('Scene thumbnail capture failed:', err);
		thumbWarning = (err && err.message) || 'Thumbnail capture failed';
	}
	return {
		sceneData: { ...sceneData, thumbnail: thumb || sceneData.thumbnail || '' },
		hdriFile,
		thumbWarning,
	};
}

/** Scene file payload shared by local Save .vrscene.json and Community upload
 *  (before publish-only fields such as allowExport / authorName). */
async function packageVrscenePayload(name) {
	const extras = attachSceneUploadExtras(buildSceneData(name));
	return GSContext.withCreationContext(extras.sceneData);
}

async function doExport() {
	if (!sceneExportsAllowed()) { hideExportModal(); showExportsBlocked(); return; }
	const name = (document.getElementById('export-name')?.value || '').trim() || 'Untitled';
	const ext = (document.getElementById('export-ext')?.value || '').trim().replace(/^\./, '') || 'vrscene';
	sceneFileExtension = ext;

	// Saved scenes carry their creation context (chat + info log, scrubbed).
	const sceneData = await GSContext.withCreationContext(buildSceneData(name));

	fetch('/api/save-scene', {
		method: 'POST',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify(sceneData)
	}).then(res => res.json()).then(data => {
		if (data.error) {
			updateStatus(`Export error: ${data.error}`, 'error');
		} else {
			updateStatus(`Exported "${name}" to server`, 'connected');
		}
	}).catch(err => {
		updateStatus(`Export error: ${err.message}`, 'error');
	});

	hideExportModal();
}

function downloadSceneBlob(sceneData, filename) {
	const blob = new Blob([JSON.stringify(sceneData, null, 2)], { type: 'application/json' });
	const url = URL.createObjectURL(blob);
	const a = document.createElement('a');
	a.href = url;
	a.download = filename;
	a.rel = 'noopener';
	document.body.appendChild(a);
	a.click();
	a.remove();
	setTimeout(() => URL.revokeObjectURL(url), 30000);
	return blob;
}

function sceneFileStem(name) {
	return String(name || 'Untitled').replace(/[\\/:*?"<>|]+/g, '_').replace(/\s+/g, ' ').trim() || 'Untitled';
}

// Downloads the current scene as a local file (a real save-to-disk, unlike
// "Export" above which only saves to this server's single scene slot).
async function doDownloadExport() {
	if (!sceneExportsAllowed()) { hideExportModal(); showExportsBlocked(); return; }
	const name = (document.getElementById('export-name')?.value || '').trim() || 'Untitled';
	const ext = (document.getElementById('export-ext')?.value || '').trim().replace(/^\./, '') || 'vrscene';
	sceneFileExtension = ext;

	const sceneData = await GSContext.withCreationContext(buildSceneData(name));
	const filename = `${sceneFileStem(name)}.${ext}`;
	downloadSceneBlob(sceneData, filename);

	updateStatus(`Saved "${name}" to your device`, 'connected');
	hideExportModal();
}

// Scenes tab: save the current scene as a local .vrscene.json file. The
// payload is the same scene document Community upload builds (code, view
// mode, imported models, environment, metadata, creation context).
async function downloadVrsceneJson() {
	if (displayOnlyMode) return;
	if (!sceneExportsAllowed()) { showExportsBlocked(); return; }
	const name = activeScene?.name || 'Untitled';
	const sceneData = await packageVrscenePayload(name);
	const filename = `${sceneFileStem(name)}.vrscene.json`;
	downloadSceneBlob(sceneData, filename);
	updateStatus(`Saved "${filename}" to your device`, 'connected');
	return { filename, sceneData };
}

// Loads a scene record (file import, the server-saved slot, Community, share
// links) as the one active scene: the old scene, its chat-built code and its
// chat history are replaced, never stacked. Resolves once its code has run,
// with the HDRI promise (a note when the scene's HDRI couldn't load).
function showSecurityDialog({ title, intro, findings, report }) {
	const body = document.createElement('div');
	body.id = 'gs-security-findings';
	const lead = document.createElement('p');
	lead.textContent = intro || '';
	body.appendChild(lead);
	for (const finding of dedupeFindings(findings)) {
		const reason = document.createElement('p');
		const where = formatLineLabel(finding.lines);
		reason.textContent = where ? `${finding.reason} (${where})` : finding.reason;
		const pre = document.createElement('pre');
		pre.className = 'gs-security-snippet';
		pre.textContent = finding.snippet || '';
		pre.style.whiteSpace = 'pre-wrap';
		pre.style.overflowX = 'auto';
		pre.style.maxWidth = '100%';
		pre.style.wordBreak = 'break-word';
		pre.style.margin = '0 0 12px';
		pre.style.padding = '8px 10px';
		pre.style.background = '#11141c';
		pre.style.borderRadius = '8px';
		pre.style.font = '13px/1.45 ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
		body.append(reason, pre);
	}
	return new Promise((resolve) => {
		let settled = false;
		const finish = (value) => {
			if (settled) return;
			settled = true;
			resolve(value);
		};
		const handle = openGsModal({
			id: 'gs-security-review',
			title: title || 'Security review',
			body,
			closable: true,
			closeOnBackdrop: false,
			actions: [
				{ id: 'gs-security-cancel', label: report ? 'Cancel' : 'OK', close: false, onClick: () => { finish(report ? 'cancel' : 'ok'); handle.close(); return false; } },
				report ? { id: 'gs-security-report', label: 'Report', variant: 'danger', className: 'danger', close: false, onClick: () => { finish('report'); handle.close(); return false; } } : null,
			].filter(Boolean),
			onClose: () => finish(report ? 'cancel' : 'ok'),
		});
	});
}

const securityVerdictCache = new Map();

function reusableSecurityVerdict(result) {
	if (!result || result.unavailable) return false;
	if (result.safe) return true;
	const reason = String(result.findings?.[0]?.reason || '');
	if (/could not verify|did not return a security verdict|Pair an external agent/i.test(reason)) return false;
	return Array.isArray(result.findings) && result.findings.length > 0;
}

async function reviewCommunityCode(codeBlocks, sceneId) {
	const cacheKey = sceneSource(codeBlocks);
	if (cacheKey && securityVerdictCache.has(cacheKey)) return securityVerdictCache.get(cacheKey);
	const remember = (result) => {
		if (cacheKey && reusableSecurityVerdict(result)) securityVerdictCache.set(cacheKey, result);
		return result;
	};
	const pre = scanSceneCode(codeBlocks);
	if (!pre.safe) {
		return remember({ safe: false, findings: pre.findings, message: 'This community scene was blocked before it could run.' });
	}
	let payload = {};
	try {
		const response = await fetch('/api/community-review', {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({ codeBlocks }),
		});
		payload = await response.json().catch(() => ({}));
		if (!response.ok && !payload.unavailable && !payload.blocked) {
			payload = { unavailable: true, error: 'Security check unavailable, try later.' };
		}
	} catch {
		return { safe: false, unavailable: true, findings: [], message: 'Security check unavailable, try later.' };
	}
	if (payload.pass) return remember({ safe: true, findings: [], sceneId, model: payload.model || '', provider: payload.provider || '' });
	if (payload.blocked) {
		const findings = completeSnippets(payload.findings || [], codeBlocks);
		return remember({ safe: false, findings, message: payload.error || 'This community scene was blocked before it could run.', model: payload.model || '' });
	}
	return { safe: false, unavailable: true, findings: [], message: 'Security check unavailable, try later.' };
}

async function rejectCommunityReview(review, sceneId) {
	if (review.unavailable) {
		await showSecurityDialog({
			title: 'Security check unavailable',
			intro: 'Security check unavailable, try later.',
			findings: [],
		});
		return 'unavailable';
	}
	const choice = await showSecurityDialog({
		title: 'Scene blocked',
		intro: `${review.message || 'This community scene was blocked before it could run.'}${review.model ? ` Reviewed by ${review.model}.` : ''}`,
		findings: review.findings,
		report: true,
	});
	if (choice === 'report' && sceneId) {
		try {
			await fetch(`/api/community-scenes/${encodeURIComponent(sceneId)}/report`, {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ findings: review.findings }),
			});
			updateStatus('Report filed. This scene is flagged for review.', 'connected');
		} catch (err) {
			updateStatus(`Report failed: ${err.message}`, 'error');
		}
	}
	return 'blocked';
}

async function loadSceneData(data, fallbackName, { key, source = 'file', extra = null } = {}) {
	if (!data || !Array.isArray(data.codeBlocks)) {
		throw new Error('Invalid scene data: missing codeBlocks');
	}
	const sc = {
		id: Date.now().toString(36) + Math.random().toString(36).slice(2, 8),
		name: data.name || fallbackName,
		thumbnail: (data.thumbnail && typeof data.thumbnail === 'object' && data.thumbnail.url)
			? data.thumbnail.url
			: (typeof data.thumbnail === 'string' ? data.thumbnail : (data.thumbUrl || '')),
		codeBlocks: data.codeBlocks,
		createdAt: data.createdAt || new Date().toISOString(),
		loadedFrom: source,
		...(Array.isArray(data.mergedFrom) ? { mergedFrom: data.mergedFrom } : {}),
		...extra
	};
	if (source === 'community') {
		const review = await reviewCommunityCode(data.codeBlocks, data.id || extra?.communityId);
		if (!review.safe) {
			const outcome = await rejectCommunityReview(review, data.id || extra?.communityId);
			throw new Error(outcome === 'unavailable'
				? 'Security check unavailable, try later.'
				: 'This community scene was blocked by a security review.');
		}
	}
	setActiveScene(sc);
	const hdriApplied = applySceneEnvironment(data);
	applySceneOriginRotation(data);
	applySceneRenderDistance(data);
	applySceneTwinSticks(data);
	customControls.setPendingSceneValues(data); // its code re-defines the schemes with these values
	// A scene saved with view settings wins over the 3D auto-open. Older
	// scenes have no sceneModeChosen and keep that auto-switch. Neither path
	// writes the viewer's saved Environment default.
	const rememberedView = applyRememberedSceneView(data);
	await runLoadedSceneCode(sc);
	// Large imports are not embedded in the scene JSON. Put them back from
	// this browser's stored copy when the saved scene lists them.
	const storedIds = Array.isArray(data.importedModels) ? data.importedModels.map((row) => row?.id).filter(Boolean) : [];
	if (storedIds.length && typeof window.gsModelImport?.restoreStored === 'function') {
		await window.gsModelImport.restoreStored(storedIds);
	}
	renderDomSceneList();
	if (!rememberedView) settleLoadedScene(sc);
	else if (sceneEnv.dim === '2.5d') update25dCamera();
	revealSceneAfterCode();
	customControls.setPendingSceneValues(null);
	if (activeScene !== sc) return { sc, hdriApplied }; // replaced while its code ran
	notifyCodeEditorExternalChange();
	agentLink?.publishSceneLoaded?.();
	GSContext.restoreFromScene(data, { key, source }).catch(err => console.warn('creation context restore failed:', err));
	return { sc, hdriApplied };
}

function isImportedModelBlock(code) {
	return typeof code === 'string' && /\bgsImportModel\s*\(/.test(code);
}

/** Imported models are scene content, not chat output. Restore them before
 *  any other block so code that looks the model up (on load, Re-run, or a
 *  full code reset) finds it already in the scene. Original indexes stay,
 *  so hot-reload keys do not move. */
function importedModelFirstIndexes(codes) {
	const imports = [];
	const rest = [];
	(codes || []).forEach((code, i) => (isImportedModelBlock(code) ? imports : rest).push(i));
	return imports.concat(rest);
}

async function runBlocksImportedModelsFirst(codes, keyOf, onError) {
	const list = codes || [];
	for (const i of importedModelFirstIndexes(list)) {
		try {
			await executeVrCode(list[i], keyOf(i));
		} catch (err) {
			if (onError) onError(err, i);
			else throw err;
		}
	}
}

async function runLoadedSceneCode(sc) {
	recenterOrbitPivot();
	const blocks = sc.codeBlocks || [];
	// Sequential, imports first. Promise.all used to start lookup code while
	// gsImportModel was still decoding, so a saved model looked missing.
	await runBlocksImportedModelsFirst(blocks, (i) => sceneBlockKey(sc, i), (err) => {
		console.error(`Scene "${sc.name}" load error:`, err);
	});
}

function reportSceneLoaded({ sc, hdriApplied }) {
	updateStatus(`Loaded "${sc.name}"`, 'connected');
	hdriApplied.then((note) => { if (note && activeScene === sc) updateStatus(`Loaded "${sc.name}"${note}`, 'error'); });
	return sc;
}

function loadSceneFile(file) {
	const reader = new FileReader();
	reader.onload = (e) => {
		let data;
		try {
			data = JSON.parse(e.target.result);
		} catch (err) {
			console.error('Error parsing scene file:', err);
			updateStatus(`Load error: ${err.message}`, 'error');
			return;
		}
		loadSceneData(data, file.name.replace(/\.(vrscene\.json|vrscene|json)$/i, '')).then(reportSceneLoaded).catch(err => {
			console.error('Error loading scene file:', err);
			updateStatus(`Load error: ${err.message}`, 'error');
		});
	};
	reader.readAsText(file);
}

fileInput.addEventListener('change', (e) => {
	const file = e.target.files[0];
	if (file) loadSceneFile(file);
	fileInput.value = '';
});

function loadSceneFromServer() {
	updateStatus('Loading scene...', 'connecting');
	fetch('/api/load-scene')
		.then(res => {
			if (!res.ok) throw new Error(res.status === 404 ? 'No saved scene found' : 'Server error');
			return res.json();
		})
		.then(data => loadSceneData(data, 'Loaded Scene'))
		.then(reportSceneLoaded)
		.catch(err => {
			updateStatus(`Load error: ${err.message}`, 'error');
		});
}

// --- Community scenes (shared, persistent, server-side via /api/community-scenes) ---
// Shareable URLs: /s/:id (display-only) and /e/:id (editor), plus ?scene=&view=1 / ?display=1.

const shareModal = document.getElementById('share-modal');
const shareModalTitle = document.getElementById('share-modal-title');
const shareDisplayOnly = document.getElementById('share-display-only');
const shareUrlInput = document.getElementById('share-url');
const shareCloseBtn = document.getElementById('share-close-btn');
const shareCopyBtn = document.getElementById('share-copy-btn');
const renameModal = document.getElementById('rename-modal');
const renameNameInput = document.getElementById('rename-name');
const renameCancelBtn = document.getElementById('rename-cancel-btn');
const renameConfirmBtn = document.getElementById('rename-confirm-btn');
const editorLink = document.getElementById('editor-link');

function parseShareRoute() {
	if (window.__GS_OFFLINE__ && window.__GS_OFFLINE_SCENE__?.id) {
		return { sceneId: window.__GS_OFFLINE_SCENE__.id, displayOnly: true };
	}
	const path = window.location.pathname.replace(/\/+$/, '') || '/';
	const params = new URLSearchParams(window.location.search);
	const pathMatch = path.match(/^\/(s|e)\/([A-Za-z0-9_-]+)$/);
	if (pathMatch) {
		return { sceneId: pathMatch[2], displayOnly: pathMatch[1] === 's' };
	}
	return {
		sceneId: params.get('scene'),
		displayOnly: params.get('view') === '1' || params.get('display') === '1'
	};
}

function applyDisplayOnlyMode() {
	displayOnlyMode = true;
	document.body.classList.add('display-only');
	setUiCollapsed(true);
	applyXrPanelVisibility();
	if (typeof setDesktopChatMinimized === 'function') {
		setDesktopChatMinimized(true);
	} else if (desktopChat) {
		desktopChat.classList.add('hidden');
	}
	// XRButton injects a bottom-centered <button> without a stable id.
	for (const btn of document.querySelectorAll('#app button, body > button, #gs-dock button')) {
		const t = (btn.textContent || '').toLowerCase();
		if (t.includes('enter') && (t.includes('ar') || t.includes('vr') || t.includes('xr'))) {
			btn.style.display = 'none';
		}
	}
}

function currentShareUrl() {
	if (!pendingShare) return '';
	const box = document.getElementById('share-display-only');
	return box && box.checked ? pendingShare.viewUrl : pendingShare.editorUrl;
}

function sharePayloadFromMeta(meta, urls = {}) {
	const origin = window.location.origin;
	const id = meta.id || urls.id;
	const allowExport = (urls.allowExport ?? meta.allowExport) !== false;
	return {
		id,
		name: meta.name || 'Untitled',
		editorUrl: urls.editorUrl || meta.editorUrl || (id ? `${origin}/e/${id}` : ''),
		viewUrl: urls.viewUrl || meta.viewUrl || (id ? `${origin}/s/${id}` : ''),
		allowExport
	};
}

let shareHandle = null;
function fillShareModalBody(host) {
	host.replaceChildren();
	const lab = document.createElement('label');
	lab.className = 'share-modal-check';
	const box = document.createElement('input');
	box.type = 'checkbox';
	box.id = 'share-display-only';
	const span = document.createElement('span');
	span.textContent = 'Display only — hide the chatbot, community panel, and editor UI so visitors just see the finished scene.';
	lab.append(box, span);
	box.addEventListener('change', () => {
		const url = document.getElementById('share-url');
		if (url) url.value = currentShareUrl();
	});
	const urlLab = document.createElement('label');
	urlLab.htmlFor = 'share-url';
	urlLab.textContent = 'Shareable URL';
	const url = document.createElement('input');
	url.type = 'text';
	url.id = 'share-url';
	url.readOnly = true;
	url.value = currentShareUrl();
	host.append(lab, urlLab, url);
}

function showShareModal(share) {
	if (displayOnlyMode) return;
	pendingShare = share;
	const title = share.name ? `Share "${share.name}"` : 'Share Scene';
	shareHandle = openGsModal({
		id: 'share-modal',
		cardId: 'share-modal-inner',
		title,
		titleId: 'share-modal-title',
		body: fillShareModalBody,
		closeOnBackdrop: true,
		initialFocus: () => document.getElementById('share-url'),
		xrInput: () => document.getElementById('share-url'),
		actions: [
			{ id: 'share-close-btn', label: 'Done', className: 'btn-secondary', close: true },
			{ id: 'share-copy-btn', label: 'Copy link', className: 'btn-primary', variant: 'primary', close: false, onClick: async (ev, btn) => {
				const ok = await copyText(currentShareUrl());
				if (btn) btn.textContent = ok ? 'Copied!' : 'Copy failed';
				setTimeout(() => { if (btn) btn.textContent = 'Copy link'; }, 1500);
				return false;
			} }
		],
		onClose: () => { shareHandle = null; }
	});
	const url = document.getElementById('share-url');
	if (url) { url.focus(); url.select(); }
}

function hideShareModal() {
	if (shareHandle) { shareHandle.close('hide'); shareHandle = null; }
	document.getElementById('share-modal')?.classList.remove('visible');
}

let renameHandle = null;
function showRenameModal(cs, kind = 'scene') {
	if (displayOnlyMode || !cs) return;
	if (kind !== 'theme' && !communitySceneOwned(cs)) {
		updateStatus('Only the scene\'s creator can rename it', 'error');
		return;
	}
	pendingRename = cs;
	pendingRenameKind = kind === 'theme' ? 'theme' : 'scene';
	renameHandle = openGsModal({
		id: 'rename-modal',
		cardId: 'rename-modal-inner',
		title: pendingRenameKind === 'theme' ? 'Rename Theme' : 'Rename Scene',
		body: (host) => {
			host.replaceChildren();
			const lab = document.createElement('label');
			lab.htmlFor = 'rename-name';
			lab.textContent = pendingRenameKind === 'theme' ? 'Theme Name' : 'Scene Name';
			const input = document.createElement('input');
			input.type = 'text';
			input.id = 'rename-name';
			input.autocomplete = 'off';
			input.value = cs.name || '';
			input.addEventListener('keydown', (e) => {
				if (e.key === 'Enter') { e.preventDefault(); renameCommunityScene(); }
			});
			host.append(lab, input);
		},
		closeOnBackdrop: true,
		initialFocus: () => document.getElementById('rename-name'),
		xrInput: () => document.getElementById('rename-name'),
		onEnter: () => { renameCommunityScene(); },
		actions: [
			{ id: 'rename-cancel-btn', label: 'Cancel', className: 'btn-secondary', close: true },
			{ id: 'rename-confirm-btn', label: 'Save', className: 'btn-primary', variant: 'primary', close: false, onClick: () => { renameCommunityScene(); return false; } }
		],
		onClose: () => { renameHandle = null; }
	});
	setTimeout(() => {
		const input = document.getElementById('rename-name');
		if (!input) return;
		input.focus();
		input.select();
	}, 0);
}

function hideRenameModal() {
	if (renameHandle) { renameHandle.close('hide'); renameHandle = null; }
	document.getElementById('rename-modal')?.classList.remove('visible');
	pendingRename = null;
	pendingRenameKind = 'scene';
}

async function copyText(text) {
	if (!text) return false;
	try {
		if (navigator.clipboard && window.isSecureContext) {
			await navigator.clipboard.writeText(text);
			return true;
		}
	} catch {
		// fall through
	}
	const ta = document.createElement('textarea');
	ta.value = text;
	ta.setAttribute('readonly', '');
	ta.style.position = 'fixed';
	ta.style.left = '-9999px';
	document.body.appendChild(ta);
	ta.select();
	let ok = false;
	try { ok = document.execCommand('copy'); } catch { ok = false; }
	document.body.removeChild(ta);
	return ok;
}

async function readCommunityUploadResponse(res) {
	let raw = '';
	try { raw = await res.text(); } catch (err) {
		err.message = err.message || 'Could not read the server response';
		throw err;
	}
	return parseCommunityUploadBody(res.status, raw, res.ok);
}

/** gsAlert, which works on the desktop page and as a VR window. #status stays
 *  updated for anything that still reads it, but the pill is hidden. */
async function presentCommunityUploadFailure(described) {
	updateStatus(described.statusLine, 'error');
	await gsAlert(described.message, { title: described.title });
	return null;
}

let communityPublishInFlight = false;
let communityPublishingHandle = null;

function showCommunityPublishingModal({ updating = false } = {}) {
	hideCommunityPublishingModal();
	communityPublishingHandle = openGsModal({
		id: 'community-publishing-modal',
		cardId: 'community-publishing-modal-inner',
		title: 'Publishing...',
		titleId: 'community-publishing-modal-title',
		body: updating ? 'Updating this scene in Community.' : 'Uploading this scene to Community.',
		closable: false,
		showClose: false,
		closeOnBackdrop: false,
		actions: [],
		onClose: () => { communityPublishingHandle = null; }
	});
	communityPublishingHandle.setBusy(true);
	return communityPublishingHandle;
}

function hideCommunityPublishingModal() {
	if (communityPublishingHandle && !communityPublishingHandle.closed) {
		communityPublishingHandle.close('hide');
	}
	communityPublishingHandle = null;
	const root = document.getElementById('community-publishing-modal');
	if (root) {
		root.classList.remove('visible');
		root.hidden = true;
		root.setAttribute('aria-hidden', 'true');
	}
}

async function uploadCurrentSceneToCommunity({ showShare = true, allowExport, updateTarget, updateOnly = false } = {}) {
	if (displayOnlyMode) return null;
	if (communityPublishInFlight) return null;
	communityPublishInFlight = true;
	try {
		return await runCommunityScenePublish({ showShare, allowExport, updateTarget, updateOnly });
	} finally {
		hideCommunityPublishingModal();
		communityPublishInFlight = false;
	}
}

async function runCommunityScenePublish({ showShare = true, allowExport, updateTarget, updateOnly = false } = {}) {
	const owned = updateTarget === undefined ? ownedUploadTarget() : updateTarget;
	// Prefill for the name field: the loaded scene's title, else the name
	// used for the last upload this session, else the old default.
	const name = activeScene?.name || lastUploadedName || owned?.name || 'My Scene';
	let sceneData = buildSceneData(name);
	if (sceneData.codeBlocks.length === 0) {
		await presentCommunityUploadFailure({
			kind: 'empty',
			title: 'Nothing to upload',
			message: 'Nothing to upload - add or load something first.',
			statusLine: 'Nothing to upload - add or load something first.',
		});
		return null;
	}
	// Re-uploading someone else's no-export scene (edited or not) would hand
	// out a copy with exports on.
	if (!sceneExportsAllowed()) {
		showExportsBlocked();
		return null;
	}
	// Ask whether to publish the creation context (chat + files); null = cancelled.
	// When this scene is one of our uploads, the dialog also offers to replace it.
	sceneData = await GSContext.preparePublish(sceneData, { updateTarget: owned, updateOnly: !!updateOnly });
	if (!sceneData) {
		updateStatus(updateOnly ? 'Update cancelled' : 'Upload cancelled', '');
		return null;
	}
	const updateId = sceneData.communityUpdateId || null;
	const updateName = sceneData.communityUpdateName || owned?.name || sceneData.name;
	const updateVersion = sceneData.communityUpdateVersion || owned?.version || 1;
	delete sceneData.communityUpdateId;
	delete sceneData.communityUpdateName;
	delete sceneData.communityUpdateVersion;
	if (updateId) {
		const ok = await gsConfirm(
			`Replace "${updateName}" (v${updateVersion}) with the current scene? The share link stays the same.`,
			{ title: 'Update existing upload', okLabel: 'Overwrite', danger: true }
		);
		if (!ok) {
			updateStatus('Update cancelled', '');
			return null;
		}
	}
	// Read the live checkbox value after the publish dialog (the default
	// would have been captured when Upload was clicked, before the user
	// could toggle it in the modal).
	if (allowExport === undefined) allowExport = uploadAllowExport;
	// Same thumbnail + local HDRI descriptor that Save .vrscene.json writes.
	const extras = attachSceneUploadExtras(sceneData);
	sceneData = extras.sceneData;
	const hdriFile = extras.hdriFile;
	const thumbWarning = extras.thumbWarning;
	const uploadHdriSig = hdriShareSig();
	const account = window.gsAccount?.user?.();
	const authorName = (account && (account.name || account.handle || account.username)) || communityDisplayName();
	const payload = { ...sceneData, allowExport: allowExport !== false, ...(authorName ? { authorName } : {}) };
	updateStatus(updateId ? 'Updating community upload...' : 'Uploading to community...', 'connecting');
	showCommunityPublishingModal({ updating: !!updateId });
	const url = updateId ? `/api/community-scenes/${encodeURIComponent(updateId)}` : '/api/community-scenes';
	try {
		const res = await fetch(url, {
			method: updateId ? 'PUT' : 'POST',
			headers: updateId ? ownerHeaders(updateId, { 'Content-Type': 'application/json' }) : { 'Content-Type': 'application/json' },
			body: JSON.stringify(payload)
		});
		const { ok, status, data } = await readCommunityUploadResponse(res);
		if (!ok || data.error) {
			hideCommunityPublishingModal();
			const described = describeCommunityUploadFailure({ updating: !!updateId, status, data, subject: 'scene' });
			// Findings already have the Upload blocked dialog. A second gsAlert
			// would sit behind it and show again after OK.
			if (described.kind === 'findings') {
				await showSecurityDialog({
					title: 'Upload blocked',
					intro: `${data.error || 'This scene was rejected by the security review.'}${data.model ? ` Reviewed by ${data.model}.` : ''}`,
					findings: data.findings,
					report: false,
				});
				updateStatus(described.statusLine, 'error');
				return null;
			}
			await presentCommunityUploadFailure(described);
			return null;
		}
		const sceneId = data.id || data.scene?.id || updateId;
		rememberOwnerKey(sceneId, data.ownerKey);
		const hdriNote = hdriFile && sceneId ? await uploadSceneHdriFile(sceneId, hdriFile.file) : '';
		const exportsNote = data.allowExport === false ? ' (exports off)' : '';
		const uploadedName = data.scene?.name || sceneData.name || name;
		const version = data.version || data.scene?.version || 1;
		lastUploadedName = uploadedName;
		if (activeScene) {
			activeScene.name = uploadedName;
			activeScene.communityId = sceneId;
			activeScene.communityKey = `id:${sceneId}`;
			activeScene.communityAllowExport = data.allowExport !== false;
			activeScene.communityVersion = version;
			activeScene.communityGenre = data.scene?.genre || payload.genre || '';
			activeScene.communitySubGenre = data.scene?.subGenre || payload.subGenre || '';
			if (data.editorUrl) activeScene.editorUrl = data.editorUrl;
			if (data.viewUrl) activeScene.viewUrl = data.viewUrl;
		}
		const verb = updateId ? 'Updated' : 'Uploaded';
		const versionNote = updateId ? ` (v${version})` : '';
		const problem = publishedWithProblems({
			updating: !!updateId,
			notes: [
				thumbWarning ? `The preview image was not captured (${thumbWarning}).` : '',
				hdriNote,
			],
		});
		updateStatus(`${verb} "${uploadedName}"${versionNote}${updateId ? '' : ' to community'}${exportsNote}${hdriNote}`, (hdriNote || thumbWarning) ? 'error' : 'connected');
		refreshCommunityScenes();
		const share = sharePayloadFromMeta(data.scene || { name: uploadedName, id: sceneId }, { ...data, ownerKey: undefined });
		lastUploadedShare = { sig: shareSignature(sceneData.codeBlocks), share };
		hideCommunityPublishingModal();
		if (problem) await gsAlert(problem.message, { title: problem.title });
		if (showShare) showShareModal(share);
		lastUploadedShare.hdriSig = uploadHdriSig;
		lastUploadedShare.envSig = environmentShareSig();
		return share;
	} catch (err) {
		hideCommunityPublishingModal();
		await presentCommunityUploadFailure(describeCommunityUploadFailure({
			updating: !!updateId,
			error: err,
			subject: 'scene',
		}));
		return null;
	}
}

// Share tab / VR "Share link": the Community share link for the current
// scene. An unchanged loaded Community scene (or one just uploaded) reuses its
// id; anything else goes through uploadCurrentSceneToCommunity, the same flow
// as Community → Upload Current Scene. Desktop gets the same share modal; in
// VR (modal not visible) the editor link is copied instead.
let lastUploadedShare = null;
/** The Community share payload for the scene as it is now, or null when it
 *  would need an upload first (shareCurrentScene). */
function existingShareForCurrentScene() {
	const sc = activeScene;
	const sig = shareSignature(buildSceneData('').codeBlocks);
	let share = null;
	if (sc && sc.communityId && executedCodeBlocks.length === 0
		&& JSON.stringify(sc.codeBlocks) === sc.communitySig
		&& JSON.stringify(originRotationActive() ? originRotation.rotation : null) === (sc.communityOrigin ?? 'null')
		&& twinSticksEnabled === sc.communityTwinSticks
		&& sceneViewMatchesShare(sc.communityView)) {
		share = sharePayloadFromMeta({ id: sc.communityId, name: sc.name, allowExport: sc.communityAllowExport }, sc);
	} else if (lastUploadedShare && lastUploadedShare.sig === sig) {
		share = lastUploadedShare.share;
	}
	// The environment HDRI and the atmosphere (colour, fog, lights) are part
	// of what was shared too. A night scene must not reuse a day share link.
	const hdriSig = hdriShareSig();
	const envSig = environmentShareSig();
	const hdriMatches = (s) => (s === lastUploadedShare?.share ? lastUploadedShare.hdriSig : (sc?.communityHdri ?? 'null')) === hdriSig;
	const envMatches = (s) => (s === lastUploadedShare?.share ? (lastUploadedShare.envSig ?? 'null') : (sc?.communityEnv ?? 'null')) === envSig;
	if (share && (!hdriMatches(share) || !envMatches(share))) {
		share = lastUploadedShare && lastUploadedShare.sig === sig && lastUploadedShare.hdriSig === hdriSig && (lastUploadedShare.envSig ?? 'null') === envSig
			? lastUploadedShare.share : null;
	}
	return share;
}

function shareCurrentScene() {
	if (displayOnlyMode) return Promise.resolve(null);
	const share = existingShareForCurrentScene();
	const copyInXr = (s) => {
		if (s && renderer.xr.isPresenting) {
			copyText(s.editorUrl).then(ok => updateStatus(ok ? `Share link copied: ${s.editorUrl}` : `Share link: ${s.editorUrl}`, 'connected'));
		}
		return s;
	};
	if (!share) return uploadCurrentSceneToCommunity().then(copyInXr); // shows the share modal itself
	if (!renderer.xr.isPresenting) showShareModal(share);
	return Promise.resolve(copyInXr(share));
}

/** Creator-only: turn exports on/off for an uploaded scene (PATCH with the owner key). */
async function setCommunitySceneAllowExport(cs, allowExport) {
	if (!cs?.id || !communitySceneOwned(cs)) return false;
	try {
		const res = await fetch(`/api/community-scenes/${encodeURIComponent(cs.id)}`, {
			method: 'PATCH',
			headers: ownerHeaders(cs.id, { 'Content-Type': 'application/json' }),
			body: JSON.stringify({ allowExport })
		});
		const data = await res.json();
		if (!res.ok) throw new Error(data.error || `Server error ${res.status}`);
		const on = data.allowExport !== false;
		updateStatus(`Exports ${on ? 'allowed' : 'turned off'} for "${cs.name}"`, 'connected');
		if (lastUploadedShare?.share?.id === cs.id) lastUploadedShare.share.allowExport = on;
		if (activeScene?.communityId === cs.id) activeScene.communityAllowExport = on;
		refreshCommunityScenes();
		return true;
	} catch (err) {
		updateStatus(`Export setting error: ${err.message}`, 'error');
		return false;
	}
}

function communityListQuery() {
	const params = new URLSearchParams();
	params.set('page', String(communityListPage));
	params.set('limit', String(COMMUNITY_PAGE_SIZE));
	const pressed = document.querySelector('#gs-store-order button[aria-pressed="true"]');
	params.set('order', pressed && pressed.dataset.order === 'oldest' ? 'oldest' : 'newest');
	const query = document.getElementById('gs-store-search')?.value.trim() || '';
	if (query) params.set('q', query);
	const when = document.getElementById('gs-store-when')?.value || '';
	if (when) params.set('when', when);
	const chip = dchatCommunityList?._gsStore?.chip || 'all';
	if (chip && chip !== 'all' && chip !== 'featured') params.set('genre', chip);
	return params;
}

function applyCommunityPage(data) {
	const batch = Array.isArray(data.scenes) ? data.scenes : [];
	communityScenesCache = batch.slice();
	if (dchatCommunityList) dchatCommunityList._gsIds = null;
	const genres = document.getElementById('dchat-community-genres-list');
	if (genres) genres._gsIds = null;
	communityListTotal = Number.isFinite(Number(data.total)) ? Number(data.total) : communityScenesCache.length;
	communityListPage = Number.isFinite(Number(data.page)) ? Math.max(1, Number(data.page)) : communityListPage;
	communityListPages = Number.isFinite(Number(data.totalPages)) ? Math.max(1, Number(data.totalPages)) : Math.max(1, Math.ceil(communityListTotal / COMMUNITY_PAGE_SIZE));
	if (dchatCommunityList) {
		if (!dchatCommunityList._gsStore) dchatCommunityList._gsStore = { detailId: '', chip: 'all', grid: false, page: 0 };
		dchatCommunityList._gsStore.page = communityListPage - 1;
	}
	renderCommunitySceneList(communityScenesCache);
}

function refreshCommunityScenes({ resetPage = false } = {}) {
	if (!dchatCommunityList) return;
	if (resetPage) communityListPage = 1;
	const ticket = ++communityListTicket;
	if (!communityScenesCache.length) {
		dchatCommunityList.innerHTML = '<div class="dchat-scene-empty">Loading...</div>';
	}
	fetch(`/api/community-scenes?${communityListQuery()}`)
		.then(res => res.json().then(data => ({ ok: res.ok, data })))
		.then(({ ok, data }) => {
			if (ticket !== communityListTicket) return;
			if (!ok || data.error) throw new Error(data.error || 'Failed to list community scenes');
			applyCommunityPage(data);
		})
		.catch(err => {
			if (ticket !== communityListTicket) return;
			dchatCommunityList.innerHTML = '';
			const empty = document.createElement('div');
			empty.className = 'dchat-scene-empty';
			empty.textContent = err.message;
			dchatCommunityList.appendChild(empty);
		});
}

function requestCommunityPage(page) {
	communityListPage = Math.max(1, Number(page) || 1);
	refreshCommunityScenes();
}

/** Short local datetime for Community list meta (browser locale / TZ). */
function formatCommunityDate(iso) {
	if (!iso) return null;
	const d = new Date(iso);
	if (Number.isNaN(d.getTime())) return null;
	return d.toLocaleString(undefined, {
		month: 'short',
		day: 'numeric',
		year: 'numeric',
		hour: 'numeric',
		minute: '2-digit'
	});
}

/** Compact form for XR panel rows. */
function formatCommunityDateShort(iso) {
	if (!iso) return null;
	const d = new Date(iso);
	if (Number.isNaN(d.getTime())) return null;
	return d.toLocaleString(undefined, {
		month: 'short',
		day: 'numeric',
		hour: 'numeric',
		minute: '2-digit'
	});
}

/** Resolve created/updated from list payload (createdAt/updatedAt or uploadedAt fallback). */
function communityTimestamps(item) {
	if (!item) return { createdAt: null, updatedAt: null };
	const updatedAt = item.updatedAt || item.uploadedAt || null;
	const createdAt = item.createdAt || updatedAt || null;
	return { createdAt, updatedAt };
}

function communityDatesMetaText(item, { short = false } = {}) {
	const { createdAt, updatedAt } = communityTimestamps(item);
	const fmt = short ? formatCommunityDateShort : formatCommunityDate;
	const created = fmt(createdAt);
	const modified = fmt(updatedAt);
	if (!created && !modified) return '';
	if (created && modified && created === modified) {
		return short ? created : `Created ${created}`;
	}
	const parts = [];
	if (created) parts.push(short ? `C ${created}` : `Created ${created}`);
	if (modified) parts.push(short ? `M ${modified}` : `Modified ${modified}`);
	return parts.join(' · ');
}

/** Gallery line for a scene upload: "v3 · updated <date>". */
function communityVersionLabel(item) {
	const version = uploadVersionOf(item);
	const { updatedAt } = communityTimestamps(item);
	const when = formatCommunityDate(updatedAt);
	return when ? `v${version} · updated ${when}` : `v${version}`;
}

function appendCommunityDatesEl(parent, item, { versioned = false } = {}) {
	const text = versioned ? communityVersionLabel(item) : communityDatesMetaText(item);
	if (!text) return null;
	const dates = document.createElement('div');
	dates.className = 'dchat-scene-dates';
	dates.textContent = text;
	dates.title = text;
	parent.appendChild(dates);
	return dates;
}

function autosizeCommunityDesc(ta) {
	ta.style.height = 'auto';
	const min = 44;
	// Inside a community card the description grows the card. The scene list
	// scrolls; the field itself does not.
	const inCard = !!ta.closest('.gs-comm-slide, .gs-store-detail');
	const max = inCard ? ta.scrollHeight : 160;
	ta.style.height = Math.max(min, Math.min(max, ta.scrollHeight)) + 'px';
	if (inCard) ta.style.overflow = 'hidden';
}

/** Save a Community scene's description (PATCH). Same as rename: no owner key required. The key is still sent when this browser has it. */
async function setCommunitySceneDescription(cs, description) {
	if (!cs?.id || !communitySceneOwned(cs)) return false;
	const text = sanitizeDescription(description);
	try {
		const res = await fetch(`/api/community-scenes/${encodeURIComponent(cs.id)}`, {
			method: 'PATCH',
			headers: ownerHeaders(cs.id, { 'Content-Type': 'application/json' }),
			body: JSON.stringify({ description: text })
		});
		const data = await res.json().catch(() => ({}));
		if (!res.ok) throw new Error(data.error || `Server error ${res.status}`);
		cs.description = text;
		const cached = communityScenesCache.find((s) => s.id === cs.id);
		if (cached) cached.description = text;
		return true;
	} catch (err) {
		updateStatus(`Description error: ${err.message}`, 'error');
		return false;
	}
}

function bindCommunityDescription(wrap, cs) {
	const initial = typeof cs.description === 'string' ? cs.description : '';
	const ta = document.createElement('textarea');
	ta.className = 'dchat-community-desc';
	ta.setAttribute('data-gs-wrap', '');
	ta.rows = 2;
	ta.maxLength = DESCRIPTION_MAX_CHARS;
	ta.spellcheck = false;
	ta.placeholder = DESCRIPTION_PLACEHOLDER;
	ta.value = initial;
	ta.setAttribute('aria-label', `Description of ${cs.name || 'scene'}`);
	// Don't let a tile-level click (thumb / title load) fire from the field.
	const stop = (e) => e.stopPropagation();
	for (const ev of ['click', 'pointerdown', 'mousedown', 'touchstart']) {
		wrap.addEventListener(ev, stop);
		ta.addEventListener(ev, stop);
	}

	const btnRow = document.createElement('div');
	btnRow.className = 'dchat-community-desc-actions';

	const editBtn = document.createElement('button');
	editBtn.type = 'button';
	editBtn.className = 'dchat-btn dchat-community-desc-edit';
	editBtn.textContent = 'Edit';
	editBtn.setAttribute('aria-label', 'Edit description');

	const saveBtn = document.createElement('button');
	saveBtn.type = 'button';
	saveBtn.className = 'dchat-btn dchat-community-desc-save';
	saveBtn.textContent = 'Save';
	saveBtn.setAttribute('aria-label', 'Save description');

	const cancelBtn = document.createElement('button');
	cancelBtn.type = 'button';
	cancelBtn.className = 'dchat-btn secondary dchat-community-desc-cancel';
	cancelBtn.textContent = 'Cancel';
	cancelBtn.setAttribute('aria-label', 'Cancel description edit');

	let saved = initial;
	let saving = false;
	let editing = false;

	const applyView = () => {
		editing = false;
		ta.readOnly = true;
		ta.classList.add('is-readonly');
		ta.classList.toggle('is-empty', !saved);
		ta.value = saved;
		editBtn.hidden = !communitySceneOwned(cs);
		saveBtn.hidden = true;
		cancelBtn.hidden = true;
		wrap.classList.remove('is-dirty', 'is-editing');
		autosizeCommunityDesc(ta);
		if (document.activeElement === ta) ta.blur();
	};

	const applyEdit = () => {
		if (!communitySceneOwned(cs)) return;
		if (editing) return;
		editing = true;
		ta.readOnly = false;
		ta.classList.remove('is-readonly', 'is-empty');
		editBtn.hidden = true;
		saveBtn.hidden = false;
		cancelBtn.hidden = false;
		wrap.classList.add('is-editing');
		setDirty();
		autosizeCommunityDesc(ta);
		if (document.activeElement !== ta) ta.focus();
	};

	const setDirty = () => {
		wrap.classList.toggle('is-dirty', ta.value !== saved);
	};

	const restore = () => {
		ta.value = saved;
		applyView();
	};

	const persist = async () => {
		if (saving) return false;
		if (ta.value === saved) { applyView(); return true; }
		saving = true;
		saveBtn.disabled = true;
		cancelBtn.disabled = true;
		const ok = await setCommunitySceneDescription(cs, ta.value);
		saving = false;
		saveBtn.disabled = false;
		cancelBtn.disabled = false;
		if (ok) {
			saved = sanitizeDescription(ta.value);
			ta.value = saved;
			applyView();
			return true;
		}
		return false;
	};

	editBtn.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); applyEdit(); });
	saveBtn.addEventListener('mousedown', (e) => e.preventDefault());
	cancelBtn.addEventListener('mousedown', (e) => e.preventDefault());
	saveBtn.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); persist(); });
	cancelBtn.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); restore(); });
	ta.addEventListener('input', () => { if (!editing) applyEdit(); autosizeCommunityDesc(ta); setDirty(); });
	ta.addEventListener('focus', () => { if (!editing && !saving) applyEdit(); });
	ta.addEventListener('keydown', (e) => {
		if (!editing) return;
		if (e.key === 'Escape') {
			e.preventDefault();
			e.stopPropagation();
			restore();
		} else if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
			e.preventDefault();
			persist();
		}
	});

	btnRow.append(editBtn, saveBtn, cancelBtn);
	wrap.append(ta, btnRow);
	queueMicrotask(() => applyView());
}

/** Save a Community scene's genre (PATCH). Same permission as descriptions: anyone can tag or retag. */
async function setCommunitySceneGenre(cs, tagged) {
	if (!cs?.id || !communitySceneOwned(cs)) return false;
	const value = sanitizeGenre(tagged);
	if (value.error) {
		updateStatus(`Genre error: ${value.error}`, 'error');
		return false;
	}
	try {
		const res = await fetch(`/api/community-scenes/${encodeURIComponent(cs.id)}`, {
			method: 'PATCH',
			headers: ownerHeaders(cs.id, { 'Content-Type': 'application/json' }),
			body: JSON.stringify({ genre: value.genre, subGenre: value.subGenre })
		});
		const data = await res.json().catch(() => ({}));
		if (!res.ok) throw new Error(data.error || `Server error ${res.status}`);
		applyGenreToRecord(cs, value);
		const cached = communityScenesCache.find((s) => s.id === cs.id);
		if (cached) applyGenreToRecord(cached, value);
		return true;
	} catch (err) {
		updateStatus(`Genre error: ${err.message}`, 'error');
		return false;
	}
}

function bindCommunityGenre(wrap, cs) {
	const stop = (e) => e.stopPropagation();
	for (const ev of ['click', 'pointerdown', 'mousedown', 'touchstart']) {
		wrap.addEventListener(ev, stop);
	}
	const current = genreForList(cs);
	let saving = false;
	const picker = mountGenrePicker(wrap, {
		idPrefix: `gs-tile-genre-${cs.id || 'x'}`,
		allowUncategorized: true,
		value: current,
		onChange: async (v) => {
			if (saving || v.error) return;
			const prev = genreForList(cs);
			if (prev.genre === v.genre && prev.subGenre === v.subGenre) return;
			saving = true;
			const ok = await setCommunitySceneGenre(cs, v);
			saving = false;
			if (!ok) picker.setValue(prev);
			else {
				fillCommunitySceneList(dchatCommunityList, communityScenesCache);
				renderCommunityGenresList();
			}
		}
	});
}

function communityThumbUrl(cs) {
	if (cs && cs.hasThumbnail && cs.thumbUrl) return cs.thumbUrl;
	if (cs && cs.thumbnail && typeof cs.thumbnail === 'object' && cs.thumbnail.url) return cs.thumbnail.url;
	if (cs && typeof cs.thumbnail === 'string' && (cs.thumbnail.startsWith('data:image/') || cs.thumbnail.startsWith('/'))) return cs.thumbnail;
	return '';
}

function fillCommunityOwnerActions(actions, cs) {
	const owned = communitySceneOwned(cs);
	const exportsOff = cs.allowExport === false;
	if (exportsOff) {
		const badge = document.createElement('span');
		badge.className = 'dchat-noexport-badge';
		badge.textContent = 'No exports';
		badge.title = 'The creator turned off exports: no 3D model download or code copy';
		actions.appendChild(badge);
	}
	if (owned) {
		const updateBtn = document.createElement('button');
		updateBtn.type = 'button';
		updateBtn.className = 'dchat-btn dchat-community-update-btn';
		updateBtn.textContent = 'Update with current scene';
		updateBtn.title = 'Replace this upload with the scene you have open. The share link stays the same.';
		updateBtn.addEventListener('click', () => {
			uploadCurrentSceneToCommunity({
				updateTarget: {
					id: cs.id,
					name: cs.name,
					version: cs.version || 1,
					allowExport: cs.allowExport !== false,
					genre: cs.genre || '',
					subGenre: cs.subGenre || '',
				},
				updateOnly: true,
			});
		});
		actions.appendChild(updateBtn);
		const toggle = document.createElement('button');
		toggle.className = 'dchat-btn secondary';
		toggle.dataset.communityExportToggle = cs.id;
		toggle.textContent = exportsOff ? 'Allow exports' : 'Block exports';
		toggle.title = exportsOff ? 'You uploaded this scene: let others export it' : 'You uploaded this scene: stop others exporting it';
		toggle.addEventListener('click', () => setCommunitySceneAllowExport(cs, exportsOff));
		actions.appendChild(toggle);
		const del = document.createElement('button');
		del.type = 'button';
		del.className = 'dchat-btn secondary dchat-community-delete-btn';
		del.dataset.communityDelete = cs.id;
		del.textContent = 'Delete';
		del.title = 'You uploaded this scene: remove it from Community';
		del.addEventListener('click', () => { deleteCommunityScene(cs); });
		actions.appendChild(del);
	}
	GSMerge.decorateCommunityRow(actions, cs);
}

/** Creator-only: confirm, then DELETE with the owner key or signed-in account. */
async function deleteCommunityScene(cs) {
	if (!cs?.id || !communitySceneOwned(cs)) return false;
	const name = cs.name || 'this scene';
	const ok = await gsConfirm(
		`Delete "${name}" from Community? The share link will stop working.`,
		{ title: 'Delete scene', okLabel: 'Delete', cancelLabel: 'Cancel', danger: true }
	);
	if (!ok) return false;
	try {
		const res = await fetch(`/api/community-scenes/${encodeURIComponent(cs.id)}`, {
			method: 'DELETE',
			credentials: 'include',
			headers: ownerHeaders(cs.id),
		});
		const data = await res.json().catch(() => ({}));
		if (!res.ok) throw new Error(data.error || `Server error ${res.status}`);
		forgetOwnerKey(cs.id);
		communityScenesCache = communityScenesCache.filter((s) => s && s.id !== cs.id);
		if (communityListTotal > 0) communityListTotal -= 1;
		const list = dchatCommunityList;
		if (list && list._gsStore && list._gsStore.detailId === cs.id) list._gsStore.detailId = '';
		const genres = document.getElementById('dchat-community-genres-list');
		if (genres && genres._gsStore && genres._gsStore.detailId === cs.id) genres._gsStore.detailId = '';
		renderCommunitySceneList(communityScenesCache);
		refreshCommunityScenes();
		window.gsAccount?.refresh?.();
		updateStatus(`Deleted "${name}" from Community`, 'connected');
		return true;
	} catch (err) {
		const message = (err && err.message) || 'Could not delete this scene';
		updateStatus(`Delete error: ${message}`, 'error');
		gsAlert(message, { title: 'Could not delete scene' });
		return false;
	}
}

function liveCommunityThumb(cs) {
	if (!cs?.id || activeScene?.communityId !== cs.id) return '';
	const mode = playbackSceneMode(sceneEnv.dim);
	if (mode !== '2d' && mode !== '2.5d') return '';
	const now = Date.now();
	if (cs._liveThumb && cs._liveThumbAt && now - cs._liveThumbAt < 2000) return cs._liveThumb;
	let url = '';
	try { url = captureCommunityThumbnail() || ''; } catch { url = ''; }
	cs._liveThumb = url;
	cs._liveThumbAt = now;
	return url;
}

// Existing 2D uploads often have no preview. Opening one captures the page
// that is actually playing and stores it when the scene has none (or only a
// 3D shot). The uploader's owner key can replace a preview too.
function scheduleCommunityPreviewBackfill(sceneId) {
	if (!sceneId) return;
	const mode = playbackSceneMode(sceneEnv.dim);
	if (mode !== '2d' && mode !== '2.5d') return;
	let tries = 0;
	const run = () => {
		tries += 1;
		if (activeScene?.communityId !== sceneId) return;
		let thumb = '';
		try { thumb = captureCommunityThumbnail() || ''; } catch { thumb = ''; }
		if (!thumb) {
			if (tries < 3) setTimeout(run, 700);
			return;
		}
		fetch(`/api/community/${encodeURIComponent(sceneId)}/thumbnail`, {
			method: 'PUT',
			headers: ownerHeaders(sceneId, { 'Content-Type': 'application/json' }),
			body: JSON.stringify({ thumbnail: thumb }),
		}).then(async (res) => {
			const data = await res.json().catch(() => ({}));
			if (res.ok && data.ok) refreshCommunityScenes();
		}).catch(() => {});
	};
	setTimeout(run, 700);
}

function fillCommunitySceneList(container, scenes, { emptyText } = {}) {
	renderCommunityPager(container, scenes, {
		emptyText,
		thumbUrl: communityThumbUrl,
		isActive: (cs) => {
			const key = communitySceneKeyFrom(cs);
			return !!(key && activeScene?.communityKey === key);
		},
		isOwner: (cs) => communitySceneOwned(cs),
		onPlay: (cs) => { loadCommunityScene(cs).catch(() => {}); },
		onShare: (cs) => showShareModal(sharePayloadFromMeta(cs)),
		onRename: (cs) => showRenameModal(cs),
		bindDescription: bindCommunityDescription,
		bindGenre: bindCommunityGenre,
		onGenre: async (cs, tagged) => {
			const ok = await setCommunitySceneGenre(cs, tagged);
			if (ok) renderCommunitySceneList(communityScenesCache);
			return ok;
		},
		appendDates: (parent, cs) => appendCommunityDatesEl(parent, cs, { versioned: true }),
		fillActions: fillCommunityOwnerActions,
		ownerHeaders,
		liveThumb: liveCommunityThumb,
		totalCount: container && container.id === 'dchat-community-genres-list'
			? scenes.length
			: (communityListTotal || scenes.length),
		serverPaged: !(container && container.id === 'dchat-community-genres-list'),
		page: communityListPage,
		totalPages: communityListPages,
		onPage: (page) => requestCommunityPage(page),
		onQuery: () => refreshCommunityScenes({ resetPage: true }),
	});
}

function renderCommunityGenresFilters() {
	const host = document.getElementById('dchat-community-genres-filters');
	if (!host) return;
	host.innerHTML = '';
	const top = document.createElement('div');
	top.className = 'gs-genre-filter-row';
	top.setAttribute('role', 'group');
	top.setAttribute('aria-label', 'Genre');
	const addBtn = (row, label, active, onClick) => {
		const b = document.createElement('button');
		b.type = 'button';
		b.className = 'gs-genre-filter-btn' + (active ? ' active' : '');
		b.textContent = label;
		if (active) b.setAttribute('aria-pressed', 'true');
		b.addEventListener('click', onClick);
		row.appendChild(b);
		return b;
	};
	addBtn(top, ALL_GENRES_LABEL, communityGenreFilter.mode === 'all', () => {
		communityGenreFilter = { mode: 'all' };
		renderCommunityGenresFilters();
		renderCommunityGenresList();
	});
	for (const g of COMMUNITY_GENRES) {
		addBtn(top, g.label, communityGenreFilter.mode === 'genre' && communityGenreFilter.genre === g.id, () => {
			communityGenreFilter = { mode: 'genre', genre: g.id, subGenre: '' };
			renderCommunityGenresFilters();
			renderCommunityGenresList();
		});
	}
	addBtn(top, UNCATEGORIZED_LABEL, communityGenreFilter.mode === 'uncategorized', () => {
		communityGenreFilter = { mode: 'uncategorized' };
		renderCommunityGenresFilters();
		renderCommunityGenresList();
	});
	host.appendChild(top);
	if (communityGenreFilter.mode === 'genre') {
		const g = COMMUNITY_GENRES.find((x) => x.id === communityGenreFilter.genre);
		if (g) {
			const sub = document.createElement('div');
			sub.className = 'gs-genre-filter-row';
			sub.setAttribute('role', 'group');
			sub.setAttribute('aria-label', 'Sub-genre');
			addBtn(sub, ALL_GENRES_LABEL, !communityGenreFilter.subGenre, () => {
				communityGenreFilter = { mode: 'genre', genre: g.id, subGenre: '' };
				renderCommunityGenresFilters();
				renderCommunityGenresList();
			});
			for (const s of g.subGenres) {
				addBtn(sub, s.label, communityGenreFilter.subGenre === s.id, () => {
					communityGenreFilter = { mode: 'genre', genre: g.id, subGenre: s.id };
					renderCommunityGenresFilters();
					renderCommunityGenresList();
				});
			}
			host.appendChild(sub);
		}
	}
}

function renderCommunityGenresList() {
	const list = document.getElementById('dchat-community-genres-list');
	const filtered = communityScenesCache.filter((s) => sceneMatchesGenreFilter(s, communityGenreFilter));
	const empty = communityGenreFilter.mode === 'all'
		? 'No community scenes yet. Be the first to upload one!'
		: 'No scenes in this genre yet.';
	fillCommunitySceneList(list, filtered, { emptyText: empty });
}

function renderCommunitySceneList(scenes) {
	communityScenesCache = scenes;
	if (scenePanelSubTab === 'community') renderDomSceneList();
	fillCommunitySceneList(dchatCommunityList, scenes);
}

// Identity of a Community scene: server id, else the blob url for legacy
// records that have no id. Marks the Community row of the active scene and
// lets spam-clicks on one row share a single fetch.
function communitySceneKeyFrom(cs) {
	if (!cs) return null;
	const id = cs.id || cs.communityId;
	if (id) return `id:${id}`;
	if (cs.url) return `url:${cs.url}`;
	return null;
}

/** Desktop Community header controls as HTML buttons (not SVG).
 *  SVG mounts use width:100% + meet and grow with panel width/DPI, which
 *  can crush #dchat-community-list to ~0 height on wide desktops. XR still
 *  draws COMMUNITY_BUTTONS via the canvas menuSystem path. */
function mountHtmlActionButtons(container, specs, { accentVariants = ['accent', 'active'] } = {}) {
	if (!container) return;
	container.innerHTML = '';
	for (const spec of specs) {
		const btn = document.createElement('button');
		btn.type = 'button';
		btn.className = 'dchat-btn';
		const v = spec.variant || '';
		if (accentVariants.includes(v)) btn.classList.add('accent');
		else if (v === 'secondary' || v === 'inactiveToggle') btn.classList.add('secondary');
		btn.textContent = spec.label;
		btn.dataset.action = spec.action;
		btn.addEventListener('click', () => handleMenuAction(spec.action));
		container.appendChild(btn);
	}
}

function renderCommunityDesktopButtons() {
	mountHtmlActionButtons(dchatCommunityButtonsMount, COMMUNITY_BUTTONS);
}

function enqueueCommunityApply(fn) {
	const apply = communityApplyChain.then(fn, fn);
	communityApplyChain = apply.then(() => {}, () => {});
	return apply;
}

// What shareCurrentScene needs to tell "unchanged since it was loaded".
function communitySceneFields(data, key) {
	const communityAllowExport = data.allowExport !== false;
	return {
		communityAllowExport,
		// Locked for everyone but the creator (isOwner: the server checked our owner key).
		exportLocked: !communityAllowExport && !data.isOwner,
		communityKey: key,
		communityId: data.id || (key.startsWith('id:') ? key.slice(3) : null),
		ownerId: data.ownerId || data.ownerUserId || '',
		ownerUserId: data.ownerUserId || data.ownerId || '',
		ownerName: data.ownerName || '',
		authorName: data.authorName || '',
		communityVersion: uploadVersionOf(data),
		communityGenre: data.genre || '',
		communitySubGenre: data.subGenre || '',
		communityHdri: environmentHdriSignature(data.environmentHdri),
		communityEnv: sceneEnvironmentSignature(data.environment),
		communitySig: JSON.stringify(data.codeBlocks),
		communityOrigin: JSON.stringify(isIdentityOriginRotation(data.originRotation) ? null : normalizeOriginRotation(data.originRotation)),
		communityTwinSticks: typeof data.showOnScreenJoysticks === 'boolean' ? data.showOnScreenJoysticks : twinSticksEnabled,
		communityView: sceneViewSignature(rememberedSceneView(data)),
		...(data.editorUrl ? { editorUrl: data.editorUrl } : {}),
		...(data.viewUrl ? { viewUrl: data.viewUrl } : {})
	};
}

function finishCommunityLoadUi() {
	notifyCodeEditorExternalChange();
	if (dchatCommunityList && communityScenesCache.length) renderCommunitySceneList(communityScenesCache);
	else renderDomSceneList();
}

/** Load a Community scene as the active scene (replacing the current one).
 *  The newest click wins: an older fetch that lands later is dropped, as is
 *  one that lands after any other scene was loaded. */
function loadCommunityScene(cs) {
	const name = (cs && cs.name) || 'Community scene';
	const key = communitySceneKeyFrom(cs);
	if (!key) {
		const err = new Error('Community scene has no id');
		updateStatus(`Load error: ${err.message}`, 'error');
		return Promise.reject(err);
	}

	const inflight = communityLoadInflight.get(key);
	// Reuse only a still-current fetch. A superseded one resolves to null and
	// must not swallow a newer click on the same scene.
	if (inflight && inflight.ticket === communityLoadTicket) {
		updateStatus(`Loading "${name}"...`, 'connecting');
		return inflight.promise;
	}

	const ticket = ++communityLoadTicket;
	updateStatus(`Loading "${name}"...`, 'connecting');
	const fetchUrl = cs.id ? `/api/community-scenes/${encodeURIComponent(cs.id)}` : cs.url;

	const promise = fetch(fetchUrl, cs.id ? { headers: ownerHeaders(cs.id) } : undefined)
		.then(async res => {
			if (!res.ok) {
				const body = await res.json().catch(() => ({}));
				const err = new Error(body.error || 'Failed to fetch community scene');
				err.status = res.status;
				err.exportsDisabled = !!body.exportsDisabled;
				throw err;
			}
			return res.json();
		})
		.then(data => enqueueCommunityApply(async () => {
			if (!data || !Array.isArray(data.codeBlocks)) {
				throw new Error('Invalid scene data: missing codeBlocks');
			}
			if (ticket !== communityLoadTicket) return null;
			// Prefer the id we asked for so list rows and the fetched record match.
			const resolvedKey = communitySceneKeyFrom({ id: cs.id || data.id, url: cs.url || data.url }) || key;
			const loaded = await loadSceneData(data, data.name || name, { key: resolvedKey, source: 'community', extra: communitySceneFields(data, resolvedKey) });
			finishCommunityLoadUi();
			scheduleCommunityPreviewBackfill(cs.id || data.id);
			return reportSceneLoaded(loaded);
		}))
		.catch(err => {
			updateStatus(`Load error: ${err.message}`, 'error');
			throw err;
		})
		.finally(() => {
			const cur = communityLoadInflight.get(key);
			if (cur && cur.promise === promise) communityLoadInflight.delete(key);
		});

	communityLoadInflight.set(key, { promise, ticket });
	return promise;
}

async function loadCommunitySceneById(sceneId, { activate = true } = {}) {
	if (!activate) {
		const res = await fetch(`/api/community-scenes/${encodeURIComponent(sceneId)}`);
		const data = await res.json();
		if (!res.ok) throw new Error(data.error || 'Scene not found');
		return data;
	}
	const sc = await loadCommunityScene({ id: sceneId, name: 'Shared Scene' });
	if (!sc) throw new Error('Scene not found');
	return sc;
}

async function renameCommunityScene() {
	const cs = pendingRename;
	const kind = pendingRenameKind;
	const name = (document.getElementById('rename-name')?.value || '').trim();
	if (!cs || !cs.id) {
		hideRenameModal();
		return;
	}
	if (kind !== 'theme' && !communitySceneOwned(cs)) {
		hideRenameModal();
		updateStatus('Only the scene\'s creator can rename it', 'error');
		return;
	}
	if (!name) {
		updateStatus('Name cannot be empty', 'error');
		return;
	}
	hideRenameModal();
	try {
		if (kind === 'theme') {
			const res = await fetch(`/api/community-themes/${encodeURIComponent(cs.id)}`, {
				method: 'PATCH',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ name })
			});
			const data = await res.json();
			if (!res.ok) throw new Error(data.error || `Server error ${res.status}`);
			updateStatus(`Renamed theme to "${data.theme?.name || name}"`, 'connected');
			refreshCommunityThemes();
			return;
		}
		const res = await fetch(`/api/community-scenes/${encodeURIComponent(cs.id)}`, {
			method: 'PATCH',
			credentials: 'include',
			headers: ownerHeaders(cs.id, { 'Content-Type': 'application/json' }),
			body: JSON.stringify({ name })
		});
		const data = await res.json();
		if (!res.ok) throw new Error(data.error || `Server error ${res.status}`);
		updateStatus(`Renamed to "${data.scene?.name || name}"`, 'connected');
		refreshCommunityScenes();
	} catch (err) {
		updateStatus(`Rename error: ${err.message}`, 'error');
	}
}


// --- Community themes (editor chrome) + theme restyle chat ---

// Single default. First load and Reset Default both call applyTheme(DEFAULT_THEME).
// The #desktop-chat custom properties in index.html mirror these so the first
// paint matches; do not give the stylesheet a second palette.
const DEFAULT_THEME = {
	name: 'Default',
	cssVars: {
		'--dchat-bg': 'rgba(22, 22, 32, 0.85)',
		'--dchat-border': '#ffffff',
		'--dchat-text': '#ffffff',
		'--dchat-text-muted': 'rgba(255, 255, 255, 0.55)',
		'--dchat-header-bg': 'rgba(22, 22, 32, 0.85)',
		'--dchat-tabs-bg': 'rgba(22, 22, 32, 0.85)',
		'--dchat-tab-color': 'rgba(255, 255, 255, 0.5)',
		'--dchat-tab-active-bg': '#4f46e5',
		'--dchat-tab-active-color': '#ffffff',
		'--dchat-input-bg': 'rgba(255, 255, 255, 0.1)',
		'--dchat-accent': '#6d28d9',
		'--dchat-accent-2': '#4f46e5',
		'--dchat-radius': '18px',
		'--dchat-font': '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif'
	},
	customCSS: ''
};

// First-load stylesheet before it was unified with DEFAULT_THEME. A remembered
// theme that is exactly one of these (desktop, or the old solid phone panel)
// is migrated to DEFAULT_THEME. A theme that changes any other value is kept.
const LEGACY_DEFAULT_THEMES = [
	{
		'--dchat-bg': 'rgba(22, 22, 32, 0.85)',
		'--dchat-border': '#ffffff',
		'--dchat-text': '#ffffff',
		'--dchat-text-muted': 'rgba(255, 255, 255, 0.72)',
		'--dchat-header-bg': 'rgba(22, 22, 32, 0.85)',
		'--dchat-tabs-bg': 'rgba(22, 22, 32, 0.85)',
		'--dchat-tab-color': 'rgba(255, 255, 255, 0.86)',
		'--dchat-tab-active-bg': '#4f46e5',
		'--dchat-tab-active-color': '#ffffff',
		'--dchat-input-bg': 'rgba(255, 255, 255, 0.1)',
		'--dchat-accent': '#6d28d9',
		'--dchat-accent-2': '#4f46e5',
		'--dchat-radius': '18px',
		'--dchat-font': '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif'
	},
	{
		'--dchat-bg': '#161620',
		'--dchat-border': '#ffffff',
		'--dchat-text': '#ffffff',
		'--dchat-text-muted': 'rgba(255, 255, 255, 0.72)',
		'--dchat-header-bg': '#161620',
		'--dchat-tabs-bg': '#161620',
		'--dchat-tab-color': 'rgba(255, 255, 255, 0.86)',
		'--dchat-tab-active-bg': '#4f46e5',
		'--dchat-tab-active-color': '#ffffff',
		'--dchat-input-bg': 'rgba(255, 255, 255, 0.1)',
		'--dchat-accent': '#6d28d9',
		'--dchat-accent-2': '#4f46e5',
		'--dchat-radius': '18px',
		'--dchat-font': '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif'
	}
];

function normalizeThemeToken(value) {
	const raw = String(value || '').trim().toLowerCase().replace(/\s+/g, '');
	const hex = raw.match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/);
	if (hex) {
		let h = hex[1];
		if (h.length === 3) h = h.split('').map((c) => c + c).join('');
		const r = parseInt(h.slice(0, 2), 16);
		const g = parseInt(h.slice(2, 4), 16);
		const b = parseInt(h.slice(4, 6), 16);
		return `rgba(${r},${g},${b},1)`;
	}
	const rgb = raw.match(/^rgba?\(([^)]+)\)$/);
	if (rgb) {
		const parts = rgb[1].split(',');
		const channels = parts.slice(0, 3).map((p) => Math.round(Number(p)));
		if (channels.some((n) => !Number.isFinite(n))) return raw;
		let a = parts.length > 3 ? Number(parts[3]) : 1;
		if (!Number.isFinite(a)) a = 1;
		a = Math.round(a * 1000) / 1000;
		return `rgba(${channels[0]},${channels[1]},${channels[2]},${a})`;
	}
	return raw.replace(/["']/g, '');
}

function themeVarsMatch(stored, reference) {
	if (!stored || typeof stored !== 'object') return false;
	const keys = Object.keys(reference);
	const extra = Object.keys(stored).filter((k) => !keys.includes(k) && String(stored[k] || '').trim());
	if (extra.length) return false;
	return keys.every((k) => normalizeThemeToken(stored[k]) === normalizeThemeToken(reference[k]));
}

function isLegacyDefaultTheme(theme) {
	if (!theme || !theme.cssVars || String(theme.customCSS || '').trim()) return false;
	return LEGACY_DEFAULT_THEMES.some((vars) => themeVarsMatch(theme.cssVars, vars));
}

function getThemeStyleEl() {
	let el = document.getElementById('dchat-theme-style');
	if (!el) {
		el = document.createElement('style');
		el.id = 'dchat-theme-style';
		document.head.appendChild(el);
	}
	return el;
}

function applyTheme(theme, { announce = false } = {}) {
	if (!desktopChat || !theme || !theme.cssVars) return;
	const vars = theme.cssVars;
	// Clear previous custom vars by resetting known keys to defaults first
	for (const k of Object.keys(DEFAULT_THEME.cssVars)) {
		desktopChat.style.removeProperty(k);
	}
	for (const [k, v] of Object.entries(vars)) {
		if (typeof k === 'string' && k.startsWith('--') && typeof v === 'string') {
			desktopChat.style.setProperty(k, v);
		}
	}
	const styleEl = getThemeStyleEl();
	const custom = typeof theme.customCSS === 'string' ? theme.customCSS : '';
	// Soft-scope: only keep rules that mention #desktop-chat, or wrap bare rules.
	styleEl.textContent = custom ? custom : '';
	currentTheme = {
		name: theme.name || 'Custom',
		cssVars: { ...vars },
		customCSS: custom
	};
	cacheLastTheme(currentTheme);
	if (announce) updateStatus(`Theme: ${currentTheme.name}`, 'connected');
	agentLink?.noteSceneChanged?.();
}

const THEME_CACHE_KEY = 'carljr-theme';
// This preference always persists. Absent or anything other than '1' means off.
const THEME_REMEMBER_KEY = 'carljr-theme-remember';

function loadRememberTheme() {
	try {
		return localStorage.getItem(THEME_REMEMBER_KEY) === '1';
	} catch { /* ignore */ }
	return false;
}

let rememberTheme = loadRememberTheme();

function syncRememberThemeCheckboxes() {
	if (dchatThemeRemember) dchatThemeRemember.checked = rememberTheme;
	if (dchatThemeRememberCommunity) dchatThemeRememberCommunity.checked = rememberTheme;
}

function setRememberTheme(on) {
	rememberTheme = !!on;
	try {
		localStorage.setItem(THEME_REMEMBER_KEY, rememberTheme ? '1' : '0');
	} catch { /* ignore quota */ }
	syncRememberThemeCheckboxes();
	cacheLastTheme(currentTheme || DEFAULT_THEME);
	renderDomChat();
	if (scenePanelSubTab === 'community' && communitySection === 'themes') renderDomSceneList();
}

function cacheLastTheme(theme) {
	try {
		// Remember-theme is opt-in. While it is off, drop any previously saved theme
		// so a later visit cannot restore it and live edits are not written.
		if (!rememberTheme) {
			localStorage.removeItem(THEME_CACHE_KEY);
			return;
		}
		if (!theme || !theme.cssVars) return;
		localStorage.setItem(THEME_CACHE_KEY, JSON.stringify({
			name: theme.name || 'Custom',
			cssVars: { ...theme.cssVars },
			customCSS: typeof theme.customCSS === 'string' ? theme.customCSS : ''
		}));
	} catch { /* ignore quota */ }
}

function loadCachedTheme() {
	try {
		const raw = localStorage.getItem(THEME_CACHE_KEY);
		if (!raw) return null;
		const parsed = JSON.parse(raw);
		if (parsed && parsed.cssVars && typeof parsed.cssVars === 'object') {
			if (isLegacyDefaultTheme(parsed)) return null;
			return parsed;
		}
	} catch { /* ignore */ }
	return null;
}

function snapshotCurrentTheme(name) {
	const cssVars = {};
	const cs = desktopChat ? getComputedStyle(desktopChat) : null;
	for (const k of Object.keys(DEFAULT_THEME.cssVars)) {
		let v = desktopChat?.style?.getPropertyValue(k)?.trim();
		if (!v && cs) v = cs.getPropertyValue(k)?.trim();
		if (!v) v = DEFAULT_THEME.cssVars[k];
		cssVars[k] = v;
	}
	// Also pick up any extra --dchat-* set inline
	if (desktopChat?.style) {
		for (let i = 0; i < desktopChat.style.length; i++) {
			const prop = desktopChat.style.item(i);
			if (prop.startsWith('--') && !(prop in cssVars)) {
				cssVars[prop] = desktopChat.style.getPropertyValue(prop).trim();
			}
		}
	}
	const styleEl = document.getElementById('dchat-theme-style');
	return {
		name: name || currentTheme?.name || 'My Theme',
		cssVars,
		customCSS: styleEl?.textContent || currentTheme?.customCSS || ''
	};
}

function parseThemeJsonBlocks(text) {
	const themes = [];
	const displayText = String(text || '').replace(/```theme-json\n([\s\S]*?)```/g, (match, body) => {
		try {
			const obj = JSON.parse(body.trim());
			if (obj && obj.cssVars && typeof obj.cssVars === 'object') {
				themes.push({
					name: obj.name || 'AI Theme',
					cssVars: obj.cssVars,
					customCSS: typeof obj.customCSS === 'string' ? obj.customCSS : ''
				});
				return `[Applied theme "${obj.name || 'AI Theme'}"]`;
			}
		} catch { /* ignore bad JSON */ }
		return '[Invalid theme-json block]';
	});
	// Also accept ```theme-css fences as customCSS-only overlays
	const withCss = displayText.replace(/```theme-css\n([\s\S]*?)```/g, (match, body) => {
		themes.push({
			name: currentTheme?.name || 'Custom CSS',
			cssVars: { ...(currentTheme?.cssVars || DEFAULT_THEME.cssVars) },
			customCSS: body.trim()
		});
		return '[Applied theme CSS]';
	});
	return { displayText: withCss.trim(), themes };
}

function setCommunitySection(section) {
	communitySection = section === 'themes' ? 'themes' : section === 'genres' ? 'genres' : 'scenes';
	document.querySelectorAll('#dchat-community-subtabs .dchat-subtab').forEach(btn => {
		btn.classList.toggle('active', btn.dataset.communitySection === communitySection);
	});
	const scenesSec = document.getElementById('dchat-community-section-scenes');
	const genresSec = document.getElementById('dchat-community-section-genres');
	const themesSec = document.getElementById('dchat-community-section-themes');
	if (scenesSec) scenesSec.classList.toggle('active', communitySection === 'scenes');
	if (genresSec) genresSec.classList.toggle('active', communitySection === 'genres');
	if (themesSec) themesSec.classList.toggle('active', communitySection === 'themes');
	if (communitySection === 'themes') refreshCommunityThemes();
	else refreshCommunityScenes();
}

function setChatSection(section) {
	chatSection = section === 'theme' || section === 'prompt' || section === 'mcp' ? section : 'scene';
	document.querySelectorAll('#dchat-chat-subtabs .dchat-subtab').forEach(btn => {
		btn.classList.toggle('active', btn.dataset.chatSection === chatSection);
	});
	const sceneSec = document.getElementById('dchat-chat-section-scene');
	const themeSec = document.getElementById('dchat-chat-section-theme');
	if (sceneSec) sceneSec.classList.toggle('active', chatSection === 'scene');
	if (themeSec) themeSec.classList.toggle('active', chatSection === 'theme');
	const promptSec = document.getElementById('dchat-chat-section-prompt');
	if (promptSec) promptSec.classList.toggle('active', chatSection === 'prompt');
	const mcpSec = document.getElementById('dchat-chat-section-mcp');
	if (mcpSec) mcpSec.classList.toggle('active', chatSection === 'mcp');
	renderDomChat();
}

async function uploadCurrentThemeToCommunity() {
	if (displayOnlyMode) return;
	const name = await gsPrompt('Theme name?', currentTheme?.name || 'My Theme', { title: 'Upload theme', okLabel: 'Upload' });
	if (name == null) return;
	const theme = snapshotCurrentTheme(name.trim() || 'My Theme');
	updateStatus('Uploading theme...', 'connecting');
	try {
		const res = await fetch('/api/community-themes', {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify(theme)
		});
		const { ok, status, data } = await readCommunityUploadResponse(res);
		if (!ok || data.error) {
			await presentCommunityUploadFailure(describeCommunityUploadFailure({ status, data, subject: 'theme' }));
			return;
		}
		currentTheme = theme;
		cacheLastTheme(theme);
		updateStatus(`Uploaded theme "${data.theme?.name || theme.name}"`, 'connected');
		refreshCommunityThemes();
	} catch (err) {
		await presentCommunityUploadFailure(describeCommunityUploadFailure({ error: err, subject: 'theme' }));
	}
}

function refreshCommunityThemes() {
	const xrThemes = scenePanelSubTab === 'community' && communitySection === 'themes';
	if (!dchatThemesList && !xrThemes) return;
	if (dchatThemesList) dchatThemesList.innerHTML = '<div class="dchat-scene-empty">Loading...</div>';
	fetch('/api/community-themes')
		.then(res => res.json().then(data => ({ ok: res.ok, data })))
		.then(({ ok, data }) => {
			if (!ok || data.error) throw new Error(data.error || 'Failed to list themes');
			renderCommunityThemeList(data.themes || []);
		})
		.catch(err => {
			communityThemesCache = [];
			if (xrThemes) renderDomSceneList();
			if (!dchatThemesList) return;
			dchatThemesList.innerHTML = '';
			const empty = document.createElement('div');
			empty.className = 'dchat-scene-empty';
			empty.textContent = err.message;
			dchatThemesList.appendChild(empty);
		});
}

function renderCommunityThemeList(themes) {
	communityThemesCache = themes;
	if (scenePanelSubTab === 'community' && communitySection === 'themes') renderDomSceneList();
	if (!dchatThemesList) return;
	dchatThemesList.innerHTML = '';
	if (themes.length === 0) {
		const empty = document.createElement('div');
		empty.className = 'dchat-scene-empty';
		empty.textContent = 'No community themes yet. Restyle via chat, then upload!';
		dchatThemesList.appendChild(empty);
		return;
	}
	for (const th of themes) {
		const item = document.createElement('div');
		item.className = 'dchat-scene-item';

		const info = document.createElement('div');
		info.className = 'dchat-scene-info';

		const name = document.createElement('div');
		name.className = 'dchat-scene-name';
		name.textContent = th.name;
		name.title = th.name + (th.id ? ` (${th.id})` : '');
		info.appendChild(name);
		appendCommunityDatesEl(info, th);

		const actions = document.createElement('div');
		actions.className = 'dchat-scene-actions';

		const apply = document.createElement('button');
		apply.className = 'dchat-btn accent';
		apply.textContent = 'Apply';
		apply.addEventListener('click', () => applyCommunityTheme(th));

		const rename = document.createElement('button');
		rename.className = 'dchat-btn';
		rename.textContent = 'Rename';
		rename.addEventListener('click', () => showRenameModal(th, 'theme'));

		actions.append(apply, rename);
		item.append(info, actions);
		dchatThemesList.appendChild(item);
	}
}

function applyCommunityTheme(th) {
	updateStatus(`Loading theme "${th.name}"...`, 'connecting');
	const fetchUrl = th.id ? `/api/community-themes/${encodeURIComponent(th.id)}` : th.url;
	fetch(fetchUrl)
		.then(res => {
			if (!res.ok) throw new Error('Failed to fetch theme');
			return res.json();
		})
		.then(data => {
			applyTheme(data, { announce: true });
		})
		.catch(err => {
			updateStatus(`Theme load error: ${err.message}`, 'error');
		});
}

function appendThemeChatBubble(role, content, attachments) {
	if (!dchatThemeChatMessages) return;
	const div = document.createElement('div');
	div.className = `dchat-theme-msg ${role}`;
	const text = document.createElement('div');
	text.className = 'dchat-msg-text';
	text.textContent = content;
	div.appendChild(text);
	if (attachments && attachments.length) {
		const strip = document.createElement('div');
		strip.className = 'dchat-attach-strip';
		for (const att of attachments) strip.appendChild(renderAttachmentThumb(att, { removable: false }));
		div.appendChild(strip);
	}
	dchatThemeChatMessages.appendChild(div);
	dchatThemeChatMessages.scrollTop = dchatThemeChatMessages.scrollHeight;
	return div;
}

function applyThemeReply(raw, { alreadyStored = false } = {}) {
	const text = typeof raw === 'string' ? raw : String(raw ?? '');
	if (!alreadyStored) themeChatMessages.push({ role: 'assistant', content: text });
	const { displayText, themes } = parseThemeJsonBlocks(text);
	clearThemePending();
	appendThemeChatBubble('assistant', displayText || '(theme applied)');
	if (themes.length > 0) applyTheme(themes[themes.length - 1], { announce: true });
}

function pumpThemeSendQueue() {
	if (themeChatLoading || displayOnlyMode || themeSendQueue.length === 0) return;
	const next = themeSendQueue.shift();
	void sendThemeChat(next);
}

async function sendThemeChat(queued) {
	if (displayOnlyMode) return;
	let text;
	let themeAtts;
	let bubbleShown = false;
	if (queued) {
		text = queued.text || '';
		themeAtts = queued.attachments || [];
		bubbleShown = true;
	} else {
		text = (dchatThemeChatInput?.value || '').trim();
		if (!text && pendingThemeAttachments.length === 0) return;
		themeAtts = pendingThemeAttachments;
		pendingThemeAttachments = [];
		renderThemeAttachmentChips();
		if (dchatThemeChatInput) dchatThemeChatInput.value = '';
		syncXrKeyboardProxyFromTarget();
		// Voice and Enter call this directly while the first theme reply is still in flight.
		if (themeChatLoading) {
			appendThemeChatBubble('user', text || '(attached files)', themeAtts);
			themeSendQueue.push({ text, attachments: themeAtts });
			return;
		}
	}
	let userContent = text;
	for (const att of themeAtts) userContent += contextTextForAttachment(att);
	themeChatMessages.push({ role: 'user', content: userContent || '(attached files)' });
	if (!bubbleShown) appendThemeChatBubble('user', text || '(attached files)', themeAtts);
	themeChatLoading = true;
	const useAgent = themeAnswersWithAgent();
	appendThemeChatBubble('system', useAgent
		? `Waiting for ${sceneAgent()?.connectedName() || 'the external agent'}…`
		: thinkingStatusText());
	dchatThemeChatMessages?.lastChild?.classList.add('gs-theme-pending');
	renderDomChat();
	let themeRaw = '';
	let themeBubble = null;
	let themeTextEl = null;
	try {
		if (useAgent) {
			if (!sceneAgent()?.isPaired()) throw new Error('No external agent is connected. Pair one above, then send again.');
			let reply;
			try {
				reply = await sceneAgent().waitForAssistant('user', userContent || '(attached files)', themeAgentWaitMs(), { channel: 'theme' });
			} catch (err) {
				if (/did not reply in time/i.test(err.message || '')) {
					const who = sceneAgent()?.connectedName() || 'The external agent';
					throw new Error(`${who} did not reply within ${themeAgentWaitLabel()}. The theme was not changed.`);
				}
				throw err;
			}
			applyThemeReply(reply);
			return;
		}
		sceneAgent()?.mirror('user', userContent || '(attached files)', { channel: 'theme' });
		themeAbort = new AbortController();
		syncThemeSendButton();
		let appliedThemes = 0;
		const applyArrivedThemes = (text) => {
			const themes = closedThemeBlocks(text);
			while (appliedThemes < themes.length) {
				const theme = themes[appliedThemes++];
				if (theme.cssOnly) {
					applyTheme({
						name: currentTheme?.name || 'Custom CSS',
						cssVars: { ...(currentTheme?.cssVars || DEFAULT_THEME.cssVars) },
						customCSS: theme.customCSS
					}, { announce: true });
				} else applyTheme(theme, { announce: true });
			}
		};
		const themeMessages = themeChatMessages.map(m => ({ role: m.role, content: m.content }));
		const events = selectedBackend === 'ollama'
			? iterateOllamaChat(cachedPrompts?.themePrompt || '', themeMessages, selectedOllamaModel, 4096, [], themeAbort.signal)
			: iterateNormalizedSse(await fetch('/api/theme-chat', {
				method: 'POST',
				signal: themeAbort.signal,
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ messages: themeMessages, backend: selectedBackend, stream: true })
			}), themeAbort.signal);
		for await (const event of events) {
			if (event.type === 'error') throw new Error(event.message || 'Theme chat failed.');
			if (event.type !== 'delta' || !event.text) continue;
			if (!themeBubble) {
				clearThemePending();
				themeBubble = appendThemeChatBubble('assistant', '');
				themeBubble?.classList.add('streaming');
				themeTextEl = themeBubble?.querySelector('.dchat-msg-text') || null;
			}
			themeRaw += event.text;
			if (themeTextEl) themeTextEl.textContent = themeRaw;
			applyArrivedThemes(themeRaw);
			if (dchatThemeChatMessages) dchatThemeChatMessages.scrollTop = dchatThemeChatMessages.scrollHeight;
		}
		const stored = themeRaw || 'No response';
		const { displayText } = parseThemeJsonBlocks(stored);
		if (!themeBubble) {
			clearThemePending();
			themeBubble = appendThemeChatBubble('assistant', displayText || '(theme applied)');
		} else {
			themeBubble.classList.remove('streaming');
			if (themeTextEl) themeTextEl.textContent = displayText || '(theme applied)';
		}
		themeChatMessages.push({ role: 'assistant', content: stored });
		sceneAgent()?.mirror('assistant', stored, { channel: 'theme' });
	} catch (err) {
		if (isAbortError(err) || themeAbort?.signal.aborted) {
			clearThemePending();
			if (themeBubble) themeBubble.classList.remove('streaming');
			if (themeRaw) {
				if (themeTextEl) themeTextEl.textContent = themeRaw;
				themeChatMessages.push({ role: 'assistant', content: themeRaw });
			}
			updateStatus('Stopped', '');
			return;
		}
		clearThemePending();
		appendThemeChatBubble('system', `Error: ${err.message}`);
		updateStatus(`Theme chat error: ${err.message}`, 'error');
	} finally {
		themeAbort = null;
		themeChatLoading = false;
		syncThemeSendButton();
		renderDomChat();
		pumpThemeSendQueue();
	}
}

async function bootSharedScene() {
	const route = parseShareRoute();
	if (route.displayOnly || window.__GS_OFFLINE__) applyDisplayOnlyMode();

	try {
		await new Promise((resolve) => {
			// Kick a refresh without blocking forever if Blob isn't configured.
			const p = fetch('/api/community-scenes?page=1&limit=10&order=newest')
				.then(res => res.json().then(data => ({ ok: res.ok, data })))
				.then(({ ok, data }) => {
					if (ok && !data.error) applyCommunityPage(data);
				})
				.catch(() => {})
				.finally(resolve);
			return p;
		});
	} catch {
		// ignore
	}

	if (!route.sceneId) return;

	try {
		updateStatus('Loading scene...', 'connecting');
		const sc = await loadCommunitySceneById(route.sceneId, { activate: true });
		document.title = sc.name ? `${sc.name} — GS For Anything` : 'GS For Anything';
		if (editorLink) editorLink.href = sc.editorUrl || `/e/${route.sceneId}`;
		updateStatus(route.displayOnly ? '' : `Loaded "${sc.name}"`, route.displayOnly ? '' : 'connected');
	} catch (err) {
		updateStatus(`Load error: ${err.message}`, 'error');
	}
}


// The Scenes tab's current-scene card: thumbnail, name and how many blocks
// it has (its own code + what chat added). There is only ever one scene.
function importedModelsForList() {
	try { window.gsModelImport?.reconcile?.(); } catch { /* import not ready */ }
	const list = (typeof window.gsImportModel?.list === 'function') ? window.gsImportModel.list() : [];
	return list.filter((h) => h && h.id && h.inScene !== false);
}

function renderImportedModels(host, models) {
	const wrap = document.createElement('div');
	wrap.id = 'dchat-imported-models';
	const label = document.createElement('div');
	label.className = 'dchat-section-label';
	label.textContent = 'Imported models';
	wrap.appendChild(label);
	for (const h of models) {
		const row = document.createElement('div');
		row.className = 'dchat-imported-row';
		row.dataset.modelId = h.id;
		const meta = document.createElement('div');
		meta.className = 'dchat-imported-meta';
		const name = document.createElement('div');
		name.className = 'dchat-scene-name';
		name.textContent = h.name || 'Model';
		name.title = name.textContent;
		const sub = document.createElement('div');
		sub.className = 'dchat-scene-dates';
		sub.textContent = h.format || 'model';
		meta.append(name, sub);
		const btn = document.createElement('button');
		btn.type = 'button';
		btn.className = 'dchat-btn secondary dchat-imported-delete';
		btn.textContent = 'Delete';
		btn.setAttribute('aria-label', `Delete ${name.textContent}`);
		btn.addEventListener('click', () => {
			if (typeof window.gsModelImport?.confirmDelete === 'function') window.gsModelImport.confirmDelete(h.id);
		});
		row.append(meta, btn);
		wrap.appendChild(row);
	}
	host.appendChild(wrap);
}

function renderDomSceneList() {
	if (!dchatCurrentScene) return;
	dchatCurrentScene.innerHTML = '';
	const sc = activeScene;
	const total = (sc?.codeBlocks?.length || 0) + executedCodeBlocks.length;
	const models = importedModelsForList();
	if (!sc && total === 0 && models.length === 0) {
		const empty = document.createElement('div');
		empty.className = 'dchat-scene-empty';
		empty.textContent = 'Empty scene. Chat to build one, or use Import .vrscene.json or Community. Loading a scene replaces this one.';
		dchatCurrentScene.appendChild(empty);
	} else if (sc || total > 0) {
		const item = document.createElement('div');
		item.className = 'dchat-scene-item active';

		const thumb = document.createElement('img');
		thumb.className = 'dchat-scene-thumb';
		if (sc?.thumbnail) thumb.src = sc.thumbnail;

		const info = document.createElement('div');
		info.className = 'dchat-scene-info';
		const name = document.createElement('div');
		name.className = 'dchat-scene-name';
		name.textContent = sc?.name || 'Untitled scene';
		name.title = name.textContent;
		const meta = document.createElement('div');
		meta.className = 'dchat-scene-dates';
		meta.textContent = `Current scene · ${total} block${total === 1 ? '' : 's'}`;
		info.append(name, meta);

		item.append(thumb, info);
		dchatCurrentScene.appendChild(item);
	}
	if (models.length) renderImportedModels(dchatCurrentScene, models);
	try { window.gsAutosave?.appendScenesEntry?.(dchatCurrentScene); } catch { /* autosave list is optional */ }
}


// ============================================================================
// XR Controller Input & Raycasting
// ============================================================================
const raycaster = new THREE.Raycaster();
const tempMatrix = new THREE.Matrix4();

function createControllerRay() {
	const rayLength = 5;
	const points = [
		new THREE.Vector3(0, 0, 0),
		new THREE.Vector3(0, 0, -rayLength)
	];
	const geometry = new THREE.BufferGeometry().setFromPoints(points);

	// Gradient ray: bright at hand, fades out
	const colors = new Float32Array([
		0.4, 0.4, 1.0,  // start: soft blue-indigo
		0.0, 0.0, 0.0   // end: fades to nothing
	]);
	geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));

	const material = new THREE.LineBasicMaterial({
		vertexColors: true,
		transparent: true,
		opacity: 0.6,
		blending: THREE.AdditiveBlending,
		depthWrite: false
	});

	return new THREE.Line(geometry, material);
}

// Small reticle dot at the end of the ray for aiming feedback
function createReticle() {
	const geometry = new THREE.RingGeometry(0.005, 0.012, 24);
	const material = new THREE.MeshBasicMaterial({
		color: 0xfacc15, // amber, matching the .gs-ray-hover ring on VR windows
		transparent: true,
		opacity: 0.95,
		side: THREE.DoubleSide,
		depthTest: false
	});
	const ring = new THREE.Mesh(geometry, material);
	ring.name = 'vrRayReticle';
	ring.visible = false;
	ring.renderOrder = MENU_RETICLE_RENDER_ORDER;
	scene.add(ring);
	// Cursor must paint after the panels (same layer, higher renderOrder) or
	// the depthTest:false panels would cover it.
	registerMenuRoot(ring, MENU_RETICLE_RENDER_ORDER);
	return ring;
}

const controllerRays = [];
const reticles = [];
const vrHtmlPanels = createVrHtmlPanelBinder(THREE);
window.gsBindVrHtmlPanel = (mesh, opts) => vrHtmlPanels.bind(mesh, opts);
window.__gsVrHtmlPanels = vrHtmlPanels;

const xrHandFactory = new XRHandModelFactory();
const _xrPointerDown = [false, false];

function setupXRControllers() {
	for (let i = 0; i < 2; i++) {
		const controller = renderer.xr.getController(i);
		controller.addEventListener('selectstart', onXRSelectStart);
		controller.addEventListener('selectstart', gsCamPipeline.kick); // retry a refused camera video play() on a trigger pull
		controller.addEventListener('selectend', onXRSelectEnd);
		// Hand pinch (joint distance and the session's select) uses the same
		// ray path as a controller trigger. A second start for one hand is ignored.
		controller.addEventListener('pinchstart', onXRSelectStart);
		controller.addEventListener('pinchend', onXRSelectEnd);
		controller.addEventListener('connected', (e) => { controller.userData.handedness = e.data && e.data.handedness; });
		controller.addEventListener('disconnected', () => { controller.userData.handedness = null; });

		const hand = renderer.xr.getHand(i);
		hand.name = i === 0 ? 'gs-xr-hand-0' : 'gs-xr-hand-1';
		hand.visible = false;
		hand.userData.gsNoExport = true;
		const handModel = xrHandFactory.createHandModel(hand, 'spheres');
		handModel.traverse((obj) => { obj.userData.gsNoExport = true; });
		hand.add(handModel);

		// Attach ray line to controller
		const ray = createControllerRay();
		controller.add(ray);
		controllerRays.push(ray);

		// Create a reticle for hit feedback
		reticles.push(createReticle());

		// Controllers and hands ride under viewOffset with the camera; player owns
		// locomotion yaw/move. Hands stay hidden until a session connects them.
		viewOffset.add(controller);
		viewOffset.add(hand);
	}
}

// The VR "Lay down" view was removed. Its state only ever lived in memory, but
// clear anything an older build or a test may have stored under a lay-down key
// and make sure the view rig is upright, so every session loads in the normal
// (sitting/standing) view.
function migrateLayDownState() {
	try {
		const stale = [];
		for (let i = 0; i < localStorage.length; i++) {
			const key = localStorage.key(i);
			if (key && /lay[\s_.-]?down/i.test(key)) stale.push(key);
		}
		for (const key of stale) localStorage.removeItem(key);
	} catch { /* storage blocked */ }
	if (viewOffset) viewOffset.rotation.set(0, 0, 0);
}

function xrControllerIndex(controller) {
	for (let i = 0; i < 2; i++) {
		if (renderer.xr.getController(i) === controller) return i;
	}
	return -1;
}

// Trigger released: finish a canvas-surface press, or a VR window drag (a
// press that did not move clicks where it started, see vrWindows.js).
function onXRSelectEnd(event) {
	const idx = xrControllerIndex(event.target);
	if (idx >= 0 && !_xrPointerDown[idx]) return;
	if (idx >= 0) _xrPointerDown[idx] = false;
	if (vrHtmlPanels.tryRelease(event.target)) return;
	if (idx >= 0 && _surfacePressed[idx]) {
		const surface = _surfacePressed[idx];
		_surfacePressed[idx] = null;
		const hover = _surfaceHover[idx];
		if (hover && hover.surface === surface) dispatchSurfacePointer(surface, hover.uv, 'up', { pointerId: 10 + idx });
		else dispatchSurfacePointer(surface, { x: 0.5, y: 0.5 }, 'cancel', { pointerId: 10 + idx });
		return;
	}
	if (idx >= 0 && vrWindows) for (const w of vrWindows.windows) w.endDrag(idx);
}

// Trigger pressed: a canvas surface the frame loop found in front of any
// window, else a drag widget on a VR window. Anything else the ray hits
// (a built-in VR window or a scene panel) is grabbed: a held trigger moves
// it, and a quick press clicks on release.
function onXRSelectStart(event) {
	const controller = event.target;
	const idx = xrControllerIndex(controller);
	if (idx >= 0 && _xrPointerDown[idx]) return;
	// A left-index stroke along the back of the right hand is scrolling.
	// Swallow the pinch so it cannot grab the pane or click on release.
	if (_dorsalStroke.scrolling) return;
	if (idx >= 0) _xrPointerDown[idx] = true;
	if (idx >= 0 && _surfaceHover[idx]) {
		const { surface, uv } = _surfaceHover[idx];
		_surfacePressed[idx] = surface;
		dispatchSurfacePointer(surface, uv, 'down', { pointerId: 10 + idx, pressed: true });
		return;
	}
	if (vrWindows) {
		tempMatrix.identity().extractRotation(controller.matrixWorld);
		raycaster.ray.origin.setFromMatrixPosition(controller.matrixWorld);
		raycaster.ray.direction.set(0, 0, -1).applyMatrix4(tempMatrix);
		const hits = raycaster.intersectObjects(visibleVrWindowMeshes(_selectTargets), false);
		const hit = hits.find((h) => h.uv);
		const win = hit && vrWindows.byMesh(hit.object);
		if (win && idx >= 0 && win.beginDrag(idx, hit.uv)) return;
	}
	vrHtmlPanels.tryGrab(controller, idx);
}
const _selectTargets = [];

// Meshes of the VR windows that are actually on screen (Raycaster does not
// check visibility, and the HUD's parent group is hidden outside XR).
function visibleVrWindowMeshes(out) {
	out.length = 0;
	if (!vrWindows) return out;
	// An open in-app dialog is modal: only it (and the keyboard) take the ray.
	const modal = vrDialogWindow && vrDialogWindow.visible;
	for (const w of vrWindows.windows) {
		if (modal && w !== vrDialogWindow && w !== vrKeyboardWindow) continue;
		let shown = true;
		for (let o = w.mesh; o; o = o.parent) {
			if (!o.visible) { shown = false; break; }
		}
		if (shown) out.push(w.mesh);
	}
	return out;
}

setupXRControllers();

// ============================================================================
// VR Code Execution Engine
// ============================================================================

/**
 * Parse Claude's response to extract vr-exec code blocks.
 * Returns display text (with code blocks replaced by markers) and the code blocks.
 */
function parseVrExecBlocks(text) {
	return extractVrExecBlocks(text);
}

/**
 * Execute a code string with access to scene globals.
 * Runs as an AsyncFunction so vr-exec blocks can use top-level await.
 * Returns a Promise that resolves once the code finishes.
 */
const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;

// ----------------------------------------------------------------------------
// Per-block runtime tracking (powers state-preserving hot reload)
// ----------------------------------------------------------------------------
// Every block runs with a key ("block:3", "scene:<id>#0", ...) and a `gs`
// helper. While it runs we record what it creates: top-level scene objects,
// _vrAnimations callbacks, timers, rAFs, listeners, overlay elements and
// canvas/p5 surfaces. Hot reload can then tear down and re-run ONE block,
// carrying over runtime state:
//   gs.state            per-block object that survives hot reloads
//   window.gsState      shared object that survives hot reloads
//   gs.onUpdate(fn)     per-frame callback, replaced (not stacked) on reload
//   gs.on(target, type, fn, opts) / gs.onDispose(fn)  cleaned up on reload
//   gs.hot              true when this run is a hot reload
// Bare setTimeout / setInterval / requestAnimationFrame (and their clear/cancel
// functions) inside a block are block-scoped wrappers, so old timers stop.
// Full reset (clearUserObjects) wipes all of it, state included.
const BLOCK_PARAMS = ['THREE', 'scene', 'camera', 'renderer', 'document', 'hud', 'gs'];
const BLOCK_TIMER_PARAMS = ['setTimeout', 'setInterval', 'clearTimeout', 'clearInterval', 'requestAnimationFrame', 'cancelAnimationFrame'];
const BLOCK_ATTRIBUTION_WAIT_MS = 5000;
const _blockRuntimes = new Map();   // key -> runtime of the live run
const _blockStates = new Map();     // key -> gs.state (survives hot reload)
let _adhocBlockSeq = 0;
let _blockQueue = Promise.resolve();
window.gsState = window.gsState || {};

/** Compile a block without running it. Throws SyntaxError for bad code. */
function compileVrBlock(code) {
	try {
		return { fn: new AsyncFunction(...BLOCK_PARAMS, ...BLOCK_TIMER_PARAMS, code), timers: true };
	} catch (err) {
		// The block may declare its own `const setTimeout` etc.; fall back to
		// plain globals for timers rather than refuse the block.
		const fn = new AsyncFunction(...BLOCK_PARAMS, code); // rethrows real syntax errors
		return { fn, timers: false };
	}
}

function liveUserRoots() {
	return userContentRoots();
}

let scene2dApi = null;
let scene2dRuntime = null;
let scene2dSurface = null;
let sceneModePreference = '2d';
let scene2dView = 'flat';
// Set when the person picks 2D / 2.5D / 3D or Flat page / In 3D while this
// scene is open. A loaded scene may still change the view for itself, but
// not after this, and never by writing the saved default.
let sceneModeHold = false;
// Set when a saved scene restores an explicit choice. Code that touches
// gs['2d'] / gs['2.5d'] must not retarget the view. A later click clears it,
// so a new request can still switch the way it does today.
let sceneViewLocked = false;
// Set when a saved scene brought its own view. The post-load 3D auto-open
// stays off for that scene. Cleared when the scene is replaced.
let sceneViewRemembered = false;
// Previous versions of the running game, keyed by '2d' | '2.5d' | '3d', so the
// top-bar toggle can switch back without asking the model again.
const sceneVersionCache = Object.create(null);
let sceneRebuildToken = 0;
let sceneRebuildArmed = 0;

function newBlockRuntime(key, code) {
	return {
		key, code, roots: [], anims: [], timeouts: new Set(), intervals: new Set(), rafs: new Set(),
		listeners: [], disposers: [], overlay: [], surfaces: [], widgets: [], spawn: new Map(),
		audio: new Set(), contexts: new Set(), elements: new Set()
	};
}

// The block that is executing right now (or one of its timers / frame
// callbacks). Listeners, audio and DOM nodes it creates are recorded on it
// so Re-run can remove them instead of stacking another copy.
let _captureRt = null;

const _nativeAddEvent = EventTarget.prototype.addEventListener;
const _nativeRemoveEvent = EventTarget.prototype.removeEventListener;
EventTarget.prototype.addEventListener = function (type, fn, opts) {
	_nativeAddEvent.call(this, type, fn, opts);
	const rt = _captureRt;
	if (rt && typeof fn === 'function') rt.listeners.push([this, type, fn, opts]);
};
EventTarget.prototype.removeEventListener = function (type, fn, opts) {
	_nativeRemoveEvent.call(this, type, fn, opts);
	const rt = _captureRt;
	if (!rt) return;
	const i = rt.listeners.findIndex((row) => row[0] === this && row[1] === type && row[2] === fn);
	if (i >= 0) rt.listeners.splice(i, 1);
};

function _trackAudio(audio) {
	if (_captureRt && audio) _captureRt.audio.add(audio);
	return audio;
}
const _NativeAudio = window.Audio;
function _SceneAudio(...args) {
	return _trackAudio(new _NativeAudio(...args));
}
_SceneAudio.prototype = _NativeAudio.prototype;
window.Audio = _SceneAudio;
for (const name of ['AudioContext', 'webkitAudioContext']) {
	const Native = window[name];
	if (typeof Native !== 'function') continue;
	const Wrapped = function SceneAudioContext(...args) {
		const ctx = new Native(...args);
		if (_captureRt) _captureRt.contexts.add(ctx);
		return ctx;
	};
	Wrapped.prototype = Native.prototype;
	window[name] = Wrapped;
}
const _nativeCreateElement = document.createElement.bind(document);
document.createElement = function (tag, opts) {
	const el = _nativeCreateElement(tag, opts);
	if (_captureRt && el) _captureRt.elements.add(el);
	return el;
};

function withCapture(rt, fn) {
	const prev = _captureRt;
	_captureRt = rt;
	try { return fn(); }
	finally { _captureRt = prev; }
}

function releaseRuntimeMedia(rt) {
	if (!rt) return;
	for (const audio of rt.audio || []) {
		try { audio.pause(); audio.removeAttribute('src'); if (audio.load) audio.load(); } catch { /* ignore */ }
	}
	for (const ctx of rt.contexts || []) {
		try { if (ctx.state !== 'closed') ctx.close(); } catch { /* ignore */ }
	}
	for (const el of rt.elements || []) {
		if (!el || !el.isConnected) continue;
		if (el.closest && el.closest('#desktop-chat, #app, #gs-2d-root, #gs-modal-root, #gs-dialog-root, #gs-desktop-ui')) continue;
		if (el.id && systemOverlayIds.has(el.id)) continue;
		if (el.tagName === 'AUDIO') { try { el.pause(); } catch { /* ignore */ } }
		try { el.remove(); } catch { /* ignore */ }
	}
}

function makeBlockApi(rt, hot) {
	if (!_blockStates.has(rt.key)) _blockStates.set(rt.key, {});
	const timers = {
		setTimeout(fn, ms, ...args) {
			const id = window.setTimeout(() => {
				rt.timeouts.delete(id);
				if (typeof fn === 'function') withCapture(rt, () => fn(...args));
			}, ms);
			rt.timeouts.add(id);
			return id;
		},
		setInterval(fn, ms, ...args) {
			const id = window.setInterval(() => {
				if (typeof fn === 'function') withCapture(rt, () => fn(...args));
			}, ms, ...args);
			rt.intervals.add(id);
			return id;
		},
		clearTimeout(id) { rt.timeouts.delete(id); window.clearTimeout(id); },
		clearInterval(id) { rt.intervals.delete(id); window.clearInterval(id); },
		requestAnimationFrame(fn) {
			const id = window.requestAnimationFrame((t) => {
				rt.rafs.delete(id);
				withCapture(rt, () => fn(t));
			});
			rt.rafs.add(id);
			return id;
		},
		cancelAnimationFrame(id) { rt.rafs.delete(id); window.cancelAnimationFrame(id); }
	};
	const gs = {
		key: rt.key,
		hot: !!hot,
		state: _blockStates.get(rt.key),
		onUpdate(fn) {
			if (typeof fn !== 'function') return fn;
			const wrapped = (t) => withCapture(rt, () => fn(t));
			window._vrAnimations.push(wrapped);
			return wrapped;
		},
		on(target, type, fn, opts) {
			if (!target || typeof target.addEventListener !== 'function') return;
			target.addEventListener(type, fn, opts);
			rt.listeners.push([target, type, fn, opts]);
		},
		onDispose(fn) { if (typeof fn === 'function') rt.disposers.push(fn); },
		ui: gsDesktopUi.bind(rt),
		assets: gsAssets.bind(rt),
		get chatbots() { return window.GS?.chatbots; },
		get environment() { return window.GS?.environment; },
		get tts() { return window.GS?.tts; },
		get stt() { return window.GS?.stt; },
		get voice() { return window.GS?.voice; },
		get tripo() { return window.GS?.tripo; },
		get youtube() { return window.GS?.youtube; },
		get imageGen() { return window.GS?.imageGen; },
		get '2d'() {
			ensureScene2dFromCode();
			return scene2dApi;
		},
		get '2.5d'() {
			ensureScene25dFromCode();
			return gs25dApi;
		},
		...timers
	};
	return { gs, timers };
}

function snapshotTransformKeyed(rt, visit) {
	const seen = new Map();
	rt.roots.forEach((root, i) => {
		root.traverse((obj) => {
			let key;
			if (obj.name) key = 'n:' + obj.name;
			else if (obj === root) key = 'i:' + i;
			else return;
			const n = seen.get(key) || 0;
			seen.set(key, n + 1);
			if (n) key += '#' + n;
			visit(key, obj);
		});
	});
}

function recordBlockSpawn(rt) {
	rt.spawn.clear();
	snapshotTransformKeyed(rt, (key, obj) => {
		rt.spawn.set(key, {
			pos: obj.position.clone(), quat: obj.quaternion.clone(), scale: obj.scale.clone(),
			vel: obj.userData && obj.userData.velocity && obj.userData.velocity.isVector3 ? obj.userData.velocity.clone() : null
		});
	});
}

function readAmmoVelocity(body) {
	try {
		const lv = body.getLinearVelocity(), av = body.getAngularVelocity();
		return { lin: [lv.x(), lv.y(), lv.z()], ang: [av.x(), av.y(), av.z()] };
	} catch { return null; }
}

/** Live transforms (and velocities) of everything a block created, keyed by
 *  object name (or root order for unnamed roots). */
function snapshotBlockState(rt) {
	const snap = new Map();
	snapshotTransformKeyed(rt, (key, obj) => {
		const body = obj.userData && obj.userData.physicsBody;
		snap.set(key, {
			pos: obj.position.clone(), quat: obj.quaternion.clone(), scale: obj.scale.clone(),
			vel: obj.userData && obj.userData.velocity && obj.userData.velocity.isVector3 ? obj.userData.velocity.clone() : null,
			body: body ? readAmmoVelocity(body) : null,
			spawn: rt.spawn.get(key) || null
		});
	});
	return snap;
}

function syncAmmoBodyToObject(obj, vel) {
	const body = obj.userData && obj.userData.physicsBody;
	if (!body || typeof body.getWorldTransform !== 'function') return;
	try {
		obj.updateWorldMatrix(true, false);
		const p = new THREE.Vector3(), q = new THREE.Quaternion(), sc = new THREE.Vector3();
		// Physics runs in the scene's own frame: relative to the origin root
		// when the object lives under it (rotated origin / Walk-in-AR).
		let inOrigin = false;
		for (let a = obj.parent; a; a = a.parent) if (a === gsOriginRoot) { inOrigin = true; break; }
		if (inOrigin) new THREE.Matrix4().copy(gsOriginRoot.matrixWorld).invert().multiply(obj.matrixWorld).decompose(p, q, sc);
		else obj.matrixWorld.decompose(p, q, sc);
		const t = body.getWorldTransform();
		t.getOrigin().setValue(p.x, p.y, p.z);
		const bq = t.getRotation();
		bq.setValue(q.x, q.y, q.z, q.w);
		t.setRotation(bq);
		const ms = body.getMotionState && body.getMotionState();
		if (ms && ms.setWorldTransform) ms.setWorldTransform(t);
		if (vel) {
			const lv = body.getLinearVelocity(); lv.setValue(vel.lin[0], vel.lin[1], vel.lin[2]); body.setLinearVelocity(lv);
			const av = body.getAngularVelocity(); av.setValue(vel.ang[0], vel.ang[1], vel.ang[2]); body.setAngularVelocity(av);
		}
		if (body.activate) body.activate();
	} catch (e) {
		console.warn('hot reload: could not re-sync physics body', e);
	}
}

/** Put runtime state back onto a block's new objects. A value is only carried
 *  over when the code's starting value is unchanged, so editing an object's
 *  start position in code still moves it. */
function restoreBlockState(snap, rt) {
	if (!snap || !snap.size) return 0;
	let restored = 0;
	snapshotTransformKeyed(rt, (key, obj) => {
		const old = snap.get(key);
		if (!old) return;
		const spawn = rt.spawn.get(key);
		const same = (a, b) => !!(a && b && a.equals(b));
		// Per axis, so editing only the start height keeps the runtime x/z.
		for (const axis of ['x', 'y', 'z']) {
			if (!old.spawn || !spawn || old.spawn.pos[axis] === spawn.pos[axis]) obj.position[axis] = old.pos[axis];
			if (!old.spawn || !spawn || old.spawn.scale[axis] === spawn.scale[axis]) obj.scale[axis] = old.scale[axis];
		}
		if (!old.spawn || !spawn || same(old.spawn.quat, spawn.quat)) obj.quaternion.copy(old.quat);
		const v = obj.userData && obj.userData.velocity;
		if (old.vel && v && v.isVector3 && (!old.spawn || !spawn || !old.spawn.vel || same(old.spawn.vel, spawn.vel))) v.copy(old.vel);
		syncAmmoBodyToObject(obj, old.body);
		restored++;
	});
	return restored;
}

/** Undo everything one block run created, leaving every other block alone. */
function teardownBlock(rt) {
	if (!rt) return;
	releaseRuntimeMedia(rt);
	for (const fn of rt.disposers) { try { fn(); } catch (e) { console.warn('block dispose hook failed', e); } }
	// Replacing this block (Code tab hot reload / new code) drops only its widgets.
	try { gsDesktopUi.release(rt); } catch (e) { console.warn('desktop ui release failed', e); }
	for (const id of rt.timeouts) window.clearTimeout(id);
	for (const id of rt.intervals) window.clearInterval(id);
	for (const id of rt.rafs) window.cancelAnimationFrame(id);
	for (const [target, type, fn, opts] of rt.listeners) { try { target.removeEventListener(type, fn, opts); } catch { /* ignore */ } }
	if (rt.anims.length) {
		const drop = new Set(rt.anims);
		window._vrAnimations = window._vrAnimations.filter((f) => !drop.has(f));
	}
	for (const surf of rt.surfaces) { try { surf.dispose(); } catch (e) { console.warn('surface dispose failed', e); } }
	const world = window.physicsWorld;
	for (const root of rt.roots) {
		root.traverse((obj) => {
			const body = obj.userData && obj.userData.physicsBody;
			if (body && world && typeof world.removeRigidBody === 'function') {
				try { world.removeRigidBody(body); } catch { /* ignore */ }
			}
		});
		if (root.parent) root.parent.remove(root);
		disposeRecursive(root);
	}
	for (const el of rt.overlay) el.remove();
	if (_blockRuntimes.get(rt.key) === rt) _blockRuntimes.delete(rt.key);
}

/** Run one block with tracking. Runs are serialized so objects are attributed
 *  to the right block. */
function runTrackedBlock(code, key, { hot = false, compiled = null } = {}) {
	const job = _blockQueue.then(() => runTrackedBlockNow(code, key, { hot, compiled }));
	_blockQueue = job.then(() => {}, () => {});
	return job;
}

async function runTrackedBlockNow(code, key, { hot, compiled }) {
	if (codeRequestsScene2d(code)) ensureScene2dFromCode();
	const { fn, timers: useTimers } = compiled || compileVrBlock(code);
	const rt = newBlockRuntime(key, code);
	const rootsBefore = new Set(liveUserRoots());
	const animsBefore = new Set(window._vrAnimations);
	const surfacesBefore = new Set(gsSurfaces);
	const overlayRoot = document.getElementById('overlay-root');
	const overlayBefore = new Set(overlayRoot ? overlayRoot.children : []);
	const { gs, timers } = makeBlockApi(rt, hot);
	const args = [THREE, scene, camera, renderer, document, hud, gs];
	if (useTimers) args.push(...BLOCK_TIMER_PARAMS.map((n) => timers[n]));
	gsDesktopUi.beginCapture(rt);
	gsAssets.beginCapture(rt);
	const stopCapture = () => { gsDesktopUi.endCapture(rt); gsAssets.endCapture(rt); };
	const finish = () => {
		reanchorStrayObjects();
		rt.roots = liveUserRoots().filter((r) => !rootsBefore.has(r));
		rt.anims = window._vrAnimations.filter((f) => !animsBefore.has(f));
		rt.surfaces = [...gsSurfaces].filter((sf) => !surfacesBefore.has(sf));
		rt.overlay = overlayRoot ? [...overlayRoot.children].filter((el) => !overlayBefore.has(el) && !systemOverlayIds.has(el.id)) : [];
		recordBlockSpawn(rt);
		_blockRuntimes.set(key, rt);
	};
	let run;
	const prevCapture = _captureRt;
	_captureRt = rt;
	try {
		run = Promise.resolve(fn(...args));
	} catch (err) {
		_captureRt = prevCapture;
		finish();
		stopCapture();
		throw err;
	}
	run.then(stopCapture, stopCapture);
	// Async work (await gsImportModel and the rest) often finishes after the
	// loop has gone idle. Present when the block's own promise settles, not
	// only when the attribution wait gives up. This is the same step Re-run
	// takes after the code, so a mesh built on the flat page is shown then
	// instead of staying hidden until the button.
	run.then(() => presentSceneAfterCode(), () => presentSceneAfterCode());
	// A block that keeps awaiting (a download, a timer) shouldn't hold up the
	// rest; attribute what it made so far and let it finish in the background.
	// Capture stays up until the block's own promise settles, so a late
	// append is still owned by this block.
	// Imported models are different: the next block may look the model up, so
	// wait until gsImportModel has placed it (or failed) before returning.
	const waitForImport = isImportedModelBlock(code);
	let timer = 0;
	const capped = new Promise((resolve) => { timer = window.setTimeout(() => resolve('timeout'), BLOCK_ATTRIBUTION_WAIT_MS); });
	try {
		if (waitForImport) await run;
		else {
			const r = await Promise.race([run, capped]);
			if (r === 'timeout') run.finally(reanchorStrayObjects).catch(() => {});
		}
	} finally {
		_captureRt = prevCapture;
		window.clearTimeout(timer);
		finish();
	}
	return rt;
}

/**
 * Run a vr-exec block. `key` identifies it for hot reload (session blocks are
 * "block:<index>", scene blocks "scene:<id>#<index>"); omit for one-off runs.
 */
function executeVrCode(code, key) {
	const run = runTrackedBlock(code, key || `adhoc:${++_adhocBlockSeq}`);
	run.then(() => { agentLink?.noteSceneChanged?.(); }, () => { agentLink?.noteSceneChanged?.(); });
	return run;
}

// Safety net: an object that ends up parented to the camera or to a UI panel
// would move/rotate with the user's view or the chat window. After each block we
// move any such stray back into the world, preserving its current world transform
// so it stays put in the room. Objects the model was *directed* to make
// head-locked go under `hud` (a child of the camera) and are left alone.
function reanchorStrayObjects() {
	const worldParent = getWorldContentParent();
	// Camera: strays follow the head; the intentional `hud` group is exempt.
	for (let i = camera.children.length - 1; i >= 0; i--) {
		const child = camera.children[i];
		if (child === hud) continue;
		worldParent.attach(child); // keep world transform; AR uses placement root
	}
	// VR windows never legitimately have child meshes, so anything parented to
	// one is a stray object that would ride along with the window — re-anchor it.
	if (vrWindows) {
		for (const w of vrWindows.windows) {
			for (let i = w.mesh.children.length - 1; i >= 0; i--) {
				worldParent.attach(w.mesh.children[i]);
			}
		}
	}
	// A rotated origin takes new scene-root content (in scene coordinates).
	if (originRotationActive()) adoptSceneContentIntoOrigin();
	// While Walk-in-AR is active, also pull newly added scene-root content into
	// the draggable placement group so chat-generated objects stay with the scene.
	if (mobileXRMode === 'ar') adoptSceneContentIntoArPlacement();
}

const MAX_FIX_ATTEMPTS = 3;

/**
 * Attempt to fix a failing code block via the error-correction API.
 * Returns { success, code, error } — the final fixed code if successful.
 */
async function attemptAutoFix(failingCode, errorMessage, errorStack, blockKey) {
	const priorFixes = [];

	for (let attempt = 1; attempt <= MAX_FIX_ATTEMPTS; attempt++) {
		updateStatus(`Fixing code (attempt ${attempt}/${MAX_FIX_ATTEMPTS})...`, '');
		renderDomChat();

		const thisFailingCode = attempt === 1 ? failingCode : priorFixes[priorFixes.length - 1].code;

		try {
			let data;
			if (selectedBackend === 'agent') {
				let userContent = `The following vr-exec code block failed to execute.\n\n`;
				userContent += `**Error:** \`${errorMessage}\`\n`;
				if (errorStack) userContent += `**Stack:** \`${errorStack}\`\n`;
				userContent += `**Attempt:** ${attempt} of ${MAX_FIX_ATTEMPTS}\n\n`;
				userContent += `**Failing code:**\n\`\`\`javascript\n${thisFailingCode}\n\`\`\`\n\n`;
				if (priorFixes.length > 0) {
					userContent += `**Previous fix attempts that also failed:**\n`;
					for (const fix of priorFixes) {
						userContent += `\nAttempt ${fix.attempt} error: \`${fix.error}\`\n`;
						userContent += `\`\`\`javascript\n${fix.code}\n\`\`\`\n`;
					}
					userContent += `\nThe prior fixes did not work. Try a different approach.\n`;
				}
				userContent += `\nFix this code. Return ONLY a single \`vr-exec\` code block.`;
				userContent += `\n\n${buildGsSettingsNote()}`;
				const fixedText = await sceneAgent().waitForAssistant('system', userContent);
				data = { content: [{ text: fixedText }] };
			} else if (selectedBackend === 'ollama') {
				// Built to match the server's /api/fix-code prompt exactly (see
				// server.js) - kept client-side too so no code/error content has
				// to transit the server just to reach the user's own local model.
				let userContent = `The following vr-exec code block failed to execute.\n\n`;
				userContent += `**Error:** \`${errorMessage}\`\n`;
				if (errorStack) userContent += `**Stack:** \`${errorStack}\`\n`;
				userContent += `**Attempt:** ${attempt} of ${MAX_FIX_ATTEMPTS}\n\n`;
				userContent += `**Failing code:**\n\`\`\`javascript\n${thisFailingCode}\n\`\`\`\n\n`;
				if (priorFixes.length > 0) {
					userContent += `**Previous fix attempts that also failed:**\n`;
					for (const fix of priorFixes) {
						userContent += `\nAttempt ${fix.attempt} error: \`${fix.error}\`\n`;
						userContent += `\`\`\`javascript\n${fix.code}\n\`\`\`\n`;
					}
					userContent += `\nThe prior fixes did not work. Try a different approach.\n`;
				}
				userContent += `\nFix this code. Return ONLY a single \`vr-exec\` code block.`;
				userContent += `\n\n${buildGsSettingsNote()}`;

				data = await callOllamaDirect(
					cachedPrompts?.fixCodePrompt || '',
					[{ role: 'user', content: userContent }],
					selectedOllamaModel,
					8192
				);
			} else {
				const response = await fetch('/api/fix-code', {
					method: 'POST',
					headers: { 'Content-Type': 'application/json' },
					body: JSON.stringify({
						failingCode: thisFailingCode,
						errorMessage,
						errorStack,
						attempt,
						priorFixes,
						sceneContext: buildGsSettingsNote(),
						backend: selectedBackend
					})
				});

				const responseText = await response.text();
				try {
					data = JSON.parse(responseText);
				} catch (e) {
					throw new Error(`Fix API returned non-JSON: ${responseText.slice(0, 120)}`);
				}

				if (!response.ok) {
					throw new Error(data.error || `Fix API error: ${response.status}`);
				}
			}

			const fixedRaw = data.content[0]?.text || '';
			const { codeBlocks: fixedBlocks } = parseVrExecBlocks(fixedRaw);

			if (fixedBlocks.length === 0) {
				// The response didn't contain a vr-exec block — try extracting from plain code fences
				const plainMatch = fixedRaw.match(/```(?:javascript|js)?\n([\s\S]*?)```/);
				if (plainMatch) {
					fixedBlocks.push(plainMatch[1].trim());
				}
			}

			if (fixedBlocks.length === 0) {
				throw new Error('Fix response contained no code block');
			}

			const fixedCode = fixedBlocks[0];

			// Try executing the fixed code
			try {
				await executeVrCode(fixedCode, blockKey);
				return { success: true, code: fixedCode, attempts: attempt };
			} catch (retryErr) {
				// This fix also failed — record it and try again
				errorMessage = retryErr.message;
				errorStack = retryErr.stack;
				priorFixes.push({ attempt, code: fixedCode, error: retryErr.message });
			}

		} catch (apiErr) {
			console.error(`Fix attempt ${attempt} API error:`, apiErr);
			return { success: false, code: null, error: apiErr.message, attempts: attempt };
		}
	}

	return {
		success: false,
		code: null,
		error: `Failed after ${MAX_FIX_ATTEMPTS} fix attempts. Last error: ${errorMessage}`,
		attempts: MAX_FIX_ATTEMPTS
	};
}

// ============================================================================
// Chat attachments (images, text, PDF, audio, and other files as context)
// ============================================================================
function readFileAsDataURL(file) {
	return new Promise((resolve, reject) => {
		const reader = new FileReader();
		reader.onload = () => resolve(reader.result);
		reader.onerror = () => reject(reader.error || new Error('Read failed'));
		reader.readAsDataURL(file);
	});
}

function readFileAsText(file) {
	return new Promise((resolve, reject) => {
		const reader = new FileReader();
		reader.onload = () => resolve(reader.result);
		reader.onerror = () => reject(reader.error || new Error('Read failed'));
		reader.readAsText(file);
	});
}

const MAX_ATTACHMENT_BYTES = 6 * 1024 * 1024; // 6MB raw per file
const MAX_ATTACHMENTS = 4;
const TEXTY_FILE_EXT = /\.(txt|md|markdown|json|js|jsx|ts|tsx|py|csv|html|htm|css|xml|yaml|yml|log|c|cpp|h|hpp|java|go|rs|sh|sql|ini|toml)$/i;
const AUDIO_FILE_EXT = /\.(mp3|wav|ogg|m4a|aac|flac|webm|oga|opus)$/i;
const IMAGE_FILE_EXT = /\.(png|jpe?g|gif|webp|bmp|svg|avif|ico)$/i;
const PDF_JS_URL = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@4.8.69/build/pdf.min.mjs';
const PDF_JS_WORKER_URL = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@4.8.69/build/pdf.worker.min.mjs';
let pdfJsLoader = null;

function isTextyFile(file) {
	return file.type.startsWith('text/') || file.type === 'application/json' || TEXTY_FILE_EXT.test(file.name);
}

function isPdfFile(file) {
	return file.type === 'application/pdf' || /\.pdf$/i.test(file.name);
}

function isAudioFile(file) {
	return file.type.startsWith('audio/') || AUDIO_FILE_EXT.test(file.name);
}

function isImageFile(file) {
	return file.type.startsWith('image/') || IMAGE_FILE_EXT.test(file.name);
}

function formatFileSize(bytes) {
	if (!bytes && bytes !== 0) return '';
	if (bytes < 1024) return `${bytes} B`;
	if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
	return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function formatDuration(seconds) {
	if (!Number.isFinite(seconds) || seconds < 0) return '';
	const s = Math.round(seconds);
	const m = Math.floor(s / 60);
	const r = s % 60;
	return `${m}:${String(r).padStart(2, '0')}`;
}

function newAttachmentId() {
	return Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
}

function readFileAsArrayBuffer(file) {
	return new Promise((resolve, reject) => {
		const reader = new FileReader();
		reader.onload = () => resolve(reader.result);
		reader.onerror = () => reject(reader.error || new Error('Read failed'));
		reader.readAsArrayBuffer(file);
	});
}

function arrayBufferToBase64(buf) {
	const bytes = new Uint8Array(buf);
	const chunk = 0x8000;
	let binary = '';
	for (let i = 0; i < bytes.length; i += chunk) {
		binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
	}
	return btoa(binary);
}

function loadPdfJs() {
	if (!pdfJsLoader) {
		pdfJsLoader = import(PDF_JS_URL).then((pdfjs) => {
			pdfjs.GlobalWorkerOptions.workerSrc = PDF_JS_WORKER_URL;
			return pdfjs;
		});
	}
	return pdfJsLoader;
}

function extractPdfTextFallback(buf) {
	try {
		const text = new TextDecoder('latin1').decode(buf);
		const parts = [];
		const re = /\((?:\\.|[^\\)]){1,400}\)/g;
		let m;
		while ((m = re.exec(text))) {
			const s = m[0].slice(1, -1)
				.replace(/\\n/g, '\n')
				.replace(/\\r/g, '')
				.replace(/\\t/g, ' ')
				.replace(/\\\(/g, '(')
				.replace(/\\\)/g, ')')
				.replace(/\\\\/g, '\\');
			if (/[A-Za-z0-9]/.test(s)) parts.push(s);
			if (parts.join(' ').length > 8000) break;
		}
		const count = (text.match(/\/Type\s*\/Page(?![sA-Za-z])/g) || []).length;
		return { text: parts.join(' ').trim(), pageCount: count || 0 };
	} catch {
		return { text: '', pageCount: 0 };
	}
}

function withTimeout(promise, ms, label) {
	return new Promise((resolve, reject) => {
		const t = setTimeout(() => reject(new Error(label || 'Timed out')), ms);
		promise.then((v) => { clearTimeout(t); resolve(v); }, (err) => { clearTimeout(t); reject(err); });
	});
}

async function enhancePdfWithPdfJs(rec, buf) {
	const pdfjs = await withTimeout(loadPdfJs(), 8000, 'pdf.js load');
	const doc = await withTimeout(pdfjs.getDocument({ data: new Uint8Array(buf) }).promise, 8000, 'pdf.js parse');
	rec.pageCount = doc.numPages || rec.pageCount || 0;
	if (doc.numPages >= 1) {
		const page = await doc.getPage(1);
		const viewport = page.getViewport({ scale: 1 });
		const scale = Math.min(224 / Math.max(viewport.width, 1), 152 / Math.max(viewport.height, 1), 1.6);
		const vp = page.getViewport({ scale });
		const canvas = document.createElement('canvas');
		canvas.width = Math.max(1, Math.round(vp.width));
		canvas.height = Math.max(1, Math.round(vp.height));
		await page.render({ canvasContext: canvas.getContext('2d'), viewport: vp }).promise;
		rec.previewDataUrl = canvas.toDataURL('image/jpeg', 0.8);
	}
	const maxPages = Math.min(doc.numPages, 8);
	const parts = [];
	for (let i = 1; i <= maxPages; i++) {
		const page = await doc.getPage(i);
		const content = await page.getTextContent();
		parts.push(content.items.map((it) => it.str).join(' '));
	}
	const text = parts.join('\n').trim();
	if (text) rec.text = text + (doc.numPages > maxPages ? `\n\n[... ${doc.numPages - maxPages} more pages not included]` : '');
	return rec;
}

async function readPdfAttachment(file, buf) {
	const base64 = arrayBufferToBase64(buf);
	const fb = extractPdfTextFallback(buf);
	const rec = {
		id: newAttachmentId(),
		name: file.name,
		kind: 'pdf',
		mediaType: file.type || 'application/pdf',
		base64,
		text: fb.text,
		pageCount: fb.pageCount,
		previewDataUrl: '',
		size: file.size
	};
	// Fill in a first-page preview and better text in the background so a
	// slow or blocked pdf.js load does not stall the attachment strip.
	rec._enhance = enhancePdfWithPdfJs(rec, buf).catch((err) => {
		console.warn('PDF preview failed, using fallback', err);
		return rec;
	});
	return rec;
}

function measureAudioDuration(url) {
	return new Promise((resolve) => {
		const audio = new Audio();
		const done = (value) => {
			audio.removeAttribute('src');
			audio.load();
			resolve(value);
		};
		audio.preload = 'metadata';
		audio.onloadedmetadata = () => done(Number.isFinite(audio.duration) ? audio.duration : 0);
		audio.onerror = () => done(0);
		setTimeout(() => done(0), 4000);
		audio.src = url;
	});
}

async function drawAudioWaveform(url) {
	try {
		const ctx = new (window.AudioContext || window.webkitAudioContext)();
		const res = await fetch(url);
		const buf = await res.arrayBuffer();
		const audioBuf = await ctx.decodeAudioData(buf.slice(0));
		const channel = audioBuf.getChannelData(0);
		const canvas = document.createElement('canvas');
		canvas.width = 224;
		canvas.height = 72;
		const g = canvas.getContext('2d');
		g.fillStyle = '#1e1b4b';
		g.fillRect(0, 0, canvas.width, canvas.height);
		const bars = 28;
		const step = Math.max(1, Math.floor(channel.length / bars));
		const barW = canvas.width / bars;
		g.fillStyle = '#a5b4fc';
		for (let i = 0; i < bars; i++) {
			let peak = 0;
			const start = i * step;
			for (let j = 0; j < step && start + j < channel.length; j++) {
				const v = Math.abs(channel[start + j]);
				if (v > peak) peak = v;
			}
			const h = Math.max(3, peak * canvas.height * 0.9);
			g.fillRect(i * barW + 1, (canvas.height - h) / 2, Math.max(2, barW - 2), h);
		}
		if (ctx.state !== 'closed' && ctx.close) await ctx.close().catch(() => {});
		return canvas.toDataURL('image/png');
	} catch {
		return '';
	}
}

async function readAudioAttachment(file) {
	const dataUrl = await readFileAsDataURL(file);
	const duration = await measureAudioDuration(dataUrl);
	const waveform = await drawAudioWaveform(dataUrl);
	return {
		id: newAttachmentId(),
		name: file.name,
		kind: 'audio',
		mediaType: file.type || 'audio/mpeg',
		dataUrl,
		duration,
		waveform,
		size: file.size,
		file
	};
}

async function readVideoAttachment(file) {
	const dataUrl = await readFileAsDataURL(file);
	return {
		id: newAttachmentId(),
		name: file.name,
		kind: 'video',
		mediaType: file.type || 'video/mp4',
		dataUrl,
		size: file.size,
		file
	};
}

function textSnippet(text, maxChars = 280) {
	const cleaned = String(text || '').replace(/\r\n/g, '\n').trim();
	if (cleaned.length <= maxChars) return cleaned;
	return cleaned.slice(0, maxChars).trimEnd() + '…';
}

async function readFileAsAttachment(file) {
	if (isImageFile(file)) {
		const dataUrl = await readFileAsDataURL(file);
		const base64 = dataUrl.slice(dataUrl.indexOf(',') + 1);
		const mediaType = file.type || 'image/png';
		return {
			id: newAttachmentId(),
			name: file.name,
			kind: 'image',
			mediaType,
			base64,
			previewDataUrl: dataUrl,
			size: file.size
		};
	}
	if (isPdfFile(file)) {
		const buf = await readFileAsArrayBuffer(file);
		return readPdfAttachment(file, buf);
	}
	if (classifyAv(file.name, file.type) === 'video' || String(file.type || '').startsWith('video/')) {
		return readVideoAttachment(file);
	}
	if (isAudioFile(file)) {
		return readAudioAttachment(file);
	}
	if (isTextyFile(file)) {
		const text = await readFileAsText(file);
		return {
			id: newAttachmentId(),
			name: file.name,
			kind: 'text',
			mediaType: file.type || 'text/plain',
			text,
			size: file.size
		};
	}
	// Unknown type: keep a generic tile and a short note as context.
	const dataUrl = await readFileAsDataURL(file);
	return {
		id: newAttachmentId(),
		name: file.name,
		kind: 'file',
		mediaType: file.type || 'application/octet-stream',
		dataUrl,
		size: file.size
	};
}

function contextTextForAttachment(att) {
	if (att.kind === 'text') return `\n\n--- File: ${att.name} ---\n${att.text || ''}`;
	if (att.kind === 'pdf') {
		const pages = att.pageCount ? `, ${att.pageCount} page${att.pageCount === 1 ? '' : 's'}` : '';
		const body = (att.text || '').trim() || '(no extractable text)';
		return `\n\n--- File: ${att.name} (PDF${pages}) ---\n${body}`;
	}
	if (att.kind === 'audio') {
		const dur = formatDuration(att.duration);
		const bits = [att.mediaType, formatFileSize(att.size), dur].filter(Boolean).join(', ');
		return `\n\n--- Audio file: ${att.name}${bits ? ` (${bits})` : ''} ---`;
	}
	if (att.kind === 'file') {
		const bits = [att.mediaType, formatFileSize(att.size)].filter(Boolean).join(', ');
		return `\n\n--- File: ${att.name}${bits ? ` (${bits})` : ''} ---`;
	}
	return '';
}

function attachmentKindLabel(att) {
	if (att.kind === 'image') return 'Image';
	if (att.kind === 'pdf') {
		if (att.pageCount) return `PDF · ${att.pageCount} page${att.pageCount === 1 ? '' : 's'}`;
		return 'PDF';
	}
	if (att.kind === 'text') return 'Text';
	if (att.kind === 'audio') {
		const dur = formatDuration(att.duration);
		return dur ? `Audio · ${dur}` : 'Audio';
	}
	if (att.kind === 'video') return 'Video';
	return 'File';
}

function stopThumbAudio(el) {
	const audio = el?._gsAudio;
	if (audio) {
		audio.pause();
		audio.currentTime = 0;
	}
	const btn = el?.querySelector('.dchat-attach-play');
	if (btn) {
		btn.textContent = '▶';
		btn.setAttribute('aria-label', 'Play audio');
	}
}

function renderAttachmentThumb(att, { removable = false, onRemove = null } = {}) {
	const thumb = document.createElement('div');
	thumb.className = 'dchat-attach-thumb';
	thumb.dataset.kind = att.kind || 'file';
	thumb.dataset.name = att.name || '';
	thumb.title = att.name || '';

	const preview = document.createElement('div');
	preview.className = 'dchat-attach-preview';

	if (att.kind === 'image' && (att.previewDataUrl || att.base64)) {
		const img = document.createElement('img');
		img.alt = att.name || 'Image';
		img.src = att.previewDataUrl || `data:${att.mediaType || 'image/png'};base64,${att.base64}`;
		preview.appendChild(img);
	} else if (att.kind === 'pdf') {
		const badge = document.createElement('span');
		badge.className = 'dchat-attach-pdf-badge';
		badge.textContent = 'PDF';
		preview.appendChild(badge);
		if (att.previewDataUrl) {
			const img = document.createElement('img');
			img.alt = att.name || 'PDF preview';
			img.src = att.previewDataUrl;
			preview.appendChild(img);
		} else {
			const icon = document.createElement('span');
			icon.className = 'dchat-attach-icon';
			icon.textContent = '📄';
			preview.appendChild(icon);
		}
	} else if (att.kind === 'text') {
		const pre = document.createElement('pre');
		pre.textContent = textSnippet(att.text, 220) || att.name || '';
		preview.appendChild(pre);
	} else if (att.kind === 'video') {
		const icon = document.createElement('span');
		icon.className = 'dchat-attach-icon';
		icon.textContent = '🎬';
		preview.appendChild(icon);
	} else if (att.kind === 'audio') {
		const box = document.createElement('div');
		box.className = 'dchat-attach-audio';
		if (att.waveform) {
			const wave = document.createElement('img');
			wave.className = 'dchat-attach-wave';
			wave.alt = '';
			wave.src = att.waveform;
			box.appendChild(wave);
		} else {
			const icon = document.createElement('span');
			icon.className = 'dchat-attach-icon';
			icon.textContent = '🎵';
			box.appendChild(icon);
		}
		if (att.dataUrl) {
			const play = document.createElement('button');
			play.type = 'button';
			play.className = 'dchat-attach-play';
			play.textContent = '▶';
			play.title = 'Play';
			play.setAttribute('aria-label', 'Play audio');
			play.addEventListener('click', (e) => {
				e.preventDefault();
				e.stopPropagation();
				if (!thumb._gsAudio) {
					const audio = new Audio(att.dataUrl);
					audio.addEventListener('ended', () => stopThumbAudio(thumb));
					thumb._gsAudio = audio;
				}
				const audio = thumb._gsAudio;
				if (audio.paused) {
					document.querySelectorAll('.dchat-attach-thumb[data-kind="audio"]').forEach((el) => {
						if (el !== thumb) stopThumbAudio(el);
					});
					audio.play().then(() => {
						play.textContent = '❚❚';
						play.setAttribute('aria-label', 'Pause audio');
					}).catch(() => {});
				} else {
					audio.pause();
					play.textContent = '▶';
					play.setAttribute('aria-label', 'Play audio');
				}
			});
			box.appendChild(play);
		}
		preview.appendChild(box);
	} else {
		const icon = document.createElement('span');
		icon.className = 'dchat-attach-icon';
		icon.textContent = '📦';
		preview.appendChild(icon);
	}

	const meta = document.createElement('div');
	meta.className = 'dchat-attach-meta';
	const name = document.createElement('span');
	name.className = 'dchat-attachment-name';
	name.textContent = att.name || 'file';
	name.title = att.name || '';
	const sub = document.createElement('div');
	sub.className = 'dchat-attach-sub';
	const bits = [attachmentKindLabel(att), formatFileSize(att.size)].filter(Boolean);
	sub.textContent = bits.join(' · ');
	meta.append(name, sub);

	thumb.append(preview, meta);

	if (removable) {
		const remove = document.createElement('button');
		remove.type = 'button';
		remove.className = 'dchat-attachment-remove';
		remove.textContent = '×';
		remove.title = 'Remove';
		remove.setAttribute('aria-label', `Remove ${att.name || 'file'}`);
		remove.addEventListener('click', (e) => {
			e.preventDefault();
			e.stopPropagation();
			stopThumbAudio(thumb);
			if (onRemove) onRemove();
		});
		thumb.appendChild(remove);
	}
	return thumb;
}

function attachmentsFor(target) {
	return target === 'theme' ? pendingThemeAttachments : pendingAttachments;
}

function setAttachments(target, list) {
	if (target === 'theme') pendingThemeAttachments = list;
	else pendingAttachments = list;
}

function renderAttachmentList(target) {
	const list = attachmentsFor(target);
	const row = target === 'theme' ? dchatThemeAttachmentsRow : desktopAttachmentsRow;
	if (!row) return;
	row.innerHTML = '';
	row.hidden = list.length === 0;
	row.classList.toggle('dchat-attach-strip', true);
	for (const att of list) {
		row.appendChild(renderAttachmentThumb(att, {
			removable: true,
			onRemove: () => {
				setAttachments(target, attachmentsFor(target).filter((a) => a.id !== att.id));
				renderAttachmentList(target);
			}
		}));
	}
}

function renderAttachmentChips() {
	renderAttachmentList('scene');
}

function renderThemeAttachmentChips() {
	renderAttachmentList('theme');
}

async function addAttachmentsTo(fileList, target) {
	const dest = target === 'theme' ? 'theme' : 'scene';
	// Copy immediately: a <input type="file"> change handler may clear
	// input.value, which empties the live FileList mid-loop.
	const files = [...(fileList || [])];
	const blocked = dest === 'scene' ? rejectAvFiles(files, selectedBackend) : '';
	if (blocked) {
		updateStatus(blocked, 'error');
		return;
	}
	for (const file of files) {
		if (attachmentsFor(dest).length >= MAX_ATTACHMENTS) {
			updateStatus(`Only ${MAX_ATTACHMENTS} attachments at a time`, 'error');
			break;
		}
		const avKind = classifyAv(file.name, file.type);
		const avLimit = avKind === 'video' ? 80 * 1024 * 1024 : avKind === 'audio' ? 100 * 1024 * 1024 : MAX_ATTACHMENT_BYTES;
		if (file.size > avLimit) {
			updateStatus(`"${file.name}" is too large (max ${Math.round(avLimit / (1024 * 1024))}MB)`, 'error');
			continue;
		}
		try {
			const rec = await readFileAsAttachment(file);
			if (dest === 'theme' && rec.kind === 'image') {
				updateStatus(`Theme chat uses text, PDF, and other non-image files — skipped "${file.name}"`, 'error');
				continue;
			}
			if (attachmentsFor(dest).some((a) => a.name === rec.name && a.kind === rec.kind && a.size === rec.size)) continue;
			attachmentsFor(dest).push(rec);
			if (rec._enhance) {
				rec._enhance.then(() => {
					delete rec._enhance;
					renderAttachmentList(dest);
					if (dest === 'scene') renderDomChat();
				});
			}
		} catch (err) {
			updateStatus(`Couldn't read "${file.name}": ${err.message}`, 'error');
		}
	}
	renderAttachmentList(dest);
}

async function addAttachments(fileList) {
	return addAttachmentsTo(fileList, 'scene');
}

function filesFromDataTransfer(dt) {
	if (!dt) return [];
	if (dt.files && dt.files.length) return [...dt.files];
	const out = [];
	if (dt.items) {
		for (const item of dt.items) {
			if (item.kind === 'file') {
				const f = item.getAsFile();
				if (f) out.push(f);
			}
		}
	}
	return out;
}

function activeAttachTarget() {
	return (typeof chatSection !== 'undefined' && chatSection === 'theme') ? 'theme' : 'scene';
}

function initChatFileDrop() {
	const panel = document.getElementById('dchat-panel-chat');
	const windowEl = document.getElementById('desktop-chat');
	const bindEl = panel || windowEl;
	if (!bindEl) return;
	const hoverEls = [panel, windowEl].filter(Boolean);
	let dragDepth = 0;
	const setHover = (on) => {
		for (const el of hoverEls) el.classList.toggle('gs-attach-drop', on);
	};
	const onDragEnter = (e) => {
		if (!e.dataTransfer || ![...e.dataTransfer.types].includes('Files')) return;
		e.preventDefault();
		dragDepth += 1;
		setHover(true);
	};
	const onDragOver = (e) => {
		if (!e.dataTransfer || ![...e.dataTransfer.types].includes('Files')) return;
		e.preventDefault();
		e.dataTransfer.dropEffect = 'copy';
	};
	const onDragLeave = (e) => {
		if (!e.dataTransfer || ![...e.dataTransfer.types].includes('Files')) return;
		dragDepth = Math.max(0, dragDepth - 1);
		if (dragDepth === 0) setHover(false);
	};
	const onDrop = (e) => {
		if (!e.dataTransfer || ![...e.dataTransfer.types].includes('Files')) return;
		e.preventDefault();
		e.stopPropagation();
		dragDepth = 0;
		setHover(false);
		const files = filesFromDataTransfer(e.dataTransfer);
		if (files.length) addAttachmentsTo(files, activeAttachTarget());
	};
	// Bind to the chat panel when present so other tabs don't steal drops.
	bindEl.addEventListener('dragenter', onDragEnter);
	bindEl.addEventListener('dragover', onDragOver);
	bindEl.addEventListener('dragleave', onDragLeave);
	bindEl.addEventListener('drop', onDrop);
	document.getElementById('desktop-chat')?.addEventListener('paste', (e) => {
		const files = filesFromDataTransfer(e.clipboardData);
		if (!files.length) return;
		e.preventDefault();
		addAttachmentsTo(files, activeAttachTarget());
	});
}

// Shapes attached files into whatever the selected backend expects. Text
// files fold directly into the plain-text message (works identically for
// every backend); images need a backend-specific content shape, since
// Anthropic, OpenAI / xAI, and Ollama each represent an inline image differently.
function buildUserContent(userMessage, attachments, backend) {
	let text = userMessage;
	for (const att of attachments) text += contextTextForAttachment(att);

	const images = attachments.filter(a => a.kind === 'image');
	const recordings = attachments.filter(a => (a.kind === 'audio' || a.kind === 'video') && a.fileId);
	if (backendProvider(backend) === 'agent') {
		return { content: textForAgent(userMessage, text, attachments) };
	}
	if (images.length === 0 && recordings.length === 0) return { content: text };
	if (backendSupportsAv(backend) && recordings.length) {
		const parts = [{ type: 'text', text: text || '(see attached recording)' }];
		for (const att of images) parts.push({ type: 'image_url', image_url: { url: `data:${att.mediaType};base64,${att.base64}` } });
		for (const att of recordings) {
			if (att.kind === 'audio') parts.push({ type: 'input_audio', file_id: att.fileId });
			if (att.kind === 'video') parts.push({ type: 'input_video_reference', execution: 'server', file_id: att.fileId });
		}
		return { content: parts };
	}

	const provider = backendProvider(backend);
	if (provider === 'ollama') {
		// Ollama's /api/chat takes images as a separate per-message field
		// (raw base64, no "data:" prefix), not inline in content.
		return { content: text || '(see attached image)', images: images.map(a => a.base64) };
	}

	if (provider === 'gemini') {
		const parts = [{ text: text || '(see attached image)' }];
		for (const att of images) parts.push({ inlineData: { mimeType: att.mediaType, data: att.base64 } });
		return { content: parts };
	}

	// xAI's Chat Completions API is OpenAI-compatible, including image_url parts.
	if (provider === 'openai' || provider === 'xai') {
		const parts = [{ type: 'text', text: text || '(see attached image)' }];
		for (const att of images) {
			parts.push({ type: 'image_url', image_url: { url: `data:${att.mediaType};base64,${att.base64}` } });
		}
		return { content: parts };
	}

	// Claude models (Anthropic content-block shape)
	const parts = [{ type: 'text', text: text || '(see attached image)' }];
	for (const att of images) {
		parts.push({ type: 'image', source: { type: 'base64', media_type: att.mediaType, data: att.base64 } });
	}
	return { content: parts };
}

// Plain text for the external-agent transcript. Image bytes stay in the GS
// window; the paired tool is told they exist but does not receive them.
function textForAgent(userMessage, userContent, attachments) {
	let text = '';
	if (typeof userContent === 'string') text = userContent;
	else if (Array.isArray(userContent)) {
		for (const part of userContent) {
			if (typeof part === 'string') text += part;
			else if (part?.type === 'text' && part.text) text += part.text;
		}
	}
	if (!text) text = userMessage || '';
	const images = (attachments || []).filter(a => a.kind === 'image').length;
	if (images) text += `\n\n[${images} image(s) shown in the GS chat are not included inline.]`;
	return text;
}

// Show a model reply and run its vr-exec blocks. Shared by cloud backends and
// by a paired external agent (the poll loop delivers those replies).
async function applyModelReply(rawText, { turnEpoch, turnBackend, turnModel, userText } = {}) {
	if (turnEpoch !== sceneEpoch) return;
	const rebuildToken = sceneRebuildArmed;
	const rebuildCancelled = rebuildToken && rebuildToken !== sceneRebuildToken;
	sceneRebuildArmed = 0;
	const { displayText, codeBlocks } = parseVrExecBlocks(rawText);
	const shownBlocks = codeBlocks.slice();
	const contextStamp = GSContext.sessionStamp();
	const assistantRecord = () => ({
		raw: rawText, display: displayText, backend: turnBackend, model: turnModel,
		codeBlockCount: codeBlocks.length, executedBlocks: shownBlocks.slice(), userText
	});

	messages.push({ role: 'assistant', content: rawText });
	const replyBubble = { role: 'assistant', content: displayText, executedBlocks: shownBlocks };
	displayMessages.push(replyBubble);
	GSContext.recordAssistantTurn(assistantRecord());

	if (rebuildCancelled) {
		setSceneViewStatus('');
		updateStatus('Switched back', 'connected');
		renderDomChat();
		return;
	}
	if (rebuildToken && codeBlocks.length > 0) {
		clearUserObjects();
		executedCodeBlocks = [];
		if (activeScene) activeScene.codeBlocks = [];
		sceneEnv.dim = playbackSceneMode(sceneEnv.dim);
	}
	if (rebuildToken) setSceneViewStatus('');
	if (codeBlocks.length > 0) {
		let execCount = 0;
		let fixCount = 0;
		for (let i = 0; i < codeBlocks.length; i++) {
			const code = codeBlocks[i];
			if (turnEpoch !== sceneEpoch) {
				if (GSContext.sessionStamp() !== contextStamp) GSContext.recordAssistantTurn(assistantRecord());
				return;
			}
			const blockKey = sessionBlockKey(executedCodeBlocks.length);
			try {
				await executeVrCode(code, blockKey);
				executedCodeBlocks.push(code);
				execCount++;
			} catch (execErr) {
				console.error('vr-exec error:', execErr);
				displayMessages.push({
					role: 'assistant',
					content: `[Code error: ${execErr.message} — auto-fixing...]`
				});
				renderDomChat();

				const fix = await attemptAutoFix(code, execErr.message, execErr.stack, blockKey);
				if (turnEpoch !== sceneEpoch) return;
				if (fix.success) {
					executedCodeBlocks.push(fix.code);
					shownBlocks[i] = fix.code;
					replyBubble.executedBlocks = shownBlocks.slice();
					GSContext.reviseLastAssistantBlocks(shownBlocks);
					execCount++;
					fixCount++;
					displayMessages.push({
						role: 'assistant',
						content: `[Fixed after ${fix.attempts} attempt${fix.attempts > 1 ? 's' : ''}]`
					});
					GSContext.recordNote(`[Code error: ${execErr.message}. Auto-fixed after ${fix.attempts} attempt${fix.attempts > 1 ? 's' : ''}; fixed code:]\n${fix.code}`);
				} else {
					displayMessages.push({
						role: 'assistant',
						content: `[Auto-fix failed: ${fix.error}]`
					});
					GSContext.recordNote(`[Code error: ${execErr.message}. Auto-fix failed: ${fix.error}]`);
				}
			}
		}
		if (execCount > 0) {
			const fixNote = fixCount > 0 ? ` (${fixCount} auto-fixed)` : '';
			updateStatus(`Connected — ran ${execCount} block${execCount > 1 ? 's' : ''}${fixNote}`, 'connected');
			notifyCodeEditorExternalChange();
		} else {
			updateStatus('Connected', 'connected');
		}
	} else {
		updateStatus('Connected', 'connected');
	}
	try {
		const notes = await applyGsSettingText(rawText);
		for (const note of notes) {
			displayMessages.push({ role: 'assistant', mcpCall: { name: GS_SETTING_TOOL_NAME, args: note.args, result: note.text, error: !note.ok } });
		}
	} catch (err) { console.error('gs-setting block failed:', err); }
	renderSceneViewToggle();
	presentSceneAfterCode();
	if (GSContext.sessionStamp() !== contextStamp) GSContext.recordAssistantTurn(assistantRecord());
}

// ============================================================================
// Claude API Integration (via proxy server)
// ============================================================================

// Run one closed vr-exec body. The caller only passes a body whose fence has
// already closed, so a half-written block never reaches executeVrCode.
async function runStreamedVrBlock(code, index, shownBlocks, replyBubble, turnEpoch) {
	if (turnEpoch !== sceneEpoch) return { ran: false, fixed: false };
	const blockKey = sessionBlockKey(executedCodeBlocks.length);
	try {
		await executeVrCode(code, blockKey);
		executedCodeBlocks.push(code);
		notifyCodeEditorExternalChange();
		return { ran: true, fixed: false };
	} catch (execErr) {
		console.error('vr-exec error:', execErr);
		displayMessages.push({ role: 'assistant', content: `[Code error: ${execErr.message} — auto-fixing...]` });
		renderDomChat();
		const fix = await attemptAutoFix(code, execErr.message, execErr.stack, blockKey);
		if (turnEpoch !== sceneEpoch) return { ran: false, fixed: false };
		if (fix.success) {
			executedCodeBlocks.push(fix.code);
			shownBlocks[index] = fix.code;
			if (replyBubble) replyBubble.executedBlocks = shownBlocks.slice();
			displayMessages.push({ role: 'assistant', content: `[Fixed after ${fix.attempts} attempt${fix.attempts > 1 ? 's' : ''}]` });
			GSContext.recordNote(`[Code error: ${execErr.message}. Auto-fixed after ${fix.attempts} attempt${fix.attempts > 1 ? 's' : ''}; fixed code:]\n${fix.code}`);
			notifyCodeEditorExternalChange();
			return { ran: true, fixed: true };
		}
		displayMessages.push({ role: 'assistant', content: `[Auto-fix failed: ${fix.error}]` });
		GSContext.recordNote(`[Code error: ${execErr.message}. Auto-fix failed: ${fix.error}]`);
		return { ran: false, fixed: false };
	}
}

function pumpSceneSendQueue() {
	if (isLoading || sceneSendQueue.length === 0) return;
	const next = sceneSendQueue.shift();
	void sendMessage(next.text, next);
}

async function sendMessage(userMessage, queued) {
	const text = typeof userMessage === 'string' ? userMessage : '';
	let attachments;
	let bubbleShown = false;
	if (queued) {
		attachments = queued.attachments || [];
		bubbleShown = true;
	} else {
		if (!text.trim() && pendingAttachments.length === 0) return;
		try { applyPromptSceneMode(text); } catch (err) { console.error('scene mode decision failed:', err); }
		if (pendingAttachments.some((att) => att.kind === 'audio' || att.kind === 'video')) {
			if (!backendSupportsAv(selectedBackend)) {
				updateStatus(AV_UNSUPPORTED_MESSAGE, 'error');
				return;
			}
			try {
				updateStatus('Uploading recording...', '');
				await ensureAvUploaded(pendingAttachments);
			} catch (err) {
				updateStatus(err.message || 'Could not upload that recording.', 'error');
				return;
			}
		}
		// Fold attachments into this message, then clear the staging area - see
		// buildUserContent() for how each attachment kind/backend is shaped.
		attachments = pendingAttachments;
		pendingAttachments = [];
		renderAttachmentChips();
		if (isLoading) {
			displayMessages.push({
				role: 'user',
				content: text,
				attachments: attachments.slice()
			});
			sceneSendQueue.push({ text, attachments });
			renderDomChat();
			return;
		}
	}

	if (queued && attachments.some((att) => att.kind === 'audio' || att.kind === 'video') && backendSupportsAv(selectedBackend)) {
		try { await ensureAvUploaded(attachments); }
		catch (err) {
			updateStatus(err.message || 'Could not upload that recording.', 'error');
			return;
		}
	}
	const { content: userContent, images: ollamaImages } = buildUserContent(text, attachments, selectedBackend);
	const turnBackend = selectedBackend;
	const turnModel = getActiveModelDisplayName();
	// A reply that lands after another scene was loaded belongs to the old
	// scene's chat: drop it instead of adding it (and its code) to this one.
	const turnEpoch = sceneEpoch;
	GSContext.recordUserTurn({ text, attachments, backend: turnBackend, model: turnModel });

	// Add user message to both arrays. A queued send already drew its bubble.
	messages.push({ role: 'user', content: userContent, ...(ollamaImages ? { images: ollamaImages } : {}) });
	if (!bubbleShown) {
		displayMessages.push({
			role: 'user',
			content: text,
			attachments: attachments.slice()
		});
	}

	// Set loading state BEFORE rendering so the model-aware thinking indicator
	// is drawn immediately — otherwise it only appears on the next render (which
	// previously required a click/interaction to trigger).
	isLoading = true;
	sceneAbort = selectedBackend === 'agent' ? null : new AbortController();
	sceneStreamLive = false;
	streamCodePreview = null;
	syncRerunButton();
	syncSceneSendButtons();
	updateStatus('Sending...', '');
	renderDomChat();

	let keepLoading = false;
	let partialRaw = '';
	try {
		if (selectedBackend === 'agent') {
			const noted = withGsSettingsNote([{ role: 'user', content: textForAgent(text, userContent, attachments) }]);
			const agentText = typeof noted[0]?.content === 'string' ? noted[0].content : text;
			await sceneAgent().postUser(agentText, { turnEpoch, turnBackend, turnModel, userText: text });
			keepLoading = true;
			updateStatus('Waiting for external agent...', '');
			return;
		}
		const notedUser = withGsSettingsNote([{ role: 'user', content: textForAgent(text, userContent, attachments) }]);
		if (typeof notedUser[0]?.content === 'string') sceneAgent()?.mirror('user', notedUser[0].content);

		const scenePayload = () => withGsSettingsNote(messages.map(m => {
			if (m.role === 'tool') return { role: 'tool', toolCallId: m.toolCallId, name: m.name, content: m.content, isError: !!m.isError };
			if (m.toolCalls) return { role: 'assistant', content: m.content, toolCalls: m.toolCalls };
			return { role: m.role, content: m.content, ...(m.images ? { images: m.images } : {}) };
		}));
		const mcpTools = () => sceneToolDefs(enabledToolDefs());
		const signal = sceneAbort.signal;
		async function* sceneEvents() {
			if (selectedBackend === 'ollama') {
				yield* iterateOllamaChat(
					ChatPrompt.effectivePrompt() || cachedPrompts?.systemPrompt || '',
					scenePayload(),
					selectedOllamaModel,
					16384,
					mcpTools(),
					signal
				);
				return;
			}
			const response = await fetch('/api/chat', {
				method: 'POST',
				signal,
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					messages: scenePayload(),
					backend: selectedBackend,
					tools: mcpTools(),
					stream: true,
					...ChatPrompt.requestFields()
				})
			});
			yield* iterateNormalizedSse(response, signal);
		}

		let steps = 0;
		let usedGsSetting = false;
		let finalRaw = '';
		let finalBubble = null;
		let finalBlocks = null;
		let execCount = 0;
		let fixCount = 0;
		let rebuildState = null;
		const armRebuild = () => {
			if (rebuildState) return rebuildState.ok;
			const rebuildToken = sceneRebuildArmed;
			const rebuildCancelled = rebuildToken && rebuildToken !== sceneRebuildToken;
			sceneRebuildArmed = 0;
			if (rebuildCancelled) {
				setSceneViewStatus('');
				updateStatus('Switched back', 'connected');
				rebuildState = { ok: false };
				return false;
			}
			if (rebuildToken) {
				clearUserObjects();
				executedCodeBlocks = [];
				if (activeScene) activeScene.codeBlocks = [];
				sceneEnv.dim = playbackSceneMode(sceneEnv.dim);
				setSceneViewStatus('');
			}
			rebuildState = { ok: true };
			return true;
		};

		const cutoffNote = (reason) => reason === 'max_tokens'
			? 'The reply was cut off before the code block finished (the model hit its output limit), so it was not run.'
			: 'The reply ended before the code block was closed, so it was not run.';
		const sceneReplyDisplay = (text, reason) => {
			const shown = liveSceneDisplay(text) || text;
			if (!openVrExecPreview(text)) return shown;
			return `${shown}\n\n${cutoffNote(reason)}`;
		};
		let turnStop = null;

		while (steps <= MCP_MAX_STEPS) {
			if (turnEpoch !== sceneEpoch || signal.aborted) break;
			const shownBlocks = [];
			const fenceQueue = createVrExecQueue();
			let bubble = null;
			let raw = '';
			let execChain = Promise.resolve();
			const toolCalls = [];
			let stopReason = null;
			const paint = () => {
				if (!bubble) return;
				bubble.content = liveSceneDisplay(bubble.raw);
				streamCodePreview = openVrExecPreview(bubble.raw);
				sceneStreamLive = true;
				// Theme chat writes each token into the existing bubble. Rebuilding
				// the whole transcript on every token makes Scene replies look like
				// they arrived in one lump, especially while a vr-exec fence is open.
				const liveText = desktopChatMessages?.querySelector('.dchat-msg.assistant.streaming .dchat-msg-text');
				if (liveText) {
					fillChatBubbleText(liveText, bubble.content, bubble.executedBlocks, bubble.execBlockUi);
					desktopChatMessages.scrollTop = desktopChatMessages.scrollHeight;
				} else renderDomChat();
				syncCodeEditorFromState({ force: false });
			};
			for await (const event of sceneEvents()) {
				if (turnEpoch !== sceneEpoch) return;
				if (signal.aborted) break;
				if (event.type === 'delta' && event.text) {
					if (!bubble) {
						bubble = { role: 'assistant', content: '', raw: '', executedBlocks: shownBlocks, streaming: true, execBlockUi: Object.create(null) };
						displayMessages.push(bubble);
					}
					bubble.raw += event.text;
					raw = bubble.raw;
					partialRaw = raw;
					const fresh = fenceQueue.fresh(bubble.raw);
					paint();
					for (const code of fresh) {
						if (!armRebuild()) continue;
						const index = shownBlocks.length;
						shownBlocks.push(code);
						execChain = execChain.then(async () => {
							if (signal.aborted || turnEpoch !== sceneEpoch) return;
							const result = await runStreamedVrBlock(code, index, shownBlocks, bubble, turnEpoch);
							if (result.ran) execCount++;
							if (result.fixed) fixCount++;
							paint();
						});
					}
					if (fresh.length) await execChain;
				} else if (event.type === 'tool_call' && event.name && event.arguments && typeof event.arguments === 'object') {
					toolCalls.push({ id: event.id || event.name, name: event.name, arguments: event.arguments });
				} else if (event.type === 'done') {
					if (event.stopReason) stopReason = event.stopReason;
				} else if (event.type === 'error') {
					throw new Error(event.message || 'The model stream failed.');
				}
			}
			await execChain;
			presentSceneAfterCode();
			streamCodePreview = null;
			if (stopReason) turnStop = stopReason;
			if (bubble) {
				bubble.streaming = false;
				bubble.content = sceneReplyDisplay(bubble.raw, stopReason);
				bubble.executedBlocks = shownBlocks.slice();
			}
			sceneStreamLive = false;
			if (toolCalls.length && steps < MCP_MAX_STEPS) {
				steps++;
				messages.push({ role: 'assistant', content: raw, toolCalls });
				for (const call of toolCalls) {
					if (signal.aborted || turnEpoch !== sceneEpoch) break;
					let resultText = '';
					let isError = false;
					try {
						const ran = call.name === GS_SETTING_TOOL_NAME
							? await runSceneTool(call.arguments)
							: await callEnabledTool(call.name, call.arguments);
						if (call.name === GS_SETTING_TOOL_NAME) usedGsSetting = true;
						resultText = ran.text || '';
						isError = !!ran.isError;
					} catch (err) {
						resultText = err.message || 'The tool call failed.';
						isError = true;
					}
					displayMessages.push({ role: 'assistant', mcpCall: { name: call.name, args: call.arguments, result: resultText, error: isError } });
					messages.push({ role: 'tool', toolCallId: call.id, name: call.name, content: resultText, isError });
					try { GSContext.recordNote(`MCP ${call.name}: ${String(resultText).slice(0, 200)}`); } catch { /* context log is optional */ }
					renderDomChat();
				}
				if (signal.aborted) break;
				updateStatus('Using a tool…', '');
				sceneStreamLive = false;
				renderDomChat();
				continue;
			}
			finalRaw = raw || (toolCalls.length ? 'Stopped after too many tool calls.' : (bubble ? raw : 'No response'));
			finalBubble = bubble;
			finalBlocks = shownBlocks;
			break;
		}
		if (turnEpoch !== sceneEpoch) return;
		if (signal.aborted) {
			for (const msg of displayMessages) if (msg.streaming) msg.streaming = false;
			if (partialRaw) messages.push({ role: 'assistant', content: partialRaw });
			updateStatus('Stopped', '');
			return;
		}
		if (!finalRaw) finalRaw = 'No response';
		if (!usedGsSetting && finalRaw) {
			try {
				const notes = await applyGsSettingText(finalRaw);
				for (const note of notes) {
					displayMessages.push({ role: 'assistant', mcpCall: { name: GS_SETTING_TOOL_NAME, args: note.args, result: note.text, error: !note.ok } });
				}
			} catch (err) { console.error('gs-setting block failed:', err); }
		}
		messages.push({ role: 'assistant', content: finalRaw });
		const displayText = sceneReplyDisplay(finalRaw, turnStop) || finalRaw;
		if (!finalBubble) displayMessages.push({ role: 'assistant', content: displayText, executedBlocks: finalBlocks || [] });
		else finalBubble.content = displayText;
		GSContext.recordAssistantTurn({
			raw: finalRaw, display: displayText, backend: turnBackend, model: turnModel,
			codeBlockCount: (finalBlocks || []).length, executedBlocks: finalBlocks || [],
			userText: text
		});
		if (fixCount) GSContext.reviseLastAssistantBlocks(finalBlocks || []);
		if (openVrExecPreview(finalRaw)) {
			updateStatus(`Error: ${cutoffNote(turnStop)}`, 'error');
		} else if (execCount > 0) {
			const fixNote = fixCount > 0 ? ` (${fixCount} auto-fixed)` : '';
			updateStatus(`Connected — ran ${execCount} block${execCount > 1 ? 's' : ''}${fixNote}`, 'connected');
		} else updateStatus('Connected', 'connected');
		notifyCodeEditorExternalChange();
		renderSceneViewToggle();
		sceneAgent()?.mirror('assistant', finalRaw);
	} catch (error) {
		if (isAbortError(error) || sceneAbort?.signal.aborted) {
			if (turnEpoch !== sceneEpoch) return;
			for (const msg of displayMessages) if (msg.streaming) msg.streaming = false;
			if (partialRaw && messages[messages.length - 1]?.content !== partialRaw) messages.push({ role: 'assistant', content: partialRaw });
			updateStatus('Stopped', '');
			return;
		}
		console.error('Chat error:', error);
		if (turnEpoch !== sceneEpoch) return;
		updateStatus(`Error: ${error.message}`, 'error');
		const errMsg = `Error: ${error.message}`;
		messages.push({ role: 'assistant', content: errMsg });
		displayMessages.push({ role: 'assistant', content: errMsg });
		GSContext.recordAssistantTurn({ raw: errMsg, display: errMsg, backend: turnBackend, model: turnModel, error: true, userText: text });
	} finally {
		if (!keepLoading) {
			isLoading = false;
			sceneAbort = null;
			sceneStreamLive = false;
			streamCodePreview = null;
			syncSceneSendButtons();
			renderDomChat();
			pumpSceneSendQueue();
		}
		syncRerunButton();
	}
}

// Creation context (chat log + info log saved with scenes): see creationContext.js.
GSContext.initCreationContext({
	appVersion: GS_VERSION,
	getSettings: () => ({
		environment: { ...sceneEnv, lib: currentSceneLib() },
		dependencies: GS_DEPS ? GS_DEPS.list.map(d => ({ id: d.id, name: d.name, version: d.version, enabled: GS_DEPS.isEnabled(d.id) })) : [],
		backend: selectedBackend,
		model: getActiveModelDisplayName(),
		locomotion: locomotionMode
	}),
	getSettingsNote: () => buildGsSettingsNote(),
	getLibraryFiles: () => [],
	getSceneName: () => activeScene?.name || 'Current session',
	// Restored history goes into both arrays: `messages` is what the next
	// /api/chat request sends, `displayMessages` is drawn on desktop and in VR.
	appendChatHistory: (apiMsgs, displayMsgs) => {
		if (apiMsgs.length) {
			const last = messages[messages.length - 1];
			if (last && last.role === 'user') messages.push({ role: 'assistant', content: '(Continuing below with the creation history of a loaded scene.)' });
			messages.push(...apiMsgs);
		}
		displayMessages.push(...displayMsgs);
		renderDomChat();
	},
	pushChatNote: (text) => {
		displayMessages.push({ role: 'assistant', content: text, history: true, historyMarker: true });
		renderDomChat();
	},
	updateStatus: (t, c) => updateStatus(t, c),
	isXrActive: () => xrSessionActive() || !!mobileXRMode,
	isDisplayOnly: () => displayOnlyMode
});
window.GSContext = GSContext; // console / test access

// Community scene merge (see communityMerge.js). The AI call uses the same
// backend path as the scene chat; the result is installed as a new scene.
async function callSceneChatBackend(apiMessages) {
	if (selectedBackend === 'agent') {
		const last = [...apiMessages].reverse().find(m => m.role === 'user');
		const text = typeof last?.content === 'string' ? last.content : 'Merge these scenes.';
		const noted = withGsSettingsNote([{ role: 'user', content: text }]);
		const prompt = typeof noted[0]?.content === 'string' ? noted[0].content : text;
		return await sceneAgent().waitForAssistant('user', `Community scene merge. Reply with vr-exec code for the merged scene.\n\n${prompt}`);
	}
	if (selectedBackend === 'ollama') {
		const data = await callOllamaDirect(ChatPrompt.effectivePrompt() || cachedPrompts?.systemPrompt || '', withGsSettingsNote(apiMessages), selectedOllamaModel);
		return data.content[0]?.text || '';
	}
	const response = await fetch('/api/chat', {
		method: 'POST',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify({ messages: withGsSettingsNote(apiMessages), backend: selectedBackend, ...ChatPrompt.requestFields() })
	});
	const text = await response.text();
	let data;
	try { data = JSON.parse(text); } catch { throw new Error(`Server returned non-JSON (${response.status}): ${text.slice(0, 120)}`); }
	if (!response.ok) throw new Error(data.error || `API error: ${response.status}`);
	return data.content?.[0]?.text || '';
}

GSMerge.initCommunityMerge({
	getCommunityScenes: () => communityScenesCache,
	getModelSelect: () => desktopModelSelect,
	getModelLabel: () => getActiveModelDisplayName(),
	loadContext: (data) => GSContext.loadContextForScene(data),
	isDisplayOnly: () => displayOnlyMode,
	// Merging copies a scene's code: only for scenes with exports allowed (or our own).
	canMergeScene: (cs) => cs?.allowExport !== false || !!ownerKeyFor(cs?.id),
	parseVrExecBlocks: (text) => parseVrExecBlocks(text),
	callChat: async (apiMessages) => {
		isLoading = true;
		syncRerunButton();
		renderDomChat();
		try { return await callSceneChatBackend(apiMessages); } finally { isLoading = false; renderDomChat(); syncRerunButton(); }
	},
	// The merged scene replaces the active scene (and its chat); neither
	// original is touched. Failing blocks go through the normal auto-fix
	// (asset tokens keep base64 out of the fix call).
	installMergedScene: async ({ name, codeBlocks, mergedFrom, tokenize, expand }) => {
		const sc = { id: Date.now().toString(36) + Math.random().toString(36).slice(2, 8), name, thumbnail: '', codeBlocks: [], createdAt: new Date().toISOString(), mergedFrom };
		setActiveScene(sc);
		let fixed = 0, failed = 0;
		for (const code of codeBlocks) {
			// Run under the scene's block key (PR #3 hot reload): the Code tab
			// then knows each block and won't re-run unchanged ones.
			const blockKey = sceneBlockKey(sc, sc.codeBlocks.length);
			try {
				await executeVrCode(code, blockKey);
				sc.codeBlocks.push(code);
			} catch (err) {
				console.error('merged block error:', err);
				teardownBlock(_blockRuntimes.get(blockKey)); // drop what the failed run made
				const fix = await attemptAutoFix(tokenize(code), err.message, err.stack, blockKey);
				if (fix.success) {
					const stored = expand(fix.code);
					sc.codeBlocks.push(stored);
					// The fix ran tokenized; record the stored text so hot reload sees it unchanged.
					const rt = _blockRuntimes.get(blockKey);
					if (rt) rt.code = stored;
					fixed++;
				}
				else {
					// Dropped: free the key so the next block starts clean.
					teardownBlock(_blockRuntimes.get(blockKey));
					_blockStates.delete(blockKey);
					failed++;
				}
			}
		}
		renderDomSceneList();
		notifyCodeEditorExternalChange();
		return { sceneId: sc.id, fixed, failed };
	},
	appendChat: (apiMsgs, displayMsgs) => {
		messages.push(...apiMsgs);
		displayMessages.push(...displayMsgs);
		renderDomChat();
	},
	recordMerge: (info) => {
		GSContext.recordUserTurn({ text: info.userText, backend: selectedBackend, model: getActiveModelDisplayName() });
		GSContext.recordAssistantTurn({ raw: info.raw, display: info.display, backend: selectedBackend, model: getActiveModelDisplayName(), executedBlocks: info.executedBlocks });
		GSContext.recordMerge(info);
	},
	updateStatus: (t, c) => updateStatus(t, c)
});
window.GSMerge = GSMerge; // console / test access

function updateStatus(text, className) {
	// Keep the text/class on #status for anything that reads it. The element
	// stays hidden (see index.html); the head-locked HUD badge is not drawn.
	if (statusElement) {
		statusElement.textContent = text;
		statusElement.className = className || '';
	}
}

// Hide/show the VR menu (headset) or the menu window (windowed view). In a
// headset the head-locked HUD stays so the UI can always be brought back; in
// the windowed view a Show UI button appears after minimize and does the same.
function setUiCollapsed(collapsed) {
	if (displayOnlyMode) collapsed = true;
	uiCollapsed = collapsed;
	const immersive = renderer.xr.isPresenting;
	if (immersive) {
		applyXrPanelVisibility(true);
	} else {
		setDesktopChatMinimized(collapsed);
	}

	updateUiToggleDOM();
	updateStatus(collapsed ? 'UI hidden' : '', '');
	placeRefocusButton();
}

function toggleUi() {
	setUiCollapsed(!uiCollapsed);
}

function updateUiToggleDOM() {
	// Page-level button: only "Show UI", and only while the menu is hidden.
	// The menu window's '_' button is what hides it. The in-headset HUD
	// toggle still switches between Hide UI and Show UI.
	const btn = document.getElementById('ui-toggle');
	if (btn) {
		btn.textContent = 'Show UI';
		btn.hidden = !uiCollapsed || displayOnlyMode;
		if (!btn.hidden) uiToggleDrag?.place();
	}
	const vrBtn = document.getElementById('gs-vr-hud-toggle');
	if (vrBtn) {
		vrBtn.textContent = uiCollapsed ? 'Show UI' : 'Hide UI';
		vrBtn.setAttribute('aria-pressed', uiCollapsed ? 'true' : 'false');
	}
}

// ============================================================================
// Locomotion (left thumbstick = move, right thumbstick = turn)
// ============================================================================
// Modes cycle Off → Planar → Free-roam:
//   • off    — thumbsticks scroll whatever VR window content is under that hand's ray.
//   • planar — left stick moves on the horizontal plane (in/out + strafe)
//              relative to camera yaw; no vertical from the left stick.
//   • free   — left stick uses the same level yaw translation; vertical
//              (right stick / Q/E) follows the camera's tilted local up.
// Right stick left/right yaws around world up (0, 1, 0), not the camera's tilted local up, in both movement modes, orbiting the camera world position so the view origin stays put.
const _locoQuat = new THREE.Quaternion();
const _locoRigQuat = new THREE.Quaternion();
const _locoForward = new THREE.Vector3();
const _locoRight = new THREE.Vector3();
const _locoMove = new THREE.Vector3();
const _locoHead = new THREE.Vector3();
const _LOCO_UP = new THREE.Vector3(0, 1, 0);

function setLocomotionMode(mode) {
	if (mode !== 'off' && mode !== 'planar' && mode !== 'free') return null;
	locomotionMode = mode;
	// The desktop dropdown has no "off" option, so leave it on the last nav
	// type when the VR grip cycles to off.
	if (dchatNavType && mode !== 'off') dchatNavType.value = mode;
	const label = mode === 'off' ? 'Locomotion off — thumbsticks scroll'
		: mode === 'planar' ? 'Locomotion: First Person (left move/turn · right stick turn/height)'
		: 'Locomotion: WASD/free-fly (left move/turn · right stick turn/height)';
	updateStatus(label, mode === 'off' ? '' : 'connected');
	renderDomEnv();
	return mode;
}
window.gsLocomotion = {
	get: () => locomotionMode,
	set: setLocomotionMode,
};

function cycleLocomotionMode() {
	setLocomotionMode(locomotionMode === 'off' ? 'planar' : locomotionMode === 'planar' ? 'free' : 'off');
}

dchatNavType?.addEventListener('change', () => {
	setLocomotionMode(dchatNavType.value);
});

const _locoUpLocal = new THREE.Vector3();

// Movement math for the VR thumbsticks and Cardboard hold-to-walk. mx/my
// are strafe/forward (-1..1, forward = negative my to match "push stick up
// = forward"), rx is yaw turn, ry is vertical (-1..1, positive = up).
// refCamera supplies the facing direction (xrCam in VR, `camera` in Cardboard).
//
// Both nav types: forward/back is the camera look direction with pitch
// removed (projected onto world XZ, so yaw around world up, level with the
// ground). Strafe is perpendicular to that level forward, also on XZ.
// Looking up or down does not fly you along the view ray.
// 'planar' (First Person): vertical (Q/E, right stick) is world up.
// 'free' (WASD): vertical is the camera's own local up, which tilts with pitch.
function applyLocomotionInput(dt, refCamera, mx, my, rx, ry) {
	if (!player || locomotionMode === 'off' || dt <= 0) return;

	if (mx !== 0 || my !== 0 || ry !== 0) {
		if (renderer.xr.isPresenting && viewOffset) {
			const xrCam = renderer.xr.getCamera();
			_locoQuat.copy(xrCam.quaternion);
			viewOffset.getWorldQuaternion(_locoRigQuat);
			_locoQuat.premultiply(_locoRigQuat);
		} else {
			refCamera.getWorldQuaternion(_locoQuat);
		}
		// View forward (camera local -Z), then pitch 0: keep only the XZ
		// projection so translation follows yaw, not look up/down.
		_locoForward.set(0, 0, -1).applyQuaternion(_locoQuat);
		const lookY = _locoForward.y;
		_locoForward.y = 0;
		if (_locoForward.lengthSq() < 1e-8) {
			// Look is parallel to world up, so the XZ projection vanished.
			// Camera up still carries yaw: it points opposite the heading
			// when looking up, and along the heading when looking down.
			_locoForward.set(0, 1, 0).applyQuaternion(_locoQuat);
			_locoForward.y = 0;
			if (lookY > 0) _locoForward.negate();
		}
		if (_locoForward.lengthSq() < 1e-8) _locoForward.set(0, 0, -1);
		_locoForward.normalize();
		// Level strafe: right = forward × worldUp (Y-up, camera looks down -Z).
		_locoRight.crossVectors(_locoForward, _LOCO_UP).normalize();
		let upVec;
		if (locomotionMode === 'planar') {
			upVec = _LOCO_UP; // global up - height is set by Q/E, unaffected by view direction
		} else {
			upVec = _locoUpLocal.set(0, 1, 0).applyQuaternion(_locoQuat); // local up - tilts with your view
		}
		_locoMove.set(0, 0, 0)
			.addScaledVector(_locoForward, -my) // push up = forward
			.addScaledVector(_locoRight, mx)    // push right = strafe right
			.addScaledVector(upVec, ry)          // Q/push right-stick up = ascend
			.multiplyScalar(MOVE_SPEED * dt);
		player.position.add(_locoMove);
	}

	// Turn (right stick x / no keyboard equivalent). Yaw around world up
	// (0, 1, 0), not the camera's tilted local up, orbiting the camera world
	// position so the view origin stays put and the rig turns around it.
	// Desktop never sends rx.
	if (rx !== 0) {
		const angle = -rx * TURN_SPEED * dt;
		camera.getWorldPosition(_locoHead);
		player.position.sub(_locoHead).applyAxisAngle(_LOCO_UP, angle).add(_locoHead);
		player.rotateOnWorldAxis(_LOCO_UP, angle);
	}
}

function updateLocomotion(dt, session, claimedSticks = null) {
	if (!player || locomotionMode === 'off' || dt <= 0) return;

	const xrCam = renderer.xr.getCamera();
	// Holding the origin gizmo: the controllers rotate the scene, not you.
	if (vrGizmoGrab) return;
	// Holding an imported model: sticks scale it (or do nothing) instead of moving you.
	if (window.gsModelImport?.xr?.isGrabbing?.()) return;
	// Listening for a VR binding (Controls tab): the controllers don't move you.
	if (gsPadXrBindings.capture.busy === 'xr') return;
	// Per hand: thumbstick (per-axis deadzone) and buttons. A stick that is
	// scrolling a VR window (stickScrollVrWindow) or that a scene binding
	// (Custom Controls / camera mode) owns reads 0; so do the buttons of a
	// hand pointing at a window or that a scene binding owns.
	const hands = {};
	for (const source of session.inputSources) {
		const gp = source.gamepad, h = source.handedness;
		if (!gp || !gp.axes || (h !== 'left' && h !== 'right')) continue;
		const axes = gp.axes;
		const stickFree = !_stickOwnedByWindow[h] && !(claimedSticks && claimedSticks.has(h));
		const ax = stickFree ? (axes.length >= 4 ? axes[2] : (axes[0] || 0)) : 0;
		const ay = stickFree ? (axes.length >= 4 ? axes[3] : (axes[1] || 0)) : 0;
		hands[h] = {
			x: Math.abs(ax) > THUMBSTICK_DEADZONE ? ax : 0,
			y: Math.abs(ay) > THUMBSTICK_DEADZONE ? ay : 0,
			buttons: gp.buttons || [],
			buttonsFree: !gsXrInput._rayOnWindow[h]
		};
	}
	// What each locomotion direction is bound to in the current camera style
	// (Controls → Camera, VR column; default: left stick moves, right stick
	// turns ←/→ and changes height ↑/↓).
	const scheme = xrClaimsCache;
	const val = (b) => {
		if (!b) return 0;
		const st = xrStickOf(b);
		if (st) {
			const o = hands[st.hand];
			if (!o) return 0;
			return Math.max(0, st.dir === 'Up' ? -o.y : st.dir === 'Down' ? o.y : st.dir === 'Left' ? -o.x : o.x);
		}
		const bt = xrButtonOf(b);
		const o = bt && hands[bt.hand];
		if (!o || !o.buttonsFree || (scheme && scheme.xrButtons.has(`${bt.hand}:${bt.index}`))) return 0;
		const btn = o.buttons[bt.index];
		return !btn ? 0 : (btn.pressed && !btn.value ? 1 : btn.value || 0);
	};
	const loco = locomotionBindings();
	const mx = val(loco.right) - val(loco.left);
	const my = val(loco.back) - val(loco.forward);
	const rx = val(loco.turnRight) - val(loco.turnLeft);
	const ry = val(loco.up) - val(loco.down);
	applyLocomotionInput(dt, xrCam, mx, my, rx, ry);
}
/** { forward, back, left, right, turnLeft, turnRight, up, down } → VR binding, for the current camera style. */
function locomotionBindings() {
	const style = cameraControls.mode;
	if (!CONTROLLER_STYLES[style]) return DEFAULT_LOCOMOTION;
	const out = {};
	for (const r of CONTROLLER_STYLES[style]) if (r.loco) out[r.loco] = gsPadXrBindings.getStock(style, 'xr', r.id);
	return out;
}

// ============================================================================
// Controls tab: desktop/phone camera mode. The stock three.js controls from
// cameraControls.js, never used during an XR session or Cardboard (they drive
// the camera themselves) and disabled while typing into a text field.
//   map (default) MapControls around the scene origin · orbit OrbitControls ·
//   fly FlyControls · firstperson PointerLockControls with the pointerlock
//   example's WASD · off nothing.
// Saved values from 0.976 and earlier map orbit → orbit, free → firstperson,
// off → off. A later-removed Trackball value falls back to Map.
// ============================================================================
const CAMERA_CONTROL_STORAGE_KEY = 'gs.cameraControlMode';

// Render distance: make the desktop/phone view draw everything VR draws.
// VR's far plane is RENDER_FAR metres from the headset, which starts at the
// player rig's eye (RENDER_EYE_HEIGHT above the rig). The windowed camera hangs
// in the same rig but usually not at the eye: it starts 4 m behind it, and
// Orbit / Map zoom it further out while Fly / First person move it. With the same far value the
// desktop used to clip what VR still shows, so outside XR the far plane is
// pushed out by the camera's distance from the VR eye. With the camera at the
// eye that is exactly RENDER_FAR. VR and Cardboard use the far value as is.
// Near stays RENDER_NEAR everywhere.
// Scene code may still set camera.far / camera.near itself (e.g. a huge
// landscape). The new value then becomes the shared base for desktop and VR.
//
// On top of that the far plane always reaches the whole scene (sceneFit.js):
// far = max(the value above, distance from the camera to the far side of all
// scene content and every sky / HDRI dome × FAR_MARGIN), so nothing is clipped
// by render distance. The fit value moves in ~9% steps so a moving headset does
// not call XRSession.updateRenderState every frame (three.js copies
// camera.near/far into depthNear/depthFar whenever they change). Very large
// scenes raise near a little (far / 100000, at most 0.5 m) to keep depth
// precision; scenes under 10 km keep near 0.1.
let renderFarBase = RENDER_FAR;
let renderFarApplied = RENDER_FAR;
let renderNearBase = RENDER_NEAR;
let renderNearApplied = RENDER_NEAR;
try {
	const savedFar = localStorage.getItem(RENDER_DISTANCE_STORAGE_KEY);
	const n = savedFar != null ? clampRenderDistance(savedFar) : null;
	if (n != null) renderFarBase = n;
} catch { /* storage blocked */ }
const RENDER_NEAR_MAX = 0.5;
const RENDER_DEPTH_RATIO = 100000;
const _fitViewer = new THREE.Vector3();
const sceneFit = createSceneFit({
	scene,
	getRoots: () => userContentRoots(),
	exclude: (obj) => obj === arPlacementMarker || systemObjectIds.has(obj.uuid) || menuPriorityRoots.includes(obj),
	extraDomes: () => (vrSkybox ? [vrSkybox] : [])
});
/** Viewer position for the fit: the headset in VR, else the windowed camera. */
function sceneFitViewer() {
	if (renderer.xr.isPresenting) renderer.xr.getCamera().getWorldPosition(_fitViewer);
	else camera.getWorldPosition(_fitViewer);
	return _fitViewer;
}
function quantizeFar(d) {
	return d > 0 ? Math.pow(2, Math.ceil(Math.log2(d) * 8) / 8) : 0;
}
function sceneFitFar() {
	return quantizeFar(sceneFit.requiredFar(sceneFitViewer()));
}
const _renderEye = new THREE.Vector3();
const _renderCamPos = new THREE.Vector3();
function desktopRenderFarOffset() {
	if (renderer.xr.isPresenting || mobileXRMode || !player) return 0;
	player.updateWorldMatrix(true, false);
	_renderEye.set(0, RENDER_EYE_HEIGHT, 0);
	player.localToWorld(_renderEye);
	camera.getWorldPosition(_renderCamPos);
	return _renderCamPos.distanceTo(_renderEye);
}
function setRenderDistance(v, { persist = true } = {}) {
	const n = clampRenderDistance(v);
	if (n == null) return renderFarBase;
	// Don't treat the current applied far as a scene-code change when the
	// Environment tab (or a loaded scene) sets a new base.
	renderFarApplied = camera.far;
	renderFarBase = n;
	syncRenderDistance();
	if (persist) {
		try {
			if (n === RENDER_FAR) localStorage.removeItem(RENDER_DISTANCE_STORAGE_KEY);
			else localStorage.setItem(RENDER_DISTANCE_STORAGE_KEY, String(n));
		} catch { /* storage blocked */ }
	}
	syncRenderDistanceInput();
	if (renderer?.xr?.isPresenting) vrWindows?.byName('menu')?.markDirty();
	return n;
}

function syncRenderDistanceInput() {
	const input = document.getElementById('dchat-render-distance-input');
	if (!input || document.activeElement === input) return;
	const v = renderFarBase;
	const shown = Number.isInteger(v) ? String(v) : String(Math.round(v * 1000) / 1000);
	if (input.value !== shown) input.value = shown;
	input.classList.remove('invalid');
	input.setAttribute('aria-valuenow', String(v));
}

function applySceneRenderDistance(data) {
	if (!data || data.renderDistance == null || data.renderDistance === '') return;
	const n = clampRenderDistance(data.renderDistance);
	if (n != null) setRenderDistance(n);
}

function renderDistanceForScene() {
	return renderFarBase !== RENDER_FAR ? { renderDistance: renderFarBase } : {};
}

function syncRenderDistance() {
	if (camera.far !== renderFarApplied) {
		renderFarBase = camera.far; // changed by scene code
		syncRenderDistanceInput();
	}
	if (camera.near !== renderNearApplied) renderNearBase = camera.near;
	const far = Math.max(renderFarBase + desktopRenderFarOffset(), sceneFitFar());
	const near = Math.max(renderNearBase, Math.min(RENDER_NEAR_MAX, far / RENDER_DEPTH_RATIO));
	if (far !== camera.far || near !== camera.near) {
		camera.far = far;
		camera.near = near;
		camera.updateProjectionMatrix();
	}
	renderFarApplied = far;
	renderNearApplied = near;
}
/**
 * Fit sky / HDRI domes and the render distance to the scene now (it also runs
 * by itself a few times a second). Scene code calls this after building a
 * scene; returns the content bounds and the fitted domes.
 */
function fitSceneNow() {
	const info = sceneFit.update(sceneFitViewer());
	sceneFit.fogFarFor(_fitViewer);
	syncRenderDistance();
	return { ...info, far: camera.far, near: camera.near };
}
window.gsFitScene = fitSceneNow;
window.gsSceneFit = {
	fit: fitSceneNow,
	info: () => ({ ...sceneFit.info(), far: camera.far, near: camera.near, requiredFar: sceneFit.requiredFar(sceneFitViewer()) }),
	domeMargin: DOME_MARGIN,
	farMargin: FAR_MARGIN
};
window.gsRenderDistance = {
	get near() { return camera.near; },
	/** Far distance from the viewer in VR (and the desktop base). */
	get far() { return renderFarBase; },
	set far(v) { setRenderDistance(v); },
	set: (v, opts) => setRenderDistance(v, opts),
	/** Far plane the windowed camera uses right now (base + offset from the VR eye). */
	get desktopFar() { return renderFarBase + desktopRenderFarOffset(); },
	/** Far distance that reaches all scene content and domes from the viewer (sceneFit.js). */
	get sceneFar() { return sceneFitFar(); },
	defaults: { near: RENDER_NEAR, far: RENDER_FAR },
	min: RENDER_FAR_MIN,
	max: RENDER_FAR_MAX,
	forScene: renderDistanceForScene,
	applyFromScene: applySceneRenderDistance
};

let modelTransformDragging = false;
{
	const input = document.getElementById('dchat-render-distance-input');
	if (input) {
		const commit = () => {
			const n = clampRenderDistance(input.value);
			if (n == null) {
				input.classList.add('invalid');
				syncRenderDistanceInput();
				return;
			}
			input.classList.remove('invalid');
			setRenderDistance(n);
		};
		input.addEventListener('input', () => {
			const n = clampRenderDistance(input.value);
			input.classList.toggle('invalid', n == null && input.value.trim() !== '');
		});
		input.addEventListener('change', commit);
		input.addEventListener('blur', commit);
		input.addEventListener('keydown', (e) => {
			e.stopPropagation();
			if (e.key === 'Enter') { e.preventDefault(); commit(); input.blur(); }
			else if (e.key === 'Escape') { e.preventDefault(); syncRenderDistanceInput(); input.blur(); }
		});
		input.addEventListener('focus', () => { input.select(); gsKeyBindings?.keepSelection?.(input); });
		syncRenderDistanceInput();
	}
	const foveationBox = document.getElementById('dchat-foveation');
	if (foveationBox) {
		foveationBox.checked = foveationEnabled;
		foveationBox.addEventListener('change', () => setFoveationEnabled(foveationBox.checked));
	}
}

// Set once 2.5D owns the camera. sceneEnv is declared later, so this flag is
// what the control setup can read while the module is still starting.
let gs25dLockCamera = false;
function cameraControlsSuspended() {
	return !!(renderer.xr.isPresenting || mobileXRMode || modelTransformDragging || gs25dLockCamera);
}

const cameraControls = createCameraControls({
	camera,
	domElement: renderer.domElement,
	isSuspended: cameraControlsSuspended,
	onModeChange: () => renderCameraControlsUi(),
	onLockChange: (locked, why) => renderCameraControlsUi(why),
	isExternalMode: (m) => !!customCameraModes?.has(m)
});

/** The built-in mode saved in this browser (custom modes are never saved). */
function savedBuiltinCameraMode() {
	let saved = null;
	try { saved = localStorage.getItem(CAMERA_CONTROL_STORAGE_KEY); } catch { /* storage blocked */ }
	return normalizeCameraMode(saved);
}

// Camera modes registered by scene code (gsControls.registerCameraMode,
// customCameraModes.js): extra buttons next to the built-in ones.
customCameraModes = createCustomCameraModes({
	camera,
	canvas: renderer.domElement,
	getMode: () => cameraControls.mode,
	switchTo: (m) => setCameraControlMode(m),
	fallbackMode: () => savedBuiltinCameraMode(),
	// On-screen joysticks + game controller sticks + headset thumbsticks
	// (each past its deadzone), clamped to -1..1; nothing while typing.
	stickAxes: () => {
		const out = { lx: 0, ly: 0, rx: 0, ry: 0 };
		if (isTextEntry(document.activeElement)) return out;
		if (typeof twinSticks !== 'undefined' && twinSticks.visible) {
			const a = twinSticks.axes();
			const [lx, ly] = applyStickDeadzone(a.lx, a.ly, gsGamepad.deadzone);
			const [rx, ry] = applyStickDeadzone(a.rx, a.ry, gsGamepad.deadzone);
			out.lx += lx; out.ly += ly; out.rx += rx; out.ry += ry;
		}
		if (gsGamepad.connected) {
			out.lx += gsGamepad.axis('leftX'); out.ly += gsGamepad.axis('leftY');
			out.rx += gsGamepad.axis('rightX'); out.ry += gsGamepad.axis('rightY');
		}
		if (gsXrInput.presenting) {
			const [lx, ly] = gsXrInput.stick('left'), [rx, ry] = gsXrInput.stick('right');
			out.lx += lx; out.ly += ly; out.rx += rx; out.ry += ry;
		}
		for (const k of Object.keys(out)) out[k] = Math.max(-1, Math.min(1, out[k]));
		return out;
	},
	onChange: (ev) => {
		renderCameraControlsUi();
		if (ev.type === 'register') updateStatus(`Camera mode "${ev.label}" added: Controls → Camera`, 'connected');
	}
});

function refreshCameraControls() {
	cameraControls.refreshEnabled();
}

// First person eye height (Controls tab → First person → Player height),
// saved in this browser. Read before the first setMode below.
const PLAYER_HEIGHT_STORAGE_KEY = 'gs.playerHeight';
{
	let saved = null;
	try { saved = localStorage.getItem(PLAYER_HEIGHT_STORAGE_KEY); } catch { /* storage blocked */ }
	if (saved !== null && clampPlayerHeight(saved) !== null) cameraControls.setPlayerHeight(saved);
}

// The desktop controls move the camera inside the player rig; keep the rig at
// the origin so the camera's local pose is its world pose (and the Orbit
// target really is the scene origin).
function resetPlayerRig() {
	if (player) { player.position.set(0, 0, 0); player.rotation.set(0, 0, 0); }
	if (viewOffset) { viewOffset.position.set(0, 0, 0); viewOffset.rotation.set(0, 0, 0); }
}

// Reset Camera View / gamepad View / leaving VR or Cardboard: the default
// desktop view (camera at (0, 1.6, 4); Orbit and Map look at the
// origin with their target there, Fly and First person face -Z).
function resetCameraView() {
	resetPlayerRig();
	cameraControls.reset();
	customCameraModes?.resetView(); // a custom mode's reset hook (if any) puts its camera back
}

// Orbit / Map target, in world space (null in the other modes).
function orbitPivotWorld() {
	const t = cameraControls.target;
	if (!t) return null;
	const out = t.clone();
	if (camera.parent) { camera.parent.updateWorldMatrix(true, false); camera.parent.localToWorld(out); }
	return out;
}

// Clear scene and loading a scene put the Orbit / Map target
// back on the scene origin if it was panned away.
function recenterOrbitPivot() {
	if (cameraControlsSuspended()) return;
	if (player && player.position.lengthSq() > 1e-8) resetPlayerRig();
	cameraControls.recenter();
}

// Compatible handles for scene code: gsOrbit (0.976) and window.controls (the
// name three.js examples use) both reach the active stock control.
window.gsOrbit = {
	/** World position the camera orbits (Orbit / Map), else the origin. */
	pivot: () => (orbitPivotWorld() || ORBIT_TARGET.clone()).toArray(),
	recenter: () => recenterOrbitPivot()
};
window.gsControls = {
	modes: CAMERA_MODES.slice(),
	get mode() { return cameraControls.mode; },
	/** The active three.js controls instance (OrbitControls, MapControls, …) or null for Off. */
	get controls() { return cameraControls.controls; },
	setMode: (m) => setCameraControlMode(m),
	reset: () => resetCameraView(),
	refocus: () => refocusCamera()
};
{
	let userControls; // scene code may assign its own value
	Object.defineProperty(window, 'controls', {
		configurable: true,
		get() { return userControls !== undefined ? userControls : cameraControls.controls; },
		set(v) { userControls = v; }
	});
}

// Objects the user (or scene code) asked Refocus to frame. userData.gsFocus
// marks the same thing without a call. Cleared when the scene is cleared.
let cameraFocusObjects = [];
let refocusAnim = null;
const _refocusBox = new THREE.Box3();
const _refocusSize = new THREE.Vector3();
const _refocusStart = new THREE.Vector3();
const _refocusEnd = new THREE.Vector3();
const _refocusLook = new THREE.Vector3();
const _refocusUp = new THREE.Vector3(0, 1, 0);

function focusObjectMarked(obj) {
	for (let o = obj; o; o = o.parent) {
		if (o.userData && o.userData.gsFocus === true) return true;
		if (cameraFocusObjects.includes(o)) return true;
	}
	return false;
}

function backSideSky(obj) {
	const mat = obj && obj.material;
	const mats = Array.isArray(mat) ? mat : [mat];
	return mats.some((m) => m && m.side === THREE.BackSide);
}

function focusAncestorsVisible(obj) {
	for (let o = obj; o; o = o.parent) {
		if (o.visible === false) return false;
	}
	return true;
}

function isSplatFocusObject(obj) {
	return !!(obj && typeof obj.getBoundingBox === 'function' && !obj.isMesh && !obj.geometry);
}

function isGizmoFocusObject(obj) {
	for (let o = obj; o; o = o.parent) {
		const name = String(o.name || '');
		const type = String(o.type || '');
		if (name === 'TransformControlsPlane' || /TransformControls/.test(type) || /TransformHelper$/.test(name) || name === 'gsModelTransformHelper') return true;
	}
	return false;
}

function setFocusBoxFromObject(obj) {
	obj.updateWorldMatrix(true, false);
	if (isSplatFocusObject(obj)) {
		try {
			const local = obj.getBoundingBox(false);
			if (!local || local.isEmpty()) return false;
			_refocusBox.copy(local).applyMatrix4(obj.matrixWorld);
			return !_refocusBox.isEmpty();
		} catch {
			return false;
		}
	}
	_refocusBox.setFromObject(obj);
	return !_refocusBox.isEmpty();
}

function describeFocusObject(obj) {
	if (!obj || !focusAncestorsVisible(obj) || isGizmoFocusObject(obj)) return null;
	if (!setFocusBoxFromObject(obj)) return null;
	_refocusBox.getSize(_refocusSize);
	if (!Number.isFinite(_refocusSize.x)) return null;
	const radius = 0.5 * _refocusSize.length();
	if (radius <= 1e-4) return null;
	const name = String(obj.name || '');
	const ud = obj.userData || {};
	const thin = _refocusSize.y < 0.25 && Math.max(_refocusSize.x, _refocusSize.z) > 12;
	return {
		box: { min: [_refocusBox.min.x, _refocusBox.min.y, _refocusBox.min.z], max: [_refocusBox.max.x, _refocusBox.max.y, _refocusBox.max.z] },
		radius,
		visible: true,
		marked: focusObjectMarked(obj),
		noFocus: ud.gsNoFocus === true,
		light: !!obj.isLight,
		helper: !!(obj.isHelper || /Helper$/.test(obj.type || '')),
		grid: !!(obj.isGridHelper || obj.type === 'GridHelper' || /grid/i.test(name)),
		sky: ud.gsHdriDome === true || ud.gsSky === true || ((/sky|hdri|dome/i.test(name) || backSideSky(obj)) && radius > 8),
		ground: ud.gsGround === true || thin || ((/ground|floor/i.test(name)) && _refocusSize.y < 0.3 && Math.max(_refocusSize.x, _refocusSize.z) > 8),
		system: systemObjectIds.has(obj.uuid) && name !== 'gs-2d-window',
	};
}

function collectFocusEntries() {
	const entries = [];
	const seen = new Set();
	scene.updateMatrixWorld(true);
	const visit = (root) => {
		if (!root) return;
		root.traverse((obj) => {
			if (seen.has(obj.uuid)) return;
			if (!(obj.isMesh || obj.isSprite || obj.isPoints || obj.isLine || obj.isLineSegments || isSplatFocusObject(obj))) return;
			seen.add(obj.uuid);
			const entry = describeFocusObject(obj);
			if (entry) entries.push(entry);
		});
	};
	for (const root of userContentRoots()) visit(root);
	const panel = scene.getObjectByName('gs-2d-window');
	if (panel && panel.visible) visit(panel);
	for (const obj of cameraFocusObjects) visit(obj);
	return entries;
}

function computeRefocusPose() {
	scene.updateMatrixWorld(true);
	const chosen = selectFocusEntries(collectFocusEntries());
	const box = unionBoxes(chosen.map((e) => e.box));
	const targetNow = orbitPivotWorld();
	let direction = null;
	if (targetNow) {
		camera.getWorldPosition(_refocusStart);
		direction = [_refocusStart.x - targetNow.x, _refocusStart.y - targetNow.y, _refocusStart.z - targetNow.z];
	} else {
		camera.getWorldDirection(_refocusLook);
		direction = [-_refocusLook.x, -_refocusLook.y, -_refocusLook.z];
	}
	return fitPose({
		box,
		fovDeg: camera.fov || 50,
		aspect: camera.aspect || 1,
		direction,
	});
}

function syncControlsToCamera(target) {
	const controls = cameraControls.controls;
	if (!controls) return;
	if (controls.target && target) {
		controls.target.set(target[0], target[1], target[2]);
		if (controls._sphericalDelta) controls._sphericalDelta.set(0, 0, 0);
		if (controls._panOffset) controls._panOffset.set(0, 0, 0);
		if (typeof controls.update === 'function') controls.update();
	}
}

function applyRefocusPose(pose) {
	resetPlayerRig();
	camera.up.copy(_refocusUp);
	camera.position.set(pose.position[0], pose.position[1], pose.position[2]);
	_refocusLook.set(pose.target[0], pose.target[1], pose.target[2]);
	camera.lookAt(_refocusLook);
	const reach = pose.distance + 20;
	if (camera.far < reach) {
		camera.far = reach;
		camera.updateProjectionMatrix();
	}
	syncControlsToCamera(pose.target);
}

function tickRefocusAnimation(dt) {
	const anim = refocusAnim;
	if (!anim) return false;
	anim.t += Math.max(0, dt);
	const u = Math.min(1, anim.t / anim.dur);
	const e = u * u * (3 - 2 * u);
	_refocusEnd.copy(anim.fromPos).lerp(anim.toPos, e);
	camera.position.copy(_refocusEnd);
	camera.up.copy(_refocusUp);
	_refocusLook.copy(anim.fromTarget).lerp(anim.toTarget, e);
	camera.lookAt(_refocusLook);
	syncControlsToCamera([_refocusLook.x, _refocusLook.y, _refocusLook.z]);
	if (u >= 1) {
		applyRefocusPose(anim.pose);
		refocusAnim = null;
	}
	return true;
}

function keyMovesActiveCamera(code) {
	const mode = cameraControls.mode;
	if (!mode || mode === 'off' || isCustomCameraMode(mode)) return false;
	const bindings = gsKeyBindings.getStyleBindings(mode);
	return Object.values(bindings).some((keys) => Array.isArray(keys) && keys.includes(code));
}

/** Move the camera so the scene's subject fills the view. 2D flat resets a
 *  locked page size. 2.5D re-runs its fixed frame. Empty scenes use the
 *  default view. Stock and custom controls do not fight the move. */
function refocusCamera() {
	if (renderer.xr.isPresenting || mobileXRMode) return { ok: false, reason: 'immersive' };
	gsRequestFrames(1600);
	if (sceneEnv.dim === '2d' && scene2dView === 'flat') {
		try { scene2dRuntime?.api?.setResolution(); } catch { /* 2d runtime not ready */ }
		refocusAnim = null;
		applyRefocusPose(computeRefocusPose());
		return { ok: true, mode: '2d' };
	}
	if (sceneEnv.dim === '2.5d') {
		refocusAnim = null;
		update25dCamera();
		return { ok: true, mode: '2.5d' };
	}
	try { cameraControls.unlock(); } catch { /* not first person */ }
	try { cameraControls.level(); } catch { /* fly / custom keep their pose until the fit */ }
	const pose = computeRefocusPose();
	resetPlayerRig();
	camera.getWorldPosition(_refocusStart);
	const fromTarget = orbitPivotWorld() || _refocusStart.clone();
	refocusAnim = {
		t: 0,
		dur: 0.7,
		pose,
		fromPos: _refocusStart.clone(),
		toPos: new THREE.Vector3(pose.position[0], pose.position[1], pose.position[2]),
		fromTarget,
		toTarget: new THREE.Vector3(pose.target[0], pose.target[1], pose.target[2]),
	};
	return { ok: true, mode: '3d', empty: pose.empty };
}

function setCameraFocus(objs) {
	const list = objs == null ? [] : (Array.isArray(objs) ? objs : [objs]);
	cameraFocusObjects = [];
	for (const item of list) {
		if (item && item.isObject3D) cameraFocusObjects.push(item);
		else if (typeof item === 'string') {
			const found = scene.getObjectByName(item);
			if (found) cameraFocusObjects.push(found);
		}
	}
	return cameraFocusObjects.length;
}

const touchGame = createTouchGameControls();

// position:fixed is tied to the layout viewport on iOS after a pinch-zoom or
// when the keyboard opens. A 0×0 probe at fixed (0,0) measures that gap:
// its getBoundingClientRect is where layout (0,0) sits in the visual
// viewport, so the variables are the visual origin in fixed coordinates.
// They stay 0 where fixed already tracks the visual viewport.
function syncVisualViewportPin() {
	if (!document.getElementById('gs-vv-probe')) {
		const probe = document.createElement('div');
		probe.id = 'gs-vv-probe';
		probe.setAttribute('aria-hidden', 'true');
		probe.style.cssText = 'position:fixed;top:0;left:0;width:0;height:0;margin:0;padding:0;border:0;pointer-events:none;visibility:hidden';
		document.documentElement.appendChild(probe);
	}
	const probe = document.getElementById('gs-vv-probe');
	const pr = probe.getBoundingClientRect();
	const vv = window.visualViewport;
	const top = -pr.top;
	const left = -pr.left;
	const width = vv && vv.width > 0 ? vv.width : window.innerWidth;
	const height = vv && vv.height > 0 ? vv.height : window.innerHeight;
	const root = document.documentElement.style;
	const next = {
		'--gs-vv-top': `${Math.round(top)}px`,
		'--gs-vv-left': `${Math.round(left)}px`,
		'--gs-vv-width': `${Math.round(width)}px`,
		'--gs-vv-height': `${Math.round(height)}px`,
	};
	for (const [name, value] of Object.entries(next)) {
		if (root.getPropertyValue(name) !== value) root.setProperty(name, value);
	}
	return { top, left, width, height };
}
window.gsSyncVisualViewportPin = syncVisualViewportPin;

function placeRefocusButton() {
	syncVisualViewportPin();
	touchGame.place();
	const btn = refocusBtn;
	const dock = document.getElementById('gs-dock');
	if (!btn || !dock) return;
	const rerun = document.getElementById('gs-rerun-btn');
	if (btn.parentNode !== dock || (rerun && btn.nextSibling !== rerun)) {
		dock.insertBefore(btn, rerun && rerun.parentNode === dock ? rerun : dock.firstChild);
	}
	const clear = document.getElementById('dchat-clear-scene-btn');
	if (clear && rerun && rerun.parentNode === dock && clear.previousSibling !== rerun) {
		dock.insertBefore(clear, rerun.nextSibling);
	}
}
window.addEventListener('resize', () => placeRefocusButton());
placeRefocusButton();
requestAnimationFrame(() => placeRefocusButton());

function cameraKeyShouldRefocus(e) {
	if (!e || e.repeat || e.metaKey || e.ctrlKey || e.altKey) return false;
	if (e.code !== 'KeyF') return false;
	if (isTextEntry(e.target) || isTextEntry(document.activeElement)) return false;
	if (keyMovesActiveCamera(e.code)) return false;
	return true;
}

document.addEventListener('keydown', (e) => {
	if (!cameraKeyShouldRefocus(e)) return;
	e.preventDefault();
	refocusCamera();
});

const GSCamera = {
	setFocus(objs) { return setCameraFocus(objs); },
	clearFocus() { cameraFocusObjects = []; },
	refocus() { return refocusCamera(); },
	get focus() { return cameraFocusObjects.slice(); },
};

// One button per registered custom mode, after the built-in ones (full row
// each so long labels like "Custom 3rd Person Controls" fit).
function renderCustomCameraModeButtons() {
	const group = document.getElementById('dchat-camera-mode');
	if (!group) return;
	const list = customCameraModes ? customCameraModes.list() : [];
	const want = new Set(list.map((m) => m.mode));
	group.querySelectorAll('[data-camera-mode].gs-custom-camera-mode').forEach((btn) => { if (!want.has(btn.dataset.cameraMode)) btn.remove(); });
	for (const m of list) {
		let btn = group.querySelector(`[data-camera-mode="${CSS.escape(m.mode)}"]`);
		if (!btn) {
			btn = document.createElement('button');
			btn.type = 'button';
			btn.className = 'dchat-btn secondary gs-custom-camera-mode';
			btn.dataset.cameraMode = m.mode;
			btn.setAttribute('role', 'radio');
		}
		if (btn.textContent !== m.label) btn.textContent = m.label;
		btn.title = m.description || `${m.label} (set up by this scene)`;
		group.appendChild(btn); // keeps registration order
	}
	group.classList.toggle('has-custom-modes', list.length > 0);
	const help = document.getElementById('dchat-camera-custom-help');
	if (help) {
		const mode = cameraControls.mode;
		const on = !!customCameraModes?.has(mode);
		help.hidden = !on;
		if (on) {
			const label = customCameraModes.labelOf(mode);
			const desc = customCameraModes.descriptionOf(mode);
			help.textContent = '';
			const b = document.createElement('b');
			b.textContent = label;
			help.append(b, document.createTextNode(desc ? `. ${desc}` : '. This scene moves the camera.'));
			const back = document.createElement('div');
			back.style.marginTop = '4px';
			back.textContent = `Set up by this scene. ${CAMERA_MODES.map((k) => CAMERA_MODE_LABELS[k]).join(', ')} stay available above; clearing or loading a scene removes this mode.`;
			help.appendChild(back);
			if (customCameraModes.hasParams(mode)) {
				const link = document.createElement('button');
				link.type = 'button';
				link.className = 'dchat-btn secondary gs-custom-camera-settings';
				link.id = 'dchat-camera-custom-settings';
				link.textContent = 'Keys and settings (Custom Controls)';
				link.addEventListener('click', () => setControlsSection('custom'));
				help.appendChild(link);
			}
		}
	}
}

function renderCameraControlsUi(why) {
	const mode = cameraControls.mode;
	renderCustomCameraModeButtons();
	document.querySelectorAll('#dchat-camera-mode [data-camera-mode]').forEach((btn) => {
		const on = btn.dataset.cameraMode === mode;
		btn.classList.toggle('active', on);
		btn.setAttribute('aria-checked', on ? 'true' : 'false');
	});
	document.querySelectorAll('[data-camera-help]').forEach((el) => {
		el.hidden = !el.dataset.cameraHelp.split(' ').includes(mode);
	});
	// PointerLockControls fires lock/unlock before it updates isLocked, so ask the document.
	const locked = mode === 'firstperson' && document.pointerLockElement === renderer.domElement;
	document.body.classList.toggle('gs-camera-locked', locked);
	const status = document.getElementById('dchat-controls-status');
	if (status) {
		status.textContent = mode === 'firstperson'
			? (locked ? 'Mouse look on. Press Esc to release.'
				: why === 'refused' ? 'The browser refused mouse look (Esc was just pressed). Click the scene again.' : '')
			: '';
	}
	window.gsRefreshTwinSticks?.(); // set up with the twin sticks further down
	if (customControls) renderKeyRemap(); // key remapping (set up below)
}

// Built-in modes are saved as the preference; a custom mode (scene code) never
// is, and one that no longer exists falls back to the saved built-in mode.
// Leaving a custom mode runs its deactivate hook first (customCameraModes.js),
// so the stock control gets a camera the scene no longer steers.
function setCameraControlMode(mode, { persist = true } = {}) {
	const prev = cameraControls.mode;
	if (isCustomCameraMode(mode) && !customCameraModes?.has(mode)) mode = savedBuiltinCameraMode();
	if (mode === prev && isCustomCameraMode(mode)) { renderCameraControlsUi(); return prev; }
	if (isCustomCameraMode(prev)) customCameraModes?.leave();
	resetPlayerRig();
	mode = cameraControls.setMode(mode);
	if (isCustomCameraMode(mode)) {
		if (!customCameraModes.enter(mode)) {
			updateStatus(`Camera mode "${customCameraModes.labelOf(mode)}" failed to start (see console); back to ${CAMERA_MODE_LABELS[savedBuiltinCameraMode()]}`, 'error');
			mode = cameraControls.setMode(savedBuiltinCameraMode());
		}
	} else if (persist) {
		try { localStorage.setItem(CAMERA_CONTROL_STORAGE_KEY, mode); } catch { /* storage blocked */ }
	}
	renderCameraControlsUi();
	return prev;
}

// Delegated, so the buttons custom modes add work too (also from the VR menu,
// which dispatches clicks on the same DOM).
document.getElementById('dchat-camera-mode')?.addEventListener('click', (e) => {
	const btn = e.target instanceof Element ? e.target.closest('[data-camera-mode]') : null;
	if (btn) setCameraControlMode(btn.dataset.cameraMode);
});

// A picked <select> option keeps keyboard focus (and would swallow the camera
// keys, since selects count as text entry); hand focus back to the page.
document.addEventListener('change', (e) => {
	if (e.target instanceof HTMLSelectElement) e.target.blur();
});

{
	let saved = null;
	try { saved = localStorage.getItem(CAMERA_CONTROL_STORAGE_KEY); } catch { /* storage blocked */ }
	const mode = normalizeCameraMode(saved);
	resetPlayerRig();
	camera.position.set(0, 1.6, 4);
	cameraControls.setMode(mode);
	cameraControls.reset();
	if (saved !== null && saved !== mode) {
		try { localStorage.setItem(CAMERA_CONTROL_STORAGE_KEY, mode); } catch { /* storage blocked */ }
	}
	renderCameraControlsUi();
}

// ============================================================================
// Controls tab → Camera: key remapping per style (controlBindings.js), and
// Controls tab → Custom Controls: schemes declared by scene code
// (gsControls.defineCustomScheme, customControls.js).
// ============================================================================
let controlsSection = 'camera';
function setControlsSection(name) {
	controlsSection = name === 'custom' ? 'custom' : 'camera';
	document.querySelectorAll('#dchat-controls-subtabs [data-controls-section]').forEach((b) => {
		const on = b.dataset.controlsSection === controlsSection;
		b.classList.toggle('active', on);
		b.setAttribute('aria-selected', on ? 'true' : 'false');
	});
	document.querySelectorAll('#dchat-controls > .dchat-controls-section').forEach((el) => {
		el.classList.toggle('active', el.dataset.controlsSection === controlsSection);
	});
}
document.querySelectorAll('#dchat-controls-subtabs [data-controls-section]').forEach((b) => {
	b.addEventListener('click', () => setControlsSection(b.dataset.controlsSection));
});

// ---- First person: Player height (text field + ▲ / ▼, hold to repeat) ----
{
	const input = document.getElementById('dchat-player-height-input');
	const up = document.getElementById('dchat-player-height-up');
	const down = document.getElementById('dchat-player-height-down');
	const resetBtn = document.getElementById('dchat-player-height-reset');
	const fmt = (v) => (Math.round(v * 100) / 100).toFixed(2).replace(/0$/, '');
	const show = () => {
		if (!input) return;
		const v = cameraControls.playerHeight;
		input.value = fmt(v);
		input.classList.remove('invalid');
		input.setAttribute('aria-valuenow', String(v));
		if (up) up.disabled = v >= PLAYER_HEIGHT_MAX;
		if (down) down.disabled = v <= PLAYER_HEIGHT_MIN;
		if (resetBtn) resetBtn.disabled = v === PLAYER_HEIGHT_DEFAULT;
	};
	const apply = (h) => {
		const v = cameraControls.setPlayerHeight(h);
		try {
			if (v === PLAYER_HEIGHT_DEFAULT) localStorage.removeItem(PLAYER_HEIGHT_STORAGE_KEY);
			else localStorage.setItem(PLAYER_HEIGHT_STORAGE_KEY, String(v));
		} catch { /* storage blocked */ }
		show();
		return v;
	};
	// Typed values: "1.75", "1,75", "175cm" or "5.5ft" are understood; anything
	// else is marked red and put back on Enter / leaving the field.
	const parse = (text) => {
		const t = String(text).trim().toLowerCase().replace(',', '.');
		const m = t.match(/^(-?\d*\.?\d+)\s*(m|cm|ft|')?$/);
		if (!m) return null;
		let v = parseFloat(m[1]);
		if (m[2] === 'cm') v /= 100;
		else if (m[2] === 'ft' || m[2] === "'") v *= 0.3048;
		return Number.isFinite(v) ? v : null;
	};
	const step = (dir) => apply(Math.round((cameraControls.playerHeight + dir * PLAYER_HEIGHT_STEP) * 100) / 100);
	if (input) {
		input.addEventListener('input', () => {
			const v = parse(input.value);
			const ok = v !== null && v >= PLAYER_HEIGHT_MIN && v <= PLAYER_HEIGHT_MAX;
			input.classList.toggle('invalid', !ok && input.value.trim() !== '');
			if (ok) cameraControls.setPlayerHeight(v); // live preview; saved on commit
		});
		const commit = () => {
			const v = parse(input.value);
			if (v === null) show(); else apply(v); // out of range clamps to 0.3–5 m
		};
		input.addEventListener('change', commit);
		input.addEventListener('blur', commit);
		input.addEventListener('keydown', (e) => {
			e.stopPropagation(); // keys stay in the field
			if (e.key === 'Enter') { e.preventDefault(); commit(); input.blur(); }
			else if (e.key === 'Escape') { e.preventDefault(); apply(parseFloat(input.dataset.atFocus || cameraControls.playerHeight)); input.blur(); }
			else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') { e.preventDefault(); step(e.key === 'ArrowUp' ? 1 : -1); input.select(); }
		});
		input.addEventListener('focus', () => { input.dataset.atFocus = String(cameraControls.playerHeight); input.select(); gsKeyBindings.keepSelection(input); });
	}
	// ▲ / ▼: a click steps once; holding repeats after 400 ms, every 80 ms.
	for (const [btn, dir] of [[up, 1], [down, -1]]) {
		if (!btn) continue;
		let delay = 0, timer = 0, held = false;
		const stop = () => { clearTimeout(delay); clearInterval(timer); delay = timer = 0; };
		btn.addEventListener('pointerdown', (e) => {
			if (e.button !== undefined && e.button !== 0) return;
			held = true;
			stop();
			delay = setTimeout(() => { timer = setInterval(() => step(dir), 80); }, 400);
		});
		for (const ev of ['pointerup', 'pointerleave', 'pointercancel']) btn.addEventListener(ev, stop);
		btn.addEventListener('click', () => { stop(); step(dir); held = false; });
	}
	resetBtn?.addEventListener('click', () => apply(PLAYER_HEIGHT_DEFAULT));
	show();
}

let remapRenderedFor = null; // style whose rows are in the DOM
const remapInputs = new Map(); // `${action}:${slot}` -> key field
let remapNotice = ''; // last refused key (already used by another action)
function renderKeyRemap(force = false) {
	const box = document.getElementById('dchat-key-remap');
	if (!box) return;
	const style = cameraControls.mode;
	const def = gsKeyBindings.REMAP_STYLES[style];
	if (!def) { box.textContent = ''; remapRenderedFor = null; remapInputs.clear(); remapBindFields.clear(); return; }
	if (remapRenderedFor === style && !force) { refreshKeyRemap(); return; }
	remapRenderedFor = style;
	remapNotice = '';
	remapInputs.clear();
	remapBindFields.clear();
	if (gsPadXrBindings.capture.listening && box.querySelector('.gs-bind-field.listening')) gsPadXrBindings.capture.cancel(); // its field is being replaced
	box.textContent = '';
	box.dataset.style = style;
	const head = document.createElement('div');
	head.className = 'gs-remap-head';
	const label = document.createElement('div');
	label.className = 'dchat-section-label';
	label.textContent = `${def.label} keys`;
	const reset = document.createElement('button');
	reset.type = 'button';
	reset.className = 'dchat-btn secondary gs-remap-reset';
	reset.id = 'dchat-key-remap-reset';
	reset.textContent = 'Reset to defaults';
	reset.addEventListener('click', () => { remapNotice = ''; gsKeyBindings.resetStyle(style); refreshKeyRemap(); });
	head.append(label, reset);
	const hint = document.createElement('div');
	hint.className = 'dchat-controls-help';
	hint.style.marginBottom = '6px';
	hint.textContent = 'Click a field, then press the key you want. Backspace clears it, Esc keeps the old key.';
	const list = document.createElement('div');
	list.className = 'gs-remap-list';
	for (const a of def.actions) {
		const row = document.createElement('div');
		row.className = 'gs-remap-row';
		row.dataset.action = a.id;
		const name = document.createElement('label');
		name.className = 'gs-remap-label';
		name.textContent = a.label;
		const keys = document.createElement('div');
		keys.className = 'gs-remap-keys';
		const bound = gsKeyBindings.getKeys(style, a.id);
		for (let slot = 0; slot < gsKeyBindings.KEYS_PER_ACTION; slot++) {
			const k = gsKeyBindings.createKeyInput({
				value: bound[slot],
				ariaLabel: `${def.label}: ${a.label}${slot ? ' (alternate key)' : ''}`,
				placeholder: slot ? 'alt' : 'none',
				onCommit: (code) => {
					const owner = gsKeyBindings.keyOwner(style, a.id, code);
					if (owner) {
						remapNotice = `${gsKeyBindings.keyLabel(gsKeyBindings.normalizeCode(code))} is already ${owner.label}. Give ${owner.label} another key first.`;
						refreshKeyRemap();
						return false;
					}
					remapNotice = '';
					return gsKeyBindings.setKey(style, a.id, slot, code);
				}
			});
			k.input.id = `gs-remap-${style}-${a.id}-${slot}`;
			k.input.dataset.slot = String(slot);
			if (slot === 0) name.htmlFor = k.input.id;
			remapInputs.set(`${a.id}:${slot}`, k);
			keys.appendChild(k.input);
		}
		row.append(name, keys);
		// Game controller / headset bindings (remappable, controllerBindings.js).
		row.classList.add('has-bind');
		row.appendChild(controllerBindRow(style, a.id, `${def.label}: ${a.label}`, row));
		list.appendChild(row);
	}
	const warn = document.createElement('div');
	warn.className = 'gs-remap-warning';
	warn.id = 'dchat-key-remap-warning';
	warn.setAttribute('role', 'status');
	const fixed = document.createElement('div');
	fixed.className = 'gs-remap-fixed';
	const fh = document.createElement('div');
	fh.textContent = 'Mouse and touch (not remappable):';
	fixed.appendChild(fh);
	for (const [input, what] of def.fixed || []) {
		const r = document.createElement('div');
		const b = document.createElement('b');
		b.textContent = input;
		r.append(b, document.createTextNode(` · ${what}`));
		fixed.appendChild(r);
	}
	box.append(head, hint, list, warn);
	if (def.note) {
		const n = document.createElement('div');
		n.className = 'gs-remap-note';
		n.textContent = def.note + '.';
		box.appendChild(n);
	}
	box.appendChild(fixed);
	// Mouse / wheel gestures and the buttons for every style → game controller
	// and headset bindings (remappable).
	const pads = document.createElement('div');
	pads.className = 'gs-remap-pad';
	pads.id = 'dchat-key-remap-pad';
	const ph = document.createElement('div');
	ph.className = 'gs-remap-head gs-remap-pad-head';
	const pl = document.createElement('div');
	pl.className = 'dchat-section-label';
	pl.textContent = 'Game controller and VR controllers';
	const resets = document.createElement('div');
	resets.className = 'gs-remap-resets';
	for (const d of ['gamepad', 'xr']) {
		const r = document.createElement('button');
		r.type = 'button';
		r.className = 'dchat-btn secondary gs-remap-reset gs-remap-reset-bind';
		r.id = `dchat-${d === 'xr' ? 'xr' : 'pad'}-remap-reset`;
		r.dataset.kind = d;
		r.textContent = `Reset ${d === 'xr' ? 'VR' : 'gamepad'}`;
		r.title = `${def.label}: ${d === 'xr' ? 'VR controller' : 'game controller'} bindings back to their defaults${d === 'gamepad' ? ' (also the buttons for every style)' : ''}`;
		r.addEventListener('click', () => {
			remapNotice = '';
			gsPadXrBindings.resetStock(style, d);
			if (d === 'gamepad') gsPadXrBindings.resetStock('global', d);
		});
		resets.appendChild(r);
	}
	ph.append(pl, resets);
	const phint = document.createElement('div');
	phint.className = 'dchat-controls-help';
	phint.textContent = 'Click a Gamepad or VR field, then press the button or push the stick / trigger you want, or pick it from the list. Esc or a click elsewhere cancels. In VR, point the hand whose trigger you want to bind away from the menu.';
	const plist = document.createElement('div');
	plist.className = 'gs-remap-list';
	const extra = CONTROLLER_STYLES[style].filter((r) => !r.key);
	for (const r of [...extra.map((x) => ({ style, row: x })), ...GLOBAL_PAD_ROWS.map((x) => ({ style: 'global', row: x }))]) {
		const row = document.createElement('div');
		row.className = 'gs-ctl-row has-bind gs-remap-ctl-row'; // not .gs-remap-row: that list is the key actions
		row.dataset.action = r.row.id;
		if (r.style === 'global') row.dataset.global = '1';
		const name = document.createElement('div');
		name.className = 'gs-remap-label';
		name.textContent = r.style === 'global' ? `${r.row.label} (every style)` : r.row.label;
		row.append(name, controllerBindRow(r.style, r.row.id, `${def.label}: ${name.textContent}`, row));
		plist.appendChild(row);
	}
	const vrNote = document.createElement('div');
	vrNote.className = 'gs-remap-note';
	vrNote.textContent = 'In a headset the camera follows your head and the VR bindings move you (Environment → Navigation). Pointing a controller at a menu keeps its trigger and stick for the menu.';
	pads.append(ph, phint, plist, vrNote);
	box.appendChild(pads);
	refreshKeyRemap();
}
function refreshKeyRemap() {
	const style = remapRenderedFor;
	if (!style) return;
	const def = gsKeyBindings.REMAP_STYLES[style];
	for (const a of def.actions) {
		const keys = gsKeyBindings.getKeys(style, a.id);
		keys.forEach((code, slot) => remapInputs.get(`${a.id}:${slot}`)?.set(code));
	}
	const dup = gsKeyBindings.styleDuplicates(style);
	for (const [, k] of remapInputs) k.input.classList.toggle('duplicate', !!k.code && dup.has(k.code));
	const warn = document.getElementById('dchat-key-remap-warning');
	if (warn) {
		const lines = gsKeyBindings.describeDuplicates(dup);
		const text = remapNotice ? `⚠ ${remapNotice}` : lines.length ? `⚠ Duplicate keys: ${lines.join('; ')}. Only the first action listed gets the key.` : '';
		warn.textContent = text;
		warn.hidden = !text;
		warn.classList.toggle('gs-remap-dup', !!text);
	}
	const reset = document.getElementById('dchat-key-remap-reset');
	if (reset) reset.disabled = !gsKeyBindings.isStyleCustomized(style);
	for (const [k, f] of remapBindFields) {
		const [st, id, d] = k.split(':');
		const b = gsPadXrBindings.getStock(st, d, id);
		f.set(b, { remapped: b !== gsPadXrBindings.stockDefault(st, d, id) });
	}
	const padReset = document.getElementById('dchat-pad-remap-reset');
	if (padReset) padReset.disabled = !gsPadXrBindings.isStockCustomized(style, 'gamepad') && !gsPadXrBindings.isStockCustomized('global', 'gamepad');
	const xrReset = document.getElementById('dchat-xr-remap-reset');
	if (xrReset) xrReset.disabled = !gsPadXrBindings.isStockCustomized(style, 'xr');
}
/** Gamepad + VR fields of one Controls-tab row (VR: "your head" where the headset does it). */
const remapBindFields = new Map(); // `${style}:${id}:${device}` -> field
function controllerBindRow(style, id, aria, row) {
	const alt = document.createElement('div');
	alt.className = 'gs-bind-alt';
	const labelOf = (st, r) => {
		const k = st !== 'global' && r.key ? gsKeyBindings.REMAP_STYLES[st].actions.find((x) => x.id === r.id)?.label : null;
		return k || r.label || r.id;
	};
	for (const d of ['gamepad', 'xr']) {
		const rows = gsPadXrBindings.stockRows(style, d);
		if (!rows.some((r) => r.id === id)) {
			if (d === 'xr' && style !== 'global') {
				const byHead = !!CONTROLLER_STYLES[style]?.find((r) => r.id === id)?.head;
				const head = document.createElement('span');
				head.className = 'gs-bind-head';
				head.dataset.kind = 'xr';
				head.textContent = byHead ? 'VR: your head' : 'VR: —';
				head.title = byHead ? 'In a headset your head does this' : 'No separate VR binding: in a headset the camera follows your head and the VR bindings above move you';
				alt.appendChild(head);
			}
			continue;
		}
		const b = gsPadXrBindings.getStock(style, d, id);
		const f = gsPadXrBindings.createBindField({
			device: d, value: b, remapped: b !== gsPadXrBindings.stockDefault(style, d, id), ariaLabel: aria, host: row,
			onCommit: (nb) => {
				const owner = gsPadXrBindings.stockOwner(style, d, id, nb, labelOf);
				if (owner) {
					const where = owner.style === 'global' ? ' (every style)' : owner.style !== style ? ` in ${gsKeyBindings.REMAP_STYLES[owner.style]?.label || owner.style}` : '';
					remapNotice = `${gsPadXrBindings.DEVICE_NAME[d]} ${gsPadXrBindings.bindShort(d, nb)} is already ${owner.label}${where}. Give ${owner.label} another input first.`;
					refreshKeyRemap();
					return false;
				}
				remapNotice = '';
				return gsPadXrBindings.setStock(style, d, id, nb);
			}
		});
		f.el.id = `gs-remap-${style}-${id}-${d}`;
		remapBindFields.set(`${style}:${id}:${d}`, f);
		alt.appendChild(f.el);
	}
	return alt;
}
gsPadXrBindings.onControllerBindingsChange(() => { if (remapRenderedFor) refreshKeyRemap(); });
window.addEventListener('storage', (e) => { if (e.key === gsPadXrBindings.CONTROLLER_BINDINGS_STORAGE_KEY) gsPadXrBindings.reloadControllerBindings(); });
// The mode help text (<kbd data-key="style:action:slot">) shows the keys as
// they are bound now, highlighted when remapped.
const HELP_ARROWS = { ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→' };
function refreshHelpKeys() {
	document.querySelectorAll('kbd[data-key]').forEach((kbd) => {
		const [style, action, slot] = kbd.dataset.key.split(':');
		const code = gsKeyBindings.getKeys(style, action)[+slot] || '';
		const def = gsKeyBindings.defaultKeys(style, action)[+slot] || '';
		kbd.textContent = code ? (HELP_ARROWS[code] || gsKeyBindings.keyLabel(code)) : '—';
		kbd.classList.toggle('remapped', code !== def);
		kbd.classList.toggle('unbound', !code);
		kbd.title = code ? '' : 'No key (Controls → Camera keys)';
	});
}
refreshHelpKeys();
gsKeyBindings.onBindingsChange((style) => {
	refreshHelpKeys();
	if (style === cameraControls.mode) cameraControls.releaseKeys();
	if (style === remapRenderedFor) refreshKeyRemap();
	customControls?.refreshAllWarnings();
});
window.addEventListener('storage', (e) => { if (e.key === gsKeyBindings.CONTROL_KEYS_STORAGE_KEY) gsKeyBindings.reloadBindings(); });

/** "is used by Map: Pan up" for a custom key that the active camera style also uses. */
function describeCameraKey(code) {
	const style = cameraControls.mode;
	const a = code && gsKeyBindings.actionForCode(style, code);
	return a ? `moves the camera (${gsKeyBindings.REMAP_STYLES[style].label}: ${a.label})` : '';
}

customControls = createCustomControls({
	mount: document.getElementById('dchat-custom-controls'),
	isTyping: () => isTextEntry(document.activeElement) || !!gsPadXrBindings.capture.busy, // listening for a binding pauses scene input too
	getCameraMode: () => cameraControls.mode,
	setCameraMode: (m, opts) => setCameraControlMode(m, opts),
	cameraModes: CAMERA_MODES.slice(),
	describeCameraKey,
	getPad: () => gsGamepad,
	getXr: () => gsXrInput,
	getTouch: (binding, schemeId, name) => touchGame.value(binding, schemeId, name),
	onAskChat: () => {
		activateTab('chat');
		const input = desktopChatInput;
		if (!input) return;
		if (!input.value.trim()) {
			input.value = 'Create a custom control scheme for this scene: ';
			input.dispatchEvent(new Event('input', { bubbles: true }));
		}
		input.focus();
		try { input.setSelectionRange(input.value.length, input.value.length); } catch { /* ignore */ }
	},
	onSchemesChange: (ev) => {
		touchGame.sync(customControls.touchSpecs());
		const tab = document.querySelector('#dchat-controls-subtabs [data-controls-section="custom"]');
		if (tab) tab.classList.toggle('has-custom', customControls.count > 0);
		if (ev.type === 'define' && !ev.cameraModeId) { // a camera mode's settings: the mode's own status line says where
			setControlsSection('custom');
			updateStatus(`Custom controls "${ev.name}" ready: Controls → Custom Controls`, 'connected');
		}
	}
});

// Scene code API (documented in the chat prompt): see customControls.js.
Object.assign(window.gsControls, {
	/** Declare a custom control scheme; returns its handle (values, isDown, onChange, onPress, …). */
	defineCustomScheme: (def) => customControls.define(def),
	getCustomScheme: (id) => customControls.get(id),
	removeCustomScheme: (id) => customControls.remove(id),
	/** Key bindings of a style, e.g. gsControls.keyBindings('fly') → { forward: ['KeyW', ''], … }. */
	keyBindings: (style) => gsKeyBindings.getStyleBindings(style || cameraControls.mode),
	/** Keyboard, game controller and VR bindings of a built-in style (tests / console). */
	inputBindings: (style) => {
		const st = style || cameraControls.mode;
		const def = gsKeyBindings.REMAP_STYLES[st];
		if (!def) return null;
		return {
			style: st,
			// Key actions with their current (possibly remapped) gamepad / VR binding
			// (xr null: your head does it in a headset).
			actions: def.actions.map((a) => {
				const r = CONTROLLER_STYLES[st].find((x) => x.id === a.id) || {};
				return { id: a.id, label: a.label, keys: gsKeyBindings.getKeys(st, a.id), gamepad: r.pad == null ? null : gsPadXrBindings.getStock(st, 'gamepad', a.id), xr: r.xr == null ? null : gsPadXrBindings.getStock(st, 'xr', a.id) };
			}),
			// Mouse / wheel gestures and VR-only rows.
			gestures: CONTROLLER_STYLES[st].filter((r) => !r.key).map((r) => ({ id: r.id, gesture: r.label, gamepad: r.pad == null ? null : gsPadXrBindings.getStock(st, 'gamepad', r.id), xr: r.xr == null ? null : gsPadXrBindings.getStock(st, 'xr', r.id) })),
			global: GLOBAL_PAD_ROWS.map((r) => ({ id: r.id, label: r.label, gamepad: gsPadXrBindings.getStock('global', 'gamepad', r.id) }))
		};
	},
	/** Remap a built-in style's gamepad / VR binding (as the Controls tab does): style ('global' for Y / View), device 'gamepad' | 'xr'. False when refused. */
	setControllerBinding: (style, device, id, binding) => gsPadXrBindings.setStock(style, device, id, binding),
	/** Remap a Custom Controls key param's gamepad / VR binding: { ok, error }. */
	setCustomControllerBinding: (schemeId, param, device, binding) => customControls.setBinding(schemeId, param, device, binding),
	/** Add a camera mode button run by scene code (customCameraModes.js); returns its handle. */
	registerCameraMode: (def) => customCameraModes.register(def),
	getCameraMode: (id) => customCameraModes.get(id),
	removeCameraMode: (id) => customCameraModes.remove(id)
});
customCameraModes.setCustomControls(customControls);
/** Every mode the Camera section offers right now: built-in ones, then the scene's. */
Object.defineProperty(window.gsControls, 'cameraModes', {
	configurable: true, enumerable: true,
	get: () => [...CAMERA_MODES.map((m) => ({ mode: m, label: CAMERA_MODE_LABELS[m], builtIn: true, active: cameraControls.mode === m })),
		...customCameraModes.list().map((m) => ({ ...m, builtIn: false }))]
});
Object.defineProperty(window.gsControls, 'customSchemes', { configurable: true, enumerable: true, get: () => customControls.describe() });
window.gsKeyBindings = gsKeyBindings; // tests / console
window.gsControllerBindings = gsPadXrBindings; // tests / console
renderKeyRemap(true);

// ============================================================================
// Origin rotation (Environment tab → Origin rotation; originGizmo.js)
// ============================================================================
// Rotates gsOriginRoot (the scene's content frame) about the origin. The
// gizmo is a live Environment control for the current session. Startup,
// Clear, and loading a scene all begin level: a leftover rotation made
// newly spawned and loaded scenes look rolled. Physics runs in the scene's
// own frame, so gravity turns with the scene; exports bake the rotation in
// (they use world transforms).
const ORIGIN_ROTATION_STORAGE_KEY = 'gs.originRotation';
const _originViewQ = new THREE.Quaternion();
originRotation = createOriginRotation({
	THREE,
	root: gsOriginRoot,
	getViewQuaternion: () => {
		const cam = renderer.xr.isPresenting ? renderer.xr.getCamera() : camera;
		return cam.getWorldQuaternion(_originViewQ);
	},
	// Axis-end clicks point the axis at the viewer: in the orbiting modes that is
	// the camera-to-origin line (the camera circles the origin); in first
	// person / fly / VR it is the camera's own backward axis (null → default).
	getViewDirection: (out) => {
		if (renderer.xr.isPresenting) return null;
		const mode = window.gsControls && window.gsControls.mode;
		if (mode !== 'orbit' && mode !== 'map') return null;
		const o = gsOriginRoot.getWorldPosition(new THREE.Vector3());
		return camera.getWorldPosition(out).sub(o);
	},
	onChange: (rot, why) => {
		if (!isIdentityOriginRotation(rot)) adoptSceneContentIntoOrigin();
		else if (mobileXRMode !== 'ar') {
			// Identity again: put content back on the scene root so a later
			// spawn is not born inside a leftover rotated frame.
			for (const child of [...gsOriginRoot.children]) scene.attach(child);
		}
		// Origin rotation is a live Environment control for this session only.
		// Persisting it made the next visit, and every new spawn, open tilted.
		if (why !== 'load') {
			try { localStorage.removeItem(ORIGIN_ROTATION_STORAGE_KEY); } catch { /* storage blocked */ }
		}
		// The VR menu mirror only repaints while presenting (and runs before
		// its state is initialised when a saved rotation loads at startup).
		if (renderer.xr.isPresenting) vrWindows?.byName("menu")?.markDirty();
	},
	onRedraw: () => { if (renderer.xr.isPresenting) vrWindows?.byName("menu")?.markDirty(); }
});
{
	const mount = document.getElementById('dchat-origin');
	if (mount) originRotation.mount(mount);
	// Drop any rotation a previous build saved. Startup always begins level.
	try { localStorage.removeItem(ORIGIN_ROTATION_STORAGE_KEY); } catch { /* storage blocked */ }
}

/** Loaded and newly cleared scenes open level. A saved originRotation was
 *  often a leftover viewer tilt, and applying it made the horizon roll. */
function applySceneOriginRotation(_data) {
	originRotation.reset();
}

function originRotationForScene() {
	return originRotationActive() ? { originRotation: originRotation.rotation } : {};
}

/** The view settings as they are now, for share-reuse checks. */
function currentSceneViewSignature() {
	return sceneViewSignature({
		mode: playbackSceneMode(sceneEnv.dim),
		preference: normalizeSceneModePreference(sceneModePreference),
		view: normalizeScene2dView(scene2dView),
		chosen: sceneModeHold === true,
	});
}

// An older share has no stored view. Reuse it until the person picks a mode
// for this scene. A saved view must still match.
function sceneViewMatchesShare(storedSig) {
	if (storedSig == null) return sceneModeHold !== true;
	return storedSig === currentSceneViewSignature();
}

/** Signature for "has this scene changed since it was shared?" */
function shareSignature(codeBlocks) {
	return JSON.stringify([codeBlocks, originRotationActive() ? originRotation.rotation : null, renderFarBase !== RENDER_FAR ? renderFarBase : null, currentSceneViewSignature(), twinSticksEnabled]);
}

window.gsOrigin = {
	/** The group scene content lives in while the origin is rotated. */
	root: gsOriginRoot,
	get rotation() { return originRotation.rotation; },
	set: (r) => originRotation.set(r),
	reset: () => originRotation.reset(),
	alignAxis: (axis, sign = 1) => originRotation.alignAxis(axis, sign),
	/** World point (e.g. the camera position or a raycast hit) → scene coordinates. */
	toLocal: (v) => { gsOriginRoot.updateWorldMatrix(true, false); return gsOriginRoot.worldToLocal(v.clone()); },
	/** Scene coordinates → world point. */
	toWorld: (v) => { gsOriginRoot.updateWorldMatrix(true, false); return gsOriginRoot.localToWorld(v.clone()); },
	_gizmo: originRotation
};

// ============================================================================
// Environment (2D / 3D) + Dependencies (THREE.js / ammo.js / p5.js / TTS / Tripo AI / YouTube API)
// ============================================================================
// The dependency loader itself lives in index.html (it has to run before this
// module so any dependency that is switched on is already downloading). This section adds:
//   - the Environment tab's 2D/3D choice (2D: p5.js | blank canvas,
//     3D: THREE.js | raw WebGL), saved in localStorage;
//   - the Dependencies tab (which libraries load on startup);
//   - buildGsSettingsNote(): the short "editor settings" note that is sent
//     with each chat request so the AI knows the chosen environment and the
//     libraries it may use (see sendMessage / attemptAutoFix).
// Scene code gets libraries with `await gsRequire('ammo' | 'p5' | 'three' | 'tts' | 'stt' | 'voice' | 'tripo' | 'youtube' | 'imageGen')`,
// so saved/shared scenes still work if a viewer has a library switched off.
const GS_DEPS = window.GS_DEPS || null;
if (GS_DEPS) GS_DEPS.modules.three = THREE;

const SCENE_ENV_STORAGE_KEY = 'gs.sceneEnvironment';
// v2: older builds stored In 3D in gs.scene2dView, including from auto-settle
// and from entering VR. Ignore that key so a fresh load is Flat page.
const SCENE_2D_VIEW_KEY = 'gs.scene2dView.v2';
const SCENE_ENV_DEFAULT = { dim: '2d', lib2d: 'p5', lib3d: 'three' };
const SCENE_ENV_LIBS = { '2d': ['p5', 'canvas'], '3d': ['three', 'webgl'] };
let sceneEnv = { ...SCENE_ENV_DEFAULT };
try {
	const saved = JSON.parse(localStorage.getItem(SCENE_ENV_STORAGE_KEY) || 'null');
	if (saved && typeof saved === 'object') {
		if (saved.dim === '2d' || saved.dim === '3d') sceneEnv.dim = saved.dim;
		if (SCENE_ENV_LIBS['2d'].includes(saved.lib2d)) sceneEnv.lib2d = saved.lib2d;
		if (SCENE_ENV_LIBS['3d'].includes(saved.lib3d)) sceneEnv.lib3d = saved.lib3d;
	}
} catch { /* storage blocked or bad JSON: keep defaults */ }

function currentSceneLib() {
	return sceneEnv.dim === '2d' ? sceneEnv.lib2d : sceneEnv.lib3d;
}

const SCENE_ENV_NOTES = {
	p5: 'The AI writes p5.js sketches (instance mode) on the flat page. p5.js loads when the sketch is created.',
	'p5-window': 'The AI writes p5.js sketches (instance mode) and shows them on a panel in the scene, so they also work in a headset. p5.js loads when the sketch is created.',
	canvas: 'The AI draws with the plain HTML canvas 2D API on the flat page, with no extra library.',
	three: 'The AI builds 3D scenes with THREE.js.',
	webgl: 'The AI writes raw WebGL (its own shaders and buffers) on a canvas shown in the scene, instead of THREE.js meshes.'
};

function setSceneEnv(patch, { persist = true } = {}) {
	sceneEnv = { ...sceneEnv, ...patch };
	if (persist) {
		try { localStorage.setItem(SCENE_ENV_STORAGE_KEY, JSON.stringify(sceneEnv)); } catch { /* storage blocked */ }
	}
	renderSceneEnvUi();
}

function renderSceneEnvUi() {
	document.querySelectorAll('#dchat-dim-mode [data-dim]').forEach((btn) => {
		const on = btn.dataset.dim === sceneModePreference;
		btn.classList.toggle('active', on);
		btn.setAttribute('aria-checked', on ? 'true' : 'false');
	});
	const lib = currentSceneLib();
	document.querySelectorAll('#dchat-dim-sub [data-dim-lib]').forEach((btn) => {
		btn.hidden = btn.dataset.forDim !== sceneEnv.dim;
		const on = btn.dataset.dimLib === lib;
		btn.classList.toggle('active', on);
		btn.setAttribute('aria-checked', on ? 'true' : 'false');
	});
	const viewRow = document.getElementById('dchat-2d-view');
	if (viewRow) viewRow.hidden = sceneEnv.dim !== '2d';
	document.querySelectorAll('#dchat-2d-view [data-view]').forEach((btn) => {
		const on = btn.dataset.view === scene2dView;
		btn.classList.toggle('active', on);
		btn.setAttribute('aria-checked', on ? 'true' : 'false');
	});
	const note = document.getElementById('dchat-dim-note');
	if (note) {
		const playing = sceneEnv.dim === '2d' ? '2D' : sceneEnv.dim === '2.5d' ? '2.5D' : '3D';
		const noteKey = lib === 'p5' && scene2dView === 'window' ? 'p5-window' : lib;
		const how = sceneModePreference === 'auto' ? `Auto · playing ${playing}` : `${playing}. ${SCENE_ENV_NOTES[noteKey] || ''}`;
		note.textContent = sceneModePreference === 'auto'
			? `${how}. A prompt that says 2D or 3D wins; otherwise a platformer, puzzle, card game, tic tac toe or UI tool is 2D, and a VR world or walkthrough is 3D.`
			: how;
	}
}

document.querySelectorAll('#dchat-dim-mode [data-dim]').forEach((btn) => {
	btn.addEventListener('click', () => setSceneModePreference(btn.dataset.dim, { user: true }));
});
document.querySelectorAll('#dchat-dim-sub [data-dim-lib]').forEach((btn) => {
	btn.addEventListener('click', () => {
		setSceneEnv(btn.dataset.forDim === '2d' ? { lib2d: btn.dataset.dimLib } : { lib3d: btn.dataset.dimLib });
	});
});
document.querySelectorAll('#dchat-2d-view [data-view]').forEach((btn) => {
	btn.addEventListener('click', () => setScene2dView(btn.dataset.view, { user: true }));
});

const DEP_STATUS_LABELS = { idle: 'Not loaded', loading: 'Loading…', loaded: 'Loaded', error: 'Failed to load' };

function escapeDepText(s) {
	return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function renderDependenciesUi() {
	const list = document.getElementById('dchat-deps-list');
	if (!list || !GS_DEPS) return;
	list.innerHTML = GS_DEPS.list.map((d) => {
		const enabled = GS_DEPS.isEnabled(d.id);
		const state = GS_DEPS.status(d.id) || 'idle';
		const src = d.loadedFrom || d.src || '';
		let shownSrc = src;
		if (/^https?:/.test(src)) shownSrc = src;
		else if (src.startsWith('.') || src.startsWith('/')) {
			try { shownSrc = new URL(src, location.href).pathname; } catch { shownSrc = src; }
		}
		const toggleTitle = d.builtIn
			? 'Always loaded'
			: d.kind === 'api'
				? 'Tell the AI this API is on'
				: d.lazy
					? 'Use this when a scene needs it. The file loads on first use.'
					: 'Load on startup and tell the AI it can use this';
		return `<div class="dchat-dep" data-dep="${escapeDepText(d.id)}">
			<div class="dchat-dep-head">
				<span class="dchat-dep-name">${escapeDepText(d.name)}</span>
				<span class="dchat-dep-version">${escapeDepText(d.version)}</span>
				<label class="dchat-dep-toggle" title="${escapeDepText(toggleTitle)}">
					<input type="checkbox" data-dep-toggle="${escapeDepText(d.id)}" ${enabled ? 'checked' : ''} ${d.builtIn ? 'disabled' : ''} />
					${d.builtIn ? 'Built in' : 'On'}
				</label>
			</div>
			<div class="dchat-dep-desc">${escapeDepText(d.description)}</div>
			<div class="dchat-dep-meta">
				<span class="dchat-dep-status" data-state="${state}">${DEP_STATUS_LABELS[state] || state}</span>
				<span>${escapeDepText(shownSrc)}</span>
				<a href="${escapeDepText(d.homepage)}" target="_blank" rel="noopener">Docs</a>
			</div>
		</div>`;
	}).join('');
	const note = document.getElementById('dchat-deps-note');
	if (note) {
		const offButLoaded = GS_DEPS.list.filter((d) => !GS_DEPS.isEnabled(d.id) && GS_DEPS.status(d.id) === 'loaded');
		note.textContent = offButLoaded.length
			? `${offButLoaded.map((d) => d.name).join(', ')} stays loaded until you reload the page.`
			: 'Turning a library off takes effect on the next page load.';
	}
}

document.getElementById('dchat-deps-list')?.addEventListener('change', (e) => {
	const input = e.target.closest('[data-dep-toggle]');
	if (!input || !GS_DEPS) return;
	GS_DEPS.setEnabled(input.dataset.depToggle, input.checked);
});
if (GS_DEPS) GS_DEPS.onChange(renderDependenciesUi);
try {
	const savedPref = localStorage.getItem('gs.sceneModePreference');
	if (savedPref === 'auto' || savedPref === '2d' || savedPref === '2.5d' || savedPref === '3d') sceneModePreference = savedPref;
	localStorage.removeItem('gs.scene2dView');
	const savedView = localStorage.getItem(SCENE_2D_VIEW_KEY);
	if (savedView === 'flat' || savedView === 'window') scene2dView = savedView;
} catch { /* storage blocked */ }
if (sceneModePreference === '2d' || sceneModePreference === '2.5d' || sceneModePreference === '3d') sceneEnv.dim = sceneModePreference;
else sceneEnv.dim = '3d';
renderDependenciesUi();
renderSceneEnvUi();

function ensureScene2dWindow() {
	if (scene2dSurface && scene2dSurface.mesh && scene2dSurface.mesh.geometry) return scene2dSurface;
	// Live texture of the same 2D canvas (CanvasTexture, refreshed every
	// frame). drawElementImage is not required: we already own the canvas.
	scene2dSurface = gsCreateCanvasSurface({
		canvas: scene2dRuntime.canvas,
		context: null,
		widthMeters: 1.6,
		name: 'gs-2d-window',
		addToScene: false,
	});
	scene2dSurface.persistent = true;
	scene2dSurface.mesh.visible = false;
	systemObjectIds.add(scene2dSurface.mesh.uuid);
	return scene2dSurface;
}

// Upright panel about 1.8 m in front of the eyes, long side about 1.5 m,
// aspect taken from the canvas so a portrait page is not stretched.
function placeScene2dPanel(surface) {
	if (!surface || !surface.mesh) return;
	const mesh = surface.mesh;
	camera.updateMatrixWorld();
	const eye = camera.getWorldPosition(new THREE.Vector3());
	const forward = new THREE.Vector3();
	camera.getWorldDirection(forward);
	forward.y = 0;
	if (forward.lengthSq() < 1e-6) forward.set(0, 0, -1);
	forward.normalize();
	const pos = eye.clone().addScaledVector(forward, 1.8);
	const parent = mesh.parent || getWorldContentParent();
	parent.updateWorldMatrix(true, false);
	parent.worldToLocal(pos);
	mesh.position.copy(pos);
	mesh.up.set(0, 1, 0);
	mesh.lookAt(eye);
	const c = scene2dRuntime.canvas;
	const aspect = c.height / Math.max(1, c.width);
	surface.widthMeters = aspect >= 1 ? 1.5 / aspect : 1.5;
	surface._aspect = -1;
	surface.update();
}

// 2.5D looks like a flat game. Meshes keep their depth, but the camera is
// fixed: side-on or straight down, narrow field of view, fitted to the
// viewport. It pans with a player on that plane only. In VR the same meshes
// become a diorama in front of the headset instead of this flat view.
let gs25dRig = null;
let gs25dSavedCam = null;
let gs25dDiorama = false;
const _25box = new THREE.Box3();
const _25size = new THREE.Vector3();
const _25center = new THREE.Vector3();
const _25point = new THREE.Vector3();

function ensure25dRig() {
	if (gs25dRig) return gs25dRig;
	gs25dRig = new THREE.Group();
	gs25dRig.name = 'gs-25d-rig';
	scene.add(gs25dRig);
	systemObjectIds.add(gs25dRig.uuid);
	return gs25dRig;
}

function adopt25dChildren() {
	const rig = ensure25dRig();
	for (const child of [...scene.children]) {
		if (child === rig || child === camera) continue;
		if (systemObjectIds.has(child.uuid)) continue;
		rig.attach(child);
	}
}

function release25dRig() {
	if (!gs25dRig) return;
	gs25dRig.position.set(0, 0, 0);
	gs25dRig.quaternion.identity();
	gs25dRig.scale.set(1, 1, 1);
	gs25dRig.updateMatrixWorld(true);
	for (const child of [...gs25dRig.children]) scene.attach(child);
	scene.remove(gs25dRig);
	systemObjectIds.delete(gs25dRig.uuid);
	gs25dRig = null;
	gs25dDiorama = false;
}

function playBounds25d() {
	if (!gs25dRig || !gs25dRig.children.length) return null;
	_25box.setFromObject(gs25dRig);
	if (_25box.isEmpty()) return null;
	_25box.getSize(_25size);
	_25box.getCenter(_25center);
	if (!Number.isFinite(_25size.x)) return null;
	return { size: _25size, center: _25center };
}

// Look straight at the largest face. A side-scroller is thin along Z, so this
// is a side view. A board is thin along its normal, so the whole grid faces
// the camera. Never default to a view that turns the board edge-on.
function viewAxis25d(size) {
	if (size.x <= size.y && size.x <= size.z) return 'x';
	if (size.y <= size.x && size.y <= size.z) return 'y';
	return 'z';
}

function enter25dCamera() {
	if (gs25dSavedCam) return;
	gs25dSavedCam = {
		fov: camera.fov,
		pos: camera.position.clone(),
		quat: camera.quaternion.clone(),
		up: camera.up.clone(),
	};
	camera.fov = 18;
	camera.updateProjectionMatrix();
	gs25dLockCamera = true;
	try { cameraControls.refreshEnabled(); } catch { /* controls not ready */ }
}

function leave25dCamera() {
	if (gs25dApi) gs25dApi.hide();
	if (!gs25dSavedCam && !gs25dRig) return;
	if (gs25dSavedCam) {
		camera.fov = gs25dSavedCam.fov;
		camera.position.copy(gs25dSavedCam.pos);
		camera.quaternion.copy(gs25dSavedCam.quat);
		camera.up.copy(gs25dSavedCam.up);
		camera.updateProjectionMatrix();
		gs25dSavedCam = null;
	}
	gs25dLockCamera = false;
	try { cameraControls.refreshEnabled(); } catch { /* controls not ready */ }
	hide25dBoard();
	release25dRig();
}

function hide25dBoard() {
	if (gs25dBoard) gs25dBoard.group.visible = false;
}

function frame25dCamera() {
	hide25dBoard();
	adopt25dChildren();
	if (gs25dDiorama && gs25dRig) {
		gs25dRig.position.set(0, 0, 0);
		gs25dRig.quaternion.identity();
		gs25dRig.scale.set(1, 1, 1);
		gs25dRig.updateMatrixWorld(true);
		gs25dDiorama = false;
	}
	enter25dCamera();
	const b = playBounds25d();
	const center = b ? b.center.clone() : new THREE.Vector3(0, 1, -2);
	const size = b ? b.size : new THREE.Vector3(4, 2, 0.4);
	const axis = viewAxis25d(size);
	const fov = THREE.MathUtils.degToRad(camera.fov || 18);
	const aspect = Math.max(0.3, camera.aspect || 1);
	const tan = Math.tan(fov / 2);
	const halfW = Math.max(0.05, (axis === 'x' ? size.z : size.x) / 2);
	const halfH = Math.max(0.05, (axis === 'y' ? size.z : size.y) / 2);
	const dist = Math.max(halfH / tan, halfW / (tan * aspect)) * 1.14;
	if (axis === 'y') {
		camera.up.set(0, 0, -1);
		camera.position.set(center.x, center.y + dist, center.z);
	} else if (axis === 'x') {
		camera.up.set(0, 1, 0);
		camera.position.set(center.x + dist, center.y, center.z);
	} else {
		camera.up.set(0, 1, 0);
		camera.position.set(center.x, center.y, center.z + dist);
	}
	camera.lookAt(center);
	camera.near = Math.max(0.01, dist / 80);
	camera.far = Math.max(camera.near + 1, dist + Math.max(size.x, size.y, size.z) * 6 + 20);
	camera.updateProjectionMatrix();
}

// The live 2D canvas, extruded into a lit board and faced head-on. Same
// pixels, same state, same taps (the plane is a canvas surface).
let gs25dBoard = null;
function ensure25dBoard() {
	if (gs25dBoard) return gs25dBoard;
	const surface = gsCreateCanvasSurface({
		canvas: scene2dRuntime.canvas,
		context: null,
		widthMeters: 1.6,
		name: 'gs-25d-board',
		addToScene: false,
	});
	surface.persistent = true;
	const previous = surface.mesh.material;
	const face = new THREE.MeshStandardMaterial({
		map: surface.texture,
		emissiveMap: surface.texture,
		emissive: new THREE.Color(0xffffff),
		emissiveIntensity: 0.62,
		roughness: 0.42,
		metalness: 0,
		side: THREE.FrontSide,
		toneMapped: false,
	});
	surface.mesh.material = face;
	previous.dispose();
	const bevelMat = new THREE.MeshStandardMaterial({ color: 0xd7b56d, roughness: 0.38, metalness: 0.12 });
	const bevel = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), bevelMat);
	bevel.name = 'gs-25d-bevel';
	const shadow = new THREE.Mesh(
		new THREE.PlaneGeometry(1, 1),
		new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.35, depthWrite: false })
	);
	shadow.name = 'gs-25d-shadow';
	const group = new THREE.Group();
	group.name = 'gs-25d-board-root';
	group.add(shadow);
	group.add(bevel);
	group.add(surface.mesh);
	const amb = new THREE.AmbientLight(0xffffff, 0.55);
	const key = new THREE.DirectionalLight(0xffffff, 1.35);
	key.position.set(0.45, 1.1, 1.4);
	group.add(amb);
	group.add(key);
	group.add(key.target);
	scene.add(group);
	systemObjectIds.add(group.uuid);
	systemObjectIds.add(bevel.uuid);
	systemObjectIds.add(shadow.uuid);
	systemObjectIds.add(surface.mesh.uuid);
	group.visible = false;
	gs25dBoard = { group, bevel, shadow, surface, face };
	return gs25dBoard;
}

function layout25dBoard() {
	const board = ensure25dBoard();
	const wPx = Math.max(1, scene2dRuntime.api.width);
	const hPx = Math.max(1, scene2dRuntime.api.height);
	const h = 1.8;
	const w = h * (wPx / hPx);
	const lip = Math.min(w, h) * 0.04;
	const depth = lip;
	board.surface.widthMeters = w;
	board.surface._aspect = -1;
	board.surface.update();
	board.surface.mesh.position.set(0, 0, depth * 0.5 + 0.006);
	board.bevel.scale.set(w + lip * 2, h + lip * 2, depth);
	board.bevel.position.set(0, 0, 0);
	board.shadow.scale.set(w + lip * 2.4, h + lip * 2.4, 1);
	board.shadow.position.set(lip * 0.85, -lip * 0.7, -0.01);
	const show = !!scene2dRuntime?.api.hasContent;
	board.group.visible = show;
	board.surface.mesh.visible = show;
	return { board, w: w + lip * 2.4, h: h + lip * 2.4 };
}

function frame25dBoard() {
	if (!scene2dRuntime?.api.hasContent) {
		hide25dBoard();
		return;
	}
	const { w, h } = layout25dBoard();
	const board = gs25dBoard;
	if (gs25dDiorama) {
		board.group.position.set(0, 0, 0);
		board.group.quaternion.identity();
		board.group.scale.set(1, 1, 1);
		gs25dDiorama = false;
	}
	enter25dCamera();
	const fov = THREE.MathUtils.degToRad(18);
	camera.fov = 18;
	const aspect = Math.max(0.3, camera.aspect || 1);
	const tan = Math.tan(fov / 2);
	const dist = Math.max((h / 2) / tan, (w / 2) / (tan * aspect)) * 1.1;
	camera.up.set(0, 1, 0);
	camera.position.set(0, 0, dist);
	camera.lookAt(0, 0, 0);
	camera.near = Math.max(0.01, dist / 80);
	camera.far = dist + 30;
	camera.updateProjectionMatrix();
	board.surface.texture.needsUpdate = true;
}

function place25dBoardDiorama() {
	if (!scene2dRuntime?.api.hasContent) {
		hide25dBoard();
		return;
	}
	layout25dBoard();
	const group = gs25dBoard.group;
	group.position.set(0, 0, 0);
	group.quaternion.identity();
	group.scale.set(1, 1, 1);
	group.updateMatrixWorld(true);
	const long = Math.max(gs25dBoard.bevel.scale.x, gs25dBoard.bevel.scale.y, 0.2);
	const s = 1.4 / long;
	group.scale.setScalar(s);
	group.updateMatrixWorld(true);
	camera.updateMatrixWorld();
	const eye = camera.getWorldPosition(new THREE.Vector3());
	const forward = new THREE.Vector3();
	camera.getWorldDirection(forward);
	forward.y = 0;
	if (forward.lengthSq() < 1e-6) forward.set(0, 0, -1);
	forward.normalize();
	group.position.copy(eye).addScaledVector(forward, 1.8);
	group.lookAt(eye.x, group.position.y, eye.z);
	gs25dDiorama = true;
}

function place25dDiorama() {
	adopt25dChildren();
	if (!gs25dRig || !gs25dRig.children.length) return;
	gs25dRig.position.set(0, 0, 0);
	gs25dRig.quaternion.identity();
	gs25dRig.scale.set(1, 1, 1);
	gs25dRig.updateMatrixWorld(true);
	const b = playBounds25d();
	if (!b) return;
	const long = Math.max(b.size.x, b.size.y, b.size.z, 0.2);
	const s = 1.4 / long;
	gs25dRig.scale.setScalar(s);
	gs25dRig.updateMatrixWorld(true);
	const center = playBounds25d().center.clone();
	camera.updateMatrixWorld();
	const eye = camera.getWorldPosition(new THREE.Vector3());
	const forward = new THREE.Vector3();
	camera.getWorldDirection(forward);
	forward.y = 0;
	if (forward.lengthSq() < 1e-6) forward.set(0, 0, -1);
	forward.normalize();
	const pos = eye.clone().addScaledVector(forward, 1.8);
	gs25dRig.position.copy(pos).sub(center);
	gs25dDiorama = true;
}

function update25dCamera() {
	if (renderer.xr.isPresenting) {
		if (gs25dApi && (gs25dApi.userBuilt || gs25dApi.active || scene2dLive)) gs25dApi.placeDiorama(camera);
		else if (scene2dLive) {
			if (!gs25dDiorama) place25dBoardDiorama();
		} else if (!gs25dDiorama) place25dDiorama();
		return;
	}
	// Generated scenes use gs['2.5d']. A 2D canvas that was switched here is
	// extruded with the same helpers, so the look does not depend on the game.
	if (scene2dLive && gs25dApi && !gs25dApi.userBuilt) {
		gs25dApi.extrudeCanvas(scene2dRuntime.canvas, scene2dRuntime.api.width, scene2dRuntime.api.height);
	}
	if (gs25dApi && (gs25dApi.userBuilt || gs25dApi.hasPieces() || scene2dLive)) {
		hide25dBoard();
		enter25dCamera();
		gs25dApi.frame(camera);
		return;
	}
	if (scene2dLive) frame25dBoard();
	else frame25dCamera();
}

function applyScene2dPresentation() {
	if (!scene2dRuntime) return;
	const board = sceneEnv.dim === '2.5d' && scene2dLive;
	scene2dRuntime.api.setMode(board ? '2.5d' : sceneEnv.dim === '2d' ? '2d' : '3d');
	if (!board) scene2dRuntime.api.setView(scene2dView);
	hide25dBoard();
	// The 2D screen is a plane in the 3D view (and in a headset). A blank
	// canvas is a black rectangle, so it stays hidden until something is
	// drawn or a DOM node is placed on that screen.
	const showScreen = !!scene2dRuntime.api.hasContent;
	if (!board && sceneEnv.dim === '2d' && scene2dView === 'window' && showScreen) {
		const surface = ensureScene2dWindow();
		const parent = getWorldContentParent();
		if (surface.mesh.parent !== parent) parent.add(surface.mesh);
		surface.mesh.visible = true;
		placeScene2dPanel(surface);
	} else if (scene2dSurface) {
		scene2dSurface.mesh.visible = false;
	}
	if (gs25dBoard && !showScreen) {
		gs25dBoard.group.visible = false;
		if (gs25dBoard.surface?.mesh) gs25dBoard.surface.mesh.visible = false;
	}
	renderSceneEnvUi();
	renderSceneViewToggle();
	try { syncFlatPageP5(); } catch { /* p5 page not ready */ }
	gsRequestFrames(800);
}

// What Re-run does once the code has finished, and what the first run has to
// do too. reveal sizes the canvas that is already showing. settle is the part
// Re-run had and the first run skipped: a mesh, a p5 plane or a 2.5D piece
// built while the page is still the flat 2D default stays invisible until
// the view leaves that page. A pure gs['2d'] drawing has no mesh, so settle
// leaves the flat page alone. An explicit Environment choice (sceneModeHold)
// and a saved scene's own view are left as they are.
function presentSceneAfterCode() {
	revealSceneAfterCode();
	if (!sceneModeHold && !sceneViewRemembered) settleLoadedScene(activeScene);
	if (sceneEnv.dim === '2.5d') {
		try { update25dCamera(); } catch { /* 2.5D camera not ready */ }
	}
	revealSceneAfterCode();
}

// What the Environment 2D / 2.5D / 3D and Flat page buttons do, run after
// scene code instead of waiting for a second click. The flat page, the in-3D
// panel and the WebGL buffer are sized only once the mode is actually
// showing; a click used to be the only thing that did this after code ran.
// `again` repeats it on the next frame so a canvas that was still display:none
// (zero size) is measured after layout. The repeat does not schedule another.
function revealSceneAfterCode({ again = true } = {}) {
	try { applyScene2dPresentation(); } catch (err) { console.error('scene presentation failed:', err); }
	if (!webglCoveredByFlatPage()) {
		const canvas = renderer.domElement;
		if (canvas && canvas.classList.contains('gs-webgl-parked')) _webglParked = true;
		if (_webglParked) parkWebglCanvas(false);
		if (canvas && (canvas.width < 2 || canvas.height < 2)) applyRendererSize();
		if (sceneEnv.dim === '2.5d') {
			try { update25dCamera(); } catch { /* 2.5D camera not ready */ }
		}
	}
	gsRequestFrames(2000);
	if (!again) return;
	requestAnimationFrame(() => revealSceneAfterCode({ again: false }));
}

function renderSceneViewToggle() {
	// The window top bar no longer has a 2D / 2.5D / 3D control. If one is
	// present anyway, keep its highlight in step; always refresh Re-run.
	const root = document.getElementById('gs-scene-view');
	if (root) {
		const shown = sceneEnv.dim === '2.5d' ? '2.5d'
			: sceneEnv.dim === '2d' && scene2dView === 'window' ? '3d'
			: sceneEnv.dim === '2d' ? '2d'
			: '3d';
		for (const b of root.querySelectorAll('button')) {
			const id = b.dataset.sceneView;
			b.setAttribute('aria-checked', id === shown ? 'true' : 'false');
			b.disabled = false;
		}
	}
	syncRerunButton();
}

function sceneIsBuilding() {
	const el = document.getElementById('gs-scene-view-status');
	if (!el || el.hidden) return false;
	return /^Building\b/.test(el.textContent || '');
}

function syncRerunButton() {
	const btn = document.getElementById('gs-rerun-btn');
	if (!btn) return;
	const disabled = _rerunBusy || isLoading || codeEditorApplying || sceneIsBuilding() || !sceneCanRerun();
	btn.disabled = disabled;
	btn.setAttribute('aria-disabled', disabled ? 'true' : 'false');
}

let _rerunBusy = false;

async function rerunCurrentScene() {
	if (_rerunBusy || isLoading || codeEditorApplying || sceneIsBuilding() || !sceneCanRerun()) return;
	const sc = activeScene;
	persistImportedModelTransforms();
	const sceneCodes = (sc?.codeBlocks || []).map((block) => String(block));
	const sessionCodes = executedCodeBlocks.map((block) => String(block));
	const hasImported = typeof window.gsModelImport?.hasModels === 'function' && window.gsModelImport.hasModels();
	if (!sceneCodes.length && !sessionCodes.length && !hasImported) return;
	const href = location.href;
	_rerunBusy = true;
	syncRerunButton();
	try {
		if (sc && sc.loadedFrom === 'community') {
			const review = await reviewCommunityCode(sceneCodes, sc.communityId || sc.id);
			if (!review.safe) {
				await rejectCommunityReview(review, sc.communityId || sc.id);
				return;
			}
		}
		_rerunHoldMode = true;
		// Keep the already-loaded meshes. clearUserObjects would dispose them,
		// and a large import has no gsImportModel block to load them again.
		const heldModels = window.gsModelImport?.holdForRerun?.() || [];
		clearUserObjects();
		window.gsModelImport?.releaseAfterRerun?.(heldModels);
		if (typeof window.gsModelImport?.restoreMissing === 'function') await window.gsModelImport.restoreMissing();
		// Imported models are already back. Run the other blocks after them so
		// code that looks the model up finds it. Import blocks are skipped here
		// because re-running them would dispose the model that was just kept.
		if (sc) {
			for (let i = 0; i < sceneCodes.length; i++) {
				if (isImportedModelBlock(sceneCodes[i])) continue;
				await executeVrCode(sceneCodes[i], sceneBlockKey(sc, i));
			}
		}
		for (let i = 0; i < sessionCodes.length; i++) {
			if (isImportedModelBlock(sessionCodes[i])) continue;
			await executeVrCode(sessionCodes[i], sessionBlockKey(i));
		}
		presentSceneAfterCode();
		notifyCodeEditorExternalChange();
		renderDomSceneList();
		const btn = document.getElementById('gs-rerun-btn');
		if (btn) btn.dataset.runs = String(Number(btn.dataset.runs || 0) + 1);
		updateStatus('Scene re-run', 'connected');
	} catch (err) {
		console.error('Re-run failed:', err);
		updateStatus(`Re-run failed: ${err.message || err}`, 'error');
	} finally {
		_rerunHoldMode = false;
		_rerunBusy = false;
		syncRerunButton();
		if (location.href !== href) console.warn('Re-run changed the page URL');
	}
}

function sceneHasCode() {
	return (activeScene?.codeBlocks?.length || 0) + executedCodeBlocks.length > 0;
}

function sceneCanRerun() {
	if (sceneHasCode()) return true;
	return typeof window.gsModelImport?.hasModels === 'function' && window.gsModelImport.hasModels();
}

function enterEmptyMode(id) {
	sceneModePreference = id === '2d' || id === '2.5d' || id === '3d' ? id : '3d';
	try { localStorage.setItem('gs.sceneModePreference', sceneModePreference); } catch { /* storage blocked */ }
	sceneEnv.dim = sceneModePreference === 'auto' ? '3d' : sceneModePreference;
	if (sceneEnv.dim === '2d') scene2dView = 'flat';
	if (sceneEnv.dim === '2.5d') gs25dApi?.presentEmpty();
	else gs25dApi?.clearPlaceholders();
	applyScene2dPresentation();
	renderSceneViewToggle();
}

function placeSceneViewStatus() {
	const el = document.getElementById('gs-scene-view-status');
	if (!el || el.hidden) return;
	const chat = document.getElementById('desktop-chat');
	const header = document.getElementById('desktop-chat-header');
	const chatGone = !chat || chat.classList.contains('hidden') || chat.hidden;
	let below = 0;
	if (!chatGone && header) {
		const rect = header.getBoundingClientRect();
		if (rect.height > 0 && rect.bottom > 0 && rect.top < window.innerHeight) below = rect.bottom + 8;
	}
	el.style.bottom = 'auto';
	el.style.top = below > 0
		? `max(${Math.round(below)}px, calc(env(safe-area-inset-top, 0px) + 8px))`
		: 'calc(env(safe-area-inset-top, 0px) + 12px)';
	if (chatGone) return;
	const toast = el.getBoundingClientRect();
	const panel = chat.getBoundingClientRect();
	const overlaps = toast.width > 0 && toast.left < panel.right - 4 && toast.right > panel.left + 4
		&& toast.top < panel.bottom - 4 && toast.bottom > panel.top + 4;
	if (!overlaps) return;
	const gap = 8;
	if (panel.bottom > 0 && window.innerHeight - panel.bottom - gap - toast.height >= 8) {
		const y = Math.round(panel.bottom + gap);
		el.style.top = `max(${y}px, calc(env(safe-area-inset-top, 0px) + 8px))`;
		return;
	}
	el.style.top = 'auto';
	el.style.bottom = 'calc(env(safe-area-inset-bottom, 0px) + 12px)';
}

function setSceneViewStatus(text) {
	const el = document.getElementById('gs-scene-view-status');
	if (!el) return;
	el.hidden = !text;
	el.textContent = text || '';
	placeSceneViewStatus();
	syncRerunButton();
}

window.addEventListener('resize', placeSceneViewStatus);
window.visualViewport?.addEventListener('resize', placeSceneViewStatus);
window.visualViewport?.addEventListener('scroll', placeSceneViewStatus);
const statusChat = document.getElementById('desktop-chat');
if (statusChat && typeof MutationObserver === 'function') {
	const watch = new MutationObserver(() => placeSceneViewStatus());
	watch.observe(statusChat, { attributes: true, attributeFilter: ['class', 'style', 'hidden'] });
	const statusHeader = document.getElementById('desktop-chat-header');
	if (statusHeader) watch.observe(statusHeader, { attributes: true, attributeFilter: ['style'] });
}

function setSceneModePreference(next, { persist = true } = {}) {
	sceneModeHold = true;
	sceneViewLocked = false;
	sceneModePreference = normalizeSceneModePreference(next);
	if (sceneModePreference === '2d' || sceneModePreference === '2.5d' || sceneModePreference === '3d') sceneEnv.dim = sceneModePreference;
	if (persist) {
		try { localStorage.setItem('gs.sceneModePreference', sceneModePreference); } catch { /* storage blocked */ }
	}
	applyScene2dPresentation();
}

function setScene2dView(next, { user = false, auto = false } = {}) {
	if (user || !auto) {
		sceneModeHold = true;
		sceneViewLocked = false;
	}
	scene2dView = normalizeScene2dView(next);
	// Only the Flat page / In 3D buttons write the preference. Settle, scene
	// load, and entering VR change the view for this session only.
	if (user) {
		try { localStorage.setItem(SCENE_2D_VIEW_KEY, scene2dView); } catch { /* storage blocked */ }
	}
	applyScene2dPresentation();
}

// Drop a temporary view switch and play the saved default again. A loaded
// scene calls this before its own code, so the next scene does not inherit
// the previous scene's 3D view.
function restoreSavedPlayback() {
	let pref = '2d';
	let view = 'flat';
	try {
		const savedPref = localStorage.getItem('gs.sceneModePreference');
		if (savedPref === 'auto' || savedPref === '2d' || savedPref === '2.5d' || savedPref === '3d') pref = savedPref;
		const savedView = localStorage.getItem(SCENE_2D_VIEW_KEY);
		if (savedView === 'flat' || savedView === 'window') view = savedView;
	} catch { /* storage blocked */ }
	sceneModePreference = pref;
	scene2dView = view;
	sceneEnv.dim = (pref === '2d' || pref === '2.5d' || pref === '3d') ? pref : '3d';
	applyScene2dPresentation();
	renderSceneViewToggle();
}

function sceneHasSpatialContent() {
	return userContentRoots().some((obj) => {
		if (!obj || obj.isLight) return false;
		if (obj.isMesh || obj.isSprite || obj.isPoints || obj.isLine || obj.isLineSegments) return true;
		let found = false;
		obj.traverse?.((child) => {
			if (child.isMesh || child.isSprite || child.isPoints || child.isLine || child.isLineSegments) found = true;
		});
		return found;
	});
}

function applyTemporaryMode(mode, view) {
	if (mode === '2d' || mode === '2.5d' || mode === '3d') sceneEnv.dim = mode;
	if (view === 'flat' || view === 'window') scene2dView = view;
	else if (mode === '2d') scene2dView = 'flat';
	applyScene2dPresentation();
	renderSceneViewToggle();
	if (sceneEnv.dim === '2.5d') update25dCamera();
}

// A scene that builds meshes and does not draw on the 2D screen is shown in
// 3D. A scene that does both keeps the 2D panel in that 3D view. Nothing is
// written to the saved default. gs['2.5d'] keeps 2.5D. A call to
// setPreference / setView, or a manual toggle, sets sceneModeHold and is kept.
function presentLoadedScene() {
	if (sceneModeHold || sceneViewRemembered) return;
	if (scene25dLive) {
		applyTemporaryMode('2.5d');
		return;
	}
	if (!sceneHasSpatialContent()) return;
	if (sceneEnv.dim === '3d') return;
	if (sceneEnv.dim === '2.5d') {
		sceneEnv.dim = '3d';
		applyScene2dPresentation();
		renderSceneViewToggle();
		return;
	}
	if (scene2dView !== 'window') setScene2dView('window', { auto: true });
}

function settleLoadedScene(record) {
	presentLoadedScene(record);
	requestAnimationFrame(() => presentLoadedScene(record));
}

function applyRememberedSceneView(data) {
	const view = rememberedSceneView(data);
	if (!view) return false;
	sceneModePreference = view.preference;
	sceneEnv.dim = view.mode;
	scene2dView = view.view;
	sceneModeHold = view.chosen;
	sceneViewLocked = view.chosen;
	sceneViewRemembered = true;
	applyScene2dPresentation();
	renderSceneViewToggle();
	return true;
}

function applyLoadedSceneMode(data) {
	if (applyRememberedSceneView(data)) return;
	// A record from before scenes stored a chosen flag. Missing mode plays
	// as 3D. This does not write the viewer's saved Environment default.
	const mode = playbackSceneMode(data && data.sceneMode);
	sceneEnv.dim = mode;
	if (data && (data.sceneModePreference === 'auto' || data.sceneModePreference === '2d' || data.sceneModePreference === '2.5d' || data.sceneModePreference === '3d')) {
		sceneModePreference = data.sceneModePreference;
	} else {
		sceneModePreference = mode;
	}
	if (data && (data.scene2dView === 'flat' || data.scene2dView === 'window')) scene2dView = data.scene2dView;
	sceneModeHold = false;
	sceneViewLocked = false;
	sceneViewRemembered = false;
	applyScene2dPresentation();
}

function applyPromptSceneMode(prompt) {
	const decision = decideSceneMode({ prompt, preference: sceneModePreference });
	sceneEnv.dim = decision.mode;
	applyScene2dPresentation();
	return decision;
}

// A block that touches gs['2d'] is a 2D scene even when the prompt decision
// stayed on 3D (tic tac toe, or code that arrived from an external agent).
// Coming from 3D opens the flat page. An already-windowed 2D scene stays put.
function ensureScene25dFromCode() {
	scene25dLive = true;
	if (!gs25dApi) return;
	if (_rerunHoldMode) return;
	if (sceneEnv.dim === '2.5d' || sceneEnv.dim === '2d') return;
	if (sceneViewLocked) return;
	sceneEnv.dim = '2.5d';
	applyScene2dPresentation();
	renderSceneViewToggle();
}

function ensureScene2dFromCode() {
	scene2dLive = true;
	if (!scene2dRuntime) return;
	if (_rerunHoldMode) return;
	// Already showing this canvas (flat, in the 3D panel, or on the 2.5D
	// board). An onUpdate that reads gs['2d'] must not snap the view back.
	// If the page is supposed to be flat but the canvas is still display:none,
	// the mode was set without the presentation pass. Show it.
	if (sceneEnv.dim === '2d' || sceneEnv.dim === '2.5d') {
		const root = document.getElementById('gs-2d-root');
		const wantFlat = sceneEnv.dim === '2d' && scene2dView === 'flat';
		if (wantFlat && root && !root.classList.contains('gs-2d-flat')) applyScene2dPresentation();
		return;
	}
	if (sceneViewLocked) return;
	sceneEnv.dim = '2d';
	scene2dView = 'flat';
	applyScene2dPresentation();
	renderSceneViewToggle();
}

scene2dRuntime = createScene2dRuntime(document);
scene2dRuntime.api.onContent(() => {
	applyScene2dPresentation();
	if (sceneEnv.dim === '2.5d') update25dCamera();
});
gs25dApi = createScene25d(THREE, scene, (obj) => systemObjectIds.add(obj.uuid));
gs25dApi.setPlayPointer((px, py, type) => {
	const canvas = scene2dRuntime.canvas;
	const rect = canvas.getBoundingClientRect();
	const w = Math.max(1, scene2dRuntime.api.width);
	const h = Math.max(1, scene2dRuntime.api.height);
	const clientX = rect.width > 0 ? rect.left + (px / w) * rect.width : px;
	const clientY = rect.height > 0 ? rect.top + (py / h) * rect.height : py;
	const buttons = type === 'up' ? 0 : 1;
	const init = { bubbles: true, cancelable: true, composed: true, view: window, clientX, clientY, button: 0, buttons };
	const fire = (ev) => {
		Object.defineProperty(ev, 'offsetX', { value: px });
		Object.defineProperty(ev, 'offsetY', { value: py });
		canvas.dispatchEvent(ev);
	};
	fire(new PointerEvent(type === 'up' ? 'pointerup' : 'pointerdown', { ...init, pointerId: 1, pointerType: 'mouse', isPrimary: true }));
	if (type === 'up') fire(new MouseEvent('click', init));
});
scene2dApi = scene2dRuntime.api;
window.gs2d = scene2dApi;
scene2dRuntime.setOnFrame(() => {
	if (sceneEnv.dim === '2d' && scene2dView === 'flat') return;
	if (scene2dSurface?.mesh?.visible) scene2dSurface.texture.needsUpdate = true;
	gsRequestFrames(200);
});
function playingSceneMode() {
	return sceneEnv.dim === '2.5d' ? '2.5d' : sceneEnv.dim === '2d' ? '2d' : '3d';
}

function cacheCurrentVersion() {
	const blocks = {
		sceneBlocks: [...(activeScene?.codeBlocks || [])].map(String),
		sessionBlocks: executedCodeBlocks.map(String),
	};
	if (!blocks.sceneBlocks.length && !blocks.sessionBlocks.length) return;
	sceneVersionCache[playingSceneMode()] = { ...blocks, view: scene2dView };
}

async function replaySceneBlocks(sceneBlocks, sessionBlocks) {
	if (activeScene) activeScene.codeBlocks = sceneBlocks.slice();
	executedCodeBlocks = sessionBlocks.slice();
	clearUserObjects();
	const sc = activeScene;
	for (let i = 0; i < (sc?.codeBlocks || []).length; i++) {
		await executeVrCode(sc.codeBlocks[i], sceneBlockKey(sc, i));
	}
	for (let i = 0; i < executedCodeBlocks.length; i++) {
		await executeVrCode(executedCodeBlocks[i], sessionBlockKey(i));
	}
	try { syncCodeEditorFromState({ force: true }); } catch { /* editor not ready */ }
	renderDomSceneList();
}

async function restoreSceneVersion(mode) {
	const snap = sceneVersionCache[mode];
	if (!snap) return false;
	sceneRebuildToken += 1;
	sceneRebuildArmed = 0;
	sceneEnv.dim = mode;
	if (mode === '2d') scene2dView = snap.view === 'window' ? 'window' : 'flat';
	applyScene2dPresentation();
	await replaySceneBlocks(snap.sceneBlocks, snap.sessionBlocks);
	setSceneViewStatus('');
	updateStatus(mode === '2.5d' ? 'Restored 2.5D' : mode === '2d' ? 'Restored 2D' : 'Restored 3D', 'connected');
	renderSceneViewToggle();
	return true;
}

function rebuildPrompt(target) {
	if (target === '2.5d') {
		return 'Rebuild the current game as 2.5D. The response must be a 2.5D scene: put the playable code in a vr-exec block that uses gs[\'2.5d\'] (setSize, layer, raisedBox, raisedButton, raisedPanel, raisedText, token). Keep the same rules, layout and state. Do not reply with prose only. Do not pass a tiny depth and do not move the camera.';
	}
	return 'Rebuild the current game as 2D. The response must be a 2D scene: put the playable code in a vr-exec block that uses gs[\'2d\'] (canvas, ctx, width, height, onResize, onUpdate). Keep the same rules and state. Lay out from gs[\'2d\'].width and height. Do not reply with prose only and do not build a THREE scene.';
}

async function chooseScenePresentation(id) {
	if (id === '2d' && sceneEnv.dim === '2d') { setScene2dView('flat', { user: true }); return; }
	if (id === '3d' && sceneEnv.dim === '2d') { setScene2dView('window', { user: true }); return; }
	// A live 2D canvas stays that game. 2.5D is the same picture on a board,
	// not a newly generated scene, so the cells and the state do not change.
	if (scene2dLive && (sceneEnv.dim === '2d' || sceneEnv.dim === '2.5d')) {
		if (id === '2.5d') {
			sceneEnv.dim = '2.5d';
			applyScene2dPresentation();
			return;
		}
		if (id === '2d' && sceneEnv.dim === '2.5d') {
			sceneEnv.dim = '2d';
			scene2dView = 'flat';
			applyScene2dPresentation();
			return;
		}
		if (id === '3d' && sceneEnv.dim === '2.5d') {
			sceneEnv.dim = '2d';
			scene2dView = 'window';
			applyScene2dPresentation();
			return;
		}
	}
	if (id === '2.5d' && sceneEnv.dim === '2.5d') {
		applyScene2dPresentation();
		return;
	}
	if (id === '3d' && sceneEnv.dim === '2.5d' && sceneVersionCache['3d']) {
		cacheCurrentVersion();
		sceneModePreference = '3d';
		try { localStorage.setItem('gs.sceneModePreference', '3d'); } catch { /* storage blocked */ }
		await restoreSceneVersion('3d');
		return;
	}
	if ((id === '2d' || id === '2.5d') && sceneVersionCache[id] && sceneEnv.dim !== id) {
		cacheCurrentVersion();
		sceneModePreference = id;
		try { localStorage.setItem('gs.sceneModePreference', id); } catch { /* storage blocked */ }
		await restoreSceneVersion(id);
		return;
	}
	if (!sceneHasCode()) {
		enterEmptyMode(id);
		return;
	}
	if (id === '3d' && sceneEnv.dim === '3d') return;
	if (id === '3d') {
		sceneModePreference = '3d';
		try { localStorage.setItem('gs.sceneModePreference', '3d'); } catch { /* storage blocked */ }
		sceneEnv.dim = '3d';
		gs25dApi?.clearPlaceholders();
		applyScene2dPresentation();
		return;
	}
	sceneModePreference = id;
	try { localStorage.setItem('gs.sceneModePreference', id); } catch { /* storage blocked */ }
	cacheCurrentVersion();
	const token = ++sceneRebuildToken;
	sceneRebuildArmed = token;
	const label = id === '2.5d' ? 'Building 2.5D…' : 'Building 2D…';
	setSceneViewStatus(label);
	updateStatus(label, '');
	renderSceneViewToggle();
	try {
		await sendMessage(rebuildPrompt(id));
	} catch (err) {
		if (token === sceneRebuildToken) {
			sceneRebuildArmed = 0;
			setSceneViewStatus('');
			updateStatus(err?.message || 'Could not rebuild', 'error');
		}
	}
}

window.gsSceneMode = {
	decide: decideSceneMode,
	preference: () => sceneModePreference,
	playing: () => sceneEnv.dim,
	view: () => scene2dView,
	chosen: () => sceneModeHold === true,
	remembered: () => sceneViewRemembered === true,
	setPreference: (v) => setSceneModePreference(v),
	setView: (v) => setScene2dView(v),
	setStatus: (text) => setSceneViewStatus(text),
	applyRecord: (data) => applyLoadedSceneMode(data),
	capture() {
		const data = buildSceneData(activeScene?.name || 'Captured');
		return {
			name: data.name,
			sceneMode: data.sceneMode,
			sceneModePreference: data.sceneModePreference,
			scene2dView: data.scene2dView,
			sceneModeChosen: data.sceneModeChosen,
			codeBlocks: data.codeBlocks,
		};
	},
	async load(data) {
		const result = await loadSceneData(data, (data && data.name) || 'Loaded');
		return {
			name: result?.sc?.name || '',
			playing: sceneEnv.dim,
			preference: sceneModePreference,
			view: scene2dView,
			chosen: sceneModeHold === true,
			remembered: sceneViewRemembered === true,
		};
	},
	release() {
		setActiveScene(null);
		return { playing: sceneEnv.dim, preference: sceneModePreference, view: scene2dView, chosen: sceneModeHold === true };
	},
	choose: (id) => chooseScenePresentation(id),
	// Lets a test (or a later switch) restore a version without the model.
	preloadVersion(mode, blocks) {
		sceneVersionCache[mode] = {
			sceneBlocks: [],
			sessionBlocks: [...blocks].map(String),
			view: 'flat',
		};
		renderSceneViewToggle();
	},
};
applyScene2dPresentation();
if (!sceneHasCode() && (sceneEnv.dim === '2d' || sceneEnv.dim === '2.5d')) {
	if (sceneEnv.dim === '2.5d') gs25dApi?.presentEmpty();
}

// Canvas surfaces: a <canvas> shown on a plane in the 3D scene so 2D (p5 /
// canvas) and raw-WebGL content is visible on desktop, phone and in a
// headset alike. The texture is re-uploaded every frame.
function gsCreateCanvasSurface(opts = {}) {
	const {
		width = 1024,
		height = 768,
		context = '2d',
		contextAttributes = {},
		widthMeters = 1.6,
		position = [0, 1.4, -2],
		name = 'gs-canvas-surface',
		addToScene = true
	} = opts;
	const canvas = opts.canvas || document.createElement('canvas');
	if (!opts.canvas) { canvas.width = width; canvas.height = height; }
	let ctx = null;
	if (context) {
		// preserveDrawingBuffer: the texture upload may happen after the
		// browser has presented the WebGL canvas, which would otherwise be blank.
		const attrs = context === '2d' ? contextAttributes : { preserveDrawingBuffer: true, antialias: true, ...contextAttributes };
		ctx = canvas.getContext(context, attrs);
		if (!ctx) throw new Error(`Could not create a "${context}" canvas context`);
	}
	const texture = new THREE.CanvasTexture(canvas);
	texture.colorSpace = THREE.SRGBColorSpace;
	const material = new THREE.MeshBasicMaterial({ map: texture, side: THREE.DoubleSide, toneMapped: false });
	const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), material);
	mesh.name = name;
	mesh.position.set(position[0] || 0, position[1] || 0, position[2] || 0);
	const surface = {
		canvas, ctx, gl: context && context !== '2d' ? ctx : null, mesh, texture,
		autoUpdate: true,
		widthMeters,
		_aspect: 0,
		setSource(nextCanvas) {
			if (!nextCanvas || surface.canvas === nextCanvas) return;
			surface.canvas = nextCanvas;
			texture.image = nextCanvas;
			texture.needsUpdate = true;
		},
		update() {
			const c = surface.canvas;
			if (!c || !c.width || !c.height) return;
			const aspect = c.height / c.width;
			if (aspect !== surface._aspect) {
				surface._aspect = aspect;
				mesh.scale.set(surface.widthMeters, surface.widthMeters * aspect, 1);
			}
			if (surface.autoUpdate) texture.needsUpdate = true;
		},
		dispose() {
			gsSurfaces.delete(surface);
			const i = window._vrAnimations.indexOf(surface._tick);
			if (i >= 0) window._vrAnimations.splice(i, 1);
			if (surface.p5) { try { surface.p5.remove(); } catch { /* already removed */ } }
			surface.host?.remove();
			mesh.parent?.remove(mesh);
			mesh.geometry.dispose();
			material.dispose();
			texture.dispose();
		}
	};
	surface._tick = () => {
		if (!mesh.visible) return;
		surface.update();
	};
	// Re-uploading a canvas is not a reason to keep drawing. A sketch that
	// animates (p5 replaces this tick) or a 2D game (it asks for frames)
	// still runs at full rate.
	surface._tick._gsCanvasUpload = true;
	surface.update();
	window._vrAnimations.push(surface._tick);
	gsSurfaces.add(surface);
	if (addToScene) getWorldContentParent().add(mesh);
	return surface;
}

// p5 sketches created while the flat page is showing. They are not scene
// meshes, so settling a first run does not treat them as 3D and leave the page.
const flatPageP5 = new Set();
const P5_OFFSCREEN_HOST = 'position:fixed;left:-10000px;top:0;width:1px;height:1px;overflow:hidden;pointer-events:none;';

function placeP5Surface(surface) {
	if (!surface || !surface.host) return;
	const flat = webglCoveredByFlatPage();
	if (flat) {
		const root = document.getElementById('gs-2d-root');
		surface.host.classList.add('gs-p5-flat');
		surface.host.style.cssText = '';
		if (root && surface.host.parentElement !== root) root.appendChild(surface.host);
		if (surface.mesh.parent) surface.mesh.parent.remove(surface.mesh);
		driveFlatP5(surface);
		return;
	}
	surface.host.classList.remove('gs-p5-flat');
	surface.host.style.cssText = P5_OFFSCREEN_HOST;
	if (surface.host.parentElement !== document.body) document.body.appendChild(surface.host);
	const parent = getWorldContentParent();
	if (surface.mesh.parent !== parent) parent.add(surface.mesh);
	surface.mesh.visible = true;
}

function driveFlatP5(surface) {
	if (!surface || surface._flatRaf || !surface.looping) return;
	const step = (t) => {
		surface._flatRaf = 0;
		if (!flatPageP5.has(surface) || !surface.looping || !webglCoveredByFlatPage()) return;
		try { surface._tick(t); } catch { /* the tick already logs sketch errors */ }
		surface._flatRaf = requestAnimationFrame(step);
	};
	surface._flatRaf = requestAnimationFrame(step);
}

function syncFlatPageP5() {
	for (const surface of flatPageP5) placeP5Surface(surface);
}

// p5.js sketch (instance mode). On the flat page the canvas fills that page
// and draws on its own frame, because the WebGL loop is parked. In 3D, or
// In 3D for a 2D scene, it is a panel. p5's own requestAnimationFrame stops
// during an immersive XR session, so the app's render loop calls p.redraw().
async function gsCreateP5Surface(sketch, opts = {}) {
	if (typeof sketch !== 'function') throw new Error('gsCreateP5Surface(sketch): sketch must be a function (p) => { p.setup = ...; p.draw = ... }');
	if (typeof window.gsRequire !== 'function') throw new Error('gsRequire is unavailable (dependency loader missing from index.html)');
	const P5 = await window.gsRequire('p5');
	const flat = webglCoveredByFlatPage();
	const host = document.createElement('div');
	host.className = 'gs-p5-host';
	host.style.cssText = P5_OFFSCREEN_HOST;
	document.body.appendChild(host);
	const placeholder = document.createElement('canvas');
	placeholder.width = opts.width || 800;
	placeholder.height = opts.height || 600;
	const surface = gsCreateCanvasSurface({ ...opts, canvas: placeholder, context: null, addToScene: !flat, name: opts.name || 'gs-p5-surface' });
	surface.host = host;
	surface.looping = true;
	let lastTime = 0;
	const wrapped = (p) => {
		const nativeNoLoop = p.noLoop.bind(p);
		p.loop = () => { surface.looping = true; driveFlatP5(surface); };
		p.noLoop = () => { surface.looping = false; };
		sketch(p);
		nativeNoLoop(); // p5 draws once after setup, then the app drives frames
	};
	const instance = new P5(wrapped, host);
	surface.p5 = instance;
	const baseTick = surface._tick;
	surface._tick = (time) => {
		if (instance.canvas && surface.canvas !== instance.canvas) surface.setSource(instance.canvas);
		if (surface.looping && instance._setupDone !== false && typeof instance.draw === 'function') {
			const t = typeof time === 'number' ? time : performance.now();
			instance.deltaTime = lastTime ? t - lastTime : 16.7;
			lastTime = t;
			try { instance.redraw(); } catch (e) { console.error('p5 sketch error:', e); surface.looping = false; }
		}
		baseTick();
	};
	const i = window._vrAnimations.indexOf(baseTick);
	if (i >= 0) window._vrAnimations[i] = surface._tick;
	const baseDispose = surface.dispose.bind(surface);
	surface.dispose = () => {
		if (surface._flatRaf) cancelAnimationFrame(surface._flatRaf);
		flatPageP5.delete(surface);
		baseDispose();
	};
	flatPageP5.add(surface);
	placeP5Surface(surface);
	return surface;
}

window.gsCreateCanvasSurface = gsCreateCanvasSurface;

// ----------------------------------------------------------------------------
// Pointer input for canvas surfaces (p5 sketches and blank canvases)
// ----------------------------------------------------------------------------
// A controller ray (or a Quest hand's pinch ray), a desktop mouse or a phone
// touch on a surface mesh is turned into pointer + mouse events on the
// surface's canvas, at the matching canvas pixel. p5 listens on window and
// computes mouseX/mouseY from the canvas's client rect, so the events carry
// clientX/clientY in that rect (the p5 host is laid out off-screen); a canvas
// that isn't in the document gets canvas-pixel clientX/offsetX instead.
// This only reads the surface; the per-frame texture upload is untouched.
const _surfaceRaycaster = new THREE.Raycaster();
const _surfaceMeshes = [];
const _surfaceHover = [null, null];     // per XR controller: { surface, uv }
const _surfacePressed = [null, null];   // per XR controller: surface held by the trigger

function surfaceForMesh(mesh) {
	for (const sf of gsSurfaces) if (sf.mesh === mesh) return sf;
	return null;
}

/** First canvas-surface hit along the raycaster's ray, or null. */
function intersectCanvasSurfaces(raycaster) {
	if (!gsSurfaces.size) return null;
	_surfaceMeshes.length = 0;
	for (const sf of gsSurfaces) {
		const m = sf.mesh;
		if (m && m.parent && m.visible) _surfaceMeshes.push(m);
	}
	if (!_surfaceMeshes.length) return null;
	const hits = raycaster.intersectObjects(_surfaceMeshes, false);
	for (const h of hits) {
		if (!h.uv) continue;
		const surface = surfaceForMesh(h.object);
		if (surface) return { surface, uv: h.uv.clone(), point: h.point, face: h.face, distance: h.distance };
	}
	return null;
}

function dispatchSurfacePointer(surface, uv, type, { pointerId = 1, pressed = false } = {}) {
	const canvas = surface && surface.canvas;
	if (!canvas || !uv) return;
	const u = Math.min(1, Math.max(0, uv.x));
	const v = Math.min(1, Math.max(0, 1 - uv.y));
	const rect = canvas.isConnected ? canvas.getBoundingClientRect() : null;
	let clientX, clientY, offsetX, offsetY;
	if (rect && rect.width > 0 && rect.height > 0) {
		offsetX = u * rect.width;
		offsetY = v * rect.height;
		clientX = rect.left + offsetX;
		clientY = rect.top + offsetY;
	} else {
		offsetX = clientX = u * canvas.width;
		offsetY = clientY = v * canvas.height;
	}
	const buttons = pressed ? 1 : 0;
	const init = {
		bubbles: true, cancelable: true, composed: true, view: window,
		clientX, clientY, screenX: clientX, screenY: clientY, button: 0, buttons
	};
	const fire = (ev) => {
		Object.defineProperty(ev, 'offsetX', { value: offsetX });
		Object.defineProperty(ev, 'offsetY', { value: offsetY });
		canvas.dispatchEvent(ev);
	};
	const pointer = (t) => fire(new PointerEvent(t, { ...init, pointerId, pointerType: 'mouse', isPrimary: true, pressure: pressed ? 0.5 : 0 }));
	const mouse = (t) => fire(new MouseEvent(t, init));
	if (type === 'move') { pointer('pointermove'); mouse('mousemove'); }
	else if (type === 'down') { pointer('pointerdown'); mouse('mousedown'); }
	else if (type === 'up') { pointer('pointerup'); mouse('mouseup'); mouse('click'); }
	else if (type === 'cancel') { pointer('pointerup'); mouse('mouseup'); }
}

/**
 * One XR controller's ray vs the canvas surfaces. A window hit that is closer
 * wins (returns null). Sends pointermove when the hit pixel changes and puts
 * the reticle on the sketch as a small white dot.
 */
function updateSurfacePointer(i, rayOrigin, rayDir, uiIntersects, reticle) {
	// Surfaces are world content, so they stay clickable with the UI hidden.
	let surfHit = null;
	if (gsSurfaces.size) {
		_surfaceRaycaster.set(rayOrigin, rayDir);
		surfHit = intersectCanvasSurfaces(_surfaceRaycaster);
		if (surfHit && uiIntersects.length > 0 && uiIntersects[0].distance <= surfHit.distance) surfHit = null;
	}
	const pressedSurface = _surfacePressed[i];
	if (surfHit && (!pressedSurface || surfHit.surface === pressedSurface)) {
		const prev = _surfaceHover[i];
		if (!prev || prev.surface !== surfHit.surface || !prev.uv.equals(surfHit.uv)) {
			dispatchSurfacePointer(surfHit.surface, surfHit.uv, 'move', { pointerId: 10 + i, pressed: !!pressedSurface });
		}
		_surfaceHover[i] = { surface: surfHit.surface, uv: surfHit.uv };
	} else if (!pressedSurface) {
		_surfaceHover[i] = null;
	}
	if (surfHit && reticle) {
		reticle.position.copy(surfHit.point);
		_tmpSurfNormal.copy(surfHit.face.normal).transformDirection(surfHit.surface.mesh.matrixWorld);
		if (_tmpSurfNormal.dot(rayDir) > 0) _tmpSurfNormal.negate();
		reticle.lookAt(surfHit.point.x + _tmpSurfNormal.x, surfHit.point.y + _tmpSurfNormal.y, surfHit.point.z + _tmpSurfNormal.z);
		reticle.material.color.setHex(0xffffff);
		reticle.visible = true;
	}
	return surfHit;
}
const _tmpSurfNormal = new THREE.Vector3();

// Desktop mouse / phone touch on a surface in the 3D view. Capture phase on
// the WebGL canvas so a press that lands on a sketch doesn't also orbit.
const _surfaceNdc = new THREE.Vector2();
let _desktopSurfaceDrag = null; // { kind: '25d'|'surface', surface?, pointerId }
function desktopSurfaceHit(e) {
	if (renderer.xr.isPresenting || mobileXRMode) return null;
	const r = renderer.domElement.getBoundingClientRect();
	if (!r.width || !r.height) return null;
	_surfaceNdc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
	if (gs25dApi && gs25dApi.active) {
		const pieceHit = gs25dApi.pick(camera, _surfaceNdc);
		if (pieceHit) return { kind: '25d', pieceHit };
	}
	_surfaceRaycaster.setFromCamera(_surfaceNdc, camera);
	const hit = intersectCanvasSurfaces(_surfaceRaycaster);
	return hit ? { kind: 'surface', hit } : null;
}
renderer.domElement.addEventListener('pointerdown', (e) => {
	if (e.button !== 0 && e.pointerType === 'mouse') return;
	const hit = desktopSurfaceHit(e);
	if (!hit) return;
	e.stopImmediatePropagation();
	e.preventDefault();
	if (hit.kind === '25d') {
		_desktopSurfaceDrag = { kind: '25d', pointerId: e.pointerId };
		try { renderer.domElement.setPointerCapture(e.pointerId); } catch { /* ignore */ }
		gs25dApi.pointer(hit.pieceHit, 'down');
		return;
	}
	_desktopSurfaceDrag = { kind: 'surface', surface: hit.hit.surface, pointerId: e.pointerId };
	try { renderer.domElement.setPointerCapture(e.pointerId); } catch { /* ignore */ }
	dispatchSurfacePointer(hit.hit.surface, hit.hit.uv, 'move', { pressed: false });
	dispatchSurfacePointer(hit.hit.surface, hit.hit.uv, 'down', { pressed: true });
}, true);
renderer.domElement.addEventListener('pointermove', (e) => {
	if (_desktopSurfaceDrag) {
		if (e.pointerId !== _desktopSurfaceDrag.pointerId) return;
		e.stopImmediatePropagation();
		if (_desktopSurfaceDrag.kind === '25d') return;
		const hit = desktopSurfaceHit(e);
		if (hit && hit.kind === 'surface' && hit.hit.surface === _desktopSurfaceDrag.surface) dispatchSurfacePointer(hit.hit.surface, hit.hit.uv, 'move', { pressed: true });
		return;
	}
	if (!gsSurfaces.size || e.buttons) return;
	const hit = desktopSurfaceHit(e);
	if (hit && hit.kind === 'surface') dispatchSurfacePointer(hit.hit.surface, hit.hit.uv, 'move', { pressed: false });
}, true);
const endDesktopSurfaceDrag = (e) => {
	if (!_desktopSurfaceDrag || e.pointerId !== _desktopSurfaceDrag.pointerId) return;
	e.stopImmediatePropagation();
	const drag = _desktopSurfaceDrag;
	_desktopSurfaceDrag = null;
	const hit = desktopSurfaceHit(e);
	if (drag.kind === '25d') {
		gs25dApi.pointer(hit && hit.kind === '25d' ? hit.pieceHit : null, e.type === 'pointercancel' ? 'cancel' : 'up');
		return;
	}
	const uv = hit && hit.kind === 'surface' && hit.hit.surface === drag.surface ? hit.hit.uv : null;
	if (uv) dispatchSurfacePointer(drag.surface, uv, e.type === 'pointercancel' ? 'cancel' : 'up');
	else dispatchSurfacePointer(drag.surface, { x: 0.5, y: 0.5 }, 'cancel');
};
renderer.domElement.addEventListener('pointerup', endDesktopSurfaceDrag, true);
renderer.domElement.addEventListener('pointercancel', endDesktopSurfaceDrag, true);
// p5Import.js checks this and skips its own pointer bridge (no double events).
window.gsSurfacePointerInput = true;

window.gsCreateP5Surface = gsCreateP5Surface;

// Hooks for p5Import.js: where world content goes (AR placement root in
// Walk-in-AR) and a way to add/remove session code blocks, so an imported
// sketch is saved with the scene and shows up in the code window.
window.gsGetWorldContentParent = getWorldContentParent;
// Blocks run under their session/scene key (like chat blocks) so Code-tab hot
// reload knows them: an unchanged import isn't re-run, and an edited one is
// torn down (iframe + panel) before it runs again.
function rekeyBlockRuntimes(pairs) {
	const moved = [];
	for (const [from, to] of pairs) {
		if (from === to) continue;
		const rt = _blockRuntimes.get(from);
		if (rt) { _blockRuntimes.delete(from); moved.push([to, rt, _blockStates.get(from)]); _blockStates.delete(from); }
	}
	for (const [to, rt, st] of moved) { rt.key = to; _blockRuntimes.set(to, rt); if (st) _blockStates.set(to, st); }
}
window.gsSessionCode = {
	async add(code) {
		await executeVrCode(code, sessionBlockKey(executedCodeBlocks.length));
		executedCodeBlocks.push(code);
		renderSceneViewToggle();
		notifyCodeEditorExternalChange();
		renderDomSceneList();
		syncRerunButton();
	},
	removeWhere(match) {
		let removed = 0;
		const keep = (list, keyOf) => {
			const pairs = [];
			const out = [];
			list.forEach((c, i) => {
				if (match(c)) {
					removed++;
					const rt = _blockRuntimes.get(keyOf(i));
					if (rt) teardownBlock(rt);
				} else {
					pairs.push([keyOf(i), keyOf(out.length)]);
					out.push(c);
				}
			});
			rekeyBlockRuntimes(pairs);
			return out;
		};
		executedCodeBlocks = keep(executedCodeBlocks, sessionBlockKey);
		const sc = activeScene;
		if (sc && Array.isArray(sc.codeBlocks)) sc.codeBlocks = keep(sc.codeBlocks, (i) => sceneBlockKey(sc, i));
		if (removed) { notifyCodeEditorExternalChange(); renderDomSceneList(); }
		return removed;
	},
	all() {
		return [...(activeScene?.codeBlocks || []), ...executedCodeBlocks];
	},
	// Update a block's source without re-running it (imported-model transforms).
	patchWhere(match, replacer) {
		let n = 0;
		const patch = (list) => {
			if (!Array.isArray(list)) return;
			for (let i = 0; i < list.length; i++) {
				if (!match(list[i])) continue;
				const next = typeof replacer === 'function' ? replacer(list[i]) : replacer;
				if (typeof next === 'string' && next !== list[i]) { list[i] = next; n++; }
			}
		};
		patch(executedCodeBlocks);
		if (activeScene && Array.isArray(activeScene.codeBlocks)) patch(activeScene.codeBlocks);
		if (n) notifyCodeEditorExternalChange();
		return n;
	}
};

function buildGsSettingsNote() {
	const lines = ['[GS editor settings: chosen by the user in the editor. Follow them unless this message asks for something else. Do not mention this note.]'];
	const playing = sceneEnv.dim === '2d' ? '2D' : sceneEnv.dim === '2.5d' ? '2.5D' : '3D';
	const lib = currentSceneLib();
	const flatP5 = sceneEnv.dim === '2d' && lib === 'p5' && scene2dView !== 'window';
	lines.push(sceneModePreference === 'auto'
		? `Scene mode: ${playing} (Auto). An explicit 2D, 2.5D or 3D wins. Otherwise a platformer, puzzle, card game, tic tac toe or UI tool is 2D; isometric or a side-scroller with 3D graphics is 2.5D; a VR world or walkthrough is 3D.`
		: `Scene mode: ${playing}. Stay on ${playing} unless the user explicitly asks for a different mode.`);
	if (sceneEnv.dim === '2.5d') {
		lines.push('This scene is 2.5D. Build it only with gs[\'2.5d\']: setSize(w, h), then layer for scenery at different distances, and raisedBox, raisedButton, raisedPanel, raisedText and token for everything else. Do not pass a tiny depth and do not move the camera. Thickness, oblique walls, light, shadows and taps come from the helper, which insets each piece by the shear so a wall never covers a neighbor\'s face or label. Tile cells edge to edge. On resize call setSize again so the whole sheared play area fits, including portrait.');
	}
	if (flatP5) {
		lines.push('Environment: 2D, flat page, p5.js. This is the default. Write one p5.js sketch in instance mode on the full page: `window.mySketch = await gsCreateP5Surface((p) => { p.setup = () => { p.createCanvas(p.windowWidth, p.windowHeight); }; p.windowResized = () => p.resizeCanvas(p.windowWidth, p.windowHeight); p.draw = () => { p.background(20); /* ... */ }; });`. Call every p5 function on `p` (never global mode). Do not use gs[\'2d\'], THREE, scene.add, or a second canvas unless the user asks for 3D. The sketch fills the page. Pointer input reaches it (p.mouseX, p.mouseY, p.mouseIsPressed, p.mousePressed, p.mouseDragged). Keyboard input does not; use gsGamepad or window listeners.');
	} else if (sceneEnv.dim === '2d') {
		lines.push('This scene is 2D. Draw with gs[\'2d\']: canvas, ctx, width, height (CSS pixels of the page, not a fixed 1280x720), onResize(fn), setResolution(w, h) to letterbox a locked size, onUpdate(fn) gets dt in seconds, state, and input (isDown(code), justPressed(code), pointer {x, y, down} in CSS pixels, pointers, gamepad). Recompute layout from width/height on resize, including portrait phones. The page is a flat full-screen canvas; do not require WebXR or a THREE camera. Example: const g = gs[\'2d\']; g.ctx.fillStyle = "#39c"; g.ctx.fillRect(0, 0, g.width, g.height); g.onResize(() => { /* reflow */ }); g.onUpdate((dt) => { if (g.input.isDown("ArrowRight")) g.state.x = (g.state.x || 0) + 200 * dt; });');
		lines.push(scene2dView === 'window'
			? 'The same 2D canvas is also shown on a plane in the 3D world. Keep using gs[\'2d\']; do not create a second canvas.'
			: 'The 2D scene is the full page. Do not build a THREE scene unless the user asks for 3D.');
	}
	if (lib === 'three') {
		lines.push('Environment: 3D, THREE.js. Build with THREE as usual.');
	} else if (lib === 'webgl') {
		lines.push("Environment: 3D, raw WebGL. Write plain WebGL (your own shaders, buffers and gl.draw* calls) instead of THREE meshes and materials. Get a context with `const surf = gsCreateCanvasSurface({ context: 'webgl2', width: 1024, height: 768 }); const gl = surf.gl;` (it shows the canvas on a panel in the scene and re-uploads it every frame) and draw in a window._vrAnimations callback.");
	} else if (lib === 'p5' && !flatP5) {
		lines.push('Environment: 2D, p5.js, shown in 3D. Write a p5.js sketch in instance mode and show it with `window.mySketch = await gsCreateP5Surface((p) => { p.setup = () => { p.createCanvas(800, 600); }; p.draw = () => { p.background(20); /* ... */ }; });`. Call every p5 function on `p` (never global mode). The app drives p.draw every frame, also in a headset. Pointer input reaches the sketch on desktop, phone and in a headset (VR controller ray + trigger), so p.mouseX, p.mouseY, p.mouseIsPressed, p.mousePressed and p.mouseDragged work; keyboard input does not, use gsGamepad or window listeners for that.');
	} else if (lib === 'canvas') {
		lines.push('Environment: 2D, blank HTML canvas (no library). Draw with gs[\'2d\'] on the flat page, as above.');
	}
	if (lib !== 'three' && !flatP5) {
		lines.push('Canvas surface options: width, height (pixels), widthMeters (panel width, default 1.6), position [x, y, z] (default [0, 1.4, -2]). The returned object has { canvas, ctx, gl, mesh, texture, dispose() }; keep it on window to reuse it in later blocks.');
	}
	if (GS_DEPS) {
		const deps = GS_DEPS.list.map((d) => `${d.name} ${d.builtIn ? '(always loaded)' : GS_DEPS.isEnabled(d.id) ? '(on)' : '(off)'}`);
		lines.push(`Dependencies on this page: ${deps.join(', ')}. Get a library with \`await gsRequire('ammo' | 'p5' | 'three' | 'tts' | 'stt' | 'voice' | 'tripo' | 'youtube' | 'imageGen')\`.`);
		if (GS_DEPS.isEnabled('tts')) {
			lines.push('TTS dependency is on: `await GS.tts.speak(text, { voice, rate })` uses the in-browser meSpeak voice (it works with no speechSynthesis). `GS.tts.stop()` cuts it off. Voice input pauses while it speaks.');
		} else if (GS_DEPS.isEnabled('voice')) {
			lines.push('Grok Voice is on: `await GS.tts.speak(text, { voice, rate })` uses Grok TTS when the server has XAI_API_KEY (`voice: \'female\'` or a Grok voice such as `eve`, `ara`, `luna`). `await GS.stt.listen({ language })` records the microphone and transcribes with Grok STT. If the key is missing or a call fails, speech falls back to speechSynthesis or meSpeak, and listening falls back to in-browser Whisper. Do not put an API key in the scene.');
		} else {
			lines.push('TTS dependency is off: `GS.tts.speak` still works and uses speechSynthesis when the browser has it, otherwise meSpeak. Turn TTS on to force the in-browser voice. `GS.stt.listen()` and `GS.stt.transcribe(blob)` still work and use in-browser Whisper unless Grok Voice is on.');
		}
		if (GS_DEPS.isEnabled('tripo')) {
			lines.push('Tripo AI is on: `const model = await GS.tripo.textTo3D(prompt, { onProgress, rig, animation })` and `await GS.tripo.imageTo3D(url)` return a loaded THREE.Group (`userData.glbUrl`). `GS.tripo.rig(model)` adds a skeleton (rig-check, then auto-rig). `GS.tripo.animate(rigged, \'walk\')` retargets a preset. `rig: true` and `animation: \'walk\'` do that from textTo3D. `group.animations` are AnimationClips: `const mixer = new THREE.AnimationMixer(group); mixer.clipAction(group.animations[0]).play();` and `mixer.update(dt)` in gs.onUpdate. Add it with scene.add. Do not call Tripo yourself or put an API key in the scene. Repeated prompts are cached. About 4 new models, rigs, or animations every 10 minutes.');
		} else {
			lines.push('Tripo AI is off in Dependencies: do not call GS.tripo. Unique meshes use core.assets.generate3D only when the 3D asset generator toggle is on; otherwise build primitives.');
		}
		if (GS_DEPS.isEnabled('youtube')) {
			lines.push('YouTube API is on: `const player = await GS.youtube.createPlayer(target, { videoId, autoplay, volume })` embeds a player (IFrame Player API, no key). Control it with `player.play()`, `pause()`, `seek(seconds)`, `setVolume(0-100)`, `mute()`, `unMute()`, `loadVideo(id)`, `loadPlaylist(id)`, and `player.on(\'stateChange\', fn)`. `GS.youtube.search(query)`, `getVideo(id)`, `getPlaylist(id)` and `getChannel(id)` use the Data API through this site. Do not put an API key in the scene. If YOUTUBE_API_KEY is missing, search fails and the player still works. Call `player.destroy()` or `GS.youtube.destroyAll()` in `gs.onDispose`; scene clear also destroys players.');
		} else {
			lines.push('YouTube API is off in Dependencies: do not call GS.youtube. Turn it on to embed or search YouTube.');
		}
		if (GS_DEPS.isEnabled('imageGen')) {
			lines.push('Image generation is on: `const image = await GS.imageGen.generate(prompt, { size, quality, background, outputFormat })` returns `{ dataUrl, objectUrl, url }`. `await image.texture()` makes a THREE.Texture. `await GS.imageGen.edit(prompt, { images, mask })` edits with reference images. Model gpt-image-2.5-flare. Do not put an API key in the scene. Repeated prompts are cached. About 4 new images every 10 minutes. Call `image.revoke()` or `GS.imageGen.disposeAll()` in `gs.onDispose`; scene clear also revokes object URLs.');
		} else {
			lines.push('Image generation is off in Dependencies: do not call GS.imageGen. Turn it on to generate images with gpt-image-2.5-flare.');
		}
		if (GS_DEPS.isEnabled('ammo')) {
			lines.push("Physics: when the scene needs gravity, collisions, rigid bodies, ragdolls, vehicles or other physics, use ammo.js: `const Ammo = await gsRequire('ammo');` (already initialised and cached; never call Ammo() yourself). Create one btDiscreteDynamicsWorld (btDefaultCollisionConfiguration, btCollisionDispatcher, btDbvtBroadphase, btSequentialImpulseConstraintSolver), store it on window (e.g. window.physicsWorld) so later blocks reuse it, step it with world.stepSimulation(dt, 10) in a window._vrAnimations callback, and copy each body's motion-state transform onto its THREE mesh every frame. Free temporary Ammo objects with Ammo.destroy(). Units are metres; the floor is y = 0.");
		} else {
			lines.push('ammo.js is switched off in Dependencies: only use it if the user asks for real physics; simple hand-written motion is fine otherwise.');
		}
	}
	if (originRotationActive()) {
		const r = originRotation.rotation;
		lines.push(`Origin rotation: the user turned the scene's frame (yaw ${r.yaw}°, pitch ${r.pitch}°, roll ${r.roll}°) in Environment. Keep writing in scene coordinates with scene.add(...) as usual (floor y = 0); the app rotates it. Convert world points (camera position, raycast hits) with gsOrigin.toLocal(v) before using them as positions.`);
	}
	lines.push("Game controllers (Xbox, PlayStation, other USB/Bluetooth pads): `gsGamepad.connected`, `gsGamepad.axis('leftX' | 'leftY' | 'rightX' | 'rightY')` (-1..1, deadzone applied, up is negative), `gsGamepad.button('A' | 'B' | 'X' | 'Y' | 'LB' | 'RB' | 'LT' | 'RT' | 'View' | 'Menu' | 'LS' | 'RS' | 'Up' | 'Down' | 'Left' | 'Right')` (0..1), `gsGamepad.pressed(name)`, `gsGamepad.justPressed(name)` (true for one frame), `gsGamepad.onButton(name, fn)`, `gsGamepad.rumble(ms, strength)`. The sticks move the editor camera by default; set `gsGamepad.captureCamera = true` when the scene uses the sticks itself (a game character, a vehicle). Headset (WebXR) controllers are separate: `gsXrInput.presenting`, `gsXrInput.stick('left' | 'right')` → [x, y] (deadzone applied), `gsXrInput.hand(h).buttons` (0 trigger, 1 grip, 3 stick press, 4 A/X, 5 B/Y). Simplest: give every control a Custom Controls key param (defineCustomScheme / registerCameraMode params) with `gamepad` and `xr` bindings (generated from the key when omitted) and read `h.isDown(name)` / `h.value(name)`, so it works from the keyboard, a game controller, VR controllers, and on-screen touch controls (a joystick or D-pad plus action buttons, shown only on phones and tablets, clear of the chat and Refocus).");
	try { lines.push(settingsPromptSection()); } catch (e) { console.error('settings catalog failed:', e); }
	return lines.join('\n');
}

function currentSceneSource() {
	const sc = activeScene;
	const codeBlocks = [...(sc?.codeBlocks || []), ...executedCodeBlocks].map(c => String(c));
	let source = 'session';
	if (!sc && codeBlocks.length === 0) source = 'blank';
	else if (sc?.communityId) source = 'community';
	else if (sc?.loadedFrom) source = sc.loadedFrom;
	else if (sc) source = 'scene';
	return {
		name: sc?.name || '',
		source,
		communityId: sc?.communityId || '',
		codeBlocks,
	};
}

function sceneSourceNoteFor(userText) {
	const userLen = typeof userText === 'string' ? userText.length : 2000;
	const maxChars = selectedBackend === 'agent' ? Math.max(4000, 40000 - userLen) : 80000;
	try {
		return formatSceneSourceNote(currentSceneSource(), { maxChars });
	} catch (e) {
		console.error('scene source note failed:', e);
		return '';
	}
}

// Adds the settings note and the Code-tab source to the newest user message
// of an outgoing request (only the copy that is sent; the stored chat stays clean).
function withGsSettingsNote(outgoing) {
	let note;
	try { note = buildGsSettingsNote(); } catch (e) { console.error('settings note failed:', e); return outgoing; }
	for (let i = outgoing.length - 1; i >= 0; i--) {
		const m = outgoing[i];
		if (m.role !== 'user') continue;
		const copy = { ...m };
		const sceneNote = sceneSourceNoteFor(typeof copy.content === 'string' ? copy.content : '');
		const prefix = sceneNote ? `${note}\n\n${sceneNote}` : note;
		if (typeof copy.content === 'string') {
			copy.content = `${prefix}\n\n${copy.content}`;
		} else if (Array.isArray(copy.content)) {
			copy.content = [{ type: 'text', text: prefix }, ...copy.content];
		}
		const out = outgoing.slice();
		out[i] = copy;
		return out;
	}
	return outgoing;
}

// ============================================================================
// Game controllers (browser Gamepad API): Xbox Series X|S, Xbox One,
// DualSense / DualShock, Switch Pro and other pads, over USB or Bluetooth.
// Separate from WebXR headset controllers, which come through the XR
// session's inputSources (see updateLocomotion).
//   The sticks feed the active stock three.js control (updateGamepadCamera):
//   Orbit / Map: right stick orbits, left stick pans (Orbit: y dollies),
//              LT / RT zoom out / in.
//   First person: left stick walks, right stick looks.
//   Fly:       left stick moves, right stick yaws / pitches, LB / RB down / up.
//   All:       Y switches Orbit <-> First person, View (Back) resets the view.
//   Off:       the controller does not move the camera.
// Browsers only reveal a pad after a button is pressed on it.
// ============================================================================
const GAMEPAD_BUTTON_NAMES = ['A', 'B', 'X', 'Y', 'LB', 'RB', 'LT', 'RT', 'View', 'Menu', 'LS', 'RS', 'Up', 'Down', 'Left', 'Right', 'Home'];
const GAMEPAD_BUTTON_ALIASES = { Back: 'View', Select: 'View', Start: 'Menu', L1: 'LB', R1: 'RB', L2: 'LT', R2: 'RT', L3: 'LS', R3: 'RS', Cross: 'A', Circle: 'B', Square: 'X', Triangle: 'Y', DUp: 'Up', DDown: 'Down', DLeft: 'Left', DRight: 'Right', Guide: 'Home' };
const GAMEPAD_STICK_DEADZONE = THUMBSTICK_DEADZONE;

function gamepadButtonIndex(name) {
	const key = GAMEPAD_BUTTON_ALIASES[name] || name;
	return GAMEPAD_BUTTON_NAMES.indexOf(key);
}

// Radial deadzone, rescaled so movement starts at 0 just past the edge.
function applyStickDeadzone(x, y, dz = GAMEPAD_STICK_DEADZONE) {
	const mag = Math.hypot(x, y);
	if (mag < dz) return [0, 0];
	const scaled = Math.min(1, (mag - dz) / (1 - dz)) / mag;
	return [x * scaled, y * scaled];
}

const gsGamepad = {
	connected: false,
	index: -1,          // navigator.getGamepads() index of the active pad
	id: '',
	mapping: '',
	pads: [],           // every connected pad: { index, id, mapping }
	captureCamera: false,
	deadzone: GAMEPAD_STICK_DEADZONE,
	_axes: { leftX: 0, leftY: 0, rightX: 0, rightY: 0 },
	_buttons: new Array(GAMEPAD_BUTTON_NAMES.length).fill(0),
	_prev: new Array(GAMEPAD_BUTTON_NAMES.length).fill(0),
	_listeners: [],
	axis(name) { return this._axes[name] || 0; },
	button(name) { const i = gamepadButtonIndex(name); return i >= 0 ? this._buttons[i] || 0 : 0; },
	pressed(name) { return this.button(name) > 0.5; },
	justPressed(name) { const i = gamepadButtonIndex(name); return i >= 0 && this._buttons[i] > 0.5 && !(this._prev[i] > 0.5); },
	justReleased(name) { const i = gamepadButtonIndex(name); return i >= 0 && !(this._buttons[i] > 0.5) && this._prev[i] > 0.5; },
	onButton(name, fn) {
		const entry = { name: GAMEPAD_BUTTON_ALIASES[name] || name, fn };
		this._listeners.push(entry);
		return () => { const i = this._listeners.indexOf(entry); if (i >= 0) this._listeners.splice(i, 1); };
	},
	raw() { return this.index >= 0 ? (navigator.getGamepads?.() || [])[this.index] || null : null; },
	rumble(ms = 120, strength = 0.6) {
		const gp = this.raw();
		const act = gp?.vibrationActuator;
		if (!act?.playEffect) return Promise.resolve(false);
		const s = Math.max(0, Math.min(1, strength));
		return act.playEffect('dual-rumble', { duration: ms, strongMagnitude: s, weakMagnitude: s }).then(() => true, () => false);
	},
	_reset() {
		this.captureCamera = false;
		this._listeners = [];
	}
};
window.gsGamepad = gsGamepad;

// Headset (WebXR) controllers, read by scene bindings (inputBindings.js
// xrValue): per hand the thumbstick (deadzone applied, up negative), the
// xr-standard button values (0 trigger, 1 grip, 3 stick press, 4 A/X, 5 B/Y)
// and whether the UI has that hand (ray on a window: buttons; stick scrolling
// a window: stick). Filled every frame of an XR session.
const _emptyXrHand = () => ({ x: 0, y: 0, buttons: [0, 0, 0, 0, 0, 0], stickBlocked: false, buttonsBlocked: false, connected: false });
const gsXrInput = {
	presenting: false,
	_hands: { left: _emptyXrHand(), right: _emptyXrHand() },
	_rayOnWindow: { left: false, right: false },
	hand(h) { return this._hands[h] || null; },
	/** Thumbstick of a hand: [x, y] (deadzone applied; 0 while the UI owns it). */
	stick(h) { const o = this._hands[h]; return o && !o.stickBlocked ? [o.x, o.y] : [0, 0]; },
	_resetHands() { this._hands.left = _emptyXrHand(); this._hands.right = _emptyXrHand(); },
	_setHand(h, x, y, buttons, stickBlocked) {
		const [dx, dy] = applyStickDeadzone(x || 0, y || 0, THUMBSTICK_DEADZONE);
		const o = this._hands[h];
		o.connected = true; o.x = dx; o.y = dy;
		for (let i = 0; i < 6; i++) { const b = buttons[i]; o.buttons[i] = !b ? 0 : (b.pressed && !b.value ? 1 : b.value || 0); }
		o.stickBlocked = !!stickBlocked;
		o.buttonsBlocked = !!this._rayOnWindow[h];
	}
};
window.gsXrInput = gsXrInput;
const _noClaims = { pad: new Set(), xrSticks: new Set(), xrButtons: new Set() };
let xrClaimsCache = null; // scene claims of this frame (updateLocomotion)
/** What scene bindings took over this frame (Custom Controls params + an active custom camera mode with sticks). */
function currentXrClaims() {
	const c = customControls ? customControls.claims() : _noClaims;
	if (!customCameraModes?.wantsSticks(cameraControls.mode)) return c;
	return { ...c, xrSticks: new Set([...c.xrSticks, 'left', 'right']) };
}
/** Headset buttons GS's own uses (push-to-talk, ray toggle, UI toggle, locomotion cycle) leave alone this frame: the scene's, the ones the camera style's VR column was remapped to, or all while a VR binding is being captured. */
function gsButtonsSteppingAside(sceneClaims) {
	const out = new Set(sceneClaims.xrButtons);
	if (gsPadXrBindings.capture.busy === 'xr') { for (const h of ['left', 'right']) for (const i of [0, 1, 3, 4, 5]) out.add(`${h}:${i}`); return out; }
	const loco = locomotionBindings();
	for (const b of Object.values(loco)) { const bt = xrButtonOf(b); if (bt) out.add(`${bt.hand}:${bt.index}`); }
	return out;
}

function gamepadDisplayName(id) {
	const s = String(id || 'Game controller');
	// Chrome: "Xbox Wireless Controller (STANDARD GAMEPAD Vendor: 045e Product: 0b13)"
	return s.replace(/\s*\((?:STANDARD GAMEPAD|Vendor:)[^)]*\)\s*$/i, '').replace(/^[0-9a-f]{4}-[0-9a-f]{4}-/i, '').trim() || 'Game controller';
}

let _gamepadToastTimer = null;
function showGamepadToast(text) {
	let el = document.getElementById('gs-gamepad-toast');
	if (!el) {
		el = document.createElement('div');
		el.id = 'gs-gamepad-toast';
		el.setAttribute('role', 'status');
		document.body.appendChild(el);
	}
	el.textContent = text;
	el.classList.add('show');
	clearTimeout(_gamepadToastTimer);
	_gamepadToastTimer = setTimeout(() => el.classList.remove('show'), 3500);
}

function renderGamepadUi() {
	const status = document.getElementById('dchat-gamepad-status');
	if (status) {
		status.textContent = gsGamepad.pads.length
			? gsGamepad.pads.map((p) => `🎮 ${gamepadDisplayName(p.id)}${p.mapping === 'standard' ? '' : ' (non-standard layout)'}`).join(' · ')
			: 'No controller detected. Connect one by USB or Bluetooth, then press any button on it.';
		status.classList.toggle('connected', gsGamepad.pads.length > 0);
	}
	document.body.classList.toggle('gs-gamepad-connected', gsGamepad.connected);
}

function refreshGamepadList() {
	const pads = Array.from(navigator.getGamepads?.() || []).filter((g) => g && g.connected);
	gsGamepad.pads = pads.map((g) => ({ index: g.index, id: g.id, mapping: g.mapping }));
	// Prefer the current pad, then any standard-mapping pad, then anything.
	const active = pads.find((g) => g.index === gsGamepad.index) || pads.find((g) => g.mapping === 'standard') || pads[0];
	gsGamepad.connected = !!active;
	gsGamepad.index = active ? active.index : -1;
	gsGamepad.id = active ? active.id : '';
	gsGamepad.mapping = active ? active.mapping : '';
	if (!active) {
		gsGamepad._buttons.fill(0);
		gsGamepad._prev.fill(0);
		for (const k of Object.keys(gsGamepad._axes)) gsGamepad._axes[k] = 0;
	}
	renderGamepadUi();
}

window.addEventListener('gamepadconnected', (e) => {
	refreshGamepadList();
	showGamepadToast(`🎮 ${gamepadDisplayName(e.gamepad.id)} connected`);
});
window.addEventListener('gamepaddisconnected', (e) => {
	refreshGamepadList();
	showGamepadToast(`🎮 ${gamepadDisplayName(e.gamepad.id)} disconnected`);
});

function pollGamepads() {
	if (!navigator.getGamepads) return;
	if (!gsGamepad.connected) {
		// Some browsers skip gamepadconnected for pads already awake at load.
		if (Array.from(navigator.getGamepads()).some((g) => g && g.connected)) refreshGamepadList();
		if (!gsGamepad.connected) return;
	}
	const gp = gsGamepad.raw();
	if (!gp || !gp.connected) { refreshGamepadList(); return; }
	const prev = gsGamepad._prev;
	const cur = gsGamepad._buttons;
	for (let i = 0; i < cur.length; i++) prev[i] = cur[i];
	for (let i = 0; i < cur.length; i++) {
		const b = gp.buttons[i];
		// Digital buttons report value 1 when pressed; a few pads only set .pressed.
		cur[i] = !b ? 0 : typeof b === 'number' ? b : (b.pressed && !b.value ? 1 : b.value || 0);
	}
	const ax = gp.axes || [];
	const [lx, ly] = applyStickDeadzone(ax[0] || 0, ax[1] || 0, gsGamepad.deadzone);
	const [rx, ry] = applyStickDeadzone(ax[2] || 0, ax[3] || 0, gsGamepad.deadzone);
	gsGamepad._axes.leftX = lx; gsGamepad._axes.leftY = ly;
	gsGamepad._axes.rightX = rx; gsGamepad._axes.rightY = ry;
	// Listening for a gamepad binding (Controls tab): the pad goes to the capture only.
	if (gsPadXrBindings.capture.busy === 'gamepad') { gsPadXrBindings.capture.feedPad(gp); return; }
	if (gsPadXrBindings.capture.busy) return;
	for (const { name, fn } of gsGamepad._listeners.slice()) {
		if (gsGamepad.justPressed(name)) {
			try { fn(name); } catch (e) { console.error('gsGamepad.onButton handler error:', e); }
		}
	}
}

// Moves the desktop/phone camera from the pad, matching the Controls tab mode.
// Game controller → the active stock control (see cameraControls.stick):
// Orbit / Map: right stick orbits, left stick pans (Orbit: y dollies in/out),
// LT/RT zoom. First person: left stick walks, right stick looks (through
// PointerLockControls' own mouse-look). Fly: left stick moves, right stick
// yaws/pitches, LB/RB down/up. Y switches Orbit /
// First person, View resets the view.
function updateGamepadCamera(dt) {
	if (!gsGamepad.connected || dt <= 0) return null;
	if (cameraControlsSuspended() || gsGamepad.captureCamera) return null;
	if (cameraControls.mode === 'off' || isCustomCameraMode(cameraControls.mode)) return null; // custom modes read gsGamepad themselves
	if (isTextEntry(document.activeElement)) return null; // typing: the pad doesn't move the camera
	if (gsPadXrBindings.capture.busy) return null; // listening for a binding (Controls tab)
	const style = cameraControls.mode;
	if (!CONTROLLER_STYLES[style]) return null;
	// Inputs a Custom Controls scheme binds are the scheme's, not the camera's
	// (a stick direction claims the whole stick, a d-pad direction the d-pad).
	const claimed = customControls ? customControls.claims().pad : _noClaims.pad;
	const group = (b) => { const m = b.match(/^(LS|RS)-(Up|Down|Left|Right)$/); return m ? m[1] : /^D(Up|Down|Left|Right)$/.test(b) ? 'DPad' : b; };
	const v = (b) => (!b || claimed.has(group(b)) ? 0 : padValue(b, gsGamepad));
	// Buttons for every style (Y / View by default): on the press.
	for (const r of GLOBAL_PAD_ROWS) {
		const now = v(gsPadXrBindings.getStock('global', 'gamepad', r.id)) > 0.5;
		const was = _padGlobalDown[r.id];
		_padGlobalDown[r.id] = now;
		if (!now || was) continue;
		if (r.id === 'switchMode') setCameraControlMode(cameraControls.mode === 'orbit' ? 'firstperson' : 'orbit');
		else if (r.id === 'resetView') resetCameraView();
		return null;
	}
	// The style's rows as they are bound now (Controls → Camera, Gamepad column).
	const b = gsPadXrBindings.stockBindings(style, 'gamepad');
	const a = (id) => v(b[id] || '');
	const d = (pos, neg) => a(pos) - a(neg);
	const out = { lx: 0, ly: 0, rx: 0, ry: 0, vertical: 0, zoom: 0, dpadX: 0, dpadY: 0, slow: false };
	if (style === 'orbit' || style === 'map') {
		out.rx = d('rotateRight', 'rotateLeft'); out.ry = d('rotateDown', 'rotateUp');
		out.lx = d('dragPanRight', 'dragPanLeft');
		out.ly = style === 'map' ? d('dragPanBack', 'dragPanForward') : d('zoomOutStick', 'zoomInStick');
		out.zoom = d('zoomIn', 'zoomOut');
		out.dpadX = d('panRight', 'panLeft'); out.dpadY = d('panDown', 'panUp');
	} else if (style === 'fly') {
		out.lx = d('right', 'left'); out.ly = d('back', 'forward'); out.vertical = d('up', 'down');
		out.rx = d('yawRight', 'yawLeft'); out.ry = d('pitchDown', 'pitchUp');
		out.dpadX = d('rollRight', 'rollLeft'); out.slow = a('slow') > 0.5;
	} else if (style === 'firstperson') {
		out.lx = d('right', 'left'); out.ly = d('backward', 'forward');
		out.rx = d('lookRight', 'lookLeft'); out.ry = d('lookDown', 'lookUp');
	}
	return out;
}
const _padGlobalDown = {};

// ============================================================================
// On-screen twin joysticks (First person and Fly, desktop and phone; see
// twinSticks.js). Left: move (y forward/back, x sideways). Right: look. Same
// deadzone as the gamepad; the values go to the stock control like the
// gamepad's. Hidden in the other modes, in VR and Cardboard, or when turned
// off in the Controls tab (saved per browser).
// ============================================================================
const TWIN_STICKS_STORAGE_KEY = 'gs.twinSticks';
let twinSticksEnabled = true;
try { twinSticksEnabled = localStorage.getItem(TWIN_STICKS_STORAGE_KEY) !== 'off'; } catch { /* storage blocked */ }
const twinSticks = createTwinSticks({
	// Nothing sits at the bottom of the page any more (the VR / version
	// buttons moved to the top of the window), so the sticks use the bottom edge.
	layout: () => ({ bottom: 0 })
});
const dchatTwinSticksToggle = document.getElementById('dchat-twin-sticks');
function setTwinSticksEnabled(enabled) {
	twinSticksEnabled = enabled;
	if (dchatTwinSticksToggle) dchatTwinSticksToggle.textContent = `${enabled ? 'Hide' : 'Show'} on-screen joysticks`;
	try { localStorage.setItem(TWIN_STICKS_STORAGE_KEY, enabled ? 'on' : 'off'); } catch { /* storage blocked */ }
	refreshTwinSticks();
}
// Older scene files retain the browser preference.
function applySceneTwinSticks(data) {
	if (typeof data?.showOnScreenJoysticks === 'boolean') setTwinSticksEnabled(data.showOnScreenJoysticks);
}
if (dchatTwinSticksToggle) {
	dchatTwinSticksToggle.textContent = `${twinSticksEnabled ? 'Hide' : 'Show'} on-screen joysticks`;
	dchatTwinSticksToggle.addEventListener('click', () => setTwinSticksEnabled(!twinSticksEnabled));
}
function refreshTwinSticks() {
	const want = twinSticksEnabled && (STICK_MODES.has(cameraControls.mode) || !!customCameraModes?.wantsSticks(cameraControls.mode)) && !cameraControlsSuspended()
		&& !document.body.classList.contains('gs-xr-presenting');
	if (want !== twinSticks.visible) twinSticks.setVisible(want);
}
window.gsRefreshTwinSticks = refreshTwinSticks;
refreshTwinSticks();
window.gsTwinSticks = {
	get visible() { return twinSticks.visible; },
	get enabled() { return twinSticksEnabled; },
	axes: () => twinSticks.axes()
};

// Gamepad and on-screen sticks combined (each past the deadzone), one call
// into the stock control per frame.
const _clampAxis = (v) => Math.max(-1, Math.min(1, v));
function updateStickCamera(dt, pad) {
	refreshTwinSticks();
	const input = pad ? { ...pad } : { lx: 0, ly: 0, rx: 0, ry: 0, vertical: 0, zoom: 0 };
	if (twinSticks.visible) {
		const a = twinSticks.axes();
		const [lx, ly] = applyStickDeadzone(a.lx, a.ly, gsGamepad.deadzone);
		const [rx, ry] = applyStickDeadzone(a.rx, a.ry, gsGamepad.deadzone);
		input.lx = _clampAxis(input.lx + lx); input.ly = _clampAxis(input.ly + ly);
		input.rx = _clampAxis(input.rx + rx); input.ry = _clampAxis(input.ry + ry);
	}
	if (cameraControlsSuspended()) return;
	cameraControls.stick(dt, input);
}

function updateGamepads(dt) {
	pollGamepads();
	updateStickCamera(dt, updateGamepadCamera(dt));
}

refreshGamepadList();

// ============================================================================
// Event Handlers
// ============================================================================
sendButton.addEventListener('click', () => {
	if (sceneStoppable()) {
		sceneAbort.abort();
		return;
	}
	const message = chatInput.value.trim();
	if (message) {
		sendMessage(message);
		chatInput.value = '';
	}
});

chatInput.addEventListener('keydown', (e) => {
	if (e.key === 'Enter' && !e.shiftKey) {
		e.preventDefault();
		const message = chatInput.value.trim();
		if (message) {
			sendMessage(message);
			chatInput.value = '';
		}
	}
});

// Restore-UI: the page-level Show UI button (visible only when collapsed).
// A quick tap shows the UI; hold-and-drag moves the button (uiToggleDrag.js).
const uiToggleBtn = document.getElementById('ui-toggle');
uiToggleDrag = uiToggleBtn ? initUiToggleDrag({ button: uiToggleBtn, onActivate: toggleUi }) : null;

// Speech-to-text: Web Speech API. The mic buttons stay disabled where the
// browser has no SpeechRecognition.
initSpeech();
if (xrEntryButton) xrEntryButton.addEventListener('click', onEnterVrClickForMic, true);
const micButton = document.getElementById('mic-button');
if (micButton) micButton.addEventListener('click', toggleMicAlwaysOn);
updateMicButtonDOM();
window.__gsMic = {
	cleanTranscript,
	state: () => ({
		engine: voiceEngine,
		micMode,
		micListening,
		lang: voiceLang(),
		interim: voiceInterim,
		sttModelReady,
		sttPct,
		worker: !!sttWorker && !sttWorkerBroken,
		noise: vadNoise,
		threshold: typeof vadThreshold === 'function' ? vadThreshold() : 0,
		...micStats,
		status: micStatusEl ? micStatusEl.textContent : '',
	}),
};

// ============================================================================
// Model selector: populated from whichever backends the server has API keys
// for (GET /api/backends). Selecting an option is sent along with every
// /api/chat and /api/fix-code request as `backend`.
// ============================================================================
function isOllamaMenuEntry(id, info) {
	return id === 'ollama' || info?.provider === 'ollama';
}

async function initModelSelect() {
	if (!desktopModelSelect) return;
	try {
		const res = await fetch('/api/prompts');
		cachedPrompts = await res.json();
		ChatPrompt.setDefaults(cachedPrompts);
	} catch (err) {
		console.error('Failed to load /api/prompts (needed for the Ollama backend):', err);
	}

	try {
		const res = await fetch('/api/backends');
		const { backends, default: defaultBackend } = await res.json();

		// "local: true" backends (currently just Ollama) additionally require
		// THIS PAGE to be on localhost - see the Private Network Access note
		// on OLLAMA_UNAVAILABLE_HOSTED_MSG above. That's a client-side fact
		// the server can't know, so it's applied on top of `available` here.
		desktopModelSelect.innerHTML = '';
		backendLabels = {};
		backendProviders = {};
		for (const [id, info] of Object.entries(backends)) {
			if (isOllamaMenuEntry(id, info)) continue;
			backendLabels[id] = info.label || id;
			if (info.provider) backendProviders[id] = info.provider;
			const usable = info.available && !info.local;
			const opt = document.createElement('option');
			opt.value = id;
			opt.dataset.gsLabel = info.label || id;
			opt.dataset.gsProvider = info.provider || '';
			opt.textContent = usable ? info.label : `${info.label} — no API key set`;
			opt.disabled = !usable;
			desktopModelSelect.appendChild(opt);
		}
		regroupModelSelect(desktopModelSelect);

		const usableId = (id) => {
			const info = backends[id];
			return !!(info && !isOllamaMenuEntry(id, info) && info.available && !info.local);
		};
		const firstUsable = Object.keys(backends).find((id) => usableId(id));
		// The menu does not remember a choice. Every load starts on External
		// agent when that option is available; otherwise the server default.
		const serverDefault = isOllamaMenuEntry(defaultBackend, backends[defaultBackend]) ? '' : defaultBackend;
		const wanted = usableId('agent') ? 'agent' : serverDefault;
		selectedBackend = usableId(wanted) ? wanted : (firstUsable || wanted);
		if (desktopModelSelect.value !== selectedBackend) desktopModelSelect.value = selectedBackend;
		if (!desktopModelSelect.value && firstUsable) {
			selectedBackend = firstUsable;
			desktopModelSelect.value = firstUsable;
		}
		agentLink?.syncBackend(selectedBackend);
		syncThemeAgentNote();
		syncSceneAvControls();
	} catch (err) {
		console.error('Failed to load /api/backends:', err);
	}
}

function providerGroupLabel(provider, fallback) {
	const names = { claude: 'Anthropic', openai: 'OpenAI', xai: 'xAI', gemini: 'Google', google: 'Google' };
	return names[provider] || fallback || provider || 'Models';
}

function regroupModelSelect(sel) {
	if (!sel) return;
	const value = sel.value;
	const items = [...sel.options].map((opt) => ({
		value: opt.value,
		label: opt.dataset.gsLabel || opt.textContent,
		provider: opt.dataset.gsProvider || '',
		disabled: opt.disabled,
		text: opt.disabled ? opt.textContent : (opt.dataset.gsLabel || opt.textContent),
	}));
	const order = ['claude', 'openai', 'xai', 'gemini', 'google'];
	const groups = new Map();
	const loose = [];
	for (const item of items) {
		if (!item.provider || item.provider === 'agent' || item.provider === 'ollama') loose.push(item);
		else {
			if (!groups.has(item.provider)) groups.set(item.provider, []);
			groups.get(item.provider).push(item);
		}
	}
	sel.innerHTML = '';
	const keys = [...order.filter((key) => groups.has(key)), ...[...groups.keys()].filter((key) => !order.includes(key))];
	for (const key of keys) {
		const group = document.createElement('optgroup');
		group.dataset.gsProvider = key;
		group.label = providerGroupLabel(key, key);
		for (const item of groups.get(key)) {
			const opt = document.createElement('option');
			opt.value = item.value;
			opt.dataset.gsLabel = item.label;
			opt.dataset.gsProvider = item.provider;
			opt.textContent = item.text;
			opt.disabled = item.disabled;
			group.appendChild(opt);
		}
		sel.appendChild(group);
	}
	for (const item of loose) {
		const opt = document.createElement('option');
		opt.value = item.value;
		opt.dataset.gsLabel = item.label;
		opt.dataset.gsProvider = item.provider;
		opt.textContent = item.text;
		opt.disabled = item.disabled;
		sel.appendChild(opt);
	}
	if ([...sel.options].some((opt) => opt.value === value)) sel.value = value;
}

window.gsRegroupModelSelect = regroupModelSelect;

desktopModelSelect?.addEventListener('change', () => {
	const next = desktopModelSelect.value;
	if (isOllamaMenuEntry(next, { provider: backendProviders[next] })) return;
	selectedBackend = next;
	agentLink?.syncBackend(selectedBackend);
	syncThemeAgentNote();
	syncSceneAvControls();
});

function syncSceneAvControls() {
	syncAvControls({
		backend: selectedBackend,
		attachInput: desktopAttachInput,
		recordButtons: [document.getElementById('desktop-record-audio'), document.getElementById('desktop-record-video')],
		noteEl: document.getElementById('desktop-av-note'),
		acceptWhenOn: 'image/*,audio/*,video/mp4,video/webm,.pdf,application/pdf,.txt,.md,.markdown,.json,.js,.jsx,.ts,.tsx,.py,.csv,.html,.htm,.css,.xml,.yaml,.yml,.log,.c,.cpp,.h,.hpp,.java,.go,.rs,.sh,.sql,.ini,.toml,.mp3,.wav,.ogg,.m4a,.webm,.mp4,.pcm',
		acceptWhenOff: 'image/*,.pdf,application/pdf,.txt,.md,.markdown,.json,.js,.jsx,.ts,.tsx,.py,.csv,.html,.htm,.css,.xml,.yaml,.yml,.log,.c,.cpp,.h,.hpp,.java,.go,.rs,.sh,.sql,.ini,.toml',
	});
}

let agentSceneRevision = 0;
function collectAgentSceneState({ loaded = false } = {}) {
	const objects = [];
	const round3 = (n) => Math.round((Number(n) || 0) * 1000) / 1000;
	if (scene && typeof scene.traverse === 'function') {
		scene.traverse((obj) => {
			if (objects.length >= 60 || !obj || obj === scene) return;
			if (systemObjectIds.has(obj.uuid)) return;
			const named = !!(obj.name && String(obj.name).trim());
			if (!(obj.isMesh || obj.isLight || named)) return;
			const p = obj.position;
			objects.push({
				name: obj.name || '',
				type: obj.type || '',
				position: p ? [round3(p.x), round3(p.y), round3(p.z)] : undefined
			});
		});
	}
	const source = currentSceneSource();
	const fitted = fitSceneCodeBlocks(source.codeBlocks);
	let theme = null;
	try {
		const snap = snapshotCurrentTheme();
		if (snap && snap.cssVars) {
			theme = {
				name: snap.name || 'Theme',
				cssVars: snap.cssVars,
				customCSS: String(snap.customCSS || '').slice(0, 8000),
			};
		}
	} catch { /* theme chrome may not be ready */ }
	const chatTail = displayMessages.slice(-8).map(m => ({
		role: m.role === 'user' ? 'user' : 'assistant',
		text: String(m.content || '').slice(0, 400)
	}));
	agentSceneRevision += 1;
	return {
		revision: agentSceneRevision,
		summary: `${objects.length} scene objects, ${fitted.totalBlocks} code blocks`,
		name: source.name,
		source: source.source,
		communityId: source.communityId,
		loaded: !!loaded,
		truncated: fitted.truncated,
		omittedBlocks: fitted.omittedBlocks,
		objects,
		codeBlocks: fitted.codeBlocks,
		sceneMode: playbackSceneMode(sceneEnv.dim),
		scene2dView: normalizeScene2dView(scene2dView),
		environment: window.GS?.environment?.get?.() || null,
		...(theme ? { theme } : {}),
		modelGen: { ...readModelGenSettings(), providers: window.gsModelGenCatalog || [] },
		chatTail,
		chatbots: (window.GS?.chatbots?.list?.() || []).map((bot) => ({
			id: bot.id,
			name: bot.name,
			model: bot.model || '',
			externalAgent: (document.getElementById('gs-chatbots-model')?.value || '') === 'agent' || bot.model === 'agent',
			selected: bot.id === window.GS?.chatbots?.selectedId?.()
		}))
	};
}

function showAgentParticipantLine(text, name) {
	try { applyPromptSceneMode(typeof text === 'string' ? text : ''); } catch (err) { console.error('scene mode decision failed:', err); }
	const line = `${name || 'External agent'}: ${text}`;
	messages.push({ role: 'user', content: line });
	displayMessages.push({ role: 'user', content: line });
	GSContext.recordUserTurn({ text: line, backend: 'agent', model: name || 'External agent' });
	renderDomChat();
}

agentLink = createAgentLink({
	onAssistantMessage: async (rawText, turn) => {
		const meta = turn || { turnEpoch: sceneEpoch, turnBackend: 'agent', turnModel: getActiveModelDisplayName() };
		try {
			await applyModelReply(rawText || 'No response', meta);
		} catch (error) {
			console.error(error);
			updateStatus(`Error: ${error.message}`, 'error');
			const errMsg = `Error: ${error.message}`;
			messages.push({ role: 'assistant', content: errMsg });
			displayMessages.push({ role: 'assistant', content: errMsg });
		} finally {
			isLoading = false;
			syncSceneSendButtons();
			renderDomChat();
			pumpSceneSendQueue();
		}
	},
	onParticipantMessage: (text, name) => showAgentParticipantLine(text, name),
	onSystemMessage: (text) => {
		displayMessages.push({ role: 'assistant', content: text });
		renderDomChat();
	},
	onTimeout: () => {
		isLoading = false;
		syncSceneSendButtons();
		const errMsg = 'Error: External agent did not reply within 2 minutes. The agent is not listening. Set a chat webhook (gs_set_chat_webhook, or the webhook field under External agent) so GS can wake it.';
		updateStatus(errMsg, 'error');
		messages.push({ role: 'assistant', content: errMsg });
		displayMessages.push({ role: 'assistant', content: errMsg });
		renderDomChat();
		pumpSceneSendQueue();
	},
	onThemeAssistant: (text) => {
		applyThemeReply(text);
	},
	onThemeUser: (text) => {
		const line = text || '';
		themeChatMessages.push({ role: 'user', content: line });
		appendThemeChatBubble('user', line);
	},
	onThemeSystem: (text) => {
		appendThemeChatBubble('system', text || '');
	},
	onChrome: () => syncThemeAgentNote(),
	onStatus: (text) => updateStatus(text, ''),
	onGap: () => {
		displayMessages.push({ role: 'assistant', content: '[Earlier external-agent messages were trimmed on the server.]' });
		renderDomChat();
	},
	getSceneState: (opts) => collectAgentSceneState(opts || {}),
	onChatbotAgentMessage: (message) => window.gsIngestChatbotAgentMessage?.(message),
});
initModelGenPanel({ onChange: () => { agentLink?.noteSceneChanged?.(); } });
agentLink.resume();

initModelSelect();

// ============================================================================
// Desktop (non-AR) chat window: movable, resizable, floats over the 3D scene
// ============================================================================
// Chat inputs (Scene and Theme) are auto-growing <textarea>s: one line to
// start, growing with the text up to a max height (CSS max-height, ~7 lines)
// and scrolling after that. Any .value write (send clears it, voice input,
// the VR keyboard, tests) re-measures, because the instance's value setter
// is wrapped. A width change (panel resize, phone rotation) re-measures too.
// The input may also take at most CHAT_INPUT_PANEL_FRAC of its chat window
// and at most CHAT_INPUT_SHARE_FRAC of the space it shares with the history
// (data-gs-history), so a long draft never squeezes the history to a strip.
const CHAT_INPUT_PANEL_FRAC = 0.35;
const CHAT_INPUT_SHARE_FRAC = 0.5;
const CHAT_HISTORY_MIN_PX = 72;
function chatTextareaHistory(el) {
	const sel = el.dataset.gsHistory;
	return sel ? document.querySelector(sel) : null;
}
function chatTextareaCap(el, cs) {
	let max = parseFloat(cs.maxHeight);
	if (!Number.isFinite(max)) max = Infinity;
	const lh = parseFloat(cs.lineHeight) || 18;
	const chrome = (parseFloat(cs.paddingTop) || 0) + (parseFloat(cs.paddingBottom) || 0)
		+ (parseFloat(cs.borderTopWidth) || 0) + (parseFloat(cs.borderBottomWidth) || 0);
	const min = Math.max(parseFloat(cs.minHeight) || 0, lh + chrome);
	const panel = el.closest('#desktop-chat');
	if (panel && panel.clientHeight) max = Math.min(max, panel.clientHeight * CHAT_INPUT_PANEL_FRAC);
	const hist = chatTextareaHistory(el);
	if (hist && hist.clientHeight) {
		const shared = hist.getBoundingClientRect().height + el.getBoundingClientRect().height;
		max = Math.min(max, shared * CHAT_INPUT_SHARE_FRAC);
	}
	if (!Number.isFinite(max)) return max;
	// Whole lines only. At least two when the history still keeps
	// CHAT_HISTORY_MIN_PX next to them (a short window), else one.
	let floorLines = 1;
	if (hist && hist.clientHeight) {
		const shared = hist.getBoundingClientRect().height + el.getBoundingClientRect().height;
		if (shared - (2 * lh + chrome) >= CHAT_HISTORY_MIN_PX) floorLines = 2;
	}
	const lines = Math.max(floorLines, Math.floor((max - chrome + 0.5) / lh));
	return Math.max(min, Math.min(parseFloat(cs.maxHeight) || Infinity, lines * lh + chrome));
}

function autosizeChatTextarea(el) {
	if (!el || !(el instanceof HTMLTextAreaElement)) return;
	if (!el.clientWidth) return; // hidden (other sub-tab): measured when shown
	const cs = getComputedStyle(el);
	const border = (parseFloat(cs.borderTopWidth) || 0) + (parseFloat(cs.borderBottomWidth) || 0);
	const hist = chatTextareaHistory(el);
	const histAtBottom = !!hist && hist.scrollTop + hist.clientHeight >= hist.scrollHeight - 4;
	const keepHistory = () => { if (histAtBottom) hist.scrollTop = hist.scrollHeight; };
	if (!el.value) {
		// Empty: one line (rows=1); a long placeholder must not make it grow.
		el.style.height = '';
		el.style.overflowY = 'hidden';
		keepHistory();
		return;
	}
	const prevScroll = el.scrollTop;
	el.style.height = 'auto'; // (resets scrollTop; restored below)
	const want = el.scrollHeight + border;
	el.style.height = '';
	const max = chatTextareaCap(el, cs);
	const capped = Number.isFinite(max) && want > max;
	el.style.height = `${Math.ceil(capped ? max : want)}px`;
	el.style.overflowY = capped ? 'auto' : 'hidden';
	keepHistory();
	if (!capped) return;
	// Typing at the end keeps the caret line in view once it scrolls.
	el.scrollTop = el.selectionEnd === el.value.length ? el.scrollHeight : prevScroll;
}

// Enter sends; Shift+Enter (or Alt/Ctrl+Enter) adds a new line. On phones the
// on-screen keyboard has no Shift+Enter, so Enter adds a new line there and
// the Send button sends (the input keeps focus, so the keyboard stays up).
function chatEnterSends(e) {
	if (e.key !== 'Enter' || e.shiftKey || e.altKey || e.ctrlKey || e.metaKey) return false;
	if (e.isComposing || e.keyCode === 229) return false; // IME candidate confirm
	if (e.isTrusted && _phoneLayout && !xrSessionActive()) return false;
	return true;
}

function initChatTextarea(el, onSend) {
	if (!el || !(el instanceof HTMLTextAreaElement)) return;
	const proto = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value');
	Object.defineProperty(el, 'value', {
		configurable: true,
		get() { return proto.get.call(this); },
		set(v) { proto.set.call(this, v); autosizeChatTextarea(this); }
	});
	el.addEventListener('input', () => autosizeChatTextarea(el));
	el.addEventListener('keydown', (e) => {
		if (!chatEnterSends(e)) return;
		e.preventDefault();
		onSend();
	});
	if (typeof ResizeObserver !== 'undefined') {
		let lastW = 0;
		new ResizeObserver(() => {
			const w = el.clientWidth;
			if (w && Math.abs(w - lastW) > 0.5) { lastW = w; autosizeChatTextarea(el); }
		}).observe(el);
		// The cap follows the chat window's height (panel resize, keyboard).
		const panel = el.closest('#desktop-chat');
		if (panel) {
			let lastH = 0;
			new ResizeObserver(() => {
				const h = panel.clientHeight;
				if (h && Math.abs(h - lastH) > 0.5) { lastH = h; autosizeChatTextarea(el); }
			}).observe(panel);
		}
	}
	autosizeChatTextarea(el);
}

function sendDesktopChatInput() {
	const message = desktopChatInput.value.trim();
	if (message || pendingAttachments.length > 0) {
		sendMessage(message);
		desktopChatInput.value = '';
		syncXrKeyboardProxyFromTarget();
	}
}

function onDesktopSendClick() {
	if (sceneStoppable()) {
		sceneAbort.abort();
		return;
	}
	sendDesktopChatInput();
}

desktopSendButton.addEventListener('click', onDesktopSendClick);
initChatTextarea(desktopChatInput, sendDesktopChatInput);

desktopAttachButton?.addEventListener('click', () => desktopAttachInput.click());
async function recordForScene(kind) {
	if (!backendSupportsAv(selectedBackend)) {
		updateStatus(AV_UNSUPPORTED_MESSAGE, 'error');
		return;
	}
	try {
		updateStatus(kind === 'video' ? 'Recording video...' : 'Recording audio...', '');
		const file = await recordClip(kind);
		await addAttachmentsTo([file], 'scene');
		updateStatus('', '');
	} catch (err) {
		updateStatus(err.message || 'Recording failed.', 'error');
	}
}
document.getElementById('desktop-record-audio')?.addEventListener('click', () => { void recordForScene('audio'); });
document.getElementById('desktop-record-video')?.addEventListener('click', () => { void recordForScene('video'); });
// 📷 Take a photo (photoCapture.js): a captured photo is attached exactly like
// one picked with 📎 (addAttachments). In VR the preview video is drawn live
// on the menu window.
photoCapture = createPhotoCapture({
	panel: document.getElementById('gs-camera-panel'),
	button: document.getElementById('desktop-camera-button'),
	onPhoto: (file) => addAttachments([file]),
	isImmersive: () => !!renderer.xr.isPresenting,
	onLiveChange: (video) => { if (vrMainWindow) vrMainWindow.setLiveMedia(video); },
	onLayout: () => { if (vrMainWindow) vrMainWindow.markDirty(); }
});
window.gsPhotoCapture = photoCapture;
const sbsRender = createSbsRenderer({
	THREE,
	getRenderer: () => renderer,
	getScene: () => scene,
	getCamera: () => camera,
	hideSystemObjects: hideSystemObjectsForThumb,
});
mountRenderTab(sbsRender);
window.gsSbsRender = sbsRender;
const mrc = createMrcController({
	THREE,
	getRenderer: () => renderer,
	getScene: () => scene,
	getDesktopCamera: () => camera,
	hideSystemObjects: hideSystemObjectsForThumb,
	keepBackground: keepHdriBackground,
	requestFrames: (ms) => gsRequestFrames(ms),
	ensurePreview: () => {
		if (renderer.xr?.isPresenting) return;
		// The default page is a flat 2D board that parks the WebGL canvas.
		// MRC calibration needs the 3D view on the desktop.
		if (sceneEnv.dim === '2d' && scene2dView === 'flat') {
			setSceneModePreference('3d', { persist: false });
		}
		if (_webglParked) parkWebglCanvas(false);
		applyRendererSize();
		gsRequestFrames(2000);
	},
	getHmdPose: () => {
		if (renderer.xr?.isPresenting) {
			const xrCam = renderer.xr.getCamera();
			const p = new THREE.Vector3();
			xrCam.getWorldPosition(p);
			return { x: p.x, y: p.y, z: p.z };
		}
		return { x: 0, y: 1.6, z: 0 };
	},
});
mountMrcUi(mrc);
window.gsMrc = mrc;

// Passthrough / camera feed as a THREE.VideoTexture for scene code (shares the
// chat preview's hidden <video> and stream; passthroughTexture.js).
window.gsPassthroughTexture = gsCamPipeline.gsPassthroughTexture;
window.gsCamPipeline = gsCamPipeline; // tests / debugging
// 🛠 Technical mode (technicalMode.js): checkbox at the top of the always-
// visible 🛠 Technical tab; technical UI is marked data-gs-technical. Items register with registerTechnicalItem(); the first is the Quest
// passthrough camera ADB fix.
registerQuestPassthroughItem(photoCapture);
gsTechnicalMode.initTechnicalMode({
	tab: document.getElementById('dchat-tab-technical'),
	panel: document.getElementById('dchat-panel-technical'),
	checkbox: document.getElementById('dchat-technical-checkbox'),
	onLayout: () => { if (vrMainWindow) vrMainWindow.markDirty(); }
});
window.gsTechnicalMode = gsTechnicalMode;
// A short chat window grows (within the viewport) while the camera is open, so
// the preview fits between the messages and the buttons; it goes back on close.
(() => {
	const panel = document.getElementById('gs-camera-panel');
	if (!panel || !desktopChat) return;
	const fit = () => {
		const open = !panel.hidden && !renderer.xr.isPresenting && !desktopChat.classList.contains('expanded') &&
			!document.documentElement.classList.contains('gs-kb-chat');
		desktopChat.style.minHeight = '';
		if (!open) return;
		const top = desktopChat.getBoundingClientRect().top;
		const target = Math.floor(Math.min(700, window.innerHeight - Math.max(0, top) - 12));
		if (desktopChat.offsetHeight < target) desktopChat.style.minHeight = `${target}px`;
	};
	new MutationObserver(fit).observe(panel, { attributes: true, attributeFilter: ['hidden'] });
	window.addEventListener('resize', () => { if (!panel.hidden) fit(); });
})();
// Enter VR / AR: someone who has taken photos before is asked for the camera
// now, before the headset session (the Quest Headset cameras prompt can end it).
if (xrEntryButton) xrEntryButton.addEventListener('click', () => { if (!renderer.xr.isPresenting) askCameraBeforeXr(); }, true);
desktopAttachInput?.addEventListener('change', (e) => {
	const files = [...(e.target.files || [])];
	desktopAttachInput.value = '';
	addAttachments(files);
});
themeAttachButton?.addEventListener('click', () => themeAttachInput?.click());
themeAttachInput?.addEventListener('change', (e) => {
	const files = [...(e.target.files || [])];
	themeAttachInput.value = '';
	addAttachmentsTo(files, 'theme');
});
initChatFileDrop();

if (desktopMicButton) desktopMicButton.addEventListener('click', toggleMicAlwaysOn);

if (desktopChatMinimizeBtn) {
	// Minimize hides the same chrome the old Hide UI button did. A Show UI
	// button then appears so the panel can always be brought back.
	desktopChatMinimizeBtn.addEventListener('click', () => setUiCollapsed(true));
}
if (desktopChatExpandBtn) {
	desktopChatExpandBtn.addEventListener('click', () => toggleDesktopChatExpanded());
}

const CHAT_SIZE_KEY = 'carljr-chat-window';
let _chatSizeBeforeExpand = null;

function setDesktopChatMinimized(minimized) {
	desktopChat.classList.toggle('hidden', minimized);
	if (!minimized) fitDesktopChatToViewport();
	placeRefocusButton();
}

function saveDesktopChatSize() {
	if (desktopChat.classList.contains('expanded')) return;
	// Off-screen while painted into VR; don't persist the parked rect.
	if (desktopChat.classList.contains('html-in-canvas-source')) return;
	// Size only: the window always opens at its default spot after a reload.
	try {
		const rect = desktopChat.getBoundingClientRect();
		localStorage.setItem(CHAT_SIZE_KEY, JSON.stringify({
			width: rect.width,
			height: rect.height
		}));
	} catch { /* ignore */ }
}

function isNarrowDesktopChat() {
	// Phones in landscape are wider than 720px but get the same "stay inside
	// the visible area" handling (_phoneLayout is set further down).
	return window.matchMedia('(max-width: 720px)').matches || !!_phoneLayout;
}

let _safeAreaProbe = null;
let _fitChatRaf = 0;

function readSafeAreaInsets() {
	if (!_safeAreaProbe) {
		_safeAreaProbe = document.createElement('div');
		_safeAreaProbe.setAttribute('aria-hidden', 'true');
		_safeAreaProbe.style.cssText = [
			'position:fixed',
			'top:0',
			'left:0',
			'visibility:hidden',
			'pointer-events:none',
			'padding-top:constant(safe-area-inset-top)',
			'padding-top:env(safe-area-inset-top,0px)',
			'padding-right:constant(safe-area-inset-right)',
			'padding-right:env(safe-area-inset-right,0px)',
			'padding-bottom:constant(safe-area-inset-bottom)',
			'padding-bottom:env(safe-area-inset-bottom,0px)',
			'padding-left:constant(safe-area-inset-left)',
			'padding-left:env(safe-area-inset-left,0px)'
		].join(';');
		document.documentElement.appendChild(_safeAreaProbe);
	}
	const cs = getComputedStyle(_safeAreaProbe);
	return {
		top: parseFloat(cs.paddingTop) || 0,
		right: parseFloat(cs.paddingRight) || 0,
		bottom: parseFloat(cs.paddingBottom) || 0,
		left: parseFloat(cs.paddingLeft) || 0
	};
}

// Visible rectangle in getBoundingClientRect coordinates. visualViewport
// excludes the URL bar and other browser chrome; safe-area insets cover the
// status bar and home indicator drawn on top of that viewport.
function desktopChatVisibleBox() {
	const vv = window.visualViewport;
	const safe = readSafeAreaInsets();
	const margin = 8;
	const width = vv && vv.width > 0 ? vv.width : window.innerWidth;
	const height = vv && vv.height > 0 ? vv.height : window.innerHeight;
	return {
		left: safe.left + margin,
		top: safe.top + margin,
		right: width - safe.right - margin,
		bottom: height - safe.bottom - margin
	};
}

// position:fixed top/left stay on the layout viewport in iOS Safari, while
// getBoundingClientRect is visual. The difference is visualViewport.offsetTop
// while chrome shows, and it changes when the URL bar hides. Measuring it
// from the panel avoids adding that offset a second time on browsers where
// fixed already tracks the visual viewport.
function desktopChatFixedShift() {
	const vv = window.visualViewport;
	const fallback = {
		top: vv ? vv.offsetTop : 0,
		left: vv ? vv.offsetLeft : 0
	};
	if (!desktopChat || !desktopChat.getClientRects().length) return fallback;
	const cs = getComputedStyle(desktopChat);
	const rect = desktopChat.getBoundingClientRect();
	const top = parseFloat(cs.top);
	const left = parseFloat(cs.left);
	if (!Number.isFinite(top) || !Number.isFinite(left)) return fallback;
	return { top: top - rect.top, left: left - rect.left };
}

function clampRectToBox(rect, box, minW = 0, minH = 0) {
	const maxW = Math.max(0, box.right - box.left);
	const maxH = Math.max(0, box.bottom - box.top);
	const width = Math.min(Math.max(rect.width, Math.min(minW, maxW)), maxW);
	const height = Math.min(Math.max(rect.height, Math.min(minH, maxH)), maxH);
	let left = rect.left;
	let top = rect.top;
	if (left + width > box.right) left = box.right - width;
	if (top + height > box.bottom) top = box.bottom - height;
	if (left < box.left) left = box.left;
	if (top < box.top) top = box.top;
	return { left, top, width, height };
}

function syncDesktopChatViewportVars(box, shift) {
	const root = document.documentElement.style;
	const names = ['--dchat-vv-top', '--dchat-vv-left', '--dchat-vv-width', '--dchat-vv-height'];
	if (!box) {
		for (const name of names) root.removeProperty(name);
		return;
	}
	const next = {
		'--dchat-vv-top': `${Math.round(box.top + shift.top)}px`,
		'--dchat-vv-left': `${Math.round(box.left + shift.left)}px`,
		'--dchat-vv-width': `${Math.round(Math.max(0, box.right - box.left))}px`,
		'--dchat-vv-height': `${Math.round(Math.max(0, box.bottom - box.top))}px`
	};
	for (const name of names) {
		if (root.getPropertyValue(name) !== next[name]) root.setProperty(name, next[name]);
	}
}

// Restores the saved size only. The window always opens at its default spot
// (the CSS top/left); left/top saved by older versions are ignored and
// dropped from storage. If the saved size would run past the viewport from
// the default spot, the window is nudged in (phones: fitDesktopChatToViewport).
function restoreDesktopChatSize() {
	try {
		const raw = localStorage.getItem(CHAT_SIZE_KEY);
		if (!raw) return;
		const s = JSON.parse(raw);
		if (!s || !s.width || !s.height) {
			localStorage.removeItem(CHAT_SIZE_KEY);
			return;
		}
		if ('left' in s || 'top' in s) {
			localStorage.setItem(CHAT_SIZE_KEY, JSON.stringify({ width: s.width, height: s.height }));
		}
		const narrow = isNarrowDesktopChat();
		let w = s.width;
		let h = s.height;
		if (narrow) {
			const box = desktopChatVisibleBox();
			if (box.right - box.left >= 32 && box.bottom - box.top >= 32) {
				const clamped = clampRectToBox({ left: box.left, top: box.top, width: w, height: h }, box, 280, 220);
				w = clamped.width;
				h = clamped.height;
			}
		} else {
			const vw = window.innerWidth;
			const vh = window.innerHeight;
			const maxW = Math.max(280, vw - 16);
			const maxH = Math.max(220, vh - 16);
			const minW = Math.min(280, maxW);
			const minH = Math.min(220, maxH);
			w = Math.max(minW, Math.min(maxW, s.width));
			h = Math.max(minH, Math.min(maxH, s.height));
		}
		desktopChat.style.removeProperty('left');
		desktopChat.style.removeProperty('top');
		desktopChat.style.width = `${w}px`;
		desktopChat.style.height = `${h}px`;
		if (narrow) {
			desktopChat.style.right = 'auto';
			return; // fitDesktopChatToViewport() runs next and clamps it in.
		}
		// Desktop / tablets: default spot, nudged in only if the size overflows.
		const rect = desktopChat.getBoundingClientRect();
		const left = Math.max(0, Math.min(rect.left, window.innerWidth - rect.width));
		const top = Math.max(0, Math.min(rect.top, window.innerHeight - rect.height));
		if (Math.abs(left - rect.left) > 0.5) desktopChat.style.left = `${left}px`;
		if (Math.abs(top - rect.top) > 0.5) desktopChat.style.top = `${top}px`;
	} catch { /* ignore */ }
}

// Phones only. Always pulls the header (minimize / expand) fully inside the
// visual viewport — a saved top, or a top that was correct for the layout
// viewport, is not enough when Safari's URL bar or status bar covers it.
// Re-run on visualViewport resize and scroll so showing or hiding chrome
// moves the panel with the visible area instead of leaving the header above it.
function fitDesktopChatToViewport() {
	if (!desktopChat) return;
	if (desktopChat.classList.contains('dragging') || desktopChat.classList.contains('resizing')) return;
	// Keyboard up: CSS (html.gs-kb-chat) sizes the panel to the visible area;
	// don't shrink its saved size, so it comes back when the keyboard closes.
	if (_kbChat) return;
	const box = desktopChatVisibleBox();
	if (box.right - box.left < 32 || box.bottom - box.top < 32) return;
	const shift = desktopChatFixedShift();
	// Full screen reads these on every size, including desktop. A phone URL
	// bar or keyboard changes visualViewport and this runs again.
	syncDesktopChatViewportVars(box, shift);
	if (!desktopChat.getClientRects().length) return;
	if (desktopChat.classList.contains('expanded')) return;
	if (!isNarrowDesktopChat()) return;

	const rect = desktopChat.getBoundingClientRect();
	const next = clampRectToBox(rect, box);
	if (next.width < 1 || next.height < 1) return;
	const eps = 0.5;
	if (
		Math.abs(next.left - rect.left) < eps &&
		Math.abs(next.top - rect.top) < eps &&
		Math.abs(next.width - rect.width) < eps &&
		Math.abs(next.height - rect.height) < eps
	) return;

	desktopChat.style.width = `${Math.round(next.width)}px`;
	desktopChat.style.height = `${Math.round(next.height)}px`;
	desktopChat.style.left = `${Math.round(next.left + shift.left)}px`;
	desktopChat.style.top = `${Math.round(next.top + shift.top)}px`;
	desktopChat.style.right = 'auto';
}

function scheduleFitDesktopChat() {
	if (_fitChatRaf) return;
	_fitChatRaf = requestAnimationFrame(() => {
		_fitChatRaf = 0;
		syncVisualViewportPin();
		fitDesktopChatToViewport();
		placeRefocusButton();
	});
}

function toggleDesktopChatExpanded() {
	const expanding = !desktopChat.classList.contains('expanded');
	if (expanding) {
		const rect = desktopChat.getBoundingClientRect();
		_chatSizeBeforeExpand = {
			left: rect.left,
			top: rect.top,
			width: rect.width,
			height: rect.height
		};
		desktopChat.classList.add('expanded');
		if (desktopChatExpandBtn) {
			desktopChatExpandBtn.title = 'Restore window';
			desktopChatExpandBtn.innerHTML = '&#x2750;';
		}
	} else {
		desktopChat.classList.remove('expanded');
		const s = _chatSizeBeforeExpand;
		if (s) {
			desktopChat.style.width = `${s.width}px`;
			desktopChat.style.height = `${s.height}px`;
			desktopChat.style.left = `${s.left}px`;
			desktopChat.style.top = `${s.top}px`;
			desktopChat.style.right = 'auto';
		}
		_chatSizeBeforeExpand = null;
		if (desktopChatExpandBtn) {
			desktopChatExpandBtn.title = 'Expand window';
			desktopChatExpandBtn.innerHTML = '&#x26F6;';
		}
	}
	// Sync while both states are in the DOM so expanded fills the visual
	// viewport and a restored window cannot sit under the status bar.
	fitDesktopChatToViewport();
	if (!expanding) saveDesktopChatSize();
}

restoreDesktopChatSize();
fitDesktopChatToViewport();
window.addEventListener('resize', scheduleFitDesktopChat);
window.addEventListener('orientationchange', () => {
	scheduleFitDesktopChat();
	// iOS reports the new visual viewport a beat after orientationchange.
	setTimeout(scheduleFitDesktopChat, 350);
});
if (window.visualViewport) {
	window.visualViewport.addEventListener('resize', scheduleFitDesktopChat);
	window.visualViewport.addEventListener('scroll', scheduleFitDesktopChat);
}
window.addEventListener('pageshow', scheduleFitDesktopChat);
document.addEventListener('visibilitychange', () => {
	if (document.visibilityState === 'visible') scheduleFitDesktopChat();
});

// ============================================================================
// Phone layout + on-screen keyboard (phones only; desktop, tablets and VR
// never get these classes, see index.html "Phones").
// ============================================================================
// html.gs-phone   a touch screen whose short side is <= 600px.
// html.gs-kb      a text field has focus and the on-screen keyboard is (or is
//                 about to be) up. Hides the dock and joysticks. Show UI stays.
// html.gs-kb-chat the field is inside the GS panel: the panel fills the
//                 visible area above the keyboard (--gs-kb-*) with only the
//                 messages / editor and the input row, like a messaging app.
// The keyboard is detected from the visual viewport: Android Chrome with
// interactive-widget=resizes-content shrinks the window, iOS Safari only
// shrinks visualViewport. Both shrink visualViewport.height.
const _coarsePointer = window.matchMedia('(pointer: coarse)');
const KB_MIN_SHRINK = 120;    // px of lost height that means "keyboard up"
const KB_SETTLE_MS = 900;     // keyboard animation; after this a focused field with no shrink = no keyboard
var _phoneLayout = false;
var _kbOpen = false;
var _kbChat = false; // var: read by functions that run before this point
var _kbFocusAt = 0;
var _kbTimer = 0;
var _vvBase = { width: 0, height: 0 };

function computePhoneLayout() {
	if (!_coarsePointer.matches) return false;
	const sw = window.screen ? Math.min(window.screen.width || 0, window.screen.height || 0) : 0;
	const short = sw > 0 ? sw : Math.min(window.innerWidth, window.innerHeight);
	return short <= 600;
}
function isPhoneLayout() { return _phoneLayout; }

// The SVG menu buttons (Scenes, Export, Themes) are laid out at a fixed width
// and scaled to the panel, so on a phone a 44px row renders ~40px. Taller rows
// keep them at least 44px on screen. Desktop keeps the base height.
function phoneMenuButtonHeight(base, layoutWidth) {
	if (!computePhoneLayout()) return base;
	const short = window.screen ? Math.min(window.screen.width || 0, window.screen.height || 0) : 0;
	const panelInner = Math.max(240, (short || Math.min(window.innerWidth, window.innerHeight)) - 44);
	return Math.ceil(46 * layoutWidth / Math.min(layoutWidth, panelInner));
}

function visualViewportSize() {
	const vv = window.visualViewport;
	return {
		width: vv && vv.width > 0 ? vv.width : window.innerWidth,
		height: vv && vv.height > 0 ? vv.height : window.innerHeight,
		top: vv ? vv.offsetTop : 0,
		left: vv ? vv.offsetLeft : 0
	};
}

// Tallest visible height seen at this width = the height without a keyboard.
function updateViewportBase(v) {
	const w = Math.round(v.width);
	if (Math.abs(w - _vvBase.width) > 2) _vvBase = { width: w, height: 0 };
	const h = Math.max(v.height, _kbOpen ? 0 : window.innerHeight);
	if (h > _vvBase.height) _vvBase.height = h;
}

function keyboardTextField() {
	const el = document.activeElement;
	if (!el || !isTextEntry(el) || el.tagName === 'SELECT') return null;
	if (el.disabled || el.readOnly) return null;
	return el;
}

function syncKeyboardViewportVars(v) {
	const root = document.documentElement.style;
	if (!_kbOpen) {
		for (const n of ['--gs-kb-top', '--gs-kb-left', '--gs-kb-width', '--gs-kb-height']) root.removeProperty(n);
		return;
	}
	const safe = readSafeAreaInsets();
	const m = 4;
	// Same fixed-position correction the panel uses (iOS keeps position:fixed
	// on the layout viewport while visualViewport scrolls).
	const shift = desktopChatFixedShift();
	const top = v.top + safe.top + m;
	const left = v.left + safe.left + m;
	root.setProperty('--gs-kb-top', `${Math.round(top + (shift.top - v.top))}px`);
	root.setProperty('--gs-kb-left', `${Math.round(left + (shift.left - v.left))}px`);
	root.setProperty('--gs-kb-width', `${Math.round(Math.max(0, v.width - safe.left - safe.right - 2 * m))}px`);
	// The keyboard covers the home indicator, so no bottom safe area here.
	root.setProperty('--gs-kb-height', `${Math.round(Math.max(0, v.height - safe.top - 2 * m))}px`);
}

function chatMessagesNearBottom(el) {
	return el.scrollHeight - el.scrollTop - el.clientHeight < 48;
}
function pinKeyboardView(force) {
	// Latest messages stay in view, and the focused field is fully visible.
	for (const id of ['desktop-chat-messages', 'dchat-theme-chat-messages']) {
		const list = document.getElementById(id);
		if (list && list.offsetParent && (force || list.dataset.gsPinned === '1')) list.scrollTop = list.scrollHeight;
	}
	const f = keyboardTextField();
	if (f && !f.closest('#desktop-chat')) f.scrollIntoView({ block: 'nearest', inline: 'nearest' });
	else if (f && f.tagName === 'TEXTAREA' && f.id === 'dchat-code-editor') {
		// Keep the caret line inside the shrunken editor.
		const lh = parseFloat(getComputedStyle(f).lineHeight) || 20;
		const line = f.value.slice(0, f.selectionStart || 0).split('\n').length;
		const caretY = line * lh;
		if (caretY > f.scrollTop + f.clientHeight - lh) f.scrollTop = caretY - f.clientHeight + lh;
	}
}

function updateKeyboardState(reason = '') {
	const v = visualViewportSize();
	const phone = computePhoneLayout();
	if (phone !== _phoneLayout) {
		_phoneLayout = phone;
		document.documentElement.classList.toggle('gs-phone', phone);
		scheduleFitDesktopChat();
		twinSticks.place(); // the phone dock is taller
	}
	updateViewportBase(v);
	const field = phone && !document.body.classList.contains('gs-xr-presenting') && !document.body.classList.contains('gs-cardboard-active') ? keyboardTextField() : null;
	const shrink = _vvBase.height - v.height;
	let open = false;
	if (field) {
		if (shrink >= KB_MIN_SHRINK) open = true;
		else if (reason === 'focus' || reason === 'tap') { open = true; _kbFocusAt = performance.now(); }
		else open = _kbOpen && performance.now() - _kbFocusAt < KB_SETTLE_MS;
	}
	const chat = open && !!field.closest('#desktop-chat');
	const changed = open !== _kbOpen || chat !== _kbChat;
	if (changed && open) {
		for (const id of ['desktop-chat-messages', 'dchat-theme-chat-messages']) {
			const list = document.getElementById(id);
			if (list) list.dataset.gsPinned = '1';
		}
	}
	_kbOpen = open;
	_kbChat = chat;
	document.documentElement.classList.toggle('gs-kb', open);
	document.documentElement.classList.toggle('gs-kb-chat', chat);
	syncKeyboardViewportVars(v);
	if (open) pinKeyboardView(changed);
	if (changed) {
		scheduleFitDesktopChat();
		if (!open) scheduleRendererResize();
	}
	clearTimeout(_kbTimer);
	if (open && shrink < KB_MIN_SHRINK) _kbTimer = setTimeout(() => updateKeyboardState('settle'), KB_SETTLE_MS + 50);
}

function isKeyboardLayoutActive() { return _kbChat; }

document.addEventListener('focusin', () => updateKeyboardState('focus'));
document.addEventListener('focusout', () => setTimeout(() => updateKeyboardState('blur'), 150));
// Tapping a field that kept focus after the keyboard was dismissed reopens it.
document.addEventListener('pointerdown', (e) => {
	if (_phoneLayout && e.target === document.activeElement && keyboardTextField()) setTimeout(() => updateKeyboardState('tap'), 0);
}, true);
// Remember whether each chat list is scrolled to the bottom, so the keyboard
// opening or closing keeps the newest messages in view.
for (const id of ['desktop-chat-messages', 'dchat-theme-chat-messages']) {
	const list = document.getElementById(id);
	if (!list) continue;
	list.addEventListener('scroll', () => { list.dataset.gsPinned = chatMessagesNearBottom(list) ? '1' : '0'; }, { passive: true });
	new MutationObserver(() => { if (list.dataset.gsPinned !== '0') list.scrollTop = list.scrollHeight; }).observe(list, { childList: true, subtree: true });
}
// Send / More / tools: keep the field focused (keyboard stays up) on phones,
// like a messaging app. mousedown's default action is what moves focus.
for (const id of ['desktop-send-button', 'desktop-chat-more', 'dchat-theme-chat-send']) {
	const btn = document.getElementById(id);
	if (btn) btn.addEventListener('mousedown', (e) => { if (_phoneLayout && keyboardTextField()) e.preventDefault(); });
}
const _onViewportChange = () => updateKeyboardState('viewport');
window.addEventListener('resize', _onViewportChange);
window.addEventListener('orientationchange', () => setTimeout(_onViewportChange, 350));
if (window.visualViewport) {
	window.visualViewport.addEventListener('resize', _onViewportChange);
	window.visualViewport.addEventListener('scroll', _onViewportChange);
}
_coarsePointer.addEventListener?.('change', _onViewportChange);
updateKeyboardState('init');

// "More" (+) in the chat input row on phones: attach / camera / mic / history.
(function initChatMoreButton() {
	const compose = document.getElementById('desktop-chat-compose-row');
	const row = document.getElementById('desktop-chat-input-row');
	if (!compose || !row || document.getElementById('desktop-chat-more')) return;
	const more = document.createElement('button');
	more.type = 'button';
	more.id = 'desktop-chat-more';
	more.title = 'More: attach, camera, voice, history';
	more.setAttribute('aria-label', 'More actions');
	more.setAttribute('aria-expanded', 'false');
	more.setAttribute('aria-controls', 'desktop-chat-tools-row');
	more.textContent = '+';
	more.addEventListener('click', () => {
		const open = !row.classList.contains('gs-tools-open');
		row.classList.toggle('gs-tools-open', open);
		more.setAttribute('aria-expanded', String(open));
		more.textContent = open ? '×' : '+';
	});
	compose.insertBefore(more, compose.firstChild);
})();

// Hamburger at the top left of the menu window: toggle the vertical tab list.
// Esc or a click/ray outside the list closes it. Works on desktop, phone, and
// in the VR menu (the list is inside #desktop-chat, so htmlInCanvas paints it).
(function initTabMenu() {
	const burger = document.getElementById('gs-menu-hamburger');
	const nav = document.getElementById('gs-menu-nav');
	const tabs = document.getElementById('desktop-chat-tabs');
	if (!burger || !tabs) return;
	const toggle = (e) => {
		e.preventDefault();
		e.stopPropagation();
		setTabMenuOpen(!isTabMenuOpen());
	};
	burger.addEventListener('click', toggle);
	const current = document.getElementById('gs-menu-current-tab');
	if (current) current.addEventListener('click', toggle);
	document.addEventListener('pointerdown', (e) => {
		if (!isTabMenuOpen()) return;
		if (e.target.closest('#desktop-chat-tabs, #gs-menu-nav')) return;
		setTabMenuOpen(false);
	});
	document.addEventListener('keydown', (e) => {
		if (e.key === 'Escape' && isTabMenuOpen()) {
			setTabMenuOpen(false);
			burger.focus();
		}
	});
	window.addEventListener('resize', () => { if (isTabMenuOpen()) syncTabMenuPosition(); });
	syncTabMenuPosition();
})();

// Dragging via the header, with any pointer: mouse on desktop, a finger on
// phones and tablets, a pen. Pointer Events + setPointerCapture keep tracking
// when the pointer leaves the header mid-drag (the job the document-level
// mouse listeners used to do), and the header has touch-action:none
// (index.html) so a finger drag moves the window instead of panning the page.
// Only the header is a handle: messages, tabs and fields keep scrolling and
// tapping, and the canvas keeps the camera.
// The VR mirror (html-in-canvas-source) and the phone keyboard layout
// (html.gs-kb-chat, header hidden) never start a drag.
// A drag is not saved: after any reload the window is back at its default
// spot. Only the size from resize persists (saveDesktopChatSize).
const DRAG_TOUCH_SLOP = 6;      // px a finger may wobble before a press becomes a drag

(function initDesktopChatDrag() {
	let drag = null; // { pointerId, type, startX, startY, startLeft, startTop, shiftLeft, shiftTop, phone, moved }

	function dragBox(phone) {
		if (phone) return desktopChatVisibleBox();
		// Desktop and tablets: the visible viewport (same as the window unless
		// pinch-zoomed), with no margin, as before.
		const vv = window.visualViewport;
		const w = Math.min(window.innerWidth, vv && vv.width > 0 ? vv.width : window.innerWidth);
		const h = Math.min(window.innerHeight, vv && vv.height > 0 ? vv.height : window.innerHeight);
		return { left: 0, top: 0, right: w, bottom: h };
	}

	function endDrag(e) {
		if (!drag || (e && e.pointerId !== drag.pointerId)) return;
		const d = drag;
		drag = null;
		desktopChat.classList.remove('dragging');
		try { if (desktopChatHeader.hasPointerCapture(d.pointerId)) desktopChatHeader.releasePointerCapture(d.pointerId); } catch { /* ignore */ }
		if (d.moved) fitDesktopChatToViewport();
		placeRefocusButton();
	}

	desktopChatHeader.addEventListener('pointerdown', (e) => {
		if (drag) return;
		if (!e.isPrimary) return;
		if (e.pointerType === 'mouse' && e.button !== 0) return;
		if (e.target.closest('#desktop-chat-header-buttons, #gs-dock, #gs-menu-nav')) return;
		if (desktopChat.classList.contains('expanded')) return;
		if (desktopChat.classList.contains('html-in-canvas-source')) return;
		if (typeof _kbChat !== 'undefined' && _kbChat) return;
		const rect = desktopChat.getBoundingClientRect();
		const phone = isNarrowDesktopChat();
		const shift = phone ? desktopChatFixedShift() : { left: 0, top: 0 };
		drag = {
			pointerId: e.pointerId,
			type: e.pointerType || 'mouse',
			startX: e.clientX,
			startY: e.clientY,
			startLeft: rect.left,
			startTop: rect.top,
			shiftLeft: shift.left,
			shiftTop: shift.top,
			phone,
			moved: false
		};
		try { desktopChatHeader.setPointerCapture(e.pointerId); } catch { /* ignore */ }
		// No text selection / focus change from the header press.
		e.preventDefault();
	});

	desktopChatHeader.addEventListener('pointermove', (e) => {
		if (!drag || e.pointerId !== drag.pointerId) return;
		const dx = e.clientX - drag.startX;
		const dy = e.clientY - drag.startY;
		if (!drag.moved) {
			const slop = drag.type === 'mouse' ? 0 : DRAG_TOUCH_SLOP;
			if (Math.abs(dx) <= slop && Math.abs(dy) <= slop) return;
			drag.moved = true;
			desktopChat.classList.add('dragging');
			if (drag.phone) {
				// The phone layout stretches the panel between left and right
				// insets (width:auto). Pin its size so it moves instead of
				// squeezing as left changes.
				const r = desktopChat.getBoundingClientRect();
				desktopChat.style.width = `${Math.round(r.width)}px`;
				desktopChat.style.height = `${Math.round(r.height)}px`;
				desktopChat.style.right = 'auto';
			}
		}
		const rect = desktopChat.getBoundingClientRect();
		const box = dragBox(drag.phone);
		let newLeft = drag.startLeft + dx;
		let newTop = drag.startTop + dy;
		newLeft = Math.max(box.left, Math.min(box.right - rect.width, newLeft));
		newTop = Math.max(box.top, Math.min(box.bottom - rect.height, newTop));
		desktopChat.style.left = `${Math.round(newLeft + drag.shiftLeft)}px`;
		desktopChat.style.top = `${Math.round(newTop + drag.shiftTop)}px`;
		if (e.cancelable) e.preventDefault();
	});

	desktopChatHeader.addEventListener('pointerup', (e) => endDrag(e));
	desktopChatHeader.addEventListener('pointercancel', (e) => endDrag(e));
	desktopChatHeader.addEventListener('lostpointercapture', (e) => { if (drag && e.pointerId === drag.pointerId) endDrag(null); });
	// The phone keyboard taking over the panel, or entering VR, ends a drag.
	window.addEventListener('blur', () => { if (drag) endDrag(null); });
})();

// Resizing via any edge or corner (hold and drag). Each handle carries a
// data-dir of which sides move: n/s/e/w or a combination for corners.
(function initDesktopChatResize() {
	const MIN_W = 280, MIN_H = 220;
	let resizing = false;
	let dir = '';
	let startX = 0, startY = 0, startWidth = 0, startHeight = 0, startLeft = 0, startTop = 0;
	let activePointerId = null;

	function onPointerDown(e) {
		if (desktopChat.classList.contains('expanded')) return;
		resizing = true;
		dir = e.currentTarget.dataset.dir;
		activePointerId = e.pointerId;
		desktopChat.classList.add('resizing');
		const rect = desktopChat.getBoundingClientRect();
		startX = e.clientX;
		startY = e.clientY;
		startWidth = rect.width;
		startHeight = rect.height;
		startLeft = rect.left;
		startTop = rect.top;
		try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* ignore */ }
		e.preventDefault();
	}

	function onPointerMove(e) {
		if (!resizing) return;
		if (activePointerId != null && e.pointerId !== activePointerId) return;
		const dx = e.clientX - startX;
		const dy = e.clientY - startY;
		const phone = isNarrowDesktopChat();
		const box = phone ? desktopChatVisibleBox() : null;
		const minW = phone ? Math.min(MIN_W, Math.max(120, box.right - box.left)) : MIN_W;
		const minH = phone ? Math.min(MIN_H, Math.max(120, box.bottom - box.top)) : MIN_H;
		const shift = phone ? desktopChatFixedShift() : null;

		if (dir.includes('e')) {
			const limit = phone ? box.right - startLeft : window.innerWidth - startLeft - 8;
			const newWidth = Math.max(minW, Math.min(limit, startWidth + dx));
			desktopChat.style.width = `${newWidth}px`;
		}
		if (dir.includes('s')) {
			const limit = phone ? box.bottom - startTop : window.innerHeight - startTop - 8;
			const newHeight = Math.max(minH, Math.min(limit, startHeight + dy));
			desktopChat.style.height = `${newHeight}px`;
		}
		if (dir.includes('w')) {
			const maxDx = startWidth - minW;
			const minDx = phone ? box.left - startLeft : -startLeft;
			const clampedDx = Math.max(minDx, Math.min(maxDx, dx));
			desktopChat.style.width = `${startWidth - clampedDx}px`;
			const left = startLeft + clampedDx;
			desktopChat.style.left = `${phone ? left + shift.left : left}px`;
		}
		if (dir.includes('n')) {
			const maxDy = startHeight - minH;
			const minDy = phone ? box.top - startTop : -startTop;
			const clampedDy = Math.max(minDy, Math.min(maxDy, dy));
			desktopChat.style.height = `${startHeight - clampedDy}px`;
			const top = startTop + clampedDy;
			desktopChat.style.top = `${phone ? top + shift.top : top}px`;
		}
	}

	function onPointerUp(e) {
		if (!resizing) return;
		if (activePointerId != null && e.pointerId !== activePointerId) return;
		resizing = false;
		dir = '';
		activePointerId = null;
		desktopChat.classList.remove('resizing');
		fitDesktopChatToViewport();
		saveDesktopChatSize();
	}

	document.querySelectorAll('.dchat-resize').forEach(handle => {
		handle.addEventListener('pointerdown', onPointerDown);
		handle.addEventListener('pointermove', onPointerMove);
		handle.addEventListener('pointerup', onPointerUp);
		handle.addEventListener('pointercancel', onPointerUp);
	});
})();

// Ctrl+Arrow snaps the chat window to the nearest screen edge (or corner
// with a diagonal-feeling combo: press twice, once per axis). Only active
// when not immersive and not typing in a text field.
document.addEventListener('keydown', (e) => {
	if (!e.ctrlKey) return;
	const arrowDirs = { ArrowLeft: 'w', ArrowRight: 'e', ArrowUp: 'n', ArrowDown: 's' };
	const dir = arrowDirs[e.key];
	if (!dir) return;
	if (desktopChat.classList.contains('hidden')) return;
	if (renderer.xr.isPresenting) return;
	const activeTag = document.activeElement && document.activeElement.tagName;
	if (activeTag === 'INPUT' || activeTag === 'TEXTAREA') return;

	e.preventDefault();
	const rect = desktopChat.getBoundingClientRect();
	const margin = 8;
	const phone = isNarrowDesktopChat();
	const box = phone ? desktopChatVisibleBox() : null;
	const shift = phone ? desktopChatFixedShift() : null;
	let left = rect.left, top = rect.top;
	if (dir === 'w') left = phone ? box.left : margin;
	if (dir === 'e') left = phone ? box.right - rect.width : window.innerWidth - rect.width - margin;
	if (dir === 'n') top = phone ? box.top : margin;
	if (dir === 's') top = phone ? box.bottom - rect.height : window.innerHeight - rect.height - margin;
	desktopChat.style.left = `${phone ? left + shift.left : left}px`;
	desktopChat.style.top = `${phone ? top + shift.top : top}px`;
	if (phone) fitDesktopChatToViewport();
});

// Tabs: opened from the hamburger at the top left of the menu window
// (Chat / Environment / Scenes / Files / Code / Community / Controls /
// Dependencies / Share & Export / Render / Technical / Meta Settings).
function tabButtonLabel(btn) {
	if (!btn) return '';
	const clone = btn.cloneNode(true);
	clone.querySelectorAll('.dchat-tab-short').forEach((el) => el.remove());
	return (clone.textContent || '').replace(/\s+/g, ' ').trim();
}
function syncCurrentTabLabel() {
	const label = document.getElementById('gs-menu-current-tab');
	const active = document.querySelector('.dchat-tab.active');
	if (label && active) label.textContent = tabButtonLabel(active);
}
function isTabMenuOpen() {
	return !!(desktopChat && desktopChat.classList.contains('gs-tab-menu-open'));
}
function syncTabMenuPosition() {
	if (!desktopChat || !desktopChatHeader) return;
	desktopChat.style.setProperty('--gs-header-h', `${desktopChatHeader.offsetHeight}px`);
}
function setTabMenuOpen(open) {
	if (!desktopChat) return;
	desktopChat.classList.toggle('gs-tab-menu-open', !!open);
	const burger = document.getElementById('gs-menu-hamburger');
	if (burger) {
		burger.setAttribute('aria-expanded', String(!!open));
		burger.setAttribute('aria-label', open ? 'Close menu' : 'Menu');
		burger.title = open ? 'Close menu' : 'Open menu';
	}
	// The list covers the panels. Keep them from taking clicks or painting
	// through any translucent theme color.
	desktopChat.querySelectorAll(':scope > .dchat-panel').forEach((panel) => {
		if (open) panel.setAttribute('inert', '');
		else panel.removeAttribute('inert');
	});
	if (open) {
		syncTabMenuPosition();
		document.querySelector('.dchat-tab.active')?.scrollIntoView({ block: 'nearest' });
	}
}
function activateTab(name) {
	const tab = document.querySelector(`.dchat-tab[data-tab="${name}"]`);
	if (!tab) return false;
	document.querySelectorAll('.dchat-tab').forEach((t) => t.classList.remove('active'));
	document.querySelectorAll('.dchat-panel').forEach((p) => p.classList.remove('active'));
	tab.classList.add('active');
	const panel = document.getElementById(`dchat-panel-${tab.dataset.tab}`);
	if (panel) panel.classList.add('active');
	if (tab.dataset.tab === 'community') setCommunitySection(communitySection);
	if (tab.dataset.tab === 'code') syncCodeEditorFromState({ force: false });
	syncCurrentTabLabel();
	setTabMenuOpen(false);
	return true;
}
window.gsSelectTab = activateTab;

document.querySelectorAll('.dchat-tab').forEach((tab) => {
	tab.addEventListener('click', () => activateTab(tab.dataset.tab));
});
syncCurrentTabLabel();

// Code tab: edit generated VR program with optional live re-apply.
if (dchatCodeEditor) {
	dchatCodeEditor.addEventListener('input', markCodeEditorDirty);
	dchatCodeEditor.addEventListener('keydown', (e) => {
		// Keep Tab inserting spaces inside the editor instead of leaving the field.
		if (e.key === 'Tab') {
			e.preventDefault();
			const start = dchatCodeEditor.selectionStart;
			const end = dchatCodeEditor.selectionEnd;
			const v = dchatCodeEditor.value;
			dchatCodeEditor.value = v.slice(0, start) + '	' + v.slice(end);
			dchatCodeEditor.selectionStart = dchatCodeEditor.selectionEnd = start + 1;
			codeHighlightApi?.refresh();
			markCodeEditorDirty();
		}
	});
}
if (dchatCodeApply) dchatCodeApply.addEventListener('click', () => hotReloadFromEditor());
const dchatCodeReset = document.getElementById('dchat-code-reset');
if (dchatCodeReset) dchatCodeReset.addEventListener('click', () => applyCodeFromEditor());
if (dchatCodeRevert) dchatCodeRevert.addEventListener('click', revertCodeEditor);
if (dchatCodeLive) {
	dchatCodeLive.checked = false; // default OFF for safety
	dchatCodeLive.addEventListener('change', () => {
		if (dchatCodeLive.checked && codeEditorDirty) scheduleLiveCodeApply();
	});
}
syncCodeEditorFromState({ force: true });

document.querySelectorAll('#dchat-community-subtabs .dchat-subtab').forEach(btn => {
	btn.addEventListener('click', () => setCommunitySection(btn.dataset.communitySection));
});
document.querySelectorAll('#dchat-chat-subtabs .dchat-subtab').forEach(btn => {
	btn.addEventListener('click', () => setChatSection(btn.dataset.chatSection));
});
// Chat → Prompt editor (chatPrompt.js). In VR the same DOM view is painted
// into the menu window, so there is nothing extra to redraw here.
window.GSChatPrompt = ChatPrompt; // console / test access
// Console / test access.
window.gsChatPanel = {
	get section() { return chatSection; },
	action: (a) => handleMenuAction(a),
	simulateHeadset: false
};
ChatPrompt.initPromptEditor({
	onOpenPrompt: () => setChatSection('prompt'),
	onStatus: (t) => updateStatus(t, 'connected')
});

syncRememberThemeCheckboxes();
if (dchatThemeRemember) {
	dchatThemeRemember.addEventListener('change', () => setRememberTheme(dchatThemeRemember.checked));
}
if (dchatThemeRememberCommunity) {
	dchatThemeRememberCommunity.addEventListener('change', () => setRememberTheme(dchatThemeRememberCommunity.checked));
}
if (dchatThemeChatSend) dchatThemeChatSend.addEventListener('click', () => {
	if (themeStoppable()) {
		themeAbort.abort();
		return;
	}
	sendThemeChat();
});
if (dchatThemeChatInput) initChatTextarea(dchatThemeChatInput, () => sendThemeChat());


// ============================================================================
// 360 / HDRI environment (Environment tab)
// ============================================================================
function setHdriStatus(text, kind) {
	if (!dchatHdriStatus) return;
	dchatHdriStatus.textContent = text || '';
	dchatHdriStatus.style.color = kind === 'error' ? '#f87171'
		: kind === 'ok' ? '#34d399'
		: 'rgba(255,255,255,0.4)';
}

function getPmremGenerator() {
	if (!pmremGenerator) {
		pmremGenerator = new THREE.PMREMGenerator(renderer);
		pmremGenerator.compileEquirectangularShader();
	}
	return pmremGenerator;
}

function disposeHdriTextures({ revokeBlob = true } = {}) {
	if (scene.environment === hdriPMREM) scene.environment = null;
	if (scene.background === hdriEquirect) scene.background = null;
	if (hdriPMREM) { hdriPMREM.dispose(); hdriPMREM = null; }
	if (hdriEquirect) { hdriEquirect.dispose(); hdriEquirect = null; }
	if (revokeBlob && hdriObjectUrl) {
		URL.revokeObjectURL(hdriObjectUrl);
		hdriObjectUrl = null;
	}
}

function clearHdriEnvironment() {
	hdriApplySeq += 1; // drop any HDRI still loading
	disposeHdriTextures({ revokeBlob: true });
	hdriPersistUrl = null;
	hdriCurrentUrl = null;
	hdriFormat = null;
	hdriLocalFile = null;
	hdriSceneDesc = null;
	hdriPresetId = null;
	hdriIntensity = 1;
	hdriRotationDeg = 0;
	try { localStorage.removeItem(HDRI_URL_STORAGE_KEY); } catch { /* ignore */ }
	applyHdriIntensityRotation();
	syncHdriLookControls();
	syncHdriPresetButtons();
	applyEnvironmentMode();
	setHdriStatus('Cleared', '');
	gsRequestFrames(1500);
}

async function loadHdriTextureFromUrl(url, format = hdriFormatFromName(url)) {
	if (format === 'hdr') return new HDRLoader().loadAsync(url);
	if (format === 'exr') return new EXRLoader().loadAsync(url);
	return new THREE.TextureLoader().loadAsync(url);
}

/**
 * Load an equirect HDRI / 360 image as scene.environment (+ background).
 * - persist: remember an http(s) URL in localStorage (the user's own choice)
 * - objectUrl + file: a file picked from this computer
 * - fromScene: the environmentHdri of the scene that asked for it (not
 *   remembered as the user's default; see applySceneEnvironmentHdri)
 * Resolves true when this HDRI is now active.
 */
/**
 * The draw loop stops when nothing is moving, and a blank flat page parks
 * WebGL entirely. Environment changes update Three.js immediately, but the
 * canvas stays on the last frame until something else (a chat reply) calls
 * gsRequestFrames. Wake a draw here. A sky chosen on an empty flat page
 * also opens the 3D view, or the HDRI stays behind the parked canvas.
 */
function presentEnvironmentChange({ revealSky = false } = {}) {
	if (revealSky && webglCoveredByFlatPage() && !sceneHasCode() && !(scene2dRuntime && scene2dRuntime.api && scene2dRuntime.api.hasContent)) {
		setSceneModePreference('3d', { persist: false });
	}
	gsRequestFrames(2500);
}

async function applyHdriFromUrl(url, { persist = false, objectUrl = null, file = null, format = null, fromScene = null, show = true } = {}) {
	if (!url) return false;
	// Unpark before the download so PMREM samples a full-size renderer and
	// the solid colour is already on screen while the file arrives.
	if (show) presentEnvironmentChange({ revealSky: true });
	const seq = ++hdriApplySeq;
	const fmt = format || (file ? hdriFormatFromName(file.name) : hdriFormatFromName(url));
	setHdriStatus('Loading…', 'pending');
	try {
		const tex = await loadHdriTextureFromUrl(url, fmt);
		if (seq !== hdriApplySeq) { tex.dispose(); return 'superseded'; } // a newer HDRI (or Clear) won
		tex.mapping = THREE.EquirectangularReflectionMapping;
		const isHdr = fmt === 'hdr' || fmt === 'exr';
		tex.colorSpace = isHdr ? THREE.LinearSRGBColorSpace : THREE.SRGBColorSpace;
		tex.needsUpdate = true;

		const envRT = getPmremGenerator().fromEquirectangular(tex);
		disposeHdriTextures({ revokeBlob: !objectUrl });
		if (objectUrl) hdriObjectUrl = objectUrl;

		hdriEquirect = tex;
		hdriPMREM = envRT.texture;
		scene.environment = hdriPMREM;
		hdriUseAsBackground = !!(dchatHdriBg ? dchatHdriBg.checked : true);
		applyEnvironmentMode();

		hdriFormat = fmt;
		hdriLocalFile = objectUrl ? file : null;
		hdriCurrentUrl = objectUrl ? null : url;
		hdriSceneDesc = fromScene || null;
		hdriPresetId = objectUrl ? null : presetIdFromUrl(url);
		applyHdriIntensityRotation();
		syncHdriLookControls();
		syncHdriPresetButtons();
		if (persist && !fromScene && /^https?:\/\//i.test(url)) {
			hdriPersistUrl = url;
			try { localStorage.setItem(HDRI_URL_STORAGE_KEY, url); } catch { /* ignore */ }
		} else if (objectUrl) {
			hdriPersistUrl = null;
		} else {
			hdriPersistUrl = /^https?:\/\//i.test(url) ? url : null;
		}
		setHdriStatus(fromScene ? 'Loaded from the scene (kept with it when shared)'
			: hdriLocalFile ? 'Loaded (local file — uploaded with Community scenes)'
			: hdriPersistUrl ? 'Loaded (URL kept for reload)' : 'Loaded', 'ok');
		presentEnvironmentChange({ revealSky: !!show });
		return true;
	} catch (err) {
		if (seq !== hdriApplySeq) return 'superseded';
		console.error('HDRI load failed:', err);
		setHdriStatus('Error: ' + (err && err.message ? err.message : err), 'error');
		return false;
	}
}

/** environmentHdri for the current HDRI, or null. A file picked from this
 *  computer only exists here, so it is described only for a Community
 *  upload (`forUpload`), which then sends the bytes too. */
function currentEnvironmentHdri({ forUpload = false } = {}) {
	if (!hdriEquirect) return null;
	const background = !!hdriUseAsBackground;
	if (hdriLocalFile) {
		if (!forUpload) return null;
		return normalizeEnvironmentHdri({ kind: 'file', name: hdriLocalFile.name, size: hdriLocalFile.size, format: hdriFormat, background });
	}
	if (!hdriCurrentUrl) return null;
	return normalizeEnvironmentHdri({ kind: 'url', url: hdriCurrentUrl, format: hdriFormat, background });
}

function environmentHdriForScene() {
	const desc = currentEnvironmentHdri();
	return desc ? { environmentHdri: desc } : {};
}

/** Signature of the current HDRI for "unchanged since shared?" checks. */
function hdriShareSig() {
	return environmentHdriSignature(currentEnvironmentHdri({ forUpload: true }));
}

/** { desc, file } when the active HDRI is a local file that fits a Community
 *  upload, else null (an oversized file is left out with a note). */
function hdriFileForUpload() {
	if (!hdriEquirect || !hdriLocalFile) return null;
	if (hdriLocalFile.size > HDRI_FILE_MAX_BYTES) {
		setHdriStatus(`Local HDRI is over ${Math.round(HDRI_FILE_MAX_BYTES / (1024 * 1024))} MB, so Community uploads use the default environment`, 'error');
		return null;
	}
	return { desc: currentEnvironmentHdri({ forUpload: true }), file: hdriLocalFile };
}

/** PUT the custom HDRI bytes for a just-uploaded scene. Resolves '' on
 *  success, else a short note for the status line. */
async function uploadSceneHdriFile(sceneId, file) {
	const url = `/api/community-scenes/${encodeURIComponent(sceneId)}/hdri`;
	for (let attempt = 0; attempt < 2; attempt++) {
		try {
			const res = await fetch(url, {
				method: 'PUT',
				headers: { 'Content-Type': file.type || 'application/octet-stream' },
				body: file
			});
			if (res.ok) return '';
			if (res.status === 413) return ` (HDRI "${file.name}" is too large for this server, so the scene opens with the default environment)`;
			if (res.status !== 404) {
				let msg = `HTTP ${res.status}`;
				try { msg = (await res.json()).error || msg; } catch { /* not JSON */ }
				return ` (HDRI not saved: ${msg})`;
			}
		} catch (err) {
			if (attempt) return ` (HDRI not saved: ${err.message})`;
		}
		await new Promise(r => setTimeout(r, 1500)); // a just-written scene may not be listed yet
	}
	return ' (HDRI not saved)';
}

/** Put back the user's own HDRI (their remembered URL, or none) after a
 *  scene-supplied one. */
function restoreUserHdri() {
	hdriSceneDesc = null;
	let saved = null;
	try { saved = localStorage.getItem(HDRI_URL_STORAGE_KEY); } catch { /* ignore */ }
	if (saved && /^https?:\/\//i.test(saved)) {
		if (dchatHdriUrl) dchatHdriUrl.value = saved;
		return applyHdriFromUrl(saved, { persist: true, show: false });
	}
	hdriApplySeq += 1;
	disposeHdriTextures({ revokeBlob: true });
	hdriPersistUrl = null;
	hdriCurrentUrl = null;
	hdriFormat = null;
	hdriLocalFile = null;
	hdriPresetId = null;
	applyHdriIntensityRotation();
	syncHdriLookControls();
	applyEnvironmentMode();
	syncHdriPresetButtons();
	setHdriStatus('', '');
	return Promise.resolve(true);
}

/**
 * A loaded scene brings its environment HDRI. Scenes without
 * environmentHdri (saved before it existed, or with no HDRI) keep the viewer's own
 * environment; one left behind by a previous scene is replaced by it.
 * Resolves '' or a short note when the scene's HDRI could not be loaded.
 */
function applySceneEnvironmentHdri(data) {
	const desc = normalizeEnvironmentHdri(data && data.environmentHdri);
	const url = environmentHdriLoadUrl(desc);
	if (!desc || !url) {
		if (hdriSceneDesc) restoreUserHdri();
		return Promise.resolve('');
	}
	const prevBackground = hdriUseAsBackground;
	if (dchatHdriBg) dchatHdriBg.checked = desc.background;
	hdriUseAsBackground = desc.background;
	if (hdriEquirect && hdriCurrentUrl === url) {
		// Already showing it; just follow the scene's background choice.
		hdriSceneDesc = hdriSceneDesc || desc;
		hdriPresetId = presetIdFromUrl(url);
		applyHdriIntensityRotation();
		syncHdriPresetButtons();
		applyEnvironmentMode();
		return Promise.resolve('');
	}
	if (dchatHdriUrl && desc.kind === 'url') dchatHdriUrl.value = url;
	return applyHdriFromUrl(url, { format: desc.format, fromScene: desc, show: false }).then((ok) => {
		// 'superseded' means a newer setHDRI or Clear won; don't undo that load.
		if (ok) return '';
		if (dchatHdriBg) dchatHdriBg.checked = prevBackground;
		hdriUseAsBackground = prevBackground;
		if (hdriSceneDesc) restoreUserHdri();
		else applyEnvironmentMode();
		return ' (its HDRI could not be loaded, so the default environment is used)';
	});
}

function environmentShareSig() {
	return sceneEnvironmentSignature(captureSceneEnvironment());
}

function defaultBgHex() {
	return hslToHex(DEFAULT_BG_HSL.h, DEFAULT_BG_HSL.s, DEFAULT_BG_HSL.l);
}

/** Colour, fog, lights and exposure back to the app defaults. HDRI is left
 *  alone — scene loads and Clear own that. */
function resetSceneLookDefaults() {
	vrBgHue = DEFAULT_BG_HSL.h;
	vrBgSat = DEFAULT_BG_HSL.s;
	vrBgLight = DEFAULT_BG_HSL.l;
	scene.fog = null;
	ambientLight.intensity = DEFAULT_AMBIENT;
	directionalLight.intensity = DEFAULT_SUN;
	directionalLight.color.set(0xffffff);
	ambientLight.color.set(0xffffff);
	applyExposure(DEFAULT_EXPOSURE);
	applyEnvironmentMode();
	renderDomEnv();
	gsRequestFrames(1500);
}

function applyExposure(value) {
	const v = Math.min(8, Math.max(0, Number(value)));
	const next = Number.isFinite(v) ? v : DEFAULT_EXPOSURE;
	if (next !== DEFAULT_EXPOSURE && renderer.toneMapping === THREE.NoToneMapping) {
		renderer.toneMapping = THREE.ACESFilmicToneMapping;
		exposureOwnsToneMapping = true;
	} else if (next === DEFAULT_EXPOSURE && exposureOwnsToneMapping) {
		renderer.toneMapping = THREE.NoToneMapping;
		exposureOwnsToneMapping = false;
	}
	renderer.toneMappingExposure = next;
}

function setBackgroundHex(hex) {
	const c = new THREE.Color(hex);
	const hsl = { h: 0, s: 0, l: 0 };
	c.getHSL(hsl);
	vrBgHue = hsl.h * 360;
	vrBgSat = hsl.s;
	vrBgLight = hsl.l;
	applyEnvironmentMode();
	renderDomEnv();
	gsRequestFrames(1500);
}

function readFogRecord() {
	if (!scene.fog) return null;
	const color = '#' + scene.fog.color.getHexString();
	if (scene.fog.isFogExp2) return { type: 'exp2', color, density: scene.fog.density };
	return { type: 'linear', color, near: scene.fog.near, far: scene.fog.far };
}

function applyFogRecord(fog) {
	if (!fog) { scene.fog = null; return; }
	const color = new THREE.Color(fog.color);
	if (fog.type === 'exp2') scene.fog = new THREE.FogExp2(color, fog.density);
	else scene.fog = new THREE.Fog(color, fog.near, fog.far);
}

function applyLightsFromEnv(env) {
	ambientLight.intensity = env && env.ambient != null ? env.ambient : DEFAULT_AMBIENT;
	directionalLight.intensity = env && env.sun != null ? env.sun : DEFAULT_SUN;
	applyExposure(env && env.exposure != null ? env.exposure : DEFAULT_EXPOSURE);
}

function applyHdriIntensityRotation() {
	const intensity = Number.isFinite(hdriIntensity) ? hdriIntensity : 1;
	const rad = ((Number(hdriRotationDeg) || 0) * Math.PI) / 180;
	scene.environmentIntensity = intensity;
	scene.backgroundIntensity = intensity;
	if (scene.environmentRotation) scene.environmentRotation.y = rad;
	if (scene.backgroundRotation) scene.backgroundRotation.y = rad;
}

function syncHdriLookControls() {
	if (dchatHdriIntensity) dchatHdriIntensity.value = String(hdriIntensity);
	if (dchatHdriRotation) dchatHdriRotation.value = String(hdriRotationDeg);
}

function syncHdriPresetButtons() {
	if (!dchatHdriPresets) return;
	for (const btn of dchatHdriPresets.querySelectorAll('[data-hdri-preset]')) {
		const on = btn.dataset.hdriPreset === hdriPresetId;
		btn.setAttribute('aria-pressed', on ? 'true' : 'false');
		btn.classList.toggle('accent', on);
	}
}

/** What buildSceneData stores. Null when colour, fog, lights, exposure and
 *  the HDRI look are still the app defaults (the HDRI URL is separate). */
function captureSceneEnvironment() {
	const raw = {};
	const hex = hslToHex(vrBgHue, vrBgSat, vrBgLight);
	if (hex !== defaultBgHex()) raw.color = hex;
	if (hdriPresetId) raw.preset = hdriPresetId;
	if (hdriEquirect && Math.abs(hdriIntensity - 1) > 1e-3) raw.intensity = hdriIntensity;
	if (hdriEquirect && Math.abs(hdriRotationDeg) > 1e-3) raw.rotation = hdriRotationDeg;
	const fog = readFogRecord();
	if (fog) raw.fog = fog;
	if (Math.abs(ambientLight.intensity - DEFAULT_AMBIENT) > 1e-3) raw.ambient = ambientLight.intensity;
	if (Math.abs(directionalLight.intensity - DEFAULT_SUN) > 1e-3) raw.sun = directionalLight.intensity;
	if (Math.abs(renderer.toneMappingExposure - DEFAULT_EXPOSURE) > 1e-3) raw.exposure = renderer.toneMappingExposure;
	return normalizeSceneEnvironment(raw);
}

/**
 * A loaded scene brings its atmosphere. Colour, fog, lights and exposure
 * reset to the app defaults when the scene doesn't set them, so a night
 * scene doesn't leak into the next one. HDRI still follows
 * applySceneEnvironmentHdri (a scene URL, or the viewer's own saved URL).
 */
function applySceneEnvironment(data) {
	const env = normalizeSceneEnvironment(data && data.environment);
	if (env && env.color) setBackgroundHex(env.color);
	else resetSceneLookDefaults();
	applyFogRecord(env && env.fog);
	applyLightsFromEnv(env);
	hdriIntensity = env && env.intensity != null ? env.intensity : 1;
	hdriRotationDeg = env && env.rotation != null ? env.rotation : 0;
	syncHdriLookControls();
	return applySceneEnvironmentHdri(data).then((note) => {
		if (env && env.preset) hdriPresetId = env.preset;
		else if (hdriCurrentUrl) hdriPresetId = presetIdFromUrl(hdriCurrentUrl);
		applyHdriIntensityRotation();
		syncHdriPresetButtons();
		return note;
	});
}

function environmentSnapshot() {
	const hex = hslToHex(vrBgHue, vrBgSat, vrBgLight);
	let hdri = null;
	if (hdriEquirect && (hdriCurrentUrl || hdriLocalFile)) {
		hdri = {
			preset: hdriPresetId,
			url: hdriCurrentUrl,
			format: hdriFormat,
			background: !!hdriUseAsBackground,
			intensity: hdriIntensity,
			rotation: hdriRotationDeg,
			name: hdriLocalFile ? hdriLocalFile.name : null
		};
	}
	return {
		color: hex,
		hdri,
		fog: readFogRecord(),
		ambient: ambientLight.intensity,
		sun: directionalLight.intensity,
		exposure: renderer.toneMappingExposure,
		presets: HDRI_PRESETS.map((p) => ({ id: p.id, label: p.label, mood: p.mood }))
	};
}

function noteEnvironmentChanged() {
	try { agentLink?.noteSceneChanged?.(); } catch { /* agent link may not be up yet */ }
}

function sceneAutosaveFingerprint() {
	try { persistImportedModelTransforms(); } catch { /* import may not be ready */ }
	const models = (typeof window.gsImportModel?.list === 'function' ? window.gsImportModel.list() : [])
		.map((handle) => [handle?.id || '', handle?.transform || null]);
	let hdri = '';
	try { hdri = environmentHdriSignature(currentEnvironmentHdri()) || ''; } catch { hdri = ''; }
	return JSON.stringify({
		name: activeScene?.name || '',
		code: [...(activeScene?.codeBlocks || []), ...executedCodeBlocks],
		models,
		environment: captureSceneEnvironment(),
		hdri,
		mode: sceneEnv.dim,
		preference: sceneModePreference,
		view: scene2dView,
		distance: renderDistanceForScene(),
	});
}

function sceneWorthAutosaving() {
	if (displayOnlyMode) return false;
	if (sceneCanRerun()) return true;
	if (userContentRoots().length) return true;
	if (captureSceneEnvironment()) return true;
	return false;
}

async function packageAutosavePayload() {
	const name = activeScene?.name || 'Untitled';
	return GSContext.withCreationContext(buildSceneData(name));
}

function packageAutosavePayloadSync() {
	return buildSceneData(activeScene?.name || 'Untitled');
}

const GSEnvironment = {
	setColor(color) {
		const hex = normalizeHex(color);
		if (!hex) throw new Error("GS.environment.setColor expects a colour like '#0b1530'");
		setBackgroundHex(hex);
		noteEnvironmentChanged();
		return this.get();
	},
	async setHDRI(presetIdOrUrl, opts = {}) {
		const src = resolveHdriSource(presetIdOrUrl);
		if (!src) throw new Error("GS.environment.setHDRI expects a preset id (day, sunset, night, night-park) or an https URL");
		const options = opts && typeof opts === 'object' ? opts : {};
		const background = options.background !== false;
		if (dchatHdriBg) dchatHdriBg.checked = background;
		hdriUseAsBackground = background;
		if (options.intensity != null && Number.isFinite(Number(options.intensity))) {
			hdriIntensity = Math.min(8, Math.max(0, Number(options.intensity)));
		}
		if (options.rotation != null && Number.isFinite(Number(options.rotation))) {
			let d = ((Number(options.rotation) % 360) + 360) % 360;
			if (d > 180) d -= 360;
			hdriRotationDeg = Math.round(d * 1000) / 1000;
		}
		syncHdriLookControls();
		if (dchatHdriUrl) dchatHdriUrl.value = src.url;
		const same = hdriEquirect && hdriCurrentUrl === src.url;
		if (!same) {
			const fromScene = options.persist ? null : {
				kind: 'url', url: src.url, format: src.format || hdriFormatFromName(src.url), background
			};
			const ok = await applyHdriFromUrl(src.url, {
				persist: !!options.persist,
				fromScene,
				format: src.format || undefined
			});
			if (!ok) throw new Error('GS.environment.setHDRI could not load ' + (src.label || src.url));
		} else {
			if (!options.persist) {
				hdriSceneDesc = { kind: 'url', url: src.url, format: src.format || hdriFormat, background };
			}
			hdriPresetId = src.preset;
			applyHdriIntensityRotation();
			applyEnvironmentMode();
			syncHdriPresetButtons();
			presentEnvironmentChange({ revealSky: true });
		}
		noteEnvironmentChanged();
		return this.get();
	},
	clearHDRI() {
		clearHdriEnvironment();
		noteEnvironmentChanged();
		return this.get();
	},
	setFog(fog) {
		if (fog == null) applyFogRecord(null);
		else {
			const next = normalizeFog(fog);
			if (!next) throw new Error('GS.environment.setFog expects { color, near, far }, { color, density }, or null');
			applyFogRecord(next);
		}
		gsRequestFrames(1500);
		noteEnvironmentChanged();
		return this.get();
	},
	setLights(opts = {}) {
		const o = opts && typeof opts === 'object' ? opts : {};
		if (o.ambient != null && Number.isFinite(Number(o.ambient))) ambientLight.intensity = Math.min(20, Math.max(0, Number(o.ambient)));
		const sun = o.sun != null ? o.sun : o.key;
		if (sun != null && Number.isFinite(Number(sun))) directionalLight.intensity = Math.min(20, Math.max(0, Number(sun)));
		if (o.exposure != null) applyExposure(o.exposure);
		gsRequestFrames(1500);
		noteEnvironmentChanged();
		return this.get();
	},
	setExposure(value) {
		if (!Number.isFinite(Number(value))) throw new Error('GS.environment.setExposure expects a number');
		applyExposure(value);
		gsRequestFrames(1500);
		noteEnvironmentChanged();
		return this.get();
	},
	/** App defaults: solid background colour, no HDRI, default lights. */
	reset() {
		resetSceneLookDefaults();
		clearHdriEnvironment();
		noteEnvironmentChanged();
		return this.get();
	},
	get() { return environmentSnapshot(); }
};
window.GS = window.GS || {};
window.GS.environment = GSEnvironment;
window.GS.camera = GSCamera;

// ============================================================================
// GS version badge + picker (Meta Settings tab)
// ============================================================================
function initGsVersionPicker() {
	const btn = document.getElementById('gs-version-btn');
	const modal = document.getElementById('gs-version-modal');
	const listEl = document.getElementById('gs-version-list');
	const closeBtn = document.getElementById('gs-version-close');
	if (!btn || !modal || !listEl) return;

	btn.innerHTML = '';
	const prefix = document.createElement('span');
	prefix.className = 'gs-dock-prefix';
	prefix.textContent = 'GS ';
	btn.append(prefix, `v${GS_VERSION}`);
	btn.setAttribute('aria-label', `GS version ${GS_VERSION}. Choose version.`);
	const buildLine = document.getElementById('gs-version-build');
	if (buildLine) buildLine.textContent = formatGsVersion();

	let versions = mergeVersionList(null);
	let loading = false;

	let versionHandle = null;
	const listHost = listEl;
	const note = document.getElementById('gs-version-modal-note') || (() => {
		const p = document.createElement('p');
		p.id = 'gs-version-modal-note';
		p.textContent = 'What changed in each version, newest first. Tap a version to open that build.';
		return p;
	})();
	function hide() {
		if (versionHandle) { versionHandle.close('hide'); versionHandle = null; }
		modal.classList.remove('visible');
		modal.setAttribute('aria-hidden', 'true');
	}

	function show() {
		const body = document.createElement('div');
		body.append(note, listHost);
		versionHandle = openGsModal({
			id: 'gs-version-modal',
			cardId: 'gs-version-modal-inner',
			title: 'GS versions & changelog',
			titleId: 'gs-version-title',
			body,
			closeOnBackdrop: true,
			actions: [{ id: 'gs-version-close', label: 'Close', className: 'btn-secondary', close: true }],
			onClose: () => { versionHandle = null; }
		});
		versionHandle.root.setAttribute('aria-hidden', 'false');
		// Open at the top so the newest changelog entry is what you see first.
		const inner = document.getElementById('gs-version-modal-inner');
		if (inner) inner.scrollTop = 0;
		document.getElementById('gs-version-close')?.focus({ preventScroll: true });
	}

	function renderList() {
		listEl.innerHTML = '';
		for (const entry of versions) {
			// One card per version: the open/switch row, then its changelog.
			const item = document.createElement('div');
			item.className = 'gs-version-item';
			const row = document.createElement('button');
			row.type = 'button';
			row.className = 'gs-version-row';
			const current = isCurrentVersionEntry(entry);
			if (current) row.classList.add('current');
			const label = document.createElement('span');
			label.textContent = entry.label || `GS ${entry.id}`;
			const meta = document.createElement('span');
			meta.className = 'gs-version-meta';
			meta.textContent = current
				? `${formatGsVersion()} · Current`
				: [entry.date, entry.url ? 'Open' : entry.id].filter(Boolean).join(' · ');
			row.appendChild(label);
			row.appendChild(meta);
			item.appendChild(row);
			if (entry.changes?.length) {
				const ul = document.createElement('ul');
				ul.className = 'gs-version-changes';
				for (const change of entry.changes) {
					const li = document.createElement('li');
					li.textContent = change;
					ul.appendChild(li);
				}
				item.appendChild(ul);
			}
			row.addEventListener('click', () => {
				if (current || entry.url == null || entry.url === '') {
					hide();
					return;
				}
				try {
					const target = new URL(entry.url, location.href);
					if (target.href === location.href) {
						hide();
						return;
					}
					location.assign(target.href);
				} catch (err) {
					console.warn('[gs] bad version url', entry, err);
					updateStatus(`Invalid version URL for ${entry.id}`, 'error');
				}
			});
			listEl.appendChild(item);
		}
	}

	async function refreshVersions() {
		if (loading) return;
		loading = true;
		try {
			const manifest = await loadVersionManifest();
			versions = mergeVersionList(manifest);
		} catch (err) {
			console.warn('[gs] versions.json load failed', err);
			versions = mergeVersionList(null);
		} finally {
			loading = false;
			renderList();
		}
	}

	btn.addEventListener('click', () => {
		show();
		refreshVersions();
		renderList();
	});

	renderList();
	refreshVersions();
}

function initHdriControls() {
	if (dchatHdriPresets) {
		for (const preset of HDRI_PRESETS) {
			const btn = document.createElement('button');
			btn.type = 'button';
			btn.className = 'dchat-btn secondary';
			btn.dataset.hdriPreset = preset.id;
			btn.textContent = preset.label;
			btn.title = preset.credit;
			btn.setAttribute('aria-pressed', 'false');
			btn.addEventListener('click', () => {
				GSEnvironment.setHDRI(preset.id, { persist: true }).catch((err) => {
					setHdriStatus(err.message || String(err), 'error');
				});
			});
			dchatHdriPresets.appendChild(btn);
		}
	}
	const onLook = () => {
		const intensity = Number(dchatHdriIntensity && dchatHdriIntensity.value);
		const rotation = Number(dchatHdriRotation && dchatHdriRotation.value);
		if (Number.isFinite(intensity)) hdriIntensity = Math.min(8, Math.max(0, intensity));
		if (Number.isFinite(rotation)) hdriRotationDeg = rotation;
		applyHdriIntensityRotation();
		gsRequestFrames(1500);
		noteEnvironmentChanged();
	};
	if (dchatHdriIntensity) dchatHdriIntensity.addEventListener('input', onLook);
	if (dchatHdriRotation) dchatHdriRotation.addEventListener('input', onLook);
	if (dchatHdriBg) {
		hdriUseAsBackground = dchatHdriBg.checked;
		dchatHdriBg.addEventListener('change', () => {
			hdriUseAsBackground = dchatHdriBg.checked;
			applyEnvironmentMode();
			gsRequestFrames(1500);
		});
	}
	if (dchatHdriPick && dchatHdriFile) {
		dchatHdriPick.addEventListener('click', () => dchatHdriFile.click());
		dchatHdriFile.addEventListener('change', async () => {
			const file = dchatHdriFile.files && dchatHdriFile.files[0];
			dchatHdriFile.value = '';
			if (!file) return;
			const obj = URL.createObjectURL(file);
			await applyHdriFromUrl(obj, { persist: false, objectUrl: obj, file });
		});
	}
	if (dchatHdriUrlLoad && dchatHdriUrl) {
		dchatHdriUrlLoad.addEventListener('click', () => {
			const u = (dchatHdriUrl.value || '').trim();
			if (!u) { setHdriStatus('Enter a URL', 'error'); return; }
			applyHdriFromUrl(u, { persist: true });
		});
		dchatHdriUrl.addEventListener('keydown', (e) => {
			if (e.key === 'Enter') {
				e.preventDefault();
				dchatHdriUrlLoad.click();
			}
		});
	}
	if (dchatHdriClear) dchatHdriClear.addEventListener('click', clearHdriEnvironment);

	try {
		const saved = localStorage.getItem(HDRI_URL_STORAGE_KEY);
		if (saved && /^https?:\/\//i.test(saved)) {
			if (dchatHdriUrl) dchatHdriUrl.value = saved;
			applyHdriFromUrl(saved, { persist: true });
		}
	} catch { /* ignore */ }
}

initHdriControls();
initGsVersionPicker();

if (dchatCodeEditor && dchatCodeHighlight) {
	codeHighlightApi = mountCodeHighlight(dchatCodeEditor, dchatCodeHighlight);
}

// Environment tab: the "Select Color" bar (native color input overlaid
// on the active-color preview). AR / VR / Exit VR are in the top bar, not here.
dchatColorPicker.addEventListener('input', () => {
	setBackgroundHex(dchatColorPicker.value);
	noteEnvironmentChanged();
});
dchatResetCameraBtn.addEventListener('click', resetCameraView);
// Same confirm and clear as before (scenes:clear → clearSceneContent). The
// button lives in the window top bar, next to Refocus and Re-run.
document.getElementById('dchat-clear-scene-btn')?.addEventListener('click', () => handleMenuAction('scenes:clear'));

// Scenes / Community tabs: shared button specs (SCENES_BUTTONS,
// COMMUNITY_BUTTONS) mounted once as HTML buttons - their content never
// changes. HTML (not SVG) lets the long Scenes labels wrap on a phone, and
// htmlInCanvas / vrWindows still paints the same DOM into the VR menu.
mountHtmlActionButtons(dchatScenesButtonsMount, SCENES_BUTTONS);
renderCommunityDesktopButtons();
if (dchatThemesButtonsMount) {
	mountButtonsToDOM(dchatThemesButtonsMount, THEME_BUTTONS, { width: 384, height: phoneMenuButtonHeight(44, 384), gap: 8, perRow: 3, fontSize: 11 }, handleMenuAction);
}

function xrSessionActive() {
	return !!(renderer && renderer.xr && renderer.xr.isPresenting);
}

// One place for VR window visibility so collapsing the UI, display-only shares
// and the keyboard cannot disagree. In a headset the menu is #desktop-chat painted
// into the world (vrWindows.js); outside XR it is the on-screen window.
function applyXrPanelVisibility(immersive = xrSessionActive()) {
	const show = immersive && !uiCollapsed && !displayOnlyMode;
	if (vrMainWindow) vrMainWindow.setVisible(show);
	if (vrKeyboardWindow) vrKeyboardWindow.setVisible(show && vrKeyboardOpen && !vrSystemKeyboard);
	if (vrHudWindow) vrHudWindow.setVisible(immersive && !displayOnlyMode);
	if (!immersive && vrKeyboardOpen) closeVrKeyboard({ apply: false });
	syncVrMenuLight();

	if (desktopChat) {
		const hideDom = displayOnlyMode || (immersive ? !show : uiCollapsed);
		desktopChat.classList.toggle('hidden', hideDom);
	}
	// The slim dom-overlay bar is never used: the menu window has the chat field.
	if (chatOverlayBar) chatOverlayBar.classList.remove('visible');
}

function setImmersiveUiMode(immersive) {
	// The head-locked hud (Hide/Show-UI window) only makes sense with a headset;
	// the desktop equivalent is the #ui-toggle Show UI button after minimize.
	hud.visible = immersive && !displayOnlyMode;
	// Mouse orbit/pan/zoom only makes sense windowed — the headset pose drives
	// the camera during an XR session.
	refreshCameraControls();
	if (immersive) cameraControls.unlock();
	document.body.classList.toggle('gs-xr-presenting', !!immersive);
	applyXrPanelVisibility(immersive);
}

// ============================================================================
// Window Resize
// ============================================================================
// The canvas must always fill the visible page: pinch-zoom, browser zoom,
// orientation, window resize, iOS Safari toolbar show/hide, and
// devicePixelRatio changes. Size comes from the live layout (canvas client
// box, visualViewport, innerWidth/innerHeight) rather than cached values.
// Skip while WebXR is presenting — three.js owns the buffer then.
// Desktop stays at 2. A phone (often 3x) is capped at 1.5 so the framebuffer
// is about half the pixels of the previous cap without looking soft.
const MAX_PIXEL_RATIO = 2;
const MAX_PIXEL_RATIO_TOUCH = 1.5;
var _rendererSize = { w: window.innerWidth, h: window.innerHeight };
var _rendererResizeRaf = 0;

function rendererPixelRatio() {
	const cap = window.matchMedia('(pointer: coarse)').matches ? MAX_PIXEL_RATIO_TOUCH : MAX_PIXEL_RATIO;
	return Math.min(window.devicePixelRatio || 1, cap);
}

function visibleViewportSize() {
	const vv = window.visualViewport;
	const iw = window.innerWidth || 0;
	const ih = window.innerHeight || 0;
	const vw = vv && vv.width > 0 ? vv.width : 0;
	const vh = vv && vv.height > 0 ? vv.height : 0;
	// Pinch-zoom out can make the visual viewport larger than the layout one.
	return {
		w: Math.max(1, Math.round(Math.max(iw, vw))),
		h: Math.max(1, Math.round(Math.max(ih, vh)))
	};
}

function levelWindowCamera() {
	if (renderer.xr.isPresenting || mobileXRMode || sceneEnv.dim === '2.5d') return;
	try { cameraControls.level(); } catch { /* controls not ready during startup */ }
}

function applyRendererSize() {
	_rendererResizeRaf = 0;
	if (renderer.xr.isPresenting || _webglParked) return;
	const canvas = renderer.domElement;
	const vis = visibleViewportSize();
	// If CSS has not filled the visible page (older browsers, leftover inline
	// sizes), force the CSS box to the visible viewport.
	if (canvas.clientWidth + 1 < vis.w || canvas.clientHeight + 1 < vis.h) {
		canvas.style.width = vis.w + 'px';
		canvas.style.height = vis.h + 'px';
	}
	const w = Math.max(vis.w, Math.round(canvas.clientWidth || vis.w));
	const h = Math.max(vis.h, Math.round(canvas.clientHeight || vis.h));
	// While the phone keyboard is up (Android shrinks the window), keep the
	// canvas at its full size: it sits behind the panel, and resizing it on
	// every keyboard animation frame just thrashes WebGL.
	if (isKeyboardLayoutActive() && w === _rendererSize.w) {
		levelWindowCamera();
		return;
	}
	const px = rendererPixelRatio();
	if (w === _rendererSize.w && h === _rendererSize.h && canvas.width) {
		if (Math.round(w * px) === canvas.width && Math.round(h * px) === canvas.height) {
			levelWindowCamera();
			return;
		}
	}
	_rendererSize = { w, h };
	camera.aspect = w / h;
	camera.updateProjectionMatrix();
	if (renderer.getPixelRatio() !== px) renderer.setPixelRatio(px);
	renderer.setSize(w, h, false);
	// Phone rotation and Safari chrome changes must not leave a rolled view.
	levelWindowCamera();
}

function scheduleRendererResize() {
	if (_rendererResizeRaf) return;
	_rendererResizeRaf = requestAnimationFrame(applyRendererSize);
}

function onWindowResize() {
	scheduleRendererResize();
}

window.addEventListener('resize', onWindowResize);
window.addEventListener('orientationchange', () => {
	scheduleRendererResize();
	// iOS often fires this before the new layout size is available.
	setTimeout(scheduleRendererResize, 200);
	setTimeout(scheduleRendererResize, 500);
});
if (window.visualViewport) {
	window.visualViewport.addEventListener('resize', scheduleRendererResize);
}
if (typeof ResizeObserver === 'function') {
	const ro = new ResizeObserver(() => scheduleRendererResize());
	ro.observe(document.documentElement);
	if (appElement) ro.observe(appElement);
}
(function watchDevicePixelRatio() {
	let mql;
	const onChange = () => {
		scheduleRendererResize();
		attach();
	};
	const attach = () => {
		if (mql) {
			if (mql.removeEventListener) mql.removeEventListener('change', onChange);
			else if (mql.removeListener) mql.removeListener(onChange);
		}
		try { mql = window.matchMedia(`(resolution: ${window.devicePixelRatio}dppx)`); }
		catch { mql = null; return; }
		if (!mql) return;
		if (mql.addEventListener) mql.addEventListener('change', onChange);
		else if (mql.addListener) mql.addListener(onChange);
	};
	attach();
})();
applyRendererSize();

renderer.xr.addEventListener('sessionstart', () => {
	// XR replaces the window rAF. Put the full-rate loop back first if the
	// phone had parked it while the page was idle.
	gsRequestFrames(60 * 60 * 1000);
	// Apply the saved foveation choice on the live XR layer (a browser may
	// reset the layer to its default when the session starts).
	applyFoveation();
	// 'local-floor' reference space: origin at the real floor, eye level
	// is around y=1.6, so the menu sits just below eye level for comfort.
	vrHtmlPanels.setPresenting(true);
	layoutVrWindows();
	resetPanelAnchor();
	if (windowAnchorMode === 'follow') _anchorSnapNext = true; // start right in front of you
	setImmersiveUiMode(true);

	// immersive-ar starts on the room (passthrough); immersive-vr on the
	// colour skybox. "VR (color)" in the Environment tab covers the room in AR.
	isVRMode = xrSessionMode !== 'immersive-ar';
	document.body.classList.toggle('gs-xr-ar', xrSessionMode === 'immersive-ar');
	applyEnvironmentMode();
	renderDomEnv();
	renderXrModeToggle();
	// Flat 2D has no headset page. Entering VR shows the same canvas on a
	// panel at eye level; the game state stays.
	if (sceneEnv.dim === '2d' && scene2dView !== 'window') setScene2dView('window', { auto: true });
	else if (sceneEnv.dim === '2d' && scene2dSurface) placeScene2dPanel(scene2dSurface);
	startupSupportHandle?.close('vr');
	if (sceneEnv.dim === '2.5d') {
		if (scene2dLive) place25dBoardDiorama();
		else place25dDiorama();
	}
	requestAnimationFrame(() => {
		if (sceneEnv.dim === '2d' && scene2dView === 'window' && scene2dSurface) placeScene2dPanel(scene2dSurface);
	});
	// An open camera preview switches to the headset (passthrough) camera.
	photoCapture?.restartForMode();
});

renderer.xr.addEventListener('sessionend', () => {
	vrHtmlPanels.setPresenting(false);
	endVrGizmoGrab();
	resetPanelAnchor();
	xrSessionMode = null;
	document.body.classList.remove('gs-xr-ar');
	isVRMode = true;
	applyEnvironmentMode();
	renderDomEnv();
	renderXrModeToggle();
	setImmersiveUiMode(false);
	if (xrKbHost?.isConnected) xrKbHost.remove();
	xrKbHost = xrKbInput = xrKbArea = xrKbProxy = null;
	resetCameraView(); // back to the default desktop view (not the headset pose)
	photoCapture?.restartForMode();
	scheduleRendererResize();
});

// ============================================================================
// Window anchoring — Fixed (in the world) or Follow head (lazy, yaw-only)
// ============================================================================
// The world VR windows (menu and keyboard) are children of panelAnchor,
// positioned by layoutVrWindows() in its local space. In
// Fixed mode the anchor is the identity, so nothing changes. In Follow mode
// the anchor glides to the head's position and heading, but only once the
// windows drift out of a comfort zone (turned away > 50 degrees, walked > 0.4 m
// or head height changed > 0.3 m), then eases in and stops. Yaw only, so the
// windows stay upright. Per frame it is a handful of vector ops and no
// allocations; raycasts use the updated matrices, so buttons keep working
// while the windows move.
const WINDOW_ANCHOR_STORAGE_KEY = 'gs.windowAnchor';
const WINDOW_ANCHOR_MODES = ['fixed', 'follow'];
const FOLLOW_EYE_HEIGHT = 1.6;               // panel layout assumes eyes at 1.6 m (panels at 1.4 m)
const FOLLOW_YAW_START = THREE.MathUtils.degToRad(50);
const FOLLOW_YAW_STOP = THREE.MathUtils.degToRad(1);
const FOLLOW_DIST_START = 0.4;
const FOLLOW_HEIGHT_START = 0.3;
const FOLLOW_STOP_DIST = 0.02;
const FOLLOW_RATE = 4;                       // 1/s exponential ease
let windowAnchorMode = 'fixed';
let _anchorFollowing = false;
let _anchorSnapNext = false;
let _anchorYaw = 0;
const panelAnchor = new THREE.Group();
panelAnchor.name = 'gsPanelAnchor';
scene.add(panelAnchor);
const _anchorHeadPos = new THREE.Vector3();
const _anchorHeadDir = new THREE.Vector3();

function resetPanelAnchor() {
	panelAnchor.position.set(0, 0, 0);
	panelAnchor.rotation.set(0, 0, 0);
	_anchorYaw = 0;
	_anchorFollowing = false;
	panelAnchor.updateMatrixWorld(true);
}

function wrapAngle(a) {
	while (a > Math.PI) a -= Math.PI * 2;
	while (a < -Math.PI) a += Math.PI * 2;
	return a;
}

// Called once per XR frame before the panel billboarding and raycasts.
function updatePanelAnchor(dt, xrCamera) {
	if (windowAnchorMode !== 'follow') return;
	// Don't slide a window out from under an active trigger drag.
	if (vrWindows && vrWindows.anyDragging()) return;
	if (vrHtmlPanels.anyGrabbed()) return;
	xrCamera.getWorldPosition(_anchorHeadPos);
	xrCamera.getWorldDirection(_anchorHeadDir);
	const horiz = Math.hypot(_anchorHeadDir.x, _anchorHeadDir.z);
	// Looking straight up/down: heading is undefined, keep the current one.
	const headYaw = horiz > 0.2 ? Math.atan2(-_anchorHeadDir.x, -_anchorHeadDir.z) : _anchorYaw;
	const tx = _anchorHeadPos.x;
	const ty = _anchorHeadPos.y - FOLLOW_EYE_HEIGHT;
	const tz = _anchorHeadPos.z;
	const p = panelAnchor.position;
	const dYaw = wrapAngle(headYaw - _anchorYaw);
	const dist = Math.hypot(tx - p.x, tz - p.z);
	const dy = ty - p.y;
	if (_anchorSnapNext) {
		_anchorSnapNext = false;
		p.set(tx, ty, tz);
		_anchorYaw = headYaw;
		_anchorFollowing = false;
	} else {
		if (!_anchorFollowing && (Math.abs(dYaw) > FOLLOW_YAW_START || dist > FOLLOW_DIST_START || Math.abs(dy) > FOLLOW_HEIGHT_START)) {
			_anchorFollowing = true;
		}
		if (!_anchorFollowing) return;
		const k = 1 - Math.exp(-FOLLOW_RATE * Math.max(dt, 1 / 120));
		p.x += (tx - p.x) * k;
		p.y += dy * k;
		p.z += (tz - p.z) * k;
		_anchorYaw = wrapAngle(_anchorYaw + dYaw * k);
		if (Math.abs(dYaw) < FOLLOW_YAW_STOP && dist < FOLLOW_STOP_DIST && Math.abs(dy) < FOLLOW_STOP_DIST) {
			_anchorFollowing = false;
		}
	}
	panelAnchor.rotation.set(0, _anchorYaw, 0);
	panelAnchor.updateMatrixWorld(true);
}

function renderWindowAnchorUi() {
	document.querySelectorAll('#dchat-window-anchor [data-window-anchor]').forEach((btn) => {
		const on = btn.dataset.windowAnchor === windowAnchorMode;
		btn.classList.toggle('active', on);
		btn.setAttribute('aria-checked', on ? 'true' : 'false');
	});
}

function setWindowAnchorMode(mode, { persist = true } = {}) {
	if (!WINDOW_ANCHOR_MODES.includes(mode)) mode = 'fixed';
	windowAnchorMode = mode;
	if (mode === 'fixed') {
		resetPanelAnchor();
	} else if (xrSessionActive()) {
		// Glide in from wherever the windows are now.
		_anchorFollowing = true;
	}
	if (persist) {
		try { localStorage.setItem(WINDOW_ANCHOR_STORAGE_KEY, mode); } catch { /* storage blocked */ }
	}
	renderWindowAnchorUi();
	renderDomEnv();
	updateStatus(mode === 'follow' ? 'Windows follow your head' : 'Windows fixed in place', '');
}

document.querySelectorAll('#dchat-window-anchor [data-window-anchor]').forEach((btn) => {
	btn.addEventListener('click', () => setWindowAnchorMode(btn.dataset.windowAnchor));
});

// ============================================================================
// VR windows: menu, keyboard, Hide/Show UI (all painted by htmlInCanvas.js)
// ============================================================================
const VR_MENU_Y = 1.4;          // menu centre height (local-floor; eyes ~1.6 m)
const VR_HUD_DISTANCE = 0.85;   // head-locked Hide/Show UI button
const vrKeyboardEl = document.getElementById('gs-vr-keyboard');
const vrHudEl = document.getElementById('gs-vr-hud');
const vrHudToggle = document.getElementById('gs-vr-hud-toggle');

function kbEscape(text) {
	return String(text).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', '\'': '&#39;' }[c]));
}

function vrFieldLabel(field) {
	if (!field) return '';
	const aria = field.getAttribute('aria-label');
	if (aria) return aria;
	if (field.placeholder) return field.placeholder;
	if (field.id && field.labels && field.labels[0]) return field.labels[0].textContent.trim();
	return 'text field';
}

// Rebuild the keyboard's buttons (letters/symbols layer, shift state, and
// "Send" vs "Enter" for the field being typed into).
function renderVrKeyboard() {
	if (!vrKeyboardEl) return;
	const rows = keyboardSymbols ? KB_ROWS_SYMBOLS : KB_ROWS_LETTERS;
	const multiline = vrKeyboardTarget instanceof HTMLTextAreaElement && vrKeyboardTarget !== desktopChatInput && vrKeyboardTarget !== dchatThemeChatInput;
	const parts = [
		`<div class="gs-vr-kb-head"><span>Typing in: ${kbEscape(vrFieldLabel(vrKeyboardTarget))}</span>` +
		'<button type="button" class="gs-vr-key gs-vr-key-action gs-vr-kb-done" data-kb-action="done">Done</button></div>'
	];
	for (const row of rows) {
		parts.push('<div class="gs-vr-kb-row">');
		for (const raw of row) {
			const k = normalizeKey(raw);
			let label = k.label;
			if (k.action === 'char' && keyboardShift && /^[a-z]$/.test(k.value)) label = k.value.toUpperCase();
			if (k.action === 'enter') label = multiline ? 'Enter' : 'Send';
			const cls = ['gs-vr-key'];
			if (k.action !== 'char') cls.push('gs-vr-key-action');
			if (k.action === 'enter') cls.push('gs-vr-key-enter');
			if (k.action === 'shift' && keyboardShift) cls.push('active');
			parts.push(`<button type="button" class="${cls.join(' ')}" style="flex-grow:${k.w}" data-kb-action="${k.action}" data-kb-value="${kbEscape(k.value)}">${kbEscape(label)}</button>`);
		}
		parts.push('</div>');
	}
	vrKeyboardEl.innerHTML = parts.join('');
}

let xrKbHost = null;
let xrKbInput = null;
let xrKbArea = null;
let xrKbProxy = null;
let xrKbSyncing = false;
let xrKbTargetInput = null;

function xrSystemKeyboardAvailable() {
	if (!xrSessionActive()) return false;
	try {
		const session = renderer.xr.getSession();
		if (session && session.isSystemKeyboardSupported === false) return false;
	} catch { /* session missing */ }
	return true;
}

function ensureXrKeyboardProxy() {
	if (xrKbHost) return xrKbHost;
	xrKbHost = document.createElement('div');
	xrKbHost.id = 'gs-xr-kb-proxy';
	xrKbInput = document.createElement('input');
	xrKbInput.type = 'text';
	xrKbInput.autocomplete = 'off';
	xrKbInput.autocapitalize = 'off';
	xrKbInput.spellcheck = false;
	xrKbInput.setAttribute('aria-label', 'VR text input');
	xrKbArea = document.createElement('textarea');
	xrKbArea.autocomplete = 'off';
	xrKbArea.autocapitalize = 'off';
	xrKbArea.spellcheck = false;
	xrKbArea.rows = 1;
	xrKbArea.setAttribute('aria-label', 'VR text input');
	xrKbHost.append(xrKbInput, xrKbArea);
	document.body.appendChild(xrKbHost);
	for (const el of [xrKbInput, xrKbArea]) {
		el.addEventListener('input', onXrKeyboardProxyInput);
		el.addEventListener('keydown', onXrKeyboardProxyKeydown);
		el.addEventListener('blur', onXrKeyboardProxyBlur);
	}
	return xrKbHost;
}

function xrKeyboardProxyFor(field) {
	ensureXrKeyboardProxy();
	return field instanceof HTMLTextAreaElement ? xrKbArea : xrKbInput;
}

function syncXrKeyboardTargetFromProxy() {
	const target = vrKeyboardTarget;
	const proxy = xrKbProxy;
	if (!target || !proxy || !target.isConnected) return;
	if (target.value === proxy.value) {
		try { target.setSelectionRange(proxy.selectionStart, proxy.selectionEnd); } catch { /* type=number etc. */ }
		return;
	}
	xrKbSyncing = true;
	target.value = proxy.value;
	try { target.setSelectionRange(proxy.selectionStart ?? proxy.value.length, proxy.selectionEnd ?? proxy.value.length); } catch { /* type=number etc. */ }
	target.dispatchEvent(new Event('input', { bubbles: true }));
	xrKbSyncing = false;
}

function syncXrKeyboardProxyFromTarget() {
	const target = vrKeyboardTarget;
	const proxy = xrKbProxy;
	if (!target || !proxy || xrKbSyncing) return;
	if (proxy.value !== target.value) proxy.value = target.value;
	try { proxy.setSelectionRange(target.selectionStart ?? target.value.length, target.selectionEnd ?? target.value.length); } catch { /* ignore */ }
}

function onXrKeyboardTargetInput() {
	if (!vrSystemKeyboard || xrKbSyncing) return;
	syncXrKeyboardProxyFromTarget();
}

function bindXrKeyboardTarget(field) {
	if (xrKbTargetInput === field) return;
	if (xrKbTargetInput) xrKbTargetInput.removeEventListener('input', onXrKeyboardTargetInput);
	xrKbTargetInput = field || null;
	if (xrKbTargetInput) xrKbTargetInput.addEventListener('input', onXrKeyboardTargetInput);
}

function prepareXrKeyboardProxy(field) {
	const proxy = xrKeyboardProxyFor(field);
	xrKbProxy = proxy;
	xrKbInput.hidden = proxy !== xrKbInput;
	xrKbArea.hidden = proxy !== xrKbArea;
	if (proxy instanceof HTMLInputElement) {
		const type = field instanceof HTMLInputElement ? field.type : 'text';
		proxy.type = ['text', 'search', 'url', 'tel', 'email', 'password', 'number'].includes(type) ? type : 'text';
		proxy.inputMode = field.inputMode || '';
	}
	if (field.maxLength > 0) proxy.maxLength = field.maxLength;
	else proxy.removeAttribute('maxlength');
	proxy.placeholder = field.placeholder || '';
	proxy.readOnly = false;
	proxy.disabled = false;
	proxy.removeAttribute('readonly');
	proxy.setAttribute('aria-label', vrFieldLabel(field) || 'VR text input');
	proxy.value = field.value;
	try { proxy.setSelectionRange(field.selectionStart ?? field.value.length, field.selectionEnd ?? field.value.length); } catch { /* ignore */ }
	return proxy;
}

function focusXrKeyboardProxy(proxy) {
	if (!proxy) return;
	try { proxy.focus({ preventScroll: true }); } catch { try { proxy.focus(); } catch { /* ignore */ } }
}

function onXrKeyboardProxyInput() {
	if (!vrSystemKeyboard) return;
	syncXrKeyboardTargetFromProxy();
}

function onXrKeyboardProxyKeydown(e) {
	if (!vrSystemKeyboard) return;
	const target = vrKeyboardTarget;
	if (!target || !target.isConnected) { closeVrKeyboard(); return; }
	if (e.key !== 'Enter' || e.isComposing || e.keyCode === 229) return;
	const chat = target === desktopChatInput || target === dchatThemeChatInput;
	if (chat) {
		if (!chatEnterSends(e)) return;
		e.preventDefault();
		syncXrKeyboardTargetFromProxy();
		sendActiveChatField();
		syncXrKeyboardProxyFromTarget();
		return;
	}
	if (target instanceof HTMLTextAreaElement) return;
	e.preventDefault();
	syncXrKeyboardTargetFromProxy();
	target.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
}

function onXrKeyboardProxyBlur() {
	if (!vrSystemKeyboard) return;
	setTimeout(() => {
		if (!vrSystemKeyboard) return;
		if (document.activeElement === xrKbInput || document.activeElement === xrKbArea) return;
		closeVrKeyboard();
	}, 0);
}

function openVrSystemKeyboard(field) {
	if (vrKeyboardTarget && vrKeyboardTarget !== field) vrKeyboardTarget.classList.remove('gs-vr-typing');
	vrKeyboardTarget = field;
	field.classList.add('gs-vr-typing');
	vrSystemKeyboard = true;
	vrKeyboardOpen = true;
	bindXrKeyboardTarget(field);
	let proxy = null;
	try { proxy = prepareXrKeyboardProxy(field); } catch (err) {
		console.warn('[GS] system keyboard proxy failed', err);
		return;
	}
	// Focus in the same turn as the trigger release so Quest Browser can
	// open the headset system keyboard. Layout after that must not steal it.
	focusXrKeyboardProxy(proxy);
	applyXrPanelVisibility();
	layoutVrWindows();
	if (document.activeElement !== proxy) focusXrKeyboardProxy(proxy);
}

// A text field in a VR window was pointed at: always summon the headset
// system keyboard. The in-scene QWERTY is never opened from this path.
function openVrKeyboard(field) {
	if (!field || !xrSessionActive()) return;
	openVrSystemKeyboard(field);
}

function closeVrKeyboard({ apply = true } = {}) {
	if (vrKeyboardTarget) vrKeyboardTarget.classList.remove('gs-vr-typing');
	bindXrKeyboardTarget(null);
	if (xrKbProxy && document.activeElement === xrKbProxy) {
		try { xrKbProxy.blur(); } catch { /* ignore */ }
	}
	xrKbProxy = null;
	vrKeyboardTarget = null;
	vrKeyboardOpen = false;
	vrSystemKeyboard = false;
	if (apply) applyXrPanelVisibility();
}

function onVrKeyboardKey(action, value) {
	if (action === 'done') { closeVrKeyboard(); return; }
	const target = vrKeyboardTarget;
	if (!target || !target.isConnected) { closeVrKeyboard(); return; }
	if (action === 'enter' && (target === desktopChatInput || target === dchatThemeChatInput)) {
		sendActiveChatField();
		syncXrKeyboardProxyFromTarget();
		return;
	}
	dispatchKeyToDomField(target, { action, value });
}

if (vrKeyboardEl) {
	vrKeyboardEl.addEventListener('click', (e) => {
		const key = e.target.closest('[data-kb-action]');
		if (!key) return;
		onVrKeyboardKey(key.dataset.kbAction, key.dataset.kbValue);
	});
}
if (vrHudToggle) vrHudToggle.addEventListener('click', () => toggleUi());

// After any click in the menu: drop the keyboard if the field it was typing
// into went away (tab switch, dialog closed).
function onVrWindowActivate(win, el, field) {
	if (!vrKeyboardOpen || win !== vrMainWindow || isHtmlTextField(field)) return;
	const t = vrKeyboardTarget;
	if (!t || !t.isConnected || t.getClientRects().length === 0) closeVrKeyboard();
}

// Menu centred at VR_MENU_Y, keyboard right under it, HUD at the top right
// of the view. Every window uses the same CSS px -> metre scale.
function placeVrMenuLight() {
	if (!vrMainWindow) return;
	const m = vrMainWindow.mesh.position;
	vrMenuLight.position.set(m.x, m.y + vrMainWindow.heightM / 2 + VR_MENU_LIGHT_ABOVE, m.z + VR_MENU_LIGHT_FORWARD);
}
function syncVrMenuLight() {
	const inXr = !!(renderer && renderer.xr && renderer.xr.isPresenting);
	if (!inXr || displayOnlyMode) { if (vrMenuLight.parent) vrMenuLight.parent.remove(vrMenuLight); return; }
	if (vrMenuLight.parent !== panelAnchor) panelAnchor.add(vrMenuLight);
	placeVrMenuLight();
	vrMenuLight.intensity = vrMainWindow && vrMainWindow.mesh.visible ? VR_MENU_LIGHT_INTENSITY : 0;
}
window.gsMenuLight = vrMenuLight; // tests / debugging

function placeVrWindow(win, x, y, z) {
	if (!win || win.userPlaced || vrHtmlPanels.isGrabbed(win.mesh)) return;
	win.mesh.position.set(x, y, z);
}

function layoutVrWindows() {
	if (!vrWindows) return;
	const z = -VR_WINDOW_DISTANCE;
	placeVrWindow(vrMainWindow, 0, VR_MENU_Y, z);
	const kbTop = VR_MENU_Y - vrMainWindow.heightM / 2 - VR_KEYBOARD_GAP;
	placeVrWindow(vrKeyboardWindow, 0, kbTop - vrKeyboardWindow.heightM / 2, z);
	placeVrWindow(vrHudWindow, 0.36 - vrHudWindow.widthM / 2, 0.2, -VR_HUD_DISTANCE);
}

// Chat, keyboard, Hide/Show UI, and dialogs use the same grab as scene panels.
function bindBuiltInVrPanel(win) {
	vrHtmlPanels.bind(win.mesh, {
		manageVisibility: false,
		faceUser: false,
		canGrab: () => {
			const modal = vrDialogWindow && vrDialogWindow.mesh.visible;
			return !(modal && win !== vrDialogWindow && win !== vrKeyboardWindow);
		},
		onRelease: ({ quick, uv, moved }) => {
			if (quick) win.click(uv);
			else if (moved >= VR_PANEL_CLICK_MOVE) win.userPlaced = true;
		}
	});
}

function initVrWindows() {
	vrWindows = createVrWindowManager({
		THREE,
		paint: paintElementToCanvas,
		onTextFieldFocus: (field) => openVrKeyboard(field),
		onActivate: onVrWindowActivate
	});
	setHtmlTextFieldFocusHandler((field) => openVrKeyboard(field));
	// Window chrome that only makes sense with a mouse is not clickable in VR.
	const blockDesktopChrome = (el) => !!el.closest('#desktop-chat-minimize, .dchat-resize');
	vrMainWindow = vrWindows.createWindow({ name: 'menu', source: desktopChat, parent: panelAnchor, blocked: blockDesktopChrome });
	vrKeyboardWindow = vrWindows.createWindow({ name: 'keyboard', source: vrKeyboardEl, parent: panelAnchor });
	vrHudWindow = vrWindows.createWindow({ name: 'hud', source: vrHudEl, parent: hud, distance: VR_HUD_DISTANCE });
	for (const w of vrWindows.windows) {
		w.onResize = layoutVrWindows;
		// Same menu layer / draw order as the rest of the XR UI (always on top).
		registerMenuRoot(w.mesh);
		bindBuiltInVrPanel(w);
	}
	renderVrKeyboard();
	layoutVrWindows();
	// Test / debug hook (read-only use in test-harness/vr-windows).
	window.__gsVrWindows = vrWindows;
	window.__gsXrTextInput = {
		system: () => vrSystemKeyboard,
		open: () => vrKeyboardOpen,
		target: () => vrKeyboardTarget,
		proxy: () => xrKbProxy,
		available: () => xrSystemKeyboardAvailable()
	};
}


// ============================================================================
// In-app dialogs (gsDialog.js) in VR
// ============================================================================
// gsAlert / gsConfirm / gsPrompt show an HTML modal on the page. While an XR
// session is presenting, the same card is a VR window placed in front of the
// user's head (yaw only, re-placed each time a dialog opens) and is modal:
// visibleVrWindowMeshes() hands the controller rays only the dialog and the
// keyboard. A prompt's text field opens the VR keyboard right under the card.
let _vrDialogPlaceNext = false;
const VR_DIALOG_DISTANCE = 1.2;
const VR_DIALOG_DROP = 0.12;      // card centre this far below eye level
const VR_DIALOG_KB_GAP = 0.03;
const vrDialogAnchor = new THREE.Group();
vrDialogAnchor.name = 'gsDialogAnchor';
scene.add(vrDialogAnchor);
const _dlgHead = new THREE.Vector3();
const _dlgDir = new THREE.Vector3();
const _kbHold = new THREE.Vector3();

function placeVrDialog() {
	const cam = renderer.xr.getCamera();
	cam.getWorldPosition(_dlgHead);
	cam.getWorldDirection(_dlgDir);
	_dlgDir.y = 0;
	if (_dlgDir.lengthSq() < 1e-4) _dlgDir.set(0, 0, -1);
	_dlgDir.normalize();
	vrDialogAnchor.position.set(_dlgHead.x + _dlgDir.x * VR_DIALOG_DISTANCE, _dlgHead.y - VR_DIALOG_DROP, _dlgHead.z + _dlgDir.z * VR_DIALOG_DISTANCE);
	vrDialogAnchor.rotation.set(0, Math.atan2(-_dlgDir.x, -_dlgDir.z), 0);
	vrDialogAnchor.updateMatrixWorld(true);
}

function vrDialogTyping() {
	return !!(vrDialogWindow && vrDialogWindow.visible && vrKeyboardOpen && !vrSystemKeyboard && vrKeyboardTarget && vrDialogWindow.source.contains(vrKeyboardTarget));
}

// Keyboard under the dialog while typing into it, back under the menu after.
// A window the user has dragged keeps its world position across that reparent.
function layoutVrDialogKeyboard() {
	if (!vrKeyboardWindow) return;
	const kb = vrKeyboardWindow.mesh;
	const held = vrKeyboardWindow.userPlaced || vrHtmlPanels.isGrabbed(kb);
	if (vrDialogTyping()) {
		if (kb.parent !== vrDialogAnchor) {
			if (held) kb.getWorldPosition(_kbHold);
			vrDialogAnchor.add(kb);
			if (held) {
				vrDialogAnchor.worldToLocal(_kbHold);
				kb.position.copy(_kbHold);
			}
		}
		vrKeyboardWindow.setVisible(true);
		if (!held) kb.position.set(0, -vrDialogWindow.heightM / 2 - VR_DIALOG_KB_GAP - vrKeyboardWindow.heightM / 2, 0.02);
	} else if (kb.parent === vrDialogAnchor) {
		if (held) kb.getWorldPosition(_kbHold);
		panelAnchor.add(kb);
		if (held) {
			panelAnchor.worldToLocal(_kbHold);
			kb.position.copy(_kbHold);
		} else layoutVrWindows();
	}
}

// Per XR frame (from the render loop): place a newly shown dialog, face the
// camera, keep the keyboard with it.
function tickVrDialog(cameraWorldPos) {
	if (!vrDialogWindow || !vrDialogWindow.visible) {
		if (vrKeyboardWindow && vrKeyboardWindow.mesh.parent === vrDialogAnchor) layoutVrDialogKeyboard();
		return;
	}
	if (_vrDialogPlaceNext) { _vrDialogPlaceNext = false; placeVrDialog(); }
	faceMeshYawOnly(vrDialogWindow.mesh, cameraWorldPos);
	layoutVrDialogKeyboard();
}

function initVrDialogWindow() {
	if (!vrWindows) return;
	vrDialogWindow = vrWindows.createWindow({ name: 'dialog', source: dialogCard(), parent: vrDialogAnchor, distance: VR_DIALOG_DISTANCE });
	registerMenuRoot(vrDialogWindow.mesh);
	bindBuiltInVrPanel(vrDialogWindow);
	// Each question has its own height, so this window's canvas changes size.
	// three.js allocates a texture's GPU storage once (texStorage2D) and does not
	// notice a resized canvas, which would leave the previous question showing;
	// dispose so the next upload allocates at the new size.
	const paintDialog = vrDialogWindow.tick;
	vrDialogWindow.tick = (...args) => {
		const { canvas, texture } = vrDialogWindow;
		const w = canvas.width, h = canvas.height;
		const painted = paintDialog(...args);
		if (canvas.width !== w || canvas.height !== h) texture.dispose();
		return painted;
	};
	configureDialogs({
		isImmersive: () => xrSessionActive(),
		onShow: (card, d) => {
			vrDialogWindow.setSource(card);
			vrDialogWindow.userPlaced = false;
			if (!vrHtmlPanels.isGrabbed(vrDialogWindow.mesh)) vrDialogWindow.mesh.position.set(0, 0, 0);
			_vrDialogPlaceNext = true;
			if (xrSessionActive()) placeVrDialog();
			vrDialogWindow.setVisible(true);
			if (d && d.input) openVrKeyboard(d.input);
			layoutVrDialogKeyboard();
		},
		onHide: (card) => {
			if (vrKeyboardTarget && card.contains(vrKeyboardTarget)) closeVrKeyboard();
			vrDialogWindow.setVisible(false);
			for (let i = 0; i < 2; i++) vrDialogWindow.setHover(i, null);
			layoutVrDialogKeyboard();
		}
	});
	// Community → Upload Current Scene: the publish card (scene name field,
	// creation-context choice) is shown in the same modal VR window; pointing
	// at the name field opens the VR keyboard, whose Send key publishes.
	GSContext.configurePublishDialog({
		isImmersive: () => xrSessionActive(),
		getAllowExport: () => uploadAllowExport,
		setAllowExport: (v) => setUploadAllowExport(v),
		onShow: (card, d) => {
			if (!card) return;
			vrDialogWindow.setSource(card);
			vrDialogWindow.userPlaced = false;
			if (!vrHtmlPanels.isGrabbed(vrDialogWindow.mesh)) vrDialogWindow.mesh.position.set(0, 0, 0);
			_vrDialogPlaceNext = true;
			if (xrSessionActive()) placeVrDialog();
			vrDialogWindow.setVisible(true);
			if (d && d.input) openVrKeyboard(d.input);
			layoutVrDialogKeyboard();
		},
		onHide: (card) => {
			if (vrKeyboardTarget && card && card.contains(vrKeyboardTarget)) closeVrKeyboard();
			vrDialogWindow.setVisible(false);
			for (let i = 0; i < 2; i++) vrDialogWindow.setHover(i, null);
			vrDialogWindow.setSource(dialogCard());
			layoutVrDialogKeyboard();
		}
	});
	renderer.xr.addEventListener('sessionstart', refreshDialogMode);
	renderer.xr.addEventListener('sessionend', () => { closeXrSelect(); refreshDialogMode(); });
	renderer.xr.addEventListener('sessionstart', GSContext.refreshPublishDialogMode);
	renderer.xr.addEventListener('sessionend', GSContext.refreshPublishDialogMode);
}

// The page's own alert / confirm / prompt (AI-written scene code, p5 helpers,
// anything else) open these dialogs too; see installDialogGlobals.
installDialogGlobals(window);
window.gsModal = {
	open: openGsModal,
	close: closeGsModal,
	current: currentModal,
	configure: configureModals,
	refresh: refreshModalMode,
	ensureShell: ensureGsModalShell
};

function dispatchKeyToDomField(el, key) {
	const write = (text) => {
		const start = el.selectionStart == null ? el.value.length : el.selectionStart;
		const end = el.selectionEnd == null ? el.value.length : el.selectionEnd;
		el.value = el.value.slice(0, start) + text + el.value.slice(end);
		const pos = start + text.length;
		try { el.setSelectionRange(pos, pos); } catch { /* type=number etc. */ }
		el.dispatchEvent(new Event('input', { bubbles: true }));
	};
	switch (key.action) {
		case 'char': {
			let c = key.value;
			if (keyboardShift && /^[a-z]$/.test(c)) c = c.toUpperCase();
			write(c);
			if (keyboardShift) {
				keyboardShift = false;
				renderVrKeyboard();
			}
			break;
		}
		case 'space':
			write(' ');
			break;
		case 'backspace': {
			const start = el.selectionStart == null ? el.value.length : el.selectionStart;
			const end = el.selectionEnd == null ? el.value.length : el.selectionEnd;
			if (start === end && start > 0) {
				el.value = el.value.slice(0, start - 1) + el.value.slice(end);
				try { el.setSelectionRange(start - 1, start - 1); } catch { /* ignore */ }
			} else {
				el.value = el.value.slice(0, start) + el.value.slice(end);
				try { el.setSelectionRange(start, start); } catch { /* ignore */ }
			}
			el.dispatchEvent(new Event('input', { bubbles: true }));
			break;
		}
		case 'shift':
			keyboardShift = !keyboardShift;
			renderVrKeyboard();
			break;
		case 'symbols':
			keyboardSymbols = !keyboardSymbols;
			keyboardShift = false;
			renderVrKeyboard();
			break;
		case 'enter':
			// The chat inputs are textareas too, but their Enter is Send.
			if (el instanceof HTMLTextAreaElement && !el.classList.contains('gs-chat-textarea')) write('\n');
			else el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
			break;
	}
}

// ============================================================================
// Initialize and Animation Loop
// ============================================================================
migrateLayDownState();
// The menu and keyboard windows ride on panelAnchor (identity in Fixed mode).
initVrWindows();
initVrDialogWindow();
renderDomEnv();
renderDomSceneList();
{
	let savedAnchor = null;
	try { savedAnchor = localStorage.getItem(WINDOW_ANCHOR_STORAGE_KEY); } catch { /* storage blocked */ }
	windowAnchorMode = savedAnchor === 'follow' ? 'follow' : 'fixed';
	renderWindowAnchorUi();
}
// Start in windowed (non-XR) mode: the desktop chat window is the UI; the VR
// windows stay hidden until a VR session starts.
setImmersiveUiMode(false);
applyEnvironmentMode();

// Populate the community list (and auto-load /s/:id or /e/:id / ?scene= shares).
// Runs after setImmersiveUiMode so display-only can hide the desktop chrome cleanly.
// Theme restore is opt-in (Remember theme). With nothing saved, or a saved
// theme that is only the old first-load palette, apply DEFAULT_THEME — the
// same object Reset Default uses.
if (rememberTheme) {
	const cachedTheme = loadCachedTheme();
	applyTheme(cachedTheme || DEFAULT_THEME);
} else {
	applyTheme(DEFAULT_THEME);
	try { localStorage.removeItem(THEME_CACHE_KEY); } catch { /* ignore */ }
}


const sharedSceneBoot = bootSharedScene();
maybeShowStartupSupport();

// Support modal on a normal app open. Share links (/e/, /s/, ?scene=) and an
// already-running VR session skip it so the scene itself is what you see.
function youtubeEmbedSrc(url) {
	const raw = String(url || '').trim();
	if (!raw) return '';
	let id = '';
	try {
		const u = new URL(raw, 'https://www.youtube.com');
		const host = u.hostname.replace(/^www\./, '');
		if (host === 'youtu.be') id = u.pathname.split('/').filter(Boolean)[0] || '';
		else if (host === 'youtube.com' || host === 'm.youtube.com' || host === 'music.youtube.com' || host === 'youtube-nocookie.com') {
			if (u.pathname.startsWith('/embed/') || u.pathname.startsWith('/shorts/')) id = u.pathname.split('/')[2] || '';
			else id = u.searchParams.get('v') || '';
		}
	} catch { /* not a URL */ }
	if (!id) {
		const m = raw.match(/(?:v=|youtu\.be\/|embed\/|shorts\/)([\w-]{6,})/);
		id = m ? m[1] : '';
	}
	id = id.replace(/[^\w-]/g, '').slice(0, 20);
	return id ? `https://www.youtube.com/embed/${id}` : '';
}

function maybeShowStartupSupport() {
	try { localStorage.removeItem('gs.startupSupport.dismiss'); } catch { /* storage blocked */ }
	if (navigator.webdriver) return;
	if (parseShareRoute().sceneId) return;
	if (displayOnlyMode) return;
	if (renderer.xr?.isPresenting || mobileXRMode) return;
	if (!document.getElementById('gs-startup-support-style')) {
		const style = document.createElement('style');
		style.id = 'gs-startup-support-style';
		style.textContent = `
			#gs-startup-support .gs-modal-card { width: min(520px, 100%); }
			.gs-startup-lead { margin: 0; color: rgba(255,255,255,0.88); }
			.gs-startup-video-title { margin: 0; font-size: 1em; font-weight: 700; }
			.gs-startup-video { position: relative; width: 100%; aspect-ratio: 16 / 9; border-radius: 12px; overflow: hidden; background: #000; }
			.gs-startup-video iframe { position: absolute; inset: 0; width: 100%; height: 100%; border: 0; }
			.gs-startup-kofi {
				display: flex; align-items: center; justify-content: center;
				min-height: 44px; padding: 0 18px; border-radius: 10px; text-decoration: none;
				background: linear-gradient(135deg, #4f46e5, #6d28d9);
				border: 1px solid var(--dchat-accent-border, #818cf8);
				color: #fff; font: 600 15px/1 var(--dchat-font, -apple-system, BlinkMacSystemFont, sans-serif);
			}
			@media (max-width: 640px) {
				#gs-startup-support .gs-modal-card { padding: 16px; gap: 12px; }
			}
		`;
		document.head.appendChild(style);
	}
	const embed = youtubeEmbedSrc(STARTUP_YOUTUBE_URL);
	const body = document.createElement('div');
	body.style.display = 'flex';
	body.style.flexDirection = 'column';
	body.style.gap = '12px';
	const lead = document.createElement('p');
	lead.className = 'gs-startup-lead';
	lead.textContent = "GS is free. Here's an introduction to how to use it, and a way to support with a donation.";
	body.append(lead);
	if (embed) {
		const videoTitle = document.createElement('h3');
		videoTitle.className = 'gs-startup-video-title';
		videoTitle.textContent = 'GSForAnything Introduction';
		const frame = document.createElement('div');
		frame.className = 'gs-startup-video';
		const iframe = document.createElement('iframe');
		iframe.src = embed;
		iframe.title = 'GS on YouTube';
		iframe.allow = 'accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share';
		iframe.allowFullscreen = true;
		iframe.referrerPolicy = 'strict-origin-when-cross-origin';
		frame.append(iframe);
		body.append(videoTitle, frame);
	}
	const kofi = document.createElement('a');
	kofi.className = 'gs-startup-kofi';
	kofi.href = STARTUP_KOFI_URL;
	kofi.target = '_blank';
	kofi.rel = 'noopener noreferrer';
	kofi.textContent = 'Donate on Kofi';
	body.append(kofi);
	startupSupportHandle = openGsModal({
		id: 'gs-startup-support',
		title: 'Welcome to GS',
		body,
		closeOnBackdrop: true,
		actions: [],
		onClose: () => { startupSupportHandle = null; }
	});
}

// Snapshot system objects so we can distinguish user-created objects later
snapshotSystemObjects();

initModelImport({
	scene, camera, renderer,
	notify: (text, kind) => updateStatus(text, kind),
	registerSystemObject(obj) {
		if (!obj) return;
		obj.userData = obj.userData || {};
		obj.userData.gsNoExport = true;
		obj.traverse((o) => systemObjectIds.add(o.uuid));
	},
	registerSystemOverlay(el) { if (el?.id) systemOverlayIds.add(el.id); },
	onDragging(on) { modelTransformDragging = !!on; cameraControls.refreshEnabled(); },
	isImmersive: () => !!(renderer.xr.isPresenting || mobileXRMode === 'ar'),
	getArGizmoActive: () => !!(arGizmoVisible || arGizmoDragging),
	isTextEntry,
	keyMovesCamera: (code) => keyMovesActiveCamera(code),
	onModelsChanged: () => { renderDomSceneList(); syncRerunButton(); },
	importSceneFile: (file) => loadSceneFile(file)
});
// A plain refresh starts on the default scene. Imported models stay in
// IndexedDB so a saved or shared scene can restore its own files by id
// after that scene's code runs (loadSceneData). Putting every stored model
// back here would leave the previous scene's meshes in the viewport.
installSceneAutosave({
	shareSceneId: () => shareSceneIdFromLocation(window.location) || parseShareRoute().sceneId || '',
	isDisplayOnly: () => displayOnlyMode,
	isImmersive: () => !!(renderer?.xr?.isPresenting),
	getFingerprint: sceneAutosaveFingerprint,
	isWorthSaving: sceneWorthAutosaving,
	buildPayload: packageAutosavePayload,
	buildPayloadSync: packageAutosavePayloadSync,
	loadScene: (data) => loadSceneData(data, data?.name || 'Autosave', { source: 'autosave' }).then(reportSceneLoaded),
	notify: (text, kind) => updateStatus(text, kind),
	onRecordChanged: () => { try { renderDomSceneList(); } catch { /* scenes tab may not be ready */ } },
});
sharedSceneBoot.finally(() => {
	try { window.gsAutosave?.afterBoot?.(); } catch (err) { console.warn('autosave boot failed:', err); }
});

// Add welcome message
displayMessages.push({ role: 'assistant', content: WELCOME_MSG });
renderDomChat();

const _rayTempMatrix = new THREE.Matrix4();
const _rayOrigin = new THREE.Vector3();
const _rayDir = new THREE.Vector3();
const _hitRaycaster = new THREE.Raycaster();
const _hitTargets = []; // visible VR window meshes, rebuilt each XR frame

// The VR windows registered themselves in initVrWindows(); reticles in
// createReticle. Anything added under these roots later is pulled onto layer 1
// by applyMenuLayerPriority() each frame.
registerMenuRoot(hud);
applyMenuLayerPriority();
// Previous per-hand button-pressed state, for edge detection (ray toggle) and
// hold detection (push-to-talk). Keyed by handedness → button index → bool.
const _prevButtons = { left: {}, right: {} };
const _cameraWorldPos = new THREE.Vector3();
const _tmpHitNormal = new THREE.Vector3();
const _noHits = [];
const VR_RETICLE_COLOR = 0xfacc15; // same amber as the .gs-ray-hover ring

// The controller (three's target-ray group) for a handedness, or null.
function xrControllerForHand(hand) {
	for (let i = 0; i < 2; i++) {
		const c = renderer.xr.getController(i);
		if (c && c.userData.handedness === hand) return { controller: c, index: i };
	}
	return null;
}

// The VR window (and texture uv) under that hand's ray, or null.
function vrWindowUnderRay(hand) {
	if (!vrWindows) return null;
	const found = xrControllerForHand(hand);
	if (!found) return null;
	const c = found.controller;
	_rayTempMatrix.identity().extractRotation(c.matrixWorld);
	_rayOrigin.setFromMatrixPosition(c.matrixWorld);
	_rayDir.set(0, 0, -1).applyMatrix4(_rayTempMatrix);
	_hitRaycaster.set(_rayOrigin, _rayDir);
	const hit = _hitRaycaster.intersectObjects(visibleVrWindowMeshes(_selectTargets), false).find((h) => h.uv);
	const win = hit && vrWindows.byMesh(hit.object);
	return win ? { win, uv: hit.uv, index: found.index } : null;
}

// Thumbstick scroll: either stick scrolls whatever scrolls vertically under
// that hand's ray (the Code tab, chat log, lists). While the ray is on such a
// box that hand's stick belongs to the window, so it does not also move or
// turn you (see _stickOwnedByWindow / updateLocomotion). With locomotion off
// it is the only thing the sticks do. Returns true when the stick was used.
const _stickOwnedByWindow = { left: false, right: false };
// Left index fingertip along the back of the right hand. Runs only while
// an immersive session is presenting. A stroke scrolls the hovered list, or
// the open window's main list, and never moves the pane.
const _dorsalStroke = createDorsalStroke();
let _dorsalScrollCarry = 0;
let _dorsalLocked = null;
function xrHandsBySide() {
	let left = null;
	let right = null;
	const session = renderer.xr.getSession();
	const sources = session ? session.inputSources : [];
	for (let i = 0; i < 2; i++) {
		const controller = renderer.xr.getController(i);
		const hand = renderer.xr.getHand(i);
		let side = controller && controller.userData.handedness;
		if (!side && sources[i]) side = sources[i].handedness;
		if (side === 'left') left = hand;
		else if (side === 'right') right = hand;
	}
	return { left, right };
}
function releaseVrPointer(idx) {
	const controller = renderer.xr.getController(idx);
	if (vrWindows) for (const w of vrWindows.windows) w.cancelDrag(idx);
	if (controller) vrHtmlPanels.cancelGrab(controller);
	_xrPointerDown[idx] = false;
	_surfacePressed[idx] = null;
}
function dorsalScrollTarget() {
	if (!vrWindows) return null;
	if (_dorsalLocked && _dorsalLocked.el.isConnected && _dorsalStroke.scrolling) return _dorsalLocked;
	for (const hand of ['right', 'left']) {
		const under = vrWindowUnderRay(hand);
		if (!under) continue;
		const el = under.win.verticalScrollerAt(under.uv);
		if (el) return { win: under.win, el };
	}
	const modal = vrDialogWindow && vrDialogWindow.mesh.visible;
	const win = modal ? vrDialogWindow : (vrMainWindow && vrMainWindow.mesh.visible ? vrMainWindow : null);
	if (!win || !win.primaryScroller) return null;
	const el = win.primaryScroller();
	return el ? { win, el } : null;
}
function rememberDorsalTarget(target) {
	if (target && _dorsalStroke.scrolling) _dorsalLocked = target;
}
function applyDorsalScroll(px) {
	if (!px) return;
	_dorsalScrollCarry += px;
	const step = Math.trunc(_dorsalScrollCarry);
	if (!step) return;
	const target = dorsalScrollTarget();
	if (!target) { _dorsalScrollCarry = 0; return; }
	rememberDorsalTarget(target);
	const moved = scrollBoxTo(target.el, target.el.scrollTop + step);
	if (moved) _dorsalScrollCarry -= step;
	else _dorsalScrollCarry = 0;
}
function updateDorsalStroke() {
	if (!renderer.xr.isPresenting) {
		_dorsalStroke.reset();
		_dorsalScrollCarry = 0;
		_dorsalLocked = null;
		return 0;
	}
	const { left, right } = xrHandsBySide();
	const px = _dorsalStroke.update(measureDorsalStroke(right, left));
	if (!_dorsalStroke.scrolling) _dorsalLocked = null;
	if (_dorsalStroke.scrolling) {
		for (let i = 0; i < 2; i++) {
			if (_xrPointerDown[i]) releaseVrPointer(i);
		}
	}
	return px;
}

function stickScrollVrWindow(hand, dy) {
	const under = vrWindowUnderRay(hand);
	if (!under || !under.win.verticalScrollerAt(under.uv)) return false;
	if (dy) under.win.scrollAt(under.uv, dy);
	return true;
}

// ---------------------------------------------------------------------------
// VR: grab the origin-rotation gizmo (Environment tab) with a controller.
// Point the ray at the gizmo and hold the grip (squeeze) button: the scene's
// origin rotation follows the controller's own rotation from that moment
// (delta = now * inverse(start), applied on top of the rotation at grab
// time), live, like dragging the 2D gizmo. Release the grip to let go.
// Either controller. Hand tracking has no grip button, so it never grabs.
// While grabbing, the sticks do not move you and the right grip does not
// cycle locomotion.
// ---------------------------------------------------------------------------
let vrGizmoGrab = null; // { hand, startQ: Quaternion, base: Quaternion }
const _gizmoGrabQ = new THREE.Quaternion();
const _gizmoGrabDelta = new THREE.Quaternion();
function originGizmoUnderRay(hand) {
	const under = vrWindowUnderRay(hand);
	if (!under || under.win !== vrMainWindow) return false;
	const el = under.win.elementAtUV(under.uv);
	return !!(el && el.closest && el.closest('#dchat-origin-gizmo'));
}
function beginVrGizmoGrab(hand) {
	if (vrGizmoGrab || !originRotation || !originGizmoUnderRay(hand)) return false;
	const found = xrControllerForHand(hand);
	if (!found) return false;
	found.controller.updateMatrixWorld(true);
	vrGizmoGrab = { hand, startQ: found.controller.getWorldQuaternion(new THREE.Quaternion()), base: originRotation.beginGrab() };
	return true;
}
function updateVrGizmoGrab() {
	if (!vrGizmoGrab) return;
	const found = xrControllerForHand(vrGizmoGrab.hand);
	if (!found) { endVrGizmoGrab(); return; }
	found.controller.getWorldQuaternion(_gizmoGrabQ);
	_gizmoGrabDelta.copy(vrGizmoGrab.startQ).invert().premultiply(_gizmoGrabQ); // now * inverse(start)
	originRotation.grabRotate(vrGizmoGrab.base, _gizmoGrabDelta);
}
function endVrGizmoGrab() {
	if (!vrGizmoGrab) return;
	vrGizmoGrab = null;
	originRotation.endGrab();
}
// Read-only test / debug hook (test-harness/vr-input).
window.gsVrInput = {
	get locomotionMode() { return locomotionMode; },
	get gizmoGrab() { return vrGizmoGrab ? { hand: vrGizmoGrab.hand } : null; },
	get stickOwnedByWindow() { return { ..._stickOwnedByWindow }; },
	playerPosition() { return player ? player.position.clone() : null; },
	playerQuaternion() { return player ? player.quaternion.clone() : null; }
};

const _gsPerfSamples = [];
window.gsPerf = {
	frames: 0,
	rendered: 0,
	cpuMs: 0,
	reset() { this.frames = 0; this.rendered = 0; this.cpuMs = 0; _gsPerfSamples.length = 0; },
	_end(t0) {
		const ms = performance.now() - t0;
		this.frames++;
		this.cpuMs += ms;
		_gsPerfSamples.push(ms);
		if (_gsPerfSamples.length > 180) _gsPerfSamples.shift();
	},
	stats() {
		const a = _gsPerfSamples;
		if (!a.length) return { frames: this.frames, rendered: this.rendered, avg: 0, p50: 0, p95: 0, max: 0 };
		const s = a.slice().sort((x, y) => x - y);
		const n = s.length;
		return { frames: this.frames, rendered: this.rendered, avg: this.cpuMs / this.frames, p50: s[n >> 1], p95: s[Math.min(n - 1, Math.floor(n * 0.95))], max: s[n - 1] };
	},
	// console: copy(JSON.stringify(gsPerf.state()))
	state() {
		return {
			build: GS_BUILD && GS_BUILD.commit,
			version: GS_VERSION,
			date: GS_BUILD && GS_BUILD.date,
			loop: _renderLoopOn,
			parked: _webglParked,
			frames: this.frames,
			rendered: this.rendered,
			anims: window._vrAnimations.length,
			flat: webglCoveredByFlatPage(),
			voice: voiceEngine,
		};
	}
};
console.info('[GS] ' + formatGsVersion() + (_webglParked ? ' · WebGL parked' : ''));

// The WebGL loop stays installed for an XR session (full rate). On the
// phone it stops when the flat page covers the canvas, the tab is hidden,
// or a 3D scene has nothing moving. gsRequestFrames() starts it again.
function webglCoveredByFlatPage() {
	return sceneEnv.dim === '2d' && scene2dView === 'flat' && !renderer.xr.isPresenting && !mobileXRMode;
}

function renderLoopBusy() {
	if (renderer.xr.isPresenting || mobileXRMode) return true;
	if (document.visibilityState === 'hidden') return false;
	if (webglCoveredByFlatPage()) return false;
	for (const fn of window._vrAnimations) {
		if (fn && fn._gsCanvasUpload) continue;
		return true;
	}
	if (performance.now() < _wakeUntil) return true;
	if (window.gsTwinSticks?.active) return true;
	if (typeof touchGame !== 'undefined' && touchGame?.active) return true;
	if (window.gsMrc?.needsFrames?.()) return true;
	return false;
}

function scheduleRenderStop() {
	if (renderer.xr.isPresenting) return;
	const gen = _loopGen;
	queueMicrotask(() => {
		if (gen !== _loopGen || renderer.xr.isPresenting || renderLoopBusy()) return;
		_renderLoopOn = false;
		renderer.setAnimationLoop(null);
	});
}

function onRenderFrame(time, frame) {
	const _gsPerfT0 = performance.now();
	// Frame delta (seconds), clamped so a paused/backgrounded tab doesn't jump.
	const dt = _locoPrevTime ? Math.min(0.1, (time - _locoPrevTime) / 1000) : 0;
	_locoPrevTime = time;

	// A hidden tab, or the flat 2D page covering the canvas: do not draw.
	// XR keeps this function at full rate (renderLoopBusy stays true).
	if (!renderer.xr.isPresenting && (document.visibilityState === 'hidden' || webglCoveredByFlatPage())) {
		window.gsPerf._end(_gsPerfT0);
		scheduleRenderStop();
		return;
	}
	if (sceneEnv.dim === '2.5d' && renderer.xr.isPresenting) update25dCamera();
	// Whisper's meter runs here only during an immersive session. In the
	// window it has its own animation frame, and only while it is listening.
	if (renderer.xr.isPresenting && voiceEngine === 'whisper' && micMode === 'always' && micListening) pumpVad();

	// Camera frames -> chat preview canvas / gsPassthroughTexture (here, not rAF
	// or requestVideoFrameCallback, which stop inside an immersive session).
	gsCamPipeline.tick();


	// Billboard effect: panels face the camera while staying upright
	if (!renderer.xr.isPresenting) {
		_dorsalStroke.reset();
		vrHtmlPanels.setPresenting(false);
		for (let hi = 0; hi < 2; hi++) {
			const hand = renderer.xr.getHand?.(hi);
			if (hand) hand.visible = false;
		}
	}
	let dorsalPx = 0;
	if (renderer.xr.isPresenting) {
		dorsalPx = updateDorsalStroke();
		const xrCamera = renderer.xr.getCamera();
		const cameraWorldPos = _cameraWorldPos;
		xrCamera.getWorldPosition(cameraWorldPos);
		updatePanelAnchor(dt, xrCamera);
		if (vrMenuLight.parent) placeVrMenuLight(); // menu height follows its content

		// World windows yaw toward the camera and stay upright.
		vrHtmlPanels.update(xrCamera);
		faceMeshYawOnly(vrMainWindow.mesh, cameraWorldPos);
		faceMeshYawOnly(vrKeyboardWindow.mesh, cameraWorldPos);
		for (let hi = 0; hi < 2; hi++) {
			const hand = renderer.xr.getHand(hi);
			if (!hand) continue;
			const tip = hand.joints && hand.joints['index-finger-tip'];
			hand.visible = !!(tip && tip.visible !== false);
		}
		tickVrDialog(cameraWorldPos);

		// Ray targets: the VR windows that are showing.
		visibleVrWindowMeshes(_hitTargets);

		for (let i = 0; i < 2; i++) {
			const controller = renderer.xr.getController(i);
			const reticle = reticles[i];
			if (!controller || !reticle) continue;

			_rayTempMatrix.identity().extractRotation(controller.matrixWorld);
			_rayOrigin.setFromMatrixPosition(controller.matrixWorld);
			_rayDir.set(0, 0, -1).applyMatrix4(_rayTempMatrix);

			_hitRaycaster.set(_rayOrigin, _rayDir);
			const intersects = _hitTargets.length ? _hitRaycaster.intersectObjects(_hitTargets, false) : _noHits;

			// Canvas surfaces (p5 / blank canvas) — hover, cursor dot, events.
			const surfHit = updateSurfacePointer(i, _rayOrigin, _rayDir, intersects, reticle);
			const hit = !surfHit && intersects.length > 0 ? intersects[0] : null;
			const hitWin = hit ? vrWindows.byMesh(hit.object) : null;
			// A hand pointing at a window / canvas surface keeps its buttons for
			// the UI: scene bindings (gsXrInput) read 0 for it.
			const rayHand = controller.userData.handedness;
			if (rayHand === 'left' || rayHand === 'right') gsXrInput._rayOnWindow[rayHand] = !!(hitWin || surfHit);
			if (hit) {
				reticle.position.copy(hit.point);
				// Face along hit normal (toward the camera side of the window)
				_tmpHitNormal.copy(hit.face.normal).transformDirection(hit.object.matrixWorld);
				if (_tmpHitNormal.dot(_rayDir) > 0) _tmpHitNormal.negate();
				reticle.lookAt(hit.point.x + _tmpHitNormal.x, hit.point.y + _tmpHitNormal.y, hit.point.z + _tmpHitNormal.z);
				reticle.material.color.setHex(VR_RETICLE_COLOR);
				reticle.visible = true;
			} else if (!surfHit) {
				reticle.visible = false;
			}
			// Same hover ring on every window (.gs-ray-hover, see index.html).
			for (const w of vrWindows.windows) {
				if (w.drag[i] && hit && hitWin === w) w.moveDrag(i, hit.uv);
				w.setHover(i, hitWin === w && hit.uv ? hit.uv : null, time);
			}
		}
		// A dorsal stroke scrolls after the rays have found their target, and
		// before the window repaints, so the new scroll is in this frame.
		applyDorsalScroll(dorsalPx);
		// Dirty-driven repaints (<= ~15/s per window, idle refresh every 2 s).
		vrWindows.tickAll(time);
		// Poll thumbsticks (scrolling) and buttons (ray toggle + push-to-talk)
		const session = renderer.xr.getSession();
		if (session) {
			// Inputs a scene's Custom Controls / camera mode took over (inputBindings.js).
			const xrClaims = currentXrClaims();
			xrClaimsCache = xrClaims;
			// GS's own button uses step aside for those, for the camera style's
			// remapped VR buttons and while a VR binding is being captured.
			const asideButtons = gsButtonsSteppingAside(xrClaims);
			const capturingXr = gsPadXrBindings.capture.busy === 'xr';
			gsXrInput.presenting = true;
			gsXrInput._resetHands();
			for (const source of session.inputSources) {
				const gp = source.gamepad;
				const hand = source.handedness;

				if (gp && (hand === 'left' || hand === 'right')) {
					const prev = _prevButtons[hand];
					const mine = (i) => asideButtons.has(`${hand}:${i}`); // claimed: the scene / a remapped binding gets it, GS's own use steps aside
					// B / Y button (index 5): toggle pointer ray lines on press (edge).
					const b5 = !!(gp.buttons[5] && gp.buttons[5].pressed);
					if (b5 && !prev[5] && !mine(5)) toggleRayVisibility();
					prev[5] = b5;
					// A / X button (index 4): push-to-talk — listen while held.
					const b4 = !!(gp.buttons[4] && gp.buttons[4].pressed);
					if (b4 && !prev[4] && !mine(4)) startPTT(hand);
					if (!b4 && prev[4] && !mine(4)) stopPTT(hand);
					prev[4] = b4;
					// Thumbstick press (index 3): collapse / restore all UI. A reliable
					// fallback for the head-locked Hide/Show-UI button.
					const b3 = !!(gp.buttons[3] && gp.buttons[3].pressed);
					if (b3 && !prev[3] && !mine(3)) toggleUi();
					prev[3] = b3;
					// Grip / squeeze (index 1), either hand: with the ray on the
					// origin gizmo, grab it (rotate the scene with the controller)
					// until released. Otherwise the right grip cycles locomotion
					// mode (off → planar → free-roam).
					const b1 = !!(gp.buttons[1] && gp.buttons[1].pressed);
					if (b1 && !prev[1]) {
						const foundCtrl = xrControllerForHand(hand);
						let grabbedModel = false;
						if (foundCtrl && !beginVrGizmoGrab(hand) && !gsXrInput._rayOnWindow[hand] && window.gsModelImport?.xr) {
							foundCtrl.controller.updateMatrixWorld(true);
							_rayTempMatrix.identity().extractRotation(foundCtrl.controller.matrixWorld);
							_rayOrigin.setFromMatrixPosition(foundCtrl.controller.matrixWorld);
							_rayDir.set(0, 0, -1).applyMatrix4(_rayTempMatrix);
							grabbedModel = !!window.gsModelImport.xr.beginGrab(hand, foundCtrl.controller, _rayOrigin, _rayDir);
						}
						if (!grabbedModel && !vrGizmoGrab && hand === 'right' && !mine(1)) cycleLocomotionMode();
					}
					if (!b1 && prev[1]) {
						if (vrGizmoGrab && vrGizmoGrab.hand === hand) endVrGizmoGrab();
						window.gsModelImport?.xr?.endGrab?.(hand);
					}
					prev[1] = b1;
				}

				// Thumbsticks: over something that scrolls, that hand's stick
				// scrolls it (and does not move you); elsewhere they drive
				// movement/turning (updateLocomotion below), or nothing with
				// locomotion off.
				_stickOwnedByWindow[hand] = false;
				const axes = gp ? gp.axes : null;
				if (!axes || (hand !== 'left' && hand !== 'right')) continue;
				const thumbX = axes.length >= 4 ? axes[2] : (axes[0] || 0);
				const thumbY = axes.length >= 4 ? axes[3] : (axes.length >= 2 ? axes[1] : 0);
				// Listening for a VR binding: the controllers go to the capture
				// (the trigger of a hand pointing at the menu stays the menu's).
				if (capturingXr) gsPadXrBindings.capture.feedXr(hand, gp, gsXrInput._rayOnWindow[hand]);
				else if (Math.abs(thumbY) > THUMBSTICK_DEADZONE || Math.abs(thumbX) > THUMBSTICK_DEADZONE) {
					const dy = Math.abs(thumbY) > THUMBSTICK_DEADZONE ? thumbY * STICK_SCROLL_PX_PER_S * dt : 0;
					_stickOwnedByWindow[hand] = stickScrollVrWindow(hand, dy);
				}
				gsXrInput._setHand(hand, thumbX, thumbY, gp.buttons, _stickOwnedByWindow[hand]);
			}
			if (vrGizmoGrab && !session.inputSources.length) endVrGizmoGrab();
			updateVrGizmoGrab();
			if (window.gsModelImport?.xr) {
				if (!session.inputSources.length && window.gsModelImport.xr.isGrabbing()) {
					window.gsModelImport.xr.endGrab('left');
					window.gsModelImport.xr.endGrab('right');
				}
				window.gsModelImport.xr.update(
					(hand) => xrControllerForHand(hand),
					(hand) => {
						for (const source of session.inputSources) {
							if (source.handedness !== hand || !source.gamepad) continue;
							const axes = source.gamepad.axes;
							return axes.length >= 4 ? axes[3] : (axes[1] || 0);
						}
						return 0;
					},
					dt
				);
			}

			// Locomotion: left stick moves, right stick turns (a stick a scene
			// binding took over is left to the scene).
			updateLocomotion(dt, session, xrClaims.xrSticks);
		}
	} else if (mobileXRMode) {
		// Hide reticles - no controllers in Cardboard/AR-camera mode
		for (const r of reticles) if (r) r.visible = false;
		// Gyro matches the phone to the camera feed (look by pointing the device).
		// Touch does NOT rotate the camera — in Walk-in-AR it drags the scene
		// placement instead. Hold-to-walk still nudges position if needed.
		updateCameraFromDeviceOrientation();
		if (mobileMoveHeld) applyLocomotionInput(dt, camera, 0, -1, 0, 0);
	} else {
		// Hide reticles outside XR
		for (const r of reticles) if (r) r.visible = false;
		if (gsXrInput.presenting) { gsXrInput.presenting = false; gsXrInput._resetHands(); }
		// Desktop / phone camera. 2.5D does not orbit; its flat camera is
		// applied after scene code so a block cannot yank it into 3D.
		if (sceneEnv.dim !== '2.5d') {
			leave25dCamera();
			if (refocusAnim) tickRefocusAnimation(dt);
			else if (cameraControls.update(dt)) _wakeUntil = Math.max(_wakeUntil, performance.now() + 250);
			else cameraControls.level();
		}
	}

	// Game controllers (Gamepad API): poll once per frame before scene code
	// runs, so gsGamepad.justPressed() is fresh inside _vrAnimations.
	updateGamepads(dt);
	// Custom Controls: onPress for gamepad / VR controller bindings.
	customControls?.poll();

	// Run user-injected animations from vr-exec code
	for (const animFn of window._vrAnimations) {
		try {
			animFn(time);
		} catch (e) {
			// Silently skip broken animation functions
		}
	}
	// A custom camera mode (scene code) steers the windowed camera after the
	// scene moved its player this frame, so a follow camera doesn't lag.
	if (!renderer.xr.isPresenting && !mobileXRMode && sceneEnv.dim !== '2.5d' && !refocusAnim) customCameraModes.update(dt);

	// Rotated origin: pull anything scene code added to `scene` this frame into
	// the origin root, and repaint the Environment gizmo if the view turned.
	if (originRotationActive()) adoptSceneContentIntoOrigin();
	originRotation.tick(renderer.xr.isPresenting);

	// Re-apply after user animations so children parented to the menu this
	// frame (and any material swapped onto a panel) still render on layer 1.
	applyMenuLayerPriority();

	// Domes and fog follow the scene bounds (sceneFit.js; ~2.5 times a second),
	// then match the VR render distance and reach the whole scene (see
	// syncRenderDistance) before any render.
	sceneFit.tick(time, sceneFitViewer());
	sceneFit.fogFarFor(sceneFitViewer());
	syncRenderDistance();
	// After syncRenderDistance, which rewrites the projection from near/far.
	if (!renderer.xr.isPresenting && sceneEnv.dim === '2.5d') update25dCamera();

	// An HDRI with "Use as background" on stays the background (see keepHdriBackground).
	keepHdriBackground();

	const mrcOn = !!window.gsMrc?.isEnabled?.();
	const mrcDesktopPreview = mrcOn && !renderer.xr.isPresenting && mobileXRMode !== 'cardboard';
	if (mrcDesktopPreview) {
		// MRC owns the desktop canvas while it is on (calibration preview).
		window.gsMrc.present(frame);
	} else if (mobileXRMode === 'cardboard') {
		// Manual side-by-side stereo render (no OpenXR session to do this for us).
		stereoCam.update(camera);
		const w = _rendererSize.w, h = _rendererSize.h;
		renderer.setScissorTest(true);
		renderer.setScissor(0, 0, w / 2, h);
		renderer.setViewport(0, 0, w / 2, h);
		renderer.render(scene, stereoCam.cameraL);
		renderer.setScissor(w / 2, 0, w / 2, h);
		renderer.setViewport(w / 2, 0, w / 2, h);
		renderer.render(scene, stereoCam.cameraR);
		renderer.setScissorTest(false);
		renderer.setViewport(0, 0, w, h);
	} else {
		renderer.render(scene, camera);
		// PCVR: keep the headset frame, replace the desktop mirror with MRC.
		if (mrcOn && renderer.xr.isPresenting) window.gsMrc.present(frame);
	}
	window.gsPerf.rendered++;
	window.gsPerf._end(_gsPerfT0);
	if (!renderLoopBusy()) scheduleRenderStop();
}

if (webglCoveredByFlatPage()) {
	parkWebglCanvas(true);
	_renderLoopOn = false;
} else {
	renderer.setAnimationLoop(onRenderFrame);
	_renderLoopOn = true;
	gsRequestFrames(1200);
}

renderer.domElement.addEventListener('pointerdown', () => gsRequestFrames(1500));
renderer.domElement.addEventListener('pointermove', (e) => { if (e.buttons) gsRequestFrames(800); }, { passive: true });
renderer.domElement.addEventListener('wheel', () => gsRequestFrames(800), { passive: true });
window.addEventListener('keydown', (e) => {
	if (webglCoveredByFlatPage()) return;
	const t = e.target;
	if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
	gsRequestFrames(800);
});
// A resting gamepad should not keep the phone awake. There is no timer
// until a controller connects, and it stops again when the last one leaves.
let _padTimer = 0;
function pollConnectedPads() {
	if (_renderLoopOn || renderer.xr.isPresenting) return;
	const pads = navigator.getGamepads ? navigator.getGamepads() : [];
	let connected = false;
	for (const pad of pads) {
		if (!pad) continue;
		connected = true;
		const active = pad.buttons.some((b) => b && (b.pressed || b.value > 0.2))
			|| pad.axes.some((a) => Math.abs(a) > 0.2);
		if (active) { gsRequestFrames(500); return; }
	}
	if (!connected && _padTimer) { clearInterval(_padTimer); _padTimer = 0; }
}
function watchGamepads() {
	if (_padTimer) return;
	_padTimer = setInterval(pollConnectedPads, 200);
}
window.addEventListener('gamepadconnected', watchGamepads);
try {
	if ([...(navigator.getGamepads ? navigator.getGamepads() : [])].some(Boolean)) watchGamepads();
} catch { /* getGamepads can throw before a gesture */ }
document.addEventListener('visibilitychange', () => {
	if (document.visibilityState === 'hidden' && !renderer.xr.isPresenting) {
		_renderLoopOn = false;
		renderer.setAnimationLoop(null);
	} else {
		gsRequestFrames(1000);
	}
});

window.gsAccountScenes = {
	currentId: () => activeScene?.communityId || null,
	currentName: () => activeScene?.name || 'this scene',
	update: (scene) => uploadCurrentSceneToCommunity({
		showShare: false,
		updateTarget: { id: scene.id, name: scene.name || 'this upload', version: scene.version || 1 },
	}),
	uploadNew: () => uploadCurrentSceneToCommunity({ showShare: true, updateTarget: null }),
	refreshCommunity: () => refreshCommunityScenes(),
};
installAccountUi();

// Scene chat changes settings through this registry (gs_setting tool and
// gs-setting blocks). New controls are registered in gsSettings.js.
installGsSettings();
