// ---------- Queen (chess LM on the boneyland/queen-pawn-8 Space, called through its Gradio API) ----------
const QUEEN_STORE = 'chess-video.queen.v1';
const QUEEN_SPACE = 'https://huggingface.co/spaces/boneyland/queen-pawn-8';
// The Space reserves 15 s + 0.03 s per token of ZeroGPU for each call: 1536 tokens reserves 61 s instead of 76 s.
// Typical answers are ~900-1300 tokens; a longer one is cut and the Space falls back to Queen's line or candidates.
const QUEEN_TOKENS = 1536;
// the longest wait for an answer's stream, from the call's first answer to the stream's end (not an idle limit)
const QUEEN_WAIT_MS = 180000;
// the longest wait for the Space to take a call (its first answer, the event id: the queue and the answer come after)
const QUEEN_POST_MS = 30000;

const { queenPayload, queenEval, queenProse, readSse, capQueenCache, queenAnswer, queenFile } = window.QueenCore;

const fmtPawns = (v) => (v == null ? '—' : (v > 0.004 ? '+' : v < -0.004 ? '−' : '') + Math.abs(v).toFixed(2));

function queenError(e) {
  const code = e && e.code;
  if (code === 'tool_error')
    return 'The Queen Space reported an error: ' + String((e && e.message) || '').slice(0, 300);
  if (code === 'server_unavailable')
    return `No answer from the Queen Space${e.secs != null ? ` after ${e.secs} s` : ''}${e.retryable ? ', even after a retry' : ''}. It may be busy, waking up or out of ZeroGPU quota. Try again in a minute.`;
  if (code === 'refused')
    return `The Queen Space refused the request (${e.status}): its interface may have changed, so trying again won’t help. Stockfish still analyses this position.`;
  if (code === 'cancelled') return 'Stopped.';
  if (code === 'direct_auth') return e.message;
  return (e && e.message) || 'Queen could not analyse this position.';
}

const plyLabel = (M, i) => window.ChessCore.moveNo(M.ply0 + i);
const sanOf = (M, i) => M.plies[i].san + (M.plies[i].mark || '');
// Stockfish's choice in the position before ply i, when the game data has it
const engineBest = (M, i) => {
  const P = M.plies[i];
  if (!P) return null;
  return P.best ? P.best.uci : P.cls === 'best' ? P.uci : null;
};
const uciToSan = (M, i, uci) => {
  if (!uci) return null;
  const P = M.plies[i];
  if (P && P.uci === uci) return P.san;
  if (P && P.best && P.best.uci === uci && P.best.line && P.best.line[0]) return P.best.line[0];
  return uci;
};

// ---------- direct connection to the Space ----------
// The page calls the Space's Gradio API itself, signed in with Hugging Face (the visitor's ZeroGPU quota) or anonymously.
const DIRECT_API = 'https://boneyland-queen-pawn-8.hf.space/gradio_api';
// Public OAuth app (no secret) registered at huggingface.co/settings/applications. Sign-in returns to the folder the
// page is served from (https://chess-replay.onrender.com/); each host's URL must be a redirect URL there. A static HF Space
// with `hf_oauth: true` in its README gets its own app, whose ID HF injects as window.huggingface.variables
const HF_OAUTH = {
  clientId:
    ((window.huggingface && window.huggingface.variables) || {}).OAUTH_CLIENT_ID ||
    '5d94cba5-1c7f-49ec-9ea3-5419e82a3af5',
  scope: 'openid profile',
  redirect: window.Pkce.redirect(),
};
// how long a token is taken to last when Hugging Face doesn't say (8 hours)
const HF_TOKEN_SECONDS = 28800;
const AUTH_STORE = 'chess-video.hf-auth.v1',
  PKCE_STORE = 'chess-video.hf-pkce';
// a pull request's preview on Render (chess-replay-pr-64.onrender.com) is a host the OAuth app doesn't list, so Hugging
// Face would refuse its redirect: sign-in is offered on the live site only
const HF_PREVIEW = /-pr-\d+[\w-]*\.onrender\.com$/.test(location.hostname);

