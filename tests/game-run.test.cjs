// GameRun (app/game-run.js): when a full-game analysis starts, stops and resumes, what is kept of it, and its estimate
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadUnit } = require('./load.cjs');
loadUnit('chess-core.js');
loadUnit('lichess-core.js');
loadUnit('analysis-core.js');
loadUnit('game-run.js');
const A = window.AnalysisCore,
  CC = window.ChessCore;
const PARTIAL = 'chess-video.sf-partial.v1',
  PACE = 'chess-video.sf-pace.v1';

// localStorage: strings by key; broken: every call throws, as with storage blocked
function fakeStorage(init = {}) {
  const m = new Map(Object.entries(init));
  const can = (s) => {
    if (s.broken) throw new Error('SecurityError');
  };
  return {
    broken: false,
    getItem(k) {
      can(this);
      return m.has(k) ? m.get(k) : null;
    },
    setItem(k, v) {
      can(this);
      m.set(k, String(v));
    },
    removeItem(k) {
      can(this);
      m.delete(k);
    },
    json: (k) => (m.has(k) ? JSON.parse(m.get(k)) : null),
    has: (k) => m.has(k),
  };
}
// lets every promise that can settle do so
const settle = () => new Promise((r) => setTimeout(r, 5));
const pgn = (moves, white = 'Ann Lee', tags = '') =>
  `[White "${white}"]\n[Black "Bob"]\n${tags}[Result "*"]\n\n${moves} *\n`;
const FOUR = { pgn: pgn('1. e4 e5 2. Nf3 Nc6') };
const FOUR_UCIS = ['e2e4', 'e7e5', 'g1f3', 'b8c6'];
const OTHER = { pgn: pgn('1. d4 d5 2. c4 e6') };
const TWO = { pgn: FOUR.pgn + '\n' + OTHER.pgn, gameIndex: 0 };
// 12 moves: enough positions to time this device's pace
const TWELVE = { pgn: pgn('1. e4 e5 2. Nf3 Nc6 3. Bb5 a6 4. Ba4 Nf6 5. O-O Be7 6. Re1 b5') };
// 3 kings-and-bishop moves from a start FEN: every position is the tablebase's
const FEW = {
  pgn: pgn('1. Kd3 Kd6 2. Ke4', 'Ann', '[SetUp "1"]\n[FEN "8/8/8/4k3/8/4K3/4B3/7N b - - 0 1"]\n').replace(
    '1. Kd3 Kd6 2. Ke4',
    '1... Kd5 2. Kd3 Ke5',
  ),
};
const settings = (over = {}) => ({ ...A.engineSettings({}, 'lite').game, ...over });

// The page around a run: an engine whose searches wait for answer(), a clock moved by hand, the files shown.
// engine: what get() gives, { threaded, hash }; dead: its start fails with that; unavailable: whether the page says so itself
function open({
  storage = fakeStorage(),
  files = FOUR,
  set = settings(),
  tb = null,
  tbOn = false,
  threadsOn = true,
} = {}) {
  const w = {
    storage,
    files,
    set,
    tbOn,
    threadsOn,
    threaded: false,
    hash: null,
    dead: null,
    unavailable: false,
    clock: 1e6,
    asked: [], // the positions searched: how many moves in
    seen: [], // each search's request
    cancelled: 0,
    pending: null,
    held: [],
    ticks: new Set(),
    commits: [],
    told: 0,
    gate: null,
  };
  const eng = {
    get threaded() {
      return w.threaded;
    },
    hashMB: () => w.hash || w.set.hash_mb,
    search(q) {
      w.asked.push(q.moves.length);
      w.seen.push(q);
      let done;
      const promise = new Promise((r) => (done = r));
      const mine = (w.pending = {
        done: (r) => {
          if (w.pending === mine) w.pending = null;
          done(r);
        },
      });
      return {
        promise,
        // as SFEngine's: a search cut short answers with its last score
        cancel: () => {
          w.cancelled++;
          mine.done({ cp: 99, depth: 6, pv: [], best: null });
        },
      };
    },
  };
  w.run = window.GameRun.create({
    engine: {
      get: async () => {
        if (w.gate) await w.gate;
        if (w.dead) throw w.dead;
        return eng;
      },
      holdHash: (mb) => w.held.push(mb),
      unavailable: () => w.unavailable,
    },
    storage,
    tablebase: tb,
    threadsOn: () => w.threadsOn,
    now: () => w.clock,
    every: (ms, fn) => {
      const t = { ms, fn };
      w.ticks.add(t);
      return () => w.ticks.delete(t);
    },
    getFiles: () => w.files,
    commit: (next) => {
      w.commits.push(next);
      w.show({ files: next });
    },
  });
  w.show = (over = {}) => {
    Object.assign(w, over);
    w.run.update({ M: CC.buildGame(w.files), files: w.files, settings: w.set, tablebaseOn: w.tbOn });
  };
  w.get = () => w.run.get();
  w.run.onChange(() => w.told++);
  w.tick = (ms) => {
    w.clock += ms;
    w.ticks.forEach((t) => t.fn());
  };
  // n searches answered, each after ms on the clock
  w.answer = async (n = 1, ms = 1000) => {
    for (let i = 0; i < n; i++) {
      await settle();
      assert.ok(w.pending, 'a search is waiting');
      w.clock += ms;
      w.pending.done({ cp: 10 + w.asked[w.asked.length - 1], depth: 22, pv: [], best: null });
    }
    await settle();
  };
  w.start = async () => {
    w.run.start();
    await settle();
  };
  w.show();
  return w;
}
const kept = (w) => {
  const s = w.storage.json(PARTIAL);
  return s ? s.searched.length : 0;
};
// a run of FOUR stopped after n searches; its storage
async function stopped(n, opts) {
  const w = open(opts);
  await w.start();
  await w.answer(n);
  w.run.stop();
  await settle();
  return w.storage;
}

