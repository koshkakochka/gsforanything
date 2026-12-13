import { TOOLS } from "virtual:mcp-tools";
import { startMcpDownloadServer } from "./mcpDownloadServer.mjs";

startMcpDownloadServer({
	tools: TOOLS,
	host: "__GS_HOST__",
	token: "__GS_TOKEN__",
	sessionId: "__GS_SESSION__",
});
