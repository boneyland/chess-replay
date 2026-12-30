// The room server's rules (room-core.js): seats, the numbered list, who is away, when a room is deleted
import test from 'node:test';
import assert from 'node:assert/strict';
import { create, crowded, step, deadline, late, HOUR, CAP, HARD_CAP, NEXT_CAP } from '../room-core.js';

const K = 'a'.repeat(22),
  L = 'b'.repeat(22);
// a room just made, a join, and a room with both players in it
const made = (now) => create({ v: 1, key: K, name: 'Ann', rules: 'r1', setup: {} }, now).state;
const join = (state, key, now, after = 0) =>
  step(state, { type: 'join', v: 1, key, name: 'x', rules: 'r1', after }, now);
const two = (now) => join(join(made(now), K, now).state, L, now).state;
const msg = (state, seat, id, kind, now, body = {}, conn = state.seats[seat].conn) =>
  step(state, { type: 'msg', seat, conn, id, kind, body }, now);
const tick = (state, now, heard = [null, null]) => step(state, { type: 'tick', heard }, now);
// the state after a seat's connection closed
const shut = (state, seat, now) => step(state, { type: 'closed', seat, conn: state.seats[seat].conn }, now).state;

test('create writes entry 1 and keeps the key out of it', () => {
  const r = create({ v: 1, key: K, name: 'Ann', rules: 'r1', setup: { tc: '10+0' } }, 1000);
  assert.deepEqual(r.append, [
    { n: 1, at: 1000, seat: 0, id: null, kind: 'create', body: { setup: { tc: '10+0' }, name: 'Ann', rules: 'r1' } },
  ]);
  assert.ok(!JSON.stringify(r.append).includes(K));
});
test('create refuses bad input', () => {
  const ok = { v: 1, key: K, name: '', rules: 'r1', setup: {} };
  for (const bad of [
    { v: 2 },
    { key: 'short' },
    { key: K + '!' },
    { name: 5 },
    { name: 'x'.repeat(161) },
    { rules: 'x'.repeat(33) },
    { setup: null },
    { setup: [] },
  ])
    assert.equal(create({ ...ok, ...bad }, 0), null, JSON.stringify(bad));
});
test('the second key takes the empty seat, a third is told the room is full', () => {
  const a = join(made(0), K, 10),
    b = join(a.state, L, 20),
    c = join(b.state, 'c'.repeat(22), 30);
  assert.equal(a.joined.seat, 0);
  assert.deepEqual(a.append, []);
  assert.equal(b.joined.seat, 1);
  assert.equal(b.append[0].kind, 'join');
  assert.deepEqual(b.send[0], { to: 'conn', msg: { t: 'joined', seat: 1, lastId: 0, now: 20 } });
  assert.deepEqual(c.close, [{ to: 'conn', code: 4002 }]);
  assert.deepEqual(c.state, b.state);
});
test('a second tab takes over, and the first one closing later changes nothing', () => {
  const a = join(made(0), K, 10),
    b = join(a.state, K, 20);
  assert.deepEqual(b.close, [{ to: 0, code: 4001 }]);
  assert.notEqual(b.joined.conn, a.joined.conn);
  const c = step(b.state, { type: 'closed', seat: 0, conn: a.joined.conn }, 30);
  assert.deepEqual(c.state, b.state);
  assert.equal(step(b.state, { type: 'closed', seat: 0, conn: b.joined.conn }, 30).state.seats[0].closedAt, 30);
});
test('an unknown version or a malformed join closes the connection', () => {
  const s = made(0),
    j = { type: 'join', v: 1, key: K, name: '', rules: 'r1', after: 0 };
  assert.deepEqual(step(s, { ...j, v: 99 }, 1).close, [{ to: 'conn', code: 4005 }]);
  for (const bad of [{ key: 1 }, { after: -1 }, { after: 1.5 }, { name: null }])
    assert.deepEqual(step(s, { ...j, ...bad }, 1).close, [{ to: 'conn', code: 4009 }]);
});

