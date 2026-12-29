const test = require('node:test');
const assert = require('node:assert/strict');
const { loadUnit, fixture } = require('./load.cjs');
loadUnit('chess-core.js');
loadUnit('edit-core.js');
const CC = window.ChessCore;
const PGN = '[White "A"]\n[Black "B"]\n[Result "*"]\n\n1. e4 e5 *';
const analysis = (engine) => ({
  white: 'A',
  black: 'B',
  engine,
  moves: [
    {
      ply: 1,
      move_san: 'e4',
      move_uci: 'e2e4',
      eval_before: 20,
      eval_after: 30,
      classification: 'best',
      eval_loss: 0,
      best_move_uci: 'e2e4',
      best_line: ['e4'],
    },
    {
      ply: 2,
      move_san: 'e5',
      move_uci: 'e7e5',
      eval_before: 30,
      eval_after: 25,
      classification: 'best',
      eval_loss: 0,
      best_move_uci: 'e7e5',
      best_line: ['e5'],
    },
  ],
});

test('engine label for a depth search with a time cap reads like describe_search', () => {
  const M = CC.buildGame({
    pgn: PGN,
    analysis: analysis({
      name: 'Stockfish 19 lite (browser)',
      depth: 22,
      time_limit: 3,
      lines: 1,
      threads: 1,
      hash_mb: 64,
    }),
  });
  assert.equal(M.engine, 'Stockfish 19 lite (browser) · depth 22, max 3s per position');
});

test('engine label for a timed native search is unchanged', () => {
  const M = CC.buildGame({
    pgn: PGN,
    analysis: analysis({ name: 'Stockfish 19', depth: null, time_limit: 4, lines: 1, threads: 7, hash_mb: 256 }),
  });
  assert.equal(M.engine, 'Stockfish 19 · 4s per position · 1 line · 7 threads');
});

test('a game without evals that ends in checkmate has no evals', () => {
  const M = CC.buildGame({ pgn: '[Result "1-0"]\n\n1. e4 e5 2. Bc4 Nc6 3. Qh5 Nf6 4. Qxf7# 1-0' });
  assert.equal(M.plies[6].checkmate, true);
  assert.equal(M.hasEval, false);
});

test('stepFromUci builds a line step like userMove, keeping under-promotion', () => {
  const s = CC.stepFromUci(CC.posFromFen('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w'), 'e2e4');
  assert.equal(s.san, 'e4');
  assert.equal(s.uci, 'e2e4');
  assert.equal(s.pos.turn, 'b');
  assert.equal(s.board.length, 64);
  assert.equal(s.checkSq, null);
  const p = CC.stepFromUci(CC.posFromFen('8/P5k1/8/8/8/8/8/4K3 w'), 'a7a8n');
  assert.equal(p.san, 'a8=N');
  assert.equal(p.board[0], 'N');
  assert.equal(CC.stepFromUci(CC.posFromFen('8/8/8/8/8/8/8/4K2k w'), 'e1e5'), null);
});

test('buildGame names the opening from the book when the PGN has none', () => {
  window.OPENINGS_TSV = require('../openings-data.cjs').openingsTsv();
  loadUnit('openings-core.js');
  const M = CC.buildGame({
    pgn: '[White "A"]\n[Black "B"]\n[Opening "?"]\n\n1. e4 e5 2. Bc4 Nc6 3. Qh5 Nf6 4. Qxf7# 1-0',
  });
  assert.equal(M.opening, "King's Pawn Game: Wayward Queen Attack");
  assert.equal(M.eco, 'C20');
  const named = CC.buildGame({ pgn: '[ECO "B00"]\n[Opening "My name"]\n\n1. e4 e5 *' });
  assert.equal(named.opening, 'My name');
});

test('castling needs the right: lost after the rook or king has moved', () => {
  let pos = CC.posFromFen('4k3/8/8/8/8/8/8/4K2R w K');
  assert.ok(CC.applyUci(pos, 'e1g1'), 'O-O with the right');
  for (const u of ['h1g1', 'e8d8', 'g1h1', 'd8e8']) pos = CC.applyUci(pos, u).pos;
  assert.equal(CC.applyUci(pos, 'e1g1'), null);
  assert.ok(!CC.legalTargets(pos, CC.sqIndex('e1')).includes(CC.sqIndex('g1')));
  assert.equal(CC.applyUci(CC.posFromFen('4k3/8/8/8/8/8/8/4K2R w -'), 'e1g1'), null);
});

test('game positions carry castling rights from the moves played', () => {
  const M = CC.buildGame({ pgn: '1. Nf3 Nf6 2. Rg1 Rg8 3. Rh1 Rh8 *' });
  assert.equal(M.plies[5].pos.castle, 'Qq');
  assert.equal(M.plies[0].pos.castle, 'KQkq');
  assert.equal(CC.posAt(M, 0), M.start.pos);
  assert.equal(CC.posAt(M, 6), M.plies[5].pos);
});

test('playLine keeps the castling rights it is given', () => {
  const steps = CC.playLine(CC.posFromFen('4k3/8/8/8/8/8/8/4K2R w K'), ['Rg1', 'Kd8', 'Rh1', 'Ke8']);
  assert.equal(steps[3].pos.castle, '');
  assert.equal(CC.applyUci(steps[3].pos, 'e1g1'), null);
  assert.ok(CC.applyUci(CC.playLine(CC.posFromFen('4k3/8/8/8/8/8/8/4K2R w K'), ['Kf1', 'Kd8'])[0].pos, 'e8d7')); // sanity: lines still play
});

test('buildGame keeps the actual search stats of each move', () => {
  const A = analysis({
    name: 'Stockfish 19 lite (browser)',
    depth: 22,
    time_limit: 3,
    lines: 1,
    threads: 1,
    hash_mb: 64,
  });
  Object.assign(A.moves[0], {
    search_depth_after: 21,
    search_maxdepth_after: 22,
    search_time_after_ms: 1432,
    search_nodes_after: 812345,
  });
  const M = CC.buildGame({ pgn: PGN, analysis: A });
  assert.deepEqual(M.plies[0].search, { depth: 21, maxDepth: 22, timeMs: 1432, nodes: 812345 });
  assert.equal(M.plies[1].search, undefined);
  assert.equal(M.engineName, 'Stockfish 19 lite (browser)');
});

test('analysis mate scores keep their distance (±(10000 − 10·N) is mate in N)', () => {
  const fs = require('fs'),
    path = require('path');
  const dir = path.join(__dirname, 'fixtures');
  const M = CC.buildGame({
    pgn: fs.readFileSync(path.join(dir, 'byrne-fischer.pgn'), 'utf8'),
    analysis: fs.readFileSync(path.join(dir, 'byrne-fischer_analysis.json'), 'utf8'),
  });
  const at = (san) => M.plies.findLast((p) => p.san === san); // the final mating sequence
  assert.equal(at('Kd1').mate, -4); // eval_after -9960
  assert.equal(at('Bb3+').mate, -3); // -9970
  assert.equal(at('Nc3+').mate, -1); // -9990
  assert.equal(at('Rc2#').checkmate, true);
});

// formats from cutechess's MoveEvaluation::scoreText and evalString: M is plies to mate (UCI mate 3 → +M5, mate -2 → -M4)
test('cutechess engine comments give evals, turned to White’s point of view', () => {
  const M = CC.buildGame({
    pgn: '[Result "*"]\n\n1. e4 {book} e5 {book} 2. Nf3 {+0.31/20 1.2s} Nc6 {-0.25/18 0.95s} 3. Bc4 {-M4/12 0.081s} Nf6 {+M5/30 2.0s Book exit} 4. d3 {0.00/1 0s} *',
  });
  assert.deepEqual(
    M.plies.map((p) => p.cp ?? (p.mate != null ? 'M' + p.mate : null)),
    [null, null, 31, 25, 'M-2', 'M-3', 0],
  );
  assert.ok(!M.plies[0].comment);
  assert.equal(M.hasEval, true);
});

test('cutechess engine comments in a game starting with Black to move are turned to White’s point of view too', () => {
  const M = CC.buildGame({
    pgn: '[SetUp "1"]\n[FEN "4k3/8/8/8/8/8/4P3/4K3 b - - 0 1"]\n\n1... Kd7 {+1.00/20 0.1s} 2. e4 {+2.00/20 0.1s} *',
  });
  assert.deepEqual(
    M.plies.map((p) => p.cp),
    [-100, 200],
  );
});

test("a cutechess eval needs its time or the comment's end: a fraction in words isn't one", () => {
  const M = CC.buildGame({ pgn: '1. e4 {3/4 of players choose this} e5 {+0.40/12} *' });
  assert.equal(M.plies[0].cp, undefined);
  assert.equal(M.plies[0].comment, '3/4 of players choose this');
  assert.equal(M.plies[1].cp, -40);
});

test('splitGames: a variation never closed ends with its game, and merges none of those after it', () => {
  const one = (i, moves) => `[White "W${i}"]\n\n${moves} *`;
  const text = [1, 2, 3, 4, 5, 6].map((i) => one(i, i === 2 ? '1. e4 (1. d4 e5' : '1. e4 e5')).join('\n\n');
  assert.deepEqual(
    CC.splitGames(text).map((g) => /White "(\w+)"/.exec(g)[1]),
    ['W1', 'W2', 'W3', 'W4', 'W5', 'W6'],
  );
});

test("fmtDate: a day, an unknown day or month as ?? or 00, and a date it can't read left as it is", () => {
  assert.equal(CC.fmtDate('2026.10.09'), '9 Oct 2026');
  for (const d of ['2026.??.??', '2026.00.00', '2026.00.15']) assert.equal(CC.fmtDate(d), '2026', d);
  for (const d of ['2026.05.??', '2026.05.00']) assert.equal(CC.fmtDate(d), '2026.05', d);
  assert.equal(CC.fmtDate('2026.13.05'), '2026.13.05');
  assert.equal(CC.fmtDate(''), '');
});

test('fmtClock: tenths under 20 s, none lost to rounding, then m:ss', () => {
  for (let t = 0; t < 200; t++)
    assert.equal(CC.fmtClock(t / 10), `0:${String(Math.floor(t / 10)).padStart(2, '0')}.${t % 10}`);
  assert.equal(CC.fmtClock(9.68), '0:09.6', 'rounded down');
  assert.equal(CC.fmtClock(-1), '0:00.0');
  assert.equal(CC.fmtClock(20), '0:20');
  assert.equal(CC.fmtClock(605.9), '10:05');
});

test("pickGame: another game of the PGN drops the analysis and the notes, which were the last one's", () => {
  const pgn = '1. e4 e5 *\n\n1. d4 d5 *';
  const files = {
    pgn,
    pgnName: 'two.pgn',
    gameIndex: 0,
    analysis: '{}',
    analysisName: 'a.json',
    notes: '1. e4 a note',
    notesName: 'n_notes.txt',
  };
  const next = CC.pickGame(files, 1);
  assert.deepEqual(next, {
    pgn,
    pgnName: 'two.pgn',
    gameIndex: 1,
    analysis: null,
    analysisName: null,
    notes: null,
    notesName: null,
  });
  const M = CC.buildGame(next);
  assert.equal(M.plies[0].uci, 'd2d4');
  assert.equal(M.hasNotes, false);
});

test("TimeControl gives the first period's seconds, a move count before it or not", () => {
  const clock = (tc) => CC.buildGame({ pgn: `[TimeControl "${tc}"]\n\n1. e4 e5 *` }).clockStart;
  assert.equal(clock('40/7200:3600'), 7200);
  assert.equal(clock('300+2'), 300);
});

test('splitGames: a tag line inside a comment stays in its game, and header-less games split after their result', () => {
  assert.deepEqual(CC.splitGames('[White "A"]\n\n1. e4 {a note\n[Event "x"]\nends} e5 *').length, 1);
  assert.deepEqual(
    CC.splitGames('1. e4 e5 1-0\n\n1. d4 d5 0-1').map((g) => g.trim()),
    ['1. e4 e5 1-0', '1. d4 d5 0-1'],
  );
  assert.equal(CC.splitGames('1. e4 (1. d4 1-0)\ne5 *').length, 1, 'a result in a variation ends nothing');
  assert.equal(CC.splitGames('1. e4 {ends 1-0}\ne5 *').length, 1, 'nor one in a comment');
  assert.equal(
    CC.splitGames('1. e4 e5 1-0\n{a last word}\n').length,
    1,
    'a comment after the result stays with its game',
  );
  assert.equal(CC.splitGames('[White "A"]\n\n1. e4 *\n\n[White "B"]\n\n1. d4 *').length, 2);
});

test('SAN castling needs the king on its square', () => {
  assert.throws(
    () => CC.buildGame({ pgn: '[SetUp "1"]\n[FEN "k7/8/8/8/8/8/3K4/4R3 w - - 0 1"]\n\n1. O-O *' }),
    /not a legal move/,
  );
});

test('posFromFen keeps an en passant square a pawn just crossed, and drops one none did', () => {
  assert.equal(CC.posFromFen('4k3/8/8/3pPp2/8/8/8/4K3 w - f6 0 2').ep, CC.sqIndex('f6'));
  assert.equal(CC.posFromFen('4k3/8/8/3pP3/8/8/8/4K3 w - f6 0 2').ep, -1);
  assert.equal(CC.posFromFen('4k3/8/8/3pPp2/8/8/8/4K3 w').ep, -1);
  assert.ok(CC.applyUci(CC.posFromFen('4k3/8/8/3pPp2/8/8/8/4K3 w - f6 0 2'), 'e5f6'));
});

// a PGN's move is checked as fully as a move on the board: an illegal one would otherwise corrupt every position after it
test('illegal castling and promotions in a PGN are refused', () => {
  const bad = (pgn) => assert.throws(() => CC.buildGame({ pgn }), /not a legal move/);
  bad('1. O-O *'); // pieces in the way (it once took White's own bishop and knight)
  bad('[SetUp "1"]\n[FEN "4k3/8/8/8/8/8/8/4K2R w - - 0 1"]\n\n1. O-O *'); // no castling right
  bad('[SetUp "1"]\n[FEN "4kr2/8/8/8/8/8/8/4K2R w K - 0 1"]\n\n1. O-O *'); // through check
  bad('[SetUp "1"]\n[FEN "4r1k1/8/8/8/8/8/8/4K2R w K - 0 1"]\n\n1. O-O *'); // out of check
  bad('1. e4=Q *'); // a promotion short of the last rank
  bad('[SetUp "1"]\n[FEN "8/P7/8/8/8/8/8/k6K w - - 0 1"]\n\n1. a8 *'); // a pawn left on the last rank
  assert.equal(CC.buildGame({ pgn: '1. e4 e5 2. Nf3 Nc6 3. Bc4 Bc5 4. O-O *' }).plies[6].uci, 'e1g1');
  assert.throws(
    () => CC.buildGame({ pgn: '1. e4 e5 2. O-O *' }),
    /^Error: "O-O" is not a legal move here \(move 2\.\)$/,
  ); // says where
});

