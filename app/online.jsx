// ---------- Play online ----------
// The page's one connection to a room (OnlineRoom), what it changes on the board, and the panels of an online game. The
// rules are elsewhere: what the list means in OnlineCore, what the page says and does about it in OnlineView, what is
// kept in StoredFiles.

// a room the page isn't in (yet), as OnlineRoom's get() has one
const NO_ROOM = {
  code: null,
  status: 'idle',
  why: null,
  tries: 0,
  asked: false,
  seat: null,
  seatKept: null,
  state: null,
  unsent: [],
  refused: null,
  serverNow: () => Date.now(),
};
// a new secret key for a seat: 32 hex digits
const newSeatKey = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('');
// how long a cancelled invite waits for the server to say so
const CANCEL_WAIT_MS = 2000;
// and a player who gave up joining for the answer to their join, to cancel the game it started
const JOIN_WAIT_MS = 10000;
const NOT_TOLD = 'The game server couldn’t be told that the invite is cancelled, so its link works until it expires.',
  MAY_HAVE_STARTED = 'The game server couldn’t be told that you left, so the game may have started without you.';

// store: StoredFiles; board: the board on show; editing: Edit position covers it; commitBoard: GameApp's; name: the
// player's. Returns
// - r: the room of the invite or of the game on the board (NO_ROOM until it is opened); now(): the server's time
// - playing: { board: the list's, pending: the player's move that the list doesn't have yet (a step), or null, away: the
//   opponent is }, when the game on the board is this room's; else null (joining, or before the list)
// - play(step), act(id: a panel's action)
// - invite: { code, made, err, asks } while the invite dialog has something to show, or null (asks: a link's room, not
//   joined until open(code) without asks); make(setup, name) and retry() ask the server for a room; open(code, { asks }) joins
//   one, leave() lets it go (and cancels the game, if joining it has started one); cancel(then) tells the server that an
//   invite is off, then calls then
// - hasSeat(code): this browser has a seat there; note, clearNote: what a cancelled invite or join left to say
function useOnlineGame({ store, board, editing, commitBoard, name }) {
  const V = window.OnlineView,
    O = window.OnlineCore;
  const latest = React.useRef(null);
  latest.current = { commitBoard, name };
  const changed = React.useRef(null);
  const [seats] = React.useState(() => window.OnlineRoom.seats(window.pageStorage));
  const [room] = React.useState(() =>
    window.OnlineRoom.create({
      url: window.ROOMS_URL || '',
      fetch: (u, o) => window.fetch(u, o),
      makeSocket: (u) => new WebSocket(u),
      now: () => Date.now(),
      after: (ms, fn) => {
        const id = setTimeout(fn, ms);
        return () => clearTimeout(id);
      },
      seats,
      newKey: newSeatKey,
      prove: (pos, side) => deadClient().ask(deadFen(pos), side),
      onChange: () => changed.current(),
    }),
  );
  const [r, setR] = React.useState(room.get);
  const [note, setNote] = React.useState(null);
  // the invite's state, also in a ref: the room's news comes between renders
  const [invite, drawInvite] = React.useState(null);
  const inviteRef = React.useRef(null);
  const setInvite = (x) => {
    inviteRef.current = x;
    drawInvite(x);
  };
  const cancelling = React.useRef(null); // the timer of an invite being cancelled
  const makes = React.useRef(0); // the last make() is the one that counts

  // Every change of the room, its board committed in the same batch as r: a render with one and not the other would jump
  // the piece back and play the move's sound twice. The board is built only when the room's games changed, not on every
  // entry (a connection lost, an offer)
  const seen = React.useRef({});
  changed.current = () => {
    const now = room.get(),
      was = seen.current,
      { state: s, code } = now,
      games = s ? s.games : [];
    setR(now);
    if (code === was.code && games === was.games && now.why === was.why && (!s || s.broken === was.broken)) return;
    seen.current = { code, games, why: now.why, broken: s && s.broken };
    // a room the page has left (for the editor, say) has no more say on its board
    if (now.why === 'left') return;
    const inv = inviteRef.current,
      held = store.get().board,
      id = held && held.game && held.game.id,
      entry = now.status === 'closed' && id ? store.games().find((e) => e.id === id) : null;
    const { board: next, earlier } = V.commits(now, held, {
      invite: inv,
      kept: entry ? window.BoardCore.restore(entry.board) : null,
    });
    earlier.forEach((b, i) => {
      if (code !== was.code || !was.games || games[i] !== was.games[i]) store.keepGame(b);
    });
    if (next) latest.current.commitBoard(V.follow(held, next));
    if (!inv || inv.code !== code) return;
    if (!inv.closing) return void (next && finish());
    if (V.cancelled(now)) finish();
    // the join came first, or only now did this page hear that it had joined
    else if (games.length) room.send('cancel', O.body(s, 'cancel', null, now.seat));
  };
  // the invite has become a game, or is cancelled
  const finish = () => {
    const { then } = inviteRef.current || {};
    clearTimeout(cancelling.current);
    setInvite(null);
    if (then) then();
  };

  // OnlineView.wanted says which room the page is in: only its answer changing opens one or leaves it, so a tab whose seat
  // another tab took stays closed until Play here
  const online = board && board.game && board.game.online,
    hasSeat = (code) => !!seats.get(code);
  const want = V.wanted({
    invite: invite && !invite.asks ? invite.code : null,
    closing: !!invite && !!invite.closing,
    board,
    editing: !!editing,
    hasSeat: !!online && !window.PlayCore.inProgress(board) && hasSeat(online.code),
  });
  React.useEffect(() => {
    if (want) room.open(want, { name: latest.current.name });
    else room.leave();
  }, [room, want]);
  React.useEffect(() => {
    const wake = () => {
      if (document.visibilityState !== 'hidden') room.wake();
    };
    window.addEventListener('online', wake);
    window.addEventListener('pageshow', wake);
    document.addEventListener('visibilitychange', wake);
    return () => {
      window.removeEventListener('online', wake);
      window.removeEventListener('pageshow', wake);
      document.removeEventListener('visibilitychange', wake);
    };
  }, [room]);

  const make = async (setup, as = latest.current.name) => {
    const n = ++makes.current;
    clearTimeout(cancelling.current);
    setNote(null); // it was about another invite
    setInvite({ made: null, code: null, setup });
    const got = window.ROOMS_URL ? await room.make({ name: as, setup }) : { err: 'none' };
    if (n !== makes.current) {
      // cancelled meanwhile
      if (got.code) seats.remove(got.code);
    } else if (got.err) setInvite({ made: null, code: null, setup, err: got.err });
    else setInvite({ made: true, code: got.code });
  };
  // (the room of the last render may be another one, or that of an invite being given up, which has nothing to show)
  const wantedNow = invite && !invite.closing ? invite.code : online && online.code,
    here =
      r.code && r.code === wantedNow ? r : { ...NO_ROOM, code: wantedNow || null, status: want ? 'joining' : 'idle' };
  const retry = () => {
    if (invite && invite.setup) make(invite.setup);
    else room.wake();
  };
  const open = (code, { asks = false } = {}) => {
    makes.current++;
    clearTimeout(cancelling.current);
    setInvite({ code, asks, made: seats.made(code), fresh: !hasSeat(code) });
  };
  const leave = () => {
    makes.current++;
    clearTimeout(cancelling.current);
    const inv = inviteRef.current;
    if (!V.mayHaveJoined(room.get(), inv)) return setInvite(null);
    setInvite({ ...inv, closing: true });
    cancelling.current = setTimeout(() => {
      setNote(MAY_HAVE_STARTED);
      finish();
    }, JOIN_WAIT_MS);
  };
  const cancel = (then) => {
    const inv = inviteRef.current,
      now = room.get();
    if (!inv) return void (then && then());
    const there = !!inv.code && now.code === inv.code && now.status === 'live' && now.seat === 0;
    if (there && room.send('cancel', O.body(now.state, 'cancel', null, 0))) {
      setInvite({ ...inv, closing: true, then });
      cancelling.current = setTimeout(() => {
        setNote(NOT_TOLD);
        finish();
      }, CANCEL_WAIT_MS);
      return;
    }
    leave();
    if (inv.code) setNote(NOT_TOLD);
    if (then) then();
  };

  const say = (kind, x) => {
    const { state, seat } = room.get();
    return !!state && seat != null && room.send(kind, O.body(state, kind, x, seat));
  };
  const ACTIONS = {
    accept: () => say('answer', true),
    decline: () => say('answer', false),
    claimDraw: () => say('claim', 'draw'),
    claimWin: () => say('claim', 'left-win'),
    claimLeft: () => say('claim', 'left-draw'),
    takeback: () => say('offer', 'takeback'),
    draw: () => say('offer', 'draw'),
    rematch: () => say('offer', 'rematch'),
    playAgain: () => say('next'),
    cancel: () => say('cancel'),
    resign: () => say('resign'),
    analyse: () => {
      const { game, ...free } = store.get().board;
      commitBoard(free);
    },
    here: () => want && room.open(want, { name: latest.current.name }),
    retry,
    reload: () => location.reload(),
  };

  const { state, seat, unsent } = here,
    mine = V.isBoards(here, board);
  const playing = React.useMemo(() => {
    if (!mine) return null;
    const p = O.preview(state, seat, unsent);
    return {
      board: O.game(state).board,
      pending: p.unsent ? p.board.steps[p.board.steps.length - 1] : null,
      away: state.away[1 - seat] != null,
    };
  }, [O, mine, state, seat, unsent]);
  return {
    r: here,
    now: here.serverNow,
    playing,
    play: (step) => say('move', step.uci),
    act: (id) => ACTIONS[id](),
    invite: invite && !invite.closing ? invite : null,
    make,
    open,
    leave,
    cancel,
    hasSeat,
    note,
    clearNote: () => setNote(null),
  };
}

