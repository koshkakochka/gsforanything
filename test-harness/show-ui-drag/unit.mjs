import {
  UI_TOGGLE_POS_KEY,
  clampUiTogglePosition,
  parseUiTogglePosition,
  readUiTogglePosition,
  writeUiTogglePosition
} from '../../site-source/uiToggleDrag.js';

const results = [];
const ok = (n, c, e = '') => {
  results.push(`${c ? 'PASS' : 'FAIL'} ${n}${c || !e ? '' : ' ' + e}`);
  console.log(results.at(-1));
};

const box = { left: 8, top: 8, right: 392, bottom: 792 };

{
  const p = clampUiTogglePosition(20, 20, 80, 36, box);
  ok('inside stays put', p.left === 20 && p.top === 20, JSON.stringify(p));
}
{
  const p = clampUiTogglePosition(400, 900, 80, 36, box);
  ok('past right/bottom is pulled in', p.left === 312 && p.top === 756, JSON.stringify(p));
}
{
  const p = clampUiTogglePosition(-40, -10, 80, 36, box);
  ok('past left/top is pulled in', p.left === 8 && p.top === 8, JSON.stringify(p));
}
{
  const tiny = { left: 0, top: 0, right: 40, bottom: 20 };
  const p = clampUiTogglePosition(10, 10, 80, 36, tiny);
  ok('tiny box pins to the origin of the box', p.left === 0 && p.top === 0, JSON.stringify(p));
}

ok('parse null', parseUiTogglePosition(null) === null);
ok('parse junk', parseUiTogglePosition('{nope') === null);
ok('parse missing fields', parseUiTogglePosition('{"left":1}') === null);
ok('parse numbers', JSON.stringify(parseUiTogglePosition('{"left":12.5,"top":40}')) === JSON.stringify({ left: 12.5, top: 40 }));

const mem = new Map();
const storage = {
  getItem: (k) => (mem.has(k) ? mem.get(k) : null),
  setItem: (k, v) => { mem.set(k, String(v)); },
  removeItem: (k) => { mem.delete(k); }
};
ok('empty storage is unset', readUiTogglePosition(storage) === null);
writeUiTogglePosition(storage, { left: 120.4, top: 88.6 });
ok('write uses the stable key', mem.get(UI_TOGGLE_POS_KEY) === JSON.stringify({ left: 120, top: 89 }), mem.get(UI_TOGGLE_POS_KEY));
ok('read returns the saved spot', JSON.stringify(readUiTogglePosition(storage)) === JSON.stringify({ left: 120, top: 89 }));
writeUiTogglePosition(storage, null);
ok('clear removes the key', readUiTogglePosition(storage) === null && !mem.has(UI_TOGGLE_POS_KEY));

const failed = results.filter((r) => r.startsWith('FAIL'));
console.log(`\n${results.length - failed.length}/${results.length} passed`);
if (failed.length) process.exit(1);
