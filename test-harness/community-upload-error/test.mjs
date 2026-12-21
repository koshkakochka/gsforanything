// Dialog copy for a failed Community upload, and that it matches the server.
//   node --test test-harness/community-upload-error/test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { COMMUNITY_UPLOAD_LIMIT, reviewCommunityUpload } from '../../worker/sceneReview.js';
import {
	COMMUNITY_UPLOAD_MAX,
	COMMUNITY_UPLOAD_WINDOW_MINUTES,
	describeCommunityUploadFailure,
	parseCommunityUploadBody,
	publishContextPackMessage,
	publishGenreBlockMessage,
	publishedWithProblems,
} from '../../site-source/communityUploadError.js';

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '../..');

test('the dialog names the same limit the server enforces', () => {
	assert.equal(COMMUNITY_UPLOAD_MAX, COMMUNITY_UPLOAD_LIMIT.max);
	assert.equal(COMMUNITY_UPLOAD_WINDOW_MINUTES * 60 * 1000, COMMUNITY_UPLOAD_LIMIT.windowMs);
	const sync = readFileSync(join(repoRoot, 'worker/sync-public.sh'), 'utf8');
	const vercel = readFileSync(join(repoRoot, 'vercel.json'), 'utf8');
	assert.match(sync, /communityUploadError\.js/);
	assert.match(vercel, /site-source\/communityUploadError\.js/);
});

