// OnlineCore (app/online-core.js): a room's list as the games played in it, the same on both pages
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadUnit } = require('./load.cjs');
loadUnit('chess-core.js');
loadUnit('board-core.js');
loadUnit('play-core.js');
loadUnit('online-core.js');
const O = window.OnlineCore,
  P = window.PlayCore,
  B = window.BoardCore,
  CC = window.ChessCore;

const CODE = 'abcdefghjk',
  T0 = Date.UTC(2026, 11, 30, 12),
  MIN = 60000,
  SHUFFLE = ['g1f3', 'g8f6', 'f3g1', 'f6g8'];
const setup = (x = {}) => ({ tc: null, side: 'w', fen: CC.START_FEN, ...x });

// A room's list as the server would write it. `at` is ms after the room was made; left out, 1 s after the last entry
class Room {
  constructor(x, { rules = O.RULES, names = ['Ann', 'Ben'] } = {}) {
    this.entries = [];
    this.at = -1000;
    this.ids = [0, 0];
    this.sys('create', 0, { setup: x || setup(), name: names[0], rules: O.RULES });
    this.friend = { name: names[1], rules };
  }
  join(at) {
    return this.sys('join', 1, this.friend, at);
  }
  put(kind, seat, id, body, at) {
    this.at = at == null ? this.at + 1000 : at;
    this.entries.push({ n: this.entries.length + 1, at: T0 + this.at, seat, id, kind, body });
    return this;
  }
  sys(kind, seat, body, at) {
    return this.put(kind, seat, null, body, at);
  }
  msg(seat, kind, body, at) {
    return this.put(kind, seat, ++this.ids[seat], body, at);
  }
  // as that seat's page sends it, from what it has seen
  say(seat, kind, x, at) {
    return this.msg(seat, kind, O.body(this.state, kind, x, seat), at);
  }
  // the moves, each by the side to move
  moves(ucis, at) {
    for (const u of ucis) {
      const s = this.state,
        g = O.game(s),
        turn = lastPos(g.board).turn;
      this.say(O.sideOf(s, 0) === turn ? 0 : 1, 'move', u, at);
    }
    return this;
  }
  get state() {
    return O.replay(CODE, this.entries);
  }
  get board() {
    return O.game(this.state).board;
  }
  get result() {
    return this.board.game.result;
  }
}
const lastPos = (b) => (b.steps.length ? b.steps[b.steps.length - 1].pos : b.start.pos);
const sans = (b) => b.steps.map((s) => s.san).join(' ');
const joined = (x, o) => new Room(x, o).join();

