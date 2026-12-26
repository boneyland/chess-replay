// ---------- the endgame tablebase (Settings › Online data) ----------
// Lichess's Syzygy tables for positions of 7 pieces or fewer: the result with best play, its distances and every move
// ranked by result. Shown in the eval bar, in the replay's Analysis panel while it is paused and in the free board's
// Commentary box (in place of the opening explorer), never during a game; the stored analysis is left alone.
const TB = window.LichessCore ? window.LichessCore.create() : null;
const TB_DEBOUNCE_MS = 300; // after the last position change (stepping through moves sends nothing for the ones passed)
// A position whose answer failed (offline, an error, a timeout, a 429 back-off) is asked again while it is on the board:
// when the browser says it is back online, as soon as a back-off ends, else after LI_RETRY_MS, doubling each time up to
// LI_RETRY_MAX_MS. The count it returns goes in the asking effect's deps; key: the position (a new one starts over)
const LI_RETRY_MS = 30000,
  LI_RETRY_MAX_MS = 300000;
function useLichessRetry(client, name, key, failed) {
  const [r, setR] = React.useState({ key, n: 0 });
  const n = r.key === key ? r.n : 0;
  React.useEffect(() => {
    if (!failed || !client) return;
    const bump = () => setR((x) => ({ key, n: (x.key === key ? x.n : 0) + 1 }));
    const left = client.backOffLeft(name);
    const id = setTimeout(bump, left ? left + 100 : Math.min(LI_RETRY_MAX_MS, LI_RETRY_MS * 2 ** n));
    window.addEventListener('online', bump);
    return () => {
      clearTimeout(id);
      window.removeEventListener('online', bump);
    };
  }, [client, name, key, failed, n]);
  return n;
}

