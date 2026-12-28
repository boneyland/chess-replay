// DeadCore (app/dead-core.js): its cache keys, the client's queue, timeout and restarts against a fake worker, the
// first-dead scan, and the real worker (app/dead-worker.js) running vendor/chasolver.wasm in a worker thread
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { Worker: ThreadWorker } = require('worker_threads');
const { loadUnit } = require('./load.cjs');
loadUnit('chess-core.js');
loadUnit('dead-core.js');
const D = window.DeadCore;

const KK = '8/8/8/8/8/8/8/K1k5 w - - 0 1';
const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

// a fake Worker: says its module is loaded after `load` ms, then answers { fen side → verdict } from the table after
// `delay` ms (never, for a missing entry), memory mb
function fakeWorkers(table, { delay = 0, mb = 16, load = 0 } = {}) {
  const made = [];
  const make = () => {
    const w = { sent: [], terminated: false, onmessage: null };
    const loaded = new Promise((r) => setTimeout(r, load));
    loaded.then(() => !w.terminated && w.onmessage({ data: { ready: true } }));
    w.postMessage = (m) => {
      w.sent.push(m);
      const v = table[m.fen + ' ' + m.side];
      if (v)
        loaded.then(() =>
          setTimeout(() => !w.terminated && w.onmessage({ data: { id: m.id, verdict: v, mb } }), delay),
        );
    };
    w.terminate = () => {
      w.terminated = true;
    };
    made.push(w);
    return w;
  };
  return { make, made, sent: () => made.flatMap((w) => w.sent) };
}

test('the key is the first four FEN fields', () => {
  assert.equal(D.key(KK), '8/8/8/8/8/8/8/K1k5 w - -');
  assert.equal(D.key('8/8/8/8/8/8/8/K1k5 w - - 40 90'), D.key(KK));
});

test('an answer is cached, by position and side, whatever the move counters', async () => {
  const f = fakeWorkers({ [KK + ' w']: 'unwinnable' });
  const c = D.create({ makeWorker: f.make });
  assert.equal(c.cached(KK, 'w'), undefined);
  assert.equal(await c.ask(KK, 'w'), 'unwinnable');
  assert.equal(c.cached('8/8/8/8/8/8/8/K1k5 w - - 3 7', 'w'), 'unwinnable');
  assert.equal(await c.ask(KK, 'w'), 'unwinnable');
  assert.equal(f.sent().length, 1);
});

test('one search at a time, in order', async () => {
  const f = fakeWorkers(
    { [KK + ' w']: 'unwinnable', [KK + ' b']: 'unwinnable', [START + ' w']: 'winnable' },
    { delay: 5 },
  );
  const c = D.create({ makeWorker: f.make });
  const order = [];
  const ps = [c.ask(KK, 'w'), c.ask(KK, 'b'), c.ask(START, 'w')].map((p, i) => p.then((v) => order.push(i)));
  assert.equal(f.sent().length, 1);
  await Promise.all(ps);
  assert.deepEqual(order, [0, 1, 2]);
  assert.equal(f.made.length, 1);
});

test('both() asks both sides', async () => {
  const f = fakeWorkers({ [START + ' w']: 'winnable', [START + ' b']: 'winnable' });
  assert.deepEqual(await D.create({ makeWorker: f.make }).both(START), { w: 'winnable', b: 'winnable' });
});

test('a search past the timeout is undecided, and its worker is terminated and replaced', async () => {
  const f = fakeWorkers({ [START + ' w']: 'winnable' });
  const c = D.create({ makeWorker: f.make, timeoutMs: 30 });
  assert.equal(await c.ask(KK, 'w'), 'undecided');
  assert.equal(f.made[0].terminated, true);
  assert.equal(c.cached(KK, 'w'), 'undecided'); // not searched again
  assert.equal(await c.ask(START, 'w'), 'winnable');
  assert.equal(f.made.length, 2);
});

test('the module loading takes none of a search’s time', async () => {
  const f = fakeWorkers({ [KK + ' w']: 'unwinnable' }, { load: 80 });
  const c = D.create({ makeWorker: f.make, timeoutMs: 30 });
  assert.equal(await c.ask(KK, 'w'), 'unwinnable');
  assert.equal(f.made.length, 1);
});

test('a module that never loads is a failed worker: undecided, not cached', async () => {
  const f = fakeWorkers({ [KK + ' w']: 'unwinnable' }, { load: 60 });
  const c = D.create({ makeWorker: f.make, timeoutMs: 10, loadMs: 20 });
  assert.equal(await c.ask(KK, 'w'), 'undecided');
  assert.equal(f.made[0].terminated, true);
  assert.equal(c.cached(KK, 'w'), undefined);
  await c.ask(KK, 'b');
  assert.equal(f.made.length, 1, 'no new worker before retryMs');
});

