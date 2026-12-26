# Show UI button hold-and-drag

    npm install
    node unit.mjs
    # serve site-source, e.g. CLAUDE_API_KEY=fake OPENAI_API_KEY=fake PORT=3488 node server.js
    BASE=https://localhost:3488 node test.mjs

Checks:

- Clamp keeps the button inside a box, including when the box is smaller than the button.
- Saved `{ left, top }` round-trips; junk values are ignored.
- Desktop mouse: a quick click on Show UI restores the menu; hold-and-drag moves the button and does **not** restore the menu; a drop is clamped inside the viewport; the scene camera does not orbit; the placed spot survives hide/show and reload; shrinking the window re-clamps the button on screen.
- Phone touch: a tap restores the menu; hold-and-drag moves the button without restoring the menu or scrolling the page; clamp and persistence match desktop.
