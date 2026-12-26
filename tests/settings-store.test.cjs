const test = require('node:test');
const assert = require('node:assert/strict');
const { loadUnit } = require('./load.cjs');
loadUnit('settings-store.js');
const S = window.SettingsStore;
const KEY = 'chess-video.tweaks.v1';
const DEFAULTS = { a: 1, b: 2, sfThreads: 1, sfGameThreads: 4 };
function fakeStorage(v) {
  const m = new Map(v === undefined ? [] : [[KEY, typeof v === 'string' ? v : JSON.stringify(v)]]);
  return {
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, x) => void m.set(k, x),
    json: () => (m.has(KEY) ? JSON.parse(m.get(KEY)) : null),
  };
}

test('stored settings go over the defaults, and a new setting has its default', () => {
  assert.deepEqual(S.read(fakeStorage(), DEFAULTS), DEFAULTS);
  assert.deepEqual(S.read(fakeStorage({ a: 5 }), DEFAULTS), { ...DEFAULTS, a: 5 });
});
test('stored text that is no settings gives the defaults', () => {
  for (const bad of ['{oops', 'null', '7', '"text"', 'true'])
    assert.deepEqual(S.read(fakeStorage(bad), DEFAULTS, S.carryEngine), DEFAULTS, bad);
});
test("a change writes its own key and leaves another tab's newer settings", () => {
  const st = fakeStorage({ a: 1, b: 2 });
  const mine = S.read(st, DEFAULTS);
  S.write(st, { ...mine, b: 9 }, 'b'); // another tab
  S.write(st, { ...mine, a: 5 }, 'a');
  assert.equal(st.json().a, 5);
  assert.equal(st.json().b, 9);
});
test('a change over unreadable settings writes them all afresh', () => {
  for (const bad of ['{oops', '7', 'null']) {
    const st = fakeStorage(bad);
    S.write(st, { ...DEFAULTS, a: 5 }, 'a');
    assert.deepEqual(st.json(), { ...DEFAULTS, a: 5 }, bad);
  }
});
test('Threads and Hash carry over to the game analysis once', () => {
  const st = fakeStorage({ sfThreads: 2, sfHash: 64 });
  assert.deepEqual(S.read(st, DEFAULTS, S.carryEngine), {
    ...DEFAULTS,
    sfThreads: 2,
    sfHash: 64,
    sfGameThreads: 2,
    sfGameHash: 64,
  });
  assert.equal(st.json().sfGameThreads, 2, 'stored before anything else writes');
  S.write(st, { ...st.json(), sfThreads: 3 }, 'sfThreads');
  assert.equal(S.read(st, DEFAULTS, S.carryEngine).sfGameThreads, 2, 'the live setting changes alone from then on');
});
test('nothing to carry writes nothing', () => {
  const st = fakeStorage();
  S.read(st, DEFAULTS, S.carryEngine);
  assert.equal(st.json(), null);
});
test('a full or refused storage loses no setting on the page', () => {
  const full = {
    ...fakeStorage({ sfThreads: 2 }),
    setItem() {
      throw new Error('QuotaExceededError');
    },
  };
  assert.equal(S.read(full, DEFAULTS, S.carryEngine).sfGameThreads, 2);
  assert.doesNotThrow(() => S.write(full, DEFAULTS, 'a'));
  const no = () => {
    throw new Error('SecurityError');
  };
  assert.deepEqual(S.read({ getItem: no, setItem: no }, DEFAULTS, S.carryEngine), DEFAULTS);
});
