// ChessCore's replay at a time T: the move shown, the eval bar and graph's glide, the eval bar's number, player clocks
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadUnit } = require('./load.cjs');
loadUnit('chess-core.js');
const CC = window.ChessCore;
const linear = (k) => k;
const near = (a, b, msg) => assert.ok(Math.abs(a - b) < 1e-9, `${msg || ''} ${a} is not ${b}`);
// moves at 10, 14, 18 s…, each sliding for 0.5 s
const sched = (n, gap = 4) => ({
  N: n,
  tp: Array.from({ length: n }, (_, i) => 10 + i * gap),
  md: new Array(n).fill(0.5),
});
// a game with these evals (a number: cp)
const evals = (ps, more = {}) => ({
  hasEval: true,
  evalStart: 20,
  plies: ps.map((p, i) => ({ side: i % 2 ? 'b' : 'w', ...(typeof p === 'object' ? p : { cp: p }) })),
  ...more,
});

test('the move shown is the last one started', () => {
  const S = sched(3);
  assert.deepEqual(
    [0, 9.99, 10, 13.99, 14, 99].map((T) => CC.lastPly(T, S)),
    [-1, -1, 0, 0, 1, 2],
  );
});

test('a move is named by its number, side and mark', () => {
  const M = CC.buildGame({ pgn: '[SetUp "1"]\n[FEN "4k3/8/8/8/8/8/8/4K2R b K - 0 30"]\n\n30... Kd8 $6 31. Kd2 *' });
  assert.equal(CC.moveLabel(M, 0), '30… Kd8?!');
  assert.equal(CC.moveLabel(M, 1), '31. Kd2');
});

test("the eval glides from the last move's to this one's", () => {
  const M = evals([100, -100]),
    S = sched(2);
  assert.deepEqual(CC.evalNow(M, 5, S, linear), { c: -1, cp: 20, k: 1 }, "before the first move: the start's");
  // it sets off 0.3 of the way through the slide and takes 0.55 s
  assert.deepEqual(CC.evalNow(M, 14.1, S, linear), { c: 1, k: 0, cp: 100 });
  const half = CC.evalNow(M, 14.15 + 0.275, S, linear);
  near(half.k, 0.5);
  near(half.cp, 0);
  assert.deepEqual(CC.evalNow(M, 15, S, linear), { c: 1, k: 1, cp: -100 });
  near(CC.evalNow(M, 10.15 + 0.275, S, linear).cp, 60, "the first move's, from the start's eval");
  near(CC.evalNow(M, 14.15 + 0.275, S, (k) => k * k).cp, 50, 'through the easing it is given');
});

test('a move on screen for under a second moves the eval at once', () => {
  const M = evals([100, -100]);
  assert.equal(CC.evalNow(M, 10, sched(2, 0.9), linear).cp, 100);
  assert.equal(CC.evalNow(M, 10, sched(2, 1), linear).cp, 20, 'a whole second is enough for the glide');
  assert.equal(CC.evalNow(M, 10.9, sched(2, 0.9), linear).cp, 100, 'the last move has no next: it glides');
});

test('evals as text', () => {
  const t = CC.fmtEval;
  assert.equal(t(null), '0.00');
  assert.deepEqual([{ cp: 123 }, { cp: -45 }, { cp: 0 }].map(t), ['+1.23', '−0.45', '0.00']);
  assert.deepEqual([{ mate: 3 }, { mate: -2 }].map(t), ['M3', '−M2']);
  assert.deepEqual([{ won: 'w' }, { won: 'b' }].map(t), ['1-0', '0-1']);
  assert.equal(t({ checkmate: true, side: 'w', mate: 1 }), '1-0');
  assert.equal(t({ checkmate: true, side: 'b', mate: -1 }), '0-1');
});

