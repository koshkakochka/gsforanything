/**
 * User-facing copy for a failed Community upload.
 *
 * #status is hidden, so a failure has to be shown with gsAlert (desktop and
 * VR). A security rejection that already has findings keeps the existing
 * "Upload blocked" dialog; this module only describes it so the caller can
 * skip a second pop-up.
 *
 * The 8-per-10-minutes numbers match worker/sceneReview.js
 * COMMUNITY_UPLOAD_LIMIT. A test locks the two together.
 */

export const COMMUNITY_UPLOAD_MAX = 8;
export const COMMUNITY_UPLOAD_WINDOW_MINUTES = 10;

function oneLine(value) {
	return String(value || '').replace(/\s+/g, ' ').trim();
}

function serverErrorText(data) {
	if (!data || typeof data !== 'object') return '';
	const err = data.error;
	if (typeof err === 'string') return err.trim();
	if (err && typeof err === 'object') {
		const msg = err.message || err.msg || '';
		if (typeof msg === 'string' && msg.trim()) return msg.trim();
	}
	return '';
}

function httpSuffix(status) {
	const http = Number(status) || 0;
	return http >= 400 ? ` (HTTP ${http})` : '';
}

function serverLine(server, status) {
	const http = Number(status) || 0;
	const statusLabel = http >= 400 ? `HTTP ${http}` : '';
	if (server && statusLabel) return `Server: ${server} (${statusLabel})`;
	if (server) return `Server: ${server}`;
	if (statusLabel) return statusLabel;
	return '';
}

function withServer(friendly, server, status) {
	const extra = serverLine(server, status);
	return extra ? `${friendly}\n\n${extra}` : friendly;
}

function isNetworkFailure(error) {
	if (!error) return false;
	const name = String(error.name || '');
	const msg = String(error.message || error);
	if (name === 'AbortError') return false;
	if (name === 'NetworkError') return true;
	if (name === 'TypeError' && /fetch|network|load failed/i.test(msg)) return true;
	return /failed to fetch|networkerror|load failed|network request failed/i.test(msg);
}

/**
 * Turn an upload response or a thrown fetch error into dialog copy.
 * kind "findings" means the caller should keep the Upload blocked dialog
 * and not open a second one.
 *
 * @param {{ updating?: boolean, status?: number, data?: object, error?: Error|string, subject?: 'scene'|'theme' }} input
 */
export function describeCommunityUploadFailure(input = {}) {
	const updating = !!input.updating;
	const subject = input.subject === 'theme' ? 'theme' : 'scene';
	const verb = updating ? 'Update' : 'Upload';
	const noun = subject === 'theme' ? 'theme' : 'scene';
	const data = input.data && typeof input.data === 'object' ? input.data : {};
	const status = Number(input.status) || 0;
	const server = serverErrorText(data);
	const code = typeof data.code === 'string' ? data.code : '';
	const findings = Array.isArray(data.findings) ? data.findings : [];

	if (findings.length) {
		const why = server || 'This scene was rejected by the security review.';
		return {
			kind: 'findings',
			title: 'Upload blocked',
			message: why,
			statusLine: `${verb} error: ${oneLine(why)}`,
		};
	}

	const rateLimited = code === 'rate_limited' || /too many uploads/i.test(server);
	if (rateLimited || status === 429) {
		const friendly = rateLimited && subject !== 'theme'
			? `You can publish ${COMMUNITY_UPLOAD_MAX} scenes every ${COMMUNITY_UPLOAD_WINDOW_MINUTES} minutes from this network. Wait a few minutes and try again.`
			: 'Too many uploads from this network. Wait a few minutes and try again.';
		const message = withServer(friendly, server, status || 429);
		return {
			kind: 'rate_limit',
			title: 'Too many uploads',
			message,
			statusLine: `${verb} error: ${oneLine(message)}`,
		};
	}

	const unavailable = code === 'verify_failed' || data.unavailable === true || /security check unavailable/i.test(server);
	if (unavailable) {
		const friendly = `The safety review could not run, so this ${noun} was not published. Try again in a few minutes.`;
		const message = withServer(friendly, server || 'Security check unavailable, try later.', status || 503);
		return {
			kind: 'security_unavailable',
			title: 'Security check unavailable',
			message,
			statusLine: `${verb} error: ${oneLine(message)}`,
		};
	}

	if (server || (status >= 400)) {
		const message = server
			? `${server}${httpSuffix(status)}`
			: `The server rejected this ${noun}${httpSuffix(status) || '.'}`;
		return {
			kind: 'error',
			title: `${verb} failed`,
			message,
			statusLine: `${verb} error: ${oneLine(message)}`,
		};
	}

	const detail = oneLine(typeof input.error === 'string' ? input.error : (input.error && input.error.message) || input.error || '');
	if (input.error && isNetworkFailure(input.error)) {
		const message = detail ? `Could not reach the server. ${detail}` : 'Could not reach the server.';
		return {
			kind: 'network',
			title: `${verb} failed`,
			message,
			statusLine: `${verb} error: ${oneLine(detail || message)}`,
		};
	}
	const message = !detail || detail === `${verb} failed`
		? `${verb} failed.`
		: (detail.startsWith(`${verb} failed`) ? detail : `${verb} failed. ${detail}`);
	return {
		kind: 'error',
		title: `${verb} failed`,
		message,
		statusLine: `${verb} error: ${oneLine(detail || message)}`,
	};
}

/** Parse a community upload response body. Non-JSON text becomes data.error. */
export function parseCommunityUploadBody(status, raw, ok) {
	const http = Number(status) || 0;
	const text = raw == null ? '' : String(raw);
	const trimmed = text.trim();
	let data = {};
	let parsed = true;
	if (trimmed) {
		try {
			const value = JSON.parse(trimmed);
			if (value && typeof value === 'object' && !Array.isArray(value)) data = value;
			else {
				data = { error: trimmed.slice(0, 300) };
				parsed = false;
			}
		} catch {
			data = { error: trimmed.slice(0, 300) };
			parsed = false;
		}
	}
	const httpOk = ok != null ? !!ok : (http >= 200 && http < 300);
	return { ok: httpOk && parsed, status: http, data };
}

/** Shown inside the publish dialog when Genre is set without a sub-genre. */
export function publishGenreBlockMessage(error) {
	const raw = oneLine(error);
	if (/sub-genre/i.test(raw)) return 'Choose a sub-genre before publishing, or set Genre to Uncategorized.';
	if (/genre/i.test(raw)) return 'Choose a genre from the list, or set Genre to Uncategorized.';
	return raw || 'Choose a genre before publishing.';
}

/** Shown inside the publish dialog when packing the creation context throws. */
export function publishContextPackMessage(error) {
	const detail = oneLine(error && error.message ? error.message : error);
	const why = detail ? ` (${detail})` : '';
	return `Could not prepare the creation context${why}. Uncheck Include creation context to publish the scene without it, or try again.`;
}

/**
 * Notes for a scene that was published but a follow-up step failed
 * (thumbnail capture, custom HDRI bytes). Null when there is nothing to say.
 */
export function publishedWithProblems({ updating = false, notes = [] } = {}) {
	const lines = (notes || []).map((note) => String(note || '').replace(/^\s*\(/, '').replace(/\)\s*$/, '').trim()).filter(Boolean);
	if (!lines.length) return null;
	const verb = updating ? 'Updated' : 'Uploaded';
	return {
		kind: 'partial',
		title: `${verb}, with a problem`,
		message: `The scene was published.\n\n${lines.join('\n\n')}`,
		statusLine: `${verb}, with a problem: ${oneLine(lines.join(' '))}`,
	};
}
