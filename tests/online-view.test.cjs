// OnlineView (app/online-view.js): what the page says about an online game, from the room as OnlineRoom has it
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadUnit } = require('./load.cjs');
for (const f of ['chess-core', 'board-core', 'play-core', 'online-core', 'online-view']) loadUnit(f + '.js');
const { CODE, T0, MIN, SHUFFLE, setup, Room, joined, prove } = require('./fixtures/online-room-list.cjs');
const V = window.OnlineView,
  O = window.OnlineCore,
  P = window.PlayCore,
  B = window.BoardCore;

// OnlineRoom's get() for a list as this seat's page has it, `at` ms after the room was made (the last entry's time if
// left out). The page's clock is 5 s behind the server's
const NOW = T0 - 5000;
const room = (list, x = {}) => {
  const at = x.at ?? list.at;
  return {
    code: CODE,
    status: 'live',
    why: null,
    tries: 0,
    seat: 0,
    seatKept: true,
    state: list.state,
    unsent: [],
    refused: null,
    serverNow: () => T0 + at,
    ...x,
  };
};
const ids = (list) => list.map((a) => a.id);
// the panel in short: notice is its text, on the notice's actions
const said = (r, board) => {
  const p = V.panel(r, NOW, board);
  return {
    head: p.head,
    sub: p.sub,
    notice: p.notice && p.notice.text,
    on: p.notice ? ids(p.notice.actions) : [],
    actions: ids(p.actions),
  };
};
const boardOf = (list, seat = 0) => O.boardOf(list.state, list.state.games.length - 1, seat);
const begun = (x) => joined(x).moves(['e2e4', 'e7e5']);
const ended = () => begun().say(1, 'resign').say(1, 'over');
const closed = (why) => ({ status: 'closed', why });
const RELOAD = 'This page can’t go on with the game as it is. Reload it to try again.';
const GAME = ['takeback', 'draw', 'resign'];

test('every row of the panel', () => {
  const early = { status: 'joining', state: O.empty(CODE), seat: null };
  // [the room, head, sub, notice, its actions, actions]
  const rows = {
    'a result': [room(ended()), '1–0', 'Black resigned', null, [], ['rematch', 'analyse']],
    cancelled: [room(joined().say(1, 'cancel')), 'No result', 'Game cancelled', null, [], ['rematch', 'analyse']],
    'the pages disagree': [
      room(begun().msg(1, 'cancel', { g: 0, why: 'mismatch' })),
      'No result',
      'The two pages disagreed about the position',
      null,
      [],
      ['analyse'],
    ],
    replaced: [room(begun(), closed('replaced')), 'Your move', '', 'This game is open in another tab.', ['here'], []],
    version: [room(begun(), closed('version')), 'Your move', '', RELOAD, ['reload'], []],
    error: [room(begun(), { ...closed('error'), seat: 1 }), 'Ann to move', '', RELOAD, ['reload'], []],
    'no server for this copy': [
      room(begun(), closed('unavailable')),
      'Your move',
      '',
      'Online play isn’t available on this copy of the page.',
      [],
      [],
    ],
    'over on the other page': [
      room(begun().say(1, 'over')),
      'Your move',
      '',
      'The other page says this game has ended. Reload this page to catch up.',
      ['reload'],
      GAME,
    ],
    joining: [room(new Room(), early), 'Connecting…', '', null, [], []],
    'joining again': [
      room(new Room(), { ...early, tries: 1 }),
      'Connecting…',
      'The game server can’t be reached. Trying again…',
      null,
      [],
      [],
    ],
    reconnecting: [room(begun(), { status: 'reconnecting', tries: 1 }), 'Your move', 'Reconnecting…', null, [], GAME],
    'my move': [room(begun()), 'Your move', '', null, [], GAME],
    'their move': [room(begun().moves(['g1f3'])), 'Ben to move', '', null, [], GAME],
    'no names': [
      room(new Room(null, { names: ['', ''] }).join().moves(['e2e4'])),
      'Black to move',
      '',
      null,
      [],
      ['takeback', 'draw', 'cancel'],
    ],
    check: [room(begun().moves(['f1b5', 'a7a6', 'b5d7'])), 'Ben to move', 'Check', null, [], GAME],
    'before the first move': [
      room(joined(setup({ tc: '5+3' }))),
      'Your move',
      'The clocks start with White’s first move',
      null,
      [],
      ['cancel'],
    ],
    'a start with Black to move': [
      room(joined(setup({ tc: '5+3', fen: '4k3/4p3/8/8/8/8/4P3/4K3 b - - 0 1' }))),
      'Ben to move',
      'The clocks start with Black’s first move',
      null,
      [],
      ['cancel'],
    ],
    'a draw to claim': [
      room(joined().moves([...SHUFFLE, ...SHUFFLE])),
      'Your move',
      'Threefold repetition: claim a draw',
      null,
      [],
      ['claimDraw', 'takeback', 'resign'],
    ],
  };
  for (const [name, [r, head, sub, notice, on, actions]] of Object.entries(rows))
    assert.deepEqual(said(r), { head, sub, notice, on, actions }, name);
  assert.equal(V.panel(rows.reconnecting[0], NOW).warn, true);
  assert.equal(V.panel(rows.check[0], NOW).warn, false);
});