// ---------- a whole run ----------
test('a run searches every position and commits its analysis over the files as they are then', async () => {
  const w = open();
  assert.deepEqual(w.get(), {
    state: 'idle',
    done: 0,
    total: 0,
    etaSec: null,
    err: '',
    note: '',
    resumeAt: 0,
    plies: 4,
    estimateMin: 1,
  });
  await w.start();
  assert.equal(w.get().state, 'running');
  assert.equal(w.get().total, 4);
  await w.answer(3);
  assert.equal(w.get().done, 2);
  // notes loaded during the run are kept
  w.show({ files: { ...w.files, notes: '1. e4 {A note}', notesName: 'n.txt', evalSource: 'pgn' } });
  assert.equal(w.get().state, 'running', 'notes don’t stop a run');
  await w.answer(2);
  assert.deepEqual(w.asked, [0, 1, 2, 3, 4]);
  assert.equal(w.commits.length, 1);
  const [c] = w.commits;
  assert.equal(c.notesName, 'n.txt');
  assert.equal(c.evalSource, null);
  assert.match(c.analysisName, /^\w+_Bob_analysis\.json$/);
  assert.deepEqual(
    c.analysis.moves.map((m) => m.move_uci),
    FOUR_UCIS,
  );
  assert.equal(w.get().state, 'idle');
  assert.equal(w.get().resumeAt, 0);
  assert.equal(w.storage.has(PARTIAL), false, 'nothing left to resume');
});

test('a run’s analysis file is named as the game’s other files are, letters of any script kept', async () => {
  const pgn = '[White "Непомнящий, Ян"]\n[Black "Карлсен, Магнус"]\n[Result "*"]\n\n1. e4 e5 2. Nf3 Nc6 *\n';
  const w = open({ files: { pgn, pgnName: 'a.pgn', gameIndex: 0 } });
  await w.start();
  await w.answer(5);
  assert.equal(w.commits[0].analysisName, 'Непомнящий_Карлсен_analysis.json');
});

test('one run at a time: Start during a run does nothing, also while the engine starts', async () => {
  const w = open();
  let up;
  w.gate = new Promise((r) => (up = r));
  w.run.start();
  w.run.start();
  up();
  await settle();
  w.run.start();
  await settle();
  assert.deepEqual(w.asked, [0]);
  assert.deepEqual(w.held, [w.set.hash_mb]);
});

test('a run searches with the settings it started with', async () => {
  const w = open({ set: settings({ depth: 20 }) });
  await w.start();
  w.show({ set: settings({ depth: 10 }) });
  await w.answer(5);
  assert.deepEqual([...new Set(w.seen.map((q) => q.depth))], [20]);
  assert.equal(w.commits[0].analysis.engine.depth, 20);
});

