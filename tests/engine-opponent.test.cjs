// EngineOpponent (app/engine-opponent.js): what Stockfish searches in a game against it, when its reply lands, how the
// player's moves are rated, and Hint
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadUnit } = require('./load.cjs');
loadUnit('chess-core.js');
loadUnit('analysis-core.js');
loadUnit('board-core.js');
loadUnit('play-core.js');
loadUnit('engine-opponent.js');
const B = window.BoardCore,
  CC = window.ChessCore,
  P = window.PlayCore;

const settle = () => new Promise((r) => setTimeout(r, 2));
const T0 = 1e6;
const lastPos = (b) => (b.steps.length ? b.steps[b.steps.length - 1].pos : b.start.pos);
const line = (b) => B.ucis(b, b.steps.length).join(' ');
// a game against Stockfish: tc, the player's side, the start's FEN, moves already on the board before the game
function newGame({ you = 'w', tc = null, fen = CC.START_FEN, lead = [] } = {}) {
  let b = B.fromFen(fen);
  for (const u of lead) b = B.play(b, CC.stepFromUci(lastPos(b), u));
  return P.start(b, tc, '2026.12.27', { mode: 'stockfish', you, keep: lead.length > 0 });
}
const deep = (cp, best, pv = best ? [best] : []) => ({ cp, depth: 20, pv, best });

// The page around a game: an engine whose searches wait for answer(), a clock and timers moved by hand, the board shown
function open(board, { dead = false } = {}) {
  const w = {
    board: null,
    clock: T0,
    dead,
    gate: null, // a promise the engine's start waits for
    searches: [],
    timers: new Set(),
    commits: [],
    views: [],
  };
  const eng = {
    search(q) {
      let done;
      const s = { ...q, open: true, cancelled: false };
      const promise = new Promise((r) => (done = r));
      s.answer = (r) => {
        s.open = false;
        done(r);
      };
      w.searches.push(s);
      return {
        promise,
        // as SFEngine's: a search cut short answers with its last complete depth, one not started with null
        cancel: () => {
          s.cancelled = true;
          if (s.open) s.answer(s.partial || null);
        },
      };
    },
  };
  w.opp = window.EngineOpponent.create({
    getEngine: async () => {
      if (w.gate) await w.gate;
      if (w.dead) throw new Error('no engine');
      return eng;
    },
    now: () => w.clock,
    after: (ms, fn) => {
      const t = { at: w.clock + ms, fn };
      w.timers.add(t);
      return () => w.timers.delete(t);
    },
    commit: (b) => {
      w.commits.push(b);
      w.show(b);
    },
  });
  w.opp.onChange((v) => w.views.push(v));
  w.show = (b) => {
    w.board = b;
    w.opp.update(b);
    return settle();
  };
  w.get = () => ({ ...w.opp.get() });
  w.last = () => w.searches[w.searches.length - 1];
  w.play = (uci) => w.show(P.move(w.board, CC.stepFromUci(lastPos(w.board), uci), w.clock));
  w.tick = (ms) => {
    w.clock += ms;
    for (const t of [...w.timers])
      if (t.at <= w.clock) {
        w.timers.delete(t);
        t.fn();
      }
    return settle();
  };
  w.answer = (r) => {
    assert.ok(w.last().open, 'a search is waiting');
    w.last().answer(r);
    return settle();
  };
  w.takeback = () => w.show(P.takeback(w.board, w.clock));
  w.hint = () => {
    w.opp.hint();
    return settle();
  };
  return w.show(board).then(() => w);
}
// a game where the player's move has been searched before (before) and Stockfish answers it (after)
async function rated(opts, move, before, after) {
  const w = await open(newGame(opts));
  await w.answer(before);
  await w.play(move);
  await w.tick(1000);
  await w.answer(after);
  return w;
}
const IDLE = { down: null, hint: null };