test('messages are numbered and stamped, and time never runs backwards', () => {
  const s = two(0),
    a = msg(s, 0, 1, 'move', 500, { uci: 'e2e4' }),
    b = msg(a.state, 1, 1, 'move', 400);
  assert.deepEqual(a.append, [{ n: 3, at: 500, seat: 0, id: 1, kind: 'move', body: { uci: 'e2e4' } }]);
  assert.equal(b.append[0].n, 4);
  assert.equal(b.append[0].at, 500);
});
test('a resent message is counted once, and a rejoin says which id came last', () => {
  const a = msg(two(0), 0, 1, 'move', 500),
    again = msg(a.state, 0, 1, 'move', 600);
  assert.deepEqual([again.append, again.send, again.close], [[], [], []]);
  assert.equal(join(a.state, K, 700, 2).send[0].msg.lastId, 1);
});
test('only cancel is taken before the second player joins, and it removes the room', () => {
  const s = join(made(0), K, 1).state;
  assert.deepEqual(msg(s, 0, 1, 'move', 2).send, [{ to: 'conn', msg: { t: 'refused', id: 1, why: 'waiting' } }]);
  assert.equal(msg(s, 0, 1, 'cancel', 2).remove, true);
  assert.equal(msg(two(0), 0, 1, 'cancel', 2).remove, false);
});
test('bad messages close the connection', () => {
  for (const [id, kind] of [
    [0, 'move'],
    ['1', 'move'],
    [1, 'create'],
    [1, 'away'],
    [1, 'nonsense'],
  ])
    assert.deepEqual(msg(two(0), 0, id, kind, 5).close, [{ to: 'conn', code: 4009 }]);
});
test('a flood is cut off, and the allowance comes back', () => {
  let r = { state: two(0) };
  for (let i = 1; i <= 20; i++) r = msg(r.state, 0, i, 'offer', 1000);
  assert.equal(r.append.length, 1);
  assert.deepEqual(msg(r.state, 0, 21, 'offer', 1000).close, [{ to: 'conn', code: 4008 }]);
  assert.equal(msg(r.state, 0, 21, 'offer', 1500).append.length, 1);
});
test('what a replaced or cut-off connection still delivers is ignored', () => {
  const s = two(0),
    old = s.seats[0].conn,
    b = join(s, K, 10, 2);
  assert.deepEqual(msg(b.state, 0, 1, 'move', 20, {}, old).append, []);
  assert.equal(msg(b.state, 0, 1, 'move', 20).append.length, 1);
  const cut = msg(s, 0, 0, 'move', 30);
  assert.deepEqual([cut.close[0].code, cut.state.seats[0].open, cut.state.seats[0].closedAt], [4009, false, 30]);
  assert.deepEqual(msg(cut.state, 0, 1, 'move', 40, {}, old).append, []);
});
// a room whose players have sent this many messages
const sent = (state, ...counts) => ({ ...state, seats: state.seats.map((x, i) => ({ ...x, sent: counts[i] })) });
test('a rematch needs room for a whole game', () => {
  const s = msg(two(0), 0, 1, 'over', 5).state;
  assert.equal(msg(sent(s, 1, NEXT_CAP), 0, 2, 'next', 6).send[0].msg.why, 'full');
  assert.equal(msg(sent(s, NEXT_CAP - 1, NEXT_CAP - 1), 0, 2, 'next', 6).append.length, 1);
});
test('a player at the cap can still end the game, and the other plays on', () => {
  const s = sent(two(0), CAP, 0);
  assert.equal(msg(s, 0, 1, 'move', 5).send[0].msg.why, 'full');
  assert.equal(msg(s, 0, 1, 'offer', 5).send[0].msg.why, 'full');
  assert.equal(msg(s, 0, 1, 'resign', 5).append.length, 1);
  const end = sent(two(0), HARD_CAP, 0);
  assert.equal(msg(end, 0, 1, 'resign', 5).send[0].msg.why, 'full');
  for (const kind of ['move', 'resign']) assert.equal(msg(end, 1, 1, kind, 5).append.length, 1);
  // each message taken counts for the one who sent it
  assert.deepEqual(
    msg(two(0), 0, 1, 'move', 5).state.seats.map((x) => x.sent),
    [1, 0],
  );
});
test('a refused message can be sent again', () => {
  const waiting = join(made(0), K, 1).state,
    s = two(0);
  assert.equal(msg(waiting, 0, 1, 'move', 2).state.seats[0].lastId, 0);
  assert.equal(msg(s, 0, 1, 'next', 5).state.seats[0].lastId, 0);
  assert.equal(msg(sent(s, CAP, 0), 0, 1, 'move', 5).state.seats[0].lastId, 0);
});
test('resending, refused messages and joining again all come out of the same allowance', () => {
  let resent = msg(two(0), 0, 1, 'offer', 1000),
    refused = { state: two(0) };
  for (let i = 0; i < 19; i++) resent = msg(resent.state, 0, 1, 'offer', 1000);
  assert.equal(msg(resent.state, 0, 1, 'offer', 1000).close[0].code, 4008);
  for (let i = 0; i < 20; i++) refused = msg(refused.state, 0, 1, 'next', 1000);
  const cut = msg(refused.state, 0, 1, 'next', 1000);
  assert.equal(cut.close[0].code, 4008);
  assert.equal(msg(join(cut.state, K, 1000).state, 0, 1, 'offer', 1000).close[0].code, 4008);
});
test("the server's clock stepping back costs a player nothing", () => {
  const s = msg(two(100000), 0, 1, 'move', 100000).state;
  assert.equal(msg(s, 0, 2, 'move', 60000).append.length, 1);
});
test('a closed connection is away after 10 s, and a reload within that shows nothing', () => {
  const s = shut(two(0), 1, 1000);
  assert.equal(deadline(s), 11000);
  assert.deepEqual(tick(s, 10999).append, []);
  const [e] = tick(s, 11000).append;
  assert.deepEqual([e.kind, e.seat, e.body], ['away', 1, { since: 1000 }]);
  assert.deepEqual(join(s, L, 5000, 2).append, []);
});
test('silence is away after 75 s from the last ping, and its connection is closed', () => {
  const s = two(0);
  assert.equal(deadline(s), 75000);
  const kept = tick(s, 75000, [60000, 70000]);
  assert.deepEqual(kept.append, []);
  assert.equal(deadline(kept.state), 135000);
  const r = tick(s, 75000, [60000, 0]);
  assert.deepEqual(r.append[0].body, { since: 0 });
  assert.deepEqual(r.close, [{ to: 1, code: 4003 }]);
});
test('a player back before a late alarm is written away and back, as the other is written away', () => {
  // both went silent at 1000, and one is back ten minutes later: that wait starts then, so it must be in the list
  const e = { type: 'join', v: 1, key: L, name: 'x', rules: 'r1', after: 2, heard: [1000, 1000] };
  const r = step(two(0), e, 601000);
  assert.deepEqual(
    r.append.map((x) => [x.kind, x.seat, x.body.since, x.at]),
    [
      ['away', 0, 1000, 601000],
      ['away', 1, 1000, 601000],
      ['back', 1, undefined, 601000],
    ],
  );
  assert.equal(r.state.seats[1].open, true);
});
test('coming back is written once, with the time it happened', () => {
  const gone = tick(shut(two(0), 1, 1000), 11000).state,
    r = join(gone, L, 50000, 3);
  assert.deepEqual(
    r.append.map((e) => [e.kind, e.seat, e.at]),
    [['back', 1, 50000]],
  );
  assert.deepEqual(join(r.state, L, 51000, 4).append, []);
});
test('after a restart nobody is away since before it', () => {
  const s = step(two(0), { type: 'lost', seats: [0, 1] }, 400000).state,
    r = tick(s, 410000);
  assert.deepEqual(
    r.append.map((e) => e.body.since),
    [400000, 400000],
  );
  const one = step(two(0), { type: 'lost', seats: [1] }, 1000).state;
  assert.deepEqual([one.seats[0].closedAt, one.seats[1].closedAt], [null, 1000]);
});
test('an unused invite never says its creator is away', () => {
  const s = shut(join(made(0), K, 1).state, 0, 1000),
    r = tick(s, 20000);
  assert.deepEqual(r.append, []);
  // never a time already past, which would fire the alarm over and over
  assert.deepEqual([deadline(s), deadline(r.state)], [HOUR, HOUR]);
});
test('a close reported twice, or after a silent cut-off, changes nothing', () => {
  const s = tick(two(0), 75000, [60000, 0]).state;
  assert.deepEqual(shut(s, 1, 75100), s);
});

