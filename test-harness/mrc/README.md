# Mixed Reality Capture tests

Unit checks (`unit.mjs`) cover `externalcamera.cfg` parse/export, SteamVR ↔ Three.js conversion, HMD depth-plane split, Quad-View layout, chroma key, and `localStorage` persistence.

Browser checks (`test.mjs`) cover default-off behaviour (no extra passes, no webcam request), Render-tab controls, mode switching, Capture Mode, cfg import/export, and the MRC render loop with a mocked WebXR HMD pose (IWER Quest 3).

```bash
node test-harness/mrc/unit.mjs
cd site-source && CLAUDE_API_KEY=fake OPENAI_API_KEY=fake PORT=3555 node server.js &
cd test-harness/mrc && npm i
BASE=https://localhost:3555 node test.mjs
```
