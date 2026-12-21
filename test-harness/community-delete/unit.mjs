//   node unit.mjs
import { authorizeSceneDelete, authorizeSceneRename, isSceneOwner, newOwnerKey, ownerKeyHash, presentedOwnerKey, sceneOwnedByAccount } from '../../site-source/sceneExportPolicy.js';

let fails = 0, n = 0;
const ok = (name, cond, extra = '') => { n++; if (!cond) fails++; console.log(`${cond ? 'PASS' : 'FAIL'} ${name}${extra ? ' — ' + extra : ''}`); };

ok('blank owner key is empty', presentedOwnerKey('') === '' && presentedOwnerKey('  ') === '' && presentedOwnerKey(null) === '');
ok('owner key is trimmed', presentedOwnerKey('  abc  ') === 'abc');

const key = newOwnerKey();
const rec = { id: 'ownedscene1', ownerKeyHash: await ownerKeyHash(key) };
ok('matching key is the owner', await isSceneOwner(rec, key));

const missing = await authorizeSceneDelete(rec, '');
ok('anonymous delete is 403', missing.ok === false && missing.status === 403, JSON.stringify(missing));
const allowed = await authorizeSceneDelete(rec, key);
ok('owner key alone cannot delete an anonymous scene', allowed.ok === false && allowed.status === 403, JSON.stringify(allowed));

const legacy = { id: 'legacyscene' };
ok('legacy record has no owner', !(await isSceneOwner(legacy, key)));
ok('legacy delete is 403', (await authorizeSceneDelete(legacy, key, { id: 'user-ada' })).status === 403);

const accountScene = { id: 'accountscene', ownerId: 'user-ada', ownerUserId: 'user-ada' };
ok('owner id matches the signed-in account', sceneOwnedByAccount(accountScene, { id: 'user-ada' }) === true);
ok('signed-in owner can delete', (await authorizeSceneDelete(accountScene, '', { id: 'user-ada' })).ok === true);
ok('signed-in non-owner is 403', (await authorizeSceneDelete(accountScene, '', { id: 'user-bea' })).status === 403);
ok('signed-out delete of an account scene is 403', (await authorizeSceneDelete(accountScene, '')).status === 403);
ok('signed-in user cannot delete an anonymous scene', (await authorizeSceneDelete(rec, key, { id: 'user-ada' })).status === 403);

ok('anonymous rename is 403', (await authorizeSceneRename(rec, key)).status === 403);
ok('signed-in owner can rename', (await authorizeSceneRename(accountScene, '', { id: 'user-ada' })).ok === true);
ok('signed-in non-owner rename is 403', (await authorizeSceneRename(accountScene, '', { id: 'user-bea' })).status === 403);
ok('signed-out rename of an account scene is 403', (await authorizeSceneRename(accountScene, '')).status === 403);
ok('signed-in user cannot rename an anonymous scene', (await authorizeSceneRename(legacy, '', { id: 'user-ada' })).status === 403);

console.log(`\n${n - fails}/${n} passed`);
process.exit(fails ? 1 : 0);