test('an unused invite expires after an hour, whoever is connected', () => {
  const s = join(made(0), K, 1).state;
  assert.equal(tick(s, HOUR - 1, [HOUR - 2, null]).remove, false);
  assert.equal(tick(s, HOUR, [HOUR - 2, null]).remove, true);
  const late = join(made(0), L, HOUR);
  assert.equal(late.remove, true);
  assert.equal(late.joined, null);
  assert.deepEqual(late.close, [{ to: 'conn', code: 4004 }]);
});
test('a finished game keeps its room an hour, and a move or rematch keeps it longer', () => {
  const s = msg(two(0), 0, 1, 'over', 1000).state,
    on = (t) => [t - 1, t - 1];
  assert.equal(tick(s, 1000 + HOUR, on(1000 + HOUR)).remove, true);
  const next = msg(s, 1, 1, 'next', 2000).state;
  assert.equal(tick(next, 2000 + HOUR, on(2000 + HOUR)).remove, false);
  // a move stamped just after the over: the hour runs from it, and a rematch can still start
  const late = msg(s, 1, 1, 'move', 2000).state;
  assert.equal(tick(late, 1000 + HOUR, on(1000 + HOUR)).remove, false);
  assert.equal(tick(late, 2000 + HOUR, on(2000 + HOUR)).remove, true);
  assert.equal(msg(late, 0, 2, 'next', 3000).append.length, 1);
  assert.equal(msg(two(0), 0, 1, 'next', 5).send[0].msg.why, 'not-over');
});
test('a second over does not start the hour again', () => {
  const a = msg(two(0), 0, 1, 'over', 1000).state,
    b = msg(a, 1, 1, 'over', 9000);
  assert.equal(b.append.length, 1);
  assert.equal(b.state.over, 1000);
});
test('a room both players left goes an hour after the later one, unless one returns', () => {
  let s = tick(shut(shut(two(0), 0, 1000), 1, 5000), 20000).state;
  assert.equal(deadline(s), 5000 + HOUR);
  assert.equal(tick(s, 5000 + HOUR).remove, true);
  s = join(s, K, 30000, 4).state;
  assert.equal(tick(s, 5000 + HOUR, [HOUR, null]).remove, false);
});