test('a move on its way says so once it takes longer than usual', () => {
  const list = begun(),
    move = { id: 3, kind: 'move', body: O.body(list.state, 'move', 'g1f3', 0), own: true },
    at = (t) => said(room(list, { unsent: [{ ...move, at: t }] }));
  assert.equal(at(NOW - 100).sub, '');
  assert.equal(at(NOW - 601).sub, 'Sending your move…');
  assert.equal(at(null).sub, 'Sending your move…');
  assert.deepEqual(at(NOW).actions, ['draw', 'resign'], 'a takeback would be of another position');
});

test('every notice of a game', () => {
  const draw = begun().say(1, 'offer', 'draw'),
    away = begun().sys('away', 1, { since: T0 + 4000 });
  const waiting = (kind, body) => ({ unsent: [{ id: 3, at: NOW, kind, body, own: true }] }),
    full = (kind, body) => ({ refused: { kind, body, why: 'full' } });
  const rows = [
    [room(draw), 'Ben offers a draw.', ['accept', 'decline']],
    [room(begun().say(1, 'offer', 'takeback')), 'Ben asks to take back their last move.', ['accept', 'decline']],
    [
      room(away, { at: 4000 + 48e3 }),
      'Ben has lost the connection. If they aren’t back in 4:12, you can claim the win or call it a draw.',
      [],
    ],
    [
      room(away, { at: 4000 + 5 * MIN }),
      'Ben has lost the connection. You can claim the win or call it a draw.',
      ['claimWin', 'claimLeft'],
    ],
    [room(begun().say(0, 'offer', 'draw')), 'Draw offered. Waiting for Ben.', []],
    [room(begun().say(0, 'offer', 'takeback')), 'Takeback asked for. Waiting for Ben.', []],
    [room(begun(), waiting('offer', { g: 0, what: 'draw' })), 'Draw offered. Waiting for Ben.', []],
    [room(begun().say(0, 'offer', 'draw').say(1, 'answer', false)), 'Ben declined the draw.', []],
    [room(begun().say(0, 'offer', 'takeback').say(1, 'answer', false)), 'Ben declined the takeback.', []],
    [room(begun(), full('move', {})), 'The room takes no more messages for this game.', []],
    [room(ended().say(1, 'offer', 'rematch')), 'Ben wants a rematch.', ['playAgain', 'decline']],
    [room(ended().say(0, 'offer', 'rematch')), 'Rematch offered. Waiting for Ben.', []],
    [room(ended().sys('away', 1, { since: T0 })), 'Ben has left.', []],
    [room(ended().say(0, 'offer', 'rematch').say(1, 'answer', false)), 'Ben declined the rematch.', []],
    [
      room(ended(), full('offer', { g: 0, what: 'rematch' })),
      'This room is full. Make a new invite to play again.',
      [],
    ],
    [
      room(ended().say(1, 'offer', 'rematch'), full('next', {})),
      'This room is full. Make a new invite to play again.',
      [],
    ],
  ];
  for (const [r, text, on] of rows) {
    const s = said(r);
    assert.deepEqual([s.notice, s.on], [text, on]);
  }
  const over = (r) => said(r).actions;
  assert.deepEqual(over(room(ended().sys('away', 1, { since: T0 }))), ['analyse']);
  assert.deepEqual(over(room(ended().say(1, 'offer', 'rematch'))), ['analyse']);
  assert.deepEqual(over(room(ended().say(0, 'offer', 'rematch'))), ['analyse']);
  assert.deepEqual(over(room(ended(), full('offer', { g: 0, what: 'rematch' }))), ['analyse']);
  // an answer on its way isn't given twice, and a seat has one open offer
  assert.equal(said(room(draw, waiting('answer', {}))).notice, null);
  assert.deepEqual(over(room(begun().say(0, 'offer', 'draw'))), ['resign']);
  // the server starts no new game once either player has sent NEXT_CAP messages, and tells only the one who asks
  const long = (seat, n) => {
    const l = ended().say(0, 'offer', 'rematch');
    while (l.state.entries.filter((e) => e.seat === seat && e.id != null).length < n) l.msg(seat, 'flag', { g: 0 });
    return room(l, { seat: 0 });
  };
  for (const seat of [0, 1]) {
    assert.equal(said(long(seat, V.NEXT_CAP - 1)).notice, 'Rematch offered. Waiting for Ben.');
    const r = long(seat, V.NEXT_CAP);
    for (const mine of [0, 1]) {
      const s = said({ ...r, seat: mine });
      assert.deepEqual(
        [s.notice, s.on, s.actions],
        ['This room is full. Make a new invite to play again.', [], ['analyse']],
      );
    }
  }
  // what ticks is told apart from what is announced
  assert.equal(V.panel(rows[2][0], NOW).notice.said, 'Ben has lost the connection.');
  assert.equal(V.panel(rows[3][0], NOW).notice.said, rows[3][1]);
});

