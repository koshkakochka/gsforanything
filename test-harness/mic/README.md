# Mic (speech-to-text)

Web Speech API is the primary engine. Whisper Tiny (transformers.js) is the
fallback when `SpeechRecognition` is missing or fails with `network` /
`service-not-allowed`.

`webspeech.mjs` mocks `SpeechRecognition` and asserts that a final phrase is
sent, `no-speech` restarts, `not-allowed` stops, and no Whisper or Hugging
Face request is made. A second page removes the API.

`test.mjs` is the restored Whisper suite. `common.mjs` hides
`SpeechRecognition` so Chrome takes the fallback, then checks download
progress, listening, transcription, VAD, and permission errors. It needs the
fixtures from `make-fixtures.py` and a local GS server:

    python3 make-fixtures.py
    BASE=http://127.0.0.1:3694 node test.mjs

`vr.mjs` is the restored Quest push-to-talk harness (IWER). It also hides
`SpeechRecognition`, so A/X uses Whisper.