test('a search that crashed is undecided for the visit, and the next one has a new worker at once', async () => {
  const made = [];
  const c = D.create({
    makeWorker: () => {
      const w = {
        postMessage: (m) =>
          setTimeout(() =>
            w.onmessage({
              data:
                m.side === 'w' ? { id: m.id, verdict: 'undecided', crashed: true } : { id: m.id, verdict: 'winnable' },
            }),
          ),
        terminate: () => (w.terminated = true),
      };
      made.push(w);
      return w;
    },
  });
  assert.equal(await c.ask(KK, 'w'), 'undecided');
  assert.equal(c.cached(KK, 'w'), 'undecided');
  assert.equal(made[0].terminated, true);
  assert.equal(await c.ask(KK, 'b'), 'winnable');
  assert.equal(made.length, 2);
});

test('an answer that grew the memory past the limit restarts the worker', async () => {
  const f = fakeWorkers({ [KK + ' w']: 'unwinnable', [KK + ' b']: 'unwinnable' }, { mb: 65 });
  const c = D.create({ makeWorker: f.make });
  assert.equal(await c.ask(KK, 'w'), 'unwinnable');
  assert.equal(f.made[0].terminated, true);
  await c.ask(KK, 'b');
  assert.equal(f.made.length, 2);
});

test('a queued ask aborted before its turn is never sent', async () => {
  const f = fakeWorkers({ [KK + ' w']: 'unwinnable', [START + ' w']: 'winnable' }, { delay: 5 });
  const c = D.create({ makeWorker: f.make });
  const ctl = new AbortController();
  const a = c.ask(KK, 'w'),
    b = c.ask(START, 'w', { signal: ctl.signal });
  ctl.abort();
  assert.equal(await a, 'unwinnable');
  assert.equal(await b, 'undecided');
  assert.equal(f.sent().length, 1);
  assert.equal(c.cached(START, 'w'), undefined);
});

test("a worker that can't start, or fails, answers undecided without caching it", async () => {
  const c = D.create({
    makeWorker: () => {
      throw new Error('no Worker');
    },
  });
  assert.equal(await c.ask(KK, 'w'), 'undecided');
  assert.equal(c.cached(KK, 'w'), undefined);
  const f = fakeWorkers({});
  const c2 = D.create({ makeWorker: f.make });
  const p = c2.ask(KK, 'w');
  f.made[0].onerror(new Error('wasm fetch failed'));
  assert.equal(await p, 'undecided');
  assert.equal(c2.cached(KK, 'w'), undefined);
  // the worker's own report of a failed load isn't cached either
  const w = {
    postMessage: (m) => setTimeout(() => w.onmessage({ data: { id: m.id, verdict: 'undecided', error: true } })),
    terminate() {},
  };
  const c3 = D.create({ makeWorker: () => w });
  assert.equal(await c3.ask(KK, 'w'), 'undecided');
  assert.equal(c3.cached(KK, 'w'), undefined);
});

test('after a worker fails to load, asks answer undecided without a new worker until retryMs has passed', async () => {
  let t = 0,
    made = 0;
  const w = () => ({
    postMessage: (m) => setTimeout(() => w.cur.onmessage({ data: { id: m.id, verdict: 'undecided', error: true } })),
    terminate() {},
  });
  const c = D.create({
    makeWorker: () => {
      made++;
      return (w.cur = w());
    },
    retryMs: 1000,
    now: () => t,
  });
  assert.equal(await c.ask(KK, 'w'), 'undecided');
  assert.equal(await c.ask(KK, 'b'), 'undecided');
  assert.equal(await c.ask(START, 'w'), 'undecided');
  assert.equal(made, 1, 'one worker for all of them');
  t = 1000;
  assert.equal(await c.ask(KK, 'w'), 'undecided');
  assert.equal(made, 2, 'tried again after retryMs');
  // the same for a Worker that throws, and one whose load fails with an error event
  let thrown = 0;
  const c2 = D.create({
    makeWorker: () => {
      thrown++;
      throw new Error('no Worker');
    },
    retryMs: 1000,
    now: () => t,
  });
  await c2.ask(KK, 'w');
  await c2.ask(KK, 'b');
  assert.equal(thrown, 1);
  const f = fakeWorkers({});
  const c3 = D.create({ makeWorker: f.make, retryMs: 1000, now: () => t });
  const p = c3.ask(KK, 'w');
  f.made[0].onerror({ preventDefault() {} });
  await p;
  await c3.ask(KK, 'b');
  assert.equal(f.made.length, 1);
  // a search past its time isn't a load failure: the next ask starts a worker at once
  const slow = fakeWorkers({ [START + ' w']: 'winnable' }, { delay: 50 });
  const c4 = D.create({ makeWorker: slow.make, timeoutMs: 10, retryMs: 1000, now: () => t });
  assert.equal(await c4.ask(START, 'w'), 'undecided');
  c4.ask(START, 'b');
  assert.equal(slow.made.length, 2);
  c4.close();
});

