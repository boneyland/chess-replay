// The room server's rules (room-core.js): seats, the numbered list, who is away, when a room is deleted
import test from 'node:test';
import assert from 'node:assert/strict';
import { create, step } from '../room-core.js';

const K = 'a'.repeat(22),
  L = 'b'.repeat(22);
// a room just made, a join, and a room with both players in it
const made = (now) => create({ v: 1, key: K, name: 'Ann', rules: 'r1', setup: {} }, now).state;
const join = (state, key, now, after = 0) =>
  step(state, { type: 'join', v: 1, key, name: 'x', rules: 'r1', after }, now);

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
