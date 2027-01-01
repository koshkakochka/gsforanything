import { environmentHdriForRecord, HDRI_FILE_MAX_BYTES, hdriContentType } from "../site-source/sceneHdri.js";
import { normalizeSceneEnvironment } from "../site-source/sceneEnvironment.js";
import { allowExportFromBody, exportAllowed, isSceneOwner, legacyEmbedRedirectPath, newOwnerKey, OWNER_KEY_HEADER, ownerKeyHash, publicSceneRecord } from "../site-source/sceneExportPolicy.js";
import { parseThumbnailPayload, publicThumbnailField, thumbKey, thumbStub } from "../site-source/sceneThumbnail.js";
import { nextEnvironmentHdri, previousThumbKey, previousVersionSnapshot, previousVersionsKey, pushPreviousVersion, splitCommunityUpdate, uploadVersionOf, versionedThumbFields, versionedThumbStub } from "../site-source/sceneRevision.js";
import { descriptionForList, sanitizeDescription, descriptionPayloadTooLarge, createRateLimiter, clientIpFromHeaders } from "../site-source/sceneDescription.js";
import { sanitizeSceneName } from "../site-source/sceneName.js";
import { sanitizeGenre, genreListFields, applyGenreToRecord } from "../site-source/sceneGenre.js";
import { commentsKey, effectiveSceneMode, handleCommunityExtras, listIdentityFields, pageCommunityList, sanitizeDisplayName, stampSceneIdentity, storedSceneMode } from "../site-source/communityComments.js";
import { CHAT_PROMPT_REQUIRED, FIX_CODE_PROMPT, MAX_CUSTOM_PROMPT_CHARS, SYSTEM_PROMPT, THEME_SYSTEM_PROMPT } from "./prompts.js";
import { handleModelGenRequest } from "./modelGenerators/http.js";
import { handleVoiceRequest } from "./voiceApi.js";
import { handleYoutubeRequest } from "./youtubeApi.js";
import { handleImageGenRequest } from "./imageGenApi.js";
import { createAgentHub } from "../site-source/agentHub.js";
import { workerAgentResponse } from "../site-source/agentApi.js";
import { AgentHub } from "./agentHubObject.js";
import { handlePrimaryMcp, mcpToWorkerResponse, memoryMcpStore } from "../site-source/primaryMcp.js";
import { createSecurityExhaustedCache, reviewCommunityUpload, SECURITY_REVIEW_POOL, uploadClientIp } from "./sceneReview.js";
import { chatbotClientIp, chatbotModelText, completePreparedChatbot, prepareChatbotTurn } from "./chatbots.js";
import { providerErrorText, publicBudget, recordProviderUse, refreshProviderRemaining, usageFromProviderBody, BUDGET_PROVIDERS } from "./tokenBudget.js";
import { encodeSseEvent, eventsFromLegacyChat, normalizeAnthropicStream, normalizeGeminiStream, normalizeOpenAIStream, normalizeResponsesStream, normalizeWorkersAiStream, sseHeaders } from "../site-source/llmStream.js";
import { GEMINI_FLASH_MODEL, geminiErrorMessage, geminiRequestBody, geminiUrl, normalizeGeminiResponse } from "../site-source/geminiChat.js";
import { DEFAULT_CLOUD_BACKEND, exposedBackendEntries, resolvePublicBackend } from "../site-source/llmBackends.js";
import { applyAvToMessages, messagesHaveAv, messagesHaveVideo, readUploadBytes, rejectAvIfUnsupported, uploadOpenAIUserFile, validateAvUpload, withVideoTool, AUDIO_FILE_MAX_BYTES, VIDEO_UPLOAD_MAX_BYTES } from "../site-source/chatMedia.js";
import { handleMcpProxy, messagesForProvider, resolveHostDoh, responsesRequest, toolCallsFromAnthropic, toolCallsFromChatCompletion, toolCallsFromResponses, toolsForProvider } from "../site-source/mcpChat.js";
import { adsRequested, applyOfflineScene, collectExternalUrls, generateExpoProject, offlineScenePayload, withInlinedHdri, zipFiles } from "../site-source/expoExport.js";
import { forgetUserScene, handleAuthRequest, readSessionUser, rememberUserScene, sceneOwnedByUser } from "../site-source/userAccounts.js";
import { CHAT_PROMPT_REQUIRED as MCP_CHAT_REQUIRED, FIX_CODE_PROMPT as MCP_FIX_PROMPT, MAX_CUSTOM_PROMPT_CHARS as MCP_MAX_PROMPT, SYSTEM_PROMPT as MCP_SYSTEM_PROMPT, THEME_SYSTEM_PROMPT as MCP_THEME_PROMPT } from "./prompts.js";

export { AgentHub };

// Used only when the AgentHub Durable Object binding is missing (local
// experiments, or a deploy that has not picked up the migration yet).
const memoryAgentHub = createAgentHub({ storeLabel: "memory" });
const memoryMcpSessions = memoryMcpStore();
const memoryMcpStreams = new Map();
const memoryMcpLimit = createRateLimiter({ windowMs: 60_000, max: 120 });

const descriptionPatchLimit = createRateLimiter();
const modelAssetLimit = createRateLimiter({ windowMs: 60_000, max: 60 });
const MODEL_ASSET_ID_RE = /^[a-z0-9]{10,40}$/;
const MODEL_CHUNK_MAX_BYTES = 8 * 1024 * 1024;
const MODEL_FILE_MAX_BYTES = 96 * 1024 * 1024;
const MODEL_CHUNK_MAX_COUNT = 16;

function modelAssetChunkKey(id, index) {
  return `model-asset:${id}:${index}`;
}
function modelAssetMetaKey(id) {
  return `model-asset:${id}:meta`;
}
function newModelAssetId() {
  const bytes = new Uint8Array(8);
  crypto.getRandomValues(bytes);
  return [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");
}

// Hosted Worker for Carl Junior. Local-only HTTPS / self-signed certs / port
// binding from site-source/server.js are intentionally not included: Workers
// terminates TLS and does not listen on a port.
// Static client files are Workers static assets (ASSETS). This module only
// handles /api/*, /primaryMCP (hosted MCP), the /s/:id and /e/:id share
// routes, and redirects the retired /embed/:id route to /s/:id.

const LLM_BACKEND_DEFAULT = DEFAULT_CLOUD_BACKEND;
const OPENAI_MODEL_DEFAULT = "gpt-6-astra";
const OPENAI_SOL_MODEL = "gpt-6.1-sol";
const OPENAI_ASTRA_MODEL = "gpt-6.3-astra";
const FABLE_THINKING_BUDGET = 4096;
const SCENE_ID_RE = /^[A-Za-z0-9_-]{8,40}$/;

// Same as resolveChatPrompt in site-source/server.js: the default Scene chat
// prompt, or the user's custom prompt (Chat → Prompt) plus the required
// technical section, capped at MAX_CUSTOM_PROMPT_CHARS.
function resolveChatPrompt(custom) {
  if (custom == null || custom === "") return { prompt: SYSTEM_PROMPT, custom: false };
  if (typeof custom !== "string") return { error: "systemPrompt must be a string" };
  if (!custom.trim()) return { prompt: SYSTEM_PROMPT, custom: false };
  if (custom.length > MAX_CUSTOM_PROMPT_CHARS) return { error: `Custom prompt is too long (${custom.length} characters, max ${MAX_CUSTOM_PROMPT_CHARS}). Shorten it in Chat → Prompt.` };
  return { prompt: `${custom.trim()}\n\n${CHAT_PROMPT_REQUIRED}`, custom: true };
}

function json(data, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "access-control-allow-origin": "*",
      "access-control-allow-methods": "GET,POST,PUT,PATCH,DELETE,OPTIONS",
      "access-control-allow-headers": "content-type, authorization, x-gs-session-token, x-gs-owner-key, x-gs-force-provider-quota",
      ...extraHeaders,
    },
  });
}

// Backend key -> provider/model/label. Order here is dropdown order (newest/
// best first within each provider). Keys are stable: never rename one.
// model: null on "openai" means env.OPENAI_MODEL || OPENAI_MODEL_DEFAULT.
const BACKENDS = {
  "claude-opus-55": { provider: "claude", model: "claude-opus-5-5", label: "Claude Opus 5.5" },
  "claude-sonnet-55": { provider: "claude", model: "claude-sonnet-5-5", label: "Claude Sonnet 5.5" },
  "claude-haiku-55": { provider: "claude", model: "claude-haiku-5-5", label: "Claude Haiku 5.5" },
  fable: { provider: "claude", model: "claude-fable-5-1", label: "Claude (Fable 5.1)" },
  claude: { provider: "claude", model: "claude-sonnet-5", label: "Claude (Sonnet 5)" },
  "openai-sol": { provider: "openai", model: OPENAI_SOL_MODEL, label: "GPT6.1 Sol" },
  "openai-astra": { provider: "openai", model: OPENAI_ASTRA_MODEL, label: "GPT6.3 Astra", audio: true, video: true },
  "openai-6-sol": { provider: "openai", model: "gpt-6-sol", label: "GPT6 Sol" },
  "openai-luna": { provider: "openai", model: "gpt-6-luna", label: "GPT6 Luna" },
  openai: { provider: "openai", model: null, label: "GPT6 Astra" },
  // xAI Chat Completions (OpenAI-compatible, https://api.x.ai/v1). grok-4.7 is
  // the current flagship; grok-4.3 is the cheaper/faster public option
  // (retired grok-*-fast slugs redirect there). grok-4.7 Fast is not on the public API.
  grok: { provider: "xai", model: "grok-4.7", label: "Grok 4.7" },
  "grok-43": { provider: "xai", model: "grok-4.3", label: "Grok 4.3" },
  // Current Gemini Flash. gemini-2.5-flash is deprecated and routes elsewhere.
  "gemini-flash": { provider: "gemini", model: GEMINI_FLASH_MODEL, label: "Gemini Flash" },
  // Always available. On a hosted page with no cloud keys, this is the
  // first usable entry.
  agent: { provider: "agent", label: "External agent (Claude Code, Grok, …)" },
};

// Public requests only use exposed models. Hidden or unknown ids fall back
// to GPT 6.1 Sol. callLLM still accepts hidden catalog keys for scene review.
function cloudBackend(requested, fallback) {
  return resolvePublicBackend(requested, fallback || LLM_BACKEND_DEFAULT);
}

function callBackend(requested, fallback) {
  const chosen = String(requested || cloudBackend("", fallback)).toLowerCase();
  if (chosen === "ollama") return cloudBackend("", fallback);
  if (chosen === "agent") return "agent";
  if (BACKENDS[chosen]) return chosen;
  return cloudBackend("", fallback);
}

function budgetProvider(backend, env) {
  const chosen = cloudBackend(backend, env?.LLM_BACKEND);
  if (chosen === "agent") return null;
  const entry = BACKENDS[chosen] || BACKENDS[DEFAULT_CLOUD_BACKEND];
  if (entry.provider === "claude") return "anthropic";
  if (entry.provider === "openai" || entry.provider === "xai") return entry.provider;
  if (entry.provider === "gemini") return "google";
  return null;
}

async function accountChatResult(env, backend, result) {
  const provider = budgetProvider(backend, env);
  if (!provider || !result) return;
  try {
    await recordProviderUse(env, provider, {
      usage: result.error ? undefined : result.data?.usage,
      headers: result.headers,
    });
  } catch { /* ledger is best-effort */ }
}

function providerHasKey(provider, env) {
  if (provider === "agent" || provider === "ollama") return true;
  if (provider === "openai") return !!env.OPENAI_API_KEY;
  if (provider === "xai") return !!env.XAI_API_KEY;
  if (provider === "gemini") return !!env.GEMINI_API_KEY;
  return !!env.CLAUDE_API_KEY;
}

function getAvailableBackends(env) {
  const out = {};
  for (const [id, b] of exposedBackendEntries(BACKENDS)) {
    const available = providerHasKey(b.provider, env);
    out[id] = { label: b.label, provider: b.provider, available, ...(b.local ? { local: true } : {}), ...(b.audio ? { audio: true } : {}), ...(b.video ? { video: true } : {}) };
  }
  return out;
}