test('firstDead finds the first position dead for both sides and stops there', async () => {
  const KR = '8/8/8/4k3/8/8/r7/4K3 w - - 0 1',
    LATER = '8/8/8/8/8/8/8/1K1k4 b - - 0 2';
  const f = fakeWorkers({
    [START + ' w']: 'winnable',
    [START + ' b']: 'winnable',
    [KR + ' w']: 'unwinnable',
    [KR + ' b']: 'winnable',
    [KK + ' w']: 'unwinnable',
    [KK + ' b']: 'unwinnable',
  });
  const c = D.create({ makeWorker: f.make });
  assert.equal(await D.firstDead([START, KR, KK, LATER], c), 2);
  const asked = f.sent().map((m) => m.fen + ' ' + m.side);
  assert.deepEqual(
    asked,
    [START + ' w', KR + ' w', KR + ' b', KK + ' b'],
    'a side once unable to mate, and a second side after a winnable first, are not asked',
  );
  assert.equal(await D.firstDead([START, KR], c), null);
});

test('firstDead waits for a worker that failed and asks again, rather than call the game alive', async () => {
  const f = fakeWorkers({ [START + ' w']: 'winnable', [KK + ' w']: 'unwinnable', [KK + ' b']: 'unwinnable' });
  let fails = 2;
  const c = D.create({
    makeWorker: () => {
      if (fails-- > 0) throw new Error('offline');
      return f.make();
    },
    retryMs: 20,
  });
  assert.equal(await D.firstDead([START, KK], c), 1);
  // left while it waits: it ends at once, asking nothing more
  const down = D.create({
    makeWorker: () => {
      throw new Error('offline');
    },
    retryMs: 60000,
  });
  const ctl = new AbortController();
  const p = D.firstDead([KK], down, { signal: ctl.signal });
  setTimeout(() => ctl.abort(), 5);
  assert.equal(await p, null);
});
test('firstDead goes on past a position the prover gave up on', async () => {
  const f = fakeWorkers({ [START + ' w']: 'undecided', [KK + ' w']: 'unwinnable', [KK + ' b']: 'unwinnable' });
  assert.equal(await D.firstDead([START, KK], D.create({ makeWorker: f.make, retryMs: 60000 })), 1);
});

// app/dead-worker.js in a worker thread; setup: code run before it
const realWorkers = (setup = '') => {
  const shim = `
    const { parentPort } = require('worker_threads'), fs = require('fs');
    globalThis.self = globalThis;
    globalThis.postMessage = (m) => parentPort.postMessage(m);
    globalThis.location = { search: '?v=deploy1' }; // the page's deploy, which the worker asks its wasm with
    globalThis.fetch = async (u) => {
      if (u !== 'chasolver.wasm?v=deploy1') throw new Error('asked for ' + u);
      return new Response(fs.readFileSync(${JSON.stringify(path.join(__dirname, '..', 'vendor'))} + '/chasolver.wasm'));
    };
    parentPort.on('message', (data) => self.onmessage({ data }));
    ${setup}
    require(${JSON.stringify(path.join(__dirname, '..', 'app', 'dead-worker.js'))});`;
  return () => {
    const t = new ThreadWorker(shim, { eval: true }),
      w = { onmessage: null };
    t.on('message', (data) => w.onmessage && w.onmessage({ data }));
    w.postMessage = (m) => t.postMessage(m);
    w.terminate = () => t.terminate();
    return w;
  };
};
test('the real worker answers from vendor/chasolver.wasm', async () => {
  const c = D.create({ makeWorker: realWorkers() });
  try {
    assert.deepEqual(await c.both(KK), { w: 'unwinnable', b: 'unwinnable' });
    assert.deepEqual(await c.both(START), { w: 'winnable', b: 'winnable' });
    assert.equal(await c.ask('not a fen', 'w'), 'undecided');
  } finally {
    c.close();
  }
});

test('the real worker says it when the module traps inside a search', async () => {
  const w = realWorkers(`
    const instantiate = WebAssembly.instantiate;
    WebAssembly.instantiate = async (...a) => {
      const r = await instantiate(...a);
      if (!r.instance) return r; // Node's own (fetch's parser)
      const { memory, buf } = r.instance.exports;
      const solve = () => { throw new WebAssembly.RuntimeError('unreachable'); };
      return { instance: { exports: { memory, buf, solve } } };
    };`)();
  try {
    const answer = new Promise((r) => (w.onmessage = (e) => e.data.id && r(e.data)));
    w.postMessage({ id: 7, fen: KK, side: 'w' });
    const late = new Promise((r) => setTimeout(r, 3000, 'no answer').unref());
    assert.deepEqual(await Promise.race([answer, late]), { id: 7, verdict: 'undecided', crashed: true });
  } finally {
    w.terminate();
  }
});

test('fenFor: castling rights dropped for a 960 position (chasolver refuses X-FEN rights), kept for standard', () => {
  const CC = window.ChessCore;
  const f960 = CC.parseFen('4k3/8/8/8/8/8/8/R4K1R w HA - 3 9').pos,
    std = CC.parseFen('4k3/8/8/8/8/8/8/R3K2R w KQ - 3 9').pos;
  assert.equal(D.fenFor(f960), '4k3/8/8/8/8/8/8/R4K1R w - - 0 1');
  assert.equal(D.fenFor(std), '4k3/8/8/8/8/8/8/R3K2R w KQ - 0 1');
});
