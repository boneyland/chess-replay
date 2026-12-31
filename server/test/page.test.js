// Two pages (app/online-room.js, with OnlineCore and PlayCore) playing through the real room server, run locally
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { start, URL_ } from './local.js';
import { ORIGIN } from './player.js';

const { loadUnit } = createRequire(import.meta.url)('../../tests/load.cjs');
for (const f of ['chess-core', 'board-core', 'play-core', 'online-core', 'online-room']) loadUnit(f + '.js');
const { ChessCore: CC, OnlineCore: O, OnlineRoom: R, PlayCore } = globalThis;

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rooms-')),
  pages = [];
let server;
before(async () => {
  server = await start(dir);
});
after(async () => {
  for (const p of pages) p.room.leave();
  await server?.stop();
  fs.rmSync(dir, { recursive: true, force: true });
});

// a browser's page: its room, and its storage, which a reload keeps
function page(storage = new Map(), prove = async () => 'winnable') {
  const room = R.create({
    url: URL_,
    fetch: (u, o) => fetch(u, { ...o, headers: { ...o.headers, origin: ORIGIN } }),
    makeSocket: (u) => new WebSocket(u, { headers: { origin: ORIGIN } }),
    now: Date.now,
    after(ms, fn) {
      const t = setTimeout(fn, ms);
      return () => clearTimeout(t);
    },
    seats: R.seats({ getItem: (k) => storage.get(k) ?? null, setItem: (k, v) => void storage.set(k, v) }),
    newKey: () => crypto.randomUUID().replaceAll('-', ''),
    prove,
    onChange: () => {},
  });
  const p = {
    room,
    storage,
    get s() {
      return room.get().state;
    },
    get board() {
      return O.game(p.s).board;
    },
    say: (kind, x) => assert.ok(room.send(kind, O.body(p.s, kind, x, room.get().seat)), kind + ' not sent'),
  };
  pages.push(p);
  return p;
}
async function until(what, ms = 10000) {
  for (const end = Date.now() + ms; !what(); ) {
    if (Date.now() > end) assert.fail(`waited ${ms} ms for ${what}`);
    await new Promise((done) => setTimeout(done, 10));
  }
}
// both have the same list, with nothing left to send
async function same(a, b, n) {
  await until(() => a.s.n >= n && a.s.n === b.s.n && !a.room.get().unsent.length && !b.room.get().unsent.length);
  assert.deepEqual(a.s, b.s);
}
async function two(setup = {}, provers = []) {
  const a = page(undefined, provers[0]),
    b = page(undefined, provers[1]),
    { code } = await a.room.make({ name: 'Ann', setup: { tc: null, side: 'w', fen: CC.START_FEN, ...setup } });
  assert.ok(code);
  a.room.open(code, { name: 'Ann' });
  await until(() => a.s.n === 1);
  b.room.open(code, { name: 'Ben' });
  await until(() => O.game(a.s) && O.game(b.s));
  return { a, b, code };
}
// the moves, each from the page whose turn it is, as soon as it has the one before
async function play(a, b, ucis) {
  for (const u of ucis) {
    const turn = () =>
      [a, b].find((p) => O.can(p.s, p.room.get().seat, Date.now()).move && p.s.n === Math.max(a.s.n, b.s.n));
    await until(() => turn() && a.s.n === b.s.n);
    const p = turn(),
      n = p.s.n;
    p.say('move', u);
    await until(() => a.s.n > n && b.s.n > n);
  }
}

test('a game to mate, and a rematch with colours swapped', async () => {
  const { a, b } = await two({ tc: '10+0' });
  await play(a, b, ['f2f3', 'e7e5', 'g2g4', 'd8h4']);
  await until(() => a.s.over && b.s.over);
  await same(a, b, 7);
  assert.equal(a.board.game.result.reason, 'checkmate');
  b.say('offer', 'rematch');
  await until(() => a.s.offers[1]);
  a.say('next');
  await until(() => a.s.games.length === 2 && b.s.games.length === 2);
  await play(a, b, ['e2e4']);
  await same(a, b, 10);
  assert.equal(O.sideOf(a.s, 0), 'b');
  assert.deepEqual(a.board.game.names, { w: 'Ben', b: 'Ann' });
});
test('a reload in the middle of a game', async () => {
  const { a, b, code } = await two();
  await play(a, b, ['e2e4']);
  b.room.leave();
  const again = page(b.storage);
  again.room.open(code, { name: 'Ben' });
  await until(() => again.s.n === a.s.n);
  assert.equal(again.room.get().seat, 1);
  await play(a, again, ['e7e5', 'g1f3']);
  await same(a, again, 5);
  assert.equal(
    a.s.entries.some((e) => e.kind === 'away'),
    false,
  );
});
test('a second tab takes the seat, and the first stays closed', async () => {
  const { a, b, code } = await two(),
    tab = page(a.storage);
  tab.room.open(code, { name: 'Ann' });
  await until(() => a.room.get().status === 'closed');
  assert.equal(a.room.get().why, 'replaced');
  await play(tab, b, ['e2e4', 'e7e5']);
  await same(tab, b, 4);
  assert.equal(tab.room.get().status, 'live');
  assert.equal(a.room.get().status, 'closed');
});
test('a takeback, a draw offer and a loss on time', async () => {
  // no time but the increment: Black is out of it once White has moved
  PlayCore.TIME_CONTROLS.push('0+1');
  try {
    const { a, b } = await two();
    await play(a, b, ['e2e4', 'e7e5']);
    a.say('offer', 'takeback');
    await until(() => b.s.offers[0]);
    b.say('answer', true);
    await until(() => !a.board.steps.length && !b.board.steps.length);
    await play(a, b, ['d2d4']);
    a.say('offer', 'draw');
    await until(() => b.s.offers[0]);
    b.say('answer', true);
    await until(() => a.s.over && b.s.over);
    await same(a, b, 10);
    assert.equal(a.board.game.result.reason, 'agreement');

    const t = await two({ tc: '0+1' });
    t.a.say('move', 'e2e4');
    await until(() => t.a.s.over && t.b.s.over);
    await same(t.a, t.b, 5);
    assert.deepEqual(t.b.board.game.result, { result: '1-0', reason: 'time', side: 'b' });
  } finally {
    PlayCore.TIME_CONTROLS.pop();
  }
});
test('a dead position ends the game once both provers have found it', async () => {
  const dead = async () => 'unwinnable';
  let found;
  const slow = new Promise((done) => (found = done)),
    { a, b } = await two({}, [dead, () => slow]);
  await play(a, b, ['e2e4']);
  assert.equal(a.board.game.result, null);
  found('unwinnable');
  await until(() => a.s.over && b.s.over);
  await same(a, b, 7);
  assert.equal(a.board.game.result.reason, 'dead');
});
test('the server restarts during a game', async () => {
  const { a, b } = await two();
  await play(a, b, ['e2e4']);
  await server.stop();
  await until(() => a.room.get().status === 'reconnecting' && b.room.get().status === 'reconnecting');
  b.say('move', 'e7e5');
  assert.equal(b.room.get().unsent.length, 1);
  server = await start(dir);
  await until(() => a.s.n >= 4 && b.s.n >= 4, 15000);
  await play(a, b, ['g1f3']);
  await same(a, b, 5);
  assert.deepEqual(
    a.board.steps.map((x) => x.san),
    ['e4', 'e5', 'Nf3'],
  );
});