// ---------- Stop and Resume ----------
test('Stop cancels the running search, and Start goes on from the searches kept', async () => {
  const w = open();
  await w.start();
  await w.answer(3);
  w.run.stop();
  assert.equal(w.get().state, 'idle');
  assert.equal(w.cancelled, 1);
  await settle();
  assert.equal(kept(w), 3, 'the search cut short isn’t kept');
  assert.equal(w.get().resumeAt, 2);
  await w.start();
  assert.equal(w.get().done, 2);
  assert.deepEqual(w.asked, [0, 1, 2, 3, 3]);
  await w.answer(2);
  assert.deepEqual(
    w.commits[0].analysis.moves.map((m) => m.eval_after),
    [11, 12, 13, 14],
  );
});

test('Stop while the engine starts: nothing is searched, and a new Start isn’t disturbed', async () => {
  const w = open();
  let up;
  w.gate = new Promise((r) => (up = r));
  w.run.start();
  w.run.stop();
  w.run.start();
  up();
  await settle();
  assert.deepEqual(w.asked, [0], 'only the second run searches');
  assert.equal(w.get().state, 'running');
  await w.answer(5);
  assert.equal(w.commits.length, 1);
});

test('after a reload the page offers to resume, and the run does', async () => {
  const w = open({ storage: await stopped(3) });
  assert.equal(w.get().resumeAt, 2);
  await w.start();
  assert.deepEqual(w.asked, [3]);
});

test('a stopped run resumes only for its game, its settings and its tablebase switch', async () => {
  const storage = await stopped(3),
    tb = { tablebase: async () => null };
  assert.equal(open({ storage, files: OTHER }).get().resumeAt, 0, 'another game');
  assert.equal(open({ storage, set: settings({ depth: 12 }) }).get().resumeAt, 0, 'another depth');
  assert.equal(open({ storage, set: settings({ name: A.ENGINE_NAMES.full }) }).get().resumeAt, 0, 'another engine');
  assert.equal(open({ storage, tb, tbOn: true }).get().resumeAt, 0, 'the tablebase on');
  assert.equal(open({ storage, tb }).get().resumeAt, 2, 'the tablebase there but off');
  assert.equal(open({ storage, tbOn: true }).get().resumeAt, 2, 'on, with no client');
  // looked up again as the page changes
  const w = open({ storage });
  w.show({ set: settings({ depth: 12 }) });
  assert.equal(w.get().resumeAt, 0);
  w.show({ set: settings() });
  assert.equal(w.get().resumeAt, 2);
  w.show({ files: OTHER });
  assert.equal(w.get().resumeAt, 0);
  assert.equal(kept(w), 3, 'still there for its own game');
});

// (a change of the stored form would drop every viewer's stopped run)
test('the stored key: settings and moves, a start FEN before them, the tablebase after', async () => {
  const w = { storage: await stopped(1) };
  assert.equal(w.storage.json(PARTIAL).key, JSON.stringify([settings(), FOUR_UCIS]));
  const tb = { tablebase: async () => null },
    f = open({ files: FEW, tb, tbOn: true });
  await f.start();
  await f.answer(1);
  assert.equal(
    f.storage.json(PARTIAL).key,
    JSON.stringify([CC.buildGame(FEW).start.fen, settings(), ['e5d5', 'e3d3', 'd5e5'], 'tablebase']),
  );
  f.run.stop();
});

test('changing the settings during a run: Resume follows the page’s settings, not the run’s', async () => {
  const w = open();
  await w.start();
  await w.answer(2);
  assert.equal(w.get().resumeAt, 1);
  w.show({ set: settings({ depth: 12 }) });
  await w.answer(1);
  assert.equal(w.get().state, 'running');
  assert.equal(w.get().resumeAt, 0);
  w.show({ set: settings() });
  assert.equal(w.get().resumeAt, 2);
});

test('a stored run that can’t be read or has another shape is dropped', () => {
  const key = JSON.stringify([settings(), FOUR_UCIS]);
  for (const bad of ['not json', { key, searched: [{ depth: 3 }] }, { key, searched: { 0: 1 } }, { key }]) {
    const storage = fakeStorage({ [PARTIAL]: typeof bad === 'string' ? bad : JSON.stringify(bad) }),
      w = open({ storage });
    assert.equal(w.get().resumeAt, 0);
    assert.equal(storage.has(PARTIAL), false, JSON.stringify(bad));
  }
});

