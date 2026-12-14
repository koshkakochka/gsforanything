# Environment API

Chat and `GS.environment` can set the background colour, an HDRI preset, fog, and the default lights. The Environment tab stays in sync, and the atmosphere is stored on the scene.

```bash
node unit.mjs
node test.mjs
```

`test.mjs` starts `site-source/server.js` on `http://127.0.0.1:3777` (`PORT`), stubs `/api/chat` with a night-scene reply, and serves a tiny stand-in for the Poly Haven HDRIs. Screenshots go to `SHOT_DIR` (default `/opt/cursor/artifacts/environment-api`): a day scene, a night scene, and the Environment tab.