// Opus 5.5 always thinks, and max_tokens covers thinking plus the answer.
// At the default effort a game spends the chat cap thinking, opens a
// vr-exec block, and stops before the closing fence. Low effort keeps the
// reasoning short, and the higher cap leaves room for the code.
function claudeSampling(model, maxTokens) {
  const isFable = model === "claude-fable-5-1";
  const opus55 = model === "claude-opus-5-5";
  return {
    max_tokens: isFable ? maxTokens + FABLE_THINKING_BUDGET : (opus55 ? Math.max(maxTokens, 32000) : maxTokens),
    ...(model === "claude-sonnet-5" ? { thinking: { type: "disabled" } } : {}),
    ...(isFable ? { thinking: { type: "adaptive" }, output_config: { effort: "medium" } } : {}),
    ...(opus55 ? { output_config: { effort: "low" } } : {}),
  };
}

async function callClaudeAPI(apiKey, systemPrompt, messages, maxTokens, model, tools) {
  const claudeTools = toolsForProvider(tools, "claude");
  const res = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-api-key": apiKey,
      "anthropic-version": "2023-06-01",
    },
    body: JSON.stringify({
      model,
      ...claudeSampling(model, maxTokens),
      system: systemPrompt,
      messages: messagesForProvider(messages, "claude"),
      ...(claudeTools.length ? { tools: claudeTools } : {}),
    }),
  });
  const text = await res.text();
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error(`Invalid JSON response: ${text.slice(0, 200)}`);
  }
  if (res.status >= 400) return { error: true, status: res.status, data: parsed, headers: res.headers };
  const usage = usageFromProviderBody(parsed);
  const toolCalls = toolCallsFromAnthropic(parsed);
  if (toolCalls.length) parsed.toolCalls = toolCalls;
  if (Array.isArray(parsed.content)) {
    const textBlock = parsed.content.find((b) => b.type === "text");
    if (textBlock && parsed.content[0] !== textBlock) {
      parsed.content = [textBlock, ...parsed.content.filter((b) => b !== textBlock)];
    }
  }
  if (usage) parsed.usage = usage;
  return { error: false, data: parsed, headers: res.headers };
}

async function callOpenAICompatibleAPI(apiKey, systemPrompt, messages, maxTokens, model, hostname, tools) {
  const label = hostname === "api.x.ai" ? "xAI" : "OpenAI";
  const openaiTools = toolsForProvider(tools, "openai");
  const res = await fetch(`https://${hostname}/v1/chat/completions`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model,
      max_completion_tokens: maxTokens,
      messages: [
        { role: "system", content: systemPrompt },
        ...messagesForProvider(messages, "openai"),
      ],
      ...(openaiTools.length ? { tools: openaiTools, tool_choice: "auto" } : {}),
    }),
  });
  const text = await res.text();
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error(`Invalid JSON response from ${label}: ${text.slice(0, 200)}`);
  }
  if (res.status >= 400) {
    return { error: true, status: res.status, data: { error: { message: parsed.error?.message || text } }, headers: res.headers };
  }
  const toolCalls = toolCallsFromChatCompletion(parsed);
  const answer = parsed.choices?.[0]?.message?.content || "";
  const usage = usageFromProviderBody(parsed);
  return { error: false, data: { content: [{ text: answer }], ...(usage ? { usage } : {}), ...(toolCalls.length ? { toolCalls } : {}) }, headers: res.headers };
}

async function callOpenAIResponses(apiKey, systemPrompt, messages, maxTokens, model, tools) {
  const { input, tools: flatTools } = responsesRequest(systemPrompt, messages, tools);
  const res = await fetch("https://api.openai.com/v1/responses", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model,
      max_output_tokens: maxTokens,
      reasoning: { effort: "low" },
      input,
      tools: withVideoTool([...(flatTools || []), ...((tools || []).filter((tool) => tool && tool.type === "video_read"))], messages),
    }),
  });
  const text = await res.text();
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error(`Invalid JSON response from OpenAI: ${text.slice(0, 200)}`);
  }
  if (res.status >= 400) {
    return { error: true, status: res.status, data: { error: { message: parsed.error?.message || text } }, headers: res.headers };
  }
  const { text: answer, toolCalls } = toolCallsFromResponses(parsed);
  const usage = usageFromProviderBody(parsed);
  return { error: false, data: { content: [{ text: answer }], ...(usage ? { usage } : {}), ...(toolCalls.length ? { toolCalls } : {}) }, headers: res.headers };
}

async function callGeminiAPI(apiKey, systemPrompt, messages, maxTokens, model, tools) {
  const res = await fetch(geminiUrl(model, false), {
    method: "POST",
    headers: { "content-type": "application/json", "x-goog-api-key": apiKey },
    body: JSON.stringify(geminiRequestBody(systemPrompt, messages, maxTokens, tools)),
  });
  const text = await res.text();
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error(`Invalid JSON response from Gemini: ${text.slice(0, 200)}`);
  }
  if (res.status >= 400) {
    return { error: true, status: res.status, data: { error: { message: geminiErrorMessage(parsed, text) } }, headers: res.headers };
  }
  return { error: false, data: normalizeGeminiResponse(parsed), headers: res.headers };
}

function openaiNeedsResponses(messages, tools) {
  return (Array.isArray(tools) && tools.length) || messagesHaveAv(messages) || messagesHaveVideo(messages);
}

function callOpenAIAPI(apiKey, systemPrompt, messages, maxTokens, model, tools) {
  // GPT-6 Astra and GPT-6.1 Sol reject function tools on Chat Completions.
  // Audio and video also go through Responses, matching OpenAI's Astra docs.
  const mediaMessages = applyAvToMessages(messages);
  const mediaTools = withVideoTool(tools, mediaMessages);
  if (openaiNeedsResponses(mediaMessages, mediaTools)) return callOpenAIResponses(apiKey, systemPrompt, mediaMessages, maxTokens, model, mediaTools);
  return callOpenAICompatibleAPI(apiKey, systemPrompt, mediaMessages, maxTokens, model, "api.openai.com");
}

function callXaiAPI(apiKey, systemPrompt, messages, maxTokens, model, tools) {
  return callOpenAICompatibleAPI(apiKey, systemPrompt, messages, maxTokens, model, "api.x.ai", tools);
}

function callLLM(env, systemPrompt, messages, maxTokens, backend, tools, options) {
  const toolDefs = Array.isArray(tools) ? tools : [];
  if (toolDefs.length) {
    systemPrompt += "\n\nMCP tools are available. Call one when it helps answer. Scene changes still go in a vr-exec block. Do not invent tool results.";
  }
  const chosen = callBackend(backend, env.LLM_BACKEND);
  if (chosen === "agent") {
    return Promise.resolve({
      error: true,
      status: 400,
      data: { error: { message: "External agent mode does not call a cloud model. Pair an agent at /api/agent and post its reply to the session." } },
    });
  }
  const avError = rejectAvIfUnsupported(chosen, messages);
  if (avError) {
    return Promise.resolve({ error: true, status: 400, data: { error: { message: avError } } });
  }
  // Unknown keys fall back to GPT 6.1 Sol.
  const entry = BACKENDS[chosen] || BACKENDS[DEFAULT_CLOUD_BACKEND];
  if (entry.provider === "openai") {
    if (!env.OPENAI_API_KEY) {
      return Promise.resolve({ error: true, status: 400, data: { error: { message: "OPENAI_API_KEY is not configured on the server." } } });
    }
    const model = entry.model || env.OPENAI_MODEL || OPENAI_MODEL_DEFAULT;
    return callOpenAIAPI(env.OPENAI_API_KEY, systemPrompt, messages, maxTokens, model, toolDefs);
  }
  if (entry.provider === "xai") {
    if (!env.XAI_API_KEY) {
      return Promise.resolve({ error: true, status: 400, data: { error: { message: "XAI_API_KEY is not configured on the server." } } });
    }
    return callXaiAPI(env.XAI_API_KEY, systemPrompt, messages, maxTokens, entry.model, toolDefs);
  }
  if (entry.provider === "gemini") {
    if (!env.GEMINI_API_KEY) {
      return Promise.resolve({ error: true, status: 400, data: { error: { message: "GEMINI_API_KEY is not configured on the server." } } });
    }
    return callGeminiAPI(env.GEMINI_API_KEY, systemPrompt, messages, maxTokens, entry.model, toolDefs);
  }
  if (!env.CLAUDE_API_KEY) {
    return Promise.resolve({ error: true, status: 400, data: { error: { message: "CLAUDE_API_KEY is not configured on the server." } } });
  }
  const model = entry.model;
  return callClaudeAPI(env.CLAUDE_API_KEY, systemPrompt, messages, maxTokens, model, toolDefs);
}

// Dev can force one provider to answer with an out-of-credits body so the
// next provider has to run the real check. Production ignores the header.
// A Worker subrequest to its own host can fail. Static files on this host
// are read from ASSETS instead. Every other https URL uses a normal fetch.
function remoteSourceFetch(env, request) {
  return async (url, init) => {
    try {
      const target = new URL(url);
      const here = new URL(request.url);
      if (env?.ASSETS && target.host === here.host) {
        return env.ASSETS.fetch(new Request(target.href, { method: "GET" }));
      }
    } catch { /* fall through to the public fetch */ }
    return fetch(url, init);
  };
}

function communityReviewCall(env, request) {
  const force = env?.GS_ENV === "dev" ? String(request.headers.get("x-gs-force-provider-quota") || "").toLowerCase() : "";
  const llm = (reviewEnv, systemPrompt, messages, maxTokens, backend, tools, options) => {
    const slot = SECURITY_REVIEW_POOL.find((item) => item.backend === backend);
    if (force && slot?.provider === force) {
      return Promise.resolve({
        error: false,
        status: 200,
        data: { content: [{ text: "You have no credits remaining. Add credits to continue using the API at https://platform.openai.com/settings/organization/billing/." }] },
      });
    }
    return callLLM(reviewEnv, systemPrompt, messages, maxTokens, backend, tools, { ...(options || {}), securityReview: true });
  };
  return {
    llm,
    options: {
      recordLedger: !force,
    },
  };
}

function withUsage(body, parsed) {
  const usage = usageFromProviderBody(parsed);
  return usage ? { ...body, usage } : body;
}

function normalizedAnthropic(parsed) {
  const toolCalls = toolCallsFromAnthropic(parsed);
  const text = Array.isArray(parsed?.content) ? parsed.content.filter((block) => block && block.type === "text" && block.text).map((block) => block.text).join("") : "";
  return withUsage({ content: [{ text }], ...(toolCalls.length ? { toolCalls } : {}) }, parsed);
}

function normalizedOpenAI(parsed) {
  const toolCalls = toolCallsFromChatCompletion(parsed);
  const answer = parsed?.choices?.[0]?.message?.content || "";
  return withUsage({ content: [{ text: answer }], ...(toolCalls.length ? { toolCalls } : {}) }, parsed);
}

async function classifyStreamResponse(res, kind) {
  if (!res.ok) {
    const text = await res.text();
    let parsed = null;
    try { parsed = JSON.parse(text); } catch { parsed = null; }
    const message = providerErrorText(parsed, text) || `API error: ${res.status}`;
    return { error: true, status: res.status, data: { error: { message: String(message).slice(0, 300) } }, headers: res.headers };
  }
  const ct = (res.headers.get("content-type") || "").toLowerCase();
  if (ct.includes("application/json") && !ct.includes("text/event-stream")) {
    const parsed = await res.json();
    const normalized = kind === "anthropic" ? normalizedAnthropic(parsed) : kind === "responses" ? normalizedResponses(parsed) : kind === "gemini" ? normalizeGeminiResponse(parsed) : normalizedOpenAI(parsed);
    return { legacy: eventsFromLegacyChat(normalized), headers: res.headers };
  }
  return { kind, response: res, headers: res.headers };
}

function normalizedResponses(parsed) {
  const { text, toolCalls } = toolCallsFromResponses(parsed);
  return withUsage({ content: [{ text: text || "" }], ...(toolCalls.length ? { toolCalls } : {}) }, parsed);
}

async function fetchOpenAIStream(apiKey, systemPrompt, messages, maxTokens, model, hostname, tools, signal) {
  const openaiTools = toolsForProvider(tools, "openai");
  const res = await fetch(`https://${hostname}/v1/chat/completions`, {
    method: "POST",
    signal,
    headers: {
      "content-type": "application/json",
      authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model,
      max_completion_tokens: maxTokens,
      stream: true,
      ...(hostname === "api.openai.com" ? { stream_options: { include_usage: true } } : {}),
      messages: [
        { role: "system", content: systemPrompt },
        ...messagesForProvider(messages, "openai"),
      ],
      ...(openaiTools.length ? { tools: openaiTools, tool_choice: "auto" } : {}),
    }),
  });
  return classifyStreamResponse(res, "openai");
}