test('with storage blocked a run still finishes', async () => {
  const storage = fakeStorage();
  storage.broken = true;
  const w = open({ storage });
  await w.start();
  await w.answer(5);
  assert.equal(w.commits.length, 1);
  assert.equal(w.get().err, '');
});

// ---------- an engine that fell back ----------
test('an engine that fell back to one thread and a smaller hash searches, keeps and records as that', async () => {
  const four = settings({ threads: 4, hash_mb: 256 });
  const w = open({ set: four });
  w.hash = 64;
  await w.start();
  await w.answer(1);
  const now = { ...four, threads: 1, hash_mb: 64 };
  assert.equal(w.seen[0].threads, 1);
  assert.equal(w.storage.json(PARTIAL).key, JSON.stringify([now, FOUR_UCIS]));
  assert.equal(w.get().resumeAt, 0, 'the page still has the old settings');
  w.show({ set: now });
  await w.answer(1);
  assert.equal(w.get().resumeAt, 1);
  await w.answer(3);
  assert.deepEqual([w.commits[0].analysis.engine.threads, w.commits[0].analysis.engine.hash_mb], [1, 64]);
});

test('an engine that fell back resumes from the run kept at what it fell back to', async () => {
  const one = settings({ threads: 1, hash_mb: 64 }),
    w = open({ storage: await stopped(3, { set: one }), set: settings({ threads: 4, hash_mb: 256 }) });
  assert.equal(w.get().resumeAt, 0);
  w.hash = 64;
  await w.start();
  assert.deepEqual(w.asked, [3]);
  await w.answer(1);
  assert.equal(w.get().done, 3);
});

test('a threaded engine keeps its threads', async () => {
  const w = open({ set: settings({ threads: 4 }) });
  w.threaded = true;
  await w.start();
  assert.equal(w.seen[0].threads, 4);
});

test('a hash table that falls back during the run is what the run is kept and recorded with', async () => {
  const w = open({ set: settings({ hash_mb: 256 }) });
  w.hash = 256;
  await w.start();
  await w.answer(1);
  w.hash = 64;
  await w.answer(1);
  assert.equal(w.storage.json(PARTIAL).key, JSON.stringify([settings({ hash_mb: 64 }), FOUR_UCIS]));
  await w.answer(3);
  assert.equal(w.commits[0].analysis.engine.hash_mb, 64);
});

test('a run stopped at four threads resumes at one only once the page’s threads are off', async () => {
  const at4 = async () => {
    const w = open({ set: settings({ threads: 4 }) });
    w.threaded = true;
    await w.start();
    await w.answer(3);
    w.run.stop();
    return w.storage;
  };
  const storage = await at4(),
    one = settings({ threads: 1 });
  assert.equal(open({ storage, set: one }).get().resumeAt, 0, 'one thread by choice');
  assert.equal(open({ storage, set: one, threadsOn: false }).get().resumeAt, 2);
  assert.equal(open({ storage, set: one, threadsOn: false, files: OTHER }).get().resumeAt, 0, 'another game');
  assert.equal(open({ storage, set: { ...one, hash_mb: 128 }, threadsOn: false }).get().resumeAt, 0, 'another hash');
  // a key that is JSON but no list
  const odd = fakeStorage({ [PARTIAL]: JSON.stringify({ key: '{"threads":4}', searched: [] }) });
  assert.equal(open({ storage: odd, set: one, threadsOn: false }).get().resumeAt, 0);
});

test('a run kept at one thread because the threads failed is offered, and goes on, where they work again', async () => {
  const four = settings({ threads: 4 });
  // the engine falls back as the run starts, or had before it (the page then has one thread already)
  const first = open({ set: four }),
    before = open({ set: settings({ threads: 1 }), threadsOn: false });
  for (const w of [first, before]) {
    await w.start();
    await w.answer(3);
    w.run.stop();
    await settle();
    // the next visit
    const v = open({ storage: w.storage, set: four });
    assert.equal(v.get().resumeAt, 2, 'offered');
    v.threaded = true;
    await v.start();
    assert.deepEqual(v.asked, [3], 'not from the start');
    assert.equal(v.seen[0].threads, 4);
    await v.answer(1);
    assert.equal(v.storage.json(PARTIAL).key, JSON.stringify([four, FOUR_UCIS]));
    v.run.stop();
  }
  // still only for its other settings, and not a run at one thread by choice
  const again = open({ set: four });
  await again.start();
  await again.answer(3);
  again.run.stop();
  await settle();
  assert.equal(open({ storage: again.storage, set: { ...four, depth: 12 } }).get().resumeAt, 0, 'another depth');
  assert.equal(open({ storage: again.storage, set: four, files: OTHER }).get().resumeAt, 0, 'another game');
  assert.equal(open({ storage: await stopped(3), set: four }).get().resumeAt, 0, 'one thread by choice');
});

