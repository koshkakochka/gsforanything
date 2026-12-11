// List 2D community scenes that still have no preview, or upload one image
// for a scene. Rendering happens in the browser (open the scene); this script
// only talks to the API.
//
//   node scripts/backfill-community-previews.mjs --host https://dev.gsforanything.com
//   node scripts/backfill-community-previews.mjs --host https://dev.gsforanything.com --id SCENE --file preview.jpg --owner-key KEY
import { readFileSync } from 'fs';

const args = process.argv.slice(2);
const opt = (name, fallback = '') => {
	const i = args.indexOf(name);
	return i >= 0 && args[i + 1] ? args[i + 1] : fallback;
};
const host = (opt('--host', 'https://dev.gsforanything.com')).replace(/\/$/, '');
const id = opt('--id');
const file = opt('--file');
const ownerKey = opt('--owner-key');

const list = await fetch(`${host}/api/community-scenes`).then((r) => r.json());
const scenes = Array.isArray(list.scenes) ? list.scenes : [];

if (id && file) {
	const bytes = readFileSync(file);
	const type = file.endsWith('.png') ? 'image/png' : file.endsWith('.webp') ? 'image/webp' : 'image/jpeg';
	const thumbnail = `data:${type};base64,${bytes.toString('base64')}`;
	const headers = { 'content-type': 'application/json' };
	if (ownerKey) headers['x-gs-owner-key'] = ownerKey;
	const res = await fetch(`${host}/api/community/${encodeURIComponent(id)}/thumbnail`, {
		method: 'PUT',
		headers,
		body: JSON.stringify({ thumbnail }),
	});
	const body = await res.json().catch(() => ({}));
	console.log(res.status, JSON.stringify(body));
	process.exit(res.ok ? 0 : 1);
}

const missing = [];
for (const scene of scenes) {
	if (scene.sceneMode === '2d' || scene.sceneMode === '2.5d') {
		if (!scene.hasThumbnail) missing.push(scene);
		continue;
	}
	if (scene.sceneMode) continue;
	const detail = await fetch(`${host}/api/community-scenes/${encodeURIComponent(scene.id)}`).then((r) => r.json());
	if ((detail.sceneMode === '2d' || detail.sceneMode === '2.5d') && !detail.hasThumbnail && !scene.hasThumbnail) {
		missing.push({ ...scene, sceneMode: detail.sceneMode });
	}
}
console.log(`${missing.length} flat scene${missing.length === 1 ? '' : 's'} without a preview`);
for (const scene of missing) {
	console.log(`${scene.sceneMode}\t${scene.id}\t${scene.name}`);
}
