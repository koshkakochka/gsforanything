// Shared security review for community scene code. The worker runs this before
// an upload is stored. The browser runs it again before the code executes.
// Both calls use GPT 6.1 Sol. The backend key is the app menu id; the model
// id is the OpenAI chat-completions id.

export const SECURITY_REVIEW_BACKEND = 'openai-sol';
export const SECURITY_REVIEW_MODEL = 'gpt-6.1-sol';
// Findings quote the offending line so the upload UI and the load dialog can
// show the reason without a second lookup.

export const SECURITY_REVIEW_PROMPT = `You are a security reviewer for GS community scenes. The code runs in the user's browser as a Three.js/WebXR scene. Reply with ONE JSON object and nothing else: {"safe":true|false,"findings":[{"reason":"...","lines":"7","snippet":"exact source line"}]}. Escape every double quote inside a JSON string as \\".
Loading scripts, modules, and assets from other websites is allowed and is not a reason to reject. That includes import() and dynamic import(), a script src, fetch of an image, audio file, 3D model, or JSON, Web Audio Modules (the WAM host SDK and plugins), and CDNs such as webaudiomodules.com, unpkg.com, jsdelivr.net, esm.sh, cdnjs, and raw.githubusercontent.com. A URL built by joining strings is fine when it only loads that code or asset.
Flag only clear abuse that is visible in the code: reading cookies, localStorage, sessionStorage, tokens, keys, or other user data and sending them to a remote host; a form or overlay that collects a password, account key, or other secret; crypto-mining; a redirect or window.open used for phishing; eval or new Function on a fetched or encoded blob; an attack on the GS site or its APIs; reading parent or top frames or GS pairing tokens (agentToken, browserToken, pairing code); an infinite loop.
Code this scene loads from other websites is included after the scene, each block labeled with its URL. Judge that loaded code with the same rules. A note that a file could not be fetched, timed out, or was over the size budget is not by itself a reason to reject.
If you are unsure, and the code only loads a library, plugin, or asset, return {"safe":true,"findings":[]}. Copy each snippet from one source line.`;

export function sceneSource(codeBlocks) {
	if (!Array.isArray(codeBlocks)) return '';
	return codeBlocks.map((block) => {
		if (typeof block === 'string') return block;
		if (block && typeof block.code === 'string') return block.code;
		if (block && typeof block.content === 'string') return block.content;
		return '';
	}).join('\n');
}

function linesOf(source) {
	return String(source || '').split(/\r?\n/);
}

function finding(rule, reason, lineNo, line) {
	const snippet = String(line || '').trim().slice(0, 2000);
	return { rule, reason, lines: String(lineNo), snippet };
}

export function formatLineLabel(lines) {
	const nums = String(lines || '').match(/\d+/g) || [];
	if (!nums.length) return '';
	if (nums.length === 1) return `line ${nums[0]}`;
	return `lines ${nums[0]}–${nums[nums.length - 1]}`;
}

export function dedupeFindings(findings) {
	const map = new Map();
	for (const item of findings || []) {
		if (!item) continue;
		const key = String(item.lines || '').match(/\d+/)?.[0] || String(item.snippet || '').trim();
		const prev = map.get(key);
		if (!prev) {
			map.set(key, { ...item, reasons: [item.reason].filter(Boolean) });
			continue;
		}
		if (item.reason && !prev.reasons.includes(item.reason)) prev.reasons.push(item.reason);
		if (String(item.snippet || '').length > String(prev.snippet || '').length) prev.snippet = item.snippet;
	}
	return [...map.values()].map((item) => ({
		rule: item.rule,
		reason: item.reasons.join(' '),
		lines: item.lines,
		snippet: item.snippet,
	}));
}