// The tablebase's answer for the position on the board, or null when it isn't asked (off, more than 7 pieces):
// { state: 'loading' | 'none' (offline, an error, a back-off) | 'ready', tb, turn }. fen: its full FEN (ChessCore.fenAfter),
// whose fifty-move count the answer takes into account; null asks nothing
function useTablebase(boardFen, on) {
  const LC = window.LichessCore;
  const fen = on && TB && boardFen && LC.pieceCount(boardFen) <= LC.TB_MAX_PIECES ? boardFen : null;
  const [st, setSt] = React.useState({ key: null, tb: null }); // key: the tbKey it answers
  const hit = fen ? TB.tablebaseCached(fen) : undefined,
    tbKey = fen && LC.tbKey(fen);
  const retry = useLichessRetry(TB, 'tablebase', tbKey, !!fen && !hit && st.key === tbKey && st.tb === null);
  React.useEffect(() => {
    if (!fen || hit) return;
    const ctl = new AbortController();
    const id = setTimeout(
      () =>
        TB.tablebase(fen, { signal: ctl.signal }).then((tb) => {
          if (!ctl.signal.aborted) setSt({ key: tbKey, tb });
        }),
      TB_DEBOUNCE_MS,
    );
    return () => {
      clearTimeout(id);
      ctl.abort();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- tbKey stands for fen; a cached answer that lands later needs no new request; retry asks a failed one again
  }, [tbKey, retry]);
  if (!fen) return null;
  const tb = hit || (st.key === tbKey ? st.tb : undefined);
  const turn = fen.split(' ')[1] === 'b' ? 'b' : 'w';
  return tb ? { state: 'ready', tb, turn } : { state: tb === null ? 'none' : 'loading', tb: null, turn };
}

// what the eval bar shows for the answer ({ cp, txt } from White's side, txt tagged "TB"), or null to keep the engine's
const tbBar = (t) => (t && t.state === 'ready' ? window.LichessCore.bar(t.tb, t.turn) : null);

const TB_GROUP = { win: 'Win', draw: 'Draw', loss: 'Loss', unknown: '?' };
const tbColor = (o) => (o === 'win' ? C.best : o === 'loss' ? C.blunder : C.dim);
// a winning or losing move's chip is edged in its colour; a drawing one keeps the plain edge
const tbEdge = (o) => (o === 'win' || o === 'loss' ? { border: `1px solid ${tbColor(o)}` } : {});
// a move's distances for its tooltip, from the mover's side (the API gives them from the opponent's)
const tbDist = (m) =>
  [m.dtz != null && m.dtz !== 0 && `DTZ ${-m.dtz}`, m.dtm != null && m.dtm !== 0 && `DTM ${-m.dtm}`]
    .filter(Boolean)
    .join(' · ');
// a position's distances beside its verdict (['DTZ 12', 'DTM 31']), where a side is winning (a cursed win too: its DTZ
// says how far past the fifty moves the win lies); none for a draw or a game that is over
function tbDistances(tb) {
  const decided =
    !tb.checkmate &&
    (['win', 'loss'].includes(window.LichessCore.outcome(tb.category)) ||
      tb.category === 'cursed-win' ||
      tb.category === 'blessed-loss');
  return decided
    ? [tb.dtz != null && `DTZ ${Math.abs(tb.dtz)}`, tb.dtm ? `DTM ${Math.abs(tb.dtm)}` : null].filter(Boolean)
    : [];
}
// a tablebase move's tooltip and label: what playing it leads to. turn: the side to move
const tbTip = (m, turn) =>
  `Play ${m.san}: ${window.LichessCore.verdict({ category: m.mine, moves: [] }, turn)}${tbDist(m) ? ' · ' + tbDist(m) : ''}`;

// The Commentary box's text on the free board (the opening explorer's, Lichess's and the tablebase's): a heading (cls:
// its class; dim for a state, not an answer) and a small note under it
const commentHead = (cls, txt, dim) => (
  <span
    className={cls}
    style={{ display: 'block', font: `400 ${tx(30)}px/1.14 ${SERIF}`, color: dim ? C.dim : C.ink, textWrap: 'pretty' }}
  >
    {txt}
  </span>
);
const commentNote = (txt) => (
  <span style={{ display: 'block', marginTop: tx(8), font: `500 ${tx(15)}px ${MONO}`, color: C.dim }}>{txt}</span>
);
// Each position's list starts at its top, not where the last one was scrolled to (the panel's box stays the same node).
// Returns the ref for the list's container, a child of the box that scrolls
function useScrollTop(posKey) {
  const top = React.useRef(null);
  React.useLayoutEffect(() => {
    const box = top.current && top.current.parentElement;
    if (box) box.scrollTop = 0;
  }, [posKey]);
  return top;
}

// The Analysis panel's Tablebase block: the verdict and distances, then the moves by result (each group one line that
// scrolls sideways), best first; a move plays it on the board. t: useTablebase's answer
function TablebaseBlock({ t, onPlay }) {
  if (!t) return null;
  const LC = window.LichessCore;
  const head = (txt, color) => (
    <div
      style={{
        ...NO_SELECT,
        display: 'flex',
        alignItems: 'baseline',
        gap: tx(10),
        font: `600 ${tx(15)}px ${MONO}`,
        letterSpacing: '0.08em',
        textTransform: 'uppercase',
      }}
    >
      <span style={{ flex: 'none', color: C.dim }}>Tablebase</span>
      <span style={{ minWidth: 0, color }}>{txt}</span>
    </div>
  );
  // the results always take two rows' height (more scroll, fewer leave room), the same while looking up, so nothing
  // under the block moves from one position to the next
  const ROW = tx(28),
    GAP = tx(6);
  const results = (rows) => (
    <div
      className="tb-rows"
      style={{ display: 'flex', flexDirection: 'column', gap: GAP, height: 2 * ROW + GAP, overflowY: 'auto' }}
    >
      {rows}
    </div>
  );
  if (t.state !== 'ready')
    return (
      <div className="tb-block" style={{ display: 'flex', flexDirection: 'column', gap: GAP }}>
        {head(t.state === 'loading' ? 'Looking up…' : 'Not available', C.dim)}
        {results(null)}
      </div>
    );
  const tb = t.tb,
    white = t.turn === 'w';
  return (
    <div className="tb-block" style={{ display: 'flex', flexDirection: 'column', gap: GAP }}>
      {head([LC.verdict(tb, t.turn), ...tbDistances(tb)].join(' · '), C.ink)}
      {results(
        LC.groups(tb).map((g) => (
          <div
            key={g.outcome}
            style={{ display: 'flex', alignItems: 'center', gap: tx(10), minWidth: 0, flex: 'none', height: ROW }}
          >
            <span
              style={{
                ...NO_SELECT,
                flex: 'none',
                width: tx(52),
                font: `600 ${tx(14)}px ${MONO}`,
                letterSpacing: '0.08em',
                textTransform: 'uppercase',
                color: tbColor(g.outcome),
              }}
            >
              {TB_GROUP[g.outcome]}
            </span>
            <SideScroll style={{ display: 'flex', gap: tx(6), minWidth: 0, flex: 1 }}>
              {g.moves.map((m) => {
                const tip = tbTip(m, t.turn);
                return (
                  <span
                    key={m.uci}
                    className="mv tb-move"
                    role="button"
                    tabIndex={0}
                    title={tip}
                    aria-label={tip}
                    onClick={(e) => {
                      e.stopPropagation();
                      onPlay(m.uci);
                    }}
                    onPointerDown={(e) => e.stopPropagation()}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        e.stopPropagation();
                        onPlay(m.uci);
                      }
                    }}
                    style={moveChip(white, { flex: 'none', cursor: 'pointer', ...tbEdge(g.outcome) })}
                  >
                    {m.san}
                  </span>
                );
              })}
            </SideScroll>
          </div>
        )),
      )}
    </div>
  );
}