// A change that breaks this fixture changes how a list is read: raise OnlineCore.RULES with it, so that a page with the
// old rules and one with the new say so rather than disagree part-way
test('both pages get the same game', () => {
  const r = joined(setup({ tc: '5+3' }));
  r.moves(['e2e4', 'e7e5']).say(0, 'offer', 'takeback').say(1, 'answer', true);
  r.moves(['d2d4']).say(0, 'offer', 'draw').moves(['d7d5']).say(1, 'resign');
  r.msg(0, 'over', { g: 0 }).say(0, 'offer', 'rematch').say(1, 'next');
  r.moves(['e2e4', 'e7e5']).say(0, 'flag', null, r.at + 6 * MIN);
  r.say(1, 'over').say(1, 'offer', 'rematch').say(0, 'next').moves(['e2e4', 'e7e5']);
  prove(prove(prove(r, 0, 'b'), 1, 'b'), 0, 'w');
  r.sys('away', 0, { since: T0 + r.at })
    .sys('back', 0, {})
    .moves(['g1f3'])
    .sys('away', 1, { since: T0 + r.at });
  r.say(0, 'claim', 'left-win', r.at + 4 * MIN).say(0, 'claim', 'left-win', r.at + 60500);
  r.say(0, 'over').say(0, 'offer', 'rematch').sys('back', 1, {}).say(1, 'next').say(1, 'cancel');
  const whole = r.state,
    s = whole;
  assert.equal(s.games.length, 4);
  assert.equal(sans(s.games[0].board), 'd4 d5');
  assert.deepEqual(s.games[0].board.game.result, { result: '1-0', reason: 'resign', side: 'b' });
  assert.deepEqual(s.games[0].board.game.clock, {
    left: { w: 299000, b: 300000 },
    since: null,
    clk: [300000, 300000],
    begun: true,
  });
  assert.equal(sans(s.games[1].board), 'e4 e5');
  assert.deepEqual(s.games[1].board.game.result, { result: '0-1', reason: 'time', side: 'w' });
  assert.equal(s.games[1].ended, 'result');
  assert.deepEqual(s.games[2].board.game.result, { result: '1-0', reason: 'left', side: 'b' });
  assert.deepEqual(s.games[2].board.game.online.proven, { w: false, b: true });
  assert.deepEqual([s.games[3].ended, s.games[3].white, s.games[3].board.game.result], ['cancelled', 1, null]);
  assert.equal(s.broken, null);
  let one = O.empty(CODE),
    again = O.empty(CODE);
  for (const e of r.entries) {
    one = O.add(one, [e]);
    again = O.add(O.add(again, r.entries.slice(0, e.n)), r.entries.slice(0, e.n));
  }
  assert.deepEqual(one, whole);
  assert.deepEqual(again, whole);
});
test('a list with a gap is read up to it', () => {
  const r = joined().moves(['e2e4', 'e7e5']),
    s = O.add(O.empty(CODE), [...r.entries.slice(0, 2), r.entries[3]]);
  assert.equal(s.n, 2);
  assert.deepEqual(O.add(s, r.entries), r.state);
});
test('nothing before the friend joins, then a game named after the room', () => {
  const r = new Room(null, { names: [' Ann\n', '?'] });
  assert.equal(O.game(r.state), null);
  r.join();
  const g = r.board.game;
  assert.equal(g.id, 'abcdefghjk-0');
  assert.deepEqual(g.names, { w: 'Ann', b: '' });
  assert.match(g.date, /^2026\.12\.(30|31)$/);
  assert.deepEqual(g.online, { code: CODE, g: 0, proven: { w: false, b: false } });
  // kept in My games it knows whose side was this browser's
  const kept = O.boardOf(r.state, 0, 1);
  assert.equal(kept.game.online.you, 'b');
  assert.deepEqual(B.restore(B.save(kept)).game.online, kept.game.online);
});
test('the creator has the side they chose, and a rematch swaps it', () => {
  const r = joined(setup({ side: 'b' }));
  assert.equal(O.sideOf(r.state, 0), 'b');
  assert.deepEqual(r.board.game.names, { w: 'Ben', b: 'Ann' });
  r.moves(['e2e4']).say(0, 'resign').say(0, 'over').say(1, 'offer', 'rematch').say(0, 'next');
  assert.equal(O.sideOf(r.state, 0), 'w');
  assert.deepEqual(r.board.game.names, { w: 'Ann', b: 'Ben' });
  assert.equal(r.board.game.id, 'abcdefghjk-1');
  assert.deepEqual(r.state.offers, [null, null]);
});
test('a game starts from the position in the setup', () => {
  const black = joined(setup({ fen: '4k3/4p3/8/8/8/8/4P3/4K3 b - - 0 1' })).moves(['e7e5']);
  assert.equal(sans(black.board), 'e5');
  const c = joined(setup({ fen: 'bnrkrqnb/pppppppp/8/8/8/8/PPPPPPPP/BNRKRQNB w KQkq - 0 1', chess960: 77 }));
  assert.equal(c.board.chess960, 77);
  assert.ok(CC.is960(c.board.start.pos));
  // the moves before the game count towards a repetition, and aren't its own
  const led = joined(setup({ moves: SHUFFLE.join(' ') }));
  assert.equal(led.board.game.from, 4);
  led.moves(SHUFFLE);
  assert.equal(P.claimable(led.board), 'repetition');
});
test('a setup made from the board on the page', () => {
  const play = (b, us) => us.reduce((x, u) => B.play(x, CC.stepFromUci(B.pos(x), u)), b),
    b = play(B.fromFen(), ['e2e4', 'e7e5', 'g1f3']);
  assert.deepEqual(O.setupOf(B.go(b, 1), '10+0', 'b'), {
    tc: '10+0',
    side: 'b',
    fen: CC.START_FEN,
    moves: 'e2e4 e7e5',
  });
  assert.deepEqual(O.setupOf(B.fromFen(), null, 'w'), { tc: null, side: 'w', fen: CC.START_FEN });
  assert.equal(O.setupOf(B.fromFen(null, { chess960: 518 }), null, 'w').chess960, 518);
});
test('a long lead-in is sent as a position', () => {
  let b = B.play(B.fromFen(null, { chess960: 518 }), CC.stepFromUci(B.fromFen().start.pos, 'e2e4'));
  for (let i = 0; i < 699; i++) {
    const u = ['g8f6', 'g1f3', 'f6g8', 'f3g1'][i % 4];
    b = B.play(b, CC.stepFromUci(B.pos(b), u));
  }
  const s = O.setupOf(b, null, 'w');
  assert.equal('moves' in s, false);
  assert.ok(JSON.stringify(s).length < 3000);
  assert.equal(s.chess960, true, 'no longer the numbered start');
  const g = joined(s).board;
  assert.equal(P.positionKey(g.start.pos), P.positionKey(B.pos(b)));
  assert.equal(g.fen.split(' ').slice(4).join(' '), '699 351');
});
test('a move for another position is ignored', () => {
  const r = joined().moves(['e2e4', 'e7e5']),
    late = O.body(r.state, 'move', 'g1f3', 0);
  r.say(1, 'offer', 'takeback').say(0, 'answer', true).moves(['c7c5']);
  // sent before the takeback, held up by a lost connection
  r.msg(0, 'move', late);
  assert.equal(sans(r.board), 'e4 c5');
  assert.equal(r.state.broken, null);
  // out of turn
  r.msg(1, 'move', O.body(r.state, 'move', 'g1f3', 1));
  assert.equal(sans(r.board), 'e4 c5');
  assert.equal(r.state.broken, null);
});
test('the browsers disagreeing stops the game', () => {
  const stop = (f) => {
    const r = joined(setup({ tc: '5+3' })).moves(['e2e4', 'e7e5']);
    f(r, O.body(r.state, 'move', 'g1f3', 0));
    const s = r.state;
    assert.equal(s.broken, 'mismatch');
    assert.equal(O.game(s).ended, 'cancelled');
    assert.equal(r.board.game.clock.since, null);
    r.msg(0, 'move', O.body(s, 'move', 'g1f3', 0));
    assert.equal(sans(r.board), 'e4 e5');
  };
  stop((r, m) => r.msg(0, 'move', { ...m, key: 'x' }));
  stop((r, m) => r.msg(0, 'move', { ...m, uci: 'g1g5' }));
  stop((r) => r.msg(1, 'cancel', { g: 0, why: 'mismatch' }));
});
test('different rules versions stop the game at the join', () => {
  const r = new Room(null, { rules: 'other' }).join();
  assert.equal(r.state.broken, 'version');
  assert.equal(O.game(r.state), null);
});
test('a move after the time ran out loses on time', () => {
  const r = joined(setup({ tc: '5+3' })).moves(['e2e4', 'e7e5']);
  r.moves(['g1f3'], r.at + 6 * MIN);
  assert.equal(sans(r.board), 'e4 e5');
  assert.deepEqual(r.result, { result: '0-1', reason: 'time', side: 'w' });
});
test('a flag reported early is ignored, and one reported later counts', () => {
  const r = joined(setup({ tc: '5+3' })).moves(['e2e4', 'e7e5']),
    from = r.at;
  r.say(1, 'flag', null, from + 5 * MIN + 2999);
  assert.equal(r.result, null);
  r.say(1, 'flag', null, from + 5 * MIN + 3000);
  assert.equal(r.result.reason, 'time');
});
test('a draw offer: taken, declined, and gone once the opponent moves', () => {
  const at = () => joined().moves(['e2e4']).say(0, 'offer', 'draw');
  assert.deepEqual(O.can(at().state, 1, T0).answer, { n: 4, what: 'draw' });
  assert.equal(at().say(1, 'answer', true).result.reason, 'agreement');
  const no = at().say(1, 'answer', false);
  assert.deepEqual([no.result, no.state.offers], [null, [null, null]]);
  const gone = at(),
    yes = O.body(gone.state, 'answer', true, 1);
  gone.moves(['e7e5']);
  assert.deepEqual(gone.state.offers, [null, null]);
  assert.equal(gone.msg(1, 'answer', yes).result, null, 'an offer that is gone');
  assert.equal(at().msg(0, 'answer', { to: 4, yes: true }).result, null, 'the asker’s own answer');
  // the asker's own move leaves it standing
  const own = joined().say(0, 'offer', 'draw').moves(['e2e4']);
  assert.equal(own.state.offers[0].what, 'draw');
  assert.equal(own.say(0, 'offer', 'takeback').state.offers[0].what, 'draw', 'one open offer each');
});
test('a takeback offer: taken, declined, and gone after any move', () => {
  const at = () => joined().moves(['e2e4', 'e7e5']).say(0, 'offer', 'takeback');
  assert.equal(at().say(1, 'answer', true).board.steps.length, 0);
  assert.equal(at().say(1, 'answer', false).board.steps.length, 2);
  assert.deepEqual(at().moves(['g1f3']).state.offers, [null, null], 'the asker’s own move');
  assert.deepEqual(joined().say(1, 'offer', 'takeback').state.offers, [null, null], 'nothing to take back');
});
test('the five minutes before a claim', () => {
  const at = (x) => {
    const r = joined(x).moves(['e2e4', 'e7e5']);
    return [r.sys('away', 1, { since: T0 + 10000 }, 20000), r];
  };
  const claim = (r, what, ms) => r.say(0, 'claim', what, ms).result;
  assert.equal(claim(at()[0], 'left-win', 10000 + 5 * MIN - 1), null);
  assert.deepEqual(claim(at()[0], 'left-win', 10000 + 5 * MIN), { result: '1-0', reason: 'left', side: 'b' });
  assert.equal(claim(at()[0], 'left-draw', 10000 + 5 * MIN).result, '1/2-1/2');
  assert.equal(at()[0].say(1, 'claim', 'left-win', 10 * MIN).result, null, 'the one away can’t claim');
  // an outage that cut both off gives nobody an instant claim
  const both = at()[0]
    .sys('away', 0, { since: T0 + 11000 }, 21000)
    .sys('back', 0, {}, 4 * MIN);
  assert.equal(O.can(both.state, 0, T0 + 8 * MIN).leftWin, false);
  assert.equal(O.can(both.state, 0, T0 + 8 * MIN).leftAt, T0 + 9 * MIN);
  assert.equal(claim(both, 'left-win', 9 * MIN - 1), null);
  assert.equal(claim(both, 'left-win', 9 * MIN).reason, 'left');
  assert.equal(claim(at()[0].sys('back', 1, {}, 2 * MIN), 'left-win', 9 * MIN), null, 'back again');
  assert.equal(
    at(setup({ tc: '5+3' }))[0]
      .moves(['g1f3'], 21000)
      .say(0, 'claim', 'left-win', 9 * MIN).result.reason,
    'time',
  );
  const lone = joined(setup({ fen: '4k2q/8/8/8/8/8/8/4K3 w - - 0 1' })).sys('away', 1, { since: T0 }, 10000),
    can = O.can(lone.state, 0, T0 + 6 * MIN);
  assert.deepEqual([can.leftWin, can.leftDraw], [false, true]);
  assert.equal(claim(lone, 'left-win', 6 * MIN), null);
  assert.equal(claim(lone, 'left-draw', 6 * MIN).result, '1/2-1/2');
});
test('a draw by the rules is claimed on one’s own turn', () => {
  const r = joined().moves([...SHUFFLE, ...SHUFFLE]);
  assert.equal(O.can(r.state, 0, T0).claimDraw, true);
  assert.equal(O.can(r.state, 1, T0).claimDraw, false);
  assert.equal(
    joined()
      .moves([...SHUFFLE, ...SHUFFLE])
      .say(1, 'claim', 'draw').result,
    null,
  );
  assert.equal(r.say(0, 'claim', 'draw').result.reason, 'repetition');
});
test('cancelling is for a game not both have moved in', () => {
  const cancel = (r) => O.game(r.say(1, 'cancel').state).ended;
  assert.equal(cancel(joined()), 'cancelled');
  assert.equal(cancel(joined().moves(['e2e4'])), 'cancelled');
  assert.equal(cancel(joined().moves(['e2e4', 'e7e5'])), null);
  assert.equal(cancel(joined().moves(['e2e4', 'e7e5']).say(1, 'offer', 'takeback').say(0, 'answer', true)), null);
  const r = joined(setup({ tc: '5+3' }))
    .moves(['e2e4'])
    .say(0, 'cancel');
  assert.equal(r.board.game.clock.since, null);
  assert.equal(r.result, null);
  assert.equal(O.game(r.say(0, 'over').say(0, 'offer', 'rematch').say(1, 'next').state).ended, null);
});
test('nonsense from the other page is ignored', () => {
  const bad = [null, 'x', [], {}, 7, { rev: {}, g: -1, to: 'a', uci: 5, what: 'x', yes: 1, j: 'x', key: {}, side: 9 }];
  const kinds = ['move', 'offer', 'answer', 'claim', 'resign', 'flag', 'proof', 'cancel', 'over', 'next', 'new kind'];
  for (const body of bad)
    for (const kind of kinds) {
      const r = joined().moves(['e2e4', 'e7e5']),
        b = r.board;
      r.msg(0, kind, body);
      assert.deepEqual(r.board, b, kind + ' ' + JSON.stringify(body));
      assert.equal(r.state.broken, null);
    }
  const rev = O.game(joined().state).rev;
  assert.equal(joined().msg(0, 'move', { rev, uci: { a: 1 }, key: 'x' }).state.broken, 'mismatch');
  const setups = [
    null,
    'x',
    {},
    setup({ fen: 'nonsense' }),
    setup({ fen: 5 }),
    setup({ tc: '99+9' }),
    setup({ side: 'x' }),
    setup({ moves: 'e2e5' }),
    setup({ moves: 7 }),
  ];
  for (const x of setups) {
    const entries = joined().entries.map((e) => (e.n === 1 ? { ...e, body: { ...e.body, setup: x } } : e)),
      s = O.replay(CODE, entries);
    assert.equal(s.broken, 'setup', JSON.stringify(x));
    assert.equal(O.game(s), null);
  }
  assert.doesNotThrow(() => O.add(O.empty(CODE), [null, 'x', { n: 'a' }, { n: 1, kind: 'create' }]));
});
test('what a player can do', () => {
  const on = (r, seat, at = 0) => {
    const c = O.can(r.state, seat, T0 + at);
    return Object.keys(c)
      .filter((k) => c[k] === true)
      .join(' ');
  };
  assert.equal(on(new Room(), 0), 'cancel');
  assert.equal(on(joined(), 0), 'move draw resign cancel');
  assert.equal(on(joined(), 1), 'draw resign cancel');
  const r = joined().moves(['e2e4', 'e7e5']);
  assert.equal(on(r, 0), 'move draw takeback resign');
  r.sys('away', 1, { since: T0 });
  assert.equal(on(r, 0, 6 * MIN), 'move draw takeback leftWin leftDraw resign');
  assert.equal(on(r.say(0, 'resign'), 0, 6 * MIN), 'rematch');
  assert.equal(on(joined().msg(0, 'cancel', { g: 0, why: 'mismatch' }), 0), '');
});

