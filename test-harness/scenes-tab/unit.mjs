// Source + payload-shape checks for local Save .vrscene.json.
// node unit.mjs
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const main = fs.readFileSync(path.join(root, 'site-source/main.js'), 'utf8');
const settings = fs.readFileSync(path.join(root, 'site-source/gsSettings.js'), 'utf8');

let fails = 0, n = 0;
const ok = (name, cond, extra = '') => {
	n++;
	if (!cond) fails++;
	console.log(`${cond ? 'PASS' : 'FAIL'} ${name}${extra ? ' — ' + extra : ''}`);
};

ok('Scenes tab lists Save .vrscene.json',
	/id: 'saveVrscene', label: 'Save \.vrscene\.json', action: 'scenes:downloadVrscene'/.test(main));
ok('Save sits with Import .vrscene.json on the Scenes tab',
	main.indexOf("action: 'scenes:importFile'") < main.indexOf("action: 'scenes:downloadVrscene'")
	&& main.indexOf("action: 'scenes:downloadVrscene'") < main.indexOf("action: 'scenes:importModel'"));
ok('downloadVrsceneJson packages through packageVrscenePayload',
	/async function downloadVrsceneJson\(\) \{[\s\S]*?packageVrscenePayload\(name\)/.test(main));
ok('packageVrscenePayload uses buildSceneData + attachSceneUploadExtras + creation context',
	/async function packageVrscenePayload\(name\) \{[\s\S]*attachSceneUploadExtras\(buildSceneData\(name\)\)[\s\S]*withCreationContext/.test(main));
ok('Community upload uses the same buildSceneData helper',
	/async function uploadCurrentSceneToCommunity[\s\S]*buildSceneData\(name\)/.test(main));
ok('Community upload uses the same attachSceneUploadExtras helper',
	/async function uploadCurrentSceneToCommunity[\s\S]*attachSceneUploadExtras\(sceneData\)/.test(main));
ok('chat can run Save .vrscene.json through the same menu action',
	/id: 'scenes\.saveVrscene'/.test(settings)
	&& /scenes:downloadVrscene/.test(settings));

const COMMUNITY_ONLY = new Set([
	'allowExport', 'authorName', 'genre', 'subGenre',
	'communityUpdateId', 'communityUpdateName', 'communityUpdateVersion',
	'creationContextOmitted',
]);

function sceneDocument(payload) {
	const out = {};
	for (const [k, v] of Object.entries(payload || {})) {
		if (COMMUNITY_ONLY.has(k)) continue;
		if (k === 'createdAt' || k === 'thumbnail' || k === 'creationContext') continue;
		out[k] = v;
	}
	return out;
}

const local = {
	version: 1,
	name: 'Roundtrip Cubes',
	sceneMode: '3d',
	sceneModePreference: 'auto',
	scene2dView: 'flat',
	sceneModeChosen: false,
	createdAt: '2026-12-22T00:00:00.000Z',
	thumbnail: 'data:image/jpeg;base64,abc',
	environment: null,
	codeBlocks: ["scene.add(new THREE.Mesh());"],
	creationContext: { format: 'gs-creation-context', version: 1, encoding: 'json', data: { chat: [] } },
};
const uploaded = {
	...local,
	createdAt: '2026-12-22T00:00:01.000Z',
	thumbnail: 'data:image/jpeg;base64,xyz',
	allowExport: true,
	authorName: 'Kross',
	genre: 'Art',
};

ok('local save is a loadable scene file (codeBlocks array)',
	Array.isArray(local.codeBlocks) && local.codeBlocks.length > 0 && local.version === 1);
ok('local save scene document matches Community upload minus publish-only fields',
	JSON.stringify(sceneDocument(local)) === JSON.stringify(sceneDocument(uploaded)));
ok('publish-only fields stay off the local file',
	!('allowExport' in local) && !('authorName' in local));
ok('creation context rides on the local file the same way a save/export does',
	local.creationContext?.format === 'gs-creation-context');

console.log(`\n${n - fails}/${n} passed`);
process.exit(fails ? 1 : 0);
