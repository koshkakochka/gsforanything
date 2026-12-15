# GS agent notes

## Settings the chat can change

Every new user-facing setting or menu action must be registered in `site-source/gsSettings.js` (via `registerSetting` / `registerAction` in `site-source/settingsRegistry.js`) in the same change that adds the control.

That registration is what Scene chat uses. The `gs_setting` tool and a fenced `gs-setting` block both call the registry. The entry’s get, set, or run must call the same path the control already uses, so the value is persisted, the on-screen control updates, and validation or clamping stays in one place. A setting that only writes `localStorage` or only handles its own DOM event is invisible to chat.

When you add a control:

1. Register a stable id, a short label, the values it accepts, and aliases a person might say.
2. Point get/set/run at the existing control (dispatch its event, or call the function that event already calls).
3. Do not add a second store or a second apply function for chat.

`gsSettings.js` and `settingsRegistry.js` are browser modules. `worker/sync-public.sh` copies an explicit file list into the Worker assets. A new client module has to be added to that list or the deployed site 404s it.