test("a search's eval as text", () => {
  const t = CC.fmtSf;
  assert.equal(t(null), '…');
  assert.deepEqual(
    [123, -45, 0].map((cp) => t(cp)),
    ['+1.23', '−0.45', '0.00'],
  );
  assert.deepEqual([t(CC.mateCp(3)), t(CC.mateCp(-2))], ['M3', '−M2']);
  assert.deepEqual([t(CC.MATE_CP), t(-CC.MATE_CP)], ['1-0', '0-1'], 'mated already');
  const tb = { category: 'win', dtm: null };
  assert.deepEqual([t(CC.mateCp(1), tb), t(CC.mateCp(-1), tb)], ['1-0', '0-1'], 'a win, not a mate count');
});

test("the eval bar's number and its side are the move's at once, while the bar glides", () => {
  const M = evals([-300, 120]),
    S = sched(2);
  assert.deepEqual(CC.evalBar(M, 14, S, {}, linear), { cp: -300, side: 120, txt: '+1.20' });
  assert.deepEqual(CC.evalBar(M, 16, S, {}, linear), { cp: 120, side: 120, txt: '+1.20' });
  assert.deepEqual(CC.evalBar(M, 0, S, {}, linear), { cp: 20, side: 20, txt: '+0.20' }, 'the start');
});

test('the eval bar shows mates and results as such', () => {
  const S = sched(1),
    at = (p, T = 20) => CC.evalBar(evals([p]), T, S, {}, linear).txt;
  assert.equal(at({ mate: 4 }), 'M4');
  assert.equal(at({ won: 'b', cp: -5000 }), '0-1');
  assert.equal(at({ checkmate: true, mate: 1, side: 'w' }), '1-0');
  // a checkmate with only a number: its result once the board has shown the move for a second
  const mated = { checkmate: true, cp: 10000, side: 'w' };
  assert.equal(at(mated, 11), '+100.00');
  assert.equal(at(mated, 11.1), '1-0');
});

test('what the eval bar draws instead: a dead position, then the tablebase, then the live eval', () => {
  const M = evals([100]),
    S = sched(1),
    dead = { cp: 0, txt: '½' },
    tb = { cp: 9000, txt: '1-0' },
    bar = (over, G = M) => CC.evalBar(G, 20, S, over, linear);
  assert.deepEqual(bar({ dead, tb, deep: 55 }), { cp: 0, side: 0, txt: '½' });
  assert.deepEqual(bar({ tb, deep: 55 }), { cp: 9000, side: 9000, txt: '1-0' });
  assert.deepEqual(bar({ deep: -55 }), { cp: -55, side: -55, txt: '−0.55' });
  assert.equal(bar({ deep: 0 }).txt, '0.00', 'a live eval of 0 is one');
  assert.equal(bar({ dead: null, tb: null, deep: null }).txt, '+1.00');
  // a game without evals: an even bar with no number, but the live eval once there is one
  const bare = evals([{}], { hasEval: false });
  assert.deepEqual(bar({}, bare), { cp: 0, side: 0, txt: '' });
  assert.equal(bar({ deep: 30 }, bare).txt, '+0.30');
});

// ---------- the eval bar over a line ----------
// a line's steps from a position, by UCI
const stepsFrom = (fen, ucis) => {
  let pos = CC.parseFen(fen).pos;
  return ucis.map((u) => {
    const s = CC.stepFromUci(pos, u);
    pos = s.pos;
    return s;
  });
};
const txts = (steps) => steps.map((s) => CC.overBar({ preview: s }).txt);

test("a line's own score holds for every position along it", () => {
  const steps = CC.scoreLine(
    stepsFrom('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1', ['e2e4', 'e7e5', 'g1f3']),
    {
      cp: -45,
    },
  );
  assert.deepEqual(txts(steps), ['−0.45', '−0.45', '−0.45']);
  assert.deepEqual(CC.overBar({ preview: steps[2] }), { cp: -45, side: -45, txt: '−0.45' });
  const even = CC.scoreLine(steps.slice(0, 1), { cp: 0 });
  assert.deepEqual(txts(even), ['0.00'], 'a score of 0 is one');
});