async function directCall(moves, token, signal, fen = '') {
  const auth = token ? { Authorization: 'Bearer ' + token } : {};
  // retryable only before the Space gives the event id: after it the call is queued and spends ZeroGPU, so a cut or
  // slow stream is not asked again by itself (a second call would cost as much again); the viewer may ask again
  const unreachable = (queued = false) =>
    signal && signal.aborted
      ? { code: 'cancelled', message: 'Stopped.' }
      : { code: 'server_unavailable', retryable: !queued, message: 'Could not reach the Space.' };
  // the call itself has a time limit of its own (a Space that takes the connection and never answers), and the Stop
  // button's signal stops it too
  const post = new AbortController(),
    postGive = setTimeout(() => post.abort(), QUEEN_POST_MS);
  const stopPost = () => post.abort();
  if (signal) {
    if (signal.aborted) post.abort();
    else signal.addEventListener('abort', stopPost, { once: true });
  }
  // the event id is read under the same limit and Stop: a body that stalls is the call not taken
  let r, eventId;
  try {
    r = await fetch(`${DIRECT_API}/call/analyse_position`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...auth },
      body: JSON.stringify({ data: [fen, moves, QUEEN_TOKENS, 0.6, 20260823] }),
      signal: post.signal,
    });
    if (r.ok)
      try {
        eventId = (await r.json()).event_id;
      } catch (e) {}
  } catch (e) {
    throw unreachable();
  } finally {
    clearTimeout(postGive);
    if (signal) signal.removeEventListener('abort', stopPost);
  }
  if (r.status === 401 || r.status === 403)
    throw { code: 'direct_auth', message: 'The Space refused the sign-in. Sign out and try again.' };
  // another 4xx (a renamed endpoint's 404, a changed interface's 422) won't go away by waiting: said as it is
  if (!r.ok && r.status >= 400 && r.status < 500 && r.status !== 429)
    throw { code: 'refused', status: r.status, message: `The Space answered ${r.status}.` };
  if (!r.ok)
    throw {
      code: 'server_unavailable',
      retryable: r.status >= 500 || r.status === 429,
      message: `The Space answered ${r.status}.`,
    };
  if (!eventId) throw unreachable();
  // the answer's stream stays open until Queen is done (20-33 s, under ZeroGPU's reserved 61 s plus the queue): one
  // that hasn't ended QUEEN_WAIT_MS after the call was taken is given up, as a failure not retried
  const timed = new AbortController(),
    give = setTimeout(() => timed.abort(), QUEEN_WAIT_MS);
  const stop = () => timed.abort();
  if (signal) {
    if (signal.aborted) timed.abort();
    else signal.addEventListener('abort', stop, { once: true });
  }
  let text;
  try {
    const s = await fetch(`${DIRECT_API}/call/analyse_position/${eventId}`, { headers: auth, signal: timed.signal });
    if (!s.ok) throw new Error('status ' + s.status);
    text = await s.text();
  } catch (e) {
    throw unreachable(true);
  } finally {
    clearTimeout(give);
    if (signal) signal.removeEventListener('abort', stop);
  }
  const { result, error } = readSse(text);
  if (result) return { payload: Array.isArray(result) ? result[0] : result };
  // Gradio errors arrive as {error, title}, e.g. "You have exceeded your ZeroGPU runs limit. Authenticate with…"
  const msg = error && typeof error === 'object' ? error.error || error.title || JSON.stringify(error) : error;
  if (msg) throw { code: 'tool_error', message: String(msg) };
  // a stream that ended with neither an answer nor an error was cut short (after the event id: not retried)
  throw { code: 'server_unavailable', retryable: false, message: 'The Space’s answer was cut short.' };
}

function readAuth() {
  try {
    const a = JSON.parse(localStorage.getItem(AUTH_STORE) || 'null');
    return a && a.token && a.expires > Date.now() ? a : null;
  } catch (e) {
    return null;
  }
}