// ---------- the searches ----------
test('the player to move: their position is searched, 5 s at own priority with no depth limit', async () => {
  const w = await open(newGame());
  assert.equal(w.searches.length, 1);
  const { moves, fen, depth, movetimeMs, priority } = w.last();
  assert.deepEqual(
    { moves, fen, depth, movetimeMs, priority },
    { moves: [], fen: CC.START_FEN, depth: null, movetimeMs: 5000, priority: 'own' },
  );
  assert.deepEqual(w.get(), IDLE);
});

test('the player’s move stops that search and Stockfish’s reply is searched for its think time', async () => {
  const w = await open(newGame());
  await w.play('e2e4');
  assert.equal(w.searches[0].cancelled, true);
  assert.equal(w.searches.length, 2);
  const { moves, fen, depth, movetimeMs, priority } = w.last();
  assert.deepEqual(
    { moves, fen, depth, movetimeMs, priority },
    { moves: ['e2e4'], fen: CC.START_FEN, depth: null, movetimeMs: 3000, priority: 'play' },
  );
});

test('with a clock the think time is PlayCore’s, from the time the engine was ready', async () => {
  const w = await open(newGame({ tc: '5+3' }));
  await w.play('e2e4');
  await w.answer(deep(0, 'e7e5'));
  await w.tick(600);
  let ready;
  await w.play('g1f3');
  await w.answer(deep(0, 'b8c6'));
  await w.tick(600);
  w.gate = new Promise((r) => (ready = r));
  await w.play('f1b5');
  w.clock += 290000;
  ready();
  await settle();
  assert.equal(w.last().movetimeMs, P.thinkMs(w.board, w.clock));
  assert.ok(w.last().movetimeMs < 3000);
});

test('Stockfish moves first when the player has Black, and nothing is rated', async () => {
  const w = await open(newGame({ you: 'b' }));
  assert.equal(w.last().priority, 'play');
  await w.tick(1000);
  await w.answer(deep(30, 'e2e4'));
  assert.equal(line(w.board), 'e2e4');
  assert.deepEqual(w.board.game.critique, []);
  assert.equal(w.last().priority, 'own');
});

test('no search on a free board, in a game of two players, or after the end', async () => {
  const free = B.fromFen(CC.START_FEN);
  for (const b of [free, P.start(free, null, '2026.12.27'), P.resign(newGame(), T0)]) {
    const w = await open(b);
    assert.equal(w.searches.length, 0);
    await w.hint();
    assert.equal(w.commits.length, 0);
  }
});

test('stepping through the moves and a hint leave the searches alone', async () => {
  const w = await open(newGame({ lead: ['e2e4', 'e7e5'] }));
  await w.show(B.go(w.board, 0));
  await w.show(B.go(w.board, 1));
  await w.show(P.addHint(w.board, 2, 'g1f3'));
  assert.equal(w.searches.length, 1);
  assert.equal(w.last().cancelled, false);
});

test('stepped back while Stockfish thinks: its reply still follows the last move', async () => {
  const w = await open(newGame({ lead: ['e2e4', 'e7e5'] }));
  await w.play('g1f3');
  await w.show(B.go(w.board, 0));
  await w.tick(1000);
  await w.answer(deep(0, 'b8c6'));
  assert.equal(line(w.board), 'e2e4 e7e5 g1f3 b8c6');
});

// ---------- the reply pause ----------
test('a quick reply waits until 600 ms after the player’s move', async () => {
  const w = await open(newGame());
  await w.play('e2e4');
  await w.tick(100);
  await w.answer(deep(20, 'e7e5'));
  assert.equal(w.commits.length, 0);
  await w.tick(499);
  assert.equal(w.commits.length, 0);
  await w.tick(1);
  assert.equal(line(w.board), 'e2e4 e7e5');
});

test('the pause runs from the move, not from when the engine was ready', async () => {
  const w = await open(newGame());
  let ready;
  w.gate = new Promise((r) => (ready = r));
  await w.play('e2e4');
  w.clock += 400;
  ready();
  await settle();
  await w.answer(deep(20, 'e7e5'));
  await w.tick(200);
  assert.equal(line(w.board), 'e2e4 e7e5');
});

