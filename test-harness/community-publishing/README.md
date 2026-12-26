# Community Publishing modal

Checks that Community → Upload Current Scene → Publish shows a **Publishing...** modal until the share link modal appears, and that the same modal closes if the upload fails.

```
node test-harness/community-publishing/unit.mjs
cd test-harness/community-publishing && npm i
node browser.mjs
```
