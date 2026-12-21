//   node unit.mjs
import { authorizeSceneDelete, authorizeSceneRename, isSceneOwner, newOwnerKey, ownerKeyHash, presentedOwnerKey } from '../../site-source/sceneExportPolicy.js';

let fails = 0, n = 0;
const ok = (name, cond, extra = '') => { n++; if (!cond) fails++; console.log(`${cond ? 'PASS' : 'FAIL'} ${name}${extra ? ' — ' + extra : ''}`); };

ok('blank owner key is empty', presentedOwnerKey('') === '' && presentedOwnerKey('  ') === '' && presentedOwnerKey(null) === '');
ok('owner key is trimmed', presentedOwnerKey('  abc  ') === 'abc');

const key = newOwnerKey();
const rec = { id: 'ownedscene1', ownerKeyHash: await ownerKeyHash(key) };
ok('matching key is the owner', await isSceneOwner(rec, key));

const missing = await authorizeSceneDelete(rec, '');
ok('no key is 401', missing.ok === false && missing.status === 401, JSON.stringify(missing));
const blank = await authorizeSceneDelete(rec, '   ');
ok('whitespace key is 401', blank.ok === false && blank.status === 401);
const wrong = await authorizeSceneDelete(rec, newOwnerKey());
ok('wrong key is 403', wrong.ok === false && wrong.status === 403, JSON.stringify(wrong));
const allowed = await authorizeSceneDelete(rec, key);
ok('creator key is allowed', allowed.ok === true);

const legacy = { id: 'legacyscene' };
ok('legacy record has no owner', !(await isSceneOwner(legacy, key)));
const legacyNoKey = await authorizeSceneDelete(legacy, '');
ok('legacy without a key is 401', legacyNoKey.status === 401);
const legacyWithKey = await authorizeSceneDelete(legacy, key);
ok('legacy with any key is 403', legacyWithKey.status === 403, JSON.stringify(legacyWithKey));

const renameMissing = await authorizeSceneRename(rec, '');
ok('rename with no key is 401', renameMissing.status === 401, JSON.stringify(renameMissing));
const renameWrong = await authorizeSceneRename(rec, newOwnerKey());
ok('rename with the wrong key is 403', renameWrong.status === 403, JSON.stringify(renameWrong));
ok('rename with the creator key is allowed', (await authorizeSceneRename(rec, key)).ok === true);
ok('legacy rename without a key is 401', (await authorizeSceneRename(legacy, '')).status === 401);
ok('legacy rename with any key is 403', (await authorizeSceneRename(legacy, key)).status === 403);

console.log(`\n${n - fails}/${n} passed`);
process.exit(fails ? 1 : 0);