export function scanSceneCode(codeBlocks) {
	const source = sceneSource(codeBlocks);
	const lines = linesOf(source);
	const findings = [];
	const push = (rule, reason, i, line) => {
		if (findings.some((f) => f.rule === rule && f.lines === String(i))) return;
		findings.push(finding(rule, reason, i, line));
	};
	const hasNet = /fetch\s*\(|XMLHttpRequest|\.sendBeacon\s*\(|new\s+WebSocket\s*\(/i.test(source);
	const hasStore = /localStorage|sessionStorage|document\.cookie/i.test(source);
	lines.forEach((line, idx) => {
		const n = idx + 1;
		const text = line.trim();
		if (!text || text.startsWith('//')) return;
		if (/\beval\s*\(/.test(text) || /new\s+Function\s*\(/.test(text)) {
			push('dynamic-code', 'The code builds or runs a string as code (eval or new Function).', n, text);
		}
		if (hasNet && hasStore && /localStorage|sessionStorage|document\.cookie/.test(text)) {
			push('exfil-storage', 'The code reads browser storage or cookies and also sends a network request, which can exfiltrate data.', n, text);
		}
		if (hasNet && hasStore && /fetch\s*\(|\.sendBeacon\s*\(|new\s+WebSocket\s*\(|\.open\s*\(/.test(text)) {
			push('exfil-network', 'The code sends a network request in a script that also reads browser storage or cookies.', n, text);
		}
		if (/document\.write\s*\(/.test(text) && /<script/i.test(text)) {
			push('document-write', 'The code writes a script tag into the page with document.write.', n, text);
		}
		if (/coinhive|coinimp|cryptonight|crypto-loot|webminer/i.test(text)) {
			push('mining', 'The code looks like a crypto miner.', n, text);
		}
		if (/window\.open\s*\(/.test(text) || /(?:window\.)?location\.href\s*=/.test(text) || (/(?:^|[^\w.])location\s*=/.test(text) && !/\b(?:const|let|var)\s+location\b/.test(text))) {
			push('redirect', 'The code opens a window or redirects the page, which can be used for phishing.', n, text);
		}
		if (/type\s*=\s*['"]password['"]/.test(text) || /['"]password['"]/.test(text) && /input|credential|prompt/i.test(text)) {
			push('credential', 'The code asks for a password or other credential.', n, text);
		}
		if (/atob\s*\(\s*['"][A-Za-z0-9+/=]{80,}/.test(text) || /fromCharCode\s*\([^)]{40,}\)/.test(text)) {
			push('obfuscation', 'The code hides a payload in an encoded blob.', n, text);
		}
		if (/while\s*\(\s*true\s*\)/.test(text) || /for\s*\(\s*;\s*;\s*\)/.test(text)) {
			push('loop', 'The code has an infinite loop that can freeze the page.', n, text);
		}
		if (/window\.(parent|top)\b|\b(parent|top)\.(document|location|frames)\b/.test(text)) {
			push('frame', 'The code reaches into a parent or top frame.', n, text);
		}
		if (/\b(agentToken|browserToken|pairingCode|GS_AGENT_TOKEN)\b/.test(text)) {
			push('gs-internal', 'The code reads a GS pairing token or session secret.', n, text);
		}
	});
	const unique = dedupeFindings(findings);
	return { safe: unique.length === 0, findings: unique };
}

function coerceSafe(value) {
	if (typeof value === 'boolean') return value;
	if (typeof value === 'string') {
		const word = value.trim().toLowerCase();
		if (word === 'true' || word === 'yes' || word === 'safe') return true;
		if (word === 'false' || word === 'no' || word === 'unsafe') return false;
	}
	return null;
}

function findingsFromObject(obj) {
	const findings = [];
	if (!Array.isArray(obj?.findings)) return findings;
	for (const item of obj.findings) {
		if (!item || typeof item !== 'object') continue;
		const reason = String(item.reason || item.explanation || '').trim();
		if (!reason) continue;
		findings.push({
			reason: reason.slice(0, 400),
			lines: String(item.lines || item.line || '').slice(0, 40),
			snippet: String(item.snippet || '').trim().replace(/^\d+\s*[|:]\s*/, '').slice(0, 2000),
		});
	}
	return findings;
}

// Models often copy a source line into "snippet" without escaping its quotes.
// Pull safe, reason, and the text up to the first quote, which is enough to
// match the line and replace it with the full source line.
function salvageVerdict(raw) {
	const safeMatch = raw.match(/"safe"\s*:\s*(true|false)/i);
	if (!safeMatch) return null;
	const safe = safeMatch[1].toLowerCase() === 'true';
	const findings = [];
	const reasonRe = /"reason"\s*:\s*"((?:\\.|[^"\\])*)"/g;
	let match;
	while ((match = reasonRe.exec(raw))) {
		const window = raw.slice(match.index, match.index + 1200);
		const lines = (window.match(/"lines"\s*:\s*"([^"]*)"/) || [])[1] || '';
		let snippet = '';
		const snipLead = window.match(/"snippet"\s*:\s*"/);
		if (snipLead) {
			const start = window.indexOf(snipLead[0]) + snipLead[0].length;
			const rest = window.slice(start);
			const end = rest.indexOf('"');
			snippet = (end >= 0 ? rest.slice(0, end) : rest).trim();
		}
		findings.push({
			reason: match[1].slice(0, 400),
			lines: lines.slice(0, 40),
			snippet: snippet.slice(0, 2000),
		});
	}
	return { safe, findings };
}

export function parseSecurityVerdict(text) {
	if (text && typeof text === 'object') {
		const safe = coerceSafe(text.safe);
		if (safe == null) return null;
		return parseSecurityVerdict(JSON.stringify({ ...text, safe }));
	}
	if (!text || typeof text !== 'string') return null;
	let raw = text.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '');
	const start = raw.indexOf('{');
	const end = raw.lastIndexOf('}');
	if (start < 0 || end <= start) return null;
	let obj;
	let salvaged = null;
	const slice = raw.slice(start, end + 1);
	try { obj = JSON.parse(slice); } catch {
		try { obj = JSON.parse(slice.replace(/,\s*([}\]])/g, '$1')); } catch { salvaged = salvageVerdict(slice); }
	}
	if (!obj && salvaged) {
		const unique = dedupeFindings(salvaged.findings);
		const safe = salvaged.safe === true && unique.length === 0;
		if (!safe && !unique.length) unique.push({ reason: 'The review marked this scene as unsafe.', lines: '', snippet: '' });
		return { safe, findings: unique };
	}
	const safe = coerceSafe(obj?.safe);
	if (safe == null) return null;
	const findings = findingsFromObject(obj);
	if (!safe && !findings.length) {
		findings.push({ reason: 'The review marked this scene as unsafe.', lines: '', snippet: '' });
	}
	const unique = dedupeFindings(findings);
	return { safe: safe === true && unique.length === 0, findings: unique };
}

function snippetInSource(source, snippet) {
	const snip = String(snippet || '').trim().replace(/^\d+\s*[|:]\s*/, '').replace(/\s+/g, ' ');
	if (snip.length < 8) return false;
	const compact = source.replace(/\s+/g, ' ');
	if (compact.includes(snip)) return true;
	if (snip.length < 24) return false;
	for (let i = 0; i + 24 <= snip.length; i += 8) {
		if (compact.includes(snip.slice(i, i + 24))) return true;
	}
	return false;
}

export function completeSnippets(findings, codeBlocks) {
	const lines = linesOf(sceneSource(codeBlocks));
	return (findings || []).map((item) => {
		const snip = String(item?.snippet || '').trim().replace(/\s+/g, ' ');
		if (snip.length < 8) return item;
		const contains = (line) => line.replace(/\s+/g, ' ').includes(snip);
		const n = Number(String(item?.lines || '').match(/\d+/)?.[0]);
		const cited = n > 0 ? String(lines[n - 1] || '') : '';
		const hit = cited && contains(cited) ? cited : lines.find(contains);
		if (!hit) return item;
		return { ...item, snippet: hit.trim(), lines: String(lines.indexOf(hit) + 1) };
	});
}

export function groundedFindings(findings, codeBlocks) {
	const source = sceneSource(codeBlocks);
	return dedupeFindings(completeSnippets(findings, codeBlocks)).filter((f) => snippetInSource(source, f.snippet));
}

// A model often rejects a scene only because it imports a library or loads an
// asset from a CDN. That is allowed. A finding that shows exfiltration,
// a credential form, mining, or an encoded payload still stands.
export function findingsBeyondRemoteLoads(findings) {
	return (findings || []).filter((item) => {
		const reason = String(item?.reason || '');
		const snippet = String(item?.snippet || '');
		const blob = `${reason}\n${snippet}`;
		if (/localStorage|sessionStorage|document\.cookie|password|account key|sign in|credential|miner|phish|atob\s*\(|\beval\s*\(|agentToken|browserToken|pairing/i.test(blob)) return true;
		const remoteLoad = /import\s*\(|<script\b|webaudiomodules|unpkg\.com|jsdelivr|esm\.sh|cdnjs|raw\.githubusercontent|TextureLoader/i.test(snippet)
			|| /third-party|not this site|external host|loaded and run|cdn/i.test(reason);
		return !remoteLoad;
	});
}
