# Scenes tab + Share & Export tab

The Scenes tab shows two buttons (Import .vrscene.json and Import model).
Clear all from scene is in the window top bar, next to Refocus and Re-run. Share link and 3D model export live on their own **Share &
Export** menu tab, reachable from the hamburger on desktop, phone and in the
VR menu. There is no Download .vrscene.json / Save to Device section on that
tab.

    BASE=https://localhost:3588 SHOT_DIR=/workspace/gs-scenes-tab-shots node test.mjs

`/api/chat` and other `/api/*` routes are stubbed. Dummy keys only. Does not
touch production KV or Blob.