test('a reply after 600 ms lands at once', async () => {
  const w = await open(newGame());
  await w.play('e2e4');
  await w.tick(600);
  await w.answer(deep(20, 'e7e5'));
  assert.equal(w.timers.size, 0);
  assert.equal(line(w.board), 'e2e4 e7e5');
});

test('with a low clock the pause ends with the think time, and the clock is charged to when the reply lands', async () => {
  const g = newGame({ tc: '10+0' });
  const w = await open(g);
  await w.play('e2e4');
  const b = w.board,
    low = { ...b, game: { ...b.game, id: 'low', clock: { ...b.game.clock, left: { w: 600000, b: 3000 } } } };
  await w.show(low);
  assert.equal(w.last().movetimeMs, 100);
  await w.tick(40);
  await w.answer(deep(20, 'e7e5'));
  await w.tick(59);
  assert.equal(w.commits.length, 0);
  await w.tick(1);
  assert.equal(line(w.board), 'e2e4 e7e5');
  assert.equal(w.board.game.clock.left.b, 2900);
});

// ---------- results that come too late ----------
test('a takeback while Stockfish thinks cancels its search, and its reply never lands', async () => {
  const w = await open(newGame());
  await w.play('e2e4');
  const s = w.last();
  s.partial = deep(20, 'e7e5');
  await w.takeback();
  assert.equal(s.cancelled, true);
  await w.tick(5000);
  assert.equal(line(w.board), '');
  assert.equal(w.commits.length, 0);
  assert.equal(w.last().priority, 'own');
  assert.equal(w.searches.length, 3);
});

test('a takeback during the pause drops the reply', async () => {
  const w = await open(newGame());
  await w.play('e2e4');
  await w.answer(deep(20, 'e7e5'));
  assert.equal(w.timers.size, 1);
  await w.takeback();
  assert.equal(w.timers.size, 0);
  await w.tick(5000);
  assert.equal(w.commits.length, 0);
});

test('a takeback and another move while the engine starts: one search, for the new move', async () => {
  const w = await open(newGame());
  let ready;
  w.gate = new Promise((r) => (ready = r));
  await w.play('e2e4');
  await w.takeback();
  await w.play('d2d4');
  ready();
  await settle();
  assert.deepEqual(
    w.searches.slice(1).map((s) => s.moves.join(' ')),
    ['d2d4'],
  );
});

test('another move in its place, as many moves in, is searched instead', async () => {
  const g = newGame(),
    w = await open(g);
  await w.play('e2e4');
  await w.show(P.move(g, CC.stepFromUci(g.start.pos, 'd2d4'), w.clock));
  assert.equal(w.searches[1].cancelled, true);
  assert.deepEqual(w.last().moves, ['d2d4']);
});

test('a resign, another game with the same moves, or leaving the board drops the reply', async () => {
  const again = await open(newGame());
  await again.play('e2e4');
  const other = { ...again.board, game: { ...again.board.game, id: 'other' } };
  for (const go of [
    (w) => w.show(P.resign(w.board, w.clock, 'w')),
    (w) => w.show(other),
    (w) => (w.opp.stop(), settle()),
  ]) {
    const w = await open(newGame());
    await w.play('e2e4');
    const s = w.last();
    s.partial = deep(20, 'e7e5');
    await go(w);
    assert.equal(s.cancelled, true);
    await w.tick(5000);
    assert.equal(w.commits.length, 0);
  }
});

test('after stop, update starts afresh', async () => {
  const w = await open(newGame());
  w.opp.stop();
  await w.show(w.board);
  assert.equal(w.searches.length, 2);
  assert.equal(w.last().open, true);
});

// ---------- the player's moves rated ----------
test('a blunder joins the critique in the same change as the reply', async () => {
  const w = await rated({}, 'g2g4', deep(30, 'e2e4'), deep(-400, 'e7e5'));
  assert.equal(w.commits.length, 1);
  assert.equal(line(w.board), 'g2g4 e7e5');
  assert.deepEqual(w.board.game.critique, [{ j: 0, cls: 'blunder', best: 'e2e4', text: 'that should lose' }]);
});

