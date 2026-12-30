// The room server as a whole (worker.js), run locally: two players over real WebSockets
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { start, URL_ } from './local.js';

const ORIGIN = 'http://127.0.0.1:8765';
const K = 'a'.repeat(22),
  L = 'b'.repeat(22);
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rooms-'));
let server;
before(async () => {
  server = await start(dir);
});
after(async () => {
  await server?.stop();
  fs.rmSync(dir, { recursive: true, force: true });
});

const post = (body, headers = {}) =>
  fetch(URL_ + '/rooms', {
    method: 'POST',
    headers: { origin: ORIGIN, 'content-type': 'application/json', ...headers },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
async function newRoom() {
  const r = await post({ v: 1, key: K, name: 'Ann', rules: 'r1', setup: { tc: '10+0' } });
  assert.equal(r.status, 201);
  return (await r.json()).code;
}

// a player's connection: what it was sent, every entry of the list, and how it closed
class Player {
  constructor(code, origin = ORIGIN) {
    this.got = [];
    this.list = [];
    this.raw = [];
    this.code = null;
    this.ws = new WebSocket(`${URL_.replace('http', 'ws')}/rooms/${code}/ws`, { headers: { origin } });
    this.opened = new Promise((done, fail) => {
      this.ws.onopen = done;
      this.ws.onerror = () => fail(new Error('no connection'));
    });
    this.opened.catch(() => {});
    this.ws.onmessage = (e) => {
      this.raw.push(e.data);
      if (e.data === 'pong') return;
      const m = JSON.parse(e.data);
      this.got.push(m);
      if (m.t === 'list') this.list.push(...m.entries);
    };
    this.ws.onclose = (e) => (this.code = e.code);
  }
  send(m) {
    this.ws.send(typeof m === 'string' || m instanceof Uint8Array ? m : JSON.stringify(m));
  }
  msg(id, kind, body = {}) {
    this.send({ t: 'msg', id, kind, body });
  }
  async until(what, ms = 5000) {
    for (const end = Date.now() + ms; ; ) {
      const x = what(this);
      if (x) return x;
      if (Date.now() > end) assert.fail(`waited ${ms} ms for ${what}; got ${this.raw.join('\n')}; closed ${this.code}`);
      await new Promise((done) => setTimeout(done, 20));
    }
  }
  static async join(code, key, from = 0) {
    const p = new Player(code);
    await p.opened;
    p.send({ t: 'join', v: 1, key, name: key === K ? 'Ann' : 'Bob', rules: 'r1', after: from });
    await p.until((x) => x.got.some((m) => m.t === 'joined'));
    return p;
  }
}
async function twoIn() {
  const code = await newRoom(),
    a = await Player.join(code, K),
    b = await Player.join(code, L);
  await a.until((x) => x.list.length === 2);
  await b.until((x) => x.list.length === 2);
  return { code, a, b };
}
const kinds = (list) => list.map((e) => e.kind);

test('two players join, and both get each entry in the same order, once', async () => {
  const { a, b } = await twoIn();
  for (let i = 1; i <= 5; i++) {
    a.msg(i, 'move', { i });
    b.msg(i, 'move', { i });
  }
  await a.until((x) => x.list.length === 12);
  await b.until((x) => x.list.length === 12);
  assert.deepEqual(a.list, b.list);
  assert.deepEqual(
    a.list.map((e) => e.n),
    [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12],
  );
  assert.deepEqual(a.list[0].body, { setup: { tc: '10+0' }, name: 'Ann', rules: 'r1' });
  // the seat keys go to nobody, and `joined` comes before the list
  assert.ok(![...a.raw, ...b.raw].some((s) => s.includes(K) || s.includes(L)));
  assert.deepEqual([b.got[0].t, b.got[0].seat, b.got[1].t], ['joined', 1, 'list']);
});

test('a player who drops gets what they missed', async () => {
  const { code, a, b } = await twoIn();
  b.ws.close();
  await b.until((x) => x.code != null);
  a.msg(1, 'move', { i: 1 });
  a.msg(2, 'offer');
  await a.until((x) => x.list.length === 4);
  const again = await Player.join(code, L, 2);
  await again.until((x) => x.list.length === 2);
  assert.deepEqual(kinds(again.list), ['move', 'offer']);
  assert.deepEqual(a.list.slice(2), again.list);
});

test('a second tab takes the seat, and the first is told', async () => {
  const { code, a, b } = await twoIn();
  const tab = await Player.join(code, L, 2);
  await b.until((x) => x.code === 4001);
  tab.msg(1, 'move');
  await a.until((x) => x.list.length === 3);
  await tab.until((x) => x.list.length === 1);
});

test('a closed connection is reported after 10 s, and the return too', async () => {
  const { code, a, b } = await twoIn(),
    t = Date.now();
  b.ws.close();
  const away = await a.until((x) => x.list.find((e) => e.kind === 'away'), 16000);
  const took = Date.now() - t;
  assert.ok(took > 9000 && took < 14000, `after ${took} ms`);
  assert.equal(away.seat, 1);
  assert.ok(Math.abs(away.body.since - t) < 1000);
  const again = await Player.join(code, L, 2);
  await a.until((x) => x.list.at(-1).kind === 'back');
  await again.until((x) => x.list.length === 2);
  assert.deepEqual(kinds(again.list), ['away', 'back']);
});

test('a ping is answered and writes nothing', async () => {
  const { a } = await twoIn();
  a.send('ping');
  await a.until((x) => x.raw.includes('pong'));
  a.msg(1, 'move');
  assert.equal((await a.until((x) => x.list[2])).n, 3);
});

test('a room that does not exist says so, each time', async () => {
  for (let i = 0; i < 2; i++) {
    const p = new Player('2222222222');
    await p.opened;
    await p.until((x) => x.code === 4004);
  }
});

test('a cancelled invite is gone', async () => {
  const code = await newRoom(),
    a = await Player.join(code, K);
  a.msg(1, 'cancel');
  a.msg(2, 'move');
  await a.until((x) => x.code === 4004);
  const late = new Player(code);
  await late.opened;
  await late.until((x) => x.code === 4004);
});

test('a malformed message closes the connection', async () => {
  for (const bad of ['not json', 'x'.repeat(4097), new Uint8Array(3), '{"t":"join"}']) {
    const { a, b, code } = await twoIn();
    a.send(bad);
    await a.until((x) => x.code === 4009);
    // the seat is still theirs, and the other player heard nothing
    await Player.join(code, K, 2);
    b.msg(1, 'move');
    assert.equal((await b.until((x) => x.list[2])).kind, 'move');
  }
  const p = new Player(await newRoom());
  await p.opened;
  p.msg(1, 'move');
  await p.until((x) => x.code === 4009);
});

test('connections that never join are closed: past four at once, or after 10 s', async () => {
  const code = await newRoom(),
    idle = [];
  for (let i = 0; i < 5; i++) {
    idle.push(new Player(code));
    await idle[i].opened;
    // Cloudflare's local runtime (workerd 1.20261217) passes a close on only if the client has sent something before it
    if (i) idle[i].send('ping');
  }
  assert.equal(idle[4].code, null);
  await idle[4].until((x) => x.code === 4009, 14000);
});

test('a join right behind what got its connection cut off takes no seat', async () => {
  const code = await newRoom(),
    a = await Player.join(code, K),
    p = new Player(code);
  await p.opened;
  p.send('not json');
  p.send({ t: 'join', v: 1, key: L, name: 'Bob', rules: 'r1', after: 0 });
  await p.until((x) => x.code === 4009);
  a.msg(1, 'move');
  assert.equal((await a.until((x) => x.got.find((m) => m.t === 'refused'))).why, 'waiting');
});

test('other sites are refused', async () => {
  const evil = 'https://example.com';
  assert.equal((await post({}, { origin: evil })).status, 403);
  assert.equal((await fetch(URL_ + '/rooms', { method: 'OPTIONS', headers: { origin: evil } })).status, 403);
  await assert.rejects(new Player(await newRoom(), evil).opened);
});

test('web requests: answers, and the headers that let the page read them', async () => {
  const readable = (r) => {
    assert.equal(r.headers.get('access-control-allow-origin'), ORIGIN);
    assert.match(r.headers.get('vary'), /\borigin\b/i);
  };
  const pre = await fetch(URL_ + '/rooms', { method: 'OPTIONS', headers: { origin: ORIGIN } });
  assert.equal(pre.status, 204);
  readable(pre);
  assert.equal(pre.headers.get('access-control-allow-methods'), 'POST');
  assert.equal(pre.headers.get('access-control-allow-headers'), 'content-type');
  const good = { v: 1, key: K, name: '', rules: 'r1', setup: {} };
  for (const [body, status] of [
    [good, 201],
    ['nonsense', 400],
    [{ ...good, key: 'short' }, 400],
    ['x'.repeat(5000), 413],
  ]) {
    const r = await post(body);
    assert.equal(r.status, status);
    readable(r);
  }
  assert.equal(await (await fetch(URL_ + '/version')).text(), 'dev');
  for (const p of ['/', '/rooms/nope/ws', '/rooms/222222222O/ws'])
    assert.equal((await fetch(URL_ + p, { headers: { origin: ORIGIN } })).status, 404, p);
});

test('a restart keeps the room', async () => {
  const { code, a, b } = await twoIn();
  a.msg(1, 'move', { i: 1 });
  await b.until((x) => x.list.length === 3);
  await server.stop();
  server = await start(dir);
  const a2 = await Player.join(code, K),
    b2 = await Player.join(code, L);
  await a2.until((x) => x.list.length >= 3);
  await b2.until((x) => x.list.length >= 3);
  assert.deepEqual(a2.list.slice(0, 3), b.list);
  a2.msg(2, 'move', { i: 2 });
  const e = await b2.until((x) => x.list.find((m) => m.body.i === 2));
  assert.equal(e.n, b2.list.length);
});