// ---------- other files, another engine ----------
test('another game, an analysis loaded or one removed stops the run, its searches kept', async () => {
  const loaded = { ...FOUR, analysis: { moves: [] } };
  for (const [from, to] of [
    [FOUR, OTHER],
    [TWO, { ...TWO, gameIndex: 1 }],
    [FOUR, { ...FOUR, sample: true }],
    [FOUR, loaded],
    [loaded, FOUR],
  ]) {
    const w = open({ files: from });
    // (what the analysis says doesn't matter here: only that it is another one)
    w.show = (over) => {
      Object.assign(w, over);
      w.run.update({
        M: CC.buildGame({ ...w.files, analysis: null }),
        files: w.files,
        settings: w.set,
        tablebaseOn: w.tbOn,
      });
    };
    await w.start();
    await w.answer(2);
    w.show({ files: to });
    assert.equal(w.get().state, 'idle');
    await settle();
    assert.equal(w.cancelled, 1);
    assert.equal(kept(w), 2);
    assert.equal(w.commits.length, 0);
    assert.deepEqual(w.asked, [0, 1, 2], 'searched no more');
  }
});

test('another engine stops the run; its progress waits for the engine that made it', async () => {
  const w = open();
  await w.start();
  await w.answer(2);
  w.show({ set: settings({ name: A.ENGINE_NAMES.full }) });
  assert.equal(w.get().state, 'idle');
  assert.equal(w.cancelled, 1);
  assert.equal(w.get().resumeAt, 0);
  w.show({ set: settings() });
  assert.equal(w.get().resumeAt, 1);
});

test('a result that lands after the game was replaced is dropped', async () => {
  const w = open();
  await w.start();
  await w.answer(4);
  const last = w.pending;
  last.done({ cp: 14, depth: 22, pv: [], best: null });
  w.show({ files: OTHER });
  await settle();
  assert.equal(w.commits.length, 0);
  assert.equal(w.get().state, 'idle');
});

// ---------- failures ----------
test('an engine that can’t start: no message of the run’s own where the page says so', async () => {
  const w = open();
  w.dead = new Error('no files');
  w.unavailable = true;
  await w.start();
  assert.deepEqual([w.get().state, w.get().err], ['idle', '']);
  w.unavailable = false;
  await w.start();
  assert.equal(w.get().err, 'Analysis stopped: no files. Press the computer button to start analysis again.');
  // the next run clears it
  w.dead = null;
  await w.start();
  assert.deepEqual([w.get().state, w.get().err], ['running', '']);
});

test('an engine that dies mid-run ends it with the reason, its searches kept', async () => {
  const w = open();
  await w.start();
  await w.answer(2);
  w.pending.done(null);
  await settle();
  assert.match(w.get().err, /^Analysis stopped: Stockfish stopped before the analysis finished\. /);
  assert.equal(w.get().resumeAt, 1);
  assert.equal(kept(w), 2);
  w.show({ files: OTHER });
  assert.equal(w.get().err, '', 'another game clears it');
});

test('an engine that fails after Stop says nothing', async () => {
  const w = open();
  let fail;
  w.gate = new Promise((_, no) => (fail = no));
  w.run.start();
  w.run.stop();
  fail(new Error('late'));
  await settle();
  assert.equal(w.get().err, '');
});

// ---------- the hash table and the countdown ----------
test('the hash table is held for the run and given back however it ends', async () => {
  const ends = {
    finished: (w) => w.answer(5),
    stopped: (w) => w.run.stop(),
    replaced: (w) => w.show({ files: OTHER }),
    failed: async (w) => {
      w.pending.done(null);
      await settle();
    },
  };
  for (const how in ends) {
    const w = open({ set: settings({ hash_mb: 128 }) });
    await w.start();
    assert.deepEqual(w.held, [128], how);
    assert.equal(w.ticks.size, 1);
    await ends[how](w);
    assert.deepEqual(w.held, [128, null], how);
    assert.equal(w.ticks.size, 0, how + ': the countdown ends too');
  }
});