test('the evals are White’s: for a Black player the same drop is a gain, and a rise the blunder', async () => {
  const opts = { you: 'b', lead: ['e2e4'] };
  const good = await rated(opts, 'e7e5', deep(30, 'c7c5'), deep(-400, 'g1f3'));
  assert.deepEqual(good.board.game.critique, []);
  const bad = await rated(opts, 'g7g5', deep(30, 'c7c5'), deep(400, 'd2d4'));
  assert.deepEqual(
    bad.board.game.critique.map((c) => [c.j, c.cls, c.best]),
    [[1, 'blunder', 'c7c5']],
  );
});

test('a mate against the player is said, for either side', async () => {
  const mate = CC.MATE_MIN + 5;
  const white = await rated({}, 'g2g4', deep(0, 'e2e4'), deep(-mate, 'e7e5'));
  assert.equal(white.board.game.critique[0].text, 'that allows mate');
  const black = await rated({ you: 'b', lead: ['e2e4'] }, 'g7g5', deep(0, 'e7e5'), deep(mate, 'd2d4'));
  assert.equal(black.board.game.critique[0].text, 'that allows mate');
});

test('the piece lost is named from Stockfish’s line', async () => {
  const lead = ['e2e4', 'e7e5'];
  const w = await rated({ lead }, 'd1g4', deep(30, 'g1f3'), deep(-800, 'd7d5', ['d7d5', 'h2h3', 'c8g4']));
  assert.equal(w.board.game.critique[0].text, 'that drops the queen');
});

test('a good move, or Stockfish’s own best, isn’t flagged', async () => {
  const good = await rated({}, 'd2d4', deep(30, 'e2e4'), deep(25, 'd7d5'));
  assert.deepEqual(good.board.game.critique, []);
  const best = await rated({}, 'e2e4', deep(30, 'e2e4'), deep(-400, 'e7e5'));
  assert.deepEqual(best.board.game.critique, []);
});

test('the search the move stopped is what it is rated against', async () => {
  const w = await open(newGame());
  w.last().partial = deep(30, 'e2e4');
  await w.play('g2g4');
  await w.tick(1000);
  await w.answer(deep(-400, 'e7e5'));
  assert.equal(w.board.game.critique.length, 1);
});

test('without a search before the move, the reply lands and nothing is rated', async () => {
  const w = await open(newGame());
  await w.play('g2g4');
  await w.tick(1000);
  await w.answer(deep(-400, 'e7e5'));
  assert.equal(line(w.board), 'g2g4 e7e5');
  assert.deepEqual(w.board.game.critique, []);
});

test('a game opened on Stockfish’s turn isn’t rated against another game’s search', async () => {
  const w = await open(newGame());
  await w.answer(deep(30, 'e2e4'));
  const b = newGame();
  await w.show(P.move(b, CC.stepFromUci(b.start.pos, 'g2g4'), w.clock));
  await w.tick(1000);
  await w.answer(deep(-400, 'e7e5'));
  assert.equal(line(w.board), 'g2g4 e7e5');
  assert.deepEqual(w.board.game.critique, []);
});

// White to move, a queen up: Qf7 is stalemate
const STALE = '7k/8/8/8/8/8/5Q2/K7 w - - 0 1';
test('a move that draws the game is rated against 0, with no search after it', async () => {
  const w = await open(newGame({ fen: STALE }));
  await w.answer(deep(1200, 'f2f6'));
  await w.play('f2f7');
  assert.equal(w.board.game.result.reason, 'stalemate');
  assert.equal(w.searches.length, 1);
  assert.deepEqual(w.board.game.critique, [{ j: 0, cls: 'blunder', best: 'f2f6', text: 'that stalemates' }]);
});