// The Commentary box on the free board at 7 pieces or fewer, in place of the opening explorer (as on Lichess): the
// verdict, then every move by result, best first, the moves of a result wrapping in rows (their distances in their
// tooltips); a move plays as a drag would. t: useTablebase's answer
function TablebaseExplorer({ t, posKey, onPlay }) {
  const LC = window.LichessCore;
  const heading = (txt, dim) => commentHead('tb-head', txt, dim),
    note = commentNote;
  const play = (e, uci) => {
    e.preventDefault();
    e.stopPropagation();
    onPlay(uci);
  };
  const top = useScrollTop(posKey);
  let body,
    right = null;
  if (t.state === 'loading') body = heading('Looking up…', true);
  else if (t.state === 'none')
    body = (
      <React.Fragment>
        {heading('Not available', true)}
        {note('Lichess can’t be reached: offline, or busy for a minute.')}
      </React.Fragment>
    );
  else {
    const tb = t.tb,
      white = t.turn === 'w';
    right = tbDistances(tb).join(' · ') || null;
    // a long verdict ("Cursed win for White · drawn by the 50-move rule") is a heading and a note
    const [say, ...why] = LC.verdict(tb, t.turn).split(' · ');
    body = (
      <React.Fragment>
        {heading(say)}
        {why.length > 0 && note(why.join(' · '))}
        {LC.groups(tb).map((g) => (
          <div key={g.outcome} className="tb-group" style={{ marginTop: tx(14) }}>
            <span
              style={{
                ...NO_SELECT,
                display: 'block',
                marginBottom: tx(4),
                font: `600 ${tx(14)}px ${MONO}`,
                letterSpacing: '0.08em',
                textTransform: 'uppercase',
                color: tbColor(g.outcome),
              }}
            >
              {TB_GROUP[g.outcome]}
            </span>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: tx(6) }}>
              {g.moves.map((m) => {
                const tip = tbTip(m, t.turn);
                return (
                  <span
                    key={m.uci}
                    className="mv tb-move"
                    role="button"
                    tabIndex={0}
                    title={tip}
                    aria-label={tip}
                    onClick={(e) => play(e, m.uci)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') play(e, m.uci);
                    }}
                    style={rowChip(white, { cursor: 'pointer', ...tbEdge(g.outcome) })}
                  >
                    {m.san}
                  </span>
                );
              })}
            </div>
          </div>
        ))}
        {!tb.moves.length && note('No moves from here.')}
      </React.Fragment>
    );
  }
  return (
    <Panel
      box={{ ...L.comment, scroll: !L.comment.flow }}
      a={1}
      part="tablebase"
      title="Endgame tablebase"
      right={right}
    >
      <div ref={top}>{body}</div>
    </Panel>
  );
}