test('the time left counts down by the second, never under 1 s', async () => {
  // no depth limit: each of the 5 positions takes its 10 s
  const w = open({ set: settings({ depth: null, time_limit: 10 }) });
  await w.start();
  assert.equal(w.get().etaSec, 50);
  assert.equal([...w.ticks][0].ms, 1000);
  w.tick(1000);
  assert.equal(w.get().etaSec, 49);
  w.tick(100000);
  assert.equal(w.get().etaSec, 1);
});

test('the estimate: the positions left at this device’s pace', async () => {
  const set = settings({ depth: null, time_limit: 60 });
  const w = open({ set });
  assert.equal(w.get().estimateMin, 5);
  await w.start();
  await w.answer(2, 60000);
  assert.equal(w.get().etaSec, 180);
  w.run.stop();
  assert.equal(w.get().estimateMin, 3, 'positions 3 to 5');
  // the run's own pace takes over from the 60 s a position it began with
  const quick = open({ set });
  await quick.start();
  await quick.answer(2, 10000);
  assert.equal(quick.get().etaSec, Math.round(3 * A.blendPace(60, 20, 2)));
  // a stored pace makes it longer
  const slow = open({
      files: TWELVE,
      storage: fakeStorage({ [PACE]: '2' }),
      set: settings({ depth: 22, time_limit: 300 }),
    }),
    usual = open({ files: TWELVE, set: settings({ depth: 22, time_limit: 300 }) });
  await slow.start();
  await usual.start();
  assert.ok(Math.abs(slow.get().etaSec - 2 * usual.get().etaSec) <= 1);
});

// ---------- this device's pace ----------
test('a finished run’s pace is kept for its engine and threads, and only with a depth limit and 10 positions', async () => {
  const run = async (files, set, n) => {
    const w = open({ files, set });
    w.threaded = set.threads > 1;
    await w.start();
    // the engine's own start-up is no position's time
    await w.answer(n, 2000);
    assert.equal(w.commits.length, 1);
    return w.storage;
  };
  const lim = { depth: 22, time_limit: 60 },
    want = (set) => A.paceFactor(set, 2);
  for (const [over, key] of [
    [{}, PACE],
    [{ threads: 4 }, PACE + '.t4'],
    [{ name: A.ENGINE_NAMES.full }, PACE + '.full'],
    [{ name: A.ENGINE_NAMES.asm }, PACE + '.asm'],
    [{ name: A.ENGINE_NAMES.full, threads: 2 }, PACE + '.full.t2'],
  ]) {
    const set = settings({ ...lim, ...over }),
      s = await run(TWELVE, set, 13);
    assert.ok(Math.abs(+s.getItem(key) - want(set)) < 1e-9, key);
  }
  assert.equal((await run(TWELVE, settings({ ...lim, depth: null }), 13)).has(PACE), false, 'no depth limit');
  assert.equal((await run(FOUR, settings(lim), 5)).has(PACE), false, 'too few positions');
});

test('neither the engine’s start-up nor the tablebase’s time counts in the pace', async () => {
  const set = settings({ depth: 22, time_limit: 60 });
  const w = open({ files: TWELVE, set });
  let up;
  w.gate = new Promise((r) => (up = r));
  w.run.start();
  w.clock += 60000;
  up();
  await w.answer(13, 2000);
  assert.ok(Math.abs(+w.storage.getItem(PACE) - A.paceFactor(set, 2)) < 1e-9, 'start-up');
  // one slow request that fails, then every position searched
  const v = open({
    files: { pgn: FEW.pgn.replace('Ke5 *', 'Ke5 3. Ke3 Kd5 4. Kd3 Ke5 5. Ke3 Kd5 6. Kd3 *') },
    set,
    tb: {
      tablebase: async () => {
        v.clock += 30000;
        return null;
      },
    },
    tbOn: true,
  });
  await v.start();
  await v.answer(11, 2000);
  assert.equal(v.commits.length, 1);
  assert.ok(Math.abs(+v.storage.getItem(PACE) - A.paceFactor(set, 2)) < 1e-9, 'the tablebase');
});

