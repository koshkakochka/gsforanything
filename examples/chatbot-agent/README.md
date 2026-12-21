# Chatbot external-agent example

Elena is an in-scene chatbot. An external agent (`chatbottest`) is paired on the Chatbots tab and assigned with **Agent for this chatbot**. That pairing is a full session: it can also answer the main Scene chat.

The agent can use the normal GS MCP tools. Main chat and chatbot chat stay on separate channels so they can run in parallel:

- `gs_wait` / `gs_transcript` with `channel=chatbot` see `GS_CHATBOT_TURN`. Omit `channel` to see both main chat and chatbot events.
- `gs_reply`, `gs_send`, and `gs_mirror` default to the main Scene chat. For the Chatbots tab, pass `channel: "chatbot"` and `chatbotId` or `chatbotName`. `gs_mirror` then posts `userText` and `replyText` into that chatbot's thread.
- `gs_chatbot_reply` answers the chatbot and can pass `botId`.
- When a Chatbots message arrives, also post the user line and the chatbot reply in the paired agent's own chat (`deliverTo: ["app_chat"]` on a Grok Bot). Do not answer only inside GS.
- If the agent does not poll, save a webhook with `gs_set_chat_webhook` or the webhook field on that agent. GS POSTs the turn, including `channel`, so the agent can wake, then reply. Pass `secret` when the receiver requires `Authorization: Bearer <secret>`.

## Live check

Against the deployed dev site:

```bash
BASE=https://dev.gsforanything.com node examples/chatbot-agent/test-live.mjs
```

The script opens GS, creates Elena, pairs an agent, and checks:

1. Main chat and Elena's chat both reach the same paired agent, and replies return to the matching window.
2. A Chatbots message is delivered on `channel=chatbot`, and `gs_chatbot_reply` returns to Elena and to Group.
3. A chat webhook wakes the agent for a Chatbots message, and a reply a few seconds later still lands in Elena's chat.