// "Sign in with Hugging Face" (OAuth code flow with PKCE, no secret)
function useHfAuth() {
  const [auth, setAuthState] = React.useState(readAuth);
  // token() reads the sign-in from here, not from its render: a Queen call started before Sign out (a test of marked
  // moves runs for minutes, retries included) must not go on sending the old token, nor stay anonymous after a sign-in
  const authRef = React.useRef(auth);
  const setAuth = (a) => {
    authRef.current = a;
    setAuthState(a);
  };
  const [note, setNote] = React.useState('');
  const enabled = !!HF_OAUTH.clientId && !HF_PREVIEW;
  const O = { store: PKCE_STORE, clientId: HF_OAUTH.clientId, redirect: HF_OAUTH.redirect };
  const start = async () => {
    if (enabled)
      location.href = await window.Pkce.authorizeUrl({
        ...O,
        url: 'https://huggingface.co/oauth/authorize',
        scope: HF_OAUTH.scope,
      });
  };
  const finish = async (q) => {
    const P = window.Pkce,
      got = await P.finish({ ...O, q, url: 'https://huggingface.co/oauth/token' });
    if (!got.token) {
      setNote(got.note);
      return;
    }
    const u = await P.account('https://huggingface.co/oauth/userinfo', got.token);
    const a = {
      token: got.token,
      expires: P.expires(got.expiresIn || HF_TOKEN_SECONDS),
      name: u.preferred_username || u.name || '',
    };
    try {
      localStorage.setItem(AUTH_STORE, JSON.stringify(a));
    } catch (e) {}
    setAuth(a);
    setNote(`Signed in to Hugging Face${a.name ? ' as ' + a.name : ''}.`);
  };
  const signOut = () => {
    try {
      localStorage.removeItem(AUTH_STORE);
    } catch (e) {}
    setAuth(null);
  };
  // the token to send now: a sign-in that expired during the visit is signed out (Hugging Face would refuse it) and the
  // call goes anonymously, saying so
  const token = () => {
    const a = authRef.current;
    if (!a) return null;
    if (a.expires > Date.now()) return a.token;
    signOut();
    setNote('Your Hugging Face sign-in expired: Queen asks without it until you sign in again.');
    return null;
  };
  React.useEffect(() => {
    const onStorage = (e) => {
      if (e.key === AUTH_STORE) setAuth(readAuth());
    };
    window.addEventListener('storage', onStorage);
    const q = new URLSearchParams(location.search);
    if ((q.get('state') || '').startsWith('lichess.')) return () => window.removeEventListener('storage', onStorage); // Lichess's sign-in (explorer.jsx)
    if (q.get('code') && q.get('state')) finish(q);
    else if (q.get('error')) {
      history.replaceState(null, '', location.pathname);
      setNote('Hugging Face sign-in was cancelled.');
    }
    return () => window.removeEventListener('storage', onStorage);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, on load: Hugging Face's sign-in returns in the page's URL
  }, []);
  return { auth, token, enabled, preview: HF_PREVIEW, start, signOut, note, clearNote: () => setNote('') };
}

function readQueenCache() {
  try {
    return window.QueenCore.readQueenCache(JSON.parse(localStorage.getItem(QUEEN_STORE) || '{}'));
  } catch (e) {
    return {};
  }
}
// false when the storage is full (the answers stay for this visit), null with no storage at all
function writeQueenCache(c) {
  try {
    localStorage.setItem(QUEEN_STORE, JSON.stringify(c));
    return true;
  } catch (e) {
    return e && (e.name === 'QuotaExceededError' || e.name === 'NS_ERROR_DOM_QUOTA_REACHED') ? false : null;
  }
}