test('the page and the server agree on when a room is full', async () => {
  assert.equal(V.NEXT_CAP, (await import('../server/room-core.js')).NEXT_CAP);
});

test('the panel needs no findLast (Firefox before 104, Chrome before 97)', () => {
  const kept = Object.getOwnPropertyDescriptor(Array.prototype, 'findLast');
  delete Array.prototype.findLast;
  try {
    const list = begun().say(0, 'offer', 'draw').say(1, 'answer', false);
    assert.equal(said(room(list)).notice, 'Ben declined the draw.');
  } finally {
    Object.defineProperty(Array.prototype, 'findLast', kept);
  }
});

test('a name in the text is marked, so it can be shown as one', () => {
  const p = V.panel(room(begun().say(0, 'offer', 'draw')), NOW),
    { text, at } = p.notice;
  assert.equal(p.who, 'Ben');
  assert.equal(text.slice(at, at + p.who.length), 'Ben');
  // even one that is also part of a word before it
  const e = new Room(null, { names: ['Ann', 'e'] }).join().moves(['e2e4']).say(0, 'offer', 'draw'),
    q = V.panel(room(e), NOW);
  assert.equal(q.notice.text.slice(q.notice.at), 'e.');
});

test('a claim is offered only while connected', () => {
  const list = begun().sys('away', 1, { since: T0 }),
    on = (l, x) => said(room(l, { at: 6 * MIN, ...x })).on;
  assert.deepEqual(on(list), ['claimWin', 'claimLeft']);
  assert.deepEqual(on(list, { status: 'reconnecting' }), []);
  const lone = joined(setup({ fen: '4k2q/8/8/8/8/8/8/4K3 w - - 0 1' })).sys('away', 1, { since: T0 });
  assert.deepEqual(on(lone), ['claimLeft']);
  assert.equal(said(room(lone, { at: 6 * MIN })).notice, 'Ben has lost the connection. You can call it a draw.');
  // an offer left open by a player who has gone doesn't hide the claims
  const asked = begun().say(1, 'offer', 'draw').sys('away', 1, { since: T0 });
  assert.deepEqual(on(asked), ['claimWin', 'claimLeft']);
  assert.deepEqual(on(asked, { at: MIN }), ['accept', 'decline']);
});

test('Cancel game until both have moved, Resign after, and both ask', () => {
  const act = (list, id) => V.panel(room(list), NOW).actions.find((a) => a.id === id);
  assert.deepEqual(act(joined().moves(['e2e4']), 'cancel').ask, {
    text: 'Cancel this game? It ends for both of you, with no result.',
    yes: 'Cancel game',
    no: 'Keep playing',
  });
  assert.equal(act(joined().moves(['e2e4']), 'resign'), undefined);
  assert.deepEqual(act(begun(), 'resign').ask, { text: 'Resign this game?', yes: 'Resign', no: 'Keep playing' });
  assert.equal(act(begun(), 'cancel'), undefined);
});

