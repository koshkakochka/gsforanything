// In-place update of a community upload. The gallery has no accounts: the
// uploader proves ownership with the same owner key minted at POST time
// (sceneExportPolicy.js). This module is the shared rules for the Worker
// and the Vercel server. Storage of the record and of the previous copies
// stays in those two hosts.
//
// `version` on a community record is the upload iteration the gallery shows
// ("v3"). New uploads are 1. The scene-file format version the editor writes
// is also 1, so existing rows already read as v1. The client cannot set it.

import { communityHdriPath, environmentHdriForRecord } from './sceneHdri.js';
import { listThumbFields, thumbStub } from './sceneThumbnail.js';

export const PREVIOUS_VERSIONS_KEPT = 3;
// Three full scene copies are cheap next to KV's 25 MiB cap and a Blob
// scene. Past this, older copies are dropped and a single oversized copy
// keeps its title and description but not its code.
export const PREVIOUS_VERSIONS_MAX_CHARS = 4_000_000;

export const previousVersionsKey = (id) => `scene:${id}:prev`;
export const previousThumbKey = (id, version) => `scene:${id}:thumb:v${version}`;
export const HISTORY_BLOB_PREFIX = 'community-scene-history/';
export const THUMB_HISTORY_BLOB_PREFIX = 'community-scene-thumb-history/';
export const historyBlobPath = (id) => `${HISTORY_BLOB_PREFIX}${id}.json`;
export const thumbHistoryBlobPath = (id, version) => `${THUMB_HISTORY_BLOB_PREFIX}${id}-v${version}`;

/** Upload iteration. Missing or junk counts as 1 (the original upload). */
export function uploadVersionOf(record) {
	const n = Number(record && record.version);
	if (!Number.isInteger(n) || n < 1 || n > 1_000_000) return 1;
	return n;
}

/** Thumbnail list fields. After the first update the URL carries ?v= so a
 *  year-long immutable cache of the original image does not hide the new one. */
export function versionedThumbFields(id, hasThumbnail, version, thumbRev = 0) {
	const fields = listThumbFields(id, !!hasThumbnail);
	const v = uploadVersionOf({ version });
	if (fields.thumbUrl && v > 1) fields.thumbUrl = `${fields.thumbUrl}?v=${v}`;
	const rev = Number(thumbRev);
	if (fields.thumbUrl && Number.isInteger(rev) && rev > 0) {
		fields.thumbUrl += `${fields.thumbUrl.includes('?') ? '&' : '?'}r=${rev}`;
	}
	return fields;
}

export function versionedThumbStub(id, version, extra = {}) {
	const stub = thumbStub(id, extra);
	const v = uploadVersionOf({ version });
	if (v > 1 && stub.url) stub.url = `${stub.url}?v=${v}`;
	return stub;
}

/** What to keep from the record about to be replaced. No owner hash, no
 *  creation-context blob, no HDRI bytes (those can be megabytes). */
export function previousVersionSnapshot(record) {
	const version = uploadVersionOf(record);
	const snap = {
		version,
		updatedAt: (record && (record.updatedAt || record.createdAt)) || null,
		name: (record && record.name) || 'Untitled',
		codeBlocks: record && Array.isArray(record.codeBlocks) ? record.codeBlocks : [],
	};
	if (record && typeof record.description === 'string' && record.description) snap.description = record.description;
	if (record && record.allowExport === false) snap.allowExport = false;
	if (record && record.genre) snap.genre = record.genre;
	if (record && record.subGenre) snap.subGenre = record.subGenre;
	const thumb = record && record.thumbnail;
	snap.hasThumbnail = !!(thumb && typeof thumb === 'object' && thumb.stored === 'separate');
	return snap;
}

/** Newest first. `dropped` are the copies the caller should delete (thumbs). */
export function pushPreviousVersion(history, snapshot) {
	const prev = Array.isArray(history) ? history.filter((x) => x && typeof x === 'object') : [];
	const dropped = [];
	let next = [snapshot, ...prev];
	while (next.length > PREVIOUS_VERSIONS_KEPT) dropped.push(next.pop());
	while (next.length > 1 && JSON.stringify(next).length > PREVIOUS_VERSIONS_MAX_CHARS) dropped.push(next.pop());
	if (next.length === 1 && JSON.stringify(next).length > PREVIOUS_VERSIONS_MAX_CHARS) {
		const slim = { ...snapshot, codeOmitted: true };
		delete slim.codeBlocks;
		next = [slim];
	}
	return { history: next, dropped };
}

/** Split a PUT body. Ownership, version, and the id are ignored. Flags say
 *  which optional fields the client actually sent, so an omitted description
 *  or genre does not wipe what is already stored. */
export function splitCommunityUpdate(body) {
	const src = body && typeof body === 'object' && !Array.isArray(body) ? body : {};
	const {
		creationContext,
		allowExport: allowExportRaw,
		ownerKey: _ownerKey,
		ownerKeyHash: _ownerKeyHash,
		isOwner: _isOwner,
		thumbnail: thumbRaw,
		description: descRaw,
		genre: genreRaw,
		subGenre: subGenreRaw,
		version: _version,
		previousVersions: _previousVersions,
		environmentHdri: hdriRaw,
		id: _id,
		createdAt: _createdAt,
		updatedAt: _updatedAt,
		uploadedAt: _uploadedAt,
		...cleanFields
	} = src;
	return {
		creationContext,
		allowExportRaw,
		thumbRaw,
		descRaw,
		genreRaw,
		subGenreRaw,
		hdriRaw,
		cleanFields,
		hasDescription: Object.prototype.hasOwnProperty.call(src, 'description'),
		hasGenre: Object.prototype.hasOwnProperty.call(src, 'genre') || Object.prototype.hasOwnProperty.call(src, 'subGenre'),
		hasAllowExport: Object.prototype.hasOwnProperty.call(src, 'allowExport'),
		hasHdri: Object.prototype.hasOwnProperty.call(src, 'environmentHdri'),
		hasName: Object.prototype.hasOwnProperty.call(src, 'name'),
		hasContext: src.creationContext != null,
	};
}

/**
 * Next stored environmentHdri, and whether the file bytes beside the scene
 * should be deleted. `clear` lets a follow-up PUT store a new file (the
 * one-shot HDRI route refuses a second write while bytes are already there).
 * A url that points at this scene's own HDRI endpoint is the loaded file,
 * not a new one: keep the bytes and the file descriptor.
 */
export function nextEnvironmentHdri(existing, split, id) {
	const prev = existing && existing.environmentHdri ? existing.environmentHdri : null;
	if (!split || !split.hasHdri) return { hdri: prev, bytes: 'keep' };
	const next = environmentHdriForRecord(split.hdriRaw, id);
	if (!next) return { hdri: null, bytes: prev && prev.kind === 'file' ? 'clear' : 'keep' };
	if (next.kind === 'file') return { hdri: next, bytes: 'clear' };
	if (next.kind === 'url' && next.url === communityHdriPath(id) && prev && prev.kind === 'file') {
		return { hdri: { ...prev, background: next.background }, bytes: 'keep' };
	}
	return { hdri: next, bytes: prev && prev.kind === 'file' ? 'clear' : 'keep' };
}
