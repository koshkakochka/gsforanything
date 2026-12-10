# Mic (speech-to-text)

Always-on voice uses the Web Speech API only. `test.mjs` installs a mock
`SpeechRecognition` (continuous, interim results, final text sent to chat,
`no-speech` restarts, `not-allowed` stops) and a second page with the API
removed (the Firefox case). Nothing may request Whisper, transformers.js,
or huggingface.co.

    node test.mjs

`vr.mjs` is retired. A headset browser without `SpeechRecognition` disables
the mic; that path is the second page in `test.mjs`.
