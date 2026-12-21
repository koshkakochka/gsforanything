# Community uploads today

There is no account system. Publishing always creates a **new** scene id. Nothing replaces an existing upload's code.

## Client

Community tab button **Upload Current Scene** (`site-source/main.js`, `uploadCurrentSceneToCommunity`) posts the current scene:

- `codeBlocks`, name (active scene title, else the last name used this session, else "My Scene"), description, genre
- `allowExport` from the publish dialog (default on)
- a thumbnail captured from the initial camera pose
- optional creation context (chat + files) and a custom HDRI file (second request)

Share (`/e/:id` editor, `/s/:id` view) reuses the id only when the loaded community scene is unchanged. Any edit goes through a fresh upload.

The list (`GET /api/community-scenes`) rows are Load, Share, Rename, plus description and genre. The uploader also gets Allow/Block exports. Dates show as Created / Modified. There is no version label and no "update this upload" action.

## Endpoints

The same routes exist on the Cloudflare Worker (`worker/index.js`, production and dev) and the Vercel / local server (`site-source/server.js`).

| Method | Path | What |
| --- | --- | --- |
| POST | `/api/community-scenes` | New id, new share link. Returns `ownerKey` once. |
| GET | `/api/community-scenes` | List (no code, no owner hash). |
| GET | `/api/community-scenes/:id` | Full record. `isOwner` if the owner key header matches. |
| PATCH | `/api/community-scenes/:id` | Name, description, genre, `allowExport`. On the Worker, only the creator may PATCH. Renaming requires the upload owner key or the signed-in owner account: no key and no session is 401; a wrong key, a different account, or a legacy record with no owner is 403. Does **not** replace code or the thumbnail. |
| DELETE | `/api/community-scenes/:id` | Removes the scene and its stored assets. Requires the upload owner key or the signed-in owner account. No key and no session is 401; a wrong key, a different account, or a legacy record with no owner is 403. |
| GET/PUT | `.../:id/hdri` | Custom HDRI bytes. PUT once, within 15 minutes of upload. |
| GET | `.../:id/context`, `.../:id/thumb` | Creation context and thumbnail, stored beside the record. |

## Storage

- **Worker:** KV binding `SCENES`. Record `cs:{id}`, index `cs-index`, context `scene:{id}:context`, thumbnail `scene:{id}:thumb`, HDRI `scene:{id}:hdri`.
- **Vercel / local:** Blob store (`BLOB_READ_WRITE_TOKEN`). Record `community-scenes/{id}--{name}.json` (`.nx--` when exports are off), context `community-scene-context/{id}.json`, thumbs under `community-scene-thumbs/`, list extras in `community-scene-meta.json`.

Records have `createdAt` and `updatedAt`. They do not have a `version`, and previous contents are not kept. PATCH rewrites `updatedAt` (and, on Blob, the blob's `uploadedAt`).

## Ownership

`sceneExportPolicy.js`, shared by the worker, the Vercel server, and the browser.

POST mints a random `ownerKey` and stores only its SHA-256 as `ownerKeyHash`. The browser saves the key in `localStorage` under `gs.ownedScenes` (`{ [id]: key }`) and sends it as `x-gs-owner-key`. `isSceneOwner` checks the hash. The hash is never returned.

That check gates the export toggle, renaming, deleting the scene, and the `isOwner` flag on GET (so the creator can still export a no-export scene). On the Worker, a signed-in Google or X account stored as `ownerUserId` can also manage, rename, and delete the scene. Client-supplied `ownerKey` / `ownerKeyHash` / `isOwner` on upload are stripped. The Community scene page shows **Rename** and **Delete** only when this browser holds the owner key or the signed-in account owns the scene. Legacy uploads with no owner key hash and no `ownerUserId` cannot be renamed or deleted.

Agents can edit the live scene through the pairing API. They have no community upload tool.

## In-place update

`PUT /api/community-scenes/:id` replaces code blocks, and title, description, thumbnail, genre, and HDRI when those fields are sent. The id and `/e/:id` `/s/:id` links stay. The caller must send `x-gs-owner-key`; the server checks it against `ownerKeyHash` and does not mint a new key. Omitted description, genre, thumbnail, and HDRI are left as stored.

`version` becomes 1 on upload and increments on each successful PUT (`updatedAt` moves with it). The last 3 replaced copies (code, title, description, and the thumbnail bytes) are kept beside the record: Worker `scene:{id}:prev`, Blob `community-scene-history/{id}.json`. Creation context and HDRI bytes are not copied. No new KV binding and no migration.

The publish dialog offers **Update existing upload** next to **Publish as new** when the open scene is one this browser uploaded (`communityId` plus the owner key). Update asks for confirmation, then PUTs. Owned rows in the community list have **Update with current scene**. Tiles show `v3 · updated <date>`.