// White mates in 2: 1. Kg6 Kg8 2. Ra8#
const M2 = '7k/8/5K2/8/8/8/8/R7 w - - 0 1',
  MATING = ['f6g6', 'h8g8', 'a1a8'];

test('a mate counts down along its line, to the checkmate', () => {
  const steps = CC.scoreLine(stepsFrom(M2, MATING), { cp: CC.mateCp(2) });
  // after White's move Black still has one to make: the mate is one move off, before and after it
  assert.deepEqual(txts(steps), ['M1', 'M1', '1-0']);
  assert.equal(CC.overBar({ preview: steps[2] }).cp, CC.MATE_CP);
  // the side being mated to move: its move leaves the count as it was
  const late = CC.scoreLine(stepsFrom('7k/8/6K1/8/8/8/8/R7 b - - 0 1', MATING.slice(1)), { cp: CC.mateCp(1) });
  assert.deepEqual(txts(late), ['M1', '1-0']);
  // Black mating, from White's view
  const black = CC.scoreLine(stepsFrom('r7/8/8/8/8/5k2/8/7K b - - 0 1', ['f3g3', 'h1g1', 'a8a1']), {
    cp: CC.mateCp(-2),
  });
  assert.deepEqual(txts(black), ['−M1', '−M1', '0-1']);
});

test("a tablebase win with no distance to mate isn't counted down", () => {
  const tb = { category: 'win', dtm: null };
  const steps = CC.scoreLine(stepsFrom(M2, MATING.slice(0, 2)), { cp: CC.mateCp(1), tb });
  assert.deepEqual(txts(steps), ['1-0', '1-0']);
});

test('checkmate and stalemate on the board come before any score, or none', () => {
  const mate = stepsFrom(M2, MATING)[2];
  assert.deepEqual(CC.overBar({ preview: mate }), { cp: CC.MATE_CP, side: CC.MATE_CP, txt: '1-0' });
  const stale = CC.scoreLine(stepsFrom('7k/8/6K1/8/8/8/8/5Q2 w - - 0 1', ['f1f7']), { cp: 900 })[0];
  assert.deepEqual(CC.overBar({ preview: stale }), { cp: 0, side: 0, txt: '½–½' });
});

test('a line with no score leaves the bar level and unknown, never the number behind it', () => {
  const M = evals([100]),
    S = sched(1),
    [step] = CC.scoreLine(stepsFrom(M2, MATING.slice(0, 1)), null),
    unknown = { cp: 0, side: 0, txt: '…' };
  assert.deepEqual(CC.evalBar(M, 20, S, { preview: step }, linear), unknown);
  assert.deepEqual(CC.evalBar(M, 20, S, { picked: step }, linear), unknown);
});

test('over a preview nothing of the position behind shows; a picked line gives way to answers about its own', () => {
  const [step] = CC.scoreLine(stepsFrom(M2, MATING.slice(0, 1)), { cp: 250 }),
    dead = { cp: 0, txt: 'DEAD' },
    tb = { cp: 0, txt: 'TB 0.00' };
  assert.equal(CC.overBar({ preview: step, dead, tb, deep: 55 }).txt, '+2.50');
  assert.equal(CC.overBar({ picked: step, dead, tb, deep: 55 }).txt, 'DEAD');
  assert.equal(CC.overBar({ picked: step, tb, deep: 55 }).txt, 'TB 0.00');
  assert.equal(CC.overBar({ picked: step, deep: 55 }).txt, '+0.55');
  assert.equal(CC.overBar({ picked: step, deep: null }).txt, '+2.50');
  assert.equal(CC.overBar({}), null);
});