test('a finished game offers a rematch only while connected, and analysis always', () => {
  const on = (x) => said(room(ended(), x)).actions;
  assert.deepEqual(on({}), ['rematch', 'analyse']);
  assert.deepEqual(on({ status: 'reconnecting' }), ['analyse']);
  assert.deepEqual(on(closed('replaced')), ['here', 'analyse']);
  assert.deepEqual(on(closed('gone')), ['analyse']);
  assert.equal(said(room(ended().sys('away', 1, { since: T0 }), closed('gone'))).notice, null);
});

test('a game on the board whose room says nothing yet, or no more, is shown as it was kept', () => {
  const none = { code: null, status: 'idle', why: null, tries: 0, seat: null, state: null, unsent: [], refused: null };
  assert.deepEqual(said(none, boardOf(ended())), {
    head: '1–0',
    sub: 'Black resigned',
    notice: null,
    on: [],
    actions: ['analyse'],
  });
  const gone = P.endOnline(boardOf(begun()), 'gone');
  assert.equal(said(none, gone).head, 'No result');
  assert.equal(said(room(begun(), closed('gone')), gone).head, 'No result');
  assert.equal(said(room(begun(), closed('gone'))).head, 'No result');
  assert.equal(said(none, boardOf(begun())).head, 'Connecting…');
  // a finished game keeps its result while its room is joined again
  const back = said(room(new Room(), { status: 'joining', state: O.empty(CODE), seat: null }), boardOf(ended()));
  assert.deepEqual([back.head, back.actions], ['1–0', ['analyse']]);
});

test('joined, with the list still on its way, is Connecting', () => {
  const s = said(room(new Room(), { state: O.empty(CODE), tries: 1 }));
  assert.deepEqual([s.head, s.sub], ['Connecting…', '']);
});

test('every text of the invite dialog', () => {
  const href = 'https://chess.test/?x=1#y',
    link = 'https://chess.test/#join=' + CODE,
    wait = new Room(),
    empty = { state: O.empty(CODE), seat: null },
    joining = room(wait, { status: 'joining', ...empty }),
    again = room(wait, { status: 'joining', tries: 1, ...empty });
  const unreachable = 'The game server can’t be reached. Check that you’re online, then try again.',
    trying = 'The game server can’t be reached. Trying again…',
    none = 'Online play isn’t available on this copy of the page.',
    send = 'Send this link to your friend. The game starts when they open it. An unused invite expires after an hour.',
    versions =
      'You and your friend have different versions of this page. Reload it on both sides, then make a new invite.',
    expired = 'This invite has expired. Make a new one.';
  // under way or waiting: [the room, the rest, text, link, waiting]
  const fine = [
    [null, { made: null }, 'Creating the invite…', null, false],
    [joining, { made: true }, send, link, true],
    [room(wait), { made: true }, send, link, true],
    [room(wait), {}, send, link, true],
    [room(wait, { status: 'reconnecting' }), { made: true }, 'Reconnecting…', link, true],
    [again, { made: true }, trying, link, true],
    [joining, {}, 'Joining…', null, false],
    [again, {}, trying, null, false],
  ];
  // [the room, the rest, text, actions]
  const bad = [
    [joining, { online: false }, unreachable, ['retry']],
    [null, { made: null, err: 'unavailable' }, unreachable, ['retry']],
    [null, { made: null, err: 'refused' }, 'The server won’t take this position. Start from another one.', []],
    [null, { made: null, err: 'none' }, none, []],
    [room(wait, { ...closed('unavailable'), ...empty }), {}, none, []],
    [room(wait, { ...closed('full'), ...empty }), {}, 'This game already has two players.', []],
    [
      room(wait, { ...closed('gone'), ...empty }),
      {},
      'This invite has expired or was cancelled. Ask for a new one.',
      [],
    ],
    [room(wait, closed('gone')), {}, expired, []],
    [room(wait, { ...closed('gone'), ...empty }), { made: true }, expired, []],
    [room(new Room(null, { rules: 'x' }).join()), { made: true }, versions, []],
    [room(new Room(setup({ side: 'x' })).join(), { seat: 1 }), {}, versions, []],
    [room(wait, closed('version')), {}, versions, []],
    [room(wait, closed('replaced')), {}, 'This invite is open in another tab.', ['here']],
    [room(wait, closed('error')), {}, 'The game server refused this page. Reload it, then try again.', ['reload']],
  ];
  const get = (r, x) => {
    const v = V.invite(r, { online: true, href, ...x });
    return [v.text, v.link, ids(v.actions), v.bad, v.waiting];
  };
  for (const [r, x, text, to, waiting] of fine) assert.deepEqual(get(r, x), [text, to, [], false, waiting]);
  for (const [r, x, text, actions] of bad) assert.deepEqual(get(r, x), [text, null, actions, true, false]);
});

