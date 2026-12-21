# Community scene delete

Owner-only delete for Community scenes. The creator is the browser that
holds the owner key minted at upload (`x-gs-owner-key`), or the signed-in
account stored as `ownerUserId` on the Worker.

- `unit.mjs`: `authorizeSceneDelete` (401 without a key or session, 403 for
  a wrong key, a different account, or a legacy record with no owner).
- `api.mjs`: Worker in-process mock KV, plus the in-memory Vercel Blob sim.
  Unauthenticated and non-owner deletes are refused; the owner delete removes
  the record, list row, thumbnail, comments, HDRI, and creation context.
  Legacy scenes stay undeletable.
- `ui.mjs`: Community scene page shows Delete only for an owned scene,
  asks for confirmation, updates the list, and hides Delete for other scenes.

```bash
node unit.mjs
node api.mjs
node ui.mjs
```
