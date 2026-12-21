# Chatbot external-agent example

Elena is an in-scene chatbot. A dedicated external agent (`chatbottest`) is paired on the Chatbots tab and assigned with **This chatbot's agent**.

The agent can use the normal GS MCP tools. On a dedicated chatbot pairing, the default scene channel is that chatbot conversation:

- `gs_wait` / `gs_transcript` see `GS_CHATBOT_TURN` even when `channel` is omitted or `scene`.
- `gs_reply`, `gs_send`, and `gs_mirror` show up in Elena's Chatbots conversation.
- `gs_chatbot_reply` still works and can pass `botId`.
- If the agent does not poll, save a webhook with `gs_set_chat_webhook` or the webhook field on that chatbot agent. GS POSTs the chatbot turn so the agent can wake, then reply.

## Live check

Against the deployed dev site:

```bash
BASE=https://dev.gsforanything.com node examples/chatbot-agent/test-live.mjs
```

The script opens GS, creates Elena, pairs a chatbot agent, and checks:

1. `gs_mirror` (`userText` + `replyText`, default channel) appears in Elena's chat and fires `reply`.
2. A Chatbots message is delivered to a `gs_wait` listener, and the agent's `gs_reply` returns to Elena and to Group.
3. A chat webhook wakes the agent for a Chatbots message, and a reply a few seconds later still lands in Elena's chat.
