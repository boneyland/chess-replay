// OnlineRoom (app/online-room.js): the page's connection to a room, against a fake socket and a clock turned by hand
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadUnit } = require('./load.cjs');
loadUnit('chess-core.js');
loadUnit('board-core.js');
loadUnit('play-core.js');
loadUnit('online-core.js');
loadUnit('online-room.js');
const O = window.OnlineCore,
  R = window.OnlineRoom,
  CC = window.ChessCore;

const CODE = 'abcdefghjk',
  KEY = 'k'.repeat(32),
  URL_ = 'https://rooms.test',
  T0 = 1e12,
  MIN_MS = 60e3,
  settled = () => new Promise((done) => setImmediate(done));

function fakeClock() {
  let timers = [];
  const c = {
    t: T0,
    now: () => c.t,
    after(ms, fn) {
      const x = { at: c.t + ms, fn };
      timers.push(x);
      return () => void (timers = timers.filter((y) => y !== x));
    },
    // the computer's clock put back; a timer counts the time that passes, whatever the clock says
    back(ms) {
      c.t -= ms;
      timers.forEach((x) => (x.at -= ms));
    },
    go(ms) {
      const end = c.t + ms;
      for (;;) {
        const next = timers.filter((x) => x.at <= end).sort((a, b) => a.at - b.at)[0];
        if (!next) break;
        timers = timers.filter((x) => x !== next);
        c.t = Math.max(c.t, next.at);
        next.fn();
      }
      c.t = end;
    },
  };
  return c;
}
const fakeStorage = (init = {}) => {
  const m = new Map(Object.entries(init));
  return {
    m,
    getItem: (k) => m.get(k) ?? null,
    setItem: (k, v) => void m.set(k, v),
    removeItem: (k) => void m.delete(k),
  };
};

// a page in a room, its server played by hand: `list` is the room's, `ahead` how far the server's clock is ahead
function page({
  storage = fakeStorage(),
  ahead = 0,
  fetch,
  prove = async () => 'winnable',
  url = URL_,
  tc = null,
} = {}) {
  const clock = fakeClock(),
    socks = [];
  const list = [];
  let shown = 0;
  const p = {
    clock,
    socks,
    list,
    storage,
    get shown() {
      return shown;
    },
    get sock() {
      return socks[socks.length - 1];
    },
    serverNow: () => clock.t + ahead,
    // an entry on the room's list
    entry(seat, id, kind, body, at = p.serverNow()) {
      const e = { n: list.length + 1, at, seat, id, kind, body };
      list.push(e);
      return e;
    },
    push: (...es) => p.sock.say({ t: 'list', entries: es }),
    // the server takes the join, and sends what the page doesn't have
    joined(seat = 0) {
      const { after } = p.sock.sent.map((x) => x !== 'ping' && JSON.parse(x)).find((m) => m && m.t === 'join'),
        ids = list.filter((e) => e.seat === seat && e.id).map((e) => e.id);
      p.sock.say({ t: 'joined', seat, lastId: Math.max(0, ...ids), now: p.serverNow() });
      const rest = list.slice(after);
      if (rest.length) p.push(...rest);
    },
    // connected, both players there, the game begun
    start(seat = 0) {
      p.entry(0, null, 'create', { setup: { tc, side: 'w', fen: CC.START_FEN }, name: 'Ann', rules: O.RULES });
      p.entry(1, null, 'join', { name: 'Ben', rules: O.RULES });
      p.room.open(CODE, { name: 'Ann' });
      p.sock.open();
      p.joined(seat);
      return p;
    },
    // what the page sent on its last connection, its messages only
    msgs: () =>
      p.sock.sent
        .filter((x) => x !== 'ping')
        .map((x) => JSON.parse(x))
        .filter((m) => m.t === 'msg'),
    // the server counts the page's message (its last one)
    count(m = p.msgs().at(-1), seat = 0) {
      const e = p.entry(seat, m.id, m.kind, m.body);
      p.push(e);
    },
    move(uci) {
      return p.room.send('move', O.body(p.room.get().state, 'move', uci, p.room.get().seat));
    },
    offer(what) {
      const { state, seat } = p.room.get();
      return p.room.send('offer', O.body(state, 'offer', what, seat));
    },
    // the other player's message
    other(kind, x, seat = 1) {
      p.push(p.entry(seat, list.length + 100, kind, O.body(O.replay(CODE, list), kind, x, seat)));
    },
    get steps() {
      return O.game(p.room.get().state)
        .board.steps.map((s) => s.san)
        .join(' ');
    },
  };
  p.room = R.create({
    url,
    fetch,
    makeSocket(u) {
      const s = {
        url: u,
        at: clock.t - T0,
        sent: [],
        send: (x) => void s.sent.push(x),
        close: () => void (s.shut = true),
        open: () => s.onopen(),
        say: (m) => s.onmessage({ data: typeof m === 'string' ? m : JSON.stringify(m) }),
        end: (code) => s.onclose({ code }),
      };
      socks.push(s);
      return s;
    },
    now: clock.now,
    after: clock.after,
    seats: R.seats(storage),
    newKey: () => KEY,
    prove,
    onChange: () => shown++,
  });
  return p;
}