async function fetchOpenAIResponsesStream(apiKey, systemPrompt, messages, maxTokens, model, tools, signal) {
  const { input, tools: flatTools } = responsesRequest(systemPrompt, messages, tools);
  const res = await fetch("https://api.openai.com/v1/responses", {
    method: "POST",
    signal,
    headers: {
      "content-type": "application/json",
      authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model,
      max_output_tokens: maxTokens,
      reasoning: { effort: "low" },
      stream: true,
      input,
      tools: withVideoTool([...(flatTools || []), ...((tools || []).filter((tool) => tool && tool.type === "video_read"))], messages),
    }),
  });
  return classifyStreamResponse(res, "responses");
}

async function fetchGeminiStream(apiKey, systemPrompt, messages, maxTokens, model, tools, signal) {
  const res = await fetch(geminiUrl(model, true), {
    method: "POST",
    signal,
    headers: { "content-type": "application/json", "x-goog-api-key": apiKey },
    body: JSON.stringify(geminiRequestBody(systemPrompt, messages, maxTokens, tools)),
  });
  return classifyStreamResponse(res, "gemini");
}

async function fetchAnthropicStream(apiKey, systemPrompt, messages, maxTokens, model, tools, signal) {
  const claudeTools = toolsForProvider(tools, "claude");
  const res = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    signal,
    headers: {
      "content-type": "application/json",
      "x-api-key": apiKey,
      "anthropic-version": "2023-06-01",
    },
    body: JSON.stringify({
      model,
      ...claudeSampling(model, maxTokens),
      stream: true,
      system: systemPrompt,
      messages: messagesForProvider(messages, "claude"),
      ...(claudeTools.length ? { tools: claudeTools } : {}),
    }),
  });
  return classifyStreamResponse(res, "anthropic");
}

// Opens a provider stream. JSON from a provider that ignored stream:true is
// converted into the same events so the client still finishes the turn.
async function openChatStream(env, systemPrompt, messages, maxTokens, backend, tools, signal) {
  const toolDefs = Array.isArray(tools) ? tools : [];
  if (toolDefs.length) {
    systemPrompt += "\n\nMCP tools are available. Call one when it helps answer. Scene changes still go in a vr-exec block. Do not invent tool results.";
  }
  const chosen = callBackend(backend, env.LLM_BACKEND);
  if (chosen === "agent") return callLLM(env, systemPrompt, messages, maxTokens, chosen, []);
  const avError = rejectAvIfUnsupported(chosen, messages);
  if (avError) return { error: true, status: 400, data: { error: { message: avError } } };
  const entry = BACKENDS[chosen] || BACKENDS[DEFAULT_CLOUD_BACKEND];
  if (entry.provider === "openai") {
    if (!env.OPENAI_API_KEY) return { error: true, status: 400, data: { error: { message: "OPENAI_API_KEY is not configured on the server." } } };
    const model = entry.model || env.OPENAI_MODEL || OPENAI_MODEL_DEFAULT;
    const mediaMessages = applyAvToMessages(messages);
    const mediaTools = withVideoTool(toolDefs, mediaMessages);
    if (openaiNeedsResponses(mediaMessages, mediaTools)) return fetchOpenAIResponsesStream(env.OPENAI_API_KEY, systemPrompt, mediaMessages, maxTokens, model, mediaTools, signal);
    return fetchOpenAIStream(env.OPENAI_API_KEY, systemPrompt, mediaMessages, maxTokens, model, "api.openai.com", [], signal);
  }
  if (entry.provider === "xai") {
    if (!env.XAI_API_KEY) return { error: true, status: 400, data: { error: { message: "XAI_API_KEY is not configured on the server." } } };
    return fetchOpenAIStream(env.XAI_API_KEY, systemPrompt, messages, maxTokens, entry.model, "api.x.ai", toolDefs, signal);
  }
  if (entry.provider === "gemini") {
    if (!env.GEMINI_API_KEY) return { error: true, status: 400, data: { error: { message: "GEMINI_API_KEY is not configured on the server." } } };
    return fetchGeminiStream(env.GEMINI_API_KEY, systemPrompt, messages, maxTokens, entry.model, toolDefs, signal);
  }
  if (!env.CLAUDE_API_KEY) return { error: true, status: 400, data: { error: { message: "CLAUDE_API_KEY is not configured on the server." } } };
  return fetchAnthropicStream(env.CLAUDE_API_KEY, systemPrompt, messages, maxTokens, entry.model, toolDefs, signal);
}

function sseResponse(source, abort, request, env, provider) {
  const encoder = new TextEncoder();
  const onAbort = () => abort.abort();
  request.signal.addEventListener("abort", onAbort);
  const body = new ReadableStream({
    async start(controller) {
      let usage = null;
      try {
        const events = source.legacy
          ? source.legacy
          : source.kind === "anthropic"
            ? normalizeAnthropicStream(source.response.body, abort.signal)
            : source.kind === "responses"
              ? normalizeResponsesStream(source.response.body, abort.signal)
            : source.kind === "workers"
              ? normalizeWorkersAiStream(source.response.body, abort.signal)
            : source.kind === "gemini"
              ? normalizeGeminiStream(source.response.body, abort.signal)
              : normalizeOpenAIStream(source.response.body, abort.signal);
        for await (const event of events) {
          if (event?.type === "done" && event.usage) usage = event.usage;
          controller.enqueue(encoder.encode(encodeSseEvent(event)));
        }
      } catch (err) {
        if (err?.name !== "AbortError") {
          const message = String(err.message || err).slice(0, 300);
          try { controller.enqueue(encoder.encode(encodeSseEvent({ type: "error", message }))); } catch { /* closed */ }
        }
      } finally {
        try {
          if (provider) await recordProviderUse(env, provider, { usage, headers: source.headers });
        } catch { /* ledger is best-effort */ }
        request.signal.removeEventListener("abort", onAbort);
        try { controller.close(); } catch { /* closed */ }
      }
    },
    cancel() { abort.abort(); },
  });
  return new Response(body, { headers: { ...sseHeaders(), "access-control-allow-origin": "*" } });
}

async function streamChat(env, { prompt, messages, maxTokens, backend, tools }, request) {
  const abort = new AbortController();
  const onAbort = () => abort.abort();
  request.signal.addEventListener("abort", onAbort);
  try {
    const opened = await openChatStream(env, prompt, messages, maxTokens, backend, tools, abort.signal);
    const provider = budgetProvider(backend, env);
    if (opened.error) {
      await accountChatResult(env, backend, opened);
      return json({ error: opened.data?.error?.message || `API error: ${opened.status}` }, opened.status || 500);
    }
    return sseResponse(opened, abort, request, env, provider);
  } catch (err) {
    if (err?.name === "AbortError") return new Response(null, { status: 499 });
    return json({ error: err.message || "The model stream failed." }, 500);
  } finally {
    request.signal.removeEventListener("abort", onAbort);
  }
}

async function streamPreparedChatbot(env, prepared, request) {
  const abort = new AbortController();
  const onAbort = () => abort.abort();
  request.signal.addEventListener("abort", onAbort);
  try {
    if (prepared.workersModel && env?.AI && typeof env.AI.run === "function") {
      try {
        const out = await env.AI.run(prepared.workersModel, {
          messages: [{ role: "system", content: prepared.systemPrompt }, ...prepared.messages],
          max_tokens: 400,
          stream: true,
        });
        const readable = out && typeof out.getReader === "function" ? out : (out?.body && typeof out.body.getReader === "function" ? out.body : null);
        if (readable) return sseResponse({ kind: "workers", response: { body: readable } }, abort, request);
        const text = chatbotModelText(out).trim();
        if (!text) return json({ error: "The chatbot model returned nothing." }, 502);
        return sseResponse({ legacy: eventsFromLegacyChat({ text: text.slice(0, 4000) }) }, abort, request);
      } catch (err) {
        if (err?.name === "AbortError") return new Response(null, { status: 499 });
        return null;
      }
    }
    const mediaTurn = (prepared.messages || []).some((message) => Array.isArray(message.content) && message.content.some((part) => part?.type === "input_audio" || part?.type === "input_video_reference"));
    const opened = await openChatStream(env, prepared.systemPrompt, prepared.messages, mediaTurn ? 4096 : 600, prepared.backend, prepared.tools, abort.signal);
    if (opened.error) {
      await accountChatResult(env, prepared.backend, opened);
      return json({ error: String(opened.data?.error?.message || "The chatbot model failed.").slice(0, 300) }, opened.status || 502);
    }
    return sseResponse(opened, abort, request, env, budgetProvider(prepared.backend, env));
  } catch (err) {
    if (err?.name === "AbortError") return new Response(null, { status: 499 });
    return null;
  } finally {
    request.signal.removeEventListener("abort", onAbort);
  }
}

