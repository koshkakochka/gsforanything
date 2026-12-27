# XR session startup tests

Unit checks (`unit.mjs`) cover `XRButton` immersive-vr configuration: no `dom-overlay` / `domOverlay`, `local-floor` optional, fallback after `NotSupportedError`, in-flight click lock, `setSession` failure cleanup, and session `end` cleanup.

Browser checks (`test.mjs`) load GS with a mocked `navigator.xr` and assert the live Enter VR path.

```bash
node test-harness/xr-session/unit.mjs
cd site-source && CLAUDE_API_KEY=fake OPENAI_API_KEY=fake PORT=3566 node server.js &
cd test-harness/xr-session && npm i
BASE=https://localhost:3566 node test.mjs
```