test('joining: the key is stored before it is sent, and found again after a reload', () => {
  const p = page();
  p.room.open(CODE, { name: 'Ann' });
  assert.equal(p.sock.url, 'wss://rooms.test/rooms/abcdefghjk/ws');
  assert.match(p.storage.m.get('chess-video.rooms.v1'), new RegExp(KEY));
  assert.equal(p.sock.url.includes(KEY), false);
  assert.equal(p.room.get().status, 'joining');
  p.sock.open();
  assert.deepEqual(JSON.parse(p.sock.sent[0]), { t: 'join', v: 1, key: KEY, name: 'Ann', rules: O.RULES, after: 0 });
  const again = page({ storage: p.storage });
  const seats = R.seats(p.storage);
  assert.equal(seats.get(CODE), KEY);
  seats.put(CODE, 'z'.repeat(32));
  again.room.open(CODE, { name: 'Ann' });
  again.sock.open();
  assert.equal(JSON.parse(again.sock.sent[0]).key, 'z'.repeat(32));
});
test('the seats kept are the newest ten, and bad storage does no harm', () => {
  const s = fakeStorage(),
    seats = R.seats(s);
  for (let i = 0; i < 12; i++) seats.put('room' + String(i).padStart(6, '0'), KEY);
  const later = R.seats(s);
  assert.equal(later.get('room000001'), null);
  assert.equal(later.get('room000002'), KEY);
  later.remove('room000002');
  assert.equal(R.seats(s).get('room000002'), null);
  for (const v of ['{', '7', '[null,{"code":5}]', '{"a":1}']) {
    const bad = R.seats(fakeStorage({ 'chess-video.rooms.v1': v }));
    assert.equal(bad.get(CODE), null);
    assert.equal(bad.put(CODE, KEY), true);
  }
  // full or forbidden: the seat lasts as long as the page
  const no = () => {
    throw new Error('no');
  };
  const none = R.seats({ getItem: no, setItem: no, removeItem: no });
  assert.equal(none.put(CODE, KEY), false);
  assert.equal(none.get(CODE), KEY);
});
test('a room made here is known as such after a reload, before its server answers', async () => {
  const p = page({ fetch: async () => ({ status: 201, json: async () => ({ code: CODE }) }) });
  assert.deepEqual(await p.room.make({ name: 'Ann', setup: {} }), { code: CODE });
  assert.equal(R.seats(p.storage).made(CODE), true);
  p.room.open(CODE, { name: 'Ann' });
  const later = page({ storage: p.storage });
  later.room.open(CODE, { name: 'Ann' });
  assert.equal(R.seats(p.storage).made(CODE), true, 'joining it again keeps that');
  const friend = page();
  friend.room.open(CODE, { name: 'Ben' });
  assert.equal(R.seats(friend.storage).made(CODE), false);
  assert.equal(R.seats(fakeStorage()).made(CODE), false);
});
test('a move is sent, and waits until the list has it', () => {
  const p = page().start();
  assert.equal(p.room.get().status, 'live');
  assert.equal(p.room.get().seat, 0);
  assert.equal(p.move('e2e4'), true);
  assert.equal(p.move('d2d4'), false, 'one at a time');
  assert.deepEqual(
    p.msgs().map((m) => [m.id, m.kind, m.body.uci]),
    [[1, 'move', 'e2e4']],
  );
  assert.equal(p.room.get().unsent.length, 1);
  p.count();
  assert.equal(p.room.get().unsent.length, 0);
  assert.equal(p.steps, 'e4');
  assert.equal(p.room.send('answer', null), false, 'nothing to answer');
});
test('a counted move whose answer was lost is not sent again', () => {
  const p = page().start();
  p.move('e2e4');
  const m = p.msgs()[0];
  p.entry(0, m.id, m.kind, m.body);
  p.sock.end(1006);
  assert.equal(p.room.get().status, 'reconnecting');
  p.clock.go(500);
  p.sock.open();
  // told of the seat, but not yet of the list
  p.sock.say({ t: 'joined', seat: 0, lastId: 1, now: p.serverNow() });
  assert.deepEqual(p.msgs(), []);
  p.push(p.list[2]);
  assert.deepEqual(p.msgs(), []);
  assert.equal(p.steps, 'e4');
  assert.equal(p.room.get().unsent.length, 0);
});
test('one that wasn’t counted is sent again, once', () => {
  const p = page().start();
  p.move('e2e4');
  p.sock.end(1006);
  p.offer('draw');
  p.clock.go(500);
  p.sock.open();
  p.joined();
  assert.deepEqual(
    p.msgs().map((m) => [m.id, m.kind]),
    [
      [1, 'move'],
      [2, 'offer'],
    ],
  );
  p.count(p.msgs()[0]);
  p.count(p.msgs()[1]);
  assert.equal(p.msgs().length, 2);
  assert.equal(p.room.get().unsent.length, 0);
});
test('a message below the last one counted gets a new id', () => {
  const p = page().start();
  p.offer('draw');
  p.move('e2e4');
  // the offer was refused, the move counted, and both answers lost
  p.entry(0, 2, 'move', p.msgs()[1].body);
  p.sock.end(1006);
  p.clock.go(500);
  p.sock.open();
  p.joined();
  assert.deepEqual(
    p.msgs().map((m) => [m.id, m.kind]),
    [[3, 'offer']],
  );
});
test('a delayed move is dropped after a takeback', () => {
  const p = page().start();
  p.move('e2e4');
  p.count();
  p.other('move', 'e7e5');
  p.sock.end(1006);
  p.move('g1f3');
  const late = O.replay(CODE, p.list);
  p.entry(1, 50, 'offer', O.body(late, 'offer', 'takeback', 1));
  // this seat's other page answered it
  p.entry(0, 2, 'answer', { to: 5, yes: true });
  p.clock.go(500);
  p.sock.open();
  p.joined();
  assert.deepEqual(p.msgs(), []);
  assert.equal(p.steps, 'e4');
  assert.equal(p.room.get().unsent.length, 0);
});
test('a refused message is dropped, and said', () => {
  const p = page().start();
  p.move('e2e4');
  p.sock.say({ t: 'refused', id: 1, why: 'full' });
  assert.equal(p.room.get().unsent.length, 0);
  assert.equal(p.room.get().refused.why, 'full');
  assert.equal(p.room.get().refused.kind, 'move');
  p.move('e2e4');
  assert.equal(p.msgs().at(-1).id, 2);
});
test('tries again with growing gaps, and at once when woken', () => {
  const p = page();
  p.room.open(CODE, { name: 'Ann' });
  for (const gap of [500, 1000, 2000, 4000, 8000, 10000, 10000]) {
    const n = p.socks.length;
    p.sock.end(1006);
    p.clock.go(gap - 1);
    assert.equal(p.socks.length, n, `before ${gap} ms`);
    p.clock.go(1);
    assert.equal(p.socks.length, n + 1, `after ${gap} ms`);
  }
  p.sock.end(1006);
  const n = p.socks.length;
  p.room.wake();
  assert.equal(p.socks.length, n + 1);
  p.room.wake();
  p.clock.go(9000);
  assert.equal(p.socks.length, n + 1, 'one try at a time');
});
test('the gaps start over once a connection has held', () => {
  const p = page().start(),
    again = () => {
      const from = p.clock.t - T0;
      p.sock.end(1006);
      p.clock.go(10000);
      p.sock.open();
      p.joined();
      return p.sock.at - from;
    };
  assert.deepEqual([again(), again(), again()], [500, 1000, 2000], 'cut off each time it is back');
  p.clock.go(20000);
  p.sock.say('pong');
  assert.equal(again(), 500);
});
test('comes back by itself, or not, by the close code', () => {
  const why = { 4001: 'replaced', 4002: 'full', 4004: 'gone', 4005: 'version', 4009: 'error' };
  for (const [code, w] of Object.entries(why)) {
    const p = page().start();
    p.sock.end(+code);
    p.clock.go(60000);
    p.room.wake();
    assert.equal(p.socks.length, 1, code);
    assert.deepEqual([p.room.get().status, p.room.get().why], ['closed', w]);
    assert.equal(p.move('e2e4'), false);
    // a key that is no seat isn't kept
    assert.equal(R.seats(p.storage).get(CODE), w === 'full' || w === 'gone' ? null : KEY, w);
  }
  for (const code of [1000, 1006, 1011, 4003, 4006, 4008]) {
    const p = page().start();
    p.sock.end(code);
    p.clock.go(500);
    assert.equal(p.socks.length, 2, String(code));
  }
});
test('a connection with no answer is replaced', () => {
  const p = page();
  p.room.open(CODE, { name: 'Ann' });
  p.sock.open();
  p.clock.go(10499);
  assert.equal(p.socks.length, 1);
  p.clock.go(1);
  assert.equal(p.socks.length, 2);
  assert.ok(p.socks[0].shut);

  const q = page().start();
  q.clock.go(20000);
  assert.equal(q.sock.sent.at(-1), 'ping');
  q.sock.say('pong');
  q.clock.go(20000);
  assert.equal(q.sock.sent.filter((x) => x === 'ping').length, 2);
  q.clock.go(9999);
  assert.equal(q.room.get().status, 'live');
  q.clock.go(1);
  assert.equal(q.room.get().status, 'reconnecting');
  q.clock.go(500);
  assert.equal(q.socks.length, 2);
  // the old one's close, told late, is nobody's business
  q.sock.open();
  q.joined();
  q.socks[0].end(4001);
  q.socks[0].say({ t: 'list', entries: [{ n: 3, at: 1, seat: 1, id: null, kind: 'away', body: {} }] });
  assert.equal(q.room.get().status, 'live');
  assert.equal(q.room.get().state.n, 2);
});
test('woken while connected, it asks whether the connection still works', () => {
  const p = page().start();
  p.room.wake();
  assert.equal(p.sock.sent.at(-1), 'ping');
  p.clock.go(10500);
  assert.equal(p.socks.length, 2);
});
test('a list with a gap is asked for again', () => {
  const p = page().start();
  p.entry(1, null, 'away', {});
  p.push(p.entry(1, null, 'back', {}));
  p.clock.go(500);
  assert.equal(p.socks.length, 2);
  p.sock.open();
  p.joined();
  assert.equal(p.room.get().state.n, 4);
});
test('the flag is reported when the time is out by the server’s clock', () => {
  for (const ahead of [5000, -5000]) {
    const p = page({ tc: '5+3', ahead }).start();
    p.move('e2e4');
    p.count();
    const pong = (ms) => {
      for (let t = 0; t < ms; t += 1000) {
        p.clock.go(Math.min(1000, ms - t));
        p.sock.say('pong');
      }
    };
    pong(299900);
    assert.deepEqual(
      p.msgs().map((m) => m.kind),
      ['move'],
    );
    pong(300);
    assert.deepEqual(
      p.msgs().map((m) => m.kind),
      ['move', 'flag'],
    );
    assert.equal(p.room.get().serverNow(), p.serverNow());
    // too early by the list: said again a second later
    const f = p.msgs()[1];
    p.push(p.entry(0, f.id, 'flag', f.body, p.list[2].at + 299990));
    assert.equal(p.msgs().length, 2);
    pong(1000);
    assert.equal(p.msgs().length, 3);
    p.count();
    assert.equal(O.game(p.room.get().state).board.game.result.reason, 'time');
    assert.equal(p.msgs().at(-1).kind, 'over');
    p.count();
    pong(5000);
    assert.equal(p.msgs().length, 4);
  }
});
test('the server’s clock is at least as late as its last entry', () => {
  const p = page().start();
  p.push(p.entry(1, null, 'away', {}, p.serverNow() + 700));
  assert.equal(p.room.get().serverNow(), p.clock.t + 700);
  p.push(p.entry(1, null, 'back', {}, p.serverNow() + 100));
  assert.equal(p.room.get().serverNow(), p.clock.t + 700, 'one that was late in coming says nothing');
});
test('a report the server has no room for isn’t repeated', () => {
  const p = page().start();
  p.other('resign');
  assert.equal(p.msgs().at(-1).kind, 'over');
  p.sock.say({ t: 'refused', id: p.msgs().at(-1).id, why: 'full' });
  p.clock.go(5000);
  assert.equal(p.msgs().length, 1);
});
test('a proof is sent only when proven, and not for a position taken back', async () => {
  const asked = [];
  const p = page({
    prove: (pos, side) =>
      new Promise((done, fail) => asked.push({ side, done, fail, key: window.PlayCore.positionKey(pos) })),
  }).start();
  assert.deepEqual(
    asked.map((a) => a.side),
    ['w', 'b'],
  );
  asked[0].done('winnable');
  asked[1].fail(new Error('no worker'));
  await settled();
  assert.deepEqual(p.msgs(), []);
  p.move('e2e4');
  p.count();
  assert.equal(asked.length, 4);
  p.other('offer', 'takeback', 0);
  p.other('answer', true);
  asked[2].done('unwinnable');
  await settled();
  assert.equal(
    p.msgs().some((m) => m.kind === 'proof'),
    false,
  );
  p.other('move', 'd2d4', 0);
  assert.equal(asked.length, 6, 'the start isn’t asked about again');
  asked[4].done('unwinnable');
  await settled();
  const sent = p.msgs().filter((m) => m.kind === 'proof');
  assert.deepEqual(
    sent.map((m) => m.body),
    [{ g: 0, j: 0, key: asked[4].key, side: 'w' }],
  );
  p.count(sent[0]);
  await settled();
  assert.equal(p.msgs().filter((m) => m.kind === 'proof').length, 1);
});
test('a room is made, or says why not', async () => {
  const calls = [];
  const answer = (status, body) => async (u, o) => {
    calls.push([u, o]);
    return { status, json: async () => body };
  };
  const setup = { tc: null, side: 'w', fen: CC.START_FEN },
    p = page({ fetch: answer(201, { code: CODE }) });
  assert.deepEqual(await p.room.make({ name: 'Ann', setup }), { code: CODE });
  assert.equal(calls[0][0], URL_ + '/rooms');
  assert.equal(calls[0][1].method, 'POST');
  assert.deepEqual(JSON.parse(calls[0][1].body), { v: 1, key: KEY, name: 'Ann', rules: O.RULES, setup });
  assert.equal(R.seats(p.storage).get(CODE), KEY);
  const err = async (o) => (await page(o).room.make({ name: 'Ann', setup })).err;
  for (const [status, why] of [
    [400, 'refused'],
    [413, 'refused'],
    [503, 'unavailable'],
    [500, 'unavailable'],
  ])
    assert.equal(await err({ fetch: answer(status) }), why);
  assert.equal(await err({ fetch: answer(201, { code: '../x' }) }), 'unavailable');
  assert.equal(await err({ fetch: async () => Promise.reject(new TypeError('network')) }), 'unavailable');
  assert.equal(await err({ url: '', fetch: answer(201, { code: CODE }) }), 'unavailable');
  let signal;
  const q = page({
    fetch: (u, o) => {
      signal = o.signal;
      return new Promise(() => {});
    },
  });
  const r = q.room.make({ name: 'Ann', setup });
  q.clock.go(10000);
  assert.deepEqual(await r, { err: 'unavailable' });
  assert.ok(signal.aborted);
});
test('an address with no room in it isn’t asked for', () => {
  for (const [url, code, why] of [
    [URL_, '../../x', 'gone'],
    // no code has an i, l, o, 0 or 1: mistyped
    [URL_, 'abcdefghi2', 'gone'],
    [URL_, 'abcdefghj0', 'gone'],
    ['', CODE, 'unavailable'],
  ]) {
    const p = page({ url });
    p.room.open(code, { name: 'Ann' });
    assert.deepEqual([p.room.get().status, p.room.get().why, p.socks.length], ['closed', why, 0]);
    assert.equal(p.storage.m.size, 0);
  }
});
test('leaving closes the connection for good', () => {
  const p = page().start();
  p.room.leave();
  assert.ok(p.sock.shut);
  p.sock.end(1000);
  p.clock.go(60000);
  assert.equal(p.socks.length, 1);
  assert.deepEqual([p.room.get().status, p.room.get().why], ['closed', 'left']);
  // and it can be opened again, from the start of the list
  p.room.open(CODE, { name: 'Ann' });
  p.sock.open();
  p.joined();
  assert.equal(p.room.get().state.n, 2);
});
test('nonsense from the server changes nothing', () => {
  const p = page().start(),
    before = p.room.get().state;
  for (const x of ['{', 'null', '5', '{"t":"list"}', '{"t":"list","entries":[null]}', '{"t":"refused"}', '{"t":"new"}'])
    p.sock.say(x);
  assert.equal(p.room.get().state, before);
  assert.equal(p.room.get().status, 'live');
});