// a proof as that seat's page sends it: the game's last position (or step j's), from which `side` can't mate
const prove = (r, seat, side, { g = r.state.games.length - 1, j, at } = {}) => {
  const b = r.state.games[g].board,
    k = j == null ? b.steps.length - 1 : j,
    pos = k < 0 ? b.start.pos : b.steps[k].pos;
  return r.msg(seat, 'proof', { g, j: k, key: P.positionKey(pos), side }, at);
};
const ROOKS = '4k2r/8/8/8/8/8/8/R3K3 w - - 0 1';
test("one page's proof never ends a game, both do", () => {
  const r = joined(setup({ fen: ROOKS }));
  prove(prove(r, 0, 'w'), 0, 'b');
  assert.equal(r.result, null);
  r.moves(['a1a2']);
  prove(r, 0, 'w');
  prove(r, 1, 'w');
  assert.deepEqual(r.board.game.online.proven, { w: true, b: false });
  assert.equal(r.result, null);
  r.moves(['h8h7']);
  prove(r, 1, 'b');
  assert.deepEqual(r.result, { result: '1/2-1/2', reason: 'dead' });
  assert.equal(O.game(r.state).ended, 'result');
});
test('a proof that doesn’t fit the board counts for nothing', () => {
  const r = joined(setup({ fen: ROOKS })),
    key = P.positionKey(r.board.start.pos),
    good = { g: 0, j: -1, key, side: 'w' };
  prove(r, 0, 'w');
  for (const x of [{ key: 'x' }, { j: 0 }, { j: -2 }, { j: 0.5 }, { g: 1 }, { side: 'x' }])
    r.msg(1, 'proof', { ...good, ...x });
  assert.equal(r.board.game.online.proven.w, false);
  assert.equal(r.msg(1, 'proof', good).board.game.online.proven.w, true);
});
test('a proof goes with the position it was made for', () => {
  const r = joined(setup({ fen: ROOKS })).moves(['a1a2']);
  for (const side of ['w', 'b']) prove(r, 0, side);
  prove(r, 1, 'w');
  assert.equal(r.board.game.online.proven.w, true);
  r.say(0, 'offer', 'takeback').say(1, 'answer', true);
  assert.equal(r.board.game.online.proven.w, false);
  const again = Object.assign(joined(), { entries: [...r.entries], at: r.at, ids: [...r.ids] }).moves(['a1a2']);
  r.moves(['a1a3']);
  assert.deepEqual(
    O.toProve(again.state, 0).map((x) => x.side),
    ['w', 'b'],
    'the same move again asks for new proofs',
  );
  prove(r, 1, 'b');
  assert.equal(r.result, null);
});
test('a loss on time becomes a draw when both have proved it, after a rematch too', () => {
  const r = joined(setup({ tc: '5+3', fen: ROOKS })).moves(['a1a2', 'h8h7']);
  r.say(1, 'flag', null, r.at + 6 * MIN).say(0, 'over');
  assert.deepEqual(r.result, { result: '0-1', reason: 'time', side: 'w' });
  prove(r, 0, 'b');
  r.say(0, 'offer', 'rematch').say(1, 'next');
  assert.equal(r.state.games[0].board.game.result.result, '0-1');
  prove(r, 1, 'b', { g: 0 });
  assert.equal(r.state.games[0].board.game.result.result, '1/2-1/2');
  assert.equal(r.state.games[0].ended, 'result');
  assert.equal(r.result, null);
  assert.equal(r.state.games.length, 2);
});
test('no other ending is changed by proofs', () => {
  const all = (r) => {
    for (const side of ['w', 'b']) prove(prove(r, 0, side), 1, side);
    return r;
  };
  assert.equal(all(joined(setup({ fen: ROOKS })).say(0, 'resign')).result.reason, 'resign');
  const c = all(joined(setup({ fen: ROOKS })).say(0, 'cancel'));
  assert.deepEqual([c.result, O.game(c.state).ended], [null, 'cancelled']);
});
test('what is left to prove', () => {
  const left = (r, seat) => O.toProve(r.state, seat).map((x) => [x.g, x.j, x.side].join(' '));
  assert.deepEqual(left(new Room(), 0), []);
  const r = joined(setup({ tc: '5+3', fen: ROOKS })).moves(['a1a2']);
  assert.deepEqual(left(r, 0), ['0 0 w', '0 0 b']);
  const [p] = O.toProve(r.state, 0);
  assert.deepEqual(p.pos, r.board.steps[0].pos);
  assert.equal(p.key, P.positionKey(p.pos));
  prove(r, 0, 'w');
  r.moves(['h8h7']);
  assert.deepEqual(left(r, 0), ['0 1 b'], 'a side that can’t mate stays so');
  assert.deepEqual(left(r, 1), ['0 1 w', '0 1 b']);
  r.say(1, 'flag', null, r.at + 6 * MIN);
  assert.deepEqual([left(r, 0), left(r, 1)], [['0 1 b'], ['0 1 b']]);
  r.say(0, 'over').say(0, 'offer', 'rematch').say(1, 'next');
  assert.deepEqual(left(r, 1), ['0 1 b', '1 -1 w', '1 -1 b']);
  assert.deepEqual(left(joined().say(0, 'resign'), 0), []);
});
test('a page reports what it must, once', () => {
  const due = (r, at = r.at) => O.duties(r.state, 0, T0 + at).map((d) => d.kind + (d.body.why ? ' ' + d.body.why : ''));
  assert.deepEqual(due(new Room()), []);
  const r = joined(setup({ tc: '5+3' })).moves(['e2e4', 'e7e5']),
    out = r.at + 5 * MIN + 3000;
  assert.deepEqual(due(r, out - 1), []);
  assert.deepEqual(due(r, out), ['flag']);
  r.say(1, 'flag', null, out - 1);
  assert.deepEqual(due(r, out), ['flag'], 'one that came too early');
  r.say(1, 'flag', null, out);
  assert.deepEqual(due(r), ['over']);
  r.say(1, 'over');
  assert.deepEqual(due(r), []);
  r.say(0, 'offer', 'rematch').say(1, 'next');
  assert.deepEqual(due(r), []);
  // agreed to by nothing the pages know, which the server took: it holds the game for one that goes on
  const odd = joined().say(0, 'resign').say(0, 'over').msg(1, 'next', { to: 99 });
  assert.deepEqual(due(odd), ['over']);
  const m = joined();
  m.msg(1, 'move', null).msg(0, 'move', { ...O.body(m.state, 'move', 'e2e4', 0), key: 'x' });
  assert.deepEqual(due(m), ['cancel mismatch', 'over']);
  m.msg(1, 'cancel', { g: 0, why: 'mismatch' });
  assert.deepEqual(due(m), ['over']);
  assert.deepEqual(due(new Room(null, { rules: 'other' }).join()), ['over']);
});
test('an unsent message that can’t count any more is dropped', () => {
  const stale = (r, seat, kind, body) => O.stale(r.state, seat, { kind, body });
  const r = joined().moves(['e2e4', 'e7e5']),
    move = O.body(r.state, 'move', 'g1f3', 0),
    claim = O.body(r.state, 'claim', 'draw', 0),
    g = { g: 0 };
  assert.equal(stale(r, 0, 'move', move), false);
  assert.equal(stale(r, 0, 'claim', claim), false);
  assert.equal(stale(r, 1, 'claim', { g: 0, what: 'left-win' }), true, 'the opponent is there');
  for (const [kind, body] of [
    ['resign', g],
    ['flag', g],
    ['offer', O.body(r.state, 'offer', 'draw', 0)],
    ['offer', O.body(r.state, 'offer', 'takeback', 0)],
  ]) {
    assert.equal(stale(r, 0, kind, body), false, kind);
    assert.equal(stale(r, 0, kind, { ...body, g: 1 }), true, kind);
    assert.equal(stale(joined().say(0, 'resign'), 0, kind, body), true, kind);
  }
  assert.equal(stale(r, 0, 'cancel', g), true, 'both have moved');
  assert.equal(stale(joined(), 0, 'cancel', g), false);
  assert.equal(stale(new Room(), 0, 'cancel', g), false);
  r.say(1, 'offer', 'draw');
  const yes = O.body(r.state, 'answer', true, 0);
  assert.equal(stale(r, 0, 'answer', yes), false);
  const proof = { g: 0, j: 1, key: P.positionKey(lastPos(r.board)), side: 'w' };
  assert.equal(stale(r, 0, 'proof', proof), false);
  r.moves(['g1f3']);
  assert.equal(stale(r, 0, 'answer', yes), true);
  assert.equal(stale(r, 0, 'move', move), true);
  assert.equal(stale(r, 0, 'claim', claim), true);
  assert.equal(stale(r, 0, 'proof', { ...proof, j: 2 }), true);
  r.say(0, 'resign');
  assert.equal(stale(r, 0, 'over', g), false);
  assert.equal(stale(r, 0, 'offer', { g: 0, what: 'rematch' }), false);
  r.say(1, 'over').say(1, 'offer', 'rematch');
  assert.equal(stale(r, 0, 'over', g), true);
  const next = O.body(r.state, 'next', null, 0);
  assert.equal(stale(r, 0, 'next', next), false);
  r.say(0, 'next');
  assert.equal(stale(r, 0, 'next', next), true);
  assert.equal(stale(r, 0, 'offer', { g: 0, what: 'rematch' }), true);
  assert.equal(stale(r, 0, 'proof', proof), false, 'a game before this one');
  const m = joined().msg(1, 'cancel', { g: 0, why: 'mismatch' });
  assert.equal(stale(m, 0, 'cancel', { g: 0, why: 'mismatch' }), true);
  assert.equal(stale(m, 0, 'over', g), false);
});
test('the player’s unsent move is on the board, their clock runs on', () => {
  const r = joined(setup({ tc: '5+3' })),
    body = O.body(r.state, 'move', 'e2e4', 0),
    p = O.preview(r.state, 0, [
      { kind: 'offer', body: { g: 0, what: 'draw' } },
      { kind: 'move', body },
    ]);
  assert.equal(sans(p.board), 'e4');
  assert.equal(p.board.upto, 0);
  assert.equal(p.unsent, true);
  assert.deepEqual(p.board.game, r.board.game);
  r.msg(0, 'move', body);
  assert.deepEqual(O.preview(r.state, 0, [{ kind: 'move', body }]), { board: r.board, unsent: false });
  assert.equal(O.preview(new Room().state, 0, []), null);
});
test('a proof naming no game of the room breaks nothing', () => {
  const r = joined(setup({ fen: ROOKS })),
    good = { g: 0, j: -1, key: P.positionKey(r.board.start.pos), side: 'w' };
  prove(r, 0, 'w');
  for (const g of ['__proto__', 'length', 'constructor', 'at', '0', [0], 0.5, -1]) r.msg(1, 'proof', { ...good, g });
  assert.equal(r.board.game.online.proven.w, false);
  assert.deepEqual(
    O.toProve(r.state, 1).map((x) => x.side),
    ['w', 'b'],
  );
  assert.equal(O.stale(r.state, 1, { kind: 'proof', body: { ...good, g: '__proto__' } }), true);
});
test('a claim waits five minutes from the start of a rematch too', () => {
  const r = joined().moves(['e2e4', 'e7e5']).say(0, 'resign').say(0, 'over').say(1, 'offer', 'rematch');
  r.sys('away', 1, { since: T0 + r.at }).say(0, 'next', null, r.at + 10 * MIN);
  const from = r.at;
  assert.equal(O.can(r.state, 0, T0 + from).leftWin, false);
  assert.equal(O.can(r.state, 0, T0 + from).leftAt, T0 + from + 5 * MIN);
  assert.equal(r.say(0, 'claim', 'left-win', from + 5 * MIN - 1).result, null);
  assert.equal(r.say(0, 'claim', 'left-win', from + 5 * MIN).result.reason, 'left');
});
test('the browsers disagreeing after the end changes no clock', () => {
  for (const tc of [null, '5+3']) {
    const r = joined(setup({ tc })).moves(['e2e4']).say(0, 'resign'),
      { clock, result } = r.board.game;
    r.msg(1, 'cancel', { g: 0, why: 'mismatch' });
    assert.deepEqual(r.board.game.clock, clock);
    assert.deepEqual(r.result, result);
    assert.equal(O.game(r.state).ended, 'result');
  }
});
test('a message about an earlier offer or game counts for nothing in a later one', () => {
  // a "yes" to the first draw offer, not to the takeback offered since
  const r = joined().moves(['e2e4']).say(0, 'offer', 'draw'),
    yes = O.body(r.state, 'answer', true, 1);
  r.say(1, 'answer', false).say(0, 'offer', 'takeback').msg(1, 'answer', yes);
  assert.equal(r.board.steps.length, 1);
  assert.equal(r.state.offers[0].what, 'takeback');
  const two = joined().say(0, 'resign').say(0, 'over').say(1, 'offer', 'rematch'),
    old = O.body(two.state, 'next', null, 0);
  two.say(0, 'answer', false);
  assert.deepEqual(two.state.offers, [null, null], 'a rematch declined');
  two.say(1, 'offer', 'rematch').msg(0, 'next', old);
  assert.equal(two.state.games.length, 1);
  two.say(0, 'over').say(0, 'next').moves(['e2e4']);
  two.sys('away', 0, { since: T0 }, 7 * MIN);
  const before = two.board;
  for (const kind of ['resign', 'flag', 'cancel']) two.msg(1, kind, { g: 0 }, 13 * MIN);
  two
    .msg(1, 'claim', { g: 0, what: 'left-win' }, 13 * MIN)
    .msg(1, 'offer', { ...O.body(two.state, 'offer', 'draw', 1), g: 0 });
  assert.deepEqual(two.board, before);
  assert.deepEqual(two.state.offers, [null, null]);
  const c = joined().moves([...SHUFFLE, ...SHUFFLE]),
    claim = O.body(c.state, 'claim', 'draw', 0);
  c.moves(SHUFFLE).msg(0, 'claim', claim);
  assert.equal(c.result, null);
});
test('a draw offered before the opponent’s reply came is no offer in the new position', () => {
  const r = joined().moves(['e2e4']),
    ask = O.body(r.state, 'offer', 'draw', 0),
    stale = () => O.stale(r.state, 0, { kind: 'offer', body: ask });
  assert.equal(stale(), false);
  r.moves(['e7e5']);
  assert.equal(stale(), true);
  assert.deepEqual(r.msg(0, 'offer', ask).state.offers, [null, null]);
  // made with the asker's own move still on its way, it goes with that move
  const own = joined(),
    early = O.body(own.state, 'offer', 'draw', 0);
  own.moves(['e2e4']);
  assert.equal(O.stale(own.state, 0, { kind: 'offer', body: early }), false);
  assert.equal(own.msg(0, 'offer', early).state.offers[0].what, 'draw');
  // a takeback gives another position too, whoever asked for it
  for (const asker of [0, 1]) {
    const back = joined().moves(['e2e4', 'e7e5']),
      old = O.body(back.state, 'offer', 'draw', 0);
    back.say(asker, 'offer', 'takeback').say(1 - asker, 'answer', true);
    assert.equal(O.stale(back.state, 0, { kind: 'offer', body: old }), true);
    assert.deepEqual(back.msg(0, 'offer', old).state.offers, [null, null]);
  }
  assert.deepEqual(joined().msg(0, 'offer', { g: 0, what: 'draw' }).state.offers, [null, null], 'no rev');
});
test('an offer can’t count while the seat’s last one is open', () => {
  const r = joined().moves(['e2e4', 'e7e5']).say(0, 'offer', 'draw'),
    stale = (seat, what) => O.stale(r.state, seat, { kind: 'offer', body: O.body(r.state, 'offer', what, seat) });
  assert.deepEqual([stale(0, 'draw'), stale(0, 'takeback'), stale(1, 'draw')], [true, true, false]);
  r.say(1, 'answer', false);
  assert.equal(stale(0, 'draw'), false);
  r.say(0, 'resign').say(0, 'offer', 'rematch');
  assert.deepEqual([stale(0, 'rematch'), stale(1, 'rematch')], [true, false]);
});
test('a takeback asked for before the opponent’s reply came takes nothing more back', () => {
  const r = joined().moves(['e2e4', 'e7e5', 'g1f3']),
    ask = O.body(r.state, 'offer', 'takeback', 0);
  assert.equal(O.stale(r.state, 0, { kind: 'offer', body: ask }), false);
  r.moves(['b8c6']);
  assert.equal(O.stale(r.state, 0, { kind: 'offer', body: ask }), true);
  assert.deepEqual(r.msg(0, 'offer', ask).state.offers, [null, null]);
});
test('a side proven unable to mate can claim only a draw', () => {
  const r = joined(setup({ fen: ROOKS }));
  prove(prove(r, 0, 'w'), 1, 'w');
  r.sys('away', 1, { since: T0 + r.at });
  const at = r.at + 6 * MIN,
    can = O.can(r.state, 0, T0 + at);
  assert.deepEqual([can.leftWin, can.leftDraw], [false, true]);
  assert.equal(r.say(0, 'claim', 'left-win', at).result, null);
  assert.equal(r.say(0, 'claim', 'left-draw', at).result.result, '1/2-1/2');
});
test('an accepted takeback ends the other offer too, and a cancel comes after a flag that fell', () => {
  const r = joined().moves(['e2e4', 'e7e5']).say(0, 'offer', 'takeback').say(1, 'offer', 'draw');
  assert.ok(r.state.offers[1]);
  assert.deepEqual(r.say(1, 'answer', true).state.offers, [null, null]);
  const c = joined(setup({ tc: '5+3' })).moves(['e2e4']);
  assert.equal(c.say(1, 'cancel', null, 6 * MIN).result.reason, 'time');
});
test('nobody joins a room twice, and there are only two seats', () => {
  const r = joined().moves(['e2e4']),
    s = r.state;
  r.sys('join', 1, { name: 'Eve', rules: O.RULES });
  assert.equal(r.state.players[1].name, 'Ben');
  assert.equal(r.state.games.length, 1);
  for (const seat of [2, -1, null, '0']) r.put('resign', seat, 9, { g: 0 });
  assert.equal(r.result, null);
  assert.deepEqual(r.state.games, s.games);
});
test('an online list never asks the local prover', () => {
  P.setProver(() => true);
  try {
    const r = joined(setup({ tc: '5+3', fen: ROOKS })).moves(['a1a2']);
    assert.equal(r.result, null);
    assert.equal(r.say(0, 'flag', null, 6 * MIN).result.result, '1-0');
  } finally {
    P.setProver(null);
  }
});
test('a stopped or cancelled online game says so on its board', () => {
  const endedOf = (s, g) => O.boardOf(s, g, 0).game.online.ended;
  const r = joined().moves(['e2e4']);
  assert.equal('ended' in O.boardOf(r.state, 0, 0).game.online, false);
  assert.equal(endedOf(r.say(1, 'cancel').state, 0), 'cancelled');
  r.say(0, 'over').say(0, 'offer', 'rematch').say(1, 'next').moves(['d2d4', 'd7d5']);
  assert.equal(endedOf(r.state, 1), undefined);
  r.msg(1, 'move', { ...O.body(r.state, 'move', 'g1f3', 1), key: 'x' });
  assert.deepEqual([endedOf(r.state, 0), endedOf(r.state, 1)], ['cancelled', 'mismatch']);
  assert.equal(P.inProgress(O.boardOf(r.state, 1, 0)), false);
  // a disagreement after the end leaves the result
  const won = joined().moves(['e2e4']).say(0, 'resign').msg(1, 'cancel', { g: 0, why: 'mismatch' });
  assert.equal(endedOf(won.state, 0), undefined);
});
