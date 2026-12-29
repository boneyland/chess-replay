// The full-game analysis: when a run starts, stops and resumes, what is kept of it, and how long it will take. The
// searching itself is AnalysisCore.runAnalysis's. It knows no React: the page tells it what it shows (update) and draws
// what it says (get, onChange); useGameAnalysis in stockfish.jsx does both
(function () {
  const A = window.AnalysisCore;

  // The searches of a run that stopped part-way, kept for one game (the latest) so starting again resumes it; a page
  // reload keeps them too. Keyed by the game's moves and the engine settings, so they never fill in another game.
  const PARTIAL = 'chess-video.sf-partial.v1';
  // A game from a start FEN adds it to the key, and so does the endgame tablebase (tb: on); a standard game's key with
  // the tablebase off is as it always was.
  // (this stored form is older than runKey and kept, so a deploy drops nobody's partial run)
  const partialKey = (ucis, settings, fen, tb) =>
    JSON.stringify(
      (fen && fen !== window.ChessCore.START_FEN ? [fen, settings, ucis] : [settings, ucis]).concat(
        tb ? ['tablebase'] : [],
      ),
    );
  // A partial run's key as the run would have it at one thread, or null for one that isn't such a key
  function keyAtOneThread(key) {
    try {
      const k = JSON.parse(key);
      if (!Array.isArray(k)) return null;
      const plain = (x) => !!x && typeof x === 'object' && !Array.isArray(x);
      return JSON.stringify(k.map((x) => (plain(x) && 'threads' in x ? { ...x, threads: 1 } : x)));
    } catch (e) {
      return null;
    }
  }
  // A run's identity apart from its game: the engine settings and whether the tablebase answers (tb). The page's own
  // (the settings as they are now) against a run's says whether that run's progress is what "Resume from move N" shows
  const runKey = (settings, tb) => JSON.stringify(settings) + (tb ? ' tablebase' : '');
  // Each search a run keeps has a number cp (runAnalysis throws on one without, a tablebase answer has one too). A stored
  // run of another shape (hand-edited, or a bad write) is dropped, not resumed: every Start would throw on it
  const searchesOk = (a) => Array.isArray(a) && a.every((r) => r && typeof r === 'object' && typeof r.cp === 'number');

  // This device's pace against the model's (AnalysisCore.paceFactor), from the last run that timed enough positions, for
  // each engine (name: the settings' engine name; the full engine searches fewer nodes a second)
  const PACE = 'chess-video.sf-pace.v1',
    PACE_MIN_POSITIONS = 10;
  // and thread count (one thread keeps the key it always had)
  const paceKey = (name, threads) =>
    PACE +
    (name === A.ENGINE_NAMES.full ? '.full' : name === A.ENGINE_NAMES.asm ? '.asm' : '') +
    (threads > 1 ? '.t' + threads : '');

  // A position the tablebase answers costs at least this in a run: one request, AnalysisCore.TB_GAP_MS after the last
  // (a slow answer costs more; a run then counts the time its requests took)
  const TB_SECONDS = A.TB_GAP_MS / 1000;
  // which of a game's positions (0: the start, k: after k moves) are small enough for the tablebase
  const tbPositions = (M) =>
    [M.start.fen, ...M.plies.map((p) => p.fen)].map(
      (f) => window.LichessCore.pieceCount(f) <= window.LichessCore.TB_MAX_PIECES,
    );
  // tablebase requests that stopped answering part-way (runAnalysis's onTablebaseLost)
  const TB_LOST = 'Lichess’s tablebase stopped answering: Stockfish searched the endgame positions after that';

  // note: what the viewer should know about the run that isn't a failure (Lichess's tablebase lost part-way), kept after it
  // ends until the next run starts
  const IDLE = { state: 'idle', done: 0, total: 0, etaSec: null, err: '', note: '' };
  const ucisOf = (M) => M.plies.map((p) => p.uci);

  // engine: { get(): a promise of the SFEngine; holdHash(mb): its hash table held at the run's size, null gives it back;
  //   unavailable(): whether it just failed to start (the page says so itself) }
  // storage: localStorage's getItem, setItem and removeItem, any of which may throw
  // tablebase: Lichess's client (LichessCore.create()), or null
  // threadsOn(): whether the engine may still use threads on this page
  // now(): a time in ms; every(ms, fn): calls fn every ms until the function it returns is called
  // getFiles(): the loaded files as they are now (notes or commentary may have changed during the run); commit(files):
  //   shows and stores a finished run's
  function create({ engine, storage, tablebase, threadsOn, now, every, getFiles, commit }) {
    let page = null, // what update was last told, with what follows from it
      st = IDLE,
      resumeAt = 0, // moves already analysed by a run that stopped
      pace = 1,
      run = null, // the run going on: { ctl, eta }
      own = null, // the analysis a finished run committed itself
      tickOff = null,
      view = null;
    const subs = new Set();

    // With the threads turned off (a threaded engine that stopped, or wouldn't start again), a run stored at more threads
    // resumes at one, as the run itself does when its engine fell back to one thread. The other way round too: a run kept
    // at one thread only because the threads had failed (threadsFailed) resumes where they work again (another visit)
    function readPartial(ucis, settings, fen, tb) {
      try {
        const s = JSON.parse(storage.getItem(PARTIAL) || 'null'),
          key = partialKey(ucis, settings, fen, tb);
        const fits =
          !!s &&
          (s.key === key ||
            (!threadsOn() && settings.threads === 1 && keyAtOneThread(s.key) === key) ||
            (s.threadsFailed === true && s.key === keyAtOneThread(key)));
        if (!fits) return [];
        if (searchesOk(s.searched)) return s.searched;
      } catch (e) {} // unreadable JSON
      dropPartial();
      return [];
    }
    function writePartial(ucis, settings, searched, fen, tb, threadsFailed) {
      try {
        storage.setItem(
          PARTIAL,
          JSON.stringify({
            key: partialKey(ucis, settings, fen, tb),
            searched,
            ...(threadsFailed && { threadsFailed }),
          }),
        );
      } catch (e) {}
    }
    function dropPartial() {
      try {
        storage.removeItem(PARTIAL);
      } catch (e) {}
    }
    // (the engine's starting factor, AnalysisCore.paceStart, until a run has timed enough positions)
    function readPace(name, threads) {
      try {
        const f = +storage.getItem(paceKey(name, threads));
        if (f > 0) return f;
      } catch (e) {}
      return A.paceStart(name);
    }
    function writePace(name, threads, f) {
      try {
        storage.setItem(paceKey(name, threads), String(f));
      } catch (e) {}
    }

    // seconds for a game's positions from..N: Stockfish's at perSec, the tablebase's (tbAt) at tbSec
    const secondsFrom = ({ N, tbAt }, from, perSec, tbSec = TB_SECONDS) => {
      let t = 0;
      for (let k = from; k <= N; k++) t += tbAt[k] ? tbSec : perSec;
      return t;
    };
    const perPosition = () => A.secondsPerPosition(page.settings, pace);

    // the view as it is now, told only when something in it changed
    function show() {
      const next = {
        ...st,
        resumeAt,
        plies: page.N,
        estimateMin: Math.max(1, Math.ceil(secondsFrom(page, resumeAt ? resumeAt + 1 : 0, perPosition()) / 60)),
      };
      if (view && Object.keys(next).every((k) => next[k] === view[k])) return;
      view = next;
      subs.forEach((f) => f(view));
    }

    // the run is over, however it ended: no more countdown, and the hash table goes back to the live searches'
    function end() {
      if (!run) return;
      run = null;
      tickOff();
      engine.holdHash(null);
    }
    function halt() {
      if (run) run.ctl.abort();
      end();
      st = IDLE;
    }

    // What the page shows now: M (the game the files build), files, settings (AnalysisCore.engineSettings().game; a run
    // keeps those it started with) and tablebaseOn (Settings › Online data › Endgame tablebase: turned off during a run,
    // the run asks it no more)
    function update({ M, files, settings, tablebaseOn }) {
      const was = page,
        tb = !!(tablebaseOn && tablebase),
        gameKey = M.start.fen + '|' + ucisOf(M).join(' '),
        setKey = runKey(settings, tb),
        game = [files.pgn, files.gameIndex || 0, !!files.sample],
        analysis = files.analysis,
        moved = !was || was.gameKey !== gameKey;
      page = {
        M,
        N: M.plies.length,
        settings,
        tb,
        gameKey,
        setKey,
        game,
        analysis,
        // the positions the tablebase will answer, near-free in the estimate (an uncertain answer is searched after all)
        tbAt: moved || was.tb !== tb ? (tb ? tbPositions(M) : []) : was.tbAt,
      };
      // Other files (another game, the sample, an analysis loaded or removed) stop a run, its searches so far kept, and
      // clear its note. The analysis a finished run commits itself (own) is not other files: its note (the tablebase
      // lost) stays until the next run starts
      const sameGame = was && game.every((x, i) => x === was.game[i]);
      if (was && !(sameGame && (analysis === was.analysis || (analysis && analysis === own)))) {
        own = null;
        halt();
      }
      // so does another engine: the searches so far resume only with the one that made them
      if (was && was.settings.name !== settings.name) halt();
      if (!was || was.settings.name !== settings.name || was.settings.threads !== settings.threads)
        pace = readPace(settings.name, settings.threads);
      if (moved || was.setKey !== setKey)
        resumeAt = Math.max(0, readPartial(ucisOf(M), settings, M.start.fen, tb).length - 1);
      show();
    }

    async function start() {
      if (run) return;
      const me = { ctl: new AbortController(), eta: null };
      run = me;
      const { M, N, tb } = page,
        game = page,
        prior = perPosition(),
        ucis = ucisOf(M),
        fen = M.start.fen;
      let S = { ...page.settings },
        earlier = readPartial(ucis, S, fen, tb),
        d0 = Math.max(0, earlier.length - 1);
      // the run's own pace: positions timed from when the engine is ready (its start-up isn't a position's cost)
      const timed = { n: 0, sec: 0, last: 0, tbN: 0, tbSec: 0 };
      // { sec, at }: the latest estimate and when it was made; it counts down by the second in between
      me.eta = { sec: secondsFrom(game, earlier.length, prior), at: now() };
      st = { state: 'running', done: d0, total: N, etaSec: Math.round(me.eta.sec), err: '', note: '' };
      tickOff = every(1000, () => {
        st = { ...st, etaSec: Math.max(1, Math.round(me.eta.sec - (now() - me.eta.at) / 1000)) };
        show();
      });
      engine.holdHash(S.hash_mb);
      show();
      try {
        const eng = await engine.get();
        // an engine that fell back to one thread searches, records and resumes as one
        // and one whose hash table fell back (SFEngine's hashMB) as that size; so does one that falls back during the run:
        // S is runAnalysis's own settings object, so the analysis records the size the run ended with, and its partial
        // run is kept under the settings the page now has (GameApp offers no bigger size for the rest of the visit)
        const fellBack = !!eng && !eng.threaded && S.threads !== 1;
        const hashNow = () => (eng && eng.hashMB ? eng.hashMB() : S.hash_mb);
        if (fellBack || hashNow() !== S.hash_mb) {
          S = { ...S, threads: fellBack ? 1 : S.threads, hash_mb: hashNow() };
          earlier = readPartial(ucis, S, fen, tb);
          d0 = Math.max(0, earlier.length - 1);
        }
        timed.last = now();
        const json = await A.runAnalysis({
          engine: eng,
          ucis,
          sans: M.plies.map((p) => p.san),
          headers: M.headers,
          signal: me.ctl.signal,
          earlier,
          settings: S,
          startFen: fen,
          tablebase: tb ? tablebase : null,
          tablebaseOn: () => page.tb,
          now,
          onSearched: (R, { searches, tbMs, tbAsks }) => {
            S.hash_mb = hashNow();
            writePartial(ucis, S, R, fen, tb, S.threads === 1 && (fellBack || !threadsOn()));
            if (runKey(S, tb) === page.setKey) resumeAt = Math.max(0, R.length - 1);
            const t = now();
            // the searches' time only: the tablebase's (its requests and the waits between them) says nothing of this device's pace
            if (searches) {
              timed.sec += Math.max(0, t - timed.last - tbMs) / 1000;
              timed.n += searches;
            }
            timed.last = t;
            // the tablebase's own time per request, where its answers come slower than TB_GAP_MS
            if (tbAsks) {
              timed.tbSec += tbMs / 1000;
              timed.tbN += tbAsks;
            }
            me.eta = {
              sec: secondsFrom(
                game,
                R.length,
                A.blendPace(prior, timed.sec, timed.n),
                timed.tbN ? Math.max(TB_SECONDS, timed.tbSec / timed.tbN) : TB_SECONDS,
              ),
              at: t,
            };
            show();
          },
          onProgress: (d, n) => {
            if (run !== me || d <= d0) return;
            st = { ...st, done: d, total: n, etaSec: Math.round(me.eta.sec) };
            show();
          },
          onTablebaseLost: () => {
            if (run !== me) return;
            st = { ...st, note: TB_LOST };
            show();
          },
        });
        if (run !== me) return;
        end();
        dropPartial();
        resumeAt = 0;
        // with no depth limit every position takes its time limit, which says nothing about this device's pace
        if (S.depth != null && timed.n >= PACE_MIN_POSITIONS) {
          pace = A.paceFactor(S, timed.sec / timed.n);
          writePace(S.name, S.threads, pace);
        }
        const name = window.ChessCore.fileStem(M) + '_analysis.json';
        st = { ...IDLE, note: st.note };
        own = json;
        show();
        commit({ ...getFiles(), analysis: json, analysisName: name, evalSource: null }); // shown, even over PGN evals
      } catch (e) {
        if (run !== me) return;
        end();
        st = {
          ...IDLE,
          note: st.note,
          err: engine.unavailable()
            ? ''
            : `Analysis stopped: ${(e && e.message) || e}. Press the computer button to start analysis again.`,
        };
        show();
      }
    }
    function stop() {
      halt();
      show();
    }

    return {
      update,
      start,
      stop,
      // { state: 'idle' | 'running', done, total, etaSec, err, note, resumeAt, plies, estimateMin }, the same object until
      // one of them changes (null before the first update)
      get: () => view,
      onChange: (f) => {
        subs.add(f);
        return () => void subs.delete(f);
      },
    };
  }

  window.GameRun = { create };
})();