// at = number of plies played; the position is the one before ply index `at`
function useQueen(M, hf) {
  const [cache, setCache] = React.useState(readQueenCache);
  const cacheRef = React.useRef(cache);
  const [busy, setBusy] = React.useState(null); // {at, label, started}
  const [err, setErr] = React.useState('');
  const [, tick] = React.useState(0);
  const stopRef = React.useRef(false);
  const ctrlRef = React.useRef(null);
  React.useEffect(() => {
    if (!busy) return;
    const id = setInterval(() => tick((x) => x + 1), 1000);
    return () => clearInterval(id);
  }, [busy]);
  const startFen = M.start.fen === window.ChessCore.START_FEN ? '' : M.start.fen; // the Space takes '' for the standard start
  const movesAt = (at) =>
    M.plies
      .slice(0, at)
      .map((p) => p.uci)
      .join(' ');
  const keyAt = (at) => window.QueenCore.queenKey(M.start.fen, movesAt(at));

  const [log, setLog] = React.useState([]);
  const note = (entry) => setLog((l) => [{ ...entry, when: new Date().toLocaleTimeString() }, ...l].slice(0, 30));
  const wait = (ms, signal) =>
    new Promise((res, rej) => {
      const id = setTimeout(res, ms);
      if (signal)
        signal.addEventListener(
          'abort',
          () => {
            clearTimeout(id);
            rej({ code: 'cancelled', message: 'Stopped.' });
          },
          { once: true },
        );
    });

  // the call log and the busy line carry the position's name from when it was asked: another game may be loaded by the
  // time they show (an old game's move past the new one's end threw)
  const analyse = async (at) => {
    const key = keyAt(at),
      label = posLabel(M, at);
    if (cacheRef.current[key]) return cacheRef.current[key];
    const ctrl = new AbortController();
    ctrlRef.current = ctrl;
    try {
      for (let attempt = 1; ; attempt++) {
        const started = Date.now();
        setBusy({ at, label, started, attempt });
        try {
          const res = await directCall(movesAt(at), hf ? hf.token() : null, ctrl.signal, startFen);
          const p = queenPayload(res);
          const str = (v) => (typeof v === 'string' ? v : '');
          const r = queenAnswer(
            {
              best: p.best_move_uci,
              bestSan: p.best_move_san,
              line: p.critical_line_san,
              evalText: p.evaluation,
              evalPawns: queenEval(str(p.evaluation)),
              prose: queenProse(str(p.analysis) || str(p.raw_text)),
              seconds: p.seconds,
              source: p.move_source,
            },
            at,
          );
          note({
            label,
            ok: true,
            secs: Math.round((Date.now() - started) / 1000),
            gpu: p.seconds ? Math.round(p.seconds) : null,
            tokens: p.generated_tokens || null,
          });
          const next = capQueenCache({ ...cacheRef.current, [key]: r });
          cacheRef.current = next;
          if (writeQueenCache(next) === false)
            setErr('The browser’s storage is full: this answer is kept until you leave the page, not after a reload.');
          setCache(next);
          return r;
        } catch (e) {
          const secs = Math.round((Date.now() - started) / 1000);
          note({
            label,
            ok: false,
            code: (e && e.code) || '?',
            secs,
            msg: e && e.message ? String(e.message).slice(0, 200) : '',
          });
          if (e && typeof e === 'object') e.secs = secs;
          // A temporary failure gets one more try after a few seconds
          if (attempt === 1 && e && e.retryable && !ctrl.signal.aborted) {
            const ms = 4000 + Math.random() * 4000;
            setBusy({ at, label, started: Date.now(), attempt, retryAt: Date.now() + ms });
            await wait(ms, ctrl.signal);
            continue;
          }
          throw e;
        }
      }
    } finally {
      setBusy(null);
      ctrlRef.current = null;
    }
  };
  const resultAt = (at) => cache[keyAt(at)] || null;
  const calling = () => !!ctrlRef.current;
  const has = (at) => !!cacheRef.current[keyAt(at)];
  const stop = () => {
    stopRef.current = true;
    if (ctrlRef.current) ctrlRef.current.abort();
  };
  const forget = () => {
    cacheRef.current = {};
    setCache({});
    writeQueenCache({});
  };
  // answers from a saved file join the cache as its newest entries; returns how many are for this game (or for game,
  // the one loaded with them, not yet in M)
  const [msg, setMsg] = React.useState('');
  const merge = (answers, game = M) => {
    const next = capQueenCache({ ...cacheRef.current, ...answers });
    cacheRef.current = next;
    setCache(next);
    const n = Object.keys(
        queenFile(
          answers,
          game.plies.map((p) => p.uci),
          game.start.fen,
        ).answers,
      ).length,
      all = Object.keys(answers).length;
    const kept =
      writeQueenCache(next) === false
        ? ' The browser’s storage is full: they are kept until you leave the page, not after a reload.'
        : '';
    setErr('');
    setMsg(`Loaded ${all} Queen answer${all === 1 ? '' : 's'}${n < all ? `, ${n} for this game` : ''}.` + kept);
    return n;
  };
  const saved = () =>
    queenFile(
      cacheRef.current,
      M.plies.map((p) => p.uci),
      M.start.fen,
    );
  const forGame = Object.keys(
    queenFile(
      cache,
      M.plies.map((p) => p.uci),
      M.start.fen,
    ).answers,
  ).length;
  return {
    cache,
    analyse,
    resultAt,
    has,
    calling,
    busy,
    err,
    setErr,
    msg,
    setMsg,
    stopRef,
    stop,
    forget,
    merge,
    saved,
    forGame,
    log,
    cached: Object.keys(cache).length,
  };
}

// an answer the page can't read is shown as it came, to copy
const queenDiagnose = (e) =>
  [
    'error: ' + ((e && e.code) || '?') + (e && e.message ? ' — ' + String(e.message).slice(0, 300) : ''),
    e && e.raw ? 'answer: ' + String(e.raw).slice(0, 400) : '',
  ]
    .filter(Boolean)
    .join('\n');

const posLabel = (M, at) => (at === 0 ? 'the starting position' : `after ${plyLabel(M, at - 1)}${sanOf(M, at - 1)}`);
const sfAt = (M, at) =>
  M.hasEval && (at > 0 || M.evalStartKnown) ? (at === 0 ? M.evalStart : cpOf(M, at - 1)) / 100 : null;
