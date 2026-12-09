// Rewrite GS_BUILD in the published version.js so this deploy shows its own
// commit and date. The version number stays the GS_VERSION constant.
import { execSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const target = resolve(root, 'worker/public/version.js');
const commit = execSync('git rev-parse --short=7 HEAD', { cwd: root }).toString().trim();
const date = new Date().toISOString().slice(0, 10);
let src = readFileSync(target, 'utf8');
const next = `export const GS_BUILD = { commit: '${commit}', date: '${date}' };`;
if (!/export const GS_BUILD = \{[^}]*\};/.test(src)) {
	console.error('stamp-version: GS_BUILD not found in', target);
	process.exit(1);
}
src = src.replace(/export const GS_BUILD = \{[^}]*\};/, next);
writeFileSync(target, src);
console.log('stamped', target, next);
