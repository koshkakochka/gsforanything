# Desktop viewport UI

`core.ui` (`site-source/desktopUi.js`) draws HUD, panels, toasts, and RPG dialogue on a layer above the WebGL canvas. The layer stays up when `#desktop-chat` is minimized, and scene reset / Code tab Apply removes the widgets a block created.

```bash
node test-harness/desktop-ui/test.mjs
```

The script serves `site-source/` itself and drives headless Chrome. It does not call a model.
