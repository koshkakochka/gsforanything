# Browser autosave

The current non-empty scene is saved in this browser. A plain refresh of `/`
still opens on the default scene and, when an autosave exists, shows a compact
**Restore autosave?** prompt.

**Dismiss** hides that prompt for the same autosave. The Scenes tab still lists
the autosave so it can be loaded later.

Share links (`/e/:id`, `/s/:id`, `?scene=`) load their scene and do not show
the prompt.

```bash
node ../../test-harness/creation-context/vercel-sim.mjs &
BASE=http://localhost:3601 node unit.mjs
BASE=http://localhost:3601 node test.mjs
```
