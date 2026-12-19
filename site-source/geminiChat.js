/**
 * Google Generative Language API helpers for Gemini Flash.
 * The worker and the local server both build requests and read replies here
 * so the request shape stays in one place. The API key never enters this file.
 */

export const GEMINI_FLASH_MODEL = "gemini-3.8-flash";
export const GEMINI_API_HOST = "generativelanguage.googleapis.com";

function textOf(content) {
	if (typeof content === "string") return content;
	if (!Array.isArray(content)) return "";
	return content.map((part) => (typeof part === "string" ? part : part?.text || "")).filter(Boolean).join("");
}

function partsOf(message) {
	const parts = [];
	if (Array.isArray(message?.content)) {
		for (const part of message.content) {
			if (typeof part === "string" && part) parts.push({ text: part });
			else if (part?.text) parts.push({ text: String(part.text) });
			else if (part?.inlineData?.data) parts.push({ inlineData: { mimeType: part.inlineData.mimeType || "image/png", data: part.inlineData.data } });
		}
	} else {
		const text = textOf(message?.content);
		if (text) parts.push({ text });
	}
	if (message?.role === "assistant" && Array.isArray(message.toolCalls)) {
		for (const call of message.toolCalls) {
			if (!call?.name) continue;
			const functionCall = { name: call.name, args: call.arguments && typeof call.arguments === "object" ? call.arguments : {} };
			if (call.id) functionCall.id = call.id;
			const part = { functionCall };
			if (call.thoughtSignature) part.thoughtSignature = call.thoughtSignature;
			parts.push(part);
		}
	}
	if (!parts.length) parts.push({ text: "" });
	return parts;
}

export function geminiContents(messages) {
	const contents = [];
	for (const message of messages || []) {
		if (!message) continue;
		if (message.role === "tool") {
			contents.push({
				role: "user",
				parts: [{
					functionResponse: {
						name: message.name || "tool",
						...(message.toolCallId ? { id: message.toolCallId } : {}),
						response: { result: String(message.content || "") },
					},
				}],
			});
			continue;
		}
		contents.push({
			role: message.role === "assistant" ? "model" : "user",
			parts: partsOf(message),
		});
	}
	return contents;
}

// Gemini function parameters are an OpenAPI Schema subset. Unknown JSON Schema
// keys, including additionalProperties, $schema, and default, are rejected.
const GEMINI_SCHEMA_KEYS = new Set([
	"anyOf", "description", "enum", "example", "format", "items",
	"maxItems", "maxLength", "maxProperties", "maximum",
	"minItems", "minLength", "minProperties", "minimum",
	"nullable", "pattern", "properties", "propertyOrdering",
	"required", "title", "type",
]);

export function sanitizeGeminiSchema(schema) {
	if (!schema || typeof schema !== "object" || Array.isArray(schema)) return { type: "object" };
	const out = {};
	for (const [key, value] of Object.entries(schema)) {
		if (!GEMINI_SCHEMA_KEYS.has(key)) continue;
		if (key === "properties" && value && typeof value === "object" && !Array.isArray(value)) {
			const properties = {};
			for (const [name, child] of Object.entries(value)) properties[name] = sanitizeGeminiSchema(child);
			out.properties = properties;
			continue;
		}
		if (key === "items") {
			out.items = sanitizeGeminiSchema(Array.isArray(value) ? value[0] : value);
			continue;
		}
		if (key === "anyOf" && Array.isArray(value)) {
			out.anyOf = value.map((child) => sanitizeGeminiSchema(child));
			continue;
		}
		if (key === "enum" && Array.isArray(value)) {
			out.enum = value.map((item) => String(item));
			continue;
		}
		if (key === "required" && Array.isArray(value)) {
			out.required = value.map((item) => String(item));
			continue;
		}
		out[key] = value;
	}
	if (Array.isArray(schema.type)) {
		const types = schema.type.filter((item) => item && item !== "null");
		if (schema.type.includes("null")) out.nullable = true;
		if (types.length === 1) out.type = types[0];
		else if (types.length > 1) {
			delete out.type;
			out.anyOf = types.map((type) => ({ type }));
		}
	}
	if (!out.type && !out.anyOf && !out.properties) out.type = "object";
	return out;
}

