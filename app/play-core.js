// A game on the free board (Play vs human or vs computer): its clocks, takebacks, resignation, agreed draws, end and the
// critique of the player's moves. A game is a BoardCore board with a game record, board.game = { mode, id, tc, date, clock,
// result } for mode 'human', { mode: 'stockfish', you, id, tc, date, clock, result, critique, hints } against Stockfish: id names it
// in My games (GamesCore), tc a time control ('10+0') or null, clock { left: { w, b } ms at `since`, since: when the side to
// move's clock started (null: stopped), clk: the mover's time left after each move, begun: true once a move was played,
// so the clocks run on when every move is taken back }, result null while the game goes on,
// else { result, reason, side } (side: who resigned or whose flag fell; none for a draw by agreement); you the player's side
// ('w' or 'b'), critique the player's flagged moves [{ j, cls, best }] (j the step, cls inaccuracy, mistake or blunder,
// best Stockfish's move instead, in UCI), hints the hints the player asked for [{ j, fen, best }] (j the step the hinted
// move would be, fen its position's positionKey, best Stockfish's move there; at most HINTS a game, kept through takebacks so a hint is never had back). A game played on from a position (Play from This position) keeps the moves
// that led there: from, when set, is how many of the board's steps came before the game, which takebacks never reach,
// the clocks and critique leave alone, and repetitions count. clk and critique's j still index the game's moves (clk
// from the first move of the game, j the board's step). names { w, b }, when a player gave one: the players' names, ''
// for a side without (against Stockfish only the player's). An online game (OnlineCore) is a vs-human one with online
// { code, g, you, proven: { w, b }, ended }: its room, its number there, this browser's side, the sides both browsers have
// proven unable to mate, which is all it knows of the prover (so both end it alike), and, when it is over without a
// result, how: 'cancelled', 'mismatch' (the pages disagreed) or 'gone' (it can't be rejoined). Like boards, games are
// never mutated; `now` is a time in ms.
(function () {
  const CC = () => window.ChessCore;
  const sqColor = (i) => ((i % 8) + Math.floor(i / 8)) % 2; // a8 (0) is light: 0 light, 1 dark
  const colorOf = (p) => (p === p.toUpperCase() ? 'w' : 'b');

  // Whether `color` has the material to mate at all: not with a lone king, nor a king and one minor piece against a lone
  // king, nor when the only pieces besides the kings are bishops all on squares of one colour
  function canMate(pos, color) {
    const own = [],
      all = [];
    pos.b.forEach((p, i) => {
      if (p && p.toLowerCase() !== 'k') {
        all.push({ t: p.toLowerCase(), i });
        if (colorOf(p) === color) own.push(p.toLowerCase());
      }
    });
    if (!own.length) return false;
    if (all.every((x) => x.t === 'b') && new Set(all.map((x) => sqColor(x.i))).size === 1) return false;
    return !(own.length === 1 && (own[0] === 'n' || own[0] === 'b') && all.length === 1);
  }

  // Whether the position is dead behind locked pawns: proven only for kings, pawns and bishops all on squares of one colour
  // (any other piece, or bishops on both colours, and it isn't), when no pawn can ever move or capture, no bishop can ever
  // reach an enemy pawn, and neither king can ever reach an enemy pawn to take it. Then the pawns never change and a king
  // can't step where a pawn would check it. A king's reach is a flood fill over the squares neither its own pawns hold nor
  // enemy pawns guard, a bishop's over diagonal steps the pawns don't block (other pieces could always step aside, so they
  // block nothing). A king no enemy bishop can reach is never checked; where one can, it's still no mate while the kings'
  // reaches never touch (one king can't cover the other's squares) and each such square has a neighbour of the other
  // colour in the king's reach, which no bishop, pawn or king can take from it. Positions this can't prove play on
  function lockedDead(pos) {
    const b = pos.b,
      pawns = [],
      bishops = { w: [], b: [] };
    for (let i = 0; i < 64; i++) {
      const p = b[i];
      if (!p) continue;
      const t = p.toLowerCase();
      if (t === 'p') pawns.push(i);
      else if (t === 'b') bishops[colorOf(p)].push(i);
      else if (t !== 'k') return false;
    }
    // the move just played may have been a double step past an enemy pawn, which can take it en passant
    if (!pawns.length || CC().epCapturable(pos)) return false;
    const shades = new Set(bishops.w.concat(bishops.b).map(sqColor));
    if (shades.size > 1) return false;
    const shade = shades.size ? [...shades][0] : null;
    // squares a pawn of each colour attacks: a8 is 0, so White's pawns take towards lower indexes
    const guard = { w: new Set(), b: new Set() };
    for (const i of pawns) {
      const c = colorOf(b[i]),
        f = i % 8,
        row = c === 'w' ? i - 8 : i + 8;
      // every pawn blocked by a pawn straight ahead (no pushes from here on, so no double step and no further en passant)
      if (row < 0 || row > 63 || !b[row] || b[row].toLowerCase() !== 'p') return false;
      for (const df of [-1, 1]) {
        if (f + df < 0 || f + df > 7) continue;
        const t = row + df,
          x = b[t];
        // a capture now: the pawn structure could change
        if (x && x.toLowerCase() === 'p' && colorOf(x) !== c) return false;
        guard[c].add(t);
      }
    }
    const near = (i) => {
      const out = [];
      for (let dr = -1; dr <= 1; dr++)
        for (let df = -1; df <= 1; df++) {
          const r = Math.floor(i / 8) + dr,
            f = (i % 8) + df;
          if ((dr || df) && r >= 0 && r <= 7 && f >= 0 && f <= 7) out.push(r * 8 + f);
        }
      return out;
    };
    const reach = {};
    for (const c of ['w', 'b']) {
      const king = b.indexOf(c === 'w' ? 'K' : 'k'),
        foe = other(c);
      if (king < 0) return false;
      const seen = new Set([king]),
        todo = [king];
      while (todo.length) {
        for (const j of near(todo.pop())) {
          if (seen.has(j) || guard[foe].has(j)) continue;
          const x = b[j];
          if (x && x.toLowerCase() === 'p') {
            if (colorOf(x) === c) continue;
            return false;
          } // an enemy pawn it could take
          seen.add(j);
          todo.push(j);
        }
      }
      reach[c] = seen;
    }
    if (shade == null) return true;
    // each side's bishops' squares; a diagonal step onto an enemy pawn is a capture that could change the pawns
    const sweep = {};
    for (const c of ['w', 'b']) {
      const seen = new Set(bishops[c]),
        todo = [...bishops[c]];
      while (todo.length) {
        const i = todo.pop();
        for (const j of near(i)) {
          if (j % 8 === i % 8 || Math.floor(j / 8) === Math.floor(i / 8) || seen.has(j)) continue;
          const x = b[j];
          if (x && x.toLowerCase() === 'p') {
            if (colorOf(x) === c) continue;
            return false;
          }
          seen.add(j);
          todo.push(j);
        }
      }
      sweep[c] = seen;
    }
    const checks = { w: [...reach.w].filter((i) => sweep.b.has(i)), b: [...reach.b].filter((i) => sweep.w.has(i)) };
    if (!checks.w.length && !checks.b.length) return true;
    for (const i of reach.w) if (reach.b.has(i) || near(i).some((j) => reach.b.has(j))) return false;
    for (const c of ['w', 'b'])
      for (const i of checks[c]) if (!near(i).some((j) => sqColor(j) !== shade && reach[c].has(j))) return false;
    return true;
  }

  // A position for repetition: the pieces, the side to move, the castling rights, and the en-passant square only when a
  // pawn of the side to move can take there
  const positionKey = (pos) => CC().fullFen(pos, { ep: 'legal' });

  // The end the position itself makes, in this order: checkmate, stalemate, insufficient material, a dead position
  // (locked pawns, or dead(): chasolver's answer, or a loaded game's own); null while play can go on
  function posEnd(pos, dead) {
    if (!CC().hasLegal(pos))
      return CC().inCheck(pos.b, pos.turn)
        ? { result: pos.turn === 'w' ? '0-1' : '1-0', reason: 'checkmate' }
        : { result: '1/2-1/2', reason: 'stalemate' };
    if (!canMate(pos, 'w') && !canMate(pos, 'b')) return { result: '1/2-1/2', reason: 'material' };
    if (lockedDead(pos) || (dead && dead())) return { result: '1/2-1/2', reason: 'dead' };
    return null;
  }
  const lastPos = (board) => (board.steps.length ? board.steps[board.steps.length - 1].pos : board.start.pos);
  // In the position after the board's last move: half, the half-moves since a capture or pawn move (from the FEN's), and
  // seen, how often the position has stood on the board, counted from the start
  function drawCounts(board) {
    const steps = board.steps,
      pos = lastPos(board);
    const half = CC().halfMoves(
      +board.fen.split(' ')[4] || 0,
      steps.map((s) => s.san),
    );
    const key = positionKey(pos);
    let seen = positionKey(board.start.pos) === key ? 1 : 0;
    for (const s of steps) if (positionKey(s.pos) === key) seen++;
    return { half, seen };
  }

  // chasolver's answers (DeadCore, through dead.jsx): (pos, color) → true when color can't mate by any legal sequence,
  // false when it can, null when not known (yet); read synchronously, so a game only ends on an answer already in
  let prover = null;
  const setProver = (fn) => {
    prover = fn || null;
  };
  // color proven unable to mate in the board's last position, or in any position before it on the line: a side that
  // can't mate stays unable after any legal move, so a proof outlives a later position's pending or undecided search
  function provenUnable(board, color) {
    if (board.game && board.game.online) return board.game.online.proven[color];
    if (!prover) return false;
    if (prover(board.start.pos, color) === true) return true;
    for (const s of board.steps) if (prover(s.pos, color) === true) return true;
    return false;
  }

  // The end of the game in the position after the board's last move, or null while it goes on. With claim (vs human) a
  // threefold repetition and the fifty-move rule only let the side to move claim a draw (claimable); the game ends by
  // itself at a fivefold repetition or after 75 moves, as FIDE's rules have it. Without, the 3 and 50 end it
  function outcome(board, claim) {
    const end = posEnd(lastPos(board), () => provenUnable(board, 'w') && provenUnable(board, 'b'));
    if (end) return end;
    const draw = (reason) => ({ result: '1/2-1/2', reason });
    const { half, seen } = drawCounts(board);
    if (claim) return half >= 150 ? draw('seventyfive') : seen >= 5 ? draw('fivefold') : null;
    if (half >= 100) return draw('fifty');
    return seen >= 3 ? draw('repetition') : null;
  }

  const TIME_CONTROLS = ['5+3', '10+0', '15+10', '30+0'];
  // games stored before 5+0 became 5+3 keep their clock
  const RETIRED_TCS = ['5+0'];
  const parseTc = (tc) => {
    const m = /^(\d+)\+(\d+)$/.exec(tc || '');
    return m ? { base: +m[1] * 60000, inc: +m[2] * 1000 } : null;
  };
  const B = () => window.BoardCore;
  const other = (side) => (side === 'w' ? 'b' : 'w');
  // how an online game ended without a result (game.online.ended), or undefined
  const endedOf = (b) => (b.game && b.game.online && b.game.online.ended) || undefined;
  const inProgress = (b) => !!(b && b.game && !b.game.result && !endedOf(b));
  const withGame = (b, game) => ({ ...b, game: { ...b.game, ...game } });
  const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  const today = () => B().today();

  const isSf = (b) => !!(b && b.game && b.game.mode === 'stockfish');
  const claims = (b) => !!(b && b.game && b.game.mode === 'human');
  // the steps before the game (none for a game from a start), and the game's own moves
  const fromOf = (b) => (b && b.game && b.game.from) || 0;
  const played = (b) => (b ? b.steps.length - fromOf(b) : 0);
  // a game that has begun: a move on the board, or every move taken back on a clock that has run since (clock.begun)
  const begun = (b) => !!(b && b.game && (played(b) || (b.game.clock && b.game.clock.begun)));
  // who played step j: the side to move before it, from the positions (a start may have Black to move)
  const moverOf = (b, j) => (j === 0 ? b.start.pos : b.steps[j - 1].pos).turn;
  const CLASSES = ['inaccuracy', 'mistake', 'blunder'];
  const UCI_RE = /^[a-h][1-8][a-h][1-8][qrbn]?$/;

  // A player's name as typed or stored (anything at all, then), fit to show: one line without the characters that turn
  // the text around them, at most NAME_MAX characters. '' for none: nothing to see in it, or PGN's ? and -, which the
  // replay reads as no name
  const NAME_MAX = 40;
  const clipName = (x) => Array.from(x).slice(0, NAME_MAX).join('');
  function cleanName(x) {
    if (typeof x !== 'string') return '';
    const line = x
      .replace(/\p{Cc}/gu, ' ')
      .replace(/[\u202a-\u202e\u2066-\u2069]/g, '')
      .replace(/\s+/g, ' ')
      .trim();
    const name = clipName(line).trim();
    return name === '?' || name === '-' || !name.replace(/[\s\p{Default_Ignorable_Code_Point}]/gu, '') ? '' : name;
  }
  // a game record's names, as { names }, or {} with none to keep. you: the player's side against Stockfish, else null
  function namesOf(names, you) {
    const n = names && typeof names === 'object' ? names : {},
      of = (side) => (you && side !== you ? '' : cleanName(n[side])),
      w = of('w'),
      b = of('b');
    return w || b ? { names: { w, b } } : {};
  }

  // A new game from the board's start: no moves yet, the clocks full and stopped (they start with the first move).
  // opts { mode: 'human' | 'stockfish', you: 'w' | 'b', keep, names, id, online } (vs human by default; you only against Stockfish; keep:
  // from the move shown, keeping the moves up to it, and dropping those after). names { w, b }: the players', either
  // left out or empty for none. id, online: an online game's own
  function start(board, tc, date, { mode = 'human', you = 'w', keep = false, names, id, online } = {}) {
    const n = keep ? board.upto + 1 : 0,
      t = parseTc(tc),
      b = { ...board, steps: board.steps.slice(0, n), upto: n - 1 };
    const clock = t ? { left: { w: t.base, b: t.base }, since: null, clk: [] } : null;
    const head = mode === 'stockfish' ? { mode, you: you === 'b' ? 'b' : 'w' } : { mode: 'human' };
    return {
      ...b,
      game: {
        ...head,
        id: id || newId(),
        tc: t ? tc : null,
        date: date || today(),
        clock,
        result: outcome(online ? { ...b, game: { online } } : { ...b, game: null }, mode !== 'stockfish'),
        ...(online ? { online } : {}),
        ...(n ? { from: n } : {}),
        ...namesOf(names, head.you),
        ...(head.you ? { critique: [], hints: [] } : {}),
      },
    };
  }

  // the side to move's time left at `now`; null without clocks
  function timeLeft(b, side, now) {
    const c = b.game && b.game.clock;
    if (!c) return null;
    return c.left[side] - (c.since != null && side === lastPos(b).turn && !b.game.result ? now - c.since : 0);
  }
  // the clock with the side to move charged up to `now`, and stopped
  const charged = (b, now) => {
    const c = b.game.clock,
      side = lastPos(b).turn;
    return { ...c, left: { ...c.left, [side]: timeLeft(b, side, now) }, since: null };
  };

  // The side to move out of time: a loss, or a draw when the other side can't mate (no mating material, or the prover
  // says so of this position or an earlier one). The board as it was otherwise
  function flag(b, now) {
    if (!inProgress(b) || !b.game.clock || b.game.clock.since == null) return b;
    const side = lastPos(b).turn;
    if (timeLeft(b, side, now) > 0) return b;
    const c = charged(b, now),
      opp = other(side);
    const pos = lastPos(b),
      dead = !canMate(pos, opp) || provenUnable(b, opp);
    const result = dead ? '1/2-1/2' : opp === 'w' ? '1-0' : '0-1';
    return withGame(b, { clock: { ...c, left: { ...c.left, [side]: 0 } }, result: { result, reason: 'time', side } });
  }

  // A move in the game, after its last move: the mover's clock is charged and gets the increment, the other side's starts
  function move(b, step, now) {
    if (!inProgress(b)) return b;
    const flagged = flag(b, now);
    if (flagged !== b) return flagged;
    const side = lastPos(b).turn,
      next = B().play(B().go(b, b.steps.length - 1), step);
    let clock = b.game.clock;
    if (clock) {
      const c = charged(b, now),
        left = c.left[side] + parseTc(b.game.tc).inc;
      clock = { left: { ...c.left, [side]: left }, since: now, clk: [...c.clk, left], begun: true };
    }
    const result = outcome(next, claims(b));
    if (result && clock) clock = { ...clock, since: null };
    return withGame(next, { clock, result });
  }

  // The game ended by an answer that came after its last move (the prover's, for this position or an earlier one: a
  // dead position stays dead after any legal move), with the side to move's clock charged to `now` and stopped; else
  // the board as it was
  function recheck(b, now) {
    if (!inProgress(b)) return b;
    const result = outcome(b, claims(b));
    if (!result) return b;
    let clock = b.game.clock && charged(b, now);
    // the time may have run out with no flag reported (an online game's)
    if (clock) clock = { ...clock, left: { w: Math.max(0, clock.left.w), b: Math.max(0, clock.left.b) } };
    return withGame(b, { clock, result });
  }

  // Whether a takeback can go at `now`: in a game in progress, with a move to take back (against Stockfish, one of the
  // player's), and time left on each clock once the increments of the moves taken back come off
  const canTakeback = (b, now, side) => takeback(b, now, side) !== b;

  // The last move taken back, while the game goes on: the time used stays used (a takeback never buys time), the move's
  // increment goes with it, and the side to move's clock runs on, every move taken back too (the game has begun). null when
  // the increment would take the mover's last time with it: refused, as a takeback never loses the game
  function takeOne(b, now) {
    const flagged = flag(b, now);
    if (flagged !== b) return flagged;
    const prev = { ...b, steps: b.steps.slice(0, -1), upto: b.steps.length - 2 };
    let clock = b.game.clock;
    if (clock) {
      const c = charged(b, now),
        mover = other(lastPos(b).turn),
        left = c.left[mover] - parseTc(b.game.tc).inc;
      if (left <= 0) return null;
      clock = {
        ...c,
        left: { ...c.left, [mover]: left },
        since: now,
        clk: c.clk.slice(0, -1),
      };
    }
    return withGame(prev, { clock });
  }
  // Against Stockfish, moves go until one of the player's has (its reply and the player's move, or just the player's move
  // while it thinks), so it is the player's turn again; their critique goes with them. A flag fall on the way ends it there.
  // So they do for `side`, whose player asked for it in an online game; else vs human the last move goes, whoever's.
  // The board as it was when there is nothing to take back, or it is refused (takeOne)
  function takeback(b, now, side) {
    if (!inProgress(b) || !played(b)) return b;
    const who = isSf(b) ? b.game.you : side;
    if (!who) return takeOne(b, now) || b;
    if (!b.steps.some((s, j) => j >= fromOf(b) && moverOf(b, j) === who)) return b;
    let x = b;
    for (;;) {
      const mine = moverOf(x, x.steps.length - 1) === who,
        y = takeOne(x, now);
      if (!y) return b;
      if (y.game.result) return y;
      x = y;
      if (mine) break;
    }
    if (!isSf(x)) return x;
    return withGame(x, { critique: x.game.critique.filter((c) => c.j < x.steps.length) });
  }

  // Stockfish's time for its move, which also rates the player's move before it: 3 s (at 2 s a borderline inaccuracy,
  // 7. Bc4 in a Four Knights, rated as fine), or with a clock a share of its time left (and half its increment) capped
  // there; at least 0.1 s, but never more than half its time left (the increment comes after the move), so it never
  // flags while it thinks
  const THINK_MS = 3000;
  function thinkMs(b, now) {
    const left = timeLeft(b, other(b.game.you), now);
    if (left == null) return THINK_MS;
    const share = Math.max(100, Math.min(THINK_MS, left / 30 + parseTc(b.game.tc).inc / 2));
    return Math.max(1, Math.round(Math.min(share, left / 2)));
  }

  // A player's move in a Stockfish game, rated from the search before it and Stockfish's search after it ({ cp, depth },
  // White's point of view): the classification (AnalysisCore.rateMove's), or null when the searches are too shallow to
  // say. Both at MIN_RATED_DEPTH rate any move; short of it (a slow engine: Stockfish's 3 s reply reached depth 12 in
  // WebKit on GitHub Actions, the asm.js engine less), a blunder losing BIG_LOSS_CP or more (about a piece, a mate) still
  // counts once both reach SHALLOW_DEPTH, as a hanging queen is plain at any depth while a borderline inaccuracy isn't
  const MIN_RATED_DEPTH = 15,
    SHALLOW_DEPTH = 8,
    BIG_LOSS_CP = 300;
  function rateMove({ before, after, you, playedIsBest, isCheckmate }) {
    if (!before || !after || before.cp == null || after.cp == null) return null;
    const depth = Math.min(before.depth || 0, after.depth || 0);
    if (depth < SHALLOW_DEPTH) return null;
    const r = window.AnalysisCore.rateMove({
      bestEval: before.cp,
      currentEval: after.cp,
      isWhite: you === 'w',
      playedIsBest,
      isCheckmate,
    });
    if (depth >= MIN_RATED_DEPTH || (r.classification === 'blunder' && r.evalLoss >= BIG_LOSS_CP))
      return r.classification;
    return null;
  }

  // The board with a player's move flagged ({ j, cls, best, text }; text, critiqueText's line, is optional): only in a
  // Stockfish game, for a step still on the board that the player played, once per step; the board as it was otherwise.
  // A rating that lands after the end still counts
  const TEXT_MAX = 120,
    entry = (c) => ({
      j: c.j,
      cls: c.cls,
      best: c.best,
      ...(typeof c.text === 'string' && c.text && c.text.length <= TEXT_MAX ? { text: c.text } : {}),
    });
  function addCritique(b, e) {
    if (
      !isSf(b) ||
      !e ||
      !Number.isInteger(e.j) ||
      e.j < fromOf(b) ||
      e.j >= b.steps.length ||
      moverOf(b, e.j) !== b.game.you
    )
      return b;
    if (!CLASSES.includes(e.cls) || b.game.critique.some((c) => c.j === e.j)) return b;
    return withGame(b, { critique: [...b.game.critique, entry(e)] });
  }

  // Hints: a Stockfish game gives the player HINTS of them, each Stockfish's best move in a position where they are to
  // move. hintFor: the hint already had for the position on the board (a game at its last move, the player to move), so
  // asking again costs nothing; hintsLeft: how many are left; addHint: the board with one more, for step j (the move the
  // hint is for, the board's steps.length) and best (UCI), or the board as it was when none are left, the game is over, it
  // isn't the player's turn or the position has one already
  const HINTS = 3;
  const hintsOf = (b) => (isSf(b) && Array.isArray(b.game.hints) ? b.game.hints : []);
  function hintsLeft(b) {
    return isSf(b) ? Math.max(0, HINTS - hintsOf(b).length) : 0;
  }
  function hintFor(b) {
    if (!isSf(b)) return null;
    const j = b.steps.length,
      at = j ? b.steps[j - 1].pos : b.start.pos,
      key = positionKey(at);
    // a hint had here before a takeback counts again only in the same position
    for (let k = hintsOf(b).length - 1; k >= 0; k--) {
      const h = b.game.hints[k];
      if (h.j === j && h.fen === key) return CC().applyUci(at, h.best) ? h : null;
    }
    return null;
  }
  function addHint(b, j, best) {
    if (
      !inProgress(b) ||
      !hintsLeft(b) ||
      j !== b.steps.length ||
      moverOf(b, j) !== b.game.you ||
      typeof best !== 'string' ||
      !UCI_RE.test(best)
    )
      return b;
    const h = hintFor(b);
    if (h && h.best === best) return b;
    return withGame(b, { hints: [...hintsOf(b), { j, fen: positionKey(j ? b.steps[j - 1].pos : b.start.pos), best }] });
  }

  // A draw the player's own move made against Stockfish (the result's reason), or null: no search follows it, so the move
  // is rated from the search before it and the draw's eval (0). Checkmate isn't one: the player won
  const DRAWN_BY = {
    stalemate: 'that stalemates',
    material: 'that leaves too little material to mate',
    dead: 'that leaves no way to mate',
    repetition: 'that repeats the position, a draw',
    fivefold: 'that repeats the position, a draw',
    fifty: 'that draws by the fifty-move rule',
    seventyfive: 'that draws by the 75-move rule',
  };
  function drawnByYou(b) {
    if (!isSf(b) || !b.game.result || !played(b)) return null;
    const why = b.game.result.reason;
    return DRAWN_BY[why] && moverOf(b, b.steps.length - 1) === b.game.you ? why : null;
  }

  // A short line on why the player's move was bad, without the better move: pos the position after it, pv Stockfish's reply
  // line (UCI). A move that drew the game (drawn, drawnByYou's reason) says how; when the line's first four plies win the
  // player's material net, the most valuable piece taken is named; else a mate against the player; else a line for the class
  const VALUE = { p: 1, n: 3, b: 3, r: 5, q: 9 };
  const PIECE = { p: 'a pawn', n: 'the knight', b: 'the bishop', r: 'the rook', q: 'the queen' };
  function critiqueText(pos, pv, you, cls, mateAgainst, drawn) {
    if (drawn && DRAWN_BY[drawn]) return DRAWN_BY[drawn];
    let p = pos,
      lost = 0,
      won = 0,
      top = null;
    for (const u of (pv || []).slice(0, 4)) {
      const m = /^([a-h][1-8])([a-h][1-8])/.exec(u || ''),
        r = m && CC().applyUci(p, u);
      if (!r) break;
      const from = CC().sqIndex(m[1]),
        to = CC().sqIndex(m[2]),
        mover = p.b[from];
      // en passant: a pawn moving sideways onto an empty square; a Chess960 castle (king takes its own rook) takes nothing
      const taken = p.b[to]
        ? colorOf(p.b[to]) === colorOf(mover)
          ? null
          : p.b[to]
        : mover.toLowerCase() === 'p' && from % 8 !== to % 8
          ? p.turn === 'w'
            ? 'p'
            : 'P'
          : null;
      if (taken) {
        const t = taken.toLowerCase(),
          v = VALUE[t] || 0;
        if (colorOf(taken) === you) {
          lost += v;
          if (!top || v > VALUE[top]) top = t;
        } else won += v;
      }
      p = r.pos;
    }
    if (lost > won && top) return 'that drops ' + PIECE[top];
    if (mateAgainst) return 'that allows mate';
    return (
      { inaccuracy: 'there was a better move', mistake: 'that gives Stockfish the edge', blunder: 'that should lose' }[
        cls
      ] || ''
    );
  }

  // The side to move resigns, or `side` (against Stockfish the player can resign while it thinks). Each way to end the
  // game by hand comes after a flag that has already fallen: that game was lost on time
  function resign(b, now, side = lastPos(b).turn) {
    if (!inProgress(b)) return b;
    const flagged = flag(b, now);
    if (flagged !== b) return flagged;
    return withGame(b, {
      clock: b.game.clock && charged(b, now),
      result: { result: side === 'w' ? '0-1' : '1-0', reason: 'resign', side },
    });
  }

  // A draw both players agree to
  function agreeDraw(b, now) {
    if (!inProgress(b)) return b;
    const flagged = flag(b, now);
    if (flagged !== b) return flagged;
    return withGame(b, { clock: b.game.clock && charged(b, now), result: { result: '1/2-1/2', reason: 'agreement' } });
  }

  // `side` left an online game, and the other player, who stayed, takes the win or (win false) calls it a draw
  function leave(b, now, side, win) {
    if (!inProgress(b)) return b;
    const flagged = flag(b, now);
    if (flagged !== b) return flagged;
    return withGame(b, {
      clock: b.game.clock && charged(b, now),
      result: { result: !win ? '1/2-1/2' : side === 'w' ? '0-1' : '1-0', reason: 'left', side },
    });
  }

  // An online game lost on time, once both browsers have proven that the winner couldn't have mated: a draw
  function lateDraw(b) {
    const r = b.game && b.game.result;
    if (!r || r.reason !== 'time' || r.result === '1/2-1/2' || !provenUnable(b, other(r.side))) return b;
    return withGame(b, { result: { ...r, result: '1/2-1/2' } });
  }

  // An online game that ends here without a result: 'gone' (it can't be rejoined), or how its room ended it (ENDED).
  // Its clock stops as it stood; a board without such a game in progress stays as it was
  function endOnline(b, why) {
    if (!inProgress(b) || !b.game.online) return b;
    const clock = b.game.clock && { ...b.game.clock, since: null };
    return withGame(b, { clock, online: { ...b.game.online, ended: why } });
  }

  // The draw the side to move can claim in a vs-human game in progress: 'repetition' (the position on the board three
  // times) or 'fifty' (fifty moves each without a capture or pawn move); null when there's none
  function claimable(b) {
    if (!inProgress(b) || !claims(b)) return null;
    const { half, seen } = drawCounts(b);
    return seen >= 3 ? 'repetition' : half >= 100 ? 'fifty' : null;
  }
  // The fifty-move rule in a loaded game or on the free board, from a position's full FEN (its half-move clock) and the
  // position: { head, note } once the side to move can claim a draw (100 plies without a capture or pawn move: Stockfish
  // scores it a draw too) or the game is drawn by itself (150); null before, or when the position is checkmate or
  // stalemate, which ends the game first
  function fiftyRule(fen, pos) {
    const half = +String(fen).split(' ')[4];
    if (!(half >= 100) || !CC().hasLegal(pos)) return null;
    const moves = `${Math.floor(half / 2)} moves without a capture or pawn move`;
    if (half >= 150) return { head: '75-move rule · ½–½', note: `${moves}: the game is drawn by itself (FIDE 9.6.2)` };
    return {
      head: 'Fifty-move rule',
      note: `${moves}: the side to move can claim a draw (FIDE 9.3). The engine scores it a draw unless a capture or pawn move does better`,
    };
  }
  // The draw claimed; the board as it was when there's none to claim
  function claimDraw(b, now) {
    const reason = claimable(b);
    if (!reason) return b;
    const flagged = flag(b, now);
    if (flagged !== b) return flagged;
    return withGame(b, { clock: b.game.clock && charged(b, now), result: { result: '1/2-1/2', reason } });
  }

  // The result for people: the score and why
  const NAME = { w: 'White', b: 'Black' };
  // a game's players: the names they gave, else White and Black, or "You" and "Stockfish 19" against Stockfish
  const playerName = (g, side) =>
    (g && g.names && g.names[side]) ||
    (g && g.mode === 'stockfish' ? (side === g.you ? 'You' : 'Stockfish 19') : NAME[side]);
  // both of them, White first ("Anna – Ben"); null when nobody gave a name
  const playersText = (g) => (g && g.names ? `${playerName(g, 'w')} – ${playerName(g, 'b')}` : null);
  // where a board (its game, if it has one) started from, for a note ("from after 12. Nf3"); long: as a sentence's
  // start ("From the position after 12. Nf3"). A Chess960 board names its position by number ("from Chess960 #612"),
  // 518 too, or "a Chess960 position" when the number isn't known
  function fromText(b, { long = false } = {}) {
    const g = b.game,
      c = b.chess960,
      t =
        g && g.from
          ? (long ? 'the position after ' : 'after ') + window.BoardCore.label(b, g.from - 1)
          : Number.isInteger(c)
            ? `Chess960 #${c}`
            : c === true
              ? 'a Chess960 position'
              : b.fen === window.ChessCore.START_FEN
                ? 'the starting position'
                : 'a set-up position';
    return (long ? 'From ' : 'from ') + t;
  }
  function resultText(r) {
    const score = { '1-0': '1–0', '0-1': '0–1', '1/2-1/2': '½–½' }[r.result];
    const why = {
      checkmate: 'Checkmate',
      stalemate: 'Stalemate',
      repetition: 'Draw by threefold repetition',
      fifty: 'Draw by the fifty-move rule',
      fivefold: 'Draw by fivefold repetition',
      seventyfive: 'Draw by the 75-move rule',
      material: 'Draw: neither side can mate',
      dead: 'Draw: dead position, neither side can mate',
      agreement: 'Draw by agreement',
      resign: `${NAME[r.side]} resigned`,
      left: `${r.result === '1/2-1/2' ? 'Draw: ' : ''}${NAME[r.side]} left the game`,
      time:
        r.result === '1/2-1/2'
          ? `${NAME[r.side]}’s flag fell, but ${NAME[other(r.side)]} can’t mate`
          : `${NAME[r.side]}’s flag fell`,
    }[r.reason];
    return { score, why };
  }

  // How an online game ended without a result, in full and in short
  const ENDED = {
    cancelled: ['Game cancelled', 'Cancelled'],
    mismatch: ['The two pages disagreed about the position', 'Stopped'],
    gone: ['It can’t be rejoined: its room has closed, or this browser has lost its seat', 'Unfinished'],
  };
  const NO_RESULT = 'No result';
  const endedText = (ended) => ({ score: NO_RESULT, why: ENDED[ended][0] });

  // The Moves list's last word, { score, why } in short, or null while the game goes on. Given a game's result (r), that;
  // or how an online game ended without one (ended), that; else the final position's own end (pos, its last position; dead: chasolver found it dead): checkmate, stalemate, then
  // a dead position, as FIDE's rules end a game at the first. With pgn (a loaded game's Result and Termination), the
  // position's end where it gives that result, else the Termination's words, else who won
  function ending({ r, ended, pos, dead, pgn }) {
    if (!r && ended) return { score: NO_RESULT, why: ENDED[ended][1] };
    const SHORT = {
      checkmate: 'Checkmate',
      stalemate: 'Stalemate',
      repetition: 'Threefold repetition',
      fifty: 'Fifty-move rule',
      fivefold: 'Fivefold repetition',
      seventyfive: '75-move rule',
      material: 'Insufficient material',
      dead: 'Dead position',
      agreement: 'Draw agreed',
    };
    const words = (x) => ({
      score: resultText(x).score,
      why:
        x.reason === 'resign'
          ? `${NAME[x.side]} resigned`
          : x.reason === 'time'
            ? `${NAME[x.side]}’s flag fell`
            : x.reason === 'left'
              ? `${x.result === '1/2-1/2' ? 'Draw: ' : ''}${NAME[x.side]} left`
              : SHORT[x.reason],
    });
    if (r) return words(r);
    const own = pos ? posEnd(pos, () => !!dead) : null;
    const res = pgn && pgn.result;
    if (!res || res === '*' || (own && own.result === res)) return own && words(own);
    const t = String(pgn.termination || ''),
      loser = res === '1-0' ? 'b' : 'w';
    // the reason this page's own games write (PlayCore.pgn's Termination), in its words
    const said = Object.values(SHORT).find((w) => w.toLowerCase() === t.trim().toLowerCase());
    if (said) return { score: resultText({ result: res }).score, why: said };
    const why =
      res === '1/2-1/2'
        ? /agree/i.test(t)
          ? 'Draw agreed'
          : /repetition/i.test(t)
            ? 'Repetition'
            : /time|flag/i.test(t)
              ? 'Time forfeit'
              : /^Draw: (White|Black) left$/.test(t)
                ? t
                : 'Draw'
        : /resign/i.test(t)
          ? `${NAME[loser]} resigned`
          : /time|flag/i.test(t)
            ? `${NAME[loser]}’s flag fell`
            : /abandon|^(White|Black) left$/i.test(t)
              ? `${NAME[loser]} left`
              : `${NAME[other(loser)]} wins`;
    return { score: resultText({ result: res }).score, why };
  }

  // a stored game's online record, or null. Its code has the letters of online-room.js's CODE_RE
  function onlineOf(o) {
    if (!o || typeof o !== 'object' || typeof o.code !== 'string') return null;
    if (!/^[2-9a-hjkmnp-z]{10}$/.test(o.code) || !Number.isInteger(o.g) || o.g < 0) return null;
    if ((o.you !== 'w' && o.you !== 'b') || !o.proven || typeof o.proven !== 'object') return null;
    const ended = Object.hasOwn(ENDED, o.ended) ? { ended: o.ended } : {};
    return { code: o.code, g: o.g, you: o.you, proven: { w: o.proven.w === true, b: o.proven.b === true }, ...ended };
  }

  // The game as it is left at `now` (for My games): the side to move charged up to then and its clock stopped, or its flag
  // fallen; the board as it was when no clock runs
  function pause(b, now) {
    if (!inProgress(b) || !b.game.clock || b.game.clock.since == null) return b;
    const flagged = flag(b, now);
    return flagged !== b ? flagged : withGame(b, { clock: charged(b, now) });
  }

  // The side to move's clock running from `now` (a game opened from My games), in a game in progress with moves whose
  // clocks are stopped; the board as it was otherwise. Not an online game's: its room runs that
  function runClock(b, now) {
    const c = b && b.game && b.game.clock;
    if (!inProgress(b) || b.game.online || !c || c.since != null || !begun(b)) return b;
    return withGame(b, { clock: { ...c, since: now } });
  }

  // A stored game back on its board (BoardCore.restore): whatever localStorage held, a game that plays on. Given `now` (a
  // reload) the side to move's clock runs on from its stored start, so the time away is charged (and its flag may have
  // fallen meanwhile), or from `now` when the stored start isn't one to trust; without, the clocks are stopped. clk
  // fits the moves, and the result comes from the moves unless it was a resignation, a flag fall, an agreed draw, a
  // claimed draw the moves still allow or a dead position (the prover's cache is empty after a reload), each with the
  // score its reason gives (a resignation or flag fall loses for `side`; a flag fall can be a draw). A game stored
  // without an id gets one. An online game's clock stays stopped: its room says how long the time away was
  function resume(board, g, now) {
    if (!g || typeof g !== 'object' || (g.mode !== 'human' && g.mode !== 'stockfish')) return board;
    const tc = TIME_CONTROLS.includes(g.tc) || RETIRED_TCS.includes(g.tc) ? g.tc : null,
      t = parseTc(tc),
      n = board.steps.length;
    // the moves before the game, at most all of them; m the game's own
    const from = Number.isInteger(g.from) && g.from > 0 ? Math.min(g.from, n) : 0,
      m = n - from,
      at = from ? { from } : {},
      online = g.mode === 'human' ? onlineOf(g.online) : null;
    let clock = null;
    if (t) {
      const c = g.clock || {},
        ms = (x) => (Number.isFinite(x) ? Math.max(0, x) : t.base);
      const since =
        online || !Number.isFinite(now) || !(m || c.begun === true)
          ? null
          : Number.isFinite(c.since) && c.since > 0 && c.since <= now
            ? c.since
            : now;
      clock = {
        left: { w: ms(c.left && c.left.w), b: ms(c.left && c.left.b) },
        since,
        clk: (Array.isArray(c.clk) ? c.clk : []).filter(Number.isFinite).slice(0, m),
        ...(c.begun === true || m ? { begun: true } : {}),
      };
    }
    const human = g.mode === 'human',
      claimed = human && { ...board, game: { mode: 'human', ...at } };
    const r = g.result && typeof g.result === 'object' ? g.result : null,
      lost = r && (r.side === 'w' ? '0-1' : r.side === 'b' ? '1-0' : null),
      kept = !r
        ? null
        : (r.reason === 'agreement' || r.reason === 'dead') && r.result === '1/2-1/2'
          ? { result: r.result, reason: r.reason }
          : human && r.result === '1/2-1/2' && r.reason === claimable(claimed)
            ? { result: r.result, reason: r.reason }
            : (['resign', 'time'].includes(r.reason) || (online && r.reason === 'left')) &&
                lost &&
                (r.result === lost || (r.reason !== 'resign' && r.result === '1/2-1/2'))
              ? { result: r.result, reason: r.reason, side: r.side }
              : null;
    const result = kept || outcome(online ? { ...board, game: { online } } : board, human);
    if (result && clock) clock = { ...clock, since: null };
    const b = result || (online && online.ended) ? board : B().go(board, n - 1);
    const id = typeof g.id === 'string' && /^[\w-]{1,40}$/.test(g.id) ? g.id : newId();
    const date = typeof g.date === 'string' && /^\d{4}\.\d\d\.\d\d$/.test(g.date) ? g.date : today();
    if (human) {
      const more = online ? { online } : {};
      return { ...b, game: { mode: 'human', id, tc, date, clock, result, ...at, ...namesOf(g.names, null), ...more } };
    }
    // a flagged move must still be one of the player's on the board, once each
    const you = g.you === 'b' ? 'b' : 'w',
      seen = new Set();
    const critique = (Array.isArray(g.critique) ? g.critique : [])
      .filter(
        (c) =>
          c &&
          Number.isInteger(c.j) &&
          c.j >= from &&
          c.j < n &&
          moverOf(board, c.j) === you &&
          CLASSES.includes(c.cls) &&
          typeof c.best === 'string' &&
          UCI_RE.test(c.best) &&
          !seen.has(c.j) &&
          seen.add(c.j),
      )
      .map(entry);
    const hints = (Array.isArray(g.hints) ? g.hints : [])
      .filter(
        (h) =>
          h &&
          Number.isInteger(h.j) &&
          h.j >= from &&
          typeof h.best === 'string' &&
          UCI_RE.test(h.best) &&
          typeof h.fen === 'string' &&
          h.fen.length <= 100,
      )
      .slice(0, HINTS)
      .map((h) => ({ j: h.j, fen: h.fen, best: h.best }));
    return {
      ...b,
      game: { mode: 'stockfish', you, id, tc, date, clock, result, ...at, ...namesOf(g.names, you), critique, hints },
    };
  }

  // The game as a PGN (for saving, step 4 of the free-board design): the result, the start when it isn't the standard
  // one, the time control and each move's clock
  function pgn(b) {
    const g = b.game,
      t = parseTc(g.tc),
      res = g.result ? g.result.result : '*';
    const sf = g.mode === 'stockfish';
    const tags = [
      ['Event', sf ? 'Play vs computer' : g.online ? 'Play online' : 'Play vs human'],
      ['Site', 'chess-replay'],
      ['Date', g.date],
      ['White', playerName(g, 'w')],
      ['Black', playerName(g, 'b')],
      ['Result', res],
    ];
    const more = [];
    if (t) more.push(['TimeControl', `${t.base / 1000}+${t.inc / 1000}`]);
    // the reason in the words ending() reads back (a resigned game reopened says who resigned, a claimed draw why); a
    // flag fall as PGN's own 'time forfeit'
    if (g.result) more.push(['Termination', g.result.reason === 'time' ? 'time forfeit' : ending({ r: g.result }).why]);
    // clk has the game's own moves, from step `from` on, in ms; written as an annotated game's are (ChessCore.pgnClk: tenths kept wherever the clock has them)
    const f = fromOf(b),
      has = (j) => !!t && j >= f && g.clock.clk[j - f] != null;
    return B().pgnOf(b, tags, res, {
      more,
      after: (j) => (has(j) ? `{[%clk ${window.ChessCore.pgnClk(Math.max(0, g.clock.clk[j - f]) / 1000)}]}` : ''),
    });
  }

  window.PlayCore = {
    canMate,
    lockedDead,
    positionKey,
    outcome,
    TIME_CONTROLS,
    parseTc,
    NAME_MAX,
    cleanName,
    clipName,
    start,
    inProgress,
    played,
    begun,
    move,
    canTakeback,
    takeback,
    thinkMs,
    rateMove,
    addCritique,
    critiqueText,
    drawnByYou,
    HINTS,
    hintsLeft,
    hintFor,
    addHint,
    resign,
    agreeDraw,
    leave,
    lateDraw,
    endOnline,
    claimable,
    claimDraw,
    fiftyRule,
    flag,
    recheck,
    setProver,
    pause,
    runClock,
    timeLeft,
    resultText,
    playerName,
    playersText,
    fromText,
    endedText,
    ending,
    resume,
    pgn,
  };
})();