test('a flag on its way is waited for, not looked at again and again', () => {
  const flagged = (refuse) => {
    const p = page({ tc: '5+3' }).start();
    p.move('e2e4');
    p.count();
    for (let i = 0; i < 300; i++) {
      p.clock.go(1000);
      p.sock.say('pong');
    }
    const flags = () => p.msgs().filter((m) => m.kind === 'flag');
    assert.equal(flags().length, 1);
    if (refuse) p.sock.say({ t: 'refused', id: flags()[0].id, why: 'full' });
    const from = p.shown;
    p.clock.go(9000);
    assert.equal(flags().length, 1);
    assert.ok(p.shown - from < 3, `${p.shown - from} changes shown`);
  };
  flagged(false);
  flagged(true);
});
test('a page clock put forward during a game sends one early flag, not one a second', () => {
  const p = page({ tc: '5+3', ahead: 0 }).start();
  p.move('e2e4');
  p.count();
  // this computer's clock jumps ten minutes: the server's is behind it now
  const jump = 10 * 60e3,
    { serverNow } = p;
  p.clock.t += jump;
  p.serverNow = () => serverNow() - jump;
  p.push(p.entry(1, null, 'away', {}));
  const flags = () => p.msgs().filter((m) => m.kind === 'flag');
  assert.equal(flags().length, 1);
  p.count();
  assert.equal(p.room.get().serverNow(), p.serverNow());
  for (let i = 0; i < 250; i++) {
    p.clock.go(1000);
    p.sock.say('pong');
  }
  assert.equal(flags().length, 1);
});
test('a prover that couldn’t say is asked again later, one that said no isn’t', async () => {
  const says = { w: 'undecided', b: 'winnable' },
    asked = [];
  const p = page({ prove: async (pos, side) => (asked.push(side), says[side]) }).start();
  const wait30 = async () => {
    for (let i = 0; i < 30; i++) {
      p.clock.go(1000);
      p.sock.say('pong');
      await settled();
    }
  };
  await settled();
  assert.deepEqual(asked, ['w', 'b']);
  await wait30();
  assert.deepEqual(asked, ['w', 'b', 'w']);
  says.w = 'unwinnable';
  await wait30();
  assert.deepEqual(asked, ['w', 'b', 'w', 'w']);
  assert.deepEqual(
    p.msgs().map((m) => [m.kind, m.body.side]),
    [['proof', 'w']],
  );
  await wait30();
  assert.equal(asked.length, 4);
});
test('its own late join doesn’t shut the page out', () => {
  const p = page().start();
  p.sock.end(1006);
  p.clock.go(500);
  // this join is held up, and given up
  p.sock.open();
  p.clock.go(11000);
  p.sock.open();
  p.joined();
  assert.equal(p.room.get().status, 'live');
  // now it reaches the server, which takes it for another tab
  p.sock.end(4001);
  assert.equal(p.room.get().status, 'reconnecting');
  p.clock.go(10000);
  p.sock.open();
  p.joined();
  // allowed once: this one is another tab
  p.sock.end(4001);
  assert.deepEqual([p.room.get().status, p.room.get().why], ['closed', 'replaced']);
});
test('only the player’s own message is told as refused', () => {
  const p = page().start();
  p.other('resign');
  p.sock.say({ t: 'refused', id: p.msgs().at(-1).id, why: 'full' });
  assert.equal(p.room.get().refused, null);
});
test('a report on its way isn’t sent twice', () => {
  const p = page().start();
  p.other('resign');
  p.push(p.entry(1, null, 'away', {}));
  p.push(p.entry(1, null, 'back', {}));
  assert.deepEqual(
    p.msgs().map((m) => m.kind),
    ['over'],
  );
});
test('a room opened after another starts afresh', () => {
  const p = page({ ahead: 5000 }).start();
  p.sock.end(1006);
  p.move('e2e4');
  p.room.open('mnpqrstuvw', { name: 'Ann' });
  assert.deepEqual(
    [p.room.get().unsent, p.room.get().state.n, p.room.get().seat, p.room.get().serverNow() - p.clock.t],
    [[], 0, null, 0],
  );
  const n = p.socks.length;
  p.clock.go(9000);
  assert.equal(p.socks.length, n, 'the first room’s wait is over');
  p.sock.end(1006);
  p.clock.go(500);
  assert.equal(p.socks.length, n + 1);
});
test('a page clock put back while a message is on its way is made up for', () => {
  const HOUR = 60 * MIN_MS,
    back = (p) => {
      const { serverNow } = p;
      p.clock.back(HOUR);
      p.serverNow = () => serverNow() + HOUR;
    };
  const p = page({ tc: '5+3' }).start();
  p.move('e2e4');
  back(p);
  p.count();
  assert.equal(p.room.get().serverNow(), p.serverNow());
  // counted, but the connection went before the page was told: the new one says what the time is, the old move doesn't
  const q = page({ tc: '5+3' }).start();
  q.move('e2e4');
  const m = q.msgs()[0];
  q.entry(0, m.id, m.kind, m.body);
  back(q);
  q.sock.end(1006);
  q.clock.go(5000);
  q.sock.open();
  q.joined();
  assert.equal(q.steps, 'e4');
  assert.equal(q.room.get().serverNow(), q.serverNow());
});
test('a draw offered while cut off is dropped when the opponent has moved', () => {
  const p = page().start();
  p.move('e2e4');
  p.count();
  p.sock.end(1006);
  assert.equal(p.offer('draw'), true);
  p.entry(1, 50, 'move', O.body(O.replay(CODE, p.list), 'move', 'e7e5', 1));
  p.clock.go(500);
  p.sock.open();
  p.joined();
  // it may go out before the list comes, but counts for nothing
  if (p.msgs().length) p.count();
  assert.deepEqual(p.room.get().state.offers, [null, null]);
  assert.equal(p.room.get().unsent.length, 0);
});
test('a second offer isn’t sent while the first is open', () => {
  const p = page().start();
  assert.equal(p.offer('draw'), true);
  p.count();
  assert.equal(p.offer('draw'), false);
  assert.equal(p.msgs().length, 1);
});
test('a page clock put back doesn’t hold back a flag or a proof', async () => {
  let asked = 0;
  const p = page({ tc: '5+3', prove: async () => (asked++, 'undecided') }).start();
  p.move('e2e4');
  p.count();
  await settled();
  const { serverNow } = p;
  let jump = 60 * MIN_MS;
  p.serverNow = () => serverNow() - jump;
  p.clock.t += jump;
  p.push(p.entry(1, null, 'away', {}));
  const flags = () => p.msgs().filter((m) => m.kind === 'flag').length;
  assert.equal(flags(), 1);
  p.count();
  await settled();
  // put right, the hour back; the timers set before it go on by the time that passes
  p.clock.back(jump);
  jump = 0;
  p.push(p.entry(1, null, 'back', {}));
  await settled();
  const before = asked;
  for (let i = 0; i < 305; i++) {
    p.clock.go(1000);
    p.sock.say('pong');
    await settled();
  }
  assert.ok(flags() > 1);
  assert.ok(asked > before);
});
test('a join held up for longer than the outage doesn’t shut the page out either', () => {
  const p = page().start();
  p.sock.end(1006);
  p.clock.go(500);
  p.sock.open();
  p.clock.go(120000);
  p.sock.open();
  p.joined();
  p.clock.go(1000);
  p.sock.end(4001);
  assert.equal(p.room.get().status, 'reconnecting');
  // long after getting back in, it is another tab
  const q = page().start();
  q.sock.end(1006);
  q.clock.go(500);
  q.sock.open();
  q.clock.go(11000);
  q.sock.open();
  q.joined();
  for (let i = 0; i < 31; i++) {
    q.clock.go(1000);
    q.sock.say('pong');
  }
  q.sock.end(4001);
  assert.equal(q.room.get().status, 'closed');
});
test('the page can tell how many tries have failed', () => {
  const p = page();
  p.room.open(CODE, { name: 'Ann' });
  assert.equal(p.room.get().tries, 0);
  p.sock.end(1006);
  p.clock.go(500);
  p.sock.end(1006);
  assert.deepEqual([p.room.get().status, p.room.get().tries], ['joining', 2]);
});

