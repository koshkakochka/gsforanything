// Source checks for the Community Publishing modal.
//   node unit.mjs
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const main = fs.readFileSync(path.join(root, 'site-source/main.js'), 'utf8');
const ctx = fs.readFileSync(path.join(root, 'site-source/creationContext.js'), 'utf8');

let fails = 0, n = 0;
const ok = (name, cond, extra = '') => {
	n++;
	if (!cond) fails++;
	console.log(`${cond ? 'PASS' : 'FAIL'} ${name}${extra ? ' — ' + extra : ''}`);
};

ok('Publishing modal uses the shared gsModal template',
	/function showCommunityPublishingModal[\s\S]*openGsModal\(\{[\s\S]*id: 'community-publishing-modal'/.test(main)
	&& /title: 'Publishing\.\.\.'/.test(main));
ok('Publishing modal cannot be dismissed by close, Escape, or backdrop',
	/id: 'community-publishing-modal'[\s\S]*closable: false[\s\S]*showClose: false[\s\S]*closeOnBackdrop: false/.test(main));
ok('upload shows Publishing after the publish dialog, then hides it before share or error UI',
	/showCommunityPublishingModal\(\{ updating: !!updateId \}\)/.test(main)
	&& /hideCommunityPublishingModal\(\);[\s\S]*if \(problem\) await gsAlert/.test(main)
	&& /hideCommunityPublishingModal\(\);[\s\S]*await presentCommunityUploadFailure/.test(main)
	&& /finally \{\s*hideCommunityPublishingModal\(\);\s*communityPublishInFlight = false;/.test(main));
ok('a second Community publish is ignored while one is in flight',
	/if \(communityPublishInFlight\) return null;/.test(main)
	&& /communityPublishInFlight = true;/.test(main));
ok('Publish submit ignores a second click while the first is packing or finishing',
	/let submitting = false;/.test(ctx)
	&& /if \(busy \|\| done \|\| submitting\) return;/.test(ctx)
	&& /publishHandle\?\.setBusy\(true\)/.test(ctx));

console.log(`\n${n - fails}/${n} passed`);
process.exit(fails ? 1 : 0);
