// Shared security review for community scene code. The worker runs this before
// an upload is stored. The browser runs it again before the code executes.
// Findings quote the offending line so the upload UI and the load dialog can
// show the reason without a second lookup.

export const SECURITY_REVIEW_PROMPT = `You are a security reviewer for GS community scenes. The code runs in the user's browser as a Three.js/WebXR scene. Reply with ONE JSON object and nothing else: {"safe":true|false,"findings":[{"reason":"...","lines":"12","snippet":"exact source line"}]}.
Flag only clear abuse: eval or new Function on fetched or decoded strings; reading cookies, localStorage, or sessionStorage and sending them off-site; fetch, XHR, WebSocket, or sendBeacon to a host that is not this site; document.write of a script; crypto-mining; redirects or window.open phishing; password or credential inputs; long obfuscated blobs (atob, fromCharCode); infinite loops; reading parent/top frames or GS pairing tokens (agentToken, browserToken, pairing code).
Ordinary Three.js is safe: meshes, lights, materials, animations, games, gs['2d'], gs['2.5d'], core.ui, and relative /api calls on this site. If you are unsure, return {"safe":true,"findings":[]}. Every snippet must be copied from the code.`;

const ALLOWED_HOST = /(^|\.)gsforanything\.com$|^localhost$|^127\.0\.0\.1$/i;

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
	const snippet = String(line || '').trim().slice(0, 240);
	return { rule, reason, lines: String(lineNo), snippet };
}

function hostOf(url) {
	try { return new URL(url).hostname; } catch { return ''; }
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
		const urls = text.match(/https?:\/\/[^\s'"`)]+/gi) || [];
		for (const url of urls) {
			const host = hostOf(url);
			if (host && !ALLOWED_HOST.test(host) && /fetch\s*\(|\.sendBeacon\s*\(|WebSocket\s*\(|\.open\s*\(|navigator\./.test(text)) {
				push('unknown-host', `The code contacts ${host}, which is not this site.`, n, text);
			}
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
	return { safe: findings.length === 0, findings };
}

export function parseSecurityVerdict(text) {
	if (!text || typeof text !== 'string') return null;
	const start = text.indexOf('{');
	const end = text.lastIndexOf('}');
	if (start < 0 || end <= start) return null;
	let obj;
	try { obj = JSON.parse(text.slice(start, end + 1)); } catch { return null; }
	if (!obj || typeof obj.safe !== 'boolean') return null;
	const findings = [];
	if (Array.isArray(obj.findings)) {
		for (const item of obj.findings) {
			if (!item || typeof item !== 'object') continue;
			const reason = String(item.reason || item.explanation || '').trim();
			if (!reason) continue;
			findings.push({
				reason: reason.slice(0, 400),
				lines: String(item.lines || item.line || '').slice(0, 40),
				snippet: String(item.snippet || '').trim().slice(0, 240),
			});
		}
	}
	if (!obj.safe && !findings.length) {
		findings.push({ reason: 'The review marked this scene as unsafe.', lines: '', snippet: '' });
	}
	return { safe: obj.safe === true && findings.length === 0, findings };
}

export function groundedFindings(findings, codeBlocks) {
	const source = sceneSource(codeBlocks);
	return (findings || []).filter((f) => {
		const snip = String(f.snippet || '').trim();
		return snip.length >= 8 && source.includes(snip.slice(0, 80));
	});
}