test('a drawing move from a lost position isn’t flagged, nor one with no search before it', async () => {
  const lost = await open(newGame({ fen: STALE }));
  await lost.answer(deep(-900, 'f2f6'));
  await lost.play('f2f7');
  assert.equal(lost.commits.length, 0);
  const none = await open(newGame({ fen: STALE }));
  await none.play('f2f7');
  assert.equal(none.commits.length, 0);
});

test('a drawing move’s rating is dropped when another board is shown first, or the board is left', async () => {
  for (const go of [(w) => w.show(B.fromFen(CC.START_FEN)), (w) => (w.opp.stop(), settle())]) {
    const w = await open(newGame({ fen: STALE }));
    w.last().partial = deep(1200, 'f2f6');
    w.play('f2f7');
    await go(w);
    assert.equal(w.commits.length, 0);
  }
});

test('a resignation while Stockfish thinks is not rated as a draw', async () => {
  const w = await open(newGame());
  await w.answer(deep(900, 'e2e4'));
  await w.play('g2g4');
  await w.show(P.resign(w.board, w.clock, 'w'));
  assert.equal(w.commits.length, 0);
});

test('a drawn game opened from My games isn’t rated against another game’s search', async () => {
  const w = await open(newGame());
  await w.answer(deep(1200, 'e2e4'));
  const b = newGame({ fen: STALE });
  await w.show(P.move(b, CC.stepFromUci(b.start.pos, 'f2f7'), w.clock));
  assert.equal(w.board.game.result.reason, 'stalemate');
  assert.equal(w.commits.length, 0);
});

// ---------- Stockfish can't answer ----------
test('an engine that can’t start is unavailable; Try again asks it, and the move is still rated', async () => {
  const w = await open(newGame());
  await w.answer(deep(30, 'e2e4'));
  w.dead = true;
  await w.play('g2g4');
  assert.equal(w.get().down, 'unavailable');
  w.dead = false;
  w.opp.retry();
  assert.equal(w.get().down, null);
  await settle();
  await w.tick(1000);
  await w.answer(deep(-400, 'e7e5'));
  assert.equal(line(w.board), 'g2g4 e7e5');
  assert.equal(w.board.game.critique.length, 1);
});

test('a reply search with no move, or one that can’t be played, is stopped', async () => {
  for (const r of [null, deep(0, null), deep(0, 'e2e4')]) {
    const w = await open(newGame());
    await w.play('e2e4');
    await w.tick(1000);
    await w.answer(r);
    assert.equal(w.get().down, 'stopped');
    assert.equal(line(w.board), 'e2e4');
    await w.takeback();
    assert.equal(w.get().down, null);
  }
});

test('an engine that fails after the takeback says nothing about the new position', async () => {
  const w = await open(newGame());
  let ready;
  w.gate = new Promise((r) => (ready = r));
  await w.play('e2e4');
  await w.takeback();
  w.gate = null;
  await w.show(P.resign(w.board, w.clock, 'w'));
  w.dead = true;
  ready();
  await settle();
  assert.equal(w.get().down, null);
});

// ---------- Hint ----------
test('Hint waits for the search already running and joins the game with its move', async () => {
  const w = await open(newGame());
  await w.hint();
  assert.equal(w.get().hint, 'wait');
  assert.equal(w.searches.length, 1);
  await w.answer(deep(30, 'e2e4'));
  assert.equal(P.hintFor(w.board).best, 'e2e4');
  assert.equal(P.hintsLeft(w.board), 2);
  assert.deepEqual(w.get(), IDLE);
});

test('Hint after the search ended answers at once', async () => {
  const w = await open(newGame());
  await w.answer(deep(30, 'e2e4'));
  await w.hint();
  assert.equal(P.hintFor(w.board).best, 'e2e4');
  assert.equal(w.searches.length, 1);
});