test('which room the page should be in', () => {
  const free = B.fromFen(),
    on = boardOf(begun()),
    done = boardOf(ended()),
    off = (why) => P.endOnline(on, why),
    want = (x) => V.wanted({ invite: null, board: free, editing: false, hasSeat: true, ...x });
  assert.equal(want({}), null);
  assert.equal(want({ board: null }), null);
  assert.equal(want({ board: P.start(free, null) }), null, 'a local game');
  assert.equal(want({ invite: 'bcdefghjkm' }), 'bcdefghjkm');
  assert.equal(want({ invite: 'bcdefghjkm', board: on }), 'bcdefghjkm');
  assert.equal(want({ board: on }), CODE, 'a reload');
  const closing = { invite: 'bcdefghjkm', closing: true };
  assert.equal(want({ ...closing, board: on }), CODE, 'a game rejoined while an invite is given up');
  for (const board of [null, free, done, off('gone')])
    assert.equal(want({ ...closing, board }), 'bcdefghjkm', 'nothing else hurries it');
  assert.equal(want({ ...closing, board: on, editing: true }), 'bcdefghjkm');
  assert.equal(want({ board: on, hasSeat: false }), CODE, 'the room says that the seat is lost');
  assert.equal(want({ board: on, editing: true }), null);
  assert.equal(want({ board: done }), CODE, 'for a rematch');
  assert.equal(want({ board: done, hasSeat: false }), null);
  assert.equal(want({ board: off('cancelled') }), CODE);
  assert.equal(want({ board: off('cancelled'), hasSeat: false }), null);
  assert.equal(want({ board: off('gone') }), null);
  assert.equal(want({ board: off('mismatch') }), null);
});

test('a room is the board’s only with its code, its seat and its last game', () => {
  const list = begun(),
    on = boardOf(list);
  assert.equal(V.isBoards(room(list), on), true);
  assert.equal(V.isBoards(room(list, { code: '23456789ab' }), on), false, 'another room’s first game');
  assert.equal(V.isBoards(room(list, { seat: null }), on), false);
  assert.equal(V.isBoards(room(list, { state: O.empty(CODE) }), on), false, 'before the list');
  assert.equal(V.isBoards(room(ended().say(0, 'offer', 'rematch').say(1, 'next')), on), false, 'the game before');
  assert.equal(V.isBoards(room(list), B.fromFen()), false);
  assert.equal(V.isBoards(room(list), null), false);
});

