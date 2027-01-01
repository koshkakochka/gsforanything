#!/usr/bin/env bash
# Copies the browser assets from site-source/ into worker/public/ (the Worker's
# static assets). Only client files: never server.js, package files or certs.
set -euo pipefail
cd "$(dirname "$0")"
SRC=../site-source
rm -rf public && mkdir -p public
for f in index.html main.js version.js versions.json syntaxHighlight.js htmlInCanvas.js menuSystem.js vrWindows.js vrDorsalStroke.js exporter.js expoExport.js creationContext.js p5Import.js modelImport.js communityMerge.js communityBrowse.js communityComments.js communityUploadError.js twinSticks.js thumbstickLayout.js cameraControls.js cameraRefocus.js controlBindings.js customControls.js customCameraModes.js touchGameControls.js inputBindings.js controllerBindings.js chatPrompt.js originGizmo.js sceneFit.js gsDialog.js gsModal.js xrSelect.js webglGuard.js sceneExportPolicy.js photoCapture.js sbsRender.js mrc.js passthroughTexture.js technicalMode.js sceneThumbnail.js sceneDescription.js sceneName.js sceneGenre.js sceneRevision.js sceneMode.js scene2d.js scene25d.js sceneSecurity.js agentLink.js chatCodeBlocks.js sceneSource.js desktopUi.js modelGen.js tts.js stt.js tripoScene.js youtubeScene.js imageGenScene.js chatbots.js mcpChat.js llmStream.js chatMedia.js chatMediaUi.js gsSettings.js settingsRegistry.js userAccountUi.js uiToggleDrag.js; do
  cp "$SRC/$f" public/
done
cp "$SRC/sceneHdri.js" public/ # environment HDRI saved with scenes
cp "$SRC/sceneEnvironment.js" public/ # GS.environment colour / HDRI presets saved with scenes
cp "$SRC/sceneAutosave.js" public/ # browser autosave + restore prompt
cp "$SRC/security-review-fixture.js" public/ # fetched by the remote-code review test, not imported by the app
cp "$SRC/mcpBundle.js" public/ # downloadable MCP server personalization
mkdir -p public/mcp-download
cp "$SRC/mcp-download/gsforanything-mcp.template.mjs" public/mcp-download/
mkdir -p public/examples
cp "$SRC/examples/talkingRobot.js" public/examples/talkingRobot.js
mkdir -p public/primaryMCP/files
cp ../skills/gsforanything/scripts/gs-agent.mjs public/primaryMCP/files/gs-agent.mjs
cp ../skills/gsforanything/SKILL.md public/primaryMCP/files/SKILL.md
cp ../skills/gsforanything/README.md public/primaryMCP/files/README.md
cp "$SRC/primary-mcp/package.json" public/primaryMCP/files/package.json
cp -a "$SRC/threejsAddons" "$SRC/vendor_modules" public/
test -f public/vendor_modules/three/build/three.module.js || { echo "missing vendor_modules/three/build/three.module.js" >&2; exit 1; }
echo "public/ synced: $(find public -type f | wc -l) files"
