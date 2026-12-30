// The room server run locally with shorter waits, and with faults put into its copy for the rooms that ask for one in
// their setup: a write that fails, an alarm Cloudflare gave up on or that keeps failing, a crash
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { start } from './local.js';
import { K, L, ORIGIN, Player, post, twoIn } from './player.js';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rooms-'));
const wait = (ms) => new Promise((done) => setTimeout(done, ms));
const fault = (name) => `this.kv.get('e:000001')?.body.setup.fault === '${name}'`;
let server;
before(async () => {
  server = await start(dir, [
    ['room-core.js', 'SILENT = 75e3', 'SILENT = 16e3'],
    ['worker.js', 'AGAIN = 60e3', 'AGAIN = 1e3'],
    [
      'worker.js',
      'for (const e of r.append) this.kv.put(entryKey(e.n), e);',
      `for (const e of r.append) {
        if (e.body.setup?.fault === 'make') throw new Error('no room');
        if (e.body.fail && !this.failed) { this.failed = true; throw new Error('no room'); }
        this.kv.put(entryKey(e.n), e);
      }`,
    ],
    [
      'worker.js',
      '  async alarm(info) {',
      `  async alarm(info) {
        if (${fault('alarm')} && !this.kv.get('dropped')) return this.kv.put('dropped', true);`,
    ],
    // failing for as long as Cloudflare tries the same alarm again
    [
      'worker.js',
      '      this.wake();',
      `      if (${fault('alarm fails')} && (info.isRetry || !this.kv.get('failed'))) {
        this.kv.put('failed', true);
        throw new Error('no room');
      }
      this.wake();`,
    ],
    [
      'worker.js',
      "      this.kv.put('state', r.state);",
      `      if (${fault('close')} && r.state.seats[1]?.open === false && !this.failed) {
        this.failed = true;
        throw new Error('no room');
      }
      this.kv.put('state', r.state);`,
    ],
    [
      'worker.js',
      '    const who = ws.deserializeAttachment(),',
      `    if (data === 'crash') this.ctx.abort();\n    const who = ws.deserializeAttachment(),`,
    ],
  ]);
});
after(async () => {
  await server?.stop();
  fs.rmSync(dir, { recursive: true, force: true });
});
// a page's pings, until the test ends
const pinging = (t, p) => {
  const timer = setInterval(() => p.ws.readyState === 1 && p.send('ping'), 3000);
  t.after(() => clearInterval(timer));
};
const away = (x) => x.list.find((e) => e.kind === 'away');

test('faults', { concurrency: true }, async (t) => {
  await Promise.all([
    t.test('a player whose page pings stays, and a silent one is away and cut off', async (t) => {
      const { a, b } = await twoIn(),
        joined = Date.now();
      pinging(t, a);
      const e = await a.until(away, 22000);
      assert.equal(e.seat, 1);
      assert.ok(Math.abs(e.body.since - joined) < 1500);
      await b.until((x) => x.code === 4003);
      assert.equal(a.code, null);
    }),
    t.test('a message that could not be stored is not lost: its sender is cut off, and sends it again', async () => {
      const { code, a, b } = await twoIn();
      a.msg(1, 'move', { fail: true });
      await a.until((x) => x.code === 1011);
      const again = await Player.join(code, K, 2);
      assert.equal(again.got[0].lastId, 0);
      again.msg(1, 'move', { fail: true });
      const e = await b.until((x) => x.list[2]);
      assert.deepEqual([e.n, e.kind, e.id], [3, 'move', 1]);
      const all = await Player.join(code, L, 0);
      await all.until((x) => x.list.length === 3);
    }),
    t.test('a room whose alarm was dropped sets another', async (t) => {
      const { a, b } = await twoIn({ fault: 'alarm' });
      pinging(t, a);
      pinging(t, b);
      await wait(11500);
      a.msg(1, 'move');
      b.ws.close();
      assert.equal((await a.until(away, 13000)).seat, 1);
    }),
    t.test('an alarm that fails for longer than Cloudflare tries is set again', async (t) => {
      const { a, b } = await twoIn({ fault: 'alarm fails' });
      pinging(t, a);
      b.ws.close();
      assert.equal((await a.until(away, 45000)).seat, 1);
    }),
    t.test('a closed connection that could not be stored is still reported in time', async (t) => {
      const { a, b } = await twoIn({ fault: 'close' });
      pinging(t, a);
      b.msg(1, 'move');
      await a.until((x) => x.list[2]);
      b.ws.close();
      // before the 16 s of silence that would show it anyway
      assert.equal((await a.until(away, 14500)).seat, 1);
    }),
    t.test('after the server crashed nobody is away since before it did', async (t) => {
      const { code, a } = await twoIn();
      await wait(3000);
      const crashed = Date.now();
      a.send('crash');
      await a.until((x) => x.code != null);
      const again = await Player.join(code, K, 2);
      pinging(t, again);
      const e = await again.until(away, 16000);
      assert.deepEqual([e.seat, e.body.since >= crashed], [1, true]);
    }),
    t.test('a room that could not be made is a 503 the page can read', async () => {
      const r = await post({ v: 1, key: K, name: '', rules: 'r1', setup: { fault: 'make' } });
      assert.equal(r.status, 503);
      assert.equal(r.headers.get('access-control-allow-origin'), ORIGIN);
    }),
  ]);
});