test('escaped quotes and backslashes in a PGN tag are read as the characters', () => {
  const M = CC.buildGame({ pgn: '[White "Smith, \\"J\\""]\n[Black "a\\\\b"]\n\n1. e4 *' });
  assert.equal(M.headers.White, 'Smith, "J"');
  assert.equal(M.headers.Black, 'a\\b');
});

test('a tag written inside a comment stays the comment’s text', () => {
  const M = CC.buildGame({ pgn: '[Event "Real"]\n\n1. e4 {see [Event "x"] here} e5 ; [White "y"]\n2. Nf3 *' });
  assert.equal(M.headers.Event, 'Real');
  assert.equal(M.headers.White, undefined);
  assert.equal(M.plies[0].comment, 'see [Event "x"] here');
});

// what other programs write besides plain SAN, shown in the move list as standard SAN
test('figurines, long algebraic, e.p. and castling with zeros are read, and shown as standard SAN', () => {
  const M = CC.buildGame({ pgn: '1. e2-e4 ♞f6 2. e5 d7-d5 3. exd6 e.p. e6 4. ♘g1-f3 ♗e7 5. Bf1-c4 0-0 6. 0-0 *' });
  assert.deepEqual(
    M.plies.map((p) => p.san),
    ['e4', 'Nf6', 'e5', 'd5', 'exd6', 'e6', 'Nf3', 'Be7', 'Bc4', 'O-O', 'O-O'],
  );
  assert.equal(CC.buildGame({ pgn: '1. e4 e5 2. Ng1f3 *' }).plies[2].san, 'Nf3'); // more of the square than it needs
});

test('a null move gets a message saying so', () => {
  assert.throws(() => CC.buildGame({ pgn: '1. e4 -- 2. d4 *' }), /null move \("--"\)/);
  // in a variation it only ends that line
  assert.equal(CC.buildGame({ pgn: '1. e4 (1. d4 -- 2. c4) e5 *' }).plies.length, 2);
});

test('an engine comment is not shown as commentary, the text after it is', () => {
  const P = CC.buildGame({ pgn: '[Result "*"]\n\n1. e4 {+0.31/20 1.2s Book exit} e5 {Played 1/2 the time} *' });
  assert.equal(P.plies[0].comment, 'Book exit');
  assert.equal(P.plies[1].cp, undefined);
});

// A move's position (own moves, best lines, variations start from it) keeps the en passant square
test('en passant is playable from a game position after a double pawn push', () => {
  const M = CC.buildGame({ pgn: '1. e4 Nf6 2. e5 d5 *' });
  const P = M.plies[3];
  assert.equal(CC.userMove(P.pos, CC.sqIndex('e5'), CC.sqIndex('d6')).san, 'exd6');
  assert.deepEqual(
    CC.playLine(P.pos, ['exd6', 'exd6']).map((s) => s.san),
    ['exd6', 'exd6'],
  );
});

test('the viewer picks the promotion piece', () => {
  const pos = CC.posFromFen('8/P5k1/8/8/8/8/6Kp/8 w'),
    a7 = CC.sqIndex('a7'),
    a8 = CC.sqIndex('a8');
  assert.equal(CC.isPromotion(pos, a7, a8), true);
  assert.equal(CC.isPromotion(pos, CC.sqIndex('g2'), CC.sqIndex('g3')), false);
  assert.equal(CC.isPromotion(pos, a7, CC.sqIndex('a6')), false); // not legal
  assert.equal(CC.userMove(pos, a7, a8).san, 'a8=Q'); // a queen unless told otherwise
  for (const [t, san] of [
    ['q', 'a8=Q'],
    ['r', 'a8=R'],
    ['b', 'a8=B'],
    ['n', 'a8=N'],
  ]) {
    const s = CC.userMove(pos, a7, a8, t);
    assert.equal(s.san, san);
    assert.equal(s.uci, 'a7a8' + t);
    assert.equal(s.board[a8], t.toUpperCase());
  }
  assert.equal(CC.userMove(pos, a7, a8, 'k'), null);
  // black promotes towards rank 1
  const b = CC.posFromFen('8/8/8/8/8/8/4Kp2/7k b'),
    f2 = CC.sqIndex('f2'),
    f1 = CC.sqIndex('f1');
  assert.equal(CC.isPromotion(b, f2, f1), true);
  const n = CC.userMove(b, f2, f1, 'n');
  assert.equal(n.san, 'f1=N');
  assert.equal(n.board[f1], 'n');
  // the piece doesn't matter to a move that isn't a promotion
  assert.equal(CC.userMove(pos, CC.sqIndex('g2'), CC.sqIndex('g3'), 'n').san, 'Kg3');
});

test('a best move from a PGN variation keeps its promotion piece', () => {
  const N = CC.buildGame({ pgn: '1. e4 d5 2. exd5 c6 3. dxc6 Qd6 4. cxb7 Qd5 5. Nc3 (5. bxa8=Q) *' });
  assert.equal(N.plies[8].best.uci, 'b7a8q');
});

test('clip range: the whole game spans the video, and a move range sits between its moves', () => {
  const fx = (f) => require('fs').readFileSync(require('path').join(__dirname, 'fixtures', f), 'utf8');
  const M = CC.buildGame({ pgn: fx('byrne-fischer.pgn'), analysis: fx('byrne-fischer_analysis.json') });
  const TM = CC.timing(M, { secondsPerMove: 1.6, keyHold: 1.5 });
  const at = CC.clipRange(M, TM),
    N = M.plies.length;
  const S = CC.schedule(M, CC.cues(TM.scenes), TM.d);
  assert.deepEqual(at(-1, N), { start: 0, end: TM.total });
  const r = at(20, 29);
  assert.ok(r.start < S.tp[20] && r.start > S.tp[19], 'starts just before ply 20');
  assert.ok(r.end > S.tp[29] + S.md[29] && r.end < S.tp[30], 'ends once ply 29 has settled, before ply 30');
  const last = at(N - 1, N - 1);
  assert.ok(last.end < CC.cues(TM.scenes).Outro, 'the last move alone stops before the end card');
  assert.ok(at(5, 5).end > at(5, 5).start);
});

test('schedule: a move that ends a section holds no longer than its own time', () => {
  const fx = (f) => require('fs').readFileSync(require('path').join(__dirname, 'fixtures', f), 'utf8');
  const M = CC.buildGame({ pgn: fx('byrne-fischer.pgn'), analysis: fx('byrne-fischer_analysis.json') });
  const TM = CC.timing(M, { secondsPerMove: 1.6, keyHold: 1.5 });
  const S = CC.schedule(M, CC.cues(TM.scenes), TM.d);
  const ends = CC.plan(M)
    .map((r) => r[2])
    .filter((b) => b >= 0 && b < M.plies.length - 1);
  assert.ok(ends.length >= 2);
  // scene lengths are rounded to 0.1 s, which a section's moves share
  for (const i of ends)
    assert.ok(
      Math.abs(S.tp[i + 1] - S.tp[i] - TM.d[i]) < 0.06,
      `ply ${i} holds ${S.tp[i + 1] - S.tp[i]} s, not ${TM.d[i]} s`,
    );
});

test('annotatedPgn writes marks after the moves, evals, clocks, notes and the better line, and reads back the same game', () => {
  const pgn =
    '[White "A"]\n[Black "B"]\n[Result "*"]\n\n1. e4 { [%eval 0.3] [%clk 0:05:00] } e5 { [%eval 0.25] [%clk 0:04:58] } 2. Qh5 { [%eval -0.1] } Ke7?? { [%eval 5.0] } ( 2... Nc6 3. Bc4 ) *';
  const M = CC.buildGame({ pgn, notes: '[INTRO]\nA {short} game.\n[4]\nThe king walks.' });
  const out = CC.annotatedPgn(M);
  assert.match(
    out,
    /^\[Event "\?"\]\n\[Site "\?"\]\n\[Date "\?\?\?\?\.\?\?\.\?\?"\]\n\[Round "\?"\]\n\[White "A"\]\n\[Black "B"\]\n\[Result "\*"\]/,
  );
  const moves = out.split('\n\n')[1].replace(/\n/g, ' ');
  assert.ok(out.split('\n').every((l) => l.length <= 80));
  assert.match(moves, /^\{A \(short\) game\.\} 1\. e4 \{\[%eval 0\.30\] \[%clk 0:05:00\]\} 1\.\.\. e5/);
  assert.match(moves, /Ke7\?\? \{\[%eval 5\.00\] The king walks\.\} \(2\.\.\. Nc6 3\. Bc4\) \* $/);
  const back = CC.buildGame({ pgn: out });
  assert.deepEqual(
    back.plies.map((p) => p.san + (p.mark || '')),
    ['e4', 'e5', 'Qh5', 'Ke7??'],
  );
  assert.equal(back.plies[3].cp, 500);
  assert.equal(back.plies[0].clk, 300);
});

test('annotatedPgn keeps the source PGN variations and other NAGs, and clocks in tenths', () => {
  const M = CC.buildGame({
    pgn: '1. a3? (1. e4 e5 (1... c5 {Sicilian}) 2. Nf3; a line comment\n) e5 2. h3 $14 $10 (2. Nf3) Nc6 { [%clk 0:00:05.3] } *',
  });
  const out = CC.annotatedPgn(M);
  assert.match(out, /\[Date "\?\?\?\?\.\?\?\.\?\?"\]\n\[Round "\?"\]\n\[White "\?"\]\n\[Black "\?"\]/);
  const moves = out.split('\n\n')[1].replace(/\n/g, ' ');
  assert.equal(
    moves,
    '1. a3? (1. e4 e5 (1... c5 {Sicilian}) 2. Nf3 {a line comment}) 1... e5 2. h3 $14 $10 (2. Nf3) 2... Nc6 {[%clk 0:00:05.3]} * ',
  );
  const back = CC.buildGame({ pgn: out });
  assert.deepEqual(back.plies[2].nags, [14, 10]);
  assert.equal(back.plies[0].pgnVars.length, 1);
  assert.equal(back.plies[3].clk, 5.3);
});

// the better line follows Game › Evaluations from, as the Analysis panel does: the analysis's in place of the PGN's first
// variation on that move (never two better lines), the PGN's other variations kept as written
test("annotatedPgn writes the better line of the evaluations shown and keeps the PGN's other variations", () => {
  const pgn =
    '[White "A"]\n[Black "B"]\n[Result "*"]\n\n1. e4?! { [%eval 0.1] } (1. d4 {the classical move} d5) (1. c4 {English}) e5 { [%eval 0.2] } (1... c5 {Sicilian}) *';
  const A = analysis({ name: 'Stockfish 19' });
  A.moves[0] = {
    ...A.moves[0],
    classification: 'inaccuracy',
    eval_loss: 60,
    best_move_uci: 'd2d4',
    best_line: ['d4', 'Nf6', 'c4'],
  };
  const moves = (M) => CC.annotatedPgn(M).split('\n\n')[1].replace(/\n/g, ' ');
  const fromA = CC.buildGame({ pgn, analysis: A });
  assert.equal(fromA.evalSource, 'analysis');
  assert.match(
    moves(fromA),
    /1\. e4\?! \{\[%eval 0\.30\]\} \(1\. d4 Nf6 2\. c4\) \(1\. c4 \{English\}\) 1\.\.\. e5 \{\[%eval 0\.25\]\} \(1\.\.\. c5 \{Sicilian\}\)/,
  );
  assert.doesNotMatch(moves(fromA), /classical/);
  const fromPgn = CC.buildGame({ pgn, analysis: A, evalSource: 'pgn' });
  assert.equal(fromPgn.evalSource, 'pgn');
  assert.match(
    moves(fromPgn),
    /1\. e4\?! \{\[%eval 0\.10\]\} \(1\. d4 \{the classical move\} d5\) \(1\. c4 \{English\}\) 1\.\.\. e5 \{\[%eval 0\.20\]\} \(1\.\.\. c5 \{Sicilian\}\)/,
  );
  // an analysis without a better line on a move leaves its variations alone
  const plain = CC.buildGame({ pgn, analysis: analysis({ name: 'Stockfish 19' }) });
  assert.match(moves(plain), /\(1\. d4 \{the classical move\} d5\) \(1\. c4 \{English\}\)/);
  assert.doesNotMatch(moves(fromPgn), /Nf6/);
});

// a notes file's note sits beside the PGN's own comment (the PGN's first), never in its place; the same words once
test("annotatedPgn keeps the PGN's own comments beside a notes file's", () => {
  const M = CC.buildGame({
    pgn: '{PGN intro} 1. e4 {pgn 1} e5 {same} 2. Nf3 {pgn 3} *',
    notes: '[INTRO]\nNotes intro\n[1]\nnotes 1\n[2]\nsame\n[CONCLUSION]\nNotes end',
  });
  const moves = CC.annotatedPgn(M).split('\n\n')[1].replace(/\n/g, ' ');
  assert.equal(moves, '{PGN intro Notes intro} 1. e4 {pgn 1 notes 1} 1... e5 {same} 2. Nf3 {pgn 3} {Notes end} * ');
});

test("notesText writes a game's notes as a notes file that reads back the same", () => {
  const notes = '[INTRO]\nNotes intro\n[1]\nnotes 1\n[3]\nnotes {3}\n[CONCLUSION]\nNotes end';
  const M = CC.buildGame({ pgn: '{PGN intro} 1. e4 {pgn 1} e5 2. Nf3 *', notes });
  const out = CC.notesText(M);
  assert.equal(out, '[INTRO] Notes intro\n\n[1] notes 1\n\n[3] notes {3}\n\n[CONCLUSION] Notes end\n');
  assert.equal(CC.classifyFile('a_notes.txt', out), 'notes');
  assert.deepEqual(
    CC.buildGame({ pgn: '1. e4 e5 2. Nf3 *', notes: out }).plies.map((p) => p.comment),
    ['notes 1', '', 'notes {3}'],
  );
  assert.equal(CC.notesText(CC.buildGame({ pgn: '1. e4 {pgn 1} *' })), '');
});

