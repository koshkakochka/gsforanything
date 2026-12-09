# 3D model generators

Unit tests mock Tripo. The browser test serves `site-source/` and a fake `/api/model-gen` so a GLB is loaded into the scene and removed on Full reset. A live Tripo call needs `TRIPO_API_KEY` on the worker (`npx wrangler secret put TRIPO_API_KEY --env dev`).

```bash
node test-harness/model-gen/unit.mjs
node test-harness/model-gen/browser.mjs
```
