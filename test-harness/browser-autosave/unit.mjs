// Pure helpers for browser autosave.
// node unit.mjs
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import {
	shareSceneIdFromLocation,
	sceneDocumentWorthSaving,
	shouldOfferRestorePrompt,
	newerAutosaveRecord,
	formatAutosaveWhen,
} from '../../site-source/sceneAutosave.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const main = fs.readFileSync(path.join(root, 'site-source/main.js'), 'utf8');
const settings = fs.readFileSync(path.join(root, 'site-source/gsSettings.js'), 'utf8');
const sync = fs.readFileSync(path.join(root, 'worker/sync-public.sh'), 'utf8');
const vercel = fs.readFileSync(path.join(root, 'vercel.json'), 'utf8');

let fails = 0, n = 0;
const ok = (name, cond, extra = '') => {
	n++;
	if (!cond) fails++;
	console.log(`${cond ? 'PASS' : 'FAIL'} ${name}${extra ? ' — ' + extra : ''}`);
};

ok('plain / is not a share link', shareSceneIdFromLocation({ pathname: '/', search: '' }) === '');
ok('/e/:id is a share link', shareSceneIdFromLocation({ pathname: '/e/abc123', search: '' }) === 'abc123');
ok('/s/:id is a share link', shareSceneIdFromLocation({ pathname: '/s/abc123', search: '' }) === 'abc123');
ok('?scene= is a share link', shareSceneIdFromLocation({ pathname: '/', search: '?scene=abc123' }) === 'abc123');

ok('empty scene document is not worth saving', !sceneDocumentWorthSaving({ version: 1, name: 'Untitled', codeBlocks: [] }));
ok('code blocks make a scene worth saving', sceneDocumentWorthSaving({ codeBlocks: ['scene.add(x)'] }));
ok('imported models make a scene worth saving', sceneDocumentWorthSaving({ codeBlocks: [], importedModels: [{ id: 'm1' }] }));

const record = { savedAt: '2026-12-22T12:00:00.000Z', dismissed: false, scene: { codeBlocks: ['x'] } };
ok('plain / offers restore when an autosave exists', shouldOfferRestorePrompt({ record, shareSceneId: '' }));
ok('dismissed autosave does not offer the prompt', !shouldOfferRestorePrompt({ record: { ...record, dismissed: true } }));
ok('share links do not offer the prompt', !shouldOfferRestorePrompt({ record, shareSceneId: 'abc' }));
ok('display-only does not offer the prompt', !shouldOfferRestorePrompt({ record, displayOnly: true }));

ok('newerAutosaveRecord prefers the later save',
	newerAutosaveRecord(
		{ savedAt: '2026-12-22T12:00:00.000Z' },
		{ savedAt: '2026-12-22T13:00:00.000Z' }
	).savedAt === '2026-12-22T13:00:00.000Z');
ok('formatAutosaveWhen returns a label', !!formatAutosaveWhen('2026-12-22T12:00:00.000Z'));

ok('main.js installs scene autosave', /installSceneAutosave\(/.test(main));
ok('plain refresh still does not restore every stored model',
	!/restoreStored\?\.\(\)/.test(main) && !/restoreStored\(\)/.test(main));
ok('loading a scene still restores that scene\'s models by id', /restoreStored\(storedIds\)/.test(main));
ok('clearing the scene dismisses the prompt without requiring a delete', /gsAutosave\?\.onClear/.test(main));
ok('Scenes tab can render the autosave entry', /appendScenesEntry/.test(main));
ok('chat can restore the autosave', /id: 'scenes\.restoreAutosave'/.test(settings));
ok('chat can dismiss the restore prompt', /id: 'scenes\.dismissAutosave'/.test(settings));
ok('worker assets include sceneAutosave.js', /sceneAutosave\.js/.test(sync));
ok('Vercel includeFiles lists sceneAutosave.js', /site-source\/sceneAutosave\.js/.test(vercel));

console.log(`\n${n - fails} passed, ${fails} failed`);
process.exit(fails ? 1 : 0);
