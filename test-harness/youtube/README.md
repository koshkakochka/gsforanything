# YouTube API dependency

Unit tests mock the IFrame Player and the Data API. The browser test serves
`site-source/` with a fake `/api/youtube`, checks the Dependencies toggle
(desktop and a phone viewport), lazy `iframe_api` loading, player helpers,
and Full reset cleanup.

```
node test-harness/youtube/unit.mjs
cd test-harness/youtube && npm i
node browser.mjs
```