test('the ninth upload from one network is the rate-limit dialog', async () => {
	const ip = `upload-error-${Date.now()}`;
	const code = ['scene.add(new THREE.Mesh())'];
	for (let i = 0; i < COMMUNITY_UPLOAD_LIMIT.max; i++) {
		const allowed = await reviewCommunityUpload({}, code, ip, null, { recordLedger: false });
		assert.equal(allowed, null);
	}
	const blocked = await reviewCommunityUpload({}, code, ip, null, { recordLedger: false });
	assert.equal(blocked.status, 429);
	assert.equal(blocked.body.code, 'rate_limited');
	const described = describeCommunityUploadFailure({ status: blocked.status, data: blocked.body });
	assert.equal(described.kind, 'rate_limit');
	assert.equal(described.title, 'Too many uploads');
	assert.match(described.message, new RegExp(`${COMMUNITY_UPLOAD_MAX} scenes every ${COMMUNITY_UPLOAD_WINDOW_MINUTES} minutes`));
	assert.match(described.message, /Wait a few minutes/);
	assert.match(described.message, new RegExp(blocked.body.error.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
	assert.match(described.message, /HTTP 429/);
	assert.match(described.statusLine, /^Upload error:/);
	const updating = describeCommunityUploadFailure({ updating: true, status: blocked.status, data: blocked.body });
	assert.match(updating.statusLine, /^Update error:/);
	assert.equal(updating.title, 'Too many uploads');
});

test('an unavailable security check explains that the scene was not published', () => {
	const described = describeCommunityUploadFailure({
		status: 503,
		data: { error: 'Security check unavailable, try later.', code: 'verify_failed' },
	});
	assert.equal(described.kind, 'security_unavailable');
	assert.equal(described.title, 'Security check unavailable');
	assert.match(described.message, /safety review could not run/);
	assert.match(described.message, /not published/);
	assert.match(described.message, /Try again in a few minutes/);
	assert.match(described.message, /Security check unavailable, try later\./);
	assert.match(described.message, /HTTP 503/);
	const specific = describeCommunityUploadFailure({
		status: 503,
		data: { error: 'grok-4.7: internal error', code: 'verify_failed', model: 'grok-4.7' },
	});
	assert.equal(specific.kind, 'security_unavailable');
	assert.match(specific.message, /grok-4\.7: internal error/);
	assert.match(specific.message, /HTTP 503/);
});

test('findings stay on the Upload blocked dialog and are not a second alert', () => {
	const described = describeCommunityUploadFailure({
		status: 422,
		data: {
			error: 'This scene was rejected by the security review.',
			code: 'security',
			findings: [{ reason: 'Sends data off the page', snippet: "fetch('https://evil.example')" }],
		},
	});
	assert.equal(described.kind, 'findings');
	assert.equal(described.title, 'Upload blocked');
	assert.equal(described.message, 'This scene was rejected by the security review.');
	assert.equal(described.statusLine, 'Upload error: This scene was rejected by the security review.');
});

test('other server errors and non-JSON bodies keep the server text and status', () => {
	const parsed = parseCommunityUploadBody(500, 'upstream down', false);
	assert.equal(parsed.ok, false);
	assert.equal(parsed.data.error, 'upstream down');
	const described = describeCommunityUploadFailure({ status: parsed.status, data: parsed.data });
	assert.equal(described.kind, 'error');
	assert.equal(described.title, 'Upload failed');
	assert.equal(described.message, 'upstream down (HTTP 500)');
	const empty = describeCommunityUploadFailure({ status: 502, data: {} });
	assert.match(empty.message, /rejected this scene/);
	assert.match(empty.message, /HTTP 502/);
	const named = describeCommunityUploadFailure({
		status: 400,
		data: { error: 'Invalid scene data: missing codeBlocks array' },
	});
	assert.equal(named.message, 'Invalid scene data: missing codeBlocks array (HTTP 400)');
	const objectError = describeCommunityUploadFailure({
		status: 400,
		data: { error: { message: 'Genre is incomplete' } },
	});
	assert.match(objectError.message, /Genre is incomplete/);
	assert.match(objectError.message, /HTTP 400/);
});

test('a network failure says the server could not be reached', () => {
	const err = new TypeError('Failed to fetch');
	const described = describeCommunityUploadFailure({ error: err });
	assert.equal(described.kind, 'network');
	assert.equal(described.title, 'Upload failed');
	assert.match(described.message, /Could not reach the server/);
	assert.match(described.message, /Failed to fetch/);
	const update = describeCommunityUploadFailure({ updating: true, error: err });
	assert.equal(update.title, 'Update failed');
	const other = describeCommunityUploadFailure({ error: new Error('sceneData is undefined') });
	assert.equal(other.kind, 'error');
	assert.match(other.message, /sceneData is undefined/);
	assert.doesNotMatch(other.message, /Could not reach the server/);
});

test('a theme upload does not claim the scene limit', () => {
	const described = describeCommunityUploadFailure({
		subject: 'theme',
		status: 429,
		data: { error: 'Too many uploads from this network. Wait a few minutes and try again.', code: 'rate_limited' },
	});
	assert.equal(described.kind, 'rate_limit');
	assert.doesNotMatch(described.message, new RegExp(`${COMMUNITY_UPLOAD_MAX} scenes`));
	assert.match(described.message, /Too many uploads from this network/);
	assert.match(described.message, /HTTP 429/);
});

test('publish-dialog problems are sentences, and a saved scene can still report a follow-up', () => {
	assert.match(publishGenreBlockMessage('Unknown sub-genre'), /Choose a sub-genre/);
	assert.match(publishGenreBlockMessage('Unknown genre'), /Choose a genre/);
	assert.match(publishContextPackMessage(new Error('gzip failed')), /gzip failed/);
	assert.match(publishContextPackMessage(new Error('gzip failed')), /Include creation context/);
	assert.equal(publishedWithProblems({ notes: ['', '   '] }), null);
	const partial = publishedWithProblems({ notes: [' (HDRI not saved: HTTP 413)'] });
	assert.equal(partial.title, 'Uploaded, with a problem');
	assert.match(partial.message, /The scene was published/);
	assert.match(partial.message, /HDRI not saved: HTTP 413/);
	assert.doesNotMatch(partial.message, /^\s*\(/);
});

test('valid JSON stays a success and a JSON error string is not dropped', () => {
	const ok = parseCommunityUploadBody(200, JSON.stringify({ ok: true, id: 'abc' }), true);
	assert.equal(ok.ok, true);
	assert.equal(ok.data.id, 'abc');
	const bad = parseCommunityUploadBody(400, JSON.stringify({ error: 'nope', code: 'rate_limited' }), false);
	assert.equal(bad.ok, false);
	assert.equal(bad.data.code, 'rate_limited');
});
