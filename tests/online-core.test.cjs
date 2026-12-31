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
  const whole = r.state,
    s = whole;
  assert.equal(s.games.length, 2);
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