// Change from the mover's side, negative when the move lost ground (the Analysis panel's "−73 cp" convention)
const moverChange = (before, after, white) =>
  before == null || after == null ? null : (after - before) * (white ? 1 : -1);

function QueenResult({ M, at, r, after, afterState, onScoreAfter }) {
  if (!r) return null;
  const i = at,
    next = M.plies[i],
    white = (M.ply0 + i) % 2 === 0;
  const sf = engineBest(M, i),
    sfSan = uciToSan(M, i, sf);
  const agree = sf && r.best === sf;
  const qBefore = queenEval(r.evalText),
    sfBefore = sfAt(M, at);
  const qAfter = after ? queenEval(after.evalText) : null,
    sfAfter = next ? sfAt(M, at + 1) : null;
  const num = (v) => (v == null ? 'n/a' : fmtPawns(v));
  const afterCell = after ? (
    num(qAfter)
  ) : afterState === 'busy' ? (
    '…'
  ) : afterState === 'none' ? (
    'n/a'
  ) : (
    <button type="button" className="q-mini" onClick={onScoreAfter}>
      {afterState === 'failed' ? 'Retry' : 'Score it'}
    </button>
  );
  return (
    <div className="q-result">
      <div className="q-pos">
        {plyLabel(M, i)} {white ? 'White' : 'Black'} to move
      </div>
      <dl className="q-grid">
        <dt>Queen</dt>
        <dd>
          <b className="q-queen">{r.bestSan || r.best || '—'}</b>
          {sf && <span className={agree ? 'q-tag q-ok' : 'q-tag q-no'}>{agree ? 'matches Stockfish' : 'differs'}</span>}
        </dd>
        {sf && (
          <>
            <dt>Stockfish</dt>
            <dd>{sfSan}</dd>
          </>
        )}
        {next && (
          <>
            <dt>Played</dt>
            <dd style={{ color: next.cls === 'none' || next.cls === 'best' ? undefined : clsColor(next.cls) }}>
              {sanOf(M, i)}
            </dd>
          </>
        )}
        {r.line && (
          <>
            <dt>Line</dt>
            <dd className="q-line">{r.line}</dd>
          </>
        )}
      </dl>
      <div className="q-evalbox">
        <table className="q-evals">
          <thead>
            <tr>
              <th scope="col">
                <span className="q-sr">Position</span>
              </th>
              <th scope="col">Queen</th>
              {M.hasEval && <th scope="col">Stockfish</th>}
            </tr>
          </thead>
          <tbody>
            <tr>
              <th scope="row">Before {plyLabel(M, i)}</th>
              <td className="q-evalv">{num(qBefore)}</td>
              {M.hasEval && <td>{num(sfBefore)}</td>}
            </tr>
            {next && (
              <tr>
                <th scope="row">After {sanOf(M, i)}</th>
                <td className="q-evalv">{afterCell}</td>
                {M.hasEval && <td>{num(sfAfter)}</td>}
              </tr>
            )}
            {next && after && (
              <tr className="q-change">
                <th scope="row">Change for {white ? 'White' : 'Black'}</th>
                <td>{num(moverChange(qBefore, qAfter, white))}</td>
                {M.hasEval && <td>{num(moverChange(sfBefore, sfAfter, white))}</td>}
              </tr>
            )}
          </tbody>
        </table>
        <div className="q-evalnote">
          Pawns from White’s side (+ favours White, − Black). The change is from the mover’s side: negative means the
          move lost ground.
        </div>
        {r.evalText ? (
          <p className="q-evaltext">
            <span>Before:</span> {r.evalText}
          </p>
        ) : (
          <p className="q-evaltext q-dim">Queen gave no evaluation before the move.</p>
        )}
        {after &&
          (after.evalText ? (
            <p className="q-evaltext">
              <span>After {sanOf(M, i)}:</span> {after.evalText}
            </p>
          ) : (
            <p className="q-evaltext q-dim">Queen gave no evaluation after the move.</p>
          ))}
      </div>
      {r.source && r.source !== 'best_move' && (
        <div className="twk-note">
          Queen’s answer was cut short or had no usable best move, so the Space took this move from{' '}
          {r.source === 'critical_line' ? 'its line' : 'its candidates'}.
        </div>
      )}
      {r.prose.length > 0 && (
        <details className="q-why">
          <summary>Queen’s reasoning{r.seconds ? ` · ${Math.round(r.seconds)} s` : ''}</summary>
          {r.prose.map((p, k) => (
            <p key={k}>{p}</p>
          ))}
        </details>
      )}
    </div>
  );
}

