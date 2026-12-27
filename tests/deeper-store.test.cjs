// DeeperStore (app/deeper-store.js): which live searches of a loaded analysis go into the annotated PGN
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadUnit } = require('./load.cjs');
loadUnit('chess-core.js');
loadUnit('deeper-store.js');
const D = window.DeeperStore,
  CC = window.ChessCore;

// 1. e4 e5 2. Nf3 with an analysis: each move's eval, and how deep its search went (null: the analysis doesn't say)
function game({ depth = 20, engine = 'Stockfish A', source = 'analysis', pgn = '1. e4 e5 2. Nf3 *' } = {}) {
  const M = CC.buildGame({ pgn });
  return {
    ...M,
    evalSource: source,
    engine,
    plies: M.plies.map((p) => ({ ...p, cp: 10, search: depth == null ? undefined : { depth } })),
  };
}
const res = (cp, depth, pv = ['g8f6']) => ({ cp, depth, pv });
const cps = (M) => M.plies.map((p) => p.cp);

test("only a finished search's own eval of a loaded analysis counts", () => {
  const M = game(),
    r = res(30, 24),
    even = res(0, 24);
  assert.equal(D.finished(M, r), r);
  assert.equal(D.finished(M, even), even, 'an eval of 0 is an eval');
  for (const [why, after] of [
    ['nothing yet', null],
    ['the stored eval itself', { ...r, stored: true }],
    ['still searching', { ...r, partial: true }],
    ['no eval', { ...r, cp: null }],
  ])
    assert.equal(D.finished(M, after), null, why);
  for (const source of ['pgn', 'none']) assert.equal(D.finished(game({ source }), r), null, source);
});

test("a search as deep as the analysis's goes into the game, on its own move", () => {
  const M = game(),
    S = D.create();
  S.add(M, 1, res(30, 20, ['f1c4']), false);
  const G = S.apply(M);
  assert.deepEqual(cps(G), [10, 30, 10]);
  assert.equal(G.plies[2].best.uci, 'f1c4', "its line is the next move's better line");
  assert.deepEqual(cps(M), [10, 10, 10], 'the game itself is left as it was');
});

test("a search shallower than the analysis's stays out, a pressed Go deeper's too", () => {
  const M = game(),
    S = D.create();
  S.add(M, 1, res(30, 19), false);
  S.add(M, 1, res(30, 19), true);
  assert.equal(S.apply(M), M);
});

test("where the analysis doesn't say how deep it went, only a pressed Go deeper's counts", () => {
  const M = game({ depth: null }),
    S = D.create();
  S.add(M, 1, res(30, 40), false);
  assert.equal(S.apply(M), M);
  S.add(M, 1, res(30, 12), true);
  assert.deepEqual(cps(S.apply(M)), [10, 30, 10]);
});

test('the deepest result stands', () => {
  const M = game(),
    S = D.create();
  S.add(M, 0, res(50, 30), true);
  S.add(M, 0, res(20, 25), false);
  assert.equal(cps(S.apply(M))[0], 50);
  S.add(M, 0, res(60, 31), false);
  assert.equal(cps(S.apply(M))[0], 60);
});

test('nothing found changes nothing', () => {
  const M = game(),
    S = D.create();
  S.add(M, 1, null, true);
  S.add(M, -1, null, true); // the start, where no move is searched
  assert.equal(S.apply(M), M);
});

test('results on several moves all go in, the first and last included', () => {
  const M = game(),
    S = D.create();
  S.add(M, 0, res(1, 20), false);
  S.add(M, 2, res(3, 20), false);
  assert.deepEqual(cps(S.apply(M)), [1, 10, 3]);
});

test("a result is its position's: another engine, start or line of moves doesn't get it", () => {
  const M = game(),
    S = D.create();
  S.add(M, 1, res(30, 20), false);
  assert.deepEqual(cps(S.apply(game())), [10, 30, 10], 'the same analysis loaded again keeps it');
  const NO_ROOK = '[SetUp "1"]\n[FEN "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/1NBQKBNR w Kkq - 0 1"]\n\n1. e4 e5 2. Nf3 *';
  for (const G of [game({ engine: 'Stockfish B' }), game({ pgn: '1. d4 e5 2. Nf3 *' }), game({ pgn: NO_ROOK })]) {
    assert.equal(G.plies.length, 3);
    assert.equal(S.apply(G), G);
  }
  // a game that leaves these moves later still has the position
  assert.deepEqual(cps(S.apply(game({ pgn: '1. e4 e5 2. Bc4 *' }))), [10, 30, 10]);
});

test("a game on its PGN's own evals keeps them", () => {
  const S = D.create();
  S.add(game(), 1, res(30, 20), false);
  const P = game({ source: 'pgn' });
  assert.equal(S.apply(P), P);
});

test('each store is its own', () => {
  const M = game();
  D.create().add(M, 1, res(30, 20), false);
  assert.equal(D.create().apply(M), M);
});