test('each engine has its own stored pace, else its own starting one', async () => {
  const eta = async (storage, over) => {
    const w = open({
      files: TWELVE,
      storage: fakeStorage(storage),
      set: settings({ depth: 22, time_limit: 1000, ...over }),
    });
    await w.start();
    return w.get().etaSec;
  };
  const lite = await eta({}, {}),
    full = { name: A.ENGINE_NAMES.full };
  assert.ok(Math.abs((await eta({}, full)) - lite * A.paceStart(full.name)) <= 1);
  assert.equal(await eta({ [PACE]: '3' }, full), await eta({}, full));
  assert.ok(Math.abs((await eta({ [PACE + '.full']: '3' }, full)) - 3 * lite) <= 2);
  assert.equal(await eta({ [PACE]: 'x' }, {}), lite, 'an unreadable one is ignored');
  // read again when the page's engine changes
  const w = open({
    files: TWELVE,
    storage: fakeStorage({ [PACE + '.full']: '3' }),
    set: settings({ depth: 22, time_limit: 1000 }),
  });
  w.show({ set: settings({ depth: 22, time_limit: 1000, ...full }) });
  await w.start();
  assert.ok(Math.abs(w.get().etaSec - 3 * lite) <= 2);
});

// ---------- the tablebase ----------
test('the tablebase’s positions are near-free in the estimate, only while it is on', () => {
  const set = settings({ depth: null, time_limit: 60 }),
    tb = { tablebase: async () => null };
  assert.equal(open({ files: FEW, set, tb, tbOn: true }).get().estimateMin, 1);
  assert.equal(open({ files: FEW, set, tb }).get().estimateMin, 4);
  assert.equal(open({ files: FOUR, set, tb, tbOn: true }).get().estimateMin, 5, 'too many pieces');
  const w = open({ files: FOUR, set, tb, tbOn: true });
  w.show({ files: FEW });
  assert.equal(w.get().estimateMin, 1);
});

test('a slow tablebase makes the estimate longer', async () => {
  const w = open({
    files: FEW,
    tb: {
      tablebase: async () => {
        w.clock += 5000;
        return null;
      },
    },
    tbOn: true,
  });
  await w.start();
  await w.answer(2);
  assert.equal(w.get().etaSec, 10, 'two positions left at 5 s');
  w.run.stop();
});

test('a tablebase that stops answering leaves a note, kept through the run’s own commit until the next run', async () => {
  const tb = {
    asks: 0,
    tablebase: async () => {
      tb.asks++;
      return null;
    },
  };
  const w = open({ files: FEW, tb, tbOn: true });
  await w.start();
  assert.match(w.get().note, /tablebase stopped answering/);
  await w.answer(4);
  assert.equal(tb.asks, 1);
  assert.equal(w.commits.length, 1);
  assert.equal(w.get().state, 'idle');
  assert.match(w.get().note, /tablebase stopped answering/, 'kept');
  w.show({ files: { ...w.files, notes: 'x' } });
  assert.match(w.get().note, /tablebase stopped answering/, 'and with notes loaded');
  await w.start();
  await settle();
  w.run.stop();
  assert.equal(w.get().note, '', 'Stop clears it');
  const v = open({ files: FEW, tb, tbOn: true });
  await v.start();
  await v.answer(4);
  v.show({ files: { ...v.files, analysis: null } });
  assert.equal(v.get().note, '', 'removing the analysis clears it');
});

test('the tablebase turned off during a run is asked no more', async () => {
  let asks = 0;
  const w = open({
    files: FEW,
    tb: {
      tablebase: async () => {
        asks++;
        return null;
      },
      backedOff: () => asks === 1, // after the first, a back-off: it would be asked again
    },
    tbOn: true,
  });
  await w.start();
  assert.equal(asks, 1);
  w.show({ tbOn: false });
  asks = 2; // the back-off is over
  await w.answer(4);
  assert.equal(asks, 2);
  assert.equal(w.commits.length, 1);
});

// ---------- telling the page ----------
test('onChange tells of each change, and get() is the same object until one', async () => {
  const w = open(),
    before = w.get();
  w.show({ files: { ...w.files, notes: 'x' } });
  assert.equal(w.get(), before);
  assert.equal(w.told, 1, 'the first update only');
  let got = null;
  const off = w.run.onChange((v) => (got = v));
  await w.start();
  assert.equal(got, w.get());
  assert.equal(got.state, 'running');
  off();
  w.run.stop();
  assert.equal(got.state, 'running', 'told no more');
});