test('a list changes only its own game on the page', () => {
  const list = begun(),
    held = boardOf(joined().moves(['e2e4'])),
    other = B.fromFen(),
    ask = (r, h, x = {}) => V.commits(r, h, { invite: null, kept: null, ...x });
  assert.deepEqual(ask(room(list), held), { board: boardOf(list), earlier: [] });
  assert.equal(ask(room(list), other).board, null, 'a board opened meanwhile stays');
  assert.equal(ask(room(list), null).board, null);
  assert.deepEqual(ask(room(list), other, { invite: { code: CODE } }).board, boardOf(list), 'the invite’s game starts');
  for (const x of [{ closing: true }, { asks: true }])
    assert.equal(ask(room(list), other, { invite: { code: CODE, ...x } }).board, null, 'one given up starts none');
  assert.equal(ask(room(new Room()), other, { invite: { code: CODE } }).board, null, 'nobody has joined');
  for (const why of ['gone', 'full']) {
    const r = room(list, closed(why)),
      won = P.resign(boardOf(list), 0, 'b');
    assert.equal(ask(r, held).board.game.online.ended, 'gone');
    assert.equal(ask(r, held, { kept: won }).board, won);
    assert.equal(ask(r, held, { kept: held }).board.game.online.ended, 'gone');
    const split = P.endOnline(boardOf(list), 'mismatch');
    assert.equal(ask(r, held, { kept: split }).board, split, 'My games knows why it ended without a result');
    assert.equal(ask(r, won).board, null, 'one that is over stays as it is');
    assert.equal(ask(r, other).board, null);
    // before any list came
    const none = room(new Room(), { ...closed(why), state: O.empty(CODE), seat: null });
    assert.equal(ask(none, held).board.game.online.ended, 'gone');
  }
  const again = ended().say(0, 'offer', 'rematch').say(1, 'next'),
    both = ask(room(again), boardOf(ended()));
  assert.equal(both.board.game.online.g, 1);
  assert.deepEqual(both.earlier, [boardOf(ended())]);
});

test('an invite given up is done with once no game can come of it', () => {
  const done = (l, x) => V.cancelled(room(l, x));
  assert.equal(done(new Room()), false, 'a friend may still join');
  assert.equal(done(new Room(), { state: O.empty(CODE), seat: null, status: 'joining' }), false);
  assert.equal(done(new Room(), closed('gone')), true);
  assert.equal(done(joined()), false, 'a friend joined first: that game is to be cancelled');
  assert.equal(done(joined().say(0, 'cancel')), true);
  assert.equal(done(new Room(null, { rules: 'x' }).join()), true, 'no game could start');
});

test('a friend who gives up joining has a game to cancel once their join is out', () => {
  const inv = { code: CODE, fresh: true },
    r = (x) => room(new Room(), { status: 'joining', state: O.empty(CODE), seat: null, asked: true, ...x }),
    has = (x, i = inv) => V.mayHaveJoined(r(x), i);
  assert.equal(has({}), true);
  assert.equal(has({ asked: false }), false, 'the server has not heard of them');
  assert.equal(has({}, { ...inv, fresh: false }), false, 'a seat from before: its game goes on');
  assert.equal(has({}, { ...inv, asks: true }), false);
  assert.equal(has(closed('full')), false);
  assert.equal(has({ code: '23456789ab' }), false);
  assert.equal(has({}, null), false);
});

test('a declined offer is said until something else happens', () => {
  const no = () => begun().say(0, 'offer', 'draw').say(1, 'answer', false),
    notice = (l) => said(room(l)).notice;
  assert.equal(notice(no()), 'Ben declined the draw.');
  assert.equal(notice(no().sys('away', 1, { since: T0 }).sys('back', 1, {})), 'Ben declined the draw.');
  assert.equal(notice(prove(no(), 1, 'w')), 'Ben declined the draw.');
  assert.equal(notice(no().moves(['g1f3'])), null);
  assert.equal(notice(no().say(1, 'offer', 'draw')), 'Ben offers a draw.');
  assert.equal(notice(no().say(1, 'offer', 'draw').say(0, 'answer', false)), null, 'my own answer');
  assert.equal(said(room(no(), { seat: 1 })).notice, null, 'the one who declined knows');
});

test('a draw or takeback declined during a game is not said under its result', () => {
  for (const what of ['draw', 'takeback']) {
    const l = joined(setup({ tc: '5+3' }))
      .moves(['e2e4', 'e7e5'])
      .say(0, 'offer', what)
      .say(1, 'answer', false);
    assert.match(said(room(l)).notice, /^Ben declined/);
    l.say(1, 'flag', null, l.at + 6 * MIN).say(1, 'over');
    const v = said(room(l));
    assert.equal(v.head, '0–1', 'White’s flag fell');
    assert.equal(v.notice, null, what);
  }
});

test('no Offer a draw where a draw can be claimed', () => {
  const has = (l) => said(room(l)).actions.includes('draw');
  assert.equal(has(joined().moves([...SHUFFLE, ...SHUFFLE])), false);
  assert.equal(has(joined()), false, 'nor before a move');
  assert.equal(has(begun()), true);
  assert.equal(has(begun().say(1, 'offer', 'draw')), false, 'Accept is there');
});

