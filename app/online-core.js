// Online play: a room's list (docs/spec/online-play.md) as the games played in it. The room server numbers and times the
// two pages' messages and knows no chess; each page puts the same list through these rules, so both have the same boards,
// clocks and results. So nothing here reads the time, the settings or this browser's own prover: every time is an
// entry's `at`, and every proof is one that both pages have sent. A message that no longer fits (made for another
// position, an offer that is gone, nonsense) is ignored. Pure: states are never mutated.
// A state is { code, n: the last entry read, entries, players: [{ name, rules }, null until the friend joins], setup:
// { tc, side: the creator's, board }, games: [{ board, white: White's seat, at: its start, rev, moved, both, ended,
// proofs }], offers: each seat's open offer ({ n, what }) or null, away: since when each is away, or null, back: when
// each last came back, over: the server was told that the game ended, told: and that the pages disagree, broken }. A
// game's rev is the n of the last entry that changed its board, which a move names, so one made for another position
// is known; moved: the same for each seat, the n of its own last one (a takeback is both's), which a draw offer is
// measured against; both: both sides have moved, so it can't be cancelled any more; ended: null, 'result' or
// 'cancelled'. broken: null, 'setup' (one that doesn't read), 'version' (the pages' rules differ) or 'mismatch' (their
// boards do).
(function () {
  const B = () => window.BoardCore,
    CC = () => window.ChessCore,
    P = () => window.PlayCore;

  // The version of these rules and of PlayCore's, compared when the friend joins: raised by any change that makes the
  // same list give another game (tests/online-core.test.cjs has one that says so)
  const RULES = '1';
  // the opponent has to be away this long before the win or a draw can be claimed
  const AWAY_CLAIM_MS = 5 * 60e3;
  // a setup's size limit as JSON (the server takes 4096 bytes, the names and the rest included)
  const SETUP_MAX = 3000;

  const last = (list) => list[list.length - 1];
  const lastPos = (b) => (b.steps.length ? last(b.steps).pos : b.start.pos);
  const posAt = (b, j) => (j < 0 ? b.start.pos : b.steps[j].pos);
  const isObject = (x) => !!x && typeof x === 'object' && !Array.isArray(x);

  // the current game, or null (before the friend joins, or when none could start)
  const game = (s) => last(s.games) || null;
  // the game a message names, whatever it names it by; undefined for none
  const gameAt = (s, i) => (Number.isInteger(i) ? s.games[i] : undefined);
  // a seat's side in the current game
  const sideOf = (s, seat) => (game(s) && game(s).white === seat ? 'w' : 'b');
  const goesOn = (s) => !!game(s) && !game(s).ended && !s.broken;
  const onTurn = (s, seat) => goesOn(s) && lastPos(game(s).board).turn === sideOf(s, seat);

  // What a new room is asked for, from the board on the page: its start and the moves up to the one shown (they count
  // towards repetitions), or only the position when that is too long. side: the creator's
  function setupOf(board, tc, side) {
    const n = board.upto + 1,
      label = board.chess960 === undefined ? {} : { chess960: board.chess960 },
      moves = n ? { moves: B().ucis(board).join(' ') } : {},
      setup = { tc, side, fen: board.fen, ...label, ...moves };
    if (JSON.stringify(setup).length <= SETUP_MAX) return setup;
    const half = CC().halfMoves(
      +board.fen.split(' ')[4] || 0,
      board.steps.slice(0, n).map((x) => x.san),
    );
    const fen = CC().fullFen(B().pos(board), { counters: [half, Math.floor((board.start.ply0 + n) / 2) + 1] });
    return { tc, side, fen, ...(board.chess960 === undefined ? {} : { chess960: true }) };
  }
  // the same as the room's list has it, or null when it doesn't read
  function readSetup(x) {
    if (!isObject(x) || (x.side !== 'w' && x.side !== 'b') || typeof x.fen !== 'string') return null;
    if (x.tc !== null && !P().TIME_CONTROLS.includes(x.tc)) return null;
    if (x.moves !== undefined && typeof x.moves !== 'string') return null;
    try {
      let board = B().fromFen(x.fen, { chess960: x.chess960 });
      for (const u of x.moves ? x.moves.split(' ') : []) {
        const step = CC().stepFromUci(B().pos(board), u);
        if (!step) return null;
        board = B().play(board, step);
      }
      return { tc: x.tc, side: x.side, board };
    } catch (e) {
      return null;
    }
  }

  const empty = (code) => ({
    code,
    n: 0,
    entries: [],
    players: [null, null],
    setup: null,
    games: [],
    offers: [null, null],
    away: [null, null],
    back: [null, null],
    over: false,
    told: false,
    broken: null,
  });

  const put = (pair, i, x) => pair.map((y, k) => (k === i ? x : y));
  const withGame = (s, g) => ({ ...s, games: [...s.games.slice(0, -1), { ...game(s), ...g }] });
  // the current game with its board changed: the end of it, when that ended it, ends the offers made in it too
  function withBoard(s, board, g = {}) {
    const ended = board.game.result ? 'result' : null,
      next = withGame(s, { ...g, board, ended });
    return ended ? { ...next, offers: [null, null] } : next;
  }
  // the board with its clock stopped, for a game that ends without a result
  function stopped(b, at) {
    const p = P().pause(b, at);
    return p.game.result ? { ...b, game: { ...b.game, clock: { ...b.game.clock, since: null } } } : p;
  }
  const breakOff = (s, at) => ({
    ...(game(s).ended ? s : withGame(s, { board: stopped(game(s).board, at), ended: 'cancelled' })),
    offers: [null, null],
    broken: 'mismatch',
  });

  // in this browser's time zone: the one thing in a state that two pages may have differently
  const dateOf = (at) => {
    const d = new Date(at);
    return `${d.getFullYear()}.${String(d.getMonth() + 1).padStart(2, '0')}.${String(d.getDate()).padStart(2, '0')}`;
  };
  function startGame(s, e) {
    const g = s.games.length,
      // colours swap from game to game
      white = (s.setup.side === 'w' ? 0 : 1) ^ g % 2,
      name = (seat) => s.players[seat].name,
      board = P().start(s.setup.board, s.setup.tc, dateOf(e.at), {
        keep: true,
        names: { w: name(white), b: name(1 - white) },
        id: `${s.code}-${g}`,
        online: { code: s.code, g, proven: { w: false, b: false } },
      });
    const next = {
      board,
      white,
      at: e.at,
      rev: e.n,
      moved: [e.n, e.n],
      both: false,
      ended: board.game.result ? 'result' : null,
      proofs: [],
    };
    return { ...s, games: [...s.games, next], offers: [null, null] };
  }

  // when the seat left behind may claim (the opponent away for AWAY_CLAIM_MS, counted from its own last return or the
  // game's start if later, so an outage that cut both off, or a rematch agreed to with a player who has gone, gives
  // nobody a claim at once), or null while the opponent is there
  function claimFrom(s, seat) {
    const since = s.away[1 - seat];
    return since == null ? null : Math.max(since, s.back[seat] || 0, game(s).at) + AWAY_CLAIM_MS;
  }
  const canWin = (s, seat) => {
    const { board } = game(s),
      side = sideOf(s, seat);
    return P().canMate(lastPos(board), side) && !board.game.online.proven[side];
  };

  // Proofs that a side can't mate any more (chasolver's): { seat, j, key, side }, from the position after step j (-1: the
  // start), whose key it has. One counts while that position is on the board: a takeback past it ends that, and the
  // moves after it change nothing. A side is proven only when both pages have sent one, for the same position or not
  const stands = (b, p) =>
    Number.isInteger(p.j) && p.j >= -1 && p.j < b.steps.length && P().positionKey(posAt(b, p.j)) === p.key;
  const provenBy = (g, seat, side) => g.proofs.some((p) => p.seat === seat && p.side === side && stands(g.board, p));
  // Game i with its proven sides worked out again, after a proof or a change of its board, and ended by them: a dead
  // position draws, and so does a loss on time to a side that couldn't have mated (a game before this one's too)
  function settle(s, i, at) {
    const g = s.games[i],
      { online } = g.board.game,
      both = (side) => provenBy(g, 0, side) && provenBy(g, 1, side),
      proven = { w: both('w'), b: both('b') };
    if (proven.w === online.proven.w && proven.b === online.proven.b) return s;
    let board = { ...g.board, game: { ...g.board.game, online: { ...online, proven } } };
    board = g.ended ? P().lateDraw(board) : P().recheck(board, at);
    const ends = !g.ended && board.game.result;
    return {
      ...s,
      games: s.games.map((x, k) => (k === i ? { ...g, board, ended: ends ? 'result' : g.ended } : x)),
      offers: ends ? [null, null] : s.offers,
    };
  }

  // A draw offer names the rev its page had. It is about the position on the board unless the opponent has moved since;
  // the asker's own move, on its way with it, changes nothing
  const drawFits = (g, seat, rev) => Number.isInteger(rev) && rev >= g.moved[1 - seat];

  // What each kind of entry does: (state, entry, its body, the sender's seat, the current game) → state. The kinds a page
  // sends in a game are only read in one that goes on (IN_GAME)
  const READ = {
    create(s, e, body) {
      const setup = readSetup(body.setup);
      return { ...s, players: [body, null], setup, broken: setup ? null : 'setup' };
    },
    join(s, e, body) {
      if (s.players[1] || !s.players[0]) return s;
      const next = { ...s, players: [s.players[0], body] };
      if (s.broken) return next;
      if (body.rules !== s.players[0].rules) return { ...next, broken: 'version' };
      return startGame(next, e);
    },
    away: (s, e, body, seat) => ({
      ...s,
      away: put(s.away, seat, Number.isFinite(body.since) ? body.since : e.at),
    }),
    back: (s, e, body, seat) => ({ ...s, away: put(s.away, seat, null), back: put(s.back, seat, e.at) }),
    // the server takes any of these, whatever its body, so this does too
    over: (s) => ({ ...s, over: true }),
    next(s, e, body, seat, g) {
      const offer = s.offers[1 - seat],
        on = { ...s, over: false };
      if (s.broken || !g || !g.ended || !offer || offer.what !== 'rematch' || body.to !== offer.n) return on;
      return startGame(on, e);
    },
    offer(s, e, body, seat, g) {
      if (s.broken || !g || body.g !== s.games.length - 1 || s.offers[seat]) return s;
      const fits =
        body.what === 'rematch'
          ? g.ended
          : !g.ended &&
            // a takeback is asked for with the opponent's reply on the board, or without
            ((body.what === 'draw' && drawFits(g, seat, body.rev)) ||
              (body.what === 'takeback' && body.rev === g.rev && P().canTakeback(g.board, e.at, sideOf(s, seat))));
      return fits ? { ...s, offers: put(s.offers, seat, { n: e.n, what: body.what }) } : s;
    },
    answer(s, e, body, seat, g) {
      const offer = s.offers[1 - seat];
      if (!offer || body.to !== offer.n || typeof body.yes !== 'boolean') return s;
      // a rematch is agreed to with `next`
      if (offer.what === 'rematch') return body.yes ? s : { ...s, offers: put(s.offers, 1 - seat, null) };
      const next = { ...s, offers: put(s.offers, 1 - seat, null) };
      if (!body.yes) return next;
      if (offer.what === 'draw') return withBoard(next, P().agreeDraw(g.board, e.at));
      const board = P().takeback(g.board, e.at, sideOf(s, 1 - seat));
      if (board === g.board) return next;
      const proofs = g.proofs.filter((p) => stands(board, p));
      return settle(
        { ...withBoard(next, board, { rev: e.n, moved: [e.n, e.n], proofs }), offers: [null, null] },
        s.games.length - 1,
        e.at,
      );
    },
    proof(s, e, { g: i, j, key, side }, seat) {
      const g = gameAt(s, i);
      if (!g || (side !== 'w' && side !== 'b') || !stands(g.board, { j, key }) || provenBy(g, seat, side)) return s;
      const proofs = [...g.proofs, { seat, j, key, side }];
      return settle({ ...s, games: s.games.map((x) => (x === g ? { ...g, proofs } : x)) }, i, e.at);
    },
    cancel(s, e, body, seat, g) {
      if (body.why === 'mismatch') return { ...(s.broken || !g ? s : breakOff(s, e.at)), told: true };
      if (!goesOn(s) || body.g !== s.games.length - 1 || g.both) return s;
      const board = P().pause(g.board, e.at);
      if (board.game.result) return withBoard(s, board);
      return { ...withGame(s, { board, ended: 'cancelled' }), offers: [null, null] };
    },
  };
  const IN_GAME = {
    move(s, e, body, seat, g) {
      if (body.rev !== g.rev || !onTurn(s, seat)) return s;
      const flagged = P().flag(g.board, e.at);
      if (flagged !== g.board) return withBoard(s, flagged);
      const step = stepOf(g.board, body.uci);
      // the sender's page had this very position, and its rules let the move be made
      if (!step || P().positionKey(step.pos) !== body.key) return breakOff(s, e.at);
      const board = P().move(g.board, step, e.at),
        both = g.both || P().played(board) >= 2;
      // a move declines the opponent's draw offer, and ends any talk of a takeback
      const offers = s.offers.map((o, i) => (o && o.what === 'draw' && i === seat ? o : null));
      return withBoard({ ...s, offers }, board, { rev: e.n, moved: put(g.moved, seat, e.n), both });
    },
    claim(s, e, body, seat, g) {
      if (body.what === 'draw')
        return body.rev === g.rev && onTurn(s, seat) ? withBoard(s, P().claimDraw(g.board, e.at)) : s;
      const from = claimFrom(s, seat),
        win = body.what === 'left-win';
      if (body.g !== s.games.length - 1 || (!win && body.what !== 'left-draw')) return s;
      if (from == null || e.at < from || (win && !canWin(s, seat))) return s;
      return withBoard(s, P().leave(g.board, e.at, sideOf(s, 1 - seat), win));
    },
    resign: (s, e, body, seat, g) =>
      body.g === s.games.length - 1 ? withBoard(s, P().resign(g.board, e.at, sideOf(s, seat))) : s,
    flag: (s, e, body, seat, g) => (body.g === s.games.length - 1 ? withBoard(s, P().flag(g.board, e.at)) : s),
  };
  // a UCI move (anything at all, from a list) played on the board's last position, or null
  function stepOf(board, uci) {
    try {
      return typeof uci === 'string' ? CC().stepFromUci(lastPos(board), uci) : null;
    } catch (e) {
      return null;
    }
  }

  function read(s, e) {
    const body = isObject(e.body) ? e.body : {},
      f = Object.hasOwn(READ, e.kind) ? READ[e.kind] : Object.hasOwn(IN_GAME, e.kind) && goesOn(s) && IN_GAME[e.kind];
    return f && (e.seat === 0 || e.seat === 1) ? f(s, e, body, e.seat, game(s)) : s;
  }

  // The state with these entries read. Those it has already are skipped, and one after a gap waits, with all after it
  function add(s, entries) {
    let next = s;
    const read1 = [];
    for (const e of entries) {
      if (!e || !Number.isInteger(e.n) || e.n <= next.n) continue;
      if (e.n !== next.n + 1) break;
      next = { ...read(next, e), n: e.n };
      read1.push(e);
    }
    return read1.length ? { ...next, entries: s.entries.concat(read1) } : s;
  }
  const replay = (code, entries) => add(empty(code), entries);

  // What the player in this seat can do at `now` (the server's time): each true or false, but answer, the other's offer
  // to answer ({ n, what }) or null, and leftAt, when the win or a draw can be claimed (null: the opponent is there)
  function can(s, seat, now) {
    const g = game(s),
      on = goesOn(s),
      side = sideOf(s, seat),
      own = s.offers[seat],
      leftAt = on ? claimFrom(s, seat) : null,
      left = leftAt != null && now >= leftAt;
    return {
      move: onTurn(s, seat),
      draw: on && !own,
      takeback: on && !own && P().canTakeback(g.board, now, side),
      claimDraw: onTurn(s, seat) && !!P().claimable(g.board),
      leftWin: left && canWin(s, seat),
      leftDraw: left,
      leftAt,
      resign: on,
      cancel: on ? !g.both : !s.players[1] && !s.broken,
      rematch: !!g && !!g.ended && !s.broken && !own,
      answer: s.offers[1 - seat],
    };
  }

  // The body of a message from this seat, as things stand. x: a move's UCI, an offer's or a claim's `what`, an answer's
  // yes or no. null when there is nothing it could be about (an illegal move, no offer to answer)
  function body(s, kind, x, seat) {
    const g = s.games.length - 1,
      offer = s.offers[1 - seat];
    if (kind === 'move') {
      const step = game(s) && stepOf(game(s).board, x);
      return step ? { rev: game(s).rev, uci: step.uci, key: P().positionKey(step.pos) } : null;
    }
    if (kind === 'offer') return { g, what: x, ...(x !== 'rematch' && game(s) ? { rev: game(s).rev } : {}) };
    if (kind === 'claim') return x === 'draw' ? { rev: game(s) && game(s).rev, what: x } : { g, what: x };
    if (kind === 'answer') return offer && { to: offer.n, yes: x };
    if (kind === 'next') return offer && { to: offer.n };
    return { g: Math.max(0, g) };
  }

  // The positions this seat's page has yet to look for a proof in: [{ g, j, key, side, pos }]. In a game that goes on,
  // the last one, for each side it has proven nothing of; in one lost on time, for the winner
  function toProve(s, seat) {
    const out = [];
    s.games.forEach((g, i) => {
      const r = g.board.game.result,
        lost = r && r.reason === 'time' && r.result !== '1/2-1/2',
        sides = lost ? [r.side === 'w' ? 'b' : 'w'] : g.ended || s.broken ? [] : ['w', 'b'],
        pos = lastPos(g.board);
      for (const side of sides)
        if (!provenBy(g, seat, side))
          out.push({ g: i, j: g.board.steps.length - 1, key: P().positionKey(pos), side, pos });
    });
    return out;
  }

  // How long until the side to move's time is out, 0 once it is; null when no clock runs
  function flagIn(s, now) {
    if (!goesOn(s)) return null;
    const { board } = game(s),
      { clock } = board.game;
    return clock && clock.since != null ? Math.max(0, P().timeLeft(board, lastPos(board).turn, now)) : null;
  }

  // What this seat's page has to send at `now` (the server's time) without being asked, as { kind, body }: that the
  // pages disagree, that a flag fell, that the game is over (the server knows no chess, and deletes the room by it)
  function duties(s, seat, now) {
    if (!s.players[1]) return [];
    const out = [],
      g = game(s),
      send = (kind, more) => out.push({ kind, body: { ...body(s, kind, null, seat), ...more } });
    if (s.broken === 'mismatch' && !s.told) send('cancel', { why: 'mismatch' });
    if (flagIn(s, now) === 0) send('flag');
    if (((g && g.ended) || s.broken) && !s.over) send('over');
    return out;
  }

  // Whether a message not sent yet ({ kind, body }) can't count any more, as things stand now
  function stale(s, seat, { kind, body: x }) {
    const g = game(s),
      i = s.games.length - 1,
      offer = s.offers[1 - seat];
    if (kind === 'proof') return !gameAt(s, x.g) || !stands(gameAt(s, x.g).board, x);
    if (kind === 'over') return s.over || x.g !== Math.max(0, i);
    if (kind === 'cancel' && x.why) return s.told;
    if (kind === 'cancel' && !s.players[1]) return !!s.broken;
    if (kind === 'answer' || kind === 'next') return !offer || offer.n !== x.to;
    if (kind === 'offer' && s.offers[seat]) return true;
    if (kind === 'offer' && x.what === 'rematch') return !g || x.g !== i || !g.ended || !!s.broken;
    if (!goesOn(s)) return true;
    if (kind === 'move' || (kind === 'claim' && x.what === 'draw')) return x.rev !== g.rev || !onTurn(s, seat);
    if (kind === 'claim') return x.g !== i || s.away[1 - seat] == null;
    if (kind === 'offer' && x.what === 'takeback' && x.rev !== g.rev) return true;
    if (kind === 'offer' && x.what === 'draw' && !drawFits(g, seat, x.rev)) return true;
    return x.g !== i || (kind === 'cancel' && g.both);
  }

  // The board to show this seat's player: with their move on it while the server doesn't have it yet (unsent: the
  // messages it hasn't counted). Its game is still the list's, whose clock runs on: PlayCore.timeLeft is asked of
  // game(state).board. null before there is a game
  function preview(s, seat, unsent) {
    const g = game(s);
    if (!g) return null;
    const move = unsent.find((m) => m.kind === 'move' && !stale(s, seat, m)),
      step = move && stepOf(g.board, move.body.uci);
    if (!step) return { board: g.board, unsent: false };
    return { board: B().play(B().go(g.board, g.board.steps.length - 1), step), unsent: true };
  }

  // Game g's board to keep in this browser: it knows whose side was this seat's, and how the game ended when it did
  // without a result (only the room's last game can be the one the pages disagreed in)
  function boardOf(s, g, seat) {
    const { board, white, ended: how } = s.games[g],
      { code, proven } = board.game.online,
      split = s.broken === 'mismatch' && g === s.games.length - 1,
      ended = how === 'cancelled' ? { ended: split ? 'mismatch' : 'cancelled' } : {};
    return {
      ...board,
      game: { ...board.game, online: { code, g, you: white === seat ? 'w' : 'b', proven, ...ended } },
    };
  }

  window.OnlineCore = {
    RULES,
    AWAY_CLAIM_MS,
    setupOf,
    empty,
    add,
    replay,
    game,
    sideOf,
    can,
    body,
    toProve,
    flagIn,
    duties,
    stale,
    preview,
    boardOf,
  };
})();