// A text of OnlineView's with the opponent's name in it, from `at` on (-1: it isn't), drawn as a name
function NamedText({ text, who, at }) {
  if (!who || at < 0) return text;
  return (
    <React.Fragment>
      {text.slice(0, at)}
      <PlayerBdi name={who} />
      {text.slice(at + who.length)}
    </React.Fragment>
  );
}

// The Game panel of an online game: whose move it is or how it ended, what the players say to each other (an offer, a
// connection lost), and the actions, which OnlineView.panel words and picks. board: the list's; drawn: with the player's
// move on its way (BoardCore.withPending). onMove plays a Castle button's move; idle: the board takes no move now
function OnlineStatus({ board, drawn, online, onMove, idle }) {
  const view = window.OnlineView.panel(online.r, Date.now(), board),
    { who, notice } = view,
    last = board.steps.length - 1;
  // the question waiting on an answer, an action's id: another position or the end drops it, or the action going
  const [ask, setAsk] = React.useState(null);
  const over = !window.PlayCore.inProgress(board),
    asked = view.actions.find((a) => a.ask && a.id === ask),
    gone = !!ask && !asked;
  React.useEffect(() => {
    setAsk(null);
  }, [board.game.id, board.steps.length, over, gone]);
  const button = (a) => (
    <FrameButton
      app
      key={a.id}
      primary={!!a.primary}
      color={a.primary ? C.last : C.dim}
      onClick={() => (a.ask ? setAsk(a.id) : online.act(a.id))}
    >
      {a.label}
    </FrameButton>
  );
  const row = (children) => (
    <div
      style={{
        ...NO_SELECT,
        display: 'flex',
        gap: tx(12),
        marginTop: tx(18),
        flexWrap: 'wrap',
        alignItems: 'center',
      }}
    >
      {children}
    </div>
  );
  const behind = !over && drawn.upto < drawn.steps.length - 1;
  return (
    <React.Fragment>
      <div
        className={over ? 'game-result' : undefined}
        style={{ display: 'flex', flexDirection: 'column', gap: tx(6) }}
      >
        <span
          style={{
            font: `700 ${headline()}px ${MONO}`,
            color: over ? C.ink : C.last,
            overflowWrap: 'anywhere',
          }}
        >
          <NamedText text={view.head} who={who} at={who && view.head === `${who} to move` ? 0 : -1} />
        </span>
        <span
          role={view.warn ? 'alert' : undefined}
          style={{
            font: `600 ${tx(16)}px ${MONO}`,
            letterSpacing: '0.08em',
            textTransform: 'uppercase',
            color: view.warn || view.sub === 'Check' ? C.blunder : over ? C.last : C.dim,
          }}
        >
          {view.sub || '\u00a0'}
        </span>
      </div>
      {!idle && !asked && <CastleButtons pos={last < 0 ? board.start.pos : board.steps[last].pos} onMove={onMove} />}
      {asked
        ? row(
            <React.Fragment>
              <span style={{ font: `600 ${tx(18)}px ${SANS}`, color: C.ink }}>{asked.ask.text}</span>
              <FrameButton
                app
                danger
                onClick={() => {
                  setAsk(null);
                  online.act(asked.id);
                }}
              >
                {asked.ask.yes}
              </FrameButton>
              <FrameButton app color={C.dim} onClick={() => setAsk(null)}>
                {asked.ask.no}
              </FrameButton>
            </React.Fragment>,
          )
        : view.actions.length > 0 && row(view.actions.map(button))}
      {/* under the buttons, which it would otherwise push down: an offer that comes in as one is pressed must not put
          Accept in its place */}
      <div className="online-notice">
        <div
          style={{
            marginTop: notice ? tx(18) : 0,
            font: `600 ${tx(18)}px/1.4 ${SANS}`,
            color: C.ink,
            overflowWrap: 'anywhere',
          }}
        >
          {/* always there, so what appears in it is announced; what ticks stays outside it */}
          <span role="status">{notice && <NamedText text={notice.said} who={who} at={notice.at} />}</span>
          {notice && notice.text.slice(notice.said.length)}
        </div>
        {notice && notice.actions.length > 0 && row(notice.actions.map(button))}
      </div>
      <span role="status">
        {view.note && (
          <span style={{ display: 'block', marginTop: tx(14), font: `500 ${tx(16)}px/1.4 ${SANS}`, color: C.blunder }}>
            {view.note}
          </span>
        )}
      </span>
      {behind && <BehindNote board={drawn} />}
    </React.Fragment>
  );
}

