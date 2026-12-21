//   node unit.mjs
import { authorizeSceneDelete, isSceneOwner, newOwnerKey, ownerKeyHash, presentedOwnerKey } from '../../site-source/sceneExportPolicy.js';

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

const accountScene = { id: 'accountscene', ownerUserId: 'user-ada' };
const signedInOwner = await authorizeSceneDelete(accountScene, '', { id: 'user-ada' });
ok('signed-in owner can delete without the owner key', signedInOwner.ok === true, JSON.stringify(signedInOwner));
const otherAccount = await authorizeSceneDelete(accountScene, '', { id: 'user-bea' });
ok('signed-in non-owner is 403', otherAccount.status === 403, JSON.stringify(otherAccount));
const signedOutAccount = await authorizeSceneDelete(accountScene, '');
ok('signed-out delete of an account scene is 401', signedOutAccount.status === 401, JSON.stringify(signedOutAccount));
const legacySignedIn = await authorizeSceneDelete(legacy, '', { id: 'user-ada' });
ok('legacy scene stays undeletable for a signed-in user', legacySignedIn.status === 403, JSON.stringify(legacySignedIn));

console.log(`\n${n - fails}/${n} passed`);
process.exit(fails ? 1 : 0);