test('a friend who comes late finds the creator away only from then on', () => {
  // the invite was sent from a phone, which closed the page meanwhile
  const s = join(shut(join(made(0), K, 1).state, 0, 60000), L, 1800000).state;
  assert.equal(deadline(s), 1810000);
  assert.deepEqual(tick(s, 1810000, [null, 1809000]).append[0].body, { since: 1800000 });
  // or its connection went silent, and the friend came before that was noticed
  const quiet = join(join(made(0), K, 1).state, L, 70000).state;
  assert.deepEqual(tick(quiet, 75001, [1, 75000]).append, []);
  assert.deepEqual(tick(quiet, 145000, [1, 144000]).append[0].body, { since: 70000 });
});
test('a player heard from by a message or a join is not cut off for want of a ping', () => {
  const s = msg(two(0), 0, 1, 'move', 60000).state;
  for (const ping of [null, 1000]) assert.deepEqual(tick(s, 80000, [ping, 79000]).append, []);
  assert.deepEqual(tick(join(s, K, 120000).state, 180000, [null, 179000]).append, []);
});
test('a return after 10 s that no tick saw is still an away and a back', () => {
  const r = join(shut(two(0), 1, 1000), L, 11000, 2);
  assert.deepEqual(
    r.append.map((e) => e.kind),
    ['away', 'back'],
  );
  assert.equal(r.joined.after, 2);
  assert.deepEqual(r.close, []);
});
test('a room that goes tells everyone in it', () => {
  const s = msg(two(0), 0, 1, 'over', 1000).state,
    all = [
      { to: 0, code: 4004 },
      { to: 1, code: 4004 },
    ];
  assert.deepEqual(tick(s, 1000 + HOUR, [HOUR, HOUR]).close, all);
  assert.deepEqual(msg(s, 0, 2, 'next', 1000 + HOUR).close, [{ to: 'conn', code: 4004 }, ...all]);
  assert.deepEqual(msg(join(made(0), K, 1).state, 0, 1, 'cancel', 2).close, [{ to: 'conn', code: 4004 }]);
});
test('connections that have not joined: ten seconds to join, and room for four', () => {
  assert.deepEqual(late([1000, 5000, 900], 10999), [2]);
  assert.deepEqual(late([1000, 5000, 900], 11000), [0, 2]);
  assert.deepEqual(crowded([]), []);
  assert.deepEqual(crowded([4, 3, 2]), []);
  assert.deepEqual(crowded([4, 3, 1, 2]), [2]);
  const s = made(0);
  assert.equal(deadline(s, [7000, 5000]), 15000);
  assert.equal(deadline(s, [HOUR]), deadline(s));
});