test("the score of a game's position: a line's from there", () => {
  const tb = { category: 'win' },
    M = evals([100, { mate: 3 }, { won: 'w', cp: 9990, tb }, {}], { evalStartKnown: true });
  assert.deepEqual(CC.scoreAt(M, -1), { cp: 20, tb: undefined });
  assert.deepEqual(CC.scoreAt(M, 0), { cp: 100, tb: undefined });
  assert.deepEqual(CC.scoreAt(M, 1), { cp: CC.mateCp(3), tb: undefined });
  assert.deepEqual(CC.scoreAt(M, 2), { cp: 9990, tb });
  assert.equal(CC.scoreAt(M, 3), null, 'a move with no eval');
  assert.equal(CC.scoreAt(evals([{}]), -1), null, "a start whose eval isn't known");
  assert.equal(CC.scoreAt(evals([{}], { hasEval: false, evalStartKnown: true }), -1), null, 'a game without evals');
});

// clk: seconds left after each move, null where the PGN gives none; first: who moves first
const clocks = (clk, { start = 300, first = 'w' } = {}) => ({
  clockStart: start,
  plies: clk.map((c, i) => ({ side: (i % 2 === 0) === (first === 'w') ? 'w' : 'b', clk: c })),
});

test('the clock of the player to move runs down to what their move left them', () => {
  const M = clocks([290, 280, 250]),
    S = sched(3);
  // White thinks from Black's move landing (14.5) to 18
  assert.deepEqual(CC.clockOf(M, 'w', 14.4, S), { s: 290, active: false }, "Black's move is still sliding");
  const mid = CC.clockOf(M, 'w', 14.5 + 1.75, S);
  near(mid.s, 270);
  assert.equal(mid.active, true);
  assert.deepEqual(CC.clockOf(M, 'b', 16, S), { s: 280, active: false }, 'the other clock stands');
  assert.deepEqual(CC.clockOf(M, 'w', 18, S), { s: 250, active: false });
});

test("both clocks start full, and the first player's runs from just before the first move", () => {
  const M = clocks([290, 280]),
    S = sched(2);
  assert.deepEqual(CC.clockOf(M, 'w', 0, S), { s: 300, active: false });
  assert.deepEqual(CC.clockOf(M, 'b', 0, S), { s: 300, active: false });
  const w = CC.clockOf(M, 'w', 9.6, S);
  near(w.s, 295);
  assert.equal(w.active, true);
  assert.equal(CC.clockOf(M, 'b', 9.6, S).active, false);
});

test("Black to move first: Black's clock runs", () => {
  const M = clocks([290, 280], { first: 'b' }),
    S = sched(2);
  near(CC.clockOf(M, 'b', 9.6, S).s, 295);
  assert.deepEqual(CC.clockOf(M, 'w', 9.6, S), { s: 300, active: false });
  assert.deepEqual(CC.clockOf(M, 'b', 10, S), { s: 290, active: false });
});

test('a clock an increment raised stands until its move, then shows the new time', () => {
  const M = clocks([290, 280, 295]),
    S = sched(3);
  assert.deepEqual(CC.clockOf(M, 'w', 17, S), { s: 290, active: true });
  assert.deepEqual(CC.clockOf(M, 'w', 18, S), { s: 295, active: false });
});

test('a move without a clock keeps the last one known', () => {
  const M = clocks([290, 280, null, 270, 240]),
    S = sched(5);
  assert.deepEqual(CC.clockOf(M, 'w', 17, S), { s: 290, active: true }, 'nothing to run down to');
  assert.deepEqual(CC.clockOf(M, 'w', 19, S), { s: 290, active: false });
  near(CC.clockOf(M, 'w', 22.5 + 1.75, S).s, 265, 'and from it to the next one given');
});

test('after the last move both clocks stand', () => {
  const M = clocks([290, 280]),
    S = sched(2);
  assert.deepEqual(CC.clockOf(M, 'w', 60, S), { s: 290, active: false });
  assert.deepEqual(CC.clockOf(M, 'b', 60, S), { s: 280, active: false });
});
