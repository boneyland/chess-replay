// Two players for the tests of the local room server: making a room, and a connection that keeps all it was sent
import assert from 'node:assert/strict';
import { URL_ } from './local.js';

export const ORIGIN = 'http://127.0.0.1:8765';
export const K = 'a'.repeat(22),
  L = 'b'.repeat(22);

export const post = (body, headers = {}) =>
  fetch(URL_ + '/rooms', {
    method: 'POST',
    headers: { origin: ORIGIN, 'content-type': 'application/json', ...headers },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
export async function newRoom(setup = { tc: '10+0' }) {
  const r = await post({ v: 1, key: K, name: 'Ann', rules: 'r1', setup });
  assert.equal(r.status, 201);
  return (await r.json()).code;
}

// a player's connection: what it was sent, every entry of the list, and how it closed
export class Player {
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
export async function twoIn(setup) {
  const code = await newRoom(setup),
    a = await Player.join(code, K),
    b = await Player.join(code, L);
  await a.until((x) => x.list.length === 2);
  await b.until((x) => x.list.length === 2);
  return { code, a, b };
}
export const kinds = (list) => list.map((e) => e.kind);
