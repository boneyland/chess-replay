const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { loadUnit } = require('./load.cjs');
loadUnit('chess-core.js');
loadUnit('board-core.js');
loadUnit('play-core.js');
loadUnit('games-core.js');
loadUnit('stored-files.js');
const B = window.BoardCore,
  P = window.PlayCore,
  CC = window.ChessCore,
  S = window.StoredFiles;
const FILES = 'chess-video.files.v1',
  GAMES = 'chess-video.games.v1',
  UNREADABLE = 'chess-video.games.v1.unreadable';

// localStorage: strings by key. full(key, value) says which writes find it full
function fakeStorage(init = {}) {
  const m = new Map(Object.entries(init));
  return {
    full: () => false,
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem(k, v) {
      if (this.full(k, String(v))) throw new Error('QuotaExceededError');
      m.set(k, String(v));
    },
    removeItem: (k) => void m.delete(k),
    json: (k) => (m.has(k) ? JSON.parse(m.get(k)) : null),
  };
}
const pgn = (moves, white = 'Ann') => `[White "${white}"]\n[Black "Bob"]\n[Result "*"]\n\n${moves} *\n`;
// an analysis of these moves ([san, uci]), as loaded from a file
const analysis = (...moves) => ({
  moves: moves.map(([move_san, move_uci], i) => ({ ply: i + 1, move_san, move_uci, eval_before: 20, eval_after: 20 })),
});
const E4E5 = [
  ['e4', 'e2e4'],
  ['e5', 'e7e5'],
];
const SAMPLE = { pgn: pgn('1. d4 d5', 'Sample'), analysis: null, sample: true };
function open(init, t = { now: 1e6 }) {
  const storage = fakeStorage(init);
  return { storage, t, make: () => S.create({ storage, now: () => t.now, sample: SAMPLE }) };
}
const fresh = (init) => {
  const o = open(init);
  return { ...o, s: o.make() };
};
const play = (b, ucis, now) => ucis.reduce((x, u) => P.move(x, CC.stepFromUci(B.pos(x), u), now), b);
const LOADED = { pgn: pgn('1. e4 e5'), pgnName: 'a.pgn', gameIndex: 0 };