test('the page can tell whether a reload would find the seat again', async () => {
  const kept = (storage) => {
    const p = page({ storage });
    p.room.open(CODE, { name: 'Ann' });
    return p.room.get().seatKept;
  };
  const full = () => ({
    ...fakeStorage(),
    setItem: () => {
      throw new Error('QuotaExceededError');
    },
  });
  assert.equal(page().room.get().seatKept, null, 'no room yet');
  assert.equal(kept(fakeStorage()), true);
  assert.equal(kept(full()), false);
  // a room made here, whose key only this page has, and which had no better luck since
  const made = page({ storage: full(), fetch: async () => ({ status: 201, json: async () => ({ code: CODE }) }) });
  await made.room.make({ name: 'Ann', setup: {} });
  made.room.open(CODE, { name: 'Ann' });
  made.sock.open();
  assert.equal(made.room.get().seatKept, false);
  assert.equal(JSON.parse(made.sock.sent[0]).key, KEY, 'the seat is still its own');
});
test('asked: whether the server may have heard this page’s join', () => {
  const p = page();
  p.room.open(CODE, { name: 'Ben' });
  assert.equal(p.room.get().asked, false, 'not connected yet');
  p.sock.end(1006);
  p.clock.go(500);
  assert.equal(p.room.get().asked, false);
  p.sock.open();
  assert.equal(p.room.get().asked, true);
  p.sock.end(1006);
  assert.equal(p.room.get().asked, true, 'its answer may have been lost');
  p.room.open('bcdefghjkm', { name: 'Ben' });
  assert.equal(p.room.get().asked, false, 'another room');
});
