# GS Cloudflare Worker (`gs`)

Source of https://gsforanything.com and https://www.gsforanything.com
(`workers_dev` is off, so there is no `*.workers.dev` URL). The browser app is the same as on
Vercel (`site-source/`); this Worker serves it as static assets and implements
the `server.js` API on Cloudflare:

| Route | What |
| --- | --- |
| `POST /api/chat`, `/api/fix-code`, `/api/theme-chat` | LLM proxy (Claude / OpenAI / xAI Grok), prompts from `prompts.js`. Backend `agent` is refused here; that mode uses `/api/agent`. |
| `GET /api/backends` | available models. The public list is GPT 6.1 Sol and GPT 6.3 Astra (needs `OPENAI_API_KEY`) plus External agent. Hidden catalog keys stay in the Worker for community review failover. `agent` is always available. |
| `POST /api/chat-media` | upload an audio or video recording for GPT 6.3 Astra. The Worker sends the file to OpenAI with the server key and returns a file id. |
| `/api/agent`, `/api/agent/sessions`, `/api/agent/pair`, `.../messages`, `.../events`, `.../stream`, `.../scene` | External-agent sessions. The window can hold several at once (main chat and chatbots). Pairing code from the GS window, bearer token after that. Chatbot messages may include `botId`. See `skills/gsforanything/SKILL.md`. |
| `/api/community-scenes` (+ `/:id`, `/:id/context`, `/:id/hdri`) | Community scenes in KV `SCENES`; creation context stored under `scene:<id>:context`; a custom environment HDRI file (one-shot `PUT` right after the upload, max 20 MB) under `scene:<id>:hdri` |
| `/api/community-themes`, `/api/save-scene`, `/api/load-scene`, `/api/prompts` | themes, private saves (KV), prompts |
| `GET /api/p5-editor/:user/:id` | relay for p5 web editor projects (only `editor.p5js.org`; same validation as `server.js`) |
| `GET /api/model-gen/providers`, `POST /api/model-gen/tasks`, `GET /api/model-gen/tasks/:id`, `GET /api/model-gen/files/:id` | Pluggable 3D generators (`worker/modelGenerators/`). Keys stay Worker secrets and are not sent to the browser. GLBs are cached in the SCENES KV (20 MB) and served from the files route. |
| `GET /api/voice`, `POST /api/tts`, `POST /api/stt` | Grok Voice proxy (`worker/voiceApi.js`). `XAI_API_KEY` stays a Worker secret. TTS returns audio; STT returns `{ text }`. |
| `GET /api/youtube`, `GET /api/youtube/search`, `/videos`, `/playlists`, `/playlistItems`, `/channels` | YouTube Data API v3 proxy (`worker/youtubeApi.js`). `YOUTUBE_API_KEY` stays a Worker secret. Cached and rate-limited. The IFrame Player API needs no key. |
| `GET /api/image-gen`, `POST /api/image-gen`, `POST /api/image-gen/edits` | OpenAI image generation proxy (`worker/imageGenApi.js`) for `gpt-image-2.5-flare`. `OPENAI_API_KEY` stays a Worker secret. Cached and rate-limited. |
| `/s/*`, `/e/*` | share / editor links (`/embed/*` redirects to `/s/*`) |

Files:

- `index.js`: the Worker.
- `agentHubObject.js`: Durable Object `AgentHub` for live external-agent sessions (one object per Worker, strongly consistent). Created by the `v1-agent-hub` migration on the next deploy. No new secret and no new KV namespace.
- `prompts.js`: **generated**: `node gen-prompts.mjs` extracts the prompts (`SYSTEM_PROMPT`, `FIX_CODE_PROMPT`, `THEME_SYSTEM_PROMPT`, `CHAT_PROMPT_REQUIRED`) and `MAX_CUSTOM_PROMPT_CHARS` from `../site-source/server.js`. `/api/chat` honours a custom `systemPrompt` (Chat → Prompt) the same way server.js does.
- `wrangler.jsonc`: Worker name, assets (`./public`, `run_worker_first` for `/api/*`, `/s/*`, `/e/*`), `SCENES` KV binding.
- `sync-public.sh`: rebuilds `public/` (gitignored) from `../site-source` (client files only).

No secrets live here. `CLAUDE_API_KEY`, `OPENAI_API_KEY`, `XAI_API_KEY`, `LLM_BACKEND` and
`OPENAI_MODEL` are Worker secrets (`wrangler secret put …`) and persist across
deploys. `TRIPO_API_KEY` is the same kind of secret for the Tripo generator
(`npx wrangler secret put TRIPO_API_KEY --env dev` on gs-dev). `YOUTUBE_API_KEY`
is the same kind of secret for YouTube Data API search and metadata
(`npx wrangler secret put YOUTUBE_API_KEY --env dev` on gs-dev). The IFrame
Player API does not need that key. The KV namespace id is not a secret.

The model menu does not show remaining tokens. There is no local token cap: chat uses whatever the upstream API allows, and a provider billing or quota error is returned when that API sends one. `GET /api/token-budget` still records provider remaining amounts in the `SCENES` KV key `token-ledger:v1` for the owner API. Optional owner API: set secret `TOKEN_BUDGET_ADMIN`, then `POST /api/token-budget` with header `x-gs-budget-admin` and JSON `{ "provider": "anthropic"|"openai"|"xai"|"google", "resetUsed": true }`. That route answers 404 until the admin secret exists.

Deploy (Node ≥ 22, wrangler 4, logged in):

```bash
cd worker
./sync-public.sh
node gen-prompts.mjs
npx wrangler deploy
```

Prefer the repo-root scripts, which also smoke-check the result:

- `../scripts/deploy-dev.sh` — deploys **`gs-dev`** (`--env dev`) to https://dev.gsforanything.com, with its own KV namespace. `workers_dev` is off, so there is no `*.workers.dev` URL. Never touches production.
- `../scripts/deploy-prod.sh --confirm` — deploys **`gs`** (this Worker) from a clean `origin/main` only.

See [../DEPLOYING.md](../DEPLOYING.md) for the environment map, secrets, and the optional Community-scene seed into dev KV.

Local test: `npx wrangler dev --local --port 8787 --local-upstream 127.0.0.1:8787 --persist-to /tmp/gs-kv` (needs secrets in `.dev.vars` for chat; everything else works without them). Keep `--local-upstream`: with the custom-domain `routes` in `wrangler.jsonc`, `wrangler dev` otherwise presents requests as `gsforanything.com`, so share links made locally point at the live site.