function newSceneId() {
  const bytes = new Uint8Array(4);
  crypto.getRandomValues(bytes);
  const hex = [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");
  return Date.now().toString(36) + hex;
}

function createdAtGuessFromId(id) {
  if (!id || id.length <= 8) return null;
  const tsPart = id.slice(0, -8);
  const ms = parseInt(tsPart, 36);
  if (!Number.isFinite(ms) || ms < 1e12 || ms > 4e12) return null;
  return new Date(ms).toISOString();
}

function requestOrigin(request) {
  return new URL(request.url).origin;
}

function sceneUrls(request, id) {
  const origin = requestOrigin(request);
  return { id, editorUrl: `${origin}/e/${id}`, viewUrl: `${origin}/s/${id}` };
}

function requireStore(env) {
  if (!env.SCENES) return json({ error: "Community uploads aren't configured on this server (no Blob store linked)." }, 501);
  return null;
}

async function readJsonBody(request) {
  const text = await request.text();
  if (!text) return {};
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

async function kvGetJson(env, key) {
  const raw = await env.SCENES.get(key);
  if (!raw) return null;
  return JSON.parse(raw);
}

async function readIndex(env, key) {
  return (await kvGetJson(env, key)) || [];
}

async function saveCommunityThumbnail(env, id, record, parsed, mode) {
  const had = !!(record.thumbnail && record.thumbnail.stored === "separate");
  const rev = had ? (Number(record.thumbnail && record.thumbnail.rev) || 0) + 1 : 0;
  await env.SCENES.put(thumbKey(id), parsed.bytes, { metadata: { contentType: parsed.contentType, size: parsed.bytes.byteLength, mode } });
  const extra = { contentType: parsed.contentType, size: parsed.bytes.byteLength, mode };
  if (rev > 0) extra.rev = rev;
  record.thumbnail = thumbStub(id, extra);
  if (!storedSceneMode(record)) record.sceneMode = mode;
  stampSceneIdentity(record);
  await env.SCENES.put(`cs:${id}`, JSON.stringify(record));
  const index = await readIndex(env, "cs-index");
  const next = index.map((s) => s.id === id ? { ...s, hasThumbnail: true, thumbRev: rev, sceneMode: storedSceneMode(record) || mode } : s);
  await env.SCENES.put("cs-index", JSON.stringify(next));
  const fields = versionedThumbFields(id, true, record.version, rev);
  return { thumbUrl: fields.thumbUrl, thumbRev: rev };
}

async function deleteCommunitySceneAssets(env, id) {
  await env.SCENES.delete(`cs:${id}`);
  await env.SCENES.delete(contextKey(id));
  await env.SCENES.delete(thumbKey(id));
  await env.SCENES.delete(hdriKey(id));
  await env.SCENES.delete(previousVersionsKey(id));
  await env.SCENES.delete(commentsKey(id));
  const thumbs = await env.SCENES.list({ prefix: `scene:${id}:thumb` });
  for (const k of thumbs.keys || []) await env.SCENES.delete(k.name);
  const index = await readIndex(env, "cs-index");
  await env.SCENES.put("cs-index", JSON.stringify(index.filter((s) => s.id !== id)));
}

// Keep the last few replaced copies beside the record (not inside it, so a
// GET stays one scene). Thumbnail bytes are small enough to copy; creation
// context and HDRI files are not.
async function archiveCommunityVersion(env, id, record) {
  const snap = previousVersionSnapshot(record);
  if (snap.hasThumbnail) {
    const { value, metadata } = await env.SCENES.getWithMetadata(thumbKey(id), "arrayBuffer");
    if (value) {
      const key = previousThumbKey(id, snap.version);
      await env.SCENES.put(key, value, { metadata: metadata || { contentType: "image/jpeg" } });
      snap.thumbKey = key;
    } else snap.hasThumbnail = false;
  }
  let raw = [];
  try { raw = (await kvGetJson(env, previousVersionsKey(id))) || []; } catch { raw = []; }
  const { history, dropped } = pushPreviousVersion(raw, snap);
  await env.SCENES.put(previousVersionsKey(id), JSON.stringify(history));
  for (const old of dropped) {
    if (old && old.thumbKey) await env.SCENES.delete(old.thumbKey);
  }
}

function listItemTimestamps(meta) {
  const updatedAt = meta.updatedAt || meta.uploadedAt || null;
  const createdAt = meta.createdAt || createdAtGuessFromId(meta.id) || updatedAt;
  return { createdAt, updatedAt };
}

function sanitizeThemePayload(body) {
  const name = sanitizeSceneName(body?.name);
  const cssVars = body?.cssVars && typeof body.cssVars === "object" && !Array.isArray(body.cssVars) ? body.cssVars : null;
  if (!cssVars || Object.keys(cssVars).length === 0) return { error: "Invalid theme: cssVars object required" };
  const cleaned = {};
  for (const [k, v] of Object.entries(cssVars)) {
    if (typeof k !== "string" || !k.startsWith("--")) continue;
    if (typeof v !== "string") continue;
    cleaned[k.slice(0, 64)] = String(v).slice(0, 500);
  }
  if (Object.keys(cleaned).length === 0) return { error: "Invalid theme: no usable cssVars" };
  let customCSS = "";
  if (typeof body.customCSS === "string") customCSS = body.customCSS.slice(0, 8000);
  return { name, cssVars: cleaned, customCSS };
}

// Creation context (chat log + info log) uploaded with a community scene as
// `creationContext` = { format, version, encoding, data, summary }. Stored
// under its own KV key so the scene record and list stay small; the record
// keeps a stub pointing at GET /api/community-scenes/:id/context (lazy load).
// KV values max out at 25 MiB; the client keeps the encoded context under 3 MB.
const CONTEXT_FORMAT = "gs-creation-context";
const CONTEXT_MAX_CHARS = 20 * 1024 * 1024;
const contextKey = (id) => `scene:${id}:context`;
const hdriKey = (id) => `scene:${id}:hdri`;
const HDRI_UPLOAD_WINDOW_MS = 15 * 60 * 1000;

function validCreationContext(cc) {
  return !!(cc && typeof cc === "object" && cc.format === CONTEXT_FORMAT &&
    (cc.encoding === "gzip-base64" ? typeof cc.data === "string" : cc.encoding === "json" && cc.data && typeof cc.data === "object"));
}

function contextStub(cc, id, extra = {}) {
  return {
    format: CONTEXT_FORMAT,
    version: cc.version || 1,
    encoding: cc.encoding,
    stored: "separate",
    url: `/api/community-scenes/${id}/context`,
    summary: cc.summary && typeof cc.summary === "object" ? cc.summary : null,
    ...extra,
  };
}

async function handleApi(request, env) {
  const url = new URL(request.url);
  const path = url.pathname.replace(/\/+$/, "") || "/";
  const method = request.method.toUpperCase();

  if (method === "OPTIONS") return json({ ok: true });

  if (path.startsWith("/api/auth/") || path === "/api/my-scenes") {
    const missing = requireStore(env);
    if (missing) return missing;
    return handleAuthRequest(request, env, env.SCENES);
  }

  if (method === "GET" && path === "/api/export-expo") {
    const missing = requireStore(env);
    if (missing) return missing;
    const id = (url.searchParams.get("id") || "").trim();
    if (!SCENE_ID_RE.test(id)) return json({ error: "Scene not found" }, 404);
    const record = await kvGetJson(env, `cs:${id}`);
    if (!record) return json({ error: "Scene not found" }, 404);
    if (!exportAllowed(record)) return json({ error: "The creator of this scene turned off exports." }, 403);
    const mode = url.searchParams.get("mode") === "online" ? "online" : "offline";
    let offlineHtml = "";
    let externalUrls = [];
    if (mode === "offline") {
      if (!env.ASSETS) return json({ error: "Offline player is not available." }, 503);
      const assetUrl = new URL(request.url);
      assetUrl.pathname = "/offline-player.html";
      assetUrl.search = "";
      const templateRes = await env.ASSETS.fetch(new Request(assetUrl, { method: "GET" }));
      if (!templateRes.ok) return json({ error: "Offline player is not available." }, 503);
      let scene = offlineScenePayload(publicSceneRecord(record), id);
      const hdri = scene.environmentHdri;
      if (hdri && hdri.kind === "file") {
        try {
          const stored = await env.SCENES.get(hdriKey(id), "arrayBuffer");
          if (stored) scene = withInlinedHdri(scene, new Uint8Array(stored), hdriContentType(hdri.format));
        } catch { /* keep going and note the URL below */ }
      } else if (hdri && hdri.kind === "url" && /^https?:\/\//i.test(hdri.url || "")) {
        try {
          const hdriRes = await fetch(hdri.url);
          if (hdriRes.ok) {
            const bytes = new Uint8Array(await hdriRes.arrayBuffer());
            if (bytes.byteLength && bytes.byteLength <= 8 * 1024 * 1024) {
              scene = withInlinedHdri(scene, bytes, hdriRes.headers.get("content-type") || hdriContentType(hdri.format));
            }
          }
        } catch { /* external HDRI stays listed in the README */ }
      }
      externalUrls = collectExternalUrls(scene).filter((item) => !item.startsWith("data:"));
      const chatbotApi = url.searchParams.get("chatbotApi") || requestOrigin(request);
      const applied = applyOfflineScene(await templateRes.text(), scene, chatbotApi);
      if (applied.error) return json({ error: applied.error }, 500);
      offlineHtml = applied.html;
    }
    const generated = generateExpoProject({
      id,
      origin: requestOrigin(request),
      name: url.searchParams.get("name") || record.name || "GS Scene",
      orientation: url.searchParams.get("orientation") || "default",
      includeAds: adsRequested(url.searchParams.get("ads")),
      mode,
      offlineHtml,
      externalUrls,
      chatbotApiBase: url.searchParams.get("chatbotApi") || requestOrigin(request),
    });
    if (generated.error) return json({ error: generated.error }, 400);
    const zip = zipFiles(generated.files);
    return new Response(zip, {
      headers: {
        "content-type": "application/zip",
        "content-disposition": `attachment; filename="${url.searchParams.get("flat") === "1" ? "expo.zip" : `${generated.options.slug}-expo.zip`}"`,
        "cache-control": "no-store",
        "access-control-allow-origin": "*",
      },
    });
  }

  if (path === "/api/agent" || path.startsWith("/api/agent/")) {
    // Discovery is answered here, from this script. Session traffic still goes
    // to the AgentHub Durable Object. An active object can keep running the
    // previous script for a few minutes after deploy, so GET /api/agent must
    // not depend on that object to describe scene and theme channels.
    if (method === "GET" && path === "/api/agent") {
      const storeLabel = env.AGENT_HUB ? "durable-object" : "memory";
      return workerAgentResponse({ storeLabel }, request, { ephemeral: !env.AGENT_HUB, env });
    }
    if (env.AGENT_HUB) {
      const id = env.AGENT_HUB.idFromName("gs-agent-hub");
      return env.AGENT_HUB.get(id).fetch(request);
    }
    return workerAgentResponse(memoryAgentHub, request, { ephemeral: true, env });
  }

  if (path === "/api/voice" || path === "/api/tts" || path === "/api/tts/voices" || path === "/api/stt") {
    let body = {};
    if (method === "POST") {
      body = await readJsonBody(request);
      if (body == null) return json({ error: "Invalid JSON" }, 400);
    }
    let result;
    try {
      result = await handleVoiceRequest({
        method,
        path,
        body,
        env,
        clientIp: uploadClientIp(request),
      });
    } catch {
      return json({ error: "Voice request failed." }, 500);
    }
    if (result.bytes) return new Response(result.bytes, { status: result.status, headers: result.headers });
    return json(result.json, result.status);
  }

  if (path === "/api/model-gen" || path.startsWith("/api/model-gen/")) {
    const body = method === "POST" ? await readJsonBody(request) : {};
    if (method === "POST" && body == null) return json({ error: "Invalid JSON" }, 400);
    let result;
    try {
      result = await handleModelGenRequest({
        method,
        path,
        body,
        origin: requestOrigin(request),
        env,
        clientIp: uploadClientIp(request),
      });
    } catch {
      return json({ error: "Model generator failed." }, 500);
    }
    if (result.bytes) return new Response(result.bytes, { status: result.status, headers: result.headers });
    return json(result.json, result.status);
  }

  if (path === "/api/youtube" || path.startsWith("/api/youtube/")) {
    let body = {};
    if (method === "POST") {
      body = await readJsonBody(request);
      if (body == null) return json({ error: "Invalid JSON" }, 400);
    }
    let result;
    try {
      result = await handleYoutubeRequest({
        method,
        path,
        query: Object.fromEntries(url.searchParams),
        body,
        env,
        clientIp: uploadClientIp(request),
      });
    } catch {
      return json({ error: "YouTube request failed." }, 500);
    }
    return json(result.json, result.status);
  }

  if (path === "/api/image-gen" || path.startsWith("/api/image-gen/")) {
    let body = {};
    if (method === "POST") {
      body = await readJsonBody(request);
      if (body == null) return json({ error: "Invalid JSON" }, 400);
    }
    let result;
    try {
      result = await handleImageGenRequest({
        method,
        path,
        body,
        env,
        clientIp: uploadClientIp(request),
      });
    } catch {
      return json({ error: "Image generation failed." }, 500);
    }
    return json(result.json, result.status);
  }

  if (method === "GET" && path === "/api/backends") {
    return json({
      backends: getAvailableBackends(env),
      default: cloudBackend(env.LLM_BACKEND, LLM_BACKEND_DEFAULT),
    });
  }

  if (path === "/api/token-budget" && method === "GET") {
    try { await refreshProviderRemaining(env); }
    catch { /* show the last saved remaining amounts if a probe throws */ }
    const report = await publicBudget(env, request, getAvailableBackends(env));
    return json(report, 200, { "cache-control": "no-store" });
  }

  if (path === "/api/token-budget" && method === "POST") {
    const admin = env.TOKEN_BUDGET_ADMIN;
    if (!admin) return json({ error: "Budget admin is not configured." }, 404);
    const got = request.headers.get("x-gs-budget-admin") || "";
    if (got.length !== String(admin).length) return json({ error: "Unauthorized" }, 401);
    let diff = 0;
    for (let i = 0; i < got.length; i++) diff |= got.charCodeAt(i) ^ String(admin).charCodeAt(i);
    if (diff !== 0) return json({ error: "Unauthorized" }, 401);
    const body = await readJsonBody(request);
    if (!body || !BUDGET_PROVIDERS.includes(body.provider)) return json({ error: "provider must be anthropic, openai, xai, or google" }, 400);
    await recordProviderUse(env, body.provider, { resetUsed: !!body.resetUsed });
    const report = await publicBudget(env, request, getAvailableBackends(env));
    return json(report);
  }

  if (method === "POST" && path === "/api/mcp/proxy") {
    const body = await readJsonBody(request);
    if (body == null) return json({ error: "Invalid JSON" }, 400);
    const result = await handleMcpProxy(body, { production: true, resolveAddresses: resolveHostDoh });
    return json(result.json, result.status);
  }

  if (method === "GET" && path === "/api/prompts") {
    return json({
      systemPrompt: SYSTEM_PROMPT,
      fixCodePrompt: FIX_CODE_PROMPT,
      themePrompt: THEME_SYSTEM_PROMPT,
      chatPromptRequired: CHAT_PROMPT_REQUIRED,
      maxCustomPromptChars: MAX_CUSTOM_PROMPT_CHARS,
    });
  }

  // Read-only relay for public p5.js web editor sketches (same as server.js
  // GET /api/p5-editor/:user/:id). editor.p5js.org sends no CORS headers, so
  // the browser can't fetch it directly. Only this one public project-JSON
  // endpoint on editor.p5js.org is reachable; username and id are validated.
  const p5EditorMatch = path.match(/^\/api\/p5-editor\/([^/]+)\/([^/]+)$/);
  if (method === "GET" && p5EditorMatch) {
    let user, id;
    try { user = decodeURIComponent(p5EditorMatch[1]); id = decodeURIComponent(p5EditorMatch[2]); } catch { user = id = ""; }
    if (!/^[A-Za-z0-9_.-]{1,64}$/.test(user) || !/^[A-Za-z0-9_-]{1,64}$/.test(id)) {
      return json({ error: "Invalid p5 editor username or sketch id" }, 400);
    }
    try {
      const upstream = await fetch(`https://editor.p5js.org/editor/${encodeURIComponent(user)}/projects/${encodeURIComponent(id)}`, {
        headers: { Accept: "application/json" },
        signal: AbortSignal.timeout(15000),
      });
      if (upstream.status === 404) return json({ error: "Sketch not found", notFound: true }, 404);
      if (!upstream.ok) return json({ error: `p5 editor returned HTTP ${upstream.status}` }, 502);
      const data = await upstream.json();
      if (!data || !Array.isArray(data.files)) return json({ error: "Sketch not found", notFound: true }, 404);
      return json({ name: data.name, files: data.files, user: data.user && { username: data.user.username } }, 200, { "cache-control": "public, max-age=60" });
    } catch (err) {
      return json({ error: `Could not reach the p5 editor: ${err.message}` }, 502);
    }
  }

  if (method === "POST" && path === "/api/chat-media") {
    const name = String(request.headers.get("x-gs-filename") || "upload.bin").slice(0, 180);
    const kindHeader = String(request.headers.get("x-gs-media-kind") || "");
    const type = String(request.headers.get("content-type") || "");
    const maxBytes = Math.max(AUDIO_FILE_MAX_BYTES, VIDEO_UPLOAD_MAX_BYTES);
    const read = await readUploadBytes(request, maxBytes);
    if (!read.ok) return json({ error: read.error }, read.status);
    const check = validateAvUpload({ name, type, size: read.bytes.byteLength, kind: kindHeader === "audio" || kindHeader === "video" ? kindHeader : undefined });
    if (!check.ok) return json({ error: check.error }, 400);
    if (!env.OPENAI_API_KEY) return json({ error: "OPENAI_API_KEY is not configured on the server." }, 400);
    const uploaded = await uploadOpenAIUserFile(env.OPENAI_API_KEY, read.bytes, name, check.mediaType);
    if (!uploaded.ok) return json({ error: uploaded.error }, uploaded.status || 502);
    return json({ fileId: uploaded.fileId, kind: check.kind, mediaType: check.mediaType, name, bytes: read.bytes.byteLength });
  }

  if (method === "POST" && path === "/api/chatbots") {
    const body = await readJsonBody(request);
    if (body == null) return json({ error: "Invalid JSON" }, 400);
    const prepared = prepareChatbotTurn(env, body, chatbotClientIp(request));
    if (prepared.error) return json(prepared.error.body, prepared.error.status);
    if (body.stream) {
      const streamed = await streamPreparedChatbot(env, prepared, request);
      if (streamed) return streamed;
    }
    const result = await completePreparedChatbot(env, prepared, callLLM);
    try {
      const provider = budgetProvider(prepared.backend, env);
      if (result?.body?.usage) await recordProviderUse(env, provider, { usage: result.body.usage });
      if (result?.headers) await recordProviderUse(env, provider, { headers: result.headers });
    } catch { /* ledger is best-effort */ }
    return json(result.body, result.status);
  }

  if (method === "POST" && (path === "/api/chat" || path === "/api/fix-code" || path === "/api/theme-chat")) {
    const body = await readJsonBody(request);
    if (body == null) return json({ error: "Invalid JSON" }, 400);
    try {
      let data;
      if (path === "/api/chat" || path === "/api/theme-chat") {
        if (!body.messages || !Array.isArray(body.messages)) return json({ error: "Messages array is required" }, 400);
        let prompt = THEME_SYSTEM_PROMPT;
        if (path === "/api/chat") {
          // Optional custom Scene chat prompt from Chat → Prompt.
          const resolved = resolveChatPrompt(body.systemPrompt);
          if (resolved.error) return json({ error: resolved.error }, 400);
          prompt = resolved.prompt;
        }
        const maxTokens = path === "/api/chat" ? 16384 : 4096;
        const tools = path === "/api/chat" && Array.isArray(body.tools) ? body.tools : [];
        const backend = cloudBackend(body.backend, env.LLM_BACKEND);
        if (body.stream) return streamChat(env, { prompt, messages: body.messages, maxTokens, backend, tools }, request);
        data = await callLLM(env, prompt, body.messages, maxTokens, backend, tools);
        body.backend = backend;
      } else {
        const { failingCode, errorMessage, errorStack, attempt, priorFixes, sceneContext } = body;
        const backend = cloudBackend(body.backend, env.LLM_BACKEND);
        if (!failingCode || !errorMessage) return json({ error: "failingCode and errorMessage are required" }, 400);
        let userContent = `The following vr-exec code block failed to execute.\n\n`;
        userContent += `**Error:** \`${errorMessage}\`\n`;
        if (errorStack) userContent += `**Stack:** \`${errorStack}\`\n`;
        userContent += `**Attempt:** ${attempt || 1} of 3\n\n`;
        userContent += `**Failing code:**\n\`\`\`javascript\n${failingCode}\n\`\`\`\n\n`;
        if (priorFixes && priorFixes.length > 0) {
          userContent += `**Previous fix attempts that also failed:**\n`;
          for (const fix of priorFixes) {
            userContent += `\nAttempt ${fix.attempt} error: \`${fix.error}\`\n`;
            userContent += `\`\`\`javascript\n${fix.code}\n\`\`\`\n`;
          }
          userContent += `\nThe prior fixes did not work. Try a different approach.\n`;
        }
        userContent += `\nFix this code. Return ONLY a single \`vr-exec\` code block.`;
        // Editor settings note from the client (Environment, Dependencies, gamepad), capped.
        if (typeof sceneContext === "string" && sceneContext.trim()) {
          userContent += `\n\n${sceneContext.slice(0, 8000)}`;
        }
        data = await callLLM(env, FIX_CODE_PROMPT, [{ role: "user", content: userContent }], 8192, backend);
        body.backend = backend;
      }
      if (data.error) {
        await accountChatResult(env, body.backend, data);
        return json({ error: data.data.error?.message || `API error: ${data.status}` }, data.status || 500);
      }
      await accountChatResult(env, body.backend, data);
      return json(data.data);
    } catch (error) {
      return json({ error: error.message }, 500);
    }
  }

  // Imported 3D models live under their own KV keys so a saved or shared
  // scene can reload them without embedding the bytes in the scene JSON.
  // KV values max out at 25 MiB, so uploads arrive in chunks.
  if (path === "/api/model-assets" && method === "POST") {
    const missing = requireStore(env);
    if (missing) return missing;
    const ip = clientIpFromHeaders(request.headers) || "unknown";
    if (!modelAssetLimit(ip)) return json({ error: "Too many model uploads. Try again in a minute." }, 429);
    const declared = Number(request.headers.get("content-length") || 0);
    if (declared > MODEL_CHUNK_MAX_BYTES) return json({ error: "Model chunk is too large" }, 413);
    const index = Number(request.headers.get("x-gs-chunk-index") || 0);
    const count = Number(request.headers.get("x-gs-chunk-count") || 1);
    if (!Number.isInteger(index) || !Number.isInteger(count) || count < 1 || count > MODEL_CHUNK_MAX_COUNT || index < 0 || index >= count) {
      return json({ error: "Invalid model chunk" }, 400);
    }
    let id = String(request.headers.get("x-gs-asset-id") || "");
    if (index === 0) id = newModelAssetId();
    else if (!MODEL_ASSET_ID_RE.test(id)) return json({ error: "Missing model asset id" }, 400);
    const body = await request.arrayBuffer();
    if (!body.byteLength) return json({ error: "Empty model chunk" }, 400);
    if (body.byteLength > MODEL_CHUNK_MAX_BYTES) return json({ error: "Model chunk is too large" }, 413);
    if (count * MODEL_CHUNK_MAX_BYTES > MODEL_FILE_MAX_BYTES + MODEL_CHUNK_MAX_BYTES) return json({ error: "Model file is too large" }, 413);
    await env.SCENES.put(modelAssetChunkKey(id, index), body);
    if (index === count - 1) {
      const name = String(request.headers.get("x-gs-model-name") || "model").slice(0, 180);
      await env.SCENES.put(modelAssetMetaKey(id), JSON.stringify({
        name,
        chunks: count,
        contentType: "application/octet-stream",
      }));
    }
    return json({ ok: true, id, url: `/api/model-assets/${id}`, done: index === count - 1 });
  }

  const modelAssetMatch = path.match(/^\/api\/model-assets\/([^/]+)$/);
  if (modelAssetMatch && (method === "GET" || method === "HEAD")) {
    const missing = requireStore(env);
    if (missing) return missing;
    const id = decodeURIComponent(modelAssetMatch[1]);
    if (!MODEL_ASSET_ID_RE.test(id)) return json({ error: "Model not found" }, 404);
    const meta = await kvGetJson(env, modelAssetMetaKey(id));
    if (!meta || !meta.chunks) return json({ error: "Model not found" }, 404);
    const chunks = Number(meta.chunks) || 0;
    if (method === "HEAD") {
      return new Response(null, {
        headers: {
          "content-type": "application/octet-stream",
          "cache-control": "public, max-age=31536000, immutable",
          "access-control-allow-origin": "*",
        },
      });
    }
    const stream = new ReadableStream({
      async start(controller) {
        try {
          for (let i = 0; i < chunks; i++) {
            const part = await env.SCENES.get(modelAssetChunkKey(id, i), "arrayBuffer");
            if (!part) throw new Error("missing chunk");
            controller.enqueue(new Uint8Array(part));
          }
          controller.close();
        } catch (err) {
          controller.error(err);
        }
      },
    });
    return new Response(stream, {
      headers: {
        "content-type": "application/octet-stream",
        "cache-control": "public, max-age=31536000, immutable",
        "access-control-allow-origin": "*",
      },
    });
  }

  if (path === "/api/save-scene" && method === "POST") {
    const missing = requireStore(env);
    if (missing) return missing;
    const sceneData = await readJsonBody(request);
    if (!sceneData || !sceneData.codeBlocks || !Array.isArray(sceneData.codeBlocks)) {
      return json({ error: "Invalid scene data: missing codeBlocks array" }, 400);
    }
    await env.SCENES.put("saved-scene", JSON.stringify(sceneData));
    return json({ ok: true, file: "saved-scene.vrscene" });
  }

  if (path === "/api/load-scene" && method === "GET") {
    const missing = requireStore(env);
    if (missing) return missing;
    const raw = await env.SCENES.get("saved-scene");
    if (!raw) return json({ error: "No saved scene found" }, 404);
    return json(JSON.parse(raw));
  }

  const sceneIdMatch = path.match(/^\/api\/community-scenes\/([^/]+)$/);
  const sceneContextMatch = path.match(/^\/api\/community-scenes\/([^/]+)\/context$/);
  const sceneThumbMatch = path.match(/^\/api\/(?:community-scenes|scenes)\/([^/]+)\/thumb$/);

  if (sceneThumbMatch && (method === "GET" || method === "HEAD")) {
    const missing = requireStore(env);
    if (missing) return missing;
    const id = decodeURIComponent(sceneThumbMatch[1]);
    if (!SCENE_ID_RE.test(id)) return json({ error: "Scene not found" }, 404);
    const { value, metadata } = await env.SCENES.getWithMetadata(thumbKey(id), "arrayBuffer");
    if (value) {
      return new Response(method === "HEAD" ? null : value, {
        headers: {
          "content-type": (metadata && metadata.contentType) || "image/jpeg",
          "content-length": String(value.byteLength),
          "cache-control": "public, max-age=31536000, immutable",
          "access-control-allow-origin": "*",
        },
      });
    }
    // Legacy: an inline data-URL thumbnail on the scene record.
    const record = await kvGetJson(env, `cs:${id}`);
    if (record && typeof record.thumbnail === "string" && record.thumbnail.startsWith("data:image/")) {
      const parsed = parseThumbnailPayload(record.thumbnail);
      if (parsed && parsed.bytes) {
        return new Response(method === "HEAD" ? null : parsed.bytes, {
          headers: {
            "content-type": parsed.contentType,
            "content-length": String(parsed.bytes.byteLength),
            "cache-control": "public, max-age=86400",
            "access-control-allow-origin": "*",
          },
        });
      }
    }
    return json({ error: "This scene has no thumbnail" }, 404);
  }

  if (sceneContextMatch && method === "GET") {
    const missing = requireStore(env);
    if (missing) return missing;
    const id = decodeURIComponent(sceneContextMatch[1]);
    if (!SCENE_ID_RE.test(id)) return json({ error: "Scene not found" }, 404);
    const raw = await env.SCENES.get(contextKey(id));
    if (raw) return new Response(raw, { headers: { "content-type": "application/json; charset=utf-8", "access-control-allow-origin": "*" } });
    // Older uploads from unpatched servers keep the context inline.
    const record = await kvGetJson(env, `cs:${id}`);
    if (!record) return json({ error: "Scene not found" }, 404);
    if (record.creationContext && record.creationContext.data) return json(record.creationContext);
    return json({ error: "This scene has no creation context" }, 404);
  }
  const themeIdMatch = path.match(/^\/api\/community-themes\/([^/]+)$/);
  // Custom environment HDRI file of a community scene (same rules as
  // server.js): PUT once, right after the upload, only for a scene that
  // declared environmentHdri.kind 'file'; stored as raw bytes under its own
  // KV key (KV values max 25 MiB; HDRI_FILE_MAX_BYTES is 20 MB).
  const sceneHdriMatch = path.match(/^\/api\/community-scenes\/([^/]+)\/hdri$/);
  const sceneReportMatch = path.match(/^\/api\/community-scenes\/([^/]+)\/report$/);
  if (sceneHdriMatch && (method === "GET" || method === "HEAD")) {
    const missing = requireStore(env);
    if (missing) return missing;
    const id = decodeURIComponent(sceneHdriMatch[1]);
    if (!SCENE_ID_RE.test(id)) return json({ error: "Scene not found" }, 404);
    const { value, metadata } = await env.SCENES.getWithMetadata(hdriKey(id), "arrayBuffer");
    if (!value) return json({ error: "This scene has no stored HDRI" }, 404);
    return new Response(method === "HEAD" ? null : value, {
      headers: {
        "content-type": (metadata && metadata.contentType) || "application/octet-stream",
        "content-length": String(value.byteLength),
        "cache-control": "public, max-age=86400",
        "access-control-allow-origin": "*",
      },
    });
  }
  if (sceneHdriMatch && method === "PUT") {
    const missing = requireStore(env);
    if (missing) return missing;
    const id = decodeURIComponent(sceneHdriMatch[1]);
    if (!SCENE_ID_RE.test(id)) return json({ error: "Scene not found" }, 404);
    const record = await kvGetJson(env, `cs:${id}`);
    if (!record) return json({ error: "Scene not found" }, 404);
    const hdri = record.environmentHdri;
    if (!hdri || hdri.kind !== "file") return json({ error: "This scene has no custom HDRI" }, 409);
    const age = Date.now() - new Date(record.updatedAt || record.createdAt || 0).getTime();
    if (!(age >= 0 && age <= HDRI_UPLOAD_WINDOW_MS)) return json({ error: "HDRI upload window has closed" }, 409);
    if ((await env.SCENES.list({ prefix: hdriKey(id), limit: 1 })).keys.some((k) => k.name === hdriKey(id))) return json({ error: "HDRI already uploaded" }, 409);
    const declared = Number(request.headers.get("content-length") || 0);
    if (declared > HDRI_FILE_MAX_BYTES) return json({ error: "HDRI file is too large" }, 413);
    const body = await request.arrayBuffer();
    if (!body.byteLength) return json({ error: "Empty HDRI" }, 400);
    if (body.byteLength > HDRI_FILE_MAX_BYTES) return json({ error: "HDRI file is too large" }, 413);
    const type = request.headers.get("content-type") || "";
    const contentType = hdri.format === "image" && /^image\/[a-z0-9.+-]+$/i.test(type) ? type : hdriContentType(hdri.format);
    await env.SCENES.put(hdriKey(id), body, { metadata: { contentType, size: body.byteLength, name: hdri.name || "" } });
    return json({ ok: true, size: body.byteLength, url: hdri.url });
  }

  if (sceneReportMatch && method === "POST") {
    const missing = requireStore(env);
    if (missing) return missing;
    const sceneId = decodeURIComponent(sceneReportMatch[1]);
    if (!SCENE_ID_RE.test(sceneId)) return json({ error: "Scene not found" }, 404);
    const record = await kvGetJson(env, `cs:${sceneId}`);
    if (!record) return json({ error: "Scene not found" }, 404);
    const body = await readJsonBody(request);
    if (body == null || !Array.isArray(body.findings) || !body.findings.length) {
      return json({ error: "findings are required" }, 400);
    }
    const incident = {
      id: `inc_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`,
      sceneId,
      findings: body.findings.slice(0, 20).map((f) => ({
        reason: String(f?.reason || "").slice(0, 400),
        lines: String(f?.lines || "").slice(0, 40),
        snippet: String(f?.snippet || "").slice(0, 240),
      })),
      reporter: uploadClientIp(request),
      createdAt: new Date().toISOString(),
    };
    if (env.AGENT_HUB) {
      const stub = env.AGENT_HUB.get(env.AGENT_HUB.idFromName("gs-agent-hub"));
      const saved = await stub.fetch(new Request(new URL("/api/community-reports", request.url), {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(incident),
      }));
      if (!saved.ok) return json({ error: "Could not verify this scene. Try again." }, 503);
    } else {
      await env.SCENES.put(`incident:${incident.id}`, JSON.stringify(incident));
    }
    record.reviewStatus = "reported";
    record.reportedAt = incident.createdAt;
    await env.SCENES.put(`cs:${sceneId}`, JSON.stringify(record));
    return json({ ok: true, id: incident.id, reviewStatus: "reported" });
  }

  if (path.startsWith("/api/community/") && !path.startsWith("/api/community-scenes") && !path.startsWith("/api/community-themes")) {
    const missing = requireStore(env);
    if (missing) return missing;
    const body = method === "GET" || method === "DELETE" ? {} : await readJsonBody(request);
    if (body == null) return json({ error: "Invalid JSON" }, 400);
    const result = await handleCommunityExtras({
      method,
      path,
      body,
      ip: clientIpFromHeaders(request.headers),
      ownerKey: request.headers.get(OWNER_KEY_HEADER) || "",
      getScene: (id) => kvGetJson(env, `cs:${id}`),
      isOwner: (record, key) => isSceneOwner(record, key),
      loadComments: async (id) => {
        const raw = await kvGetJson(env, commentsKey(id));
        return Array.isArray(raw) ? raw : [];
      },
      saveComments: (id, list) => env.SCENES.put(commentsKey(id), JSON.stringify(list)),
      thumbState: async (_id, record) => {
        const t = record && record.thumbnail;
        return { hasThumbnail: !!(t && t.stored === "separate"), mode: (t && t.mode) || "" };
      },
      saveThumbnail: (id, record, parsed, mode) => saveCommunityThumbnail(env, id, record, parsed, mode),
    });
    if (result) return json(result.body, result.status);
  }

  // Dev-only. Forces the first security-review provider to report a quota
  // error, then lets the next pool provider run the real check. Keys are
  // not read or returned. Production requests 404.
  if (path === "/api/dev/security-review" && method === "POST") {
    if (env?.GS_ENV !== "dev") return json({ error: "Not found" }, 404);
    const body = await readJsonBody(request);
    if (body == null) return json({ error: "Invalid JSON" }, 400);
    const mode = body.mode === "failover" ? "failover" : "normal";
    const cache = createSecurityExhaustedCache();
    let forced = false;
    const wrapped = (reviewEnv, systemPrompt, messages, maxTokens, backend, tools) => {
      if (mode === "failover" && !forced) {
        forced = true;
        return Promise.resolve({
          error: true,
          status: 429,
          data: { error: { code: "insufficient_quota", message: "You exceeded your current quota, please check your plan and billing details." } },
        });
      }
      return callLLM(reviewEnv, systemPrompt, messages, maxTokens, backend, tools, { securityReview: true });
    };
    const sample = Array.isArray(body.codeBlocks) ? body.codeBlocks : [{
      code: "const mesh = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial({ color: 0x44aa88 }));\nmesh.name = 'crate';\nscene.add(mesh);",
    }];
    const review = await reviewCommunityUpload(env, sample, "dev-security-review", wrapped, {
      rateLimit: false,
      recordLedger: mode !== "failover",
      cache,
      trace: true,
      attempts: [],
      fetch: remoteSourceFetch(env, request),
    });
    return json({
      mode,
      pass: !!review?.pass,
      status: review?.status || (review?.pass ? 200 : 503),
      model: review?.model || review?.body?.model || null,
      provider: review?.provider || review?.body?.provider || null,
      code: review?.pass ? null : (review?.body?.code || null),
      error: review?.pass ? null : (review?.body?.error || null),
      attempts: review?.body?.attempts || null,
      remote: review?.remote || review?.body?.remote || null,
      findings: review?.pass ? null : (review?.body?.findings || null),
    });
  }

  // Play, download, update, and merge use this same review as upload.
  if (path === "/api/community-review" && method === "POST") {
    const body = await readJsonBody(request);
    if (!body || !Array.isArray(body.codeBlocks)) return json({ error: "Invalid scene data: missing codeBlocks array" }, 400);
    const reviewCall = communityReviewCall(env, request);
    const review = await reviewCommunityUpload(env, body.codeBlocks, uploadClientIp(request), reviewCall.llm, {
      rateLimit: false,
      fetch: remoteSourceFetch(env, request),
      ...reviewCall.options,
    });
    if (!review || review.pass) {
      return json({ pass: true, model: review?.model || "pre-scan", provider: review?.provider || null });
    }
    if (review.body?.code === "security") {
      return json({
        pass: false,
        blocked: true,
        findings: review.body.findings || [],
        model: review.body.model || null,
        provider: review.body.provider || null,
        error: review.body.error,
      }, review.status);
    }
    return json({ pass: false, unavailable: true, error: "Security check unavailable, try later.", code: "verify_failed" }, review.status || 503);
  }

  if (path === "/api/community-scenes" && method === "POST") {
    const missing = requireStore(env);
    if (missing) return missing;
    const sceneData = await readJsonBody(request);
    if (!sceneData || !sceneData.codeBlocks || !Array.isArray(sceneData.codeBlocks)) {
      return json({ error: "Invalid scene data: missing codeBlocks array" }, 400);
    }
    const reviewCall = communityReviewCall(env, request);
    const review = await reviewCommunityUpload(env, sceneData.codeBlocks, uploadClientIp(request), reviewCall.llm, {
      ...reviewCall.options,
      fetch: remoteSourceFetch(env, request),
    });
    if (review && !review.pass) return json(review.body, review.status);
    const securityModel = review?.model || "pre-scan";
    const securityProvider = review?.provider || null;
    const id = newSceneId();
    const name = sanitizeSceneName(sceneData.name);
    const now = new Date().toISOString();
    const { creationContext, ...sceneFields } = sceneData;
    const { allowExport: allowExportRaw, ownerKey: _ignoredOwnerKey, ownerKeyHash: _ignoredHash, isOwner: _ignoredIsOwner, ownerId: _ignoredOwnerId, ownerUserId: _ignoredOwnerUser, ownerName: _ignoredOwnerName, ownerHandle: _ignoredOwnerHandle, ownerAvatar: _ignoredOwnerAvatar, thumbnail: thumbRaw, description: descRaw, genre: genreRaw, subGenre: subGenreRaw, ...cleanFields } = sceneFields;
    const allowExport = allowExportFromBody(allowExportRaw);
    const ownerKey = newOwnerKey();
    const record = { ...cleanFields, id, name, createdAt: sceneData.createdAt || now, updatedAt: now, allowExport, ownerKeyHash: await ownerKeyHash(ownerKey) };
    const publisher = await readSessionUser(request, env, env.SCENES);
    if (publisher) {
      record.ownerId = publisher.id;
      record.ownerUserId = publisher.id;
      record.ownerName = publisher.name || publisher.username || "";
      record.ownerHandle = publisher.username || "";
      record.ownerAvatar = publisher.avatarUrl || "";
      record.authorName = record.ownerName || record.ownerHandle;
    }
    // Environment HDRI (see site-source/sceneHdri.js): keep a clean copy or drop it.
    delete record.environmentHdri;
    delete record.thumbnail;
    const hdri = environmentHdriForRecord(sceneData.environmentHdri, id);
    if (hdri) record.environmentHdri = hdri;
    // Atmosphere (colour, fog, lights). Null / invalid is omitted. See sceneEnvironment.js.
    delete record.environment;
    const environment = normalizeSceneEnvironment(sceneData.environment);
    if (environment) record.environment = environment;
    const description = sanitizeDescription(descRaw);
    if (description) record.description = description;
    else delete record.description;
    const tagged = sanitizeGenre({ genre: genreRaw, subGenre: subGenreRaw });
    if (tagged.error) return json({ error: tagged.error }, 400);
    applyGenreToRecord(record, tagged);
    stampSceneIdentity(record);
    const parsedThumb = parseThumbnailPayload(thumbRaw);
    let hasThumbnail = false;
    const previewMode = storedSceneMode(record);
    if (parsedThumb && parsedThumb.bytes) {
      await env.SCENES.put(thumbKey(id), parsedThumb.bytes, { metadata: { contentType: parsedThumb.contentType, size: parsedThumb.bytes.byteLength, mode: previewMode || "" } });
      record.thumbnail = thumbStub(id, { contentType: parsedThumb.contentType, size: parsedThumb.bytes.byteLength, ...(previewMode ? { mode: previewMode } : {}) });
      hasThumbnail = true;
    }
    if (creationContext != null) {
      if (!validCreationContext(creationContext)) return json({ error: "Invalid creationContext" }, 400);
      const ctxEncoded = JSON.stringify(creationContext);
      if (ctxEncoded.length > CONTEXT_MAX_CHARS) return json({ error: "Creation context is too large" }, 413);
      await env.SCENES.put(contextKey(id), ctxEncoded);
      record.creationContext = contextStub(creationContext, id, { key: contextKey(id), size: ctxEncoded.length });
    }
    record.version = 1;
    const encoded = JSON.stringify(record);
    await env.SCENES.put(`cs:${id}`, encoded);
    const meta = { id, name, uploadedAt: now, createdAt: record.createdAt, updatedAt: now, version: 1, size: new TextEncoder().encode(encoded).length, pathname: `community-scenes/${id}--${encodeURIComponent(name)}.json`, allowExport, hasThumbnail, description: description || "", ...genreListFields(record), ...listIdentityFields(record) };
    const index = await readIndex(env, "cs-index");
    index.unshift(meta);
    await env.SCENES.put("cs-index", JSON.stringify(index));
    if (publisher) await rememberUserScene(env.SCENES, publisher.id, id);
    return json({
      ok: true,
      url: `${requestOrigin(request)}/api/community-scenes/${id}`,
      pathname: meta.pathname,
      scene: meta,
      allowExport,
      // Returned once; the uploader's browser keeps it to prove ownership.
      ownerKey,
      securityModel,
      securityProvider,
      ...sceneUrls(request, id),
    });
  }

  if (path === "/api/community-scenes" && method === "GET") {
    const missing = requireStore(env);
    if (missing) return missing;
    const index = await readIndex(env, "cs-index");
    // List rows come from the metadata index only. Full scene records include
    // code and are loaded when a scene is opened, not while paging the store.
    const scenes = index.map((s) => {
      const identity = listIdentityFields(s);
      if (!identity.authorName && identity.ownerName) identity.authorName = identity.ownerName;
      return {
        id: s.id,
        name: s.name,
        url: `${requestOrigin(request)}/api/community-scenes/${s.id}`,
        pathname: s.pathname,
        uploadedAt: s.uploadedAt,
        size: s.size,
        allowExport: exportAllowed(s),
        description: descriptionForList(s.description),
        ...genreListFields(s),
        ...versionedThumbFields(s.id, s.hasThumbnail, s.version, s.thumbRev),
        ...identity,
        ...listItemTimestamps(s),
        version: uploadVersionOf(s),
        ...sceneUrls(request, s.id),
      };
    });
    const query = {};
    url.searchParams.forEach((value, key) => { query[key] = value; });
    return json(pageCommunityList(scenes, query));
  }

  if (sceneIdMatch && method === "GET") {
    const missing = requireStore(env);
    if (missing) return missing;
    const id = decodeURIComponent(sceneIdMatch[1]);
    if (!SCENE_ID_RE.test(id)) return json({ error: "Scene not found" }, 404);
    const record = await kvGetJson(env, `cs:${id}`);
    if (!record) return json({ error: "Scene not found" }, 404);
    const viewer = await readSessionUser(request, env, env.SCENES);
    const isOwner = (await isSceneOwner(record, request.headers.get(OWNER_KEY_HEADER))) || sceneOwnedByUser(record, viewer);
    const pub = publicSceneRecord(record, { isOwner });
    pub.version = uploadVersionOf(record);
    const thumb = publicThumbnailField({ ...record, ...pub, id });
    if (thumb) pub.thumbnail = thumb;
    else delete pub.thumbnail;
    if (pub.description == null) pub.description = descriptionForList(record.description);
    Object.assign(pub, genreListFields(record));
    pub.sceneMode = effectiveSceneMode(record);
    pub.authorName = sanitizeDisplayName(record.authorName || record.ownerName) || "";
    const ownerId = record.ownerId || record.ownerUserId || "";
    if (ownerId) pub.ownerId = ownerId;
    else delete pub.ownerId;
    if (record.ownerName) pub.ownerName = record.ownerName;
    const hasThumb = !!(record.thumbnail && record.thumbnail.stored === "separate") || !!thumb;
    return json({ ...pub, ...versionedThumbFields(id, hasThumb, pub.version, record.thumbnail && record.thumbnail.rev), ...sceneUrls(request, id) });
  }

  // Replace the scene content of an existing upload. Same id and share link.
  // Only the original uploader (x-gs-owner-key) may do this.
  if (sceneIdMatch && method === "PUT") {
    const missing = requireStore(env);
    if (missing) return missing;
    const id = decodeURIComponent(sceneIdMatch[1]);
    if (!SCENE_ID_RE.test(id)) return json({ error: "Scene not found" }, 404);
    const body = await readJsonBody(request);
    if (body == null) return json({ error: "Invalid JSON" }, 400);
    if (!body.codeBlocks || !Array.isArray(body.codeBlocks)) {
      return json({ error: "Invalid scene data: missing codeBlocks array" }, 400);
    }
    const reviewCall = communityReviewCall(env, request);
    const review = await reviewCommunityUpload(env, body.codeBlocks, uploadClientIp(request), reviewCall.llm, {
      ...reviewCall.options,
      fetch: remoteSourceFetch(env, request),
    });
    if (review && !review.pass) return json(review.body, review.status);
    const record = await kvGetJson(env, `cs:${id}`);
    if (!record) return json({ error: "Scene not found" }, 404);
    const updater = await readSessionUser(request, env, env.SCENES);
    if (!sceneOwnedByUser(record, updater)) return json({ error: "Only the scene's creator can update it" }, 403);
    const split = splitCommunityUpdate(body);
    if (split.hasDescription && descriptionPayloadTooLarge(split.descRaw)) {
      return json({ error: "Description is too large" }, 413);
    }
    let tagged = null;
    if (split.hasGenre) {
      const genreIn = split.genreRaw != null ? split.genreRaw : record.genre;
      const subIn = split.subGenreRaw != null ? split.subGenreRaw : record.subGenre;
      if (!String(genreIn || "").trim()) tagged = { genre: "", subGenre: "" };
      else {
        tagged = sanitizeGenre({ genre: genreIn, subGenre: subIn });
        if (tagged.error) return json({ error: tagged.error }, 400);
      }
    }
    let ctxEncoded = null;
    if (split.hasContext) {
      if (!validCreationContext(split.creationContext)) return json({ error: "Invalid creationContext" }, 400);
      ctxEncoded = JSON.stringify(split.creationContext);
      if (ctxEncoded.length > CONTEXT_MAX_CHARS) return json({ error: "Creation context is too large" }, 413);
    }
    const parsedThumb = parseThumbnailPayload(split.thumbRaw);
    const newThumb = parsedThumb && parsedThumb.bytes ? parsedThumb : null;
    await archiveCommunityVersion(env, id, record);
    const now = new Date().toISOString();
    const version = uploadVersionOf(record) + 1;
    const name = sanitizeSceneName(split.hasName ? body.name : record.name);
    const allowExport = split.hasAllowExport ? allowExportFromBody(split.allowExportRaw) : record.allowExport !== false;
    const next = {
      ...split.cleanFields,
      id,
      name,
      createdAt: record.createdAt || createdAtGuessFromId(id) || record.updatedAt || now,
      updatedAt: now,
      version,
      allowExport,
      ownerKeyHash: record.ownerKeyHash,
      ...((record.ownerId || record.ownerUserId) ? {
        ownerId: record.ownerId || record.ownerUserId,
        ownerUserId: record.ownerUserId || record.ownerId,
        ownerName: record.ownerName || "",
        ownerHandle: record.ownerHandle || "",
        ownerAvatar: record.ownerAvatar || "",
      } : {}),
    };
    delete next.thumbnail;
    delete next.environmentHdri;
    delete next.creationContext;
    delete next.environment;
    if (Object.prototype.hasOwnProperty.call(body, "environment")) {
      const environment = normalizeSceneEnvironment(body.environment);
      if (environment) next.environment = environment;
    } else if (record.environment) {
      const kept = normalizeSceneEnvironment(record.environment);
      if (kept) next.environment = kept;
    }
    const description = split.hasDescription ? sanitizeDescription(split.descRaw) : (typeof record.description === "string" ? record.description : "");
    if (description) next.description = description;
    if (tagged) applyGenreToRecord(next, tagged);
    else applyGenreToRecord(next, { genre: record.genre || "", subGenre: record.subGenre || "" });
    const hdriPlan = nextEnvironmentHdri(record, split, id);
    if (hdriPlan.bytes === "clear") await env.SCENES.delete(hdriKey(id));
    if (hdriPlan.hdri) next.environmentHdri = hdriPlan.hdri;
    stampSceneIdentity(next);
    let hasThumbnail = !!(record.thumbnail && record.thumbnail.stored === "separate");
    const previewMode = storedSceneMode(next) || (record.thumbnail && record.thumbnail.mode) || "";
    if (newThumb) {
      await env.SCENES.put(thumbKey(id), newThumb.bytes, { metadata: { contentType: newThumb.contentType, size: newThumb.bytes.byteLength, mode: previewMode } });
      next.thumbnail = versionedThumbStub(id, version, { contentType: newThumb.contentType, size: newThumb.bytes.byteLength, ...(previewMode ? { mode: previewMode } : {}) });
      hasThumbnail = true;
    } else if (hasThumbnail) {
      next.thumbnail = versionedThumbStub(id, version, {
        contentType: record.thumbnail.contentType,
        size: record.thumbnail.size,
        ...(record.thumbnail.mode ? { mode: record.thumbnail.mode } : {}),
        ...(record.thumbnail.rev ? { rev: record.thumbnail.rev } : {}),
      });
    }
    if (ctxEncoded != null) {
      await env.SCENES.put(contextKey(id), ctxEncoded);
      next.creationContext = contextStub(split.creationContext, id, { key: contextKey(id), size: ctxEncoded.length });
    } else if (record.creationContext) next.creationContext = record.creationContext;
    const encoded = JSON.stringify(next);
    await env.SCENES.put(`cs:${id}`, encoded);
    const meta = { id, name, uploadedAt: now, createdAt: next.createdAt, updatedAt: now, version, size: new TextEncoder().encode(encoded).length, pathname: `community-scenes/${id}--${encodeURIComponent(name)}.json`, allowExport, hasThumbnail, description: description || "", thumbRev: Number(next.thumbnail && next.thumbnail.rev) || 0, ...genreListFields(next), ...listIdentityFields(next) };
    const index = await readIndex(env, "cs-index");
    const replaced = index.some((s) => s.id === id);
    const nextIndex = replaced ? index.map((s) => s.id === id ? { ...s, ...meta } : s) : [meta, ...index];
    await env.SCENES.put("cs-index", JSON.stringify(nextIndex));
    return json({
      ok: true,
      url: `${requestOrigin(request)}/api/community-scenes/${id}`,
      pathname: meta.pathname,
      scene: { id, name, uploadedAt: now, createdAt: next.createdAt, updatedAt: now, version, size: meta.size, allowExport, description: description || "", ...genreListFields(next), ...listIdentityFields(next), ...versionedThumbFields(id, hasThumbnail, version, next.thumbnail && next.thumbnail.rev) },
      allowExport,
      version,
      description: description || "",
      ...genreListFields(next),
      ...sceneUrls(request, id),
    });
  }

  if (sceneIdMatch && method === "PATCH") {
    const missing = requireStore(env);
    if (missing) return missing;
    const id = decodeURIComponent(sceneIdMatch[1]);
    const body = await readJsonBody(request);
    if (!SCENE_ID_RE.test(id)) return json({ error: "Scene not found" }, 404);
    const record = await kvGetJson(env, `cs:${id}`);
    if (!record) return json({ error: "Scene not found" }, 404);
    if (body == null || (body.name == null && body.allowExport == null && body.description == null && body.genre == null && body.subGenre == null)) return json({ error: "Missing name" }, 400);
    const patchUser = await readSessionUser(request, env, env.SCENES);
    if (!sceneOwnedByUser(record, patchUser)) {
      const error = body.name != null ? "Only the scene's creator can rename it" : "Only the scene's creator can update it";
      return json({ error }, 403);
    }
    if (body.description != null) {
      if (descriptionPayloadTooLarge(body.description)) {
        return json({ error: "Description is too large" }, 413);
      }
      if (!descriptionPatchLimit(clientIpFromHeaders(request.headers))) {
        return json({ error: "Too many description updates, try again in a minute" }, 429);
      }
    }
    const name = body.name != null ? sanitizeSceneName(body.name) : sanitizeSceneName(record.name);
    record.name = name;
    record.id = id;
    if (body.allowExport != null) record.allowExport = allowExportFromBody(body.allowExport);
    if (body.description != null) {
      const description = sanitizeDescription(body.description);
      if (description) record.description = description;
      else delete record.description;
    }
    if (body.genre != null || body.subGenre != null) {
      const genreIn = body.genre != null ? body.genre : record.genre;
      const subIn = body.subGenre != null ? body.subGenre : record.subGenre;
      if (!String(genreIn || "").trim()) {
        applyGenreToRecord(record, { genre: "", subGenre: "" });
      } else {
        const tagged = sanitizeGenre({ genre: genreIn, subGenre: subIn });
        if (tagged.error) return json({ error: tagged.error }, 400);
        applyGenreToRecord(record, tagged);
      }
    }
    record.updatedAt = new Date().toISOString();
    const encoded = JSON.stringify(record);
    await env.SCENES.put(`cs:${id}`, encoded);
    const allowExport = exportAllowed(record);
    const index = await readIndex(env, "cs-index");
    const next = index.map((s) => s.id === id ? { ...s, name, allowExport, updatedAt: record.updatedAt, uploadedAt: record.updatedAt, version: uploadVersionOf(record), size: new TextEncoder().encode(encoded).length, pathname: `community-scenes/${id}--${encodeURIComponent(name)}.json`, description: descriptionForList(record.description), ...genreListFields(record), hasThumbnail: !!(s.hasThumbnail || (record.thumbnail && record.thumbnail.stored === "separate")) } : s);
    await env.SCENES.put("cs-index", JSON.stringify(next));
    const meta = next.find((s) => s.id === id) || { pathname: `community-scenes/${id}--${encodeURIComponent(name)}.json`, size: encoded.length };
    return json({
      ok: true,
      url: `${requestOrigin(request)}/api/community-scenes/${id}`,
      pathname: meta.pathname,
      scene: { id, name, uploadedAt: record.updatedAt, createdAt: record.createdAt || null, updatedAt: record.updatedAt, version: uploadVersionOf(record), size: meta.size, allowExport, description: descriptionForList(record.description), ...genreListFields(record), ...listIdentityFields(record), ...versionedThumbFields(id, !!(record.thumbnail && record.thumbnail.stored === "separate"), record.version, record.thumbnail && record.thumbnail.rev) },
      allowExport,
      description: descriptionForList(record.description),
      ...genreListFields(record),
      ...sceneUrls(request, id),
    });
  }

  // Creator may delete with the upload owner key, or while signed in as the
  // account stored on the scene. Legacy records with neither cannot be deleted.
  if (sceneIdMatch && method === "DELETE") {
    const missing = requireStore(env);
    if (missing) return missing;
    const id = decodeURIComponent(sceneIdMatch[1]);
    if (!SCENE_ID_RE.test(id)) return json({ error: "Scene not found" }, 404);
    const record = await kvGetJson(env, `cs:${id}`);
    if (!record) return json({ error: "Scene not found" }, 404);
    const deleter = await readSessionUser(request, env, env.SCENES);
    if (!sceneOwnedByUser(record, deleter)) {
      return json({ error: "Only the scene's creator can delete it" }, 403);
    }
    try {
      await deleteCommunitySceneAssets(env, id);
      const ownerId = record.ownerId || record.ownerUserId;
      if (ownerId) await forgetUserScene(env.SCENES, ownerId, id);
    } catch (error) {
      return json({ error: error.message }, 500);
    }
    return json({ ok: true, id });
  }

  if (path === "/api/community-themes" && method === "POST") {
    const missing = requireStore(env);
    if (missing) return missing;
    const body = await readJsonBody(request);
    const cleaned = sanitizeThemePayload(body);
    if (cleaned.error) return json({ error: cleaned.error }, 400);
    const id = newSceneId();
    const now = new Date().toISOString();
    const record = {
      id,
      name: cleaned.name,
      cssVars: cleaned.cssVars,
      customCSS: cleaned.customCSS || "",
      createdAt: body?.createdAt || now,
      updatedAt: now,
    };
    const encoded = JSON.stringify(record);
    await env.SCENES.put(`ct:${id}`, encoded);
    const meta = { id, name: cleaned.name, uploadedAt: now, createdAt: record.createdAt, updatedAt: now, size: new TextEncoder().encode(encoded).length, pathname: `community-themes/${id}--${encodeURIComponent(cleaned.name)}.json` };
    const index = await readIndex(env, "ct-index");
    index.unshift(meta);
    await env.SCENES.put("ct-index", JSON.stringify(index));
    return json({
      ok: true,
      url: `${requestOrigin(request)}/api/community-themes/${id}`,
      pathname: meta.pathname,
      theme: { id, name: cleaned.name, uploadedAt: now, createdAt: record.createdAt, updatedAt: record.updatedAt, size: meta.size },
    });
  }

  if (path === "/api/community-themes" && method === "GET") {
    const missing = requireStore(env);
    if (missing) return missing;
    const index = await readIndex(env, "ct-index");
    const themes = index.map((t) => ({
      id: t.id,
      name: t.name,
      url: `${requestOrigin(request)}/api/community-themes/${t.id}`,
      pathname: t.pathname,
      uploadedAt: t.uploadedAt,
      size: t.size,
      ...listItemTimestamps(t),
    }));
    return json({ themes });
  }

  if (themeIdMatch && method === "GET") {
    const missing = requireStore(env);
    if (missing) return missing;
    const id = decodeURIComponent(themeIdMatch[1]);
    if (!SCENE_ID_RE.test(id)) return json({ error: "Theme not found" }, 404);
    const record = await kvGetJson(env, `ct:${id}`);
    if (!record) return json({ error: "Theme not found" }, 404);
    return json(record);
  }

  if (themeIdMatch && method === "PATCH") {
    const missing = requireStore(env);
    if (missing) return missing;
    const id = decodeURIComponent(themeIdMatch[1]);
    const body = await readJsonBody(request);
    if (!SCENE_ID_RE.test(id)) return json({ error: "Theme not found" }, 404);
    const record = await kvGetJson(env, `ct:${id}`);
    if (!record) return json({ error: "Theme not found" }, 404);
    if (body == null || body.name == null) return json({ error: "Missing name" }, 400);
    const name = sanitizeSceneName(body.name);
    record.name = name;
    record.id = id;
    record.updatedAt = new Date().toISOString();
    const encoded = JSON.stringify(record);
    await env.SCENES.put(`ct:${id}`, encoded);
    const index = await readIndex(env, "ct-index");
    const next = index.map((t) => t.id === id ? { ...t, name, updatedAt: record.updatedAt, uploadedAt: record.updatedAt, size: new TextEncoder().encode(encoded).length, pathname: `community-themes/${id}--${encodeURIComponent(name)}.json` } : t);
    await env.SCENES.put("ct-index", JSON.stringify(next));
    const meta = next.find((t) => t.id === id);
    return json({
      ok: true,
      url: `${requestOrigin(request)}/api/community-themes/${id}`,
      pathname: meta.pathname,
      theme: { id, name, uploadedAt: record.updatedAt, createdAt: record.createdAt || null, updatedAt: record.updatedAt, size: meta.size },
    });
  }

  return json({ error: "Not found" }, 404);
}

function appIndex(request, env) {
  const indexUrl = new URL(request.url);
  indexUrl.pathname = "/index.html";
  indexUrl.search = "";
  return env.ASSETS.fetch(new Request(indexUrl.toString(), { method: "GET" }));
}

function withHeaders(res, headers) {
  const out = new Response(res.body, res);
  for (const [k, v] of Object.entries(headers)) out.headers.set(k, v);
  return out;
}

// /s/:id and /e/:id: the app. A scene with exports off gets
// frame-ancestors 'self' so its share links can't be iframed on other sites.
async function serveShareRoute(request, env, kind, rawId) {
  let id = "";
  try { id = decodeURIComponent(rawId); } catch { id = ""; }
  let record = null;
  if (env.SCENES && SCENE_ID_RE.test(id)) {
    try { record = await kvGetJson(env, `cs:${id}`); } catch { record = null; }
  }
  const res = await appIndex(request, env);
  if (record && !exportAllowed(record)) return withHeaders(res, { "content-security-policy": "frame-ancestors 'self'" });
  return res;
}

async function routePrimaryMcp(request, env) {
  const url = new URL(request.url);
  const path = url.pathname.replace(/\/+$/, "") || "/";
  const method = request.method.toUpperCase();
  const accept = request.headers.get("accept") || "";
  const sse = method === "GET" && (path === "/primaryMCP" || path === "/primaryMCP/sse") && /text\/event-stream/i.test(accept) && !/text\/html/i.test(accept);
  const needsHub = method === "POST" || method === "DELETE" || sse;
  if (needsHub && env.AGENT_HUB) {
    const id = env.AGENT_HUB.idFromName("gs-agent-hub");
    return env.AGENT_HUB.get(id).fetch(request);
  }
  const headers = {};
  request.headers.forEach((value, key) => { headers[key.toLowerCase()] = value; });
  let body;
  let rawLength = 0;
  if (request.method === "POST") {
    const text = await request.text();
    rawLength = text.length;
    try { body = text ? JSON.parse(text) : undefined; } catch { body = undefined; }
  }
  return mcpToWorkerResponse(await handlePrimaryMcp({
    method: request.method,
    path: url.pathname,
    search: url.search,
    headers,
    body,
    rawLength,
    origin: url.origin,
    hub: memoryAgentHub,
    store: memoryMcpSessions,
    streams: memoryMcpStreams,
    allow: memoryMcpLimit,
    env,
    prompts: async () => ({
      systemPrompt: MCP_SYSTEM_PROMPT,
      fixCodePrompt: MCP_FIX_PROMPT,
      themePrompt: MCP_THEME_PROMPT,
      chatPromptRequired: MCP_CHAT_REQUIRED,
      maxCustomPromptChars: MCP_MAX_PROMPT,
    }),
    readFile: async (name) => {
      if (!env.ASSETS || name.includes("/") || name.includes("..")) return null;
      const assetUrl = new URL(request.url);
      assetUrl.pathname = `/primaryMCP/files/${name}`;
      assetUrl.search = "";
      const res = await env.ASSETS.fetch(new Request(assetUrl, { method: "GET" }));
      if (!res.ok) return null;
      return new Uint8Array(await res.arrayBuffer());
    },
  }));
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const path = url.pathname;
    if (path === "/primaryMCP" || path.startsWith("/primaryMCP/")) {
      return routePrimaryMcp(request, env);
    }
    if (path === "/api" || path.startsWith("/api/")) {
      return handleApi(request, env);
    }
    // Embedding was removed: old /embed/:id iframes and links go to the
    // scene's view-only share link (see legacyEmbedRedirectPath).
    const embedMatch = path.match(/^\/embed\/([^/]*)\/?$/);
    if (embedMatch) {
      return new Response(null, { status: 302, headers: { location: legacyEmbedRedirectPath(embedMatch[1]), "cache-control": "no-store" } });
    }
    const shareMatch = path.match(/^\/(s|e)\/([^/]+)\/?$/);
    if (shareMatch) {
      return serveShareRoute(request, env, shareMatch[1], shareMatch[2]);
    }
    return env.ASSETS.fetch(request);
  },
};