// the engine's line goes on every move the analysis didn't rate best (an unmarked small loss too), never on one it rated
// best (an equally good move: the line would only stand beside it), as the Analysis panel shows its line; the marks follow
// the SAN as ?!, ?, ??, !, !!, !?
test("annotatedPgn writes the analysis's line on every move not rated best, and the marks after the moves", () => {
  const A = analysis({ name: 'Stockfish 19' });
  A.moves[0] = { ...A.moves[0], classification: 'best', best_move_uci: 'd2d4', best_line: ['d4', 'd5'] };
  A.moves[1] = {
    ...A.moves[1],
    classification: 'good',
    eval_loss: 15,
    best_move_uci: 'c7c5',
    best_line: ['c5', 'Nf3'],
  };
  const M = CC.buildGame({ pgn: '[White "A"]\n[Black "B"]\n[Result "*"]\n\n1. e4 e5!? *', analysis: A });
  const moves = CC.annotatedPgn(M).split('\n\n')[1].replace(/\n/g, ' ');
  assert.equal(moves, '1. e4 {[%eval 0.30]} 1... e5!? {[%eval 0.25]} (1... c5 2. Nf3) * ');
  assert.equal(CC.buildGame({ pgn: CC.annotatedPgn(M) }).plies[1].mark, '!?');
});

// Go deeper's search of the position after ply i: its eval for ply i, and its line on ply i + 1 in place of the analysis's
// (the line the annotated PGN writes there), none where its first move is the move played; marks and ratings stay
test("withSearches puts a deeper search's eval on its move and its line on the next", () => {
  const A = {
    white: 'A',
    black: 'B',
    engine: { name: 'Stockfish 19' },
    moves: [
      {
        ply: 1,
        move_san: 'e4',
        move_uci: 'e2e4',
        eval_before: 20,
        eval_after: 30,
        classification: 'best',
        eval_loss: 0,
        best_move_uci: 'e2e4',
        best_line: ['e4'],
      },
      {
        ply: 2,
        move_san: 'e5',
        move_uci: 'e7e5',
        eval_before: 30,
        eval_after: 60,
        classification: 'inaccuracy',
        eval_loss: 30,
        best_move_uci: 'c7c5',
        best_line: ['c5', 'Nf3'],
      },
      {
        ply: 3,
        move_san: 'Nf3',
        move_uci: 'g1f3',
        eval_before: 60,
        eval_after: 50,
        classification: 'inaccuracy',
        eval_loss: 40,
        best_move_uci: 'f1c4',
        best_line: ['Bc4'],
      },
    ],
  };
  const M = CC.buildGame({ pgn: '[White "A"]\n[Black "B"]\n[Result "*"]\n\n1. e4 e5 2. Nf3 *', analysis: A });
  const moves = (G) => CC.annotatedPgn(G).split('\n\n')[1].replace(/\n/g, ' ');
  assert.equal(
    moves(M),
    '1. e4 {[%eval 0.30]} 1... e5?! {[%eval 0.60]} (1... c5 2. Nf3) 2. Nf3?! {[%eval 0.50]} (2. Bc4) * ',
  );
  // after 1. e4 the deeper search prefers 1... e6 (its line on 1... e5); after 1... e5 it agrees with 2. Nf3 (no line)
  const at = { 0: { cp: 25, pv: ['e7e6', 'd2d4', 'd7d5'] }, 1: { cp: CC.mateCp(-3), pv: ['g1f3', 'b8c6'] } };
  const G = CC.withSearches(M, (i) => at[i] || null);
  assert.equal(moves(G), '1. e4 {[%eval 0.25]} 1... e5?! {[%eval #-3]} (1... e6 2. d4 d5) 2. Nf3?! {[%eval 0.50]} * ');
  assert.equal(G.plies[1].cls, 'inaccuracy');
  assert.equal(
    CC.withSearches(M, () => null),
    M,
  );
  // a line that doesn't play from the position is cut where it stops, and an empty one leaves the analysis's
  assert.deepEqual(CC.withSearches(M, (i) => (i === 0 ? { cp: 25, pv: ['e7e6', 'e1e8'] } : null)).plies[1].best, {
    uci: 'e7e6',
    line: ['e6'],
  });
  assert.deepEqual(CC.withSearches(M, (i) => (i === 0 ? { cp: 25, pv: [] } : null)).plies[1].best, M.plies[1].best);
});

// a note that starts like a key ([RESULT], [12]) stays that move's note: the key and its text share a line
test('notesText reads back a note that starts like a notes key', () => {
  const M = CC.buildGame({ pgn: '1. e4 e5 *', notes: '[1]\nfirst\n[2]\nsecond' });
  const odd = {
    ...M,
    plies: M.plies.map((p, i) => ({ ...p, says: { ...p.says, notes: ['[12] was the plan', '[RESULT] matters'][i] } })),
  };
  const back = CC.buildGame({ pgn: '1. e4 e5 *', notes: CC.notesText(odd) });
  assert.deepEqual(
    back.plies.map((p) => p.comment),
    ['[12] was the plan', '[RESULT] matters'],
  );
  assert.equal(back.conclusion, '');
});

// the annotated PGN and the notes file, imported together, give back the same annotated PGN: the notes written into the
// PGN's comments (beside its own words, and the conclusion after the last move) aren't counted twice
test('an annotated PGN imported with its notes file exports the same annotated PGN', () => {
  const M = CC.buildGame({
    pgn: '{PGN intro} 1. e4 {pgn 1} e5 {same} 2. Nf3 *',
    notes: '[INTRO]\nNotes intro\n[1]\nnotes {1}\n[2]\nsame\n[3]\nnotes 3\n[CONCLUSION]\nNotes end',
  });
  const pgn = CC.annotatedPgn(M),
    notes = CC.notesText(M);
  const back = CC.buildGame({ pgn, notes });
  assert.equal(CC.annotatedPgn(back), pgn);
  assert.equal(CC.notesText(back), notes);
  assert.equal(back.plies[0].says.pgn, 'pgn 1');
  assert.equal(back.says.pgn.intro, 'PGN intro');
  // a PGN whose comment only happens to match a note keeps it (the same words once in the export, as before)
  assert.equal(CC.buildGame({ pgn: '1. e4 {same} *', notes: '[1]\nsame' }).plies[0].says.pgn, 'same');
});

test('annotatedPgn raw writes the tags and bare moves: no comments, NAGs, evals, clocks or variations', () => {
  const pgn =
    '[White "A"]\n[Black "B"]\n[Result "*"]\n\n1. e4 { [%eval 0.3] [%clk 0:05:00] } e5 { [%eval 0.25] } 2. Qh5 $10 { A queen. } Ke7?? ( 2... Nc6 3. Bc4 ) *';
  const M = CC.buildGame({ pgn, notes: '[INTRO]\nA game.\n[4]\nThe king walks.' });
  const out = CC.annotatedPgn(M, { raw: true });
  assert.match(out, /\[White "A"\]\n\[Black "B"\]\n\[Result "\*"\]/);
  assert.equal(out.split('\n\n')[1], '1. e4 e5 2. Qh5 Ke7 *\n');
  assert.deepEqual(
    CC.buildGame({ pgn: out }).plies.map((p) => p.san),
    ['e4', 'e5', 'Qh5', 'Ke7'],
  );
});

test('annotatedPgn never starts a line with %, which would make it an escape line', () => {
  const word = 'x'.repeat(70);
  const M = CC.buildGame({ pgn: '1. e4 e5 *', notes: `[1]\n${word} % up` });
  const out = CC.annotatedPgn(M);
  assert.ok(
    out.split('\n').every((l) => l[0] !== '%'),
    out,
  );
  assert.match(out.replace(/\n/g, ' '), /x % up\}/);
});

// a { inside a comment leaves a stray } in the movetext; it used to stall the parser for good
test('a stray } in the movetext is skipped', () => {
  const M = CC.buildGame({ pgn: '1. e4 e5 {see {this}} 2. Nf3 } Nc6 *' });
  assert.deepEqual(
    M.plies.map((p) => p.san),
    ['e4', 'e5', 'Nf3', 'Nc6'],
  );
});