// The Game details panel of an online game: where it started, and how the page plays it
function OnlineInfo({ board }) {
  const G = board.game,
    note = (txt) => (
      <span style={{ display: 'block', marginTop: tx(10), font: `400 ${tx(19)}px/1.4 ${SANS}`, color: C.dim }}>
        {txt}
      </span>
    );
  return (
    <Panel
      box={{ ...L.comment, scroll: !L.comment.flow }}
      a={1}
      part="game-details"
      title="Play online"
      right={G.tc || 'No clock'}
    >
      <div>
        <span
          className="game-info-head"
          style={{ display: 'block', font: `400 ${tx(40)}px/1.14 ${SERIF}`, color: C.ink }}
        >
          {window.PlayCore.fromText(board, { long: true })}
        </span>
        {note(`You play ${sideName(G.online.you)}, and the board stays on your side.`)}
        {note(
          'A draw offer stands until your opponent answers it or moves. A takeback needs their yes: it goes back to before your last move.',
        )}
        {note(
          'A threefold repetition or fifty moves without a capture or pawn move let the side to move claim a draw. Stockfish, the explorer and the tablebase stay off until the game ends.',
        )}
      </div>
    </Panel>
  );
}

// The invite's dialog. view: OnlineView.invite's words and actions, or null for a link's room not joined yet, which asks
// for the player's name (name: the last one given) first: onJoin(name). The maker's shows the link; closing it while the
// invite waits asks (asking; onAsk(true or false)), since it takes the invite with it: onCancel
function InviteDialog({ view, name, onJoin, asking, onAsk, onCancel, onClose, onAct }) {
  const [who, setWho] = React.useState(name),
    field = React.useRef(null);
  const { link, waiting, warn } = view || {};
  const warnRef = useIntoView(warn),
    askRef = useIntoView(asking);
  // the link comes once the dialog is open: ready to be copied, as if it had been there; and again after Keep waiting
  React.useEffect(() => {
    if (link && !asking && field.current) field.current.focus();
  }, [link, asking]);
  // Esc on the question is Keep waiting
  const close = asking ? () => onAsk(false) : waiting ? () => onAsk(true) : onClose;
  const canShare = !!link && !!navigator.share && window.matchMedia('(pointer: coarse)').matches;
  const buttons = asking ? (
    <React.Fragment>
      <button key="keep" type="button" className="twk-btn secondary" autoFocus onClick={() => onAsk(false)}>
        Keep waiting
      </button>
      <button type="button" className="twk-btn danger" onClick={onCancel}>
        Cancel invite
      </button>
    </React.Fragment>
  ) : (
    <React.Fragment>
      <button
        type="button"
        className="twk-btn secondary"
        data-autofocus={view && !link ? '' : undefined}
        onClick={close}
      >
        {waiting ? 'Cancel invite' : view && view.bad ? 'Close' : 'Cancel'}
      </button>
      {!view && (
        <button type="submit" className="twk-btn">
          Join game
        </button>
      )}
      {canShare && (
        // (closing the phone's share sheet without a choice is an error to share())
        <button type="button" className="twk-btn" onClick={() => navigator.share({ url: link }).catch(() => {})}>
          Share link
        </button>
      )}
      {view &&
        view.actions.map((a) => (
          <button
            key={a.id}
            type="button"
            className={a.primary ? 'twk-btn' : 'twk-btn secondary'}
            onClick={() => onAct(a.id)}
          >
            {a.label}
          </button>
        ))}
    </React.Fragment>
  );
  const body = (
    <React.Fragment>
      <DialogBody>
        {view ? (
          <div className={view.bad ? 'dlg-msg' : 'dlg-note'} role={view.bad ? 'alert' : 'status'}>
            {view.text}
          </div>
        ) : (
          <React.Fragment>
            <div className="dlg-note">A friend has invited you to a game of chess. It starts when you join.</div>
            <div className="play-row play-names">
              <NameField label="Your name" none="White or Black" value={who} onChange={setWho} focus />
            </div>
            <div className="dlg-note">Either of you can cancel the game until both have moved.</div>
          </React.Fragment>
        )}
        {link && (
          <div className="xfer-row">
            <input
              ref={field}
              className="xfer-field"
              readOnly
              aria-label="Invite link"
              translate="no"
              value={link}
              onFocus={(e) => e.target.select()}
            />
            <CopyButton label="Copy link" text={() => link} onFail={() => field.current && field.current.focus()} />
          </div>
        )}
        <div ref={warnRef} className="invite-warn dlg-msg" role="status">
          {warn}
        </div>
        {asking && (
          <div ref={askRef} className="invite-ask" role="alert">
            Cancel this invite? The link will stop working.
          </div>
        )}
      </DialogBody>
      <div className="dlg-btns">{buttons}</div>
    </React.Fragment>
  );
  return (
    <DialogBox label="Play online" part="invite" onClose={close}>
      {view ? (
        body
      ) : (
        <form
          className="invite-form"
          onSubmit={(e) => {
            e.preventDefault();
            onJoin(who);
          }}
        >
          {body}
        </form>
      )}
    </DialogBox>
  );
}
