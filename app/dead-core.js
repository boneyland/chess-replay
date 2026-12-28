// Dead positions: whether a side can still mate by any legal sequence of moves (FIDE 5.2.2 and 6.9), as chasolver
// proves it in a Worker (app/dead-worker.js, vendor/chasolver.wasm). The client asks one position and side at a time and
// caches the answers by position: 'unwinnable', 'winnable' or 'undecided' (chasolver gave up or crashed, the search ran past
// its time, or a FEN it refuses). A worker that can't start or load its module answers 'undecided' too, but that isn't
// cached: every ask for retryMs after the failure answers 'undecided' without a worker, and the first ask after tries
// again (offline before the module was kept). Undecided proves nothing.
(function () {
  const CACHE_MAX = 5000;

  // a position's key: placement, side to move, castling and en passant (the move counters don't change who can mate)
  const key = (fen) => String(fen).trim().split(/\s+/).slice(0, 4).join(' ');

  // makeWorker() → a Worker running dead-worker.js, which has loadMs to load its module (a download on a first visit)
  // before it counts as failed; a search past timeoutMs, counted from when the module is loaded, ends with the worker
  // terminated, and one that grew the module's memory (which never shrinks) past memLimitMb restarts it after answering;
  // one that fails to start or load isn't started again for retryMs
  function create({ makeWorker, timeoutMs = 5000, loadMs = 30000, memLimitMb = 64, retryMs = 30000, now = Date.now }) {
    const cache = new Map(),
      queue = [];
    let worker = null,
      loaded = false,
      busy = null,
      seq = 0,
      downUntil = -Infinity;
    const ck = (fen, side) => key(fen) + ' ' + side;
    const remember = (k, v) => {
      cache.set(k, v);
      if (cache.size > CACHE_MAX) cache.delete(cache.keys().next().value);
    };
    const kill = () => {
      if (worker)
        try {
          worker.terminate();
        } catch (e) {}
      worker = null;
    };
    function finish(verdict, { restart = false, keep = true, failed = false } = {}) {
      if (!busy) {
        kill();
        return;
      }
      const { job, timer } = busy;
      clearTimeout(timer);
      busy = null;
      if (restart) kill();
      if (failed) downUntil = now() + retryMs;
      const v = verdict === 'unwinnable' || verdict === 'winnable' ? verdict : 'undecided';
      if (keep) remember(job.k, v);
      job.resolve(v);
      pump();
    }
    // the time the search under way has left: its own once the module is loaded, else the load's
    const limit = () =>
      loaded
        ? setTimeout(() => finish('undecided', { restart: true }), timeoutMs)
        : setTimeout(() => finish('undecided', { restart: true, keep: false, failed: true }), loadMs);
    function pump() {
      if (busy) return;
      let job;
      while ((job = queue.shift())) {
        const hit = cache.get(job.k);
        if (hit) job.resolve(hit);
        else if ((job.signal && job.signal.aborted) || now() < downUntil) job.resolve('undecided');
        else break;
      }
      if (!job) return;
      if (!worker) {
        try {
          worker = makeWorker();
          loaded = false;
          worker.onmessage = (e) => {
            const d = e.data || {};
            if (d.ready) {
              loaded = true;
              if (busy) {
                clearTimeout(busy.timer);
                busy.timer = limit();
              }
            } else if (busy && d.id === busy.id)
              finish(d.verdict, {
                restart: d.mb > memLimitMb || !!d.error || !!d.crashed,
                keep: !d.error,
                failed: !!d.error,
              });
          };
          // handled here, so the browser needn't report it as uncaught
          worker.onerror = (e) => {
            if (e && e.preventDefault) e.preventDefault();
            finish('undecided', { restart: true, keep: false, failed: true });
          };
        } catch (e) {
          worker = null;
          downUntil = now() + retryMs;
          job.resolve('undecided');
          pump();
          return;
        }
      }
      busy = { job, id: ++seq, timer: limit() };
      worker.postMessage({ id: busy.id, fen: job.fen, side: job.side });
    }
    // side: 'w' or 'b', the side that would mate; an ask aborted while it waits its turn answers 'undecided', unsent
    function ask(fen, side, { signal } = {}) {
      const hit = cache.get(ck(fen, side));
      if (hit) return Promise.resolve(hit);
      return new Promise((resolve) => {
        queue.push({ k: ck(fen, side), fen, side, signal, resolve });
        pump();
      });
    }
    const cached = (fen, side) => cache.get(ck(fen, side));
    const both = (fen, opts) => Promise.all([ask(fen, 'w', opts), ask(fen, 'b', opts)]).then(([w, b]) => ({ w, b }));
    const close = () => {
      if (busy) finish('undecided', { keep: false });
      kill();
    };
    return { ask, cached, both, close, retryMs };
  }

  // ms gone by, or signal aborted, whichever is first
  const pause = (ms, signal) =>
    new Promise((resolve) => {
      const id = setTimeout(done, ms);
      function done() {
        clearTimeout(id);
        if (signal) signal.removeEventListener('abort', done);
        resolve();
      }
      if (signal) signal.addEventListener('abort', done);
    });

  // The index of the first FEN where neither side can mate, or null when none is proven, or when signal aborts. The FENs
  // are a game's positions in order, a legal move apart, and a side that can't mate stays so after any legal move: so
  // each side is asked until it's proven unable to mate and not after, and a position's second side only when its first
  // is proven (about one ask per position); the search stops at the first dead one. An ask no worker answered (undecided,
  // and not cached) proves nothing either way: it is asked again every retryMs, as long as that takes
  async function firstDead(fens, client, { signal } = {}) {
    const gone = { w: false, b: false };
    for (let i = 0; i < fens.length; i++) {
      let dead = true;
      for (const side of ['w', 'b']) {
        if (gone[side]) continue;
        let v;
        while ((v = await client.ask(fens[i], side, { signal })) === 'undecided' && !client.cached(fens[i], side)) {
          if (signal && signal.aborted) return null;
          await pause(client.retryMs, signal);
        }
        if (signal && signal.aborted) return null;
        if (v !== 'unwinnable') {
          dead = false;
          break;
        }
        gone[side] = true;
      }
      if (dead) return i;
    }
    return null;
  }

  // a position's FEN for chasolver: castling rights only where the king and rook are still at home (it refuses a FEN whose
  // rights don't fit the pieces, as an edited start's might not; ChessCore.fullFen); none in Chess960 (it knows no X-FEN
  // rights, and a castle can't change whether a side can still mate); the move counters don't matter to it
  const fenFor = (pos) =>
    window.ChessCore.fullFen(window.ChessCore.is960(pos) ? { ...pos, castle: '' } : pos, { counters: [0, 1] });

  window.DeadCore = { key, create, firstDead, fenFor };
})();
