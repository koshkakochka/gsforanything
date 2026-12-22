# Refresh starts on the default scene

A plain page load or refresh (`/`, with no share id) must show only the
default scene. Models imported in a previous visit, or left over from a
scene loaded in the Community tab or from a `.vrscene.json` file, must not
come back from IndexedDB.

Share links still load their scene on refresh:

- `/e/:id` editor
- `/s/:id` display-only
- `?scene=:id`

```bash
node ../../test-harness/creation-context/vercel-sim.mjs &
BASE=http://localhost:3601 node test.mjs
```

Uses a tiny box exported in the page. `/api/chat` is not required.