// ---------- opening ----------
test('nothing stored opens on the sample', () => {
  const { s } = fresh();
  assert.equal(s.get().files, SAMPLE);
  assert.equal(s.get().board, null);
  assert.equal(s.get().M.white.name, 'Sample');
  assert.equal(s.note, '');
});
test('text that is no JSON opens on the sample', () => {
  assert.equal(fresh({ [FILES]: '{oops' }).s.get().files, SAMPLE);
});
test('storage that refuses every call still opens on the sample, and a game still shows', () => {
  const no = () => {
    throw new Error('SecurityError');
  };
  const s = S.create({ storage: { getItem: no, setItem: no, removeItem: no }, now: () => 0, sample: SAMPLE });
  assert.equal(s.get().files, SAMPLE);
  assert.deepEqual(s.games(), []);
  assert.equal(s.commit(LOADED, 0).shown, true);
  assert.equal(s.get().files.pgn, LOADED.pgn);
});
test('a stored game comes back on the next visit', () => {
  const o = fresh();
  assert.deepEqual(o.s.commit(LOADED, 0), { shown: true, err: '' });
  const again = o.make();
  assert.deepEqual(again.get().files, LOADED);
  assert.equal(again.get().M.plies.length, 2);
});
test('a stored game that no longer reads is dropped and said so once', () => {
  const o = open({ [FILES]: JSON.stringify({ pgn: pgn('1. e4 Ke4') }) });
  const s = o.make();
  assert.equal(s.get().files, SAMPLE);
  assert.match(
    s.note,
    /^The game kept from your last visit can’t be read any more \(.+\), so the sample game is shown\.$/,
  );
  assert.equal(o.storage.getItem(FILES), null);
  assert.equal(o.make().note, '');
});
test('a stored board that no longer restores opens on the sample, said once', () => {
  const nine = '4k3/8/8/8/8/P7/PPPPPPPP/4K3 w - - 0 1';
  const o = fresh({ [FILES]: JSON.stringify({ board: { fen: nine, moves: [] } }) });
  assert.equal(o.s.get().files, SAMPLE);
  assert.equal(
    o.s.note,
    'The board kept from your last visit can’t be read any more (White has 9 pawns: a side has at most 8), so the sample game is shown.',
  );
  assert.equal(o.storage.getItem(FILES), null);
  assert.equal(o.make().note, '');
  assert.equal(fresh({ [FILES]: JSON.stringify({ board: { fen: 'x', moves: [] } }) }).s.get().files, SAMPLE);
});
test('a stored variant game is dropped, and the note names the variant', () => {
  const files = { pgn: '[Variant "Atomic"]\n[Result "*"]\n\n1. e4 *\n', pgnName: 'a.pgn', gameIndex: 0 };
  const o = fresh({ [FILES]: JSON.stringify(files) });
  assert.equal(o.s.get().files, SAMPLE);
  assert.match(o.s.note, /\(That’s an Atomic game: only standard chess and Chess960 open here\)/);
  assert.equal(o.s.commit(files).shown, false, 'nor does it load again');
});
test('a kept game that no longer reads is let go from the board, which stays', () => {
  const lastGame = { files: { pgn: pgn('1. e4 Ke4') }, at: 3 };
  const o = fresh({ [FILES]: JSON.stringify({ board: B.save(B.fromFen()), lastGame }) });
  assert.ok(o.s.get().board);
  assert.match(o.s.note, /^The loaded game kept behind the board can’t be read any more \(/);
  assert.equal(o.s.get().files.lastGame, undefined);
  assert.equal(o.storage.json(FILES).lastGame, undefined);
  assert.ok(o.storage.json(FILES).board);
});
test('on a reload the running clock is charged for the time away', () => {
  const o = fresh();
  o.s.commitBoard(play(P.start(B.fromFen(), '10+0'), ['e2e4'], o.t.now));
  o.t.now += 5000;
  const b = o.make().get().board;
  assert.equal(P.timeLeft(b, 'b', o.t.now), 595000);
  assert.equal(P.timeLeft(b, 'w', o.t.now), 600000);
});

// ---------- commit ----------
test("files that don't build are neither shown nor stored", () => {
  const o = fresh();
  o.s.commit(LOADED, 0);
  const was = o.s.get();
  const r = o.s.commit({ pgn: pgn('1. e4 Ke4') }, 0);
  assert.equal(r.shown, false);
  assert.ok(r.err);
  assert.equal(o.s.get(), was);
  assert.deepEqual(o.storage.json(FILES), LOADED);
});
test('the sample as it comes is not stored, and takes away what was', () => {
  const o = fresh();
  o.s.commit(LOADED, 0);
  o.s.commit(SAMPLE, 0);
  assert.equal(o.storage.getItem(FILES), null);
});
test("the sample's own analysis, and its evals switched, survive a reload", () => {
  const o = fresh();
  const mine = JSON.stringify(analysis(['d4', 'd2d4'], ['d5', 'd7d5']));
  o.s.commit({ ...SAMPLE, analysis: mine }, 0);
  assert.equal(o.make().get().files.analysis, mine);
  o.s.commit({ ...SAMPLE, evalSource: 'pgn' }, 0);
  assert.equal(o.make().get().files.evalSource, 'pgn');
});
test('files too large to store are shown, and the game before them does not come back', () => {
  const o = fresh();
  o.s.commit(LOADED, 0);
  o.storage.full = () => true;
  const next = { ...LOADED, pgn: pgn('1. c4 c5', 'Cat') };
  assert.deepEqual(o.s.commit(next, 0), {
    shown: true,
    err: 'Loaded, but the files are too large to remember after reload.',
  });
  assert.equal(o.s.get().M.white.name, 'Cat');
  assert.equal(o.storage.getItem(FILES), null);
});

// ---------- the loaded game left for a board ----------
test('a loaded game left for a board is kept at its playhead, and later boards carry it', () => {
  const o = fresh();
  o.s.commit(LOADED, 0);
  o.s.commitBoard(B.fromFen(), { at: 12.5 });
  assert.deepEqual(o.s.get().files.lastGame, { files: LOADED, at: 12.5 });
  assert.equal(o.s.get().M.white.name, 'Ann', 'the game stays built behind the board');
  o.s.commitBoard(play(B.fromFen(), []), { at: 99 });
  assert.deepEqual(o.storage.json(FILES).lastGame, { files: LOADED, at: 12.5 });
  assert.deepEqual(o.make().get().files.lastGame, { files: LOADED, at: 12.5 });
});
test('the sample is not kept behind a board', () => {
  const { s } = fresh();
  s.commitBoard(B.fromFen(), { at: 4 });
  assert.equal(s.get().files.lastGame, undefined);
});
test("the sample with its analysis changed, or its PGN's own evals shown, is kept behind a board like any loaded game", () => {
  const mine = JSON.stringify(analysis(['d4', 'd2d4'], ['d5', 'd7d5']));
  for (const change of [{ analysis: mine }, { evalSource: 'pgn' }]) {
    const o = fresh();
    const changed = { ...SAMPLE, ...change };
    o.s.commit(changed, 0);
    o.s.commitBoard(B.fromFen(), { at: 4 });
    assert.deepEqual(o.make().get().files.lastGame, { files: changed, at: 4 });
  }
});
test("a board's moves replayed as a game hand back the game kept before them, not themselves", () => {
  const { s } = fresh();
  const last = { files: LOADED, at: 2 };
  s.commit({ ...LOADED, pgnName: 'free-board.pgn', fromBoard: B.save(B.fromFen()), fromLastGame: last }, 0);
  s.commitBoard(B.fromFen(), { back: true, at: 7 });
  assert.deepEqual(s.get().files.lastGame, last);
  s.commit({ ...LOADED, pgnName: 'free-board.pgn', fromBoard: B.save(B.fromFen()), fromLastGame: null }, 0);
  s.commitBoard(B.fromFen(), { at: 7 });
  assert.equal(s.get().files.lastGame, undefined);
});
test('the kept game does not carry the board it came from', () => {
  const { s } = fresh();
  s.commit({ ...LOADED, fromBoard: B.save(B.fromFen()) }, 0);
  s.commitBoard(B.fromFen(), { at: 1 });
  assert.deepEqual(s.get().files.lastGame, { files: LOADED, at: 1 });
});
test('a board too large to store with the game behind it is stored alone, the game kept until a reload and said so', () => {
  const o = fresh();
  o.s.commit(LOADED, 0);
  o.storage.full = (k, v) => k === FILES && v.includes('lastGame');
  const err = 'Back to the loaded game works only until you reload: the browser’s storage is full.';
  assert.deepEqual(o.s.commitBoard(B.fromFen(), { at: 1 }), { shown: true, err });
  assert.deepEqual(o.s.get().files.lastGame, { files: LOADED, at: 1 });
  assert.ok(o.storage.json(FILES).board);
  assert.equal(o.storage.json(FILES).lastGame, undefined);
  assert.ok(o.s.get().board);
  // still so on the next move, unless the game played on it can't be kept either, which says that instead
  const g = play(P.start(B.fromFen(), '10+0'), ['e2e4'], o.t.now);
  assert.equal(o.s.commitBoard(g).err, err);
  o.storage.full = (k, v) => k === GAMES || v.includes('lastGame');
  assert.match(o.s.commitBoard(play(g, ['e7e5'], o.t.now)).err, /couldn’t be kept in My games/);
  // once there is room, the game is stored again behind the board
  o.storage.full = () => false;
  assert.equal(o.s.commitBoard(B.fromFen()).err, '');
  assert.deepEqual(o.make().get().files.lastGame, { files: LOADED, at: 1 });
});
test('a board that cannot be stored at all still has its loaded game to go back to', () => {
  const o = fresh();
  o.s.commit(LOADED, 0);
  o.storage.full = () => true;
  assert.match(o.s.commitBoard(B.fromFen(), { at: 1 }).err, /^The board couldn’t be remembered after reload/);
  assert.deepEqual(o.s.get().files.lastGame, { files: LOADED, at: 1 });
});
test('a board that cannot be stored at all is shown, says so, and leaves no older one to come back', () => {
  const o = fresh();
  const g = play(P.start(B.fromFen(), '10+0'), ['e2e4'], o.t.now);
  o.s.commitBoard(g);
  o.storage.full = () => true;
  const r = o.s.commitBoard(play(g, ['e7e5'], o.t.now));
  assert.deepEqual(r, {
    shown: true,
    err: 'The board couldn’t be remembered after reload: the browser’s storage is full.',
  });
  assert.equal(o.s.get().board.steps.length, 2);
  assert.equal(o.storage.getItem(FILES), null);
});
test('a board just committed is used as it is, and get() is the same until something changes', () => {
  const { s } = fresh();
  const b = B.fromFen();
  s.commitBoard(b);
  assert.equal(s.get().board, b);
  assert.equal(s.get(), s.get());
  // its files committed again (a change beside the board) keep the board as it is too
  s.commit({ ...s.get().files }, 0);
  assert.equal(s.get().board, b);
});

// ---------- My games ----------
const start = () => P.start(B.fromFen(), '10+0');
test('a game is kept on each change to it, not on a step through it nor when brought back', () => {
  const o = fresh();
  const g = play(start(), ['e2e4', 'e7e5'], o.t.now);
  o.s.commitBoard(g);
  assert.deepEqual(o.s.games()[0].board.moves, ['e2e4', 'e7e5']);
  assert.equal(o.s.removeGame(g.game.id).games.length, 0);
  o.s.commitBoard({ ...g, upto: 1 });
  assert.equal(o.s.games().length, 0, 'stepped');
  o.s.commit(LOADED, 0);
  o.s.commitBoard(g, { back: true });
  assert.equal(o.s.games().length, 0, 'brought back');
  o.s.commitBoard(play(g, ['g1f3'], o.t.now));
  assert.equal(o.s.games().length, 1, 'a move');
});
test('a result keeps the game again, though no move was made', () => {
  const o = fresh();
  const g = play(start(), ['e2e4'], o.t.now);
  o.s.commitBoard(g);
  o.s.commitBoard(P.resign(g, o.t.now));
  assert.equal(o.s.games()[0].board.game.result.result, '1-0');
});
test('games kept by another tab stay', () => {
  const o = fresh();
  const other = o.make();
  o.s.commitBoard(play(start(), ['e2e4'], o.t.now));
  other.commitBoard(play(start(), ['d2d4'], o.t.now));
  o.s.commitBoard(play(o.s.get().board, ['e7e5'], o.t.now));
  assert.equal(o.s.games().length, 2);
});
test('a full storage says the game was not kept, once: not on top of the board not being stored', () => {
  const o = fresh();
  o.storage.full = (k) => k === GAMES;
  const r = o.s.commitBoard(play(start(), ['e2e4'], o.t.now));
  assert.deepEqual(r, {
    shown: true,
    err: 'This game couldn’t be kept in My games: the browser’s storage is full.',
  });
  assert.ok(o.storage.json(FILES).board);
});
test('a game that cannot be deleted says so and stays', () => {
  const o = fresh();
  const g = play(start(), ['e2e4'], o.t.now);
  o.s.commitBoard(g);
  o.storage.full = () => true;
  assert.deepEqual(o.s.removeGame(g.game.id), {
    games: null,
    err: 'The game couldn’t be deleted: the browser’s storage is full.',
  });
  assert.equal(o.s.games().length, 1);
});
test('a list that cannot be read is set aside before it is written over, the first one kept', () => {
  const o = fresh({ [GAMES]: '[{"id":' });
  o.s.commitBoard(play(start(), ['e2e4'], o.t.now));
  assert.equal(o.storage.getItem(UNREADABLE), '[{"id":');
  assert.equal(o.s.games().length, 1);
  o.storage.setItem(GAMES, 'later');
  o.s.commitBoard(play(start(), ['d2d4'], o.t.now));
  assert.equal(o.storage.getItem(UNREADABLE), '[{"id":');
});
test('a list that cannot be set aside is not written over', () => {
  const o = fresh({ [GAMES]: 'broken' });
  o.storage.full = (k) => k === UNREADABLE;
  const r = o.s.commitBoard(play(start(), ['e2e4'], o.t.now));
  assert.match(r.err, /couldn’t be kept in My games/);
  assert.equal(o.storage.getItem(GAMES), 'broken');
});

// ---------- leaving ----------
test('a game left is kept with its clock charged up to then and stopped, the stored board still running', () => {
  const o = fresh();
  o.s.commitBoard(play(start(), ['e2e4'], o.t.now));
  o.t.now += 3000;
  o.s.keepLeft();
  const c = o.s.games()[0].board.game.clock;
  assert.equal(c.since, null);
  assert.deepEqual(c.left, { w: 600000, b: 597000 });
  assert.notEqual(o.storage.json(FILES).board.game.clock.since, null);
});
test('leaving keeps no finished game, no game without a move, no plain board and no loaded game', () => {
  const o = fresh();
  o.s.keepLeft();
  o.s.commitBoard(B.fromFen());
  o.s.keepLeft();
  o.s.commitBoard(start());
  o.s.keepLeft();
  const done = P.resign(play(start(), ['e2e4'], o.t.now), o.t.now);
  o.s.commitBoard(done);
  o.s.removeGame(done.game.id);
  o.s.keepLeft();
  assert.deepEqual(o.s.games(), []);
});

// ---------- picked and dropped files ----------
test('a file over 50 MB is refused by name', () => {
  assert.equal(S.tooBig([{ name: 'a.pgn', size: 50e6 }]), '');
  assert.equal(
    S.tooBig([
      { name: 'a.pgn', size: 9 },
      { name: 'film.mp4', size: 50e6 + 1 },
    ]),
    'film.mp4 is too large to load (over 50 MB).',
  );
});
test('a PGN replaces the game, and keeps an analysis that fits it', () => {
  const a = analysis(...E4E5);
  const cur = { ...LOADED, analysis: a, analysisName: 'a.json', notes: '[1] x', gameIndex: 3 };
  const batch = { pgn: LOADED.pgn, pgnName: 'again.pgn' };
  assert.deepEqual(S.merge(batch, cur), {
    next: { ...batch, gameIndex: 0, analysis: a, analysisName: 'a.json' },
  });
  const other = { pgn: pgn('1. c4 c5'), pgnName: 'c.pgn' };
  assert.deepEqual(S.merge(other, cur), { next: { ...other, gameIndex: 0 } }, 'one for other moves goes');
  assert.deepEqual(S.merge(batch, { ...cur, sample: true }), { next: { ...batch, gameIndex: 0 } }, "the sample's goes");
  const own = { ...batch, analysis: analysis(...E4E5), analysisName: 'new.json' };
  assert.equal(S.merge(own, cur).next.analysis, own.analysis, 'one dropped with the PGN wins');
});
test('notes or an analysis go with the loaded game, which is then no longer the sample', () => {
  const batch = { notes: '[1] x', notesName: 'n_notes.txt' };
  assert.deepEqual(S.merge(batch, LOADED), { next: { ...LOADED, ...batch, sample: false } });
  assert.equal(S.merge(batch, SAMPLE).next.sample, false);
});
test('on a board, only a PGN loads', () => {
  const cur = { board: B.save(B.fromFen()) };
  assert.deepEqual(S.merge({ notes: '[1] x' }, cur), {
    err: 'Load a PGN first: notes and analysis files go with a game.',
  });
  assert.deepEqual(S.merge({ pgn: LOADED.pgn }, cur), { next: { pgn: LOADED.pgn, gameIndex: 0 } });
});
test('a batch with nothing to load says so', () => {
  assert.deepEqual(S.merge({}, LOADED), { err: 'That file isn’t a PGN, an analysis JSON or a notes file.' });
});

// ---------- the crash screen ----------
// Every chess-video.* name in app/ is in one of these lists: a new or renamed one fails until it is put in one
test("Clear saved data takes the page's own keys, but not the sign-ins, My games or another page's", () => {
  const cleared = [FILES, 'chess-video.tweaks.v1', 'chess-video.queen.v1', 'chess-video.rooms.v1'].concat(
    'chess-video.sf-partial.v1',
    'chess-video.sf-pace.v1',
  );
  const kept = [GAMES, UNREADABLE, 'chess-video.hf-auth.v1', 'chess-video.lichess-auth.v1'];
  // not in localStorage: sessionStorage's, and the music library's IndexedDB
  const elsewhere = ['chess-video.hf-pkce', 'chess-video.lichess-pkce', 'chess-video.music.v1'];
  const app = path.join(__dirname, '..', 'app');
  const found = new Set();
  for (const f of fs.readdirSync(app).filter((n) => /\.(jsx?|html)$/.test(n)))
    for (const m of fs.readFileSync(path.join(app, f), 'utf8').matchAll(/['"`](chess-video\.[\w.-]*\w)/g))
      found.add(m[1]);
  assert.deepEqual([...found].sort(), [...cleared, ...kept, ...elsewhere].sort());
  const pace = 'chess-video.sf-pace.v1:lite:4';
  assert.deepEqual(S.keysToClear([...kept, 'other', ...cleared, pace]), [...cleared, pace]);
});

// ---------- online games ----------
const onlineStart = (tc = '5+3', g = 0) =>
  P.start(B.fromFen(), tc, '2026.12.31', {
    id: `abcdefghjk-${g}`,
    online: { code: 'abcdefghjk', g, you: 'w', proven: { w: false, b: false } },
  });
const proven = (b) => ({ ...b, game: { ...b.game, online: { ...b.game.online, proven: { w: true, b: true } } } });
test('a finished online game deleted from My games stays deleted when its list is read again', () => {
  const o = fresh(),
    g = play(onlineStart(), ['e2e4'], o.t.now),
    lost = P.flag(g, o.t.now + 6 * 60e3);
  assert.equal(lost.game.result.reason, 'time');
  o.s.commitBoard(g);
  o.s.commitBoard(lost);
  assert.equal(o.s.games()[0].board.game.result.result, '1-0');
  o.s.removeGame(g.game.id);
  // the page is loaded again, and the room's list makes the board anew
  const back = o.make();
  back.commitBoard(B.restore(B.save(lost)));
  assert.deepEqual(back.games(), []);
  back.commitBoard(P.lateDraw(proven(lost)));
  assert.equal(back.get().board.game.result.result, '1/2-1/2');
  assert.deepEqual(back.games(), []);
});
test('a room that has gone does not replace a result in My games', () => {
  const o = fresh(),
    g = play(onlineStart(), ['e2e4', 'e7e5'], o.t.now);
  o.s.commitBoard(g);
  // another tab finishes it
  o.make().commitBoard(P.resign(g, o.t.now));
  o.s.commitBoard(P.endOnline(g, 'gone'));
  assert.equal(o.s.get().board.game.online.ended, 'gone');
  assert.equal(o.s.games()[0].board.game.result.reason, 'resign');
  // with nothing better there, it says so
  const p = fresh();
  p.s.commitBoard(g);
  p.s.commitBoard(P.endOnline(g, 'gone'));
  assert.equal(p.s.games()[0].board.game.online.ended, 'gone');
});
test('a room that has gone only changes a game still in My games, and not one whose end is known', () => {
  const o = fresh(),
    g = play(onlineStart(), ['e2e4', 'e7e5'], o.t.now);
  o.s.commitBoard(g);
  // cancelled in another tab, or deleted from the list
  o.s.removeGame(g.game.id);
  o.s.commitBoard(P.endOnline(g, 'gone'));
  assert.deepEqual(o.s.games(), []);
  const p = fresh();
  p.s.commitBoard(g);
  p.make().commitBoard(P.endOnline(g, 'mismatch'));
  p.s.commitBoard(P.endOnline(g, 'gone'));
  assert.equal(p.s.games()[0].board.game.online.ended, 'mismatch');
});
test('leaving or closing the page does not charge an online clock', () => {
  const o = fresh();
  o.s.commitBoard(play(onlineStart(), ['e2e4'], o.t.now));
  const before = o.storage.getItem(GAMES);
  o.t.now += 20 * 60e3;
  o.s.keepLeft();
  assert.equal(o.storage.getItem(GAMES), before);
});
test('a draw proven after a rematch reaches the game before', () => {
  const o = fresh(),
    lost = P.flag(play(onlineStart(), ['e2e4'], o.t.now), o.t.now + 6 * 60e3);
  o.s.commitBoard(play(onlineStart(), ['e2e4'], o.t.now));
  o.s.commitBoard(lost);
  o.t.now += 1000;
  o.s.commitBoard(play(onlineStart('5+3', 1), ['d2d4'], o.t.now));
  const before = o.s.games();
  assert.equal(before.length, 2);
  o.t.now += 1000;
  const raw = o.storage.getItem(GAMES);
  o.s.keepGame(lost);
  assert.equal(o.storage.getItem(GAMES), raw, 'the same game changes nothing');
  o.s.keepGame(P.lateDraw(proven(lost)));
  const after = o.s.games();
  assert.deepEqual(
    after.map((e) => [e.id, e.updated]),
    before.map((e) => [e.id, e.updated]),
  );
  assert.equal(after[1].board.game.result.result, '1/2-1/2');
  assert.deepEqual(after[0], before[0]);
  o.s.removeGame(lost.game.id);
  o.s.keepGame(lost);
  assert.equal(o.s.games().length, 1, 'one that was deleted isn’t added');
});
test('a game is resumed as My games has it now, not as it was listed, and not once it is over', () => {
  for (const g of [play(onlineStart(), ['e2e4', 'e7e5'], 1e6), play(P.start(B.fromFen(), '5+0'), ['e2e4'], 1e6)]) {
    const o = fresh();
    o.s.commitBoard(g);
    const { id } = g.game;
    assert.equal(o.s.inProgress(id).steps.length, g.steps.length);
    const on = play(g, [g.steps.length === 2 ? 'g1f3' : 'e7e5'], o.t.now);
    o.s.commitBoard(on);
    assert.equal(o.s.inProgress(id).steps.length, on.steps.length);
    o.s.commitBoard(P.resign(on, o.t.now));
    assert.equal(o.s.inProgress(id), null);
    o.s.removeGame(id);
    assert.equal(o.s.inProgress(id), null);
  }
});