// Queen's answers for the video: before = the position before move i, after = the position after it
function withQueen(M, resultAt) {
  let any = false;
  const plies = M.plies.map((p, i) => {
    const before = resultAt(i),
      after = resultAt(i + 1);
    if (!before && !after) return p;
    any = true;
    return { ...p, queen: { before, after }, queenText: after && after.evalText ? after.evalText : '' };
  });
  return any ? { ...M, plies } : M;
}
const fmtQ = (v) => fmtPawns(v);

// live(): whether the game on the page is still the one this panel was opened for. An answer takes 20-33 s, and a
// test many minutes: what was asked for a game since replaced draws no arrow, seeks nothing and reports no error
function QueenPanel({ M, Q, hf, probe, live, onClose, onOverlay: overlay, onSave, left }) {
  const onOverlay = (a) => {
    if (live()) overlay(a);
  };
  const [sel, setSel] = React.useState(null); // at: the position before the selected move
  const [running, setRunning] = React.useState(false);
  const [diag, setDiag] = React.useState('');
  const [failed, setFailed] = React.useState([]); // positions (at) whose last try failed
  // Esc closes the panel, as it does Settings
  useKeydown(
    (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    },
    { fields: true, overlay: true },
  );
  const fail = (e) => {
    Q.setErr(queenError(e));
    setDiag(e && e.code === 'bad_answer' ? queenDiagnose(e) : '');
  };
  const N = M.plies.length;
  const marked = React.useMemo(
    () => M.plies.map((p, i) => i).filter((i) => ['inaccuracy', 'mistake', 'blunder'].includes(M.plies[i].cls)),
    [M],
  );
  // The position after move i can be scored unless the move ended the game
  const canAfter = (i) => i < N && !M.plies[i].checkmate;
  const seek = (t) => window.dispatchEvent(new CustomEvent('chess-video:seek', { detail: { time: t } }));
  // Show the board just after move i is played (its highlight and badge settled, before the next move starts)
  const seekAfter = (i) => {
    const { S, CUES } = probe.current || {};
    if (!S || i >= S.N) return seek(undefined);
    seek(window.ChessCore.settledAt(S, CUES, i));
  };
  const show = (at) => {
    setSel(at);
    const r = Q.resultAt(at);
    onOverlay(r ? { at, best: r.best } : null);
  };
  const markFailed = (at, bad) =>
    setFailed((f) => (bad ? (f.includes(at) ? f : [...f, at]) : f.filter((x) => x !== at)));

  // Score one position; returns the result, or throws after recording the failure
  const score = async (at) => {
    try {
      const r = await Q.analyse(at);
      markFailed(at, false);
      return r;
    } catch (e) {
      markFailed(at, true);
      throw e;
    }
  };
  // The position before move `at`, then the position after it
  const scorePair = async (at) => {
    const r = await score(at);
    onOverlay({ at, best: r.best });
    if (canAfter(at) && !Q.has(at + 1) && !Q.stopRef.current) await score(at + 1);
  };

  // Before anything is asked: false while a call runs (one at a time: a second would take over its Stop), else the last
  // message and Stop are cleared
  const begin = () => {
    if (Q.calling()) return false;
    Q.setErr('');
    setDiag('');
    Q.stopRef.current = false;
    return true;
  };

  // The move on the board: the position before it, then the one after it (the board); before move 1, the start
  const askHere = async () => {
    const pr = probe.current;
    if (!pr || !begin()) return;
    seek(undefined); // pause where it is
    const at = Math.max(0, pr.c);
    setSel(at);
    try {
      if (pr.c < 0) onOverlay({ at, best: (await score(at)).best });
      else await scorePair(at);
    } catch (e) {
      if (live()) fail(e);
    }
  };
  const scoreAfter = async (at) => {
    if (!begin()) return;
    try {
      await score(at + 1);
    } catch (e) {
      if (live()) fail(e);
    }
  };
  const runTest = async () => {
    if (!begin()) return;
    setRunning(true);
    let failsInRow = 0;
    for (const i of marked) {
      if (Q.stopRef.current || !live()) break;
      const todo = [i, canAfter(i) ? i + 1 : null].filter((at) => at != null && !Q.has(at));
      if (!todo.length) continue;
      setSel(i);
      seekAfter(i);
      let stop = false;
      for (const at of todo) {
        if (Q.stopRef.current) break;
        try {
          const r = await score(at);
          if (at === i) onOverlay({ at: i, best: r.best });
          failsInRow = 0;
        } catch (e) {
          if (!live()) {
            stop = true;
            break;
          }
          const transient = e && e.code === 'server_unavailable';
          if (!transient || ++failsInRow >= 2) {
            fail(e);
            stop = true;
            break;
          }
        }
      }
      if (stop) break;
    }
    setRunning(false);
  };

  const rows = marked.map((i) => ({
    i,
    r: Q.resultAt(i),
    after: canAfter(i) ? Q.resultAt(i + 1) : null,
    sf: engineBest(M, i),
  }));
  const done = rows.filter((x) => x.r);
  const matchSf = done.filter((x) => x.sf && x.r.best === x.sf).length;
  const repeated = done.filter((x) => x.r.best === M.plies[x.i].uci).length;
  const missing = rows.reduce((n, x) => n + (x.r ? 0 : 1) + (canAfter(x.i) && !x.after ? 1 : 0), 0);
  const total = rows.reduce((n, x) => n + 1 + (canAfter(x.i) ? 1 : 0), 0);
  const selR = sel != null ? Q.resultAt(sel) : null;
  const selNext = sel != null && sel < N;
  const selAfter = selNext && canAfter(sel) ? Q.resultAt(sel + 1) : null;
  const selAfterState = selNext
    ? window.QueenCore.afterState({
        at: sel + 1,
        can: canAfter(sel),
        done: !!selAfter,
        calling: !!Q.busy,
        running,
        failed,
      })
    : null;
  const busySecs = Q.busy ? Math.round((Date.now() - Q.busy.started) / 1000) : 0;
  const rowCell = (at, r, sf) =>
    r ? (
      <span className={sf && r.best === sf ? 'q-ok' : 'q-no'}>{r.bestSan || r.best}</span>
    ) : Q.busy && Q.busy.at === at ? (
      '…'
    ) : failed.includes(at) ? (
      <span className="q-fail">failed</span>
    ) : (
      <span className="q-dim">—</span>
    );
  const pick = (i) => {
    seekAfter(i);
    show(i);
  };

  return (
    <aside className="twk-panel q-panel part-ask-queen" aria-label="Queen" style={left == null ? undefined : { left }}>
      <div className="twk-hd">
        <span className="q-hd">
          <b>Queen</b>
          <span className="q-exp">Experimental</span>
        </span>
        <button type="button" className="twk-x" aria-label="Close Queen" onClick={onClose}>
          ✕
        </button>
      </div>
      <div className="twk-body">
        <div className="twk-note">
          A chess language model on the{' '}
          <a href={QUEEN_SPACE} target="_blank" rel="noopener">
            boneyland/queen-pawn-8 Space
          </a>
          . It is not an engine: its evaluations are estimates and it can get tactics wrong. Each new position uses
          about {window.QueenCore.SECONDS.join('–')} s of your daily Hugging Face ZeroGPU quota (5 min free, 40 min
          PRO); positions it has already answered are free.
        </div>
        <div className="q-via-box">
          <div className="twk-note q-via">
            {hf.auth ? (
              <>
                Signed in
                {hf.auth.name ? (
                  <>
                    {' '}
                    as <b className="q-strong">{hf.auth.name}</b>
                  </>
                ) : null}
                : calls use your ZeroGPU quota.
              </>
            ) : (
              <>
                Not signed in: calls use Hugging Face’s anonymous allowance (about 2 min of GPU a day, shared across
                your network).
              </>
            )}
          </div>
          {hf.enabled &&
            (hf.auth ? (
              <TweakButton secondary label="Sign out of Hugging Face" onClick={hf.signOut} />
            ) : (
              <TweakButton label="Sign in with Hugging Face" onClick={hf.start} />
            ))}
          {hf.preview && !hf.auth && (
            <div className="twk-note">
              Sign-in works on the{' '}
              <a href="https://chess-replay.onrender.com/" target="_blank" rel="noopener">
                live site
              </a>
              , not on a pull request’s preview.
            </div>
          )}
        </div>
        <TweakButton disabled={!!Q.busy || running} label="Analyse the position on the board" onClick={askHere} />
        {Q.busy && (
          <div className="q-busy">
            <span className="q-dot" aria-hidden="true" />
            {Q.busy.retryAt
              ? `No answer for the position ${Q.busy.label}; retrying in ${Math.max(0, Math.ceil((Q.busy.retryAt - Date.now()) / 1000))} s`
              : `Queen is thinking about the position ${Q.busy.label} … ${busySecs} s${Q.busy.attempt > 1 ? ' (retry)' : ''}`}
            <button type="button" className="q-stop" onClick={Q.stop}>
              Stop
            </button>
          </div>
        )}
        {Q.err && (
          <div className="twk-note twk-err" role="alert">
            {Q.err}
          </div>
        )}
        {Q.msg && !Q.err && (
          <div className="twk-note" role="status">
            {Q.msg}
          </div>
        )}
        {diag && (
          <div className="q-diag">
            <div className="twk-note">The answer as it came:</div>
            <pre>{diag}</pre>
            <TweakButton
              secondary
              label="Copy details"
              onClick={(ev) => {
                const pre = ev.currentTarget.previousSibling;
                const sel = () => {
                  const r = document.createRange();
                  r.selectNodeContents(pre);
                  const s = window.getSelection();
                  s.removeAllRanges();
                  s.addRange(r);
                };
                try {
                  navigator.clipboard.writeText(diag).catch(sel);
                } catch (e) {
                  sel();
                }
              }}
            />
          </div>
        )}
        {selR && (
          <QueenResult
            M={M}
            at={sel}
            r={selR}
            after={selAfter}
            afterState={selAfterState}
            onScoreAfter={() => scoreAfter(sel)}
          />
        )}

        <div className="twk-sect q-sect">Marked moves</div>
        {marked.length === 0 ? (
          <div className="twk-note">This game has no inaccuracies or worse, so there’s nothing to test.</div>
        ) : (
          <React.Fragment>
            <div className="twk-note">
              {done.length ? (
                <>
                  Queen found Stockfish’s move in{' '}
                  <b className="q-strong">
                    {matchSf} of {done.length}
                  </b>{' '}
                  positions{repeated ? <>, and chose the move actually played (the mistake) in {repeated}</> : null}.
                </>
              ) : (
                `For each move rated a mistake, Queen picks its own move beforehand and scores the positions before and after, to compare with Stockfish.`
              )}
            </div>
            {missing > 0 &&
              (running ? (
                <TweakButton
                  secondary
                  label="Stop after this position"
                  onClick={() => {
                    Q.stopRef.current = true;
                  }}
                />
              ) : (
                <TweakButton
                  disabled={!!Q.busy}
                  label={`Test Queen on ${missing === total ? `the ${rows.length} marked moves` : 'the rest'} (${missing} position${missing > 1 ? 's' : ''}, ~${window.QueenCore.testMinutes(missing)} min)`}
                  onClick={runTest}
                />
              ))}
            <table className="q-table">
              <thead>
                <tr>
                  <th>Move</th>
                  <th>Played</th>
                  <th>Stockfish</th>
                  <th>Queen</th>
                </tr>
              </thead>
              <tbody>
                {rows.map(({ i, r, sf }) => (
                  <tr
                    key={i}
                    className={sel === i ? 'q-sel' : ''}
                    tabIndex={0}
                    onClick={() => pick(i)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') pick(i);
                    }}
                  >
                    <td className="q-dim">{plyLabel(M, i)}</td>
                    <td style={{ color: clsColor(M.plies[i].cls) }}>{sanOf(M, i)}</td>
                    <td>{sf ? uciToSan(M, i, sf) : '—'}</td>
                    <td>{rowCell(i, r, sf)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </React.Fragment>
        )}
        {Q.log.length > 0 && (
          <details className="q-why q-log">
            <summary>
              Call log ({Q.log.filter((x) => x.ok).length} answered, {Q.log.filter((x) => !x.ok).length} failed)
            </summary>
            <pre>
              {Q.log
                .map(
                  (x) =>
                    `${x.when}  ${x.label}  ${x.ok ? `ok in ${x.secs} s${x.gpu != null ? ` (GPU ${x.gpu} s, ${x.tokens} tokens)` : ''}` : `${x.code} after ${x.secs} s${x.msg ? ': ' + x.msg : ''}`}`,
                )
                .join('\n')}
            </pre>
          </details>
        )}
        {onSave && Q.forGame > 0 && (
          <TweakButton secondary label={`Save Queen answers (${Q.forGame})`} onClick={onSave} />
        )}
        {onSave && Q.forGame > 0 && (
          <div className="twk-note">
            Saves this game’s answers as a file. Load it like a game file to skip asking Queen again.
          </div>
        )}
        {Q.cached > 0 && !Q.busy && !running && (
          <TweakButton
            secondary
            label="Forget saved Queen answers"
            onClick={() => {
              Q.forget();
              setSel(null);
              onOverlay(null);
              setFailed([]);
            }}
          />
        )}
      </div>
    </aside>
  );
}
