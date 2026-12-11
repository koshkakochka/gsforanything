// GS.environment records, HDRI presets, and the MCP tool text.
import assert from 'node:assert/strict';
import fs from 'fs';
import {
	HDRI_PRESETS, normalizeHex, normalizeSceneEnvironment, normalizeFog,
	sceneEnvironmentSignature, resolveHdriSource, environmentToolText, DEFAULT_AMBIENT
} from '../../site-source/sceneEnvironment.js';
import { environmentToolText as skillText } from '../../skills/gsforanything/scripts/gs-agent.mjs';

const ids = HDRI_PRESETS.map((p) => p.id);
assert.deepEqual(ids, ['day', 'sunset', 'night', 'night-park']);
for (const preset of HDRI_PRESETS) {
	assert.equal(preset.format, 'hdr');
	assert.match(preset.url, /^https:\/\/dl\.polyhaven\.org\/file\/ph-assets\/HDRIs\/hdr\/1k\/.+\.hdr$/);
	assert.match(preset.credit, /CC0/);
}

assert.equal(normalizeHex('#0B1530'), '#0b1530');
assert.equal(normalizeHex('0b1530'), '#0b1530');
assert.equal(normalizeHex('#abc'), '#aabbcc');
assert.equal(normalizeHex(0x0b1530), '#0b1530');
assert.equal(normalizeHex('javascript:alert(1)'), null);

assert.equal(normalizeSceneEnvironment(null), null);
assert.equal(normalizeSceneEnvironment({ color: 'nope', intensity: 1, ambient: DEFAULT_AMBIENT }), null);
const night = normalizeSceneEnvironment({
	color: '#0B1530', preset: 'night', intensity: 0.35, rotation: 400,
	fog: { color: '#0b1530', near: 4, far: 40 }, ambient: 0.08, sun: 0.12, exposure: 0.5
});
assert.equal(night.color, '#0b1530');
assert.equal(night.preset, 'night');
assert.equal(night.intensity, 0.35);
assert.equal(night.rotation, 40);
assert.deepEqual(night.fog, { type: 'linear', color: '#0b1530', near: 4, far: 40 });
assert.equal(night.ambient, 0.08);
assert.equal(normalizeFog({ color: '#111', density: 0.02 }).type, 'exp2');
assert.equal(sceneEnvironmentSignature(undefined), 'null');
assert.equal(sceneEnvironmentSignature(night), JSON.stringify(night));

const src = resolveHdriSource('night');
assert.equal(src.preset, 'night');
assert.match(src.url, /dikhololo_night_1k\.hdr$/);
assert.equal(resolveHdriSource('file:///etc/passwd'), null);
assert.equal(resolveHdriSource('https://example.test/sky.hdr').url, 'https://example.test/sky.hdr');

const sample = { color: '#0b1530', hdri: 'night', intensity: 0.35, background: true, ambient: 0.08, sun: 0.12, exposure: 0.5 };
const text = environmentToolText(sample);
assert.equal(text, skillText(sample));
assert.match(text, /GS\.environment\.setColor\("#0b1530"\)/);
assert.match(text, /await GS\.environment\.setHDRI\("night"/);
assert.match(text, /GS\.environment\.setLights/);
assert.equal(environmentToolText({}), '');
assert.match(environmentToolText({ clearHdri: true, clearFog: true }), /clearHDRI\(\)/);
assert.match(environmentToolText({ clearHdri: true, clearFog: true }), /setFog\(null\)/);

const server = fs.readFileSync(new URL('../../site-source/server.js', import.meta.url), 'utf8');
const prompts = fs.readFileSync(new URL('../../worker/prompts.js', import.meta.url), 'utf8');
for (const id of ['sunset', 'night-park', 'Dikhololo', 'GS.environment.setHDRI']) {
	assert.ok(server.includes(id), 'server prompt missing ' + id);
	assert.ok(prompts.includes(id), 'worker prompt missing ' + id);
}
assert.match(server, /GS\.environment\.setColor/);
assert.match(server, /dikhololo|starry outdoor night/);
assert.match(prompts, /GS\.environment\.setHDRI/);

console.log('unit ok', ids.join(', '));