test('Hint after a search that found nothing searches again, and clears the note that Stockfish is down', async () => {
  const w = await open(newGame(), { dead: true });
  assert.equal(w.get().down, 'unavailable');
  await w.hint();
  assert.deepEqual(w.get(), { down: 'unavailable', hint: 'failed' });
  w.dead = false;
  await w.hint();
  assert.equal(w.get().hint, 'wait');
  await w.answer(deep(30, 'e2e4'));
  assert.deepEqual(w.get(), IDLE);
  assert.equal(P.hintFor(w.board).best, 'e2e4');
});

test('Hint’s own search is stopped by the player’s move, which is rated against it', async () => {
  const w = await open(newGame());
  await w.answer(null);
  await w.hint();
  const s = w.last();
  assert.equal(w.searches.length, 2);
  s.partial = deep(30, 'e2e4');
  await w.play('g2g4');
  assert.equal(s.cancelled, true);
  assert.equal(P.hintsLeft(w.board), 3);
  await w.tick(1000);
  await w.answer(deep(-400, 'e7e5'));
  assert.equal(w.board.game.critique.length, 1);
});

test('Try again during a hint: the new search answers it', async () => {
  const w = await open(newGame());
  await w.hint();
  w.opp.retry();
  await settle();
  assert.equal(w.get().hint, 'wait');
  assert.equal(w.searches.length, 2);
  await w.answer(deep(30, 'e2e4'));
  assert.equal(P.hintFor(w.board).best, 'e2e4');
});

test('Hint, ←, End, Hint: a hint found while stepped back is dropped, and can be asked again', async () => {
  const w = await open(newGame({ lead: ['e2e4', 'e7e5'] }));
  await w.hint();
  await w.show(B.go(w.board, 0));
  assert.equal(w.get().hint, null);
  await w.answer(deep(30, 'g1f3'));
  assert.equal(w.commits.length, 0);
  await w.show(B.go(w.board, 1));
  assert.equal(w.get().hint, null);
  await w.hint();
  assert.equal(P.hintFor(w.board).best, 'g1f3');
});

test('back at the position before the hint is found, it still lands', async () => {
  const w = await open(newGame({ lead: ['e2e4', 'e7e5'] }));
  await w.hint();
  await w.show(B.go(w.board, 0));
  await w.show(B.go(w.board, 1));
  assert.equal(w.get().hint, 'wait');
  await w.answer(deep(30, 'g1f3'));
  assert.equal(P.hintFor(w.board).best, 'g1f3');
});

test('a hint is dropped in another game on the same position (Play again)', async () => {
  const w = await open(newGame());
  w.last().partial = deep(30, 'e2e4');
  await w.hint();
  await w.show(newGame());
  assert.equal(w.get().hint, null);
  assert.equal(w.commits.length, 0);
  assert.equal(P.hintsLeft(w.board), 3);
});

test('a hint found as the board is left never brings the old board back', async () => {
  const w = await open(newGame());
  w.last().partial = deep(30, 'e2e4');
  await w.hint();
  w.opp.stop();
  await settle();
  assert.equal(w.commits.length, 0);
  assert.deepEqual(w.get(), IDLE);
});

test('Hint on Stockfish’s turn, or with none left, fails without a change', async () => {
  const w = await open(newGame());
  await w.play('e2e4');
  await w.hint();
  assert.equal(w.get().hint, 'failed');
  assert.equal(w.commits.length, 0);
  const g = newGame();
  const used = await open({ ...g, game: { ...g.game, hints: [1, 2, 3].map((j) => ({ j, fen: '', best: 'e2e4' })) } });
  await used.answer(deep(30, 'e2e4'));
  await used.hint();
  assert.equal(used.get().hint, 'failed');
  assert.equal(used.commits.length, 0);
});

test('get() is the same object, and nothing is told, until something in it changes', async () => {
  const w = await open(newGame());
  const v = w.opp.get();
  await w.play('e2e4');
  await w.takeback();
  assert.equal(w.opp.get(), v);
  assert.equal(w.views.length, 0);
  await w.hint();
  assert.deepEqual(w.views, [{ down: null, hint: 'wait' }]);
});
