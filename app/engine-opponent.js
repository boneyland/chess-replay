// Stockfish's side of a game against it (Play vs computer): what it searches and when, when its reply lands, how the
// player's moves are rated, and the player's hints. While the player is to move it searches the position at 'own' priority
// (the engine is idle then); the player's move stops that search, and the new position is searched at 'play' priority for
// Stockfish's reply, played through PlayCore.move. The player's move is rated from the two searches, and a flagged one
// joins the critique in the same change. A result lands only on the board it was searched for (the same game, the same
// moves, still going on): a takeback, a resign, a new game or leaving the board cancels the searches and drops what they
// find. It knows no React: the page tells it the board shown (update) and draws what it says (get, onChange);
// useEngineOpponent in free-board.jsx does both
(function () {
  const A = window.AnalysisCore,
    B = window.BoardCore,
    CC = window.ChessCore,
    P = window.PlayCore;

  // Stockfish's reply lands no sooner than this after the player's move, so it reads as a reply rather than a jump
  // (within its think time, which the pause shares as it runs on Stockfish's clock: a low clock skips it)
  const REPLY_PAUSE_MS = 600;
  // the search of the position the player is to move in, the "before" of their move: long enough to rate it, then it stops
  // rather than run the CPU (a phone's battery) for as long as they think; their move stops it sooner. Whether the two
  // searches are deep enough to rate the move is PlayCore.rateMove's call. Neither it nor Stockfish's reply has a depth
  // limit: a capped depth ends an endgame search at once, short of a deep mate
  const BEFORE_SEARCH = { depth: null, movetimeMs: 5000 };

  // every move on the board, the ones after the move shown too (B.ucis(b) stops at that one)
  const allMoves = (b) => B.ucis(b, b.steps.length);
  const lastPos = (b) => (b.steps.length ? b.steps[b.steps.length - 1].pos : b.start.pos);
  const lineKey = (b, moves) => (b.game ? b.game.id : '') + '|' + moves.join(' ');
  // the position a hint is for: the one shown, so stepping back drops it
  const hintKey = (b) => (b.game ? b.game.id : '') + '|' + b.fen + '|' + B.ucis(b).join(' ');

  // The board with its last move, the player's, in the critique when it is a flagged one (addCritique takes no other). before and after: the searches
  // around it (White's point of view); drawn: PlayCore.drawnByYou's reason
  function rated(b, before, after, drawn) {
    const j = b.steps.length - 1,
      played = b.steps[j],
      best = before && A.bestOf(before),
      you = b.game.you;
    if (!played || !best) return b;
    const cls = P.rateMove({
      before,
      after,
      you,
      playedIsBest: played.uci === best,
      isCheckmate: played.san.endsWith('#'),
    });
    const mated = (you === 'w' ? after.cp : -after.cp) <= -CC.MATE_MIN;
    return P.addCritique(b, { j, cls, best, text: P.critiqueText(played.pos, after.pv, you, cls, mated, drawn) });
  }

  // getEngine(): a promise of the SFEngine, rejected when it can't start
  // now(): a time in ms; after(ms, fn): calls fn once after ms, unless the function it returns is called first
  // commit(board): shows and stores it
  function create({ getEngine, now, after, commit }) {
    let board = null, // the board shown (null before the first update and after stop)
      key = null, // its game, moves and whether Stockfish plays on it
      turn = null, // what goes on for that key: { live, handle, unwait }
      before = null, // the "before" search of the position the player last moved from: { key, promise, again }
      down = null, // why Stockfish can't answer: 'unavailable', 'stopped'
      hintAt = null, // where a hint is being looked for: { key, failed }
      view = { down: null, hint: null };
    const subs = new Set();

    // the view as it is now, told only when something in it changed
    function show() {
      const next = {
        down,
        hint: board && hintAt && hintAt.key === hintKey(board) ? (hintAt.failed ? 'failed' : 'wait') : null,
      };
      if (next.down === view.down && next.hint === view.hint) return;
      view = next;
      subs.forEach((f) => f(view));
    }
    function setDown(why) {
      down = why;
      show();
    }

    function halt() {
      if (!turn) return;
      turn.live = false;
      if (turn.unwait) turn.unwait();
      if (turn.handle) turn.handle.cancel();
      turn = null;
    }
    // the engine for this turn, or null once the turn is over or when the engine can't start
    async function engineFor(me) {
      try {
        const eng = await getEngine();
        return me.live ? eng : null;
      } catch (e) {
        if (me.live) setDown('unavailable');
        return null;
      }
    }

    // what the board shown asks of Stockfish, in place of what went on before
    function begin() {
      halt();
      down = null;
      const me = (turn = { live: true, handle: null, unwait: null });
      if (!playing(board)) drawnMove(me);
      else if (lastPos(board).turn === board.game.you) beforeSearch(me);
      else reply(me);
    }
    const playing = (b) => !!b.game && b.game.mode === 'stockfish' && P.inProgress(b);

    // A player's move that drew the game (stalemate, repetition…) gets no reply search: it is rated from the search before
    // it, which the move stopped, against the draw's 0
    async function drawnMove(me) {
      const c = before,
        drawn = P.drawnByYou(board);
      before = null;
      if (!drawn || !c || c.key !== lineKey(board, allMoves(board).slice(0, -1))) return;
      const bf = await c.promise;
      if (!me.live || !bf) return;
      const next = rated(board, bf, { cp: 0, depth: bf.depth, pv: [] }, drawn);
      if (next !== board) commit(next);
    }

    // The player is to move. The search is stopped by their move (or a takeback); its last complete depth is what the move
    // is rated against. again(): a new search in its place (a hint asked after one that found no move)
    function beforeSearch(me) {
      const moves = allMoves(board),
        fen = board.fen;
      const search = async () => {
        const eng = await engineFor(me);
        if (!eng) return null;
        me.handle = eng.search({ moves, fen, ...BEFORE_SEARCH, priority: 'own' });
        return me.handle.promise;
      };
      const c = { key: lineKey(board, moves), promise: search() };
      c.again = () => (c.promise = search());
      before = c;
    }

    async function reply(me) {
      const movedAt = now(),
        moves = allMoves(board),
        fen = board.fen;
      // kept (not cleared) for a run again on the same moves, Try again's, which would otherwise leave the move unrated
      const prior = before && before.key === lineKey(board, moves.slice(0, -1)) ? before.promise : null;
      const eng = await engineFor(me);
      if (!eng) return;
      const startAt = now(),
        think = P.thinkMs(board, startAt);
      me.handle = eng.search({ moves, fen, depth: null, movetimeMs: think, priority: 'play' });
      const r = await me.handle.promise,
        bf = prior ? await prior : null;
      if (!me.live) return;
      if (!r || !r.best) return setDown('stopped');
      // the pause runs on Stockfish's clock, so it ends by the think time's end: with a clock low (+0) none at all
      const wait = Math.min(movedAt + REPLY_PAUSE_MS, startAt + think) - now();
      // (halt cancels it, so nothing goes on after it once the turn is over)
      if (wait > 0) await new Promise((res) => (me.unwait = after(wait, res)));
      const step = CC.stepFromUci(lastPos(board), r.best);
      if (!step) return setDown('stopped');
      commit(P.move(rated(board, bf, r), step, now()));
    }

    // Stockfish's best move where the player is to move, from the "before" search (it ends within BEFORE_SEARCH's 5 s), or
    // from a new one when it found none (Stockfish was down: Hint again asks afresh), or null when there is none (not the
    // player's turn, Stockfish down)
    async function bestHere() {
      const c = before;
      if (!board || !playing(board) || !c || c.key !== lineKey(board, allMoves(board))) return null;
      let best = A.bestOf(await c.promise);
      if (!best && before === c) {
        best = A.bestOf(await c.again());
        // Stockfish answered after all: its "can't run" note goes
        if (best && before === c) setDown(null);
      }
      // a search put in its place meanwhile (Try again) answers instead: this one's null was its stop
      return best || before === c ? best : bestHere();
    }

    async function hint() {
      if (!board) return;
      const k = hintKey(board);
      hintAt = { key: k };
      show();
      const best = await bestHere();
      // the position (or the game: Play again) changed while it looked, or the board was left: the hint is dropped, and
      // Hint can be asked again back there
      if (!board || hintKey(board) !== k) {
        if (hintAt && hintAt.key === k) hintAt = null;
        return;
      }
      const next = best ? P.addHint(board, board.steps.length, best) : board,
        had = next !== board;
      hintAt = had ? null : { key: k, failed: true };
      show();
      if (had) commit(next);
    }

    // The board shown now. Only another game, other moves or the game's end change what Stockfish does: stepping through
    // the moves, a hint or a flagged move don't
    function update(b) {
      board = b;
      const k = (playing(b) ? 'on|' : 'off|') + lineKey(b, allMoves(b));
      if (k !== key) {
        key = k;
        begin();
      }
      show();
    }

    return {
      update,
      // Try again: asks Stockfish afresh (a stopped engine restarts on the next getEngine()), so a player whose Stockfish
      // dies before its first move, with nothing to take back, needn't resign
      retry() {
        if (!board) return;
        begin();
        show();
      },
      // the hint joins the game (PlayCore.addHint) when it is found; until then get().hint says how it goes
      hint,
      // the board is left: nothing found from here on lands
      stop() {
        halt();
        board = key = before = down = hintAt = null;
        show();
      },
      // { down: null | 'unavailable' | 'stopped', hint: null | 'wait' | 'failed' }, the same object until one changes
      get: () => view,
      onChange: (f) => {
        subs.add(f);
        return () => void subs.delete(f);
      },
    };
  }

  window.EngineOpponent = { create };
})();