test('the page warns when a reload would lose the seat', () => {
  const text = 'This browser can’t store your place in the game: if you reload this page, you lose it.',
    note = (r) => V.panel(r, NOW).note;
  assert.equal(note(room(begun(), { seatKept: false })), text);
  assert.equal(note(room(begun())), null);
  assert.equal(note(room(ended(), { seatKept: false })), null);
  const ask = (x) => V.invite(room(new Room(), x), { made: true, online: true, href: 'https://a.test/' }).warn;
  assert.equal(ask({ seatKept: false }), text);
  assert.equal(ask({}), null);
});

test('the link and its code', () => {
  assert.equal(V.link(CODE, 'https://a.test/x/?pgn=1#join=old'), 'https://a.test/x/#join=' + CODE);
  assert.equal(V.link(CODE, 'http://127.0.0.1:8765/'), 'http://127.0.0.1:8765/#join=' + CODE);
  assert.equal(V.codeIn('#join=ABCDEFGHJK'), CODE);
  assert.equal(V.codeIn('#join=' + CODE), CODE);
  for (const x of ['#join=x', '', '#join=abcdefghj0', '#join=' + CODE + 'a', '#' + CODE, null])
    assert.equal(V.codeIn(x), null);
});

test('what a link does to a page that is busy with something else', () => {
  const free = B.fromFen(),
    playing = boardOf(begun()),
    other = '23456789ab',
    step = (x) =>
      V.linkStep({ code: CODE, invite: null, waiting: false, board: free, editing: false, hasSeat: false, ...x });
  assert.equal(step(), 'join');
  assert.equal(step({ board: null }), 'join', 'over a loaded game');
  assert.equal(step({ board: playing }), 'stay', 'the game on the board');
  assert.equal(step({ board: playing, code: other }), 'join');
  assert.equal(step({ board: playing, editing: true }), 'join', 'the game under the editor');
  assert.equal(step({ board: P.endOnline(playing, 'gone') }), 'join', 'it says so again');
  assert.equal(step({ invite: { code: CODE }, waiting: true }), 'stay', 'the invite waiting here');
  assert.equal(step({ invite: { code: other }, waiting: true }), 'cancel first');
  assert.equal(step({ invite: { code: null }, waiting: false }), 'join', 'one still being made, no link out yet');
  assert.equal(step({ invite: { code: other }, waiting: false }), 'join', 'an invite that has failed');
});
test('an offer or a result leaves the step shown, the opponent’s move goes to it', () => {
  const shown = { ...boardOf(begun(), 1), upto: 0 },
    to = (list) => V.follow(shown, boardOf(list, 1));
  assert.equal(to(begun().say(1, 'offer', 'draw')).upto, 0);
  assert.equal(to(begun().say(1, 'resign')).upto, 0);
  assert.equal(to(begun().say(1, 'resign')).steps, shown.steps);
  assert.equal(to(begun().moves(['g1f3'])).upto, 2);
  assert.equal(to(begun().say(0, 'offer', 'takeback').say(1, 'answer', true)).upto, -1);
  assert.equal(V.follow(B.fromFen(), boardOf(begun())).upto, 1);
  // a rematch from the same start is another game
  const again = ended().say(0, 'offer', 'rematch').say(1, 'next');
  assert.equal(V.follow({ ...shown, upto: 1 }, boardOf(again)).upto, -1);
});

test('a step back while the player’s own move is on its way is kept when the list has it', () => {
  const kept = boardOf(begun()),
    list = begun().moves(['g1f3']),
    drawn = B.withPending(kept, list.state.games[0].board.steps[2]);
  assert.equal(V.follow(kept, boardOf(list)).upto, 2);
  for (const to of [1, 0, -1]) {
    const back = B.step(kept, drawn, to);
    // an offer meanwhile changes nothing
    const still = V.follow(back, boardOf(begun().say(1, 'offer', 'draw')));
    for (const b of [back, still]) {
      const next = V.follow(b, boardOf(list));
      assert.deepEqual([next.steps.length, next.upto, !!next.stay], [3, to, false]);
    }
    // the opponent's reply came with it
    assert.equal(V.follow(back, boardOf(begun().moves(['g1f3', 'b8c6']))).upto, 3);
  }
});
