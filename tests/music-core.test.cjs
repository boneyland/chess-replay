// MusicCore: the bundled tracks and the playlist rules (which ticked tracks play, in what order, what's next)
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadUnit } = require('./load.cjs');
loadUnit('music-core.js');
const M = window.MusicCore;
const avail = [...M.BUNDLED_IDS, 'u:1'];

test('five bundled tracks, each pinned, with ids and the cache it is kept in', () => {
  assert.equal(M.FILES.length, 5);
  for (const f of M.FILES) {
    assert.match(f.id, /^b:[a-z0-9-]+$/);
    assert.equal(f.id, 'b:' + f.name.replace(/\.mp3$/, ''));
    assert.match(f.sha256, /^[0-9a-f]{64}$/);
    assert.ok(f.size > 1e6 && f.duration > 60 && f.title && f.performer && f.licence && f.licenceUrl && f.source);
  }
  assert.deepEqual(
    M.BUNDLED_IDS,
    M.FILES.map((f) => f.id),
  );
  assert.equal(M.CACHE, 'chess-music-1');
  assert.equal(M.BASE, 'music/');
});

test('the playlist plays the ticked tracks in list order', () => {
  assert.deepEqual(M.order(null, avail), M.BUNDLED_IDS, 'nothing chosen yet: the bundled tracks');
  assert.deepEqual(M.order(['u:1', 'b:satie-gymnopedie-1'], avail), ['b:satie-gymnopedie-1', 'u:1']);
});

test('ticked tracks whose files are gone are skipped; none left falls back to the bundled ones', () => {
  assert.deepEqual(M.order(['u:9', 'u:1'], avail), ['u:1']);
  assert.deepEqual(M.order(['u:9'], avail), M.BUNDLED_IDS);
  assert.deepEqual(M.order([], avail), M.BUNDLED_IDS);
});

test('next and previous wrap around the playlist', () => {
  assert.equal(M.next(['a', 'b'], 'a'), 'b');
  assert.equal(M.next(['a', 'b'], 'b'), 'a');
  assert.equal(M.prev(['a', 'b'], 'a'), 'b');
  assert.equal(M.next(['a'], 'a'), 'a', 'one track loops');
  assert.equal(M.next(['a', 'b'], 'zz'), 'a', 'a removed track: from the start');
  assert.equal(M.prev(['a', 'b'], 'zz'), 'b');
  assert.equal(M.next([], 'a'), null);
});

test('after a failure, the next track that has not failed; none when all have', () => {
  assert.equal(M.nextAfterFailure(['a', 'b', 'c'], 'a', new Set(['a', 'b'])), 'c');
  assert.equal(M.nextAfterFailure(['a', 'b', 'c'], 'c', new Set(['c'])), 'a');
  assert.equal(M.nextAfterFailure(['a', 'b', 'c'], 'a', new Set(['a', 'b', 'c'])), null);
});

test('ticking writes the playlist in full; the last ticked track stays ticked', () => {
  const off = M.toggle(null, avail, 'b:goldberg-29', false);
  assert.equal(off.length, 4);
  assert.ok(!off.includes('b:goldberg-29'));
  assert.deepEqual(M.toggle(off, avail, 'u:1', true), [...off, 'u:1']);
  assert.deepEqual(M.toggle(['u:1'], avail, 'u:1', false), ['u:1']);
  assert.deepEqual(M.toggle(['u:1', 'u:9'], avail, 'u:1', false), ['u:1'], 'a gone file is no tick to fall back on');
});

test("a file's name, size limit and length", () => {
  assert.equal(M.nameOf('My Song.final.mp3'), 'My Song.final');
  assert.equal(M.nameOf('noext'), 'noext');
  assert.equal(M.nameOf('.mp3'), 'Untitled');
  assert.equal(M.MAX_BYTES, 50 * 1024 * 1024);
  assert.equal(M.tooBig(M.MAX_BYTES), false);
  assert.equal(M.tooBig(M.MAX_BYTES + 1), true);
  assert.equal(M.formatTime(1123), '18:43');
  assert.equal(M.formatTime(65), '1:05');
  assert.equal(M.formatTime(59.6), '1:00');
  assert.equal(M.formatTime(NaN), '');
});

test('ticking from an empty playlist, or one of gone files, starts from what shows ticked: the bundled tracks', () => {
  const off = M.toggle([], avail, 'b:goldberg-29', false);
  assert.deepEqual(off, M.BUNDLED_IDS.slice(1), 'unticking a bundled track works');
  assert.deepEqual(M.toggle(['u:3'], avail, 'b:goldberg-29', false), M.BUNDLED_IDS.slice(1));
  assert.deepEqual(
    M.toggle([], avail, 'u:1', true),
    [...M.BUNDLED_IDS, 'u:1'],
    'ticking a file keeps the bundled ones',
  );
});