export function geminiTools(defs) {
	const list = [];
	for (const tool of defs || []) {
		const name = String(tool?.name || tool?.function?.name || "");
		if (!/^[A-Za-z0-9_-]{1,64}$/.test(name)) continue;
		const parameters = tool.parameters || tool.function?.parameters || tool.input_schema;
		list.push({
			name,
			description: String(tool.description || tool.function?.description || "").slice(0, 500),
			parameters: sanitizeGeminiSchema(parameters && typeof parameters === "object" ? parameters : { type: "object" }),
		});
		if (list.length >= 32) break;
	}
	return list.length ? [{ functionDeclarations: list }] : [];
}

export function geminiRequestBody(systemPrompt, messages, maxTokens, tools) {
	const body = {
		systemInstruction: { parts: [{ text: String(systemPrompt || "") }] },
		contents: geminiContents(messages),
		generationConfig: {
			maxOutputTokens: maxTokens,
			thinkingConfig: { thinkingLevel: "low" },
		},
	};
	const toolBlock = geminiTools(tools);
	if (toolBlock.length) body.tools = toolBlock;
	return body;
}

export function geminiUrl(model, stream) {
	const id = encodeURIComponent(model || GEMINI_FLASH_MODEL);
	const method = stream ? "streamGenerateContent?alt=sse" : "generateContent";
	return `https://${GEMINI_API_HOST}/v1beta/models/${id}:${method}`;
}

function candidateParts(parsed) {
	const parts = parsed?.candidates?.[0]?.content?.parts;
	return Array.isArray(parts) ? parts : [];
}

export function geminiText(parsed) {
	return candidateParts(parsed)
		.filter((part) => part && typeof part.text === "string" && part.text && !part.thought)
		.map((part) => part.text)
		.join("");
}

export function geminiToolCalls(parsed) {
	const out = [];
	for (const part of candidateParts(parsed)) {
		const call = part?.functionCall;
		if (!call?.name) continue;
		out.push({
			id: String(call.id || call.name),
			name: String(call.name),
			arguments: call.args && typeof call.args === "object" && !Array.isArray(call.args) ? call.args : {},
			...(part.thoughtSignature ? { thoughtSignature: part.thoughtSignature } : {}),
		});
	}
	return out;
}

export function geminiUsage(parsed) {
	const usage = parsed?.usageMetadata;
	if (!usage || typeof usage !== "object") return null;
	const input = Number(usage.promptTokenCount);
	const output = (Number(usage.candidatesTokenCount) || 0) + (Number(usage.thoughtsTokenCount) || 0);
	if (!Number.isFinite(input) && !output) return null;
	return {
		input_tokens: Number.isFinite(input) && input > 0 ? input : 0,
		output_tokens: output > 0 ? output : 0,
		inputTokens: Number.isFinite(input) && input > 0 ? input : 0,
		outputTokens: output > 0 ? output : 0,
	};
}

export function geminiErrorMessage(parsed, fallback = "") {
	const err = parsed?.error;
	if (typeof err === "string" && err) return err.slice(0, 300);
	if (err && typeof err === "object" && err.message) return String(err.message).slice(0, 300);
	if (Array.isArray(parsed) && parsed[0]?.error?.message) return String(parsed[0].error.message).slice(0, 300);
	return String(fallback || "Gemini request failed.").slice(0, 300);
}

export function normalizeGeminiResponse(parsed) {
	const text = geminiText(parsed);
	const toolCalls = geminiToolCalls(parsed);
	const usage = geminiUsage(parsed);
	return {
		content: [{ text }],
		...(toolCalls.length ? { toolCalls } : {}),
		...(usage ? { usage } : {}),
	};
}