test('parseFen reads a full FEN and its move number', () => {
  const f = CC.parseFen('r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 2 3');
  assert.equal(f.pos.turn, 'w');
  assert.equal(f.pos.castle, 'KQkq');
  assert.equal(f.ply0, 4);
  assert.equal(CC.parseFen('4k3/8/8/8/8/8/8/4K3 b - - 0 40').ply0, 79);
  assert.equal(CC.parseFen('4k3/8/8/8/8/8/8/4K3 w').fen, '4k3/8/8/8/8/8/8/4K3 w - - 0 1'); // missing fields default
});
test('parseFen rejects what is not a legal position', () => {
  for (const [fen, msg] of [
    ['8/8/8/8/8/8/8/4K3 w - - 0 1', /king/i], // no black king
    ['4k2R/8/8/8/8/8/8/4K3 w - - 0 1', /Black is in check, but it's White's turn/], // Black, not to move, is in check
    ['4k3/8/8/8/8/8/8/4K2R w QK - 0 1', /castling/i], // rights in any order, but still checked against the pieces
    ['P3k3/8/8/8/8/8/8/4K3 w - - 0 1', /pawn/i], // a pawn on the back rank
    ['4k3/8/8/8/8/8/8/4K3 w KQ - 0 1', /castling/i], // rights without the rooks
    ['4k3/8/8/8/8/8/8/4K3 w - e3 0 1', /en passant/i], // no pawn behind e3
    ['not a fen', /FEN/],
  ])
    assert.throws(() => CC.parseFen(fen), msg, fen);
  assert.doesNotThrow(() => CC.parseFen('4k3/8/8/8/8/8/8/R3K2r w Q - 0 1')); // White to move in check is legal
  assert.deepEqual(CC.parseFen('4k3/8/8/8/8/8/8/1R2K1R1 w BG - 0 1').pos.rooks, {
    K: CC.sqIndex('g1'),
    Q: CC.sqIndex('b1'),
  }); // Shredder-FEN rights by file: Chess960
});
test('parseFen takes castling rights in any order, as Edit position does, and writes them in KQkq order', () => {
  const fen = 'r3k2r/8/8/8/8/8/8/R3K2R w QKqk - 0 1';
  assert.equal(CC.parseFen(fen).fen, 'r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1');
  assert.equal(CC.parseFen(fen).pos.castle, 'KQkq');
  assert.equal(window.EditCore.fromFen(fen).setup.castle, 'KQkq');
});
test('readFen keeps what the pieces allow and says what it dropped', () => {
  const r = CC.readFen('r3k3/8/8/8/8/8/8/4K2R w KQkq e3 0 1');
  assert.equal(r.setup.castle, 'Kq');
  assert.equal(r.setup.ep, -1);
  assert.deepEqual(r.dropped, { castle: 'Qk', ep: true });
  assert.deepEqual(CC.readFen(CC.START_FEN).dropped, { castle: '', ep: false });
  assert.equal(
    CC.setupFen(CC.readFen('4k3/8/8/3pP3/8/8/8/4K3 w - d6 3 20').setup),
    '4k3/8/8/3pP3/8/8/8/4K3 w - d6 3 20',
  );
  assert.match(CC.readFen('rnbqkbnr/pppppppp').error, /isn't a FEN/);
});
test('a FEN start with Black to move numbers and sides its plies', () => {
  const M = CC.buildGame({
    pgn: '[SetUp "1"]\n[FEN "r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R b KQkq - 3 3"]\n\n3... Nf6 4. Nc3 { [%clk 0:04:50] } Bc5 *',
  });
  assert.equal(M.ply0, 5);
  assert.deepEqual(
    M.plies.map((p) => p.side),
    ['b', 'w', 'b'],
  );
  assert.deepEqual(
    M.plies.map((p, i) => CC.moveNo(M.ply0 + i)),
    ['3…', '4.', '4…'],
  );
  assert.match(
    CC.annotatedPgn(M),
    /\[SetUp "1"\][\s\S]*\[FEN "r1bqkbnr\/pppp1ppp\/2n5\/4p3\/4P3\/5N2\/PPPP1PPP\/RNBQKB1R b KQkq - 3 3"\][\s\S]*3\.\.\.\s?Nf6 4\.\s?Nc3/,
  );
});
test('a standard game is unchanged', () => {
  const M = CC.buildGame({ pgn: '1. e4 e5 2. Nf3 *' });
  assert.equal(M.ply0, 0);
  assert.equal(M.start.fen, CC.START_FEN);
  assert.doesNotMatch(CC.annotatedPgn(M), /\[FEN /);
});
test('an analysis file for another start does not attach', () => {
  const pgn = '[FEN "4k3/8/8/8/8/8/4P3/4K3 w - - 0 1"]\n\n1. e4 *';
  const other = JSON.stringify({
    start_fen: '4k3/8/8/8/8/8/3P4/4K3 w - - 0 1',
    moves: [{ move_san: 'e4', move_uci: 'e2e4' }],
  });
  assert.throws(() => CC.buildGame({ pgn, analysis: other }), /doesn't match/);
  const wrongSide = JSON.stringify({ moves: [{ move_san: 'e4', move_uci: 'e2e4', is_white_move: false }] });
  assert.throws(() => CC.buildGame({ pgn, analysis: wrongSide }), /doesn't match/);
});
test('a Python-style analysis file (no start_fen) attaches to its FEN PGN', () => {
  const A = JSON.stringify({ moves: [{ ply: 79, move_san: 'e4', move_uci: 'e2e4', is_white_move: true }] });
  assert.equal(
    CC.buildGame({ pgn: '[FEN "4k3/8/8/8/8/8/4P3/4K3 w - - 0 40"]\n\n40. e4 *', analysis: A }).hasAnalysis,
    true,
  );
});
test('a FEN game does not invent a +0.20 position before its first move', () => {
  const M = CC.buildGame({ pgn: '[FEN "4k3/8/8/8/8/8/8/3QK3 b - - 0 40"]\n\n40... Kf7 {[%eval 9.10]} *' });
  assert.ok(!M.plies[0].mark);
  assert.equal(M.evalStart, 910);
  assert.equal(M.evalStartKnown, false);
});
test("plan does not pick a FEN game's first ply as its biggest swing", () => {
  const mv = ['Kf7', 'Qd2', 'Ke8', 'Qd3', 'Kf7', 'Qd4', 'Ke8', 'Qd5'];
  const text = mv.map((m, i) => (i % 2 ? '' : 40 + i / 2 + '... ') + m + ' {[%eval 9.10]}').join(' ');
  const M = CC.buildGame({ pgn: '[FEN "4k3/8/8/8/8/8/8/3QK3 b - - 0 40"]\n\n' + text + ' *' });
  const crit = CC.plan(M).find((r) => r[0] === 'Critical');
  assert.ok(crit[1] > 0);
});
test('a standard game still rates its first move against +0.20', () => {
  const M = CC.buildGame({ pgn: '[Result "*"]\n\n1. e4 {[%eval -3.50]} *' });
  assert.equal(M.evalStart, 20);
  assert.equal(M.evalStartKnown, true);
  assert.equal(M.plies[0].mark, '??');
});
test('evalTicks are absolute move numbers, and unchanged for a standard game', () => {
  assert.deepEqual(
    CC.evalTicks(0, 45).map((t) => [t.m, t.at]),
    [
      [10, 18],
      [20, 38],
    ],
  );
  assert.deepEqual(
    CC.evalTicks(0, 130).map((t) => t.m),
    [20, 40, 60],
  );
  // first move is move 30 (ply0 58): the 40 line is at ply 78 - 58 = 20
  assert.deepEqual(
    CC.evalTicks(58, 45).map((t) => [t.m, t.at]),
    [
      [30, 0],
      [40, 20],
      [50, 40],
    ],
  );
  assert.deepEqual(
    CC.evalTicks(59, 45).map((t) => [t.m, t.at]),
    [
      [40, 19],
      [50, 39],
    ],
  );
});
test('an analysis file with the same start_fen attaches', () => {
  const fen = '4k3/8/8/8/8/8/4P3/4K3 w - - 0 1';
  const A = JSON.stringify({ start_fen: fen, moves: [{ move_san: 'e4', move_uci: 'e2e4' }] });
  assert.equal(CC.buildGame({ pgn: `[FEN "${fen}"]\n\n1. e4 *`, analysis: A }).hasAnalysis, true);
});

test('withCommentary shows only the sources left on, notes file first, then the PGN', () => {
  const M = CC.buildGame({
    pgn: '{PGN intro} 1. e4 {pgn 1} e5 {pgn 2} 2. Nf3 {pgn 3} *',
    notes: '[1]\nnotes 1\n[3]\nnotes 3\n[CONCLUSION]\nNotes end',
  });
  assert.deepEqual(CC.commentarySources(M), ['notes', 'pgn']);
  assert.deepEqual(
    M.plies.map((p) => p.comment),
    ['notes 1', 'pgn 2', 'notes 3'],
  );
  assert.equal(CC.withCommentary(M, {}), M);
  const pgnOnly = CC.withCommentary(M, { notes: false });
  assert.deepEqual(
    pgnOnly.plies.map((p) => p.comment),
    ['pgn 1', 'pgn 2', 'pgn 3'],
  );
  assert.equal(pgnOnly.intro, 'PGN intro');
  assert.equal(pgnOnly.conclusion, '');
  const notesOnly = CC.withCommentary(M, { pgn: false });
  assert.deepEqual(
    notesOnly.plies.map((p) => p.comment),
    ['notes 1', '', 'notes 3'],
  );
  assert.equal(notesOnly.conclusion, 'Notes end');
  assert.deepEqual(CC.commentarySources(CC.buildGame({ pgn: '1. e4 e5 *' })), []);
});

test('fenAfter gives the six-field FEN: castling, en passant square, half-move clock and move number', () => {
  const play = (fen, sans) => {
    let pos = CC.parseFen(fen).pos;
    for (const san of sans) pos = CC.applySan(pos, san).pos;
    return CC.fenAfter(fen, sans, pos);
  };
  assert.equal(play(CC.START_FEN, []), CC.START_FEN);
  assert.equal(play(CC.START_FEN, ['e4']), 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq e3 0 1');
  assert.equal(
    play(CC.START_FEN, ['e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Nf6', 'O-O']),
    'r1bqkb1r/pppp1ppp/2n2n2/4p3/2B1P3/5N2/PPPP1PPP/RNBQ1RK1 b kq - 5 4',
  );
  // counting on from a set-up position's clock and move number, Black to move first
  assert.equal(play('4k3/8/8/8/8/8/8/R3K3 b Q - 7 30', ['Kd7', 'Ra7+']), '8/R2k4/8/8/8/8/8/4K3 b - - 9 31');
});

// the Analysis panel's best line is the engine's from the position after the move, as Lichess shows it; the line the
// engine preferred to a move not rated best stays the move's own
test('each move gets the line from the position after it: the next best line, or the last move pv_line', () => {
  const A = analysis({ name: 'Stockfish 19' });
  A.moves[0] = {
    ...A.moves[0],
    classification: 'mistake',
    eval_loss: 80,
    best_move_uci: 'd2d4',
    best_line: ['d4', 'd5', 'c4'],
  };
  A.moves[1] = { ...A.moves[1], best_line: ['e5', 'Nf3'], pv_line: ['Nf3', 'Nc6'] };
  const M = CC.buildGame({ pgn: PGN, analysis: A });
  assert.deepEqual(M.plies[0].best.line, ['d4', 'd5', 'c4']);
  assert.deepEqual(M.plies[0].next, ['e5', 'Nf3']);
  assert.deepEqual(M.plies[1].next, ['Nf3', 'Nc6']);
  assert.equal(M.plies[1].best, undefined);
});

test('fmtLen floors to whole seconds, so a length never reads 1:60', () => {
  assert.equal(CC.fmtLen(119.6), '1:59');
  assert.equal(CC.fmtLen(59.99), '0:59');
  assert.equal(CC.fmtLen(60), '1:00');
  assert.equal(CC.fmtLen(0), '0:00');
  assert.equal(CC.fmtLen(-3), '0:00');
  assert.equal(CC.fmtLen(605.2), '10:05');
});

test('settledAt: a move settles before the next starts, the start before the first move, the last before the end card', () => {
  const fx = (f) => require('fs').readFileSync(require('path').join(__dirname, 'fixtures', f), 'utf8');
  const M = CC.buildGame({ pgn: fx('byrne-fischer.pgn'), analysis: fx('byrne-fischer_analysis.json') });
  const TM = CC.timing(M, { secondsPerMove: 1.6, keyHold: 1.5 });
  const CUES = CC.cues(TM.scenes),
    S = CC.schedule(M, CUES, TM.d),
    N = S.N;
  const at = (i) => CC.settledAt(S, CUES, i);
  assert.ok(at(-1) > 0 && at(-1) < S.tp[0], 'the starting position: after the title card, before the first move');
  for (let i = 0; i + 1 < N; i++)
    assert.ok(at(i) > S.tp[i] + S.md[i] && at(i) < S.tp[i + 1], `ply ${i} has settled before ply ${i + 1}`);
  assert.ok(
    at(N - 1) > S.tp[N - 1] + S.md[N - 1] && at(N - 1) < CUES.Outro,
    'the last move: settled, before the end card',
  );
  // a last move whose hold runs into the end card is capped just before it
  const tight = { ...S, md: S.md.map((x, i) => (i === N - 1 ? CUES.Outro - S.tp[N - 1] : x)) };
  assert.equal(CC.settledAt(tight, CUES, N - 1), CUES.Outro - 0.1);
  // the export's clip ends where a jump to its last move lands
  assert.equal(CC.clipRange(M, TM)(3, 7).end, at(7));
  assert.equal(CC.clipRange(M, TM)(0, N - 1).end, at(N - 1));
});

test('fullFen: rights only where king and rook are home, the en passant square any or only where it can be taken', () => {
  const pos = { ...CC.posFromFen('4k3/8/8/3pP3/8/8/8/4K2R w'), castle: 'KQ', ep: CC.sqIndex('d6') };
  assert.equal(CC.fullFen(pos), '4k3/8/8/3pP3/8/8/8/4K2R w K d6');
  assert.equal(CC.fullFen(pos, { ep: 'legal', counters: [0, 30] }), '4k3/8/8/3pP3/8/8/8/4K2R w K d6 0 30');
  // no white pawn beside d5: the square stays out of a key
  const none = { ...CC.posFromFen('4k3/8/8/3p4/8/8/8/4K2R w'), castle: 'K', ep: CC.sqIndex('d6') };
  assert.equal(CC.fullFen(none, { ep: 'legal' }), '4k3/8/8/3p4/8/8/8/4K2R w K -');
  assert.equal(CC.epCapturable(none), false);
  // a pawn beside it, pinned to its king along the e-file: taking would leave the file, so not legal either
  const pinned = { ...CC.posFromFen('4r1k1/8/8/3pP3/8/8/8/4K3 w'), castle: '', ep: CC.sqIndex('d6') };
  assert.equal(CC.epCapturable(pinned), false);
  assert.equal(CC.epCapturable(pos), true);
});
test('square names, and castling rights lost from the homes', () => {
  assert.equal(CC.sqName(0), 'a8');
  assert.equal(CC.sqName(63), 'h1');
  assert.equal(CC.sqName(CC.sqIndex('e4')), 'e4');
  let pos = CC.posFromFen(CC.START_FEN);
  for (const u of ['h2h4', 'a7a5', 'h1h3', 'a8a6']) pos = CC.applyUci(pos, u).pos;
  assert.equal(pos.castle, 'Qk');
  for (const u of ['e2e3', 'e7e6', 'e1e2']) pos = CC.applyUci(pos, u).pos;
  assert.equal(pos.castle, 'k');
});

// ---------- engine lines read from an analysis file ----------
test("buildGame reads engine_lines: the next position's lines, and the other lines of a move not rated best", () => {
  const C = window.ChessCore;
  const mv = (o) => ({
    is_white_move: true,
    eval_before: 0,
    eval_after: 0,
    eval_loss: 0,
    classification: 'best',
    best_line: [],
    pv_line: [],
    ...o,
  });
  const A = {
    white: 'W',
    black: 'B',
    moves: [
      mv({
        move_san: 'e4',
        move_uci: 'e2e4',
        best_move_uci: 'd2d4',
        best_move_san: 'd4',
        classification: 'inaccuracy',
        eval_loss: 30,
        best_line: ['d4', 'd5'],
        engine_lines: [
          { move: 'd4', eval: 30, depth: 20, line: ['d4', 'd5'] },
          { move: 'e4', eval: 20, depth: 19, line: ['e4', 'e5'] },
          { move: 'c4', eval: 15, depth: 18, line: ['c4', 'e5', 'Nc3'] },
        ],
      }),
      mv({
        move_san: 'e5',
        move_uci: 'e7e5',
        is_white_move: false,
        best_move_uci: 'e7e5',
        best_line: ['e5', 'Nf3'],
        engine_lines: [
          { move: 'e5', eval: 20, depth: 20, line: ['e5', 'Nf3'] },
          { move: 'c5', eval: 25, depth: 19, line: ['c5'] },
        ],
      }),
    ],
  };
  const M = C.buildGame({ pgn: '1. e4 e5 *', analysis: A });
  assert.deepEqual(M.plies[0].best.more, [['c4', 'e5', 'Nc3']]);
  assert.deepEqual(
    M.plies[0].nextLines.map((l) => [l.k, l.cp, l.depth, l.pv]),
    [
      [1, 20, 20, ['e7e5', 'g1f3']],
      [2, 25, 19, ['c7c5']],
    ],
  );
  assert.equal(M.plies[1].nextLines, undefined);
  const pgn = C.annotatedPgn(M);
  assert.match(pgn, /\(1\. d4 d5\) \(1\. c4 e5 2\. Nc3\)/);
});

test('buildGame reads a file without engine_lines as before', () => {
  const C = window.ChessCore;
  const A = {
    white: 'W',
    black: 'B',
    moves: [
      {
        move_san: 'e4',
        move_uci: 'e2e4',
        is_white_move: true,
        eval_before: 0,
        eval_after: 0,
        eval_loss: 0,
        classification: 'best',
        best_line: [],
        pv_line: [],
      },
    ],
  };
  const M = C.buildGame({ pgn: '1. e4 *', analysis: A });
  assert.equal(M.plies[0].nextLines, undefined);
});

test("buildGame reads chess_game_analyzer.py's engine_lines (3 lines)", () => {
  const { fixture } = require('./load.cjs');
  const M = CC.buildGame({
    pgn: require('fs').readFileSync(require('path').join(__dirname, 'fixtures', 'lines.pgn'), 'utf8'),
    analysis: fixture('lines_analysis.json'),
  });
  // after 1. e4: the lines of the position after it are move 2's engine_lines
  const ls = M.plies[0].nextLines;
  assert.equal(ls.length, 3);
  assert.deepEqual(
    ls.map((l) => l.k),
    [1, 2, 3],
  );
  assert.ok(ls.every((l) => l.depth > 0 && l.pv.length > 1 && typeof l.cp === 'number'));
  assert.equal(M.plies[5].nextLines, undefined); // after the last move: pv_line alone
});

test('links cuts web addresses out of a header line', () => {
  assert.deepEqual(CC.links('https://lichess.org/abc123 · 12 Nov 2026'), [
    { text: 'https://lichess.org/abc123', url: 'https://lichess.org/abc123' },
    { text: ' · 12 Nov 2026' },
  ]);
  assert.deepEqual(CC.links('See (https://example.com/a_(b)).'), [
    { text: 'See (' },
    { text: 'https://example.com/a_(b)', url: 'https://example.com/a_(b)' },
    { text: ').' },
  ]);
  assert.deepEqual(CC.links('Bengaluru, India'), [{ text: 'Bengaluru, India' }]);
  assert.deepEqual(CC.links('javascript:alert(1) ftp://x https://'), [
    { text: 'javascript:alert(1) ftp://x https://' },
  ]);
  assert.deepEqual(CC.links(''), []);
});

// one decoder of a stored eval: a tablebase win with no distance to mate is stored as a mate in 1 (±9990) and is won, not M1
test('decodeEval tells a mate from a tablebase win with no distance to mate', () => {
  assert.deepEqual(CC.decodeEval(35), { cp: 35 });
  assert.deepEqual(CC.decodeEval(CC.mateCp(3)), { mate: 3 });
  assert.deepEqual(CC.decodeEval(CC.mateCp(-2)), { mate: -2 });
  assert.deepEqual(CC.decodeEval(CC.MATE_CP), { mate: 1 }); // a checkmate's score
  assert.deepEqual(CC.decodeEval(CC.mateCp(1), { category: 'win', dtz: 12, dtm: null }), {
    cp: CC.mateCp(1),
    won: 'w',
  });
  assert.deepEqual(CC.decodeEval(CC.mateCp(-1), { category: 'win', dtz: 12, dtm: 0 }), { cp: CC.mateCp(-1), won: 'b' });
  assert.deepEqual(CC.decodeEval(CC.mateCp(4), { category: 'win', dtz: 7, dtm: 7 }), { mate: 4 }); // with a distance: a mate
  // a Go deeper search that came from the tablebase keeps the win in the game
  const M = CC.buildGame({ pgn: '1. e4 e5 *' });
  const W = CC.withSearches(M, (i) => (i === 1 ? { cp: CC.mateCp(-1), tb: { category: 'win', dtm: null } } : null));
  assert.equal(W.plies[1].won, 'b');
  assert.equal(W.plies[1].mate, null);
});

// buildGame's parts: the position after each ply is the whole position, as the game left it
test('a ply carries the whole position after it', () => {
  const M = CC.buildGame({ pgn: '1. e4 Nf6 2. e5 d5 3. Ke2 *' });
  assert.equal(M.plies[3].pos.ep, CC.sqIndex('d6'));
  assert.equal(M.plies[4].pos.castle, 'kq');
  assert.equal(M.plies[4].pos.turn, 'b');
  assert.equal(CC.fullFen(M.plies[4].pos), 'rnbqkb1r/ppp1pppp/5n2/3pP3/8/8/PPPPKPPP/RNBQ1BNR b kq -');
});

// ---------- Chess960 ----------
const back = (fen) => fen.split(' ')[0].split('/');
const pos960 = (fen) => CC.parseFen(fen).pos;
const at960 = (pos, s) => pos.b[CC.sqIndex(s)];
test('chess960Fen numbers positions as Scharnagl does', () => {
  assert.deepEqual([back(CC.chess960Fen(0))[0], back(CC.chess960Fen(0))[7]], ['bbqnnrkr', 'BBQNNRKR']);
  assert.equal(CC.chess960Fen(518), CC.START_FEN);
  assert.equal(back(CC.chess960Fen(959))[7], 'RKRNNQBB');
  const seen = new Set();
  for (let n = 0; n < 960; n++) {
    const f = CC.chess960Fen(n),
      r = back(f)[7];
    seen.add(r);
    assert.equal(back(f)[0], r.toLowerCase(), `${n}: black mirrors white`);
    assert.equal(f.split(' ').slice(1).join(' '), 'w KQkq - 0 1', `${n}`);
    const bs = [...r].map((c, i) => (c === 'B' ? i % 2 : -1)).filter((x) => x >= 0);
    assert.notEqual(bs[0], bs[1], `${n}: bishops on opposite colours`);
    const k = r.indexOf('K');
    assert.ok(r.indexOf('R') < k && r.lastIndexOf('R') > k, `${n}: king between the rooks`);
  }
  assert.equal(seen.size, 960);
});
test('chess960Random never gives 518', () => {
  for (const x of [518 / 960, 517.5 / 960, 518.5 / 960, 517 / 959, 518 / 959, 0, 0.999999]) {
    const n = CC.chess960Random(() => x);
    assert.notEqual(n, 518, String(x));
    assert.ok(Number.isInteger(n) && n >= 0 && n <= 959, `${x}: ${n}`);
  }
  assert.equal(
    CC.chess960Random(() => 0),
    0,
  );
  assert.equal(
    CC.chess960Random(() => 0.999999),
    959,
  );
});
test('chess960Number reads a start back', () => {
  for (const n of [0, 518, 959, 612]) assert.equal(CC.chess960Number(CC.chess960Fen(n)), n);
  assert.equal(CC.chess960Number('rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq e3 0 1'), null);
  assert.equal(CC.chess960Number('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBKQBNR w - - 0 1'), null, 'black not mirrored');
  assert.equal(
    typeof CC.chess960Number('rnbkqbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBKQBNR b - - 3 9'),
    'number',
    'placement only',
  );
  assert.equal(CC.chess960Number('4k3/8/8/8/8/8/8/4K3 w - - 0 1'), null);
});
test('readFen reads Shredder and X-FEN rights', () => {
  const x = CC.readFen(CC.chess960Fen(0)),
    s = CC.readFen(CC.chess960Fen(0).replace('KQkq', 'HFhf'));
  assert.deepEqual(x.setup, s.setup);
  assert.equal(x.setup.castle, 'KQkq');
  assert.deepEqual(x.setup.rooks, {
    K: CC.sqIndex('h1'),
    Q: CC.sqIndex('f1'),
    k: CC.sqIndex('h8'),
    q: CC.sqIndex('f8'),
  });
  assert.deepEqual(x.dropped, { castle: '', ep: false });
  assert.equal(CC.setupFen(s.setup), CC.chess960Fen(0));
  assert.equal(CC.fenIs960(CC.chess960Fen(0)), true);
  assert.equal(CC.is960(pos960(CC.chess960Fen(0))), true);
});
test('readFen: KQkq means the outermost rook', () => {
  const fen = '1r2k1rr/8/8/8/8/8/8/1R2K1RR w KQkq - 0 1';
  const r = CC.readFen(fen).setup;
  assert.equal(r.rooks.K, CC.sqIndex('h1'));
  assert.equal(r.rooks.Q, CC.sqIndex('b1'));
  const g = CC.readFen(fen.replace('KQkq', 'GQkq')).setup;
  assert.equal(g.rooks.K, CC.sqIndex('g1'));
  assert.equal(CC.setupFen(g), '1r2k1rr/8/8/8/8/8/8/1R2K1RR w GQkq - 0 1');
  assert.equal(CC.setupFen(r), fen);
  assert.equal(
    CC.fullFen(pos960(fen.replace('KQkq', 'GQkq')), { counters: [0, 1] }),
    '1r2k1rr/8/8/8/8/8/8/1R2K1RR w GQkq - 0 1',
  );
  assert.equal(CC.fullFen(pos960(fen), { counters: [0, 1] }), fen);
});
test('a standard FEN stays standard', () => {
  for (const f of [CC.START_FEN, 'r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1', CC.START_FEN.replace('KQkq', 'HAha')]) {
    const r = CC.readFen(f);
    assert.equal(r.setup.rooks, undefined, f);
    assert.equal(r.setup.castle, 'KQkq', f);
    assert.equal(CC.fenIs960(f), false);
  }
  const n = CC.readFen('5k2/8/8/8/8/8/8/5K1R w - - 0 1').setup;
  assert.equal(n.rooks, undefined);
  assert.equal(n.castle, '');
  assert.equal(CC.is960(CC.posFromFen(CC.START_FEN)), false);
  assert.deepEqual(CC.castleMoves(CC.posFromFen('r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1')), []);
});
test('960 castles land on c/d and g/f', () => {
  const cases = [
    ['r3k2r/8/8/8/8/8/8/RK6 w Qkq - 0 1', 'b1a1', 'O-O-O', { c1: 'K', d1: 'R', a1: null, b1: null }],
    ['r3k2r/8/8/8/8/8/8/6KR w Kkq - 0 1', 'g1h1', 'O-O', { g1: 'K', f1: 'R', h1: null }],
    ['r3k2r/8/8/8/8/8/8/5KR1 w Kkq - 0 1', 'f1g1', 'O-O', { g1: 'K', f1: 'R' }],
    ['r3k2r/8/8/8/8/8/8/3K3R w Kkq - 0 1', 'd1h1', 'O-O', { g1: 'K', f1: 'R', d1: null, h1: null }],
  ];
  for (const [fen, uci, san, want] of cases) {
    const pos = pos960(fen);
    assert.equal(CC.is960(pos), true, fen);
    const r = CC.applyUci(pos, uci);
    assert.ok(r, fen);
    assert.equal(r.san, san, fen);
    for (const [s, p] of Object.entries(want)) assert.equal(at960(r.pos, s), p, `${fen}: ${s}`);
    assert.equal(r.pos.castle, 'kq', fen);
    assert.equal(r.pos.rooks, pos.rooks, 'the same rooks object');
    const ms = CC.castleMoves(pos);
    assert.equal(ms.length, 1, fen);
    assert.equal(ms[0].step.uci, uci);
    assert.equal(ms[0].side, san === 'O-O' ? 'h' : 'a');
  }
  // a game from a Chess960 start
  const p0 = pos960('1r2k1r1/pppppppp/8/8/8/8/PPPPPPPP/1R2K1R1 w KQkq - 0 1');
  assert.deepEqual(
    CC.castleMoves(p0).map((m) => [m.side, m.step.uci, m.step.san]),
    [
      ['a', 'e1b1', 'O-O-O'],
      ['h', 'e1g1', 'O-O'],
    ],
  );
});
test('960 castling is refused through check, attacked squares or blockers', () => {
  for (const [fen, uci] of [
    ['4kr2/8/8/8/8/8/8/5KR1 w K - 0 1', 'f1g1'], // the king in check
    ['4kr2/8/8/8/8/8/8/3K3R w K - 0 1', 'd1h1'], // f1 crossed under attack
    ['4k1r1/8/8/8/8/8/8/3K3R w K - 0 1', 'd1h1'], // g1, the king's square, under attack
    ['4k3/8/8/8/8/8/8/RK1N4 w Q - 0 1', 'b1a1'], // a piece on the rook's square d1
    ['4k3/8/8/8/8/8/8/3K1B1R w K - 0 1', 'd1h1'], // a piece on the king's path
  ]) {
    const pos = pos960(fen);
    assert.equal(CC.applyUci(pos, uci), null, fen);
    assert.deepEqual(CC.castleMoves(pos), [], fen);
  }
  // no right, and a king move of two squares is never a castle
  assert.equal(CC.applyUci(pos960('4k3/8/8/8/8/8/8/3K3R w K - 0 1'), 'd1f1'), null);
  const lost = CC.applyUci(CC.applyUci(pos960('4k3/8/8/8/8/8/8/3K3R w K - 0 1'), 'h1h2').pos, 'e8e7').pos;
  assert.equal(lost.castle, '');
  assert.ok(lost.rooks, 'stays 960');
  assert.equal(
    CC.applyUci(CC.applyUci(CC.applyUci(lost, 'h2h1').pos, 'e7e8').pos, 'd1h1'),
    null,
    'the rook back home has no right',
  );
});
test('sanToMove reads O-O in a 960 position', () => {
  const M = CC.buildGame({ pgn: '[SetUp "1"]\n[FEN "r3k2r/8/8/8/8/8/8/RK6 w Qkq - 0 1"]\n\n1. O-O-O O-O 2. Kb1 *' });
  assert.deepEqual(
    M.plies.map((p) => [p.san, p.uci]),
    [
      ['O-O-O', 'b1a1'],
      ['O-O', 'e8h8'],
      ['Kb1', 'c1b1'],
    ],
  );
  assert.ok(M.plies[2].pos.rooks, 'the game stays 960');
  const z = CC.buildGame({ pgn: '[SetUp "1"]\n[FEN "4k3/8/8/8/8/8/8/RK6 w Q - 0 1"]\n\n1. 0-0-0 *' });
  assert.equal(z.plies[0].uci, 'b1a1');
  assert.throws(
    () => CC.buildGame({ pgn: '[SetUp "1"]\n[FEN "4k3/8/8/8/8/8/8/RK6 w Q - 0 1"]\n\n1. O-O *' }),
    /not a legal move/,
  );
});
test('castleTarget', () => {
  const p = pos960('4k3/8/8/8/8/8/8/5K1R w K - 0 1'),
    sq = CC.sqIndex;
  assert.deepEqual(CC.castleTarget(p, sq('f1'), sq('g1')), { side: 'h', ask: true });
  assert.deepEqual(CC.castleTarget(p, sq('f1'), sq('h1')), { side: 'h', ask: false });
  assert.equal(CC.castleTarget(p, sq('f1'), sq('e1')), null);
  assert.deepEqual(CC.castleTarget(pos960('4k3/8/8/8/8/8/8/3K3R w K - 0 1'), sq('d1'), sq('g1')), {
    side: 'h',
    ask: false,
  });
  assert.deepEqual(CC.castleTarget(pos960('4k3/8/8/8/8/8/8/5KR1 w K - 0 1'), sq('f1'), sq('g1')), {
    side: 'h',
    ask: false,
  });
  const g = pos960('4k3/8/8/8/8/8/8/6KR w K - 0 1');
  assert.deepEqual(CC.castleTarget(g, sq('g1'), sq('h1')), { side: 'h', ask: false });
  assert.equal(CC.castleTarget(g, sq('g1'), sq('g1')), null, 'no drop');
  assert.deepEqual(CC.castleTarget(pos960('4k3/8/8/8/8/8/8/RK6 w Q - 0 1'), sq('b1'), sq('c1')), {
    side: 'a',
    ask: true,
  });
  assert.equal(CC.castleTarget(pos960('4kr2/8/8/8/8/8/8/3K3R w K - 0 1'), sq('d1'), sq('g1')), null, 'not legal');
  assert.equal(CC.castleTarget(CC.posFromFen('r3k2r/8/8/8/8/8/8/R3K2R w KQkq'), sq('e1'), sq('g1')), null, 'standard');
});
test('a king step to g1 is still a king move', () => {
  const p = pos960('4k3/8/8/8/8/8/8/5K1R w K - 0 1'),
    s = CC.userMove(p, CC.sqIndex('f1'), CC.sqIndex('g1'));
  assert.equal(s.uci, 'f1g1');
  assert.equal(s.san, 'Kg1');
  assert.equal(at960(s.pos, 'h1'), 'R');
  assert.equal(at960(s.pos, 'g1'), 'K');
  assert.equal(s.pos.castle, '');
});
test('posFromFen keeps a 960 position 960', () => {
  const p = CC.posFromFen('4k3/8/8/8/8/8/8/5K1R w K - 0 1');
  assert.equal(CC.is960(p), true);
  assert.ok(CC.applyUci(p, 'f1h1'));
  assert.equal(CC.fullFen(p), '4k3/8/8/8/8/8/8/5K1R w K -');
});

// ---------- Chess960 games from a PGN ----------
const fs960 = require('node:fs'),
  path960 = require('node:path');
const PGN960 = fs960.readFileSync(path960.join(__dirname, 'fixtures', 'lichess-960.pgn'), 'utf8');
test('a Chess960 PGN builds: its number, castles as king takes rook', () => {
  const M = CC.buildGame({ pgn: PGN960 });
  assert.equal(M.chess960, 722);
  assert.equal(M.start.fen, CC.chess960Fen(722));
  assert.equal(CC.is960(M.start.pos), true);
  const castles = M.plies.filter((p) => /^O-O/.test(p.san));
  assert.deepEqual(
    castles.map((p) => [p.san, p.uci]),
    [
      ['O-O-O', 'c1b1'],
      ['O-O', 'c8h8'],
    ],
  );
  assert.equal(M.plies[2].pos.b[CC.sqIndex('c1')], 'K');
  assert.equal(M.plies[2].pos.b[CC.sqIndex('d1')], 'R');
  const last = M.plies[M.plies.length - 1].pos;
  assert.equal(last.b[CC.sqIndex('g8')], 'k');
  assert.equal(last.b[CC.sqIndex('f8')], 'r');
  assert.equal(CC.is960(last), true);
});
test('a Chess960 PGN with no FEN is number 518; an untagged one has no chess960', () => {
  assert.equal(CC.buildGame({ pgn: '[Variant "Chess960"]\n[Result "*"]\n\n1. e4 e5 *' }).chess960, 518);
  assert.equal(CC.buildGame({ pgn: '[Variant "chess960"]\n\n1. e4 e5 *' }).chess960, 518, 'any case');
  assert.equal(CC.buildGame({ pgn: PGN }).chess960, undefined);
  assert.equal(CC.buildGame({ pgn: '[Variant "Standard"]\n\n1. e4 e5 *' }).chess960, undefined);
  assert.equal(
    CC.buildGame({ pgn: '[FEN "' + CC.chess960Fen(612) + '"]\n\n1. e4 e5 *' }).chess960,
    undefined,
    'a 960-looking FEN without the tag',
  );
});
test('a Chess960 game from a start that is no numbered position: chess960 is true', () => {
  const M = CC.buildGame({ pgn: '[Variant "Chess960"]\n[FEN "4k3/8/8/8/8/8/8/5K1R w K - 0 1"]\n\n1. O-O *' });
  assert.equal(M.chess960, true);
  assert.equal(M.plies[0].uci, 'f1h1');
});
test("castleRookStep: the rook's move for a castle, 960 or standard", () => {
  const start = CC.buildGame({ pgn: PGN960 });
  assert.deepEqual(CC.castleRookStep(start.plies[1].pos, 'c1b1'), { from: 'b1', to: 'd1' });
  assert.deepEqual(CC.castleRookStep(start.plies[12].pos, 'c8h8'), { from: 'h8', to: 'f8' });
  assert.deepEqual(CC.castleRookStep(pos960('4k3/8/8/8/8/8/8/5KR1 w K - 0 1'), 'f1g1'), { from: 'g1', to: 'f1' });
  assert.deepEqual(CC.castleRookStep(CC.posFromFen('r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1'), 'e1g1'), {
    from: 'h1',
    to: 'f1',
  });
  assert.deepEqual(CC.castleRookStep(CC.posFromFen('r3k2r/8/8/8/8/8/8/R3K2R b KQkq - 0 1'), 'e8c8'), {
    from: 'a8',
    to: 'd8',
  });
  assert.equal(CC.castleRookStep(CC.posFromFen('4k3/8/8/8/8/8/8/4K3 w - - 0 1'), 'e1e2'), null);
  assert.equal(CC.castleRookStep(CC.posFromFen('4k3/8/8/8/8/8/R7/4K3 w - - 0 1'), 'a2a4'), null, 'a rook move');
  assert.equal(CC.castleRookStep(pos960('4k3/8/8/8/8/8/8/5KR1 w - - 0 1'), 'f1e1'), null, 'a king step off the rook');
});
test("a 960 position that looks standard takes the king's two steps as its castle (a standard FEN's engine line)", () => {
  // a 960 start with king e1 and rooks b1, h1, the b-rook moved: the FEN left reads as standard
  const p = { ...pos960('4k3/8/8/8/8/8/8/2R1K2R w K - 0 1'), rooks: { K: CC.sqIndex('h1') } };
  const s = CC.stepFromUci(p, 'e1g1');
  assert.ok(s, 'e1g1 castles');
  assert.equal(s.uci, 'e1h1');
  assert.equal(s.san, 'O-O');
  assert.equal(at960(s.pos, 'g1'), 'K');
  assert.equal(at960(s.pos, 'f1'), 'R');
  assert.equal(at960(s.pos, 'h1'), null);
  assert.deepEqual(
    CC.playLine(p, ['O-O']).map((x) => x.uci),
    ['e1h1'],
  );
  assert.equal(CC.userMove(p, CC.sqIndex('e1'), CC.sqIndex('g1')).uci, 'e1h1');
  // not where the right's rook isn't in the corner: two steps are no king move
  assert.equal(CC.applyUci(pos960('4k3/8/8/8/8/8/8/4KR2 w K - 0 1'), 'e1g1'), null);
});
test('posFromFen reads Shredder rights on the standard homes as standard', () => {
  const p = CC.posFromFen('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w HAha - 0 1');
  assert.equal(p.castle, 'KQkq');
  assert.equal(CC.is960(p), false);
  assert.equal(CC.fullFen(p).split(' ')[2], 'KQkq');
});
test('a 960 castle is no capture', () => {
  const M = CC.buildGame({
    pgn: '[Variant "Chess960"]\n[SetUp "1"]\n[FEN "4k3/8/8/8/8/8/8/RK6 w Q - 0 1"]\n\n1. O-O-O *',
  });
  assert.equal(M.plies[0].uci, 'b1a1');
  assert.equal(M.plies[0].capture, false);
  assert.equal(M.chess960, true);
});

test('settleTo: a paused playhead inside a move glides to a settled frame; a settled one stays', () => {
  const fx = (f) => require('fs').readFileSync(require('path').join(__dirname, 'fixtures', f), 'utf8');
  const M = CC.buildGame({ pgn: fx('byrne-fischer.pgn'), analysis: fx('byrne-fischer_analysis.json') });
  const TM = CC.timing(M, { secondsPerMove: 1.6, keyHold: 1.5 });
  const CUES = CC.cues(TM.scenes),
    S = CC.schedule(M, CUES, TM.d),
    N = S.N;
  const at = (i) => CC.settledAt(S, CUES, i);
  const i = 5,
    early = S.tp[i] + S.md[i] * 0.2,
    late = S.tp[i] + S.md[i] * 0.8,
    still = Math.min(S.tp[i] + S.md[i] + 0.9, at(i));
  // nothing to settle: before the first move, on a settled frame, after the last move's hold
  assert.equal(CC.settleTo(S, CUES, 0), null);
  assert.equal(CC.settleTo(S, CUES, at(-1)), null);
  for (let j = 0; j < N; j++) assert.equal(CC.settleTo(S, CUES, at(j)), null, `ply ${j} settled`);
  assert.equal(CC.settleTo(S, CUES, still), null);
  assert.equal(CC.settleTo(S, CUES, CUES.Outro + 1), null);
  // let go: whichever side of the slide's middle the piece is on
  assert.equal(CC.settleTo(S, CUES, early), at(i - 1));
  assert.equal(CC.settleTo(S, CUES, late), still);
  // on: the first still frame of the move, not the end of its hold; back: the move before
  assert.equal(CC.settleTo(S, CUES, early, 1), still);
  assert.ok(still < at(i), 'the hold after a settle on is kept');
  assert.equal(CC.settleTo(S, CUES, late, -1), at(i - 1));
  // the badge and arrow still animating after the piece landed count as inside the move
  assert.equal(CC.settleTo(S, CUES, S.tp[i] + S.md[i] + 0.3), still);
  // the first move goes back to the starting position
  assert.equal(CC.settleTo(S, CUES, S.tp[0] + 0.01), at(-1));
});

test('lineStep: a line board stepped one move along one line, not to another line, a jump or another game', () => {
  const start = CC.parseFen('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1').pos;
  // a line's boards from start: [base, after move 1, after move 2…]
  const line = (...ucis) => {
    const out = [start.b];
    let pos = start;
    for (const u of ucis) {
      pos = CC.applyUci(pos, u).pos;
      out.push(pos.b);
    }
    return out;
  };
  // what a LineBoard shows at upto (-1: the base)
  const at = (boards, upto) => ({ board: boards[upto + 1], prev: upto >= 0 ? boards[upto] : null, upto });
  const a = line('e2e4', 'e7e5', 'g1f3'),
    b = line('d2d4', 'd7d5');
  // one step on and back along one line, the base included
  assert.equal(CC.lineStep(at(a, -1), at(a, 0)), true);
  assert.equal(CC.lineStep(at(a, 0), at(a, 1)), true);
  assert.equal(CC.lineStep(at(a, 2), at(a, 1)), true);
  assert.equal(CC.lineStep(at(a, 0), at(a, -1)), true);
  // the same boards rebuilt (new arrays, the same pieces) are the same line
  const a2 = line('e2e4', 'e7e5', 'g1f3');
  assert.equal(CC.lineStep(at(a, 0), at(a2, 1)), true);
  // a jump of two, or no step
  assert.equal(CC.lineStep(at(a, -1), at(a, 1)), false);
  assert.equal(CC.lineStep(at(a, 2), at(a, 0)), false);
  assert.equal(CC.lineStep(at(a, 1), at(a, 1)), false);
  // another line from the same move, upto one apart (an own line, then an engine line picked): no glide
  assert.equal(CC.lineStep(at(a, 0), at(b, 1)), false);
  assert.equal(CC.lineStep(at(b, 1), at(a, 0)), false);
  // another game: the same upto steps but another starting position
  const other = CC.parseFen('4k3/8/8/8/8/8/8/4K2R w K - 0 1').pos;
  const c = [other.b, CC.applyUci(other, 'e1g1').pos.b];
  assert.equal(CC.lineStep(at(a, -1), at(c, 0)), false);
});

test('movedPieces: the pieces one move took from square to square', () => {
  const B = (fen) => CC.parseFen(fen).pos.b;
  const after = (fen, uci) => CC.applyUci(CC.parseFen(fen).pos, uci).pos.b;
  const sq = (s) => (8 - +s[1]) * 8 + s.charCodeAt(0) - 97;
  const moves = (fen, uci) =>
    CC.movedPieces(B(fen), after(fen, uci))
      .map((m) => [m.from, m.to])
      .sort((x, y) => x[0] - y[0]);
  const start = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
  assert.deepEqual(moves(start, 'e2e4'), [[sq('e2'), sq('e4')]]);
  // stepping back is the same move the other way
  const e4 = 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1';
  assert.deepEqual(
    CC.movedPieces(B(e4), B(start)).map((m) => [m.from, m.to]),
    [[sq('e4'), sq('e2')]],
  );
  // a capture: the taker moves, the taken piece just goes
  assert.deepEqual(moves('4k3/8/8/3p4/4P3/8/8/4K3 w - - 0 1', 'e4d5'), [[sq('e4'), sq('d5')]]);
  // castling: king and rook
  assert.deepEqual(moves('4k3/8/8/8/8/8/8/4K2R w K - 0 1', 'e1g1'), [
    [sq('e1'), sq('g1')],
    [sq('h1'), sq('f1')],
  ]);
  // a 960 castle where the king and rook swap squares (king f1, rook g1; king-takes-rook UCI)
  const c960 = CC.movedPieces(B('4k3/8/8/8/8/8/8/5KR1 w - - 0 1'), B('4k3/8/8/8/8/8/8/5RK1 b - - 1 1'))
    .map((m) => [m.from, m.to])
    .sort((x, y) => x[0] - y[0]);
  assert.deepEqual(c960, [
    [sq('f1'), sq('g1')],
    [sq('g1'), sq('f1')],
  ]);
  // en passant: the pawn moves, the passed pawn goes
  assert.deepEqual(moves('4k3/8/8/3pP3/8/8/8/4K3 w - d6 0 1', 'e5d6'), [[sq('e5'), sq('d6')]]);
  // a promotion (a capturing one too): the pawn moves to the new piece's square
  assert.deepEqual(moves('8/4P3/8/8/8/8/8/k3K3 w - - 0 1', 'e7e8q'), [[sq('e7'), sq('e8')]]);
  assert.deepEqual(moves('3r4/4P3/8/8/8/8/8/k3K3 w - - 0 1', 'e7d8n'), [[sq('e7'), sq('d8')]]);
  // no change, or more than one move apart: nothing to glide
  assert.equal(CC.movedPieces(B(start), B(start)), null);
  assert.equal(CC.movedPieces(B(start), B('rnbqkbnr/pp1ppppp/8/2p5/4P3/5N2/PPPP1PPP/RNBQKB1R b KQkq - 1 2')), null);
});

test('pieceTracks: a promoted piece moving diagonally takes nothing beside it', () => {
  const pgn = (moves) => `[SetUp "1"]\n[FEN "2r4k/1P6/8/8/8/8/8/K7 w - - 0 1"]\n\n${moves} *`;
  const M = CC.buildGame({ pgn: pgn('1. b8=Q Kg7 2. Qc7+ Kg6') });
  const pieces = CC.pieceTracks(M);
  const rook = pieces.find((p) => p.home === 'c8');
  assert.equal(rook.captured, -1);
  const queen = pieces.find((p) => p.home === 'b7');
  assert.deepEqual(queen.promo, { ply: 0, type: 'q' });
  // the rook then takes the queen: the page crashed here
  const M2 = CC.buildGame({ pgn: pgn('1. b8=Q Kg7 2. Qc7+ Rxc7') });
  const p2 = CC.pieceTracks(M2);
  assert.equal(p2.find((p) => p.home === 'b7').captured, 3);
  assert.deepEqual(p2.find((p) => p.home === 'c8').track.at(-1), { ply: 3, from: 'c8', to: 'c7' });
});

test('pieceTracks: en passant still takes the pawn beside it', () => {
  const M = CC.buildGame({ pgn: '1. e4 a6 2. e5 d5 3. exd6 *' });
  const pieces = CC.pieceTracks(M);
  assert.equal(pieces.find((p) => p.home === 'd7').captured, 4);
  assert.deepEqual(pieces.find((p) => p.home === 'e2').track.at(-1), { ply: 4, from: 'e5', to: 'd6' });
});

test('pieceTracks: a Chess960 castle moves king and rook without a capture', () => {
  const M = CC.buildGame({
    pgn: '[Variant "Chess960"]\n[SetUp "1"]\n[FEN "4k3/8/8/8/8/8/8/R5KR w HA - 0 1"]\n\n1. O-O Kd7 *',
  });
  const pieces = CC.pieceTracks(M);
  assert.ok(pieces.every((p) => p.captured === -1));
  assert.deepEqual(pieces.find((p) => p.home === 'h1').track, [{ ply: 0, from: 'h1', to: 'f1' }]);
  assert.deepEqual(pieces.find((p) => p.home === 'g1').track, [{ ply: 0, from: 'g1', to: 'g1' }]);
});

// audit 2026-11-19, item 2: the two PGN writers tag a Chess960 start the same way (decision 2026-11-13)
test('annotatedPgn and BoardCore.pgnOf write the same Variant, SetUp and FEN', () => {
  loadUnit('board-core.js');
  const B = window.BoardCore;
  const tagsOf = (text) => [...text.matchAll(/^\[(Variant|SetUp|FEN) "([^"]*)"\]$/gm)].map((m) => [m[1], m[2]]);
  const f0 = CC.chess960Fen(0);
  const cases = [
    // a 960 game with no Variant tag (pasted, or from an analysis's start_fen) is still tagged
    {
      pgn: `[SetUp "1"]\n[FEN "${f0}"]\n\n1. e4 *`,
      board: B.fromFen(f0),
      want: [
        ['Variant', 'Chess960'],
        ['SetUp', '1'],
        ['FEN', f0],
      ],
    },
    // position 518 labelled: Variant, and SetUp and FEN though the start is the standard one
    {
      pgn: `[Variant "Chess960"]\n\n1. e4 *`,
      board: B.fromFen(CC.START_FEN, { chess960: 518 }),
      want: [
        ['Variant', 'Chess960'],
        ['SetUp', '1'],
        ['FEN', CC.START_FEN],
      ],
    },
    // a standard game from a set-up position: SetUp and FEN only
    {
      pgn: `[SetUp "1"]\n[FEN "4k3/8/8/8/8/8/4P3/4K3 w - - 0 1"]\n\n1. e4 *`,
      board: B.fromFen('4k3/8/8/8/8/8/4P3/4K3 w - - 0 1'),
      want: [
        ['SetUp', '1'],
        ['FEN', '4k3/8/8/8/8/8/4P3/4K3 w - - 0 1'],
      ],
    },
    // the standard start: none
    { pgn: '1. e4 *', board: B.fromFen(), want: [] },
  ];
  for (const c of cases) {
    const a = tagsOf(CC.annotatedPgn(CC.buildGame({ pgn: c.pgn }))),
      b = tagsOf(B.pgn(c.board));
    assert.deepEqual(a, c.want, 'annotated: ' + c.pgn);
    assert.deepEqual(b, c.want, 'board: ' + c.pgn);
    // and read back, the 960 game is one again
    if (c.want.length && c.want[0][0] === 'Variant')
      assert.ok(CC.buildGame({ pgn: CC.annotatedPgn(CC.buildGame({ pgn: c.pgn })) }).chess960 != null);
  }
});

test("playLine's steps are standard SAN, whatever the variation wrote", () => {
  const start = CC.posFromFen(CC.START_FEN);
  assert.deepEqual(
    CC.playLine(start, ['e2-e4', 'e7e5', 'Ng1-f3', '♞b8-c6', 'Bf1-c4', 'Ng8-f6', '0-0']).map((s) => s.san),
    ['e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Nf6', 'O-O'],
  );
  // a figurine pawn move resets the half-move clock (fenAfter counts it from the SAN)
  const line = CC.playLine(CC.posFromFen('4k3/4p3/8/8/8/8/8/4K2R b - - 7 30'), ['♟e6']);
  assert.equal(line[0].san, 'e6');
  assert.equal(CC.fenAfter('4k3/4p3/8/8/8/8/8/4K2R b - - 7 30', ['e6'], line[0].pos).split(' ')[4], '0');
  assert.equal(CC.halfMoves(7, ['Kf1', 'e6']), 0);
  assert.equal(CC.halfMoves(7, ['Kf1', 'Kd8']), 9);
});

test('PGN import: a glued NAG, % escape lines, one-line header-less games, cutechess fractions', () => {
  const g = CC.buildGame({ pgn: '%a comment for software\n1. e4$1 e5$2$14 2. Nf3 {1/2} Nc6 {+0.25/20 1.2s} *' });
  assert.deepEqual(
    g.plies.map((p) => [p.san, p.mark, p.nags || null]),
    [
      ['e4', '!', null],
      ['e5', '?', [14]],
      ['Nf3', null, null],
      ['Nc6', null, null],
    ],
  );
  assert.equal(g.plies[2].cp, undefined, '{1/2} is no eval');
  assert.equal(g.plies[2].comment, '1/2');
  assert.equal(g.plies[3].cp, -25, "cutechess's score, from the mover's side");
  assert.equal(CC.buildGame({ pgn: '1. e4 {2/3 0.5s} *' }).plies[0].cp, undefined);
  assert.deepEqual(CC.splitGames('1. e4 e5 1-0 1. d4 d5 0-1 1. c4 *'), ['1. e4 e5 1-0', '1. d4 d5 0-1', '1. c4 *']);
  // a result inside a comment or a variation still ends nothing
  assert.equal(CC.splitGames('1. e4 {1-0 2. d4} e5 (1... c5 1-0 2. d4) 2. Nf3 *').length, 1);
  assert.equal(CC.splitGames('%x\n1. e4 *\n%y\n\n1. d4 *').length, 2);
});

test("buildGame keeps a Link tag's web address when Site has none (Chess.com's PGNs)", () => {
  const M = (tags) => CC.buildGame({ pgn: tags + '\n[Result "*"]\n\n1. e4 *' });
  const url = 'https://www.chess.com/games/view/18250648';
  assert.equal(M(`[Site ""]\n[Link "${url}"]`).link, url);
  assert.equal(M(`[Site "Chess.com"]\n[Link "${url}"]`).link, url);
  assert.equal(M(`[Site "https://lichess.org/abcdefgh"]\n[Link "${url}"]`).link, '', 'Site has one already');
  assert.equal(M('[Site "Chess.com"]\n[Link "see the club page"]').link, '', 'not a web address');
  assert.equal(M('[Site "Chess.com"]').link, '');
});

// ---------- hostile input (audit 2026-11-27): each of these froze the tab or misread the game before ----------
const ms = (fn) => {
  const t = performance.now();
  fn();
  return performance.now() - t;
};

test('evalTicks starts at the game’s first move, however large its number', () => {
  const ply0 = 2 * (1e10 - 1);
  let ticks;
  assert.ok(ms(() => (ticks = CC.evalTicks(ply0, 45))) < 50, 'no count up from move 10');
  assert.deepEqual(
    ticks.map((t) => [t.m, t.at]),
    [
      [1e10, 0],
      [1e10 + 10, 20],
      [1e10 + 20, 40],
    ],
  );
});

test('readFen refuses a move number no game reaches', () => {
  const at = (n) => CC.readFen(`rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 ${n}`);
  assert.equal(at(9999).error, undefined);
  assert.ok(at(10000).error);
  assert.ok(at('9'.repeat(400)).error);
});

test('links stays linear in trailing brackets', () => {
  const site = 'http://a' + ')'.repeat(20000);
  let out;
  assert.ok(ms(() => (out = CC.links(site))) < 200);
  assert.deepEqual(out, [{ text: 'http://a', url: 'http://a' }, { text: ')'.repeat(20000) }]);
});

test('a game longer than 3,000 moves is refused before it is replayed', () => {
  const pgn = 'Nf3 Nf6 Ng1 Ng8 '.repeat(1501) + '*';
  let err;
  const t = ms(() => {
    try {
      CC.buildGame({ pgn });
    } catch (e) {
      err = e;
    }
  });
  assert.ok(err && /3,000 moves/.test(err.message), err && err.message);
  assert.ok(t < 300, `took ${t} ms`);
  assert.throws(() => CC.buildGame({ analysis: { moves: Array(6001).fill({ move_san: 'Nf3' }) } }), /3,000 moves/);
});

test('classifyFile and notes stay linear on blank lines', () => {
  const text = '\n'.repeat(40000) + 'x';
  assert.ok(ms(() => CC.classifyFile('a.pgn', text)) < 100);
  assert.ok(ms(() => CC.buildGame({ pgn: PGN, notes: text })) < 100);
  assert.equal(CC.classifyFile('a.txt', '  \t[INTRO] Hello'), 'notes');
});

test('a tag value with a stray quote or a trailing backslash is still a tag', () => {
  const M = CC.buildGame({ pgn: '[Event "The "Big" Match"]\n[Annotator "C:\\"]\n[Result "*"]\n\n1. e4 *' });
  assert.equal(M.plies.length, 1);
  assert.equal(M.event, 'The "Big" Match');
});

test('an eval or clock that isn’t a number is left out', () => {
  const M = CC.buildGame({ pgn: '1. e4 {[%eval abc] [%clk .]} 1... e5 {[%eval #]} *' });
  assert.equal(M.plies[0].cp, undefined);
  assert.equal(M.plies[0].clk, undefined);
  assert.equal(M.plies[1].mate, undefined);
  assert.ok(!/NaN/.test(CC.annotatedPgn(M)));
});

test('a variation that is never closed is an error, not a shorter game', () => {
  assert.throws(() => CC.buildGame({ pgn: '1. e4 (1. d4 d5 2. c4 e5 2. Nf3 Nc6 *' }), /variation isn’t closed/);
});

test('½-½ is a result', () => {
  const M = CC.buildGame({ pgn: '[Result "½-½"]\n\n1. e4 e5 ½-½' });
  assert.equal(M.plies.length, 2);
  assert.equal(M.result, '1/2-1/2');
  assert.equal(CC.splitGames('1. e4 e5 ½-½\n1. d4 *').length, 2);
});

test('an indented line of two tags is two tags', () => {
  const M = CC.buildGame({ pgn: '  [White "A"] [Black "B"]\n  [Event "The "Big" Match"]\n\n1. e4 *' });
  assert.equal(M.white.name, 'A');
  assert.equal(M.black.name, 'B');
  assert.equal(M.event, 'The "Big" Match');
});

test('readFen refuses a half-move clock that would not be written back as a number', () => {
  const at = (n) => CC.readFen(`k7/8/8/8/8/8/8/K7 w - - ${n} 1`);
  assert.equal(at(9999).error, undefined);
  assert.ok(at(10000).error);
  assert.ok(at('9'.repeat(30)).error);
});

test('½-½ is 1/2-1/2 in the game’s headers too', () => {
  assert.equal(CC.buildGame({ pgn: '[Result "½-½"]\n\n1. e4 e5 ½-½' }).headers.Result, '1/2-1/2');
});

test('timing reads a stored setting that is not a number as its default', () => {
  const M = CC.buildGame({ pgn: '1. e4 e5 2. Nf3 Nc6 *' });
  const ok = CC.timing(M, { secondsPerMove: 1.6, keyHold: 1.5 });
  for (const bad of ['2', 'abc', NaN, null, -1, Infinity, {}])
    assert.deepEqual(CC.timing(M, { secondsPerMove: bad, keyHold: bad, readSpeed: bad }), ok, String(bad));
  assert.ok(CC.timing(M, { secondsPerMove: 3, keyHold: 0 }).total > ok.total);
});

// audit 2026-11-27, Replay: the deepest finished result stands (decisions, 2026-11-08); lines (Lines above one) come
// only from a result at least as deep
test('keepDeeper never replaces a deeper eval with a shallower one', () => {
  const one = { cp: 40, depth: 30, pv: ['e2e4'], lines: null };
  const three = { cp: 10, depth: 24, pv: ['d2d4'], lines: [{ cp: 10 }, { cp: 5 }, { cp: 0 }] };
  assert.equal(CC.keepDeeper(one, three), one, 'a shallower multi-line result keeps the deeper eval');
  assert.deepEqual(CC.keepDeeper(null, three), three);
  assert.deepEqual(CC.keepDeeper(three, one), one, 'a deeper single-line result replaces');
  const sameDepth = { ...three, depth: 30 };
  assert.deepEqual(CC.keepDeeper(one, sameDepth), sameDepth, 'as deep, with lines it lacked');
  assert.equal(CC.keepDeeper(sameDepth, { ...one }), sameDepth, 'as deep, without lines: kept');
  assert.equal(CC.keepDeeper(one, { cp: 50, depth: 30, pv: [] }), one, 'as deep, nothing new');
  assert.deepEqual(CC.keepDeeper(null, { cp: 5, depth: 12 }), { cp: 5, depth: 12, pv: [], lines: null });
  assert.deepEqual(CC.keepDeeper(null, { cp: 5, depth: 12, lines: [{ cp: 5 }] }).lines, null, 'one line is no lines');
});

// audit 2026-11-27, Replay: the edge counted piece by piece, not clamped to a full set
test('materialOf counts a promoted piece beyond the full set', () => {
  const left = (pieces) => (col, t) => pieces[col][t] || 0;
  const full = { q: 1, r: 2, b: 2, n: 2, p: 8 };
  // White has promoted a pawn to a second queen with the first still on
  const promo = left({ w: { ...full, q: 2, p: 7 }, b: full });
  assert.deepEqual(CC.materialOf('w', promo), { taken: { q: 1, r: 0, b: 0, n: 0, p: -1 }, pts: 8 });
  assert.deepEqual(CC.materialOf('b', promo), { taken: { q: -1, r: 0, b: 0, n: 0, p: 1 }, pts: -8 });
  // a capture: Black has taken a knight
  const capt = left({ w: { ...full, n: 1 }, b: full });
  assert.deepEqual(CC.materialOf('b', capt).taken.n, 1);
  assert.equal(CC.materialOf('b', capt).pts, 3);
  // a set-up position with an edge shows it
  const setup = left({ w: { q: 1, p: 2 }, b: { p: 1 } });
  assert.deepEqual(CC.materialOf('w', setup), { taken: { q: 1, r: 0, b: 0, n: 0, p: 1 }, pts: 10 });
});

test('fileStem keeps the players’ surnames in any script, and no path characters, at most 50 characters', () => {
  const stem = (w, b) => CC.fileStem(CC.buildGame({ pgn: `[White "${w}"]\n[Black "${b}"]\n[Result "*"]\n\n1. e4 *` }));
  assert.equal(stem('Carlsen, Magnus', 'Nepomniachtchi, Ian'), 'Carlsen_Nepomniachtchi');
  assert.equal(stem('Непомнящий, Ян', '丁立人'), 'Непомнящий_丁立人');
  assert.equal(stem('Müller', 'Ló'), 'Müller_Ló');
  assert.equal(stem('../x/../y', 'a:b*c?<>|'), '_x_y_a_b_c_');
  const long = stem('A'.repeat(80), '丁'.repeat(80));
  assert.equal([...long].length, 50);
  assert.equal(long, 'A'.repeat(50));
});

test('a player’s short name is never empty', () => {
  const short = (n) => CC.buildGame({ pgn: `[White "${n}"]\n[Result "*"]\n\n1. e4 *` }).white.short;
  assert.equal(short('Carlsen, Magnus'), 'Carlsen');
  assert.equal(short(', Anna'), 'Anna');
  assert.equal(short(','), ',');
});
test('winnerOf: the winner and their verb, "You win" only for the player with no name', () => {
  const won = (w, b, r) => {
    const x = CC.winnerOf(CC.buildGame({ pgn: `[White "${w}"]\n[Black "${b}"]\n[Result "${r}"]\n\n1. e4 ${r}` }));
    return x && `${x.player.short} ${x.verb}`;
  };
  assert.equal(won('You', 'Stockfish 19', '1-0'), 'You win');
  assert.equal(won('Stockfish 19', 'You', '0-1'), 'You win');
  assert.equal(won('You', 'Stockfish 19', '0-1'), 'Stockfish 19 wins');
  assert.equal(won('You, Xiaozi', 'Carlsen, Magnus', '1-0'), 'You wins');
  assert.equal(won('A', 'B', '1/2-1/2'), null);
  assert.equal(won('A', 'B', '*'), null);
});

// audit 2026-12-25, item 2: rules no test noticed being broken
test('SAN names every move of the fixture games as python-chess does', () => {
  for (const g of fixture('openings-expected.json')) {
    let pos = CC.posFromFen(CC.START_FEN);
    const sans = g.ucis.map((u) => {
      const s = CC.applyUci(pos, u);
      pos = s.pos;
      return s.san;
    });
    assert.deepEqual(sans, g.sans, g.name);
  }
});

test('SAN disambiguation: the file, else the rank, else the square, and only against a piece that could go there', () => {
  const san = (fen, uci) => CC.applyUci(CC.posFromFen(fen), uci).san;
  assert.equal(san('4k3/8/8/8/8/8/K7/R6R w - - 0 1', 'a1d1'), 'Rad1', 'two on a rank: the file');
  assert.equal(san('4k3/8/8/8/8/5N2/8/1N2K3 w - - 0 1', 'b1d2'), 'Nbd2', 'neither file nor rank shared: the file');
  assert.equal(san('4k3/8/8/R7/8/8/8/R3K3 w - - 0 1', 'a1a3'), 'R1a3', 'two on a file: the rank');
  assert.equal(san('4k3/8/8/R7/8/p7/8/R3K3 w - - 0 1', 'a5a3'), 'R5xa3', 'before the x of a capture');
  // queens on e4, h4 and h1, all reaching e1: h4 shares its file with one and its rank with the other
  assert.equal(san('8/k7/8/8/4Q2Q/8/K7/7Q w - - 0 1', 'h4e1'), 'Qh4e1');
  assert.equal(san('8/k7/8/8/4Q2Q/8/K7/7Q w - - 0 1', 'e4e1'), 'Qee1');
  assert.equal(san('8/k7/8/8/4Q2Q/8/K7/7Q w - - 0 1', 'h1e1'), 'Q1e1');
  // the knight on e2 is pinned to its king, so the one on b1 needs no telling apart
  assert.equal(san('k3r3/8/8/8/8/8/4N3/1N2K3 w - - 0 1', 'b1c3'), 'Nc3');
  assert.equal(san('k7/8/8/8/8/8/4N3/1N2K3 w - - 0 1', 'b1c3'), 'Nbc3', 'the same without the pin');
});

test('standard queenside castling: each rule, for both sides, on the board and in a PGN', () => {
  // each case for White; Black's is the board upside down with the colours swapped
  const flip = (placement) =>
    placement
      .split('/')
      .reverse()
      .join('/')
      .replace(/[a-z]/gi, (c) => (c === c.toLowerCase() ? c.toUpperCase() : c.toLowerCase()));
  const cases = [
    ['4k3/8/8/8/8/8/8/R3K3', true, 'nothing in the way'],
    ['1r2k3/8/8/8/8/8/8/R3K3', true, 'b1 attacked: only the rook crosses it'],
    ['r3k3/8/8/8/8/8/8/R3K3', true, 'the rook attacked'],
    ['2r1k3/8/8/8/8/8/8/R3K3', false, 'into check on c1'],
    ['3rk3/8/8/8/8/8/8/R3K3', false, 'through check on d1'],
    ['4r1k1/8/8/8/8/8/8/R3K3', false, 'out of check'],
    ['4k3/8/8/8/8/8/8/RN2K3', false, 'a piece on b1'],
    ['4k3/8/8/8/8/8/8/Rn2K3', false, 'an enemy piece on b1'],
    ['4k3/8/8/8/8/8/8/R1B1K3', false, 'a piece on c1'],
    ['4k3/8/8/8/8/8/8/R2QK3', false, 'a piece on d1'],
  ];
  const sq = CC.sqIndex;
  for (const [white, ok, why] of cases)
    for (const side of ['w', 'b']) {
      const [placement, from, to, right] = side === 'w' ? [white, 'e1', 'c1', 'Q'] : [flip(white), 'e8', 'c8', 'q'],
        fen = `${placement} ${side} ${right} - 0 1`,
        at = `${why} (${side})`,
        step = CC.userMove(CC.posFromFen(fen), sq(from), sq(to)),
        read = () => CC.buildGame({ pgn: `[SetUp "1"]\n[FEN "${fen}"]\n\n1${side === 'w' ? '.' : '...'} O-O-O *` });
      assert.equal(!!step, ok, at);
      if (!ok) {
        assert.throws(read, /not a legal move/, at);
        continue;
      }
      assert.match(step.san, /^O-O-O\+?$/, at);
      const y = from[1];
      assert.equal(step.board[sq('c' + y)], side === 'w' ? 'K' : 'k', at);
      assert.equal(step.board[sq('d' + y)], side === 'w' ? 'R' : 'r', at);
      assert.equal(step.board[sq('a' + y)], null, at);
      assert.deepEqual(read().plies[0].pos.b, step.board, at);
      // the same position without the right
      assert.equal(
        CC.userMove(CC.posFromFen(`${placement} ${side} - - 0 1`), sq(from), sq(to)),
        null,
        `${at}, no right`,
      );
    }
});

test('a game with only PGN evals: each move marked by its drop in win chances, either side of each threshold', () => {
  // the last move, by side, comes after a level position and loses its mover cp centipawns
  const rated = (side, cp, mark = '') => {
    const ev = (v) => `{[%eval ${(v / 100).toFixed(2)}]}`;
    const pgn =
      side === 'w' ? `1. e4 ${ev(0)} e5 ${ev(0)} 2. Nf3${mark} ${ev(-cp)} *` : `1. e4 ${ev(0)} e5${mark} ${ev(cp)} *`;
    return CC.buildGame({ pgn }).plies.at(-1);
  };
  // from level, 10, 20 and 30 points of win chance (WIN_DROP) go at 55, 111 and 169 centipawns
  for (const side of ['w', 'b']) {
    for (const [cp, mark, cls] of [
      [54, null, 'none'],
      [55, '?!', 'inaccuracy'],
      [110, '?!', 'inaccuracy'],
      [111, '?', 'mistake'],
      [168, '?', 'mistake'],
      [169, '??', 'blunder'],
    ]) {
      const p = rated(side, cp);
      assert.deepEqual([p.mark || null, p.cls, p.loss], [mark, cls, cp], `${side} loses ${cp}`);
    }
    const good = rated(side, -300);
    assert.deepEqual([good.mark || null, good.loss || 0], [null, 0], `${side} gains 300`);
    assert.equal(rated(side, 300, '!').mark, '!', "the PGN's own mark stands");
  }
});

test('evals carry over the moves without one, and the clocks start from the first ones without a TimeControl', () => {
  const fills = (pgn) => CC.buildGame({ pgn }).plies.map(CC.plyCp);
  assert.deepEqual(fills('1. e4 e5 {[%eval 0.35]} 2. Nf3 Nc6 *'), [20, 35, 35, 35]);
  const mated = fills('1. e4 e5 {[%eval 0.35]} 2. Nf3 {[%eval #-4]} Nc6 *');
  assert.ok(mated[2] < -900, 'a mate score is far down');
  assert.equal(mated[3], mated[2], 'and is carried too');
  // a custom start has no +0.20 edge: the first known eval goes back to its first move
  const fen = '[SetUp "1"]\n[FEN "4k3/8/8/8/8/8/4P3/4K3 w - - 0 1"]\n\n';
  assert.deepEqual(fills(fen + '1. e4 Kd7 {[%eval 1.50]} 2. e5 *'), [150, 150, 150]);
  const start = (pgn) => CC.buildGame({ pgn }).clockStart;
  assert.equal(start('1. e4 {[%clk 0:04:58]} e5 {[%clk 0:03:51]} *'), 300, 'the fuller clock, up to the minute');
  assert.equal(start('1. e4 {[%clk 0:08:10]} e5 {[%clk 0:10:00]} *'), 600);
  assert.equal(start('1. e4 e5 *'), 0);
});

// a game of n plies, knights out and back; say: what follows a ply's move, by its index
const shuffled = (n, say = {}) => {
  const sans = ['Nf3', 'Nf6', 'Ng1', 'Ng8'];
  let pgn = '';
  for (let i = 0; i < n; i++) pgn += `${i % 2 ? '' : i / 2 + 1 + '. '}${sans[i % 4]}${say[i] || ''} `;
  return CC.buildGame({ pgn: pgn + '*' });
};
const nearly = (a, b, msg) => assert.ok(Math.abs(a - b) < 1e-9, `${msg}: ${a}, not ${b}`);

test('timing: a move holds for its comment’s reading time, a marked one with nothing to read a little longer', () => {
  const M = shuffled(40, {
    11: ` {${'a'.repeat(44)}}`,
    12: ` {${'b'.repeat(220)}}`,
    13: ' {ab}',
    14: '?',
    15: '??',
    16: `?? {${'c'.repeat(44)}}`,
    17: '!',
  });
  const { d } = CC.timing(M, { secondsPerMove: 1.6, keyHold: 1.5, readSpeed: 22 });
  nearly(d[10], 1.6, 'a plain move');
  nearly(d[11], 2, '44 characters at 22 a second');
  nearly(d[12], 6, '220 characters, held at the 6 s cap');
  nearly(d[13], 1.6, 'a short comment takes no less than a plain move');
  nearly(d[14], 1.6 + 1.5, 'a mistake');
  nearly(d[15], 1.6 + 1.5 * 1.3, 'a blunder');
  nearly(d[16], 2, 'a blunder with a comment holds for the comment');
  nearly(d[17], 1.6 + 1.5, 'a good move');
  M.plies[11].queenText = 'q'.repeat(22);
  nearly(CC.timing(M, { secondsPerMove: 1.6, readSpeed: 22 }).d[11], 3, "Queen's sentence is read too");
  const mate = CC.buildGame({ pgn: '1. f3 e5 2. g4 Qh4# *' });
  nearly(CC.timing(mate, { secondsPerMove: 1.6, keyHold: 1.5 }).d[3], 1.6 + 1.5 * 1.3, 'checkmate');
});

test('timing: Faster opening shortens only the opening’s moves with no mark or comment', () => {
  const M = shuffled(40, { 2: ' {ab}', 3: '?!', 25: '??' }),
    [, a, b] = CC.plan(M)[0];
  assert.equal(a, 0);
  assert.ok(b > 3 && b < 25, `the opening ends at ply ${b}`);
  const slow = CC.timing(M, {}).d,
    fast = CC.timing(M, { fastOpening: true }).d;
  slow.forEach((s, i) => nearly(fast[i], i <= b && i !== 2 && i !== 3 ? s * 0.55 : s, `ply ${i}`));
});

test('timing: a long game is squeezed into 5:00, every move by the same share', () => {
  const o = { secondsPerMove: 1.6, keyHold: 1.5 },
    long = CC.timing(shuffled(200, { 50: '??' }), o);
  assert.equal(CC.timing(shuffled(40), o).capped, false);
  assert.equal(long.capped, true);
  assert.ok(long.total <= 300 && long.total > 298, `${long.total} s`);
  nearly(long.d[50] / long.d[0], (1.6 + 1.5 * 1.3) / 1.6, 'a blunder still holds longer');
});

test('withSearches with several lines: all but the played one go into the game, replacing the analysis’s', () => {
  const A = analysis({ name: 'Stockfish 19' });
  A.moves[1].classification = 'inaccuracy';
  const M = CC.buildGame({ pgn: PGN, analysis: A });
  const line = (k, cp, ...pv) => ({ k, cp, depth: 30, pv });
  const lines = [line(1, 20, 'c7c5', 'g1f3'), line(2, 25, 'e7e5', 'g1f3'), line(3, 30, 'e7e6', 'd2d4')];
  const G = CC.withSearches(M, (i) => (i === 0 ? { cp: 20, pv: lines[0].pv, lines } : null));
  assert.equal(G.plies[0].nextLines, lines);
  assert.deepEqual(G.plies[1].best, { uci: 'c7c5', line: ['c5', 'Nf3'], more: [['e6', 'd4']] });
  assert.match(CC.annotatedPgn(G).replace(/\n/g, ' '), /\(1\.\.\. c5 2\. Nf3\) \(1\.\.\. e6 2\. d4\)/);
  // a deeper search of one line drops the several it replaces
  const one = CC.withSearches(G, (i) => (i === 0 ? { cp: 15, pv: ['c7c5'], lines: null } : null));
  assert.equal('nextLines' in one.plies[0], false);
  assert.deepEqual(one.plies[1].best, { uci: 'c7c5', line: ['c5'] });
  assert.equal(G.plies[0].nextLines, lines, 'the game given is left as it was');
});

// ---------- variants ----------
test('refusedVariant: null for the games the page plays by their own rules, else the Variant tag', () => {
  for (const v of [
    undefined,
    '',
    '?',
    'Standard',
    'standard',
    'Normal',
    'From Position',
    'Chess960',
    'chess960',
    'Fischerandom',
    'Fischer Random',
    'Chess 960',
  ])
    assert.equal(CC.refusedVariant({ Variant: v }), null, String(v));
  for (const v of [
    'Crazyhouse',
    'Atomic',
    'King of the Hill',
    'Three-check',
    'Racing Kings',
    'Antichess',
    'Horde',
    'x',
  ])
    assert.equal(CC.refusedVariant({ Variant: v }), v);
  // no castling is standard chess when the start gives no castling rights
  const FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w ';
  assert.equal(CC.refusedVariant({ Variant: 'No Castling', FEN: FEN + '- - 0 1' }), null);
  assert.equal(CC.refusedVariant({ Variant: 'No Castling', FEN: FEN + 'KQkq - 0 1' }), 'No Castling');
  assert.equal(CC.refusedVariant({ Variant: 'No Castling' }), 'No Castling');
});
test('buildGame refuses a variant game by name, its moves legal or not, the game picked being the one that counts', () => {
  const build =
    (v, moves = '1. e4 e5', more = {}) =>
    () =>
      CC.buildGame({ pgn: `[Variant "${v}"]\n[Result "*"]\n\n${moves} *\n`, ...more });
  const only = 'only standard chess and Chess960 open here.';
  assert.throws(build('Atomic'), { message: `That’s an Atomic game: ${only}` });
  assert.throws(build('Three-check'), { message: `That’s a Three-check game: ${only}` });
  assert.throws(build('Crazyhouse', '1. e4 d5 2. exd5 Qxd5 3. Nc3 Qa5 4. P@d5'), {
    message: `That’s a Crazyhouse game: ${only}`,
  });
  const horde = '[Variant "Horde"]\n[FEN "4k3/8/8/8/8/8/PPPPPPPP/PPPPPPPP w - - 0 1"]\n\n1. a3 *';
  assert.throws(() => CC.buildGame({ pgn: horde }), /That’s a Horde game/, 'not that White has no king');
  const two = '[Event "1"]\n[Variant "Standard"]\n\n1. e4 *\n\n[Event "2"]\n[Variant "Atomic"]\n\n1. d4 *\n';
  assert.equal(CC.buildGame({ pgn: two }).plies.length, 1);
  assert.throws(() => CC.buildGame({ pgn: two, gameIndex: 1 }), /Atomic/);
  assert.equal(CC.buildGame({ pgn: '[Variant "Fischerandom"]\n\n1. e4 *' }).chess960, 518);
});
