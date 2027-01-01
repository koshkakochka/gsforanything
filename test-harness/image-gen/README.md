# Image generation dependency

Unit tests mock the OpenAI Images API. The browser test serves `site-source/`
with a fake `/api/image-gen`, checks the Dependencies toggle (desktop and a
phone viewport), lazy generate, texture helpers, and Full reset cleanup.

```
node test-harness/image-gen/unit.mjs
cd test-harness/image-gen && npm i
node browser.mjs
```
