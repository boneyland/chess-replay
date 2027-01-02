// ---------- loader ----------
// Replaces the Claude Design host hooks: files load and save in the browser, and settings open from a page button.
const SAMPLE = {
  pgn: window.SAMPLE_PGN,
  analysis: window.SAMPLE_ANALYSIS,
  sampleNotes: window.SAMPLE_NOTES,
  sample: true,
};
// Files dragged over the window (the PGN overlay; Position from image's drop zone): over(e) on each dragover, off() once the
// files leave the window, are dropped or the drag ends, drop(e) on a drop. No timer: Firefox fires dragover only while the
// pointer moves, so a file held still would time out. Leaving is counted (dragenter up, dragleave down: the next element's
// enter comes before the last one's leave); a mouse move with no dragover just before it means a drag that ended unseen.
// skip(): another listener takes the drag. block(): the page takes no files now (an export, a dialog): the drag is
// still kept from the browser, which would otherwise open the file in place of the page, but shows and loads nothing.
// Returns the cleanup
function watchFileDrag({ over, off, drop, skip = () => false, block = () => false }) {
  const hasFiles = (e) => e.dataTransfer && Array.from(e.dataTransfer.types || []).includes('Files');
  const refuse = (e) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = 'none';
    stop();
  };
  let n = 0,
    on = false,
    last = 0;
  const stop = () => {
    n = 0;
    if (on) {
      on = false;
      off();
    }
  };
  const L = {
    dragenter: (e) => {
      if (!hasFiles(e) || skip()) return;
      if (block()) return refuse(e);
      e.preventDefault();
      n++;
    },
    dragover: (e) => {
      if (!hasFiles(e) || skip()) return;
      if (block()) return refuse(e);
      e.preventDefault();
      n = Math.max(n, 1);
      on = true;
      last = Date.now();
      over(e);
    },
    dragleave: (e) => {
      if (!hasFiles(e) || skip()) return;
      n = Math.max(0, n - 1);
      if (!n) stop();
    },
    drop: (e) => {
      if (!hasFiles(e) || skip()) return;
      if (block()) return refuse(e);
      e.preventDefault();
      stop();
      drop(e);
    },
    dragend: stop,
    mousemove: () => {
      if (on && Date.now() - last > 300) stop();
    },
  };
  for (const k in L) window.addEventListener(k, L[k]);
  return () => {
    for (const k in L) window.removeEventListener(k, L[k]);
  };
}
// a drop's files (some browsers fill only items)
const droppedFiles = (e) => {
  const list = Array.from(e.dataTransfer.files || []);
  return list.length
    ? list
    : Array.from(e.dataTransfer.items || [])
        .filter((it) => it.kind === 'file')
        .map((it) => it.getAsFile())
        .filter(Boolean);
};
// The loaded game or board and what is stored of it (StoredFiles, which holds the rules): files, the game they build (M;
// while a board shows, the last one built), the board, and the calls that change them, each redrawing the page and
// saying what couldn't be stored (setErr). store: the page's StoredFiles; onCommit(keep) runs on each commit; clockRef is
// the stage's { time }, the playhead a loaded game left for a board is kept at
function useStoredFiles({ store, setErr, onCommit, clockRef }) {
  const [{ files, board, M }, setHeld] = React.useState(store.get);
  const boardRef = React.useRef(board);
  boardRef.current = board;
  const at = () => (clockRef.current ? clockRef.current.time : 0);
  const told = (r, keep) => {
    setErr(r.err);
    if (r.shown) {
      setHeld(store.get());
      onCommit(keep);
    }
    return r.shown;
  };
  // true when shown (stored or not), false when it isn't a game. keep: the editor stays open (an analysis finishing in the
  // background isn't the viewer leaving it)
  const commit = (next, keep) => told(store.commit(next, at()), keep);
  const commitBoard = (b, { back = false } = {}) => told(store.commitBoard(b, { back, at: at() }));
  // a step to move `upto` of the board drawn, taken on the one held now
  const stepBoard = (drawn, upto) => {
    const b = window.BoardCore.step(store.get().board, drawn, upto);
    if (b) commitBoard(b);
  };
  // the list without that game, or null when it couldn't be stored
  const removeGame = (id) => {
    const r = store.removeGame(id);
    if (r.err) setErr(r.err);
    return r.games;
  };
  React.useEffect(() => {
    window.addEventListener('pagehide', store.keepLeft);
    return () => window.removeEventListener('pagehide', store.keepLeft);
  }, [store]);
  return { files, board, boardRef, M, commit, commitBoard, stepBoard, removeGame };
}

// Full screen hides the browser's bars, and the phone layouts grow into the space. The item shows only where the browser
// says it works: older iPhone Safari had no element full screen (only <video>), iOS 26.5's has it (seen in the Simulator).
// An installed copy opened full screen (the manifest) has no bars to hide
// the Leave dialog's "Your clock keeps running": a clocked game whose clocks have started (they start with the first move)
const clockRuns = (b) => !!b && !!b.game && !!b.game.clock && window.PlayCore.begun(b);

const fsElement = () => document.fullscreenElement || document.webkitFullscreenElement || null;
const FS_OK =
  !!(document.fullscreenEnabled || document.webkitFullscreenEnabled) &&
  !(() => {
    try {
      return window.matchMedia('(display-mode: fullscreen)').matches;
    } catch (e) {
      return false;
    }
  })();
function useFullscreen() {
  const [on, setOn] = React.useState(() => !!fsElement());
  React.useEffect(() => {
    const sync = () => setOn(!!fsElement());
    document.addEventListener('fullscreenchange', sync);
    document.addEventListener('webkitfullscreenchange', sync);
    return () => {
      document.removeEventListener('fullscreenchange', sync);
      document.removeEventListener('webkitfullscreenchange', sync);
    };
  }, []);
  // called from the tap itself: browsers refuse full screen outside a user gesture (iPad Safari's prefixed call returns no promise)
  const toggle = () => {
    const el = document.documentElement;
    try {
      const r = fsElement()
        ? (document.exitFullscreen || document.webkitExitFullscreen).call(document)
        : (el.requestFullscreen || el.webkitRequestFullscreen).call(el);
      if (r && r.catch) r.catch(() => {});
    } catch (e) {}
  };
  return { ok: FS_OK, on, toggle };
}

// the Share and export button's icon: an arrow up out of an open box (16 × 16, stroked)
const SHARE = 'M8 10V1.8M5 4.6L8 1.6L11 4.6M5.6 7H3v7.4h10V7h-2.6';
// a copy icon: one sheet over another (16 × 16, stroked); TICK once copied
const COPY = 'M6 5.5h7v8.5H6Z M10 3V2H3v8.5h1',
  TICK = 'M3 8.5l3.2 3.2L13 4.8';
// the Settings button's icon: an eight-toothed cog with a hole (16 × 16)
const GEAR =
  'M13.33 6.27L15.24 6.46L15.24 9.54L13.33 9.73L12.99 10.54L14.21 12.03L12.03 14.21L10.54 12.99L9.73 13.33L9.54 15.24L6.46 15.24L6.27 13.33L5.46 12.99L3.97 14.21L1.79 12.03L3.01 10.54L2.67 9.73L0.76 9.54L0.76 6.46L2.67 6.27L3.01 5.46L1.79 3.97L3.97 1.79L5.46 3.01L6.27 2.67L6.46 0.76L9.54 0.76L9.73 2.67L10.54 3.01L12.03 1.79L14.21 3.97L12.99 5.46Z M10.4 8a2.4 2.4 0 1 0 -4.8 0a2.4 2.4 0 1 0 4.8 0Z';
// Whether the browser has a connection (navigator.onLine: false means none; true can still be a network that gets
// nowhere). A change shows a note for a few seconds, and a tag above the frame says Offline for as long as it lasts.
const OFFLINE_NOTE =
  'You’re offline. Replays, Stockfish and exports keep working; Ask Queen and online play need a connection.';
function useOnline() {
  const [online, setOnline] = React.useState(() => navigator.onLine !== false);
  const [note, setNote] = React.useState(() => (navigator.onLine === false ? OFFLINE_NOTE : null));
  React.useEffect(() => {
    const sync = () => {
      const on = navigator.onLine !== false;
      setOnline(on);
      setNote(on ? 'Back online.' : OFFLINE_NOTE);
    };
    window.addEventListener('online', sync);
    window.addEventListener('offline', sync);
    return () => {
      window.removeEventListener('online', sync);
      window.removeEventListener('offline', sync);
    };
  }, []);
  // a page loaded offline doesn't always hear the connection come back (Firefox), so it looks too
  React.useEffect(() => {
    if (online) return;
    const id = setInterval(() => {
      if (navigator.onLine !== false) {
        setOnline(true);
        setNote('Back online.');
      }
    }, 2000);
    return () => clearInterval(id);
  }, [online]);
  React.useEffect(() => {
    if (!note) return;
    const id = setTimeout(() => setNote(null), note === OFFLINE_NOTE ? 8000 : 3000);
    return () => clearTimeout(id);
  }, [note]);
  return { online, note, clearNote: () => setNote(null) };
}

// Auto follows the system setting; Light/Dark override it
function useScheme(pref) {
  const read = () => {
    if (pref === 'Light') return 'light';
    if (pref === 'Dark') return 'dark';
    try {
      return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
    } catch (e) {
      return 'dark';
    }
  };
  const [mode, setMode] = React.useState(read);
  React.useEffect(() => {
    const el = document.documentElement;
    const update = () => {
      const m = read();
      setMode(m);
      if (pref === 'Light' || pref === 'Dark') el.setAttribute('data-scheme', m);
      else el.removeAttribute('data-scheme');
    };
    update();
    let mq = null;
    try {
      mq = window.matchMedia('(prefers-color-scheme: dark)');
      mq.addEventListener('change', update);
    } catch (e) {}
    return () => {
      try {
        if (mq) mq.removeEventListener('change', update);
      } catch (e) {}
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- read depends on pref alone
  }, [pref]);
  return mode;
}

function GameApp() {
  const [t, setTweak] = useTweaks(window.TWEAK_DEFAULTS, window.SettingsStore.carryEngine);
  const scheme = useScheme(t.scheme || 'Auto');
  setPalette(scheme);
  // background music: one player above every view, so switching views or loading a game doesn't restart it
  const music = useMusic(t, setTweak);
  // the stored files are read first: reading them says (note) when a kept game was dropped
  const [store] = React.useState(() =>
    window.StoredFiles.create({ storage: window.pageStorage, now: Date.now, sample: SAMPLE }),
  );
  const [err, setErr] = React.useState(store.note);
  const [drag, setDrag] = React.useState(false);
  const [panel, setPanel] = React.useState(false);
  const [panelTab, setPanelTab] = React.useState('game'); // Settings' open tab, kept while the page is open
  const inputRef = React.useRef(null);
  const probe = React.useRef(null);
  const nav = React.useRef(null);
  const clockRef = React.useRef(null); // the stage's { time }, for the playhead a game is left at
  const { files, board, boardRef, M, commit, commitBoard, stepBoard, removeGame } = useStoredFiles({
    store,
    setErr,
    clockRef,
    onCommit: (keep) => {
      if (!keep) setEditing(null);
    },
  });
  const seekAfter = React.useRef(null); // the playhead a game just brought back opens at
  const fullscreen = useFullscreen();
  const net = useOnline();
  const [queenOpen, setQueenOpen] = React.useState(false);
  const [queenArrow, setQueenArrow] = React.useState(null);
  // the phone layouts (portrait, or a narrow one held sideways) fold the dock's buttons into a menu in the transport bar; it closes on a pick, an outside tap or Esc,
  // and opening it closes Settings or Queen, which would otherwise cover it
  // short: a phone held sideways, whose transport bar sits in the sidebar; its sound toggle moves into the menu
  const [phone, setPhone] = React.useState(false),
    [frameW, setFrameW] = React.useState(1920),
    [short, setShort] = React.useState(false),
    [tiny, setTiny] = React.useState(false);
  const onLayout = React.useCallback((isPhone, w, isShort, isTiny) => {
    setPhone(isPhone);
    setFrameW(w);
    setShort(!!isShort);
    setTiny(!!isTiny);
  }, []);
  const [menu, setMenu] = React.useState(false);
  React.useEffect(() => {
    if (!phone) setMenu(false);
  }, [phone]);
  // the dock's Menu (landscape); on a phone its items sit in the folded menu instead
  const [newMenu, setNewMenu] = React.useState(false);
  // Import game's dialog while it is open: { text, auto }, the paste box's text to open with (kept when it comes back from
  // Edit position or Position from image), auto to fetch it at once (a Lichess link the explorer opens)
  const [importOpen, setImportOpen] = React.useState(false);
  const [resetOpen, setResetOpen] = React.useState(false);
  const focusBack = React.useRef(null); // see the focus's return when a dialog closes
  // Edit position and Position from image: their state and the steps between them (useEditorFlow, edit-board.jsx)
  const {
    editing,
    setEditing,
    vision,
    setVision,
    visionOk,
    openEditor,
    editTo,
    editText,
    editTurn,
    backToCrop,
    visionRead,
    visionClose,
    editDone,
    editCancel,
  } = useEditorFlow({
    boardRef,
    nav,
    commitBoard,
    focusBack,
    closeQueen: () => setQueenOpen(false),
    openImport: (text) => setImportOpen({ text }),
    reopenPlay: (mode, init) => {
      setPlayInit(init);
      setPlayOpen(mode);
    },
    startGame: (mode, choice) => startGame(mode, choice),
  });
  // the room of an online game or an invite (useOnlineGame, online.jsx)
  const online = useOnlineGame({
    store,
    board,
    editing,
    commitBoard,
    name: window.PlayCore.cleanName(t.playName),
  });
  const [fenNote, setFenNote] = React.useState(null); // { what, fen }: a copy that failed, its text to select; { what, err }: a text that couldn't be made

  // the Play dialog's mode while it is open: 'human', 'online' or 'stockfish'
  const [playOpen, setPlayOpen] = React.useState(null);
  // Explore › Chess960 position's dialog
  const [open960, setOpen960] = React.useState(false);
  // My games' list while its dialog is open
  const [gamesOpen, setGamesOpen] = React.useState(null);
  // the Keyboard shortcuts dialog
  const [keysOpen, setKeysOpen] = React.useState(false);
  const [analyseOpen, setAnalyseOpen] = React.useState(false); // the Analyse the game dialog (GameAnalysisDialog)
  const onBoard = !!board;
  React.useEffect(() => {
    if (onBoard) setAnalyseOpen(false);
  }, [onBoard]); // a loaded game's only
  const [shareOpen, setShareOpen] = React.useState(null); // the Share and export dialog: { fen } of the position it opened on
  // leaving a game in progress asks first: { run } is what waits on the answer
  const [leave, setLeave] = React.useState(null); // (stay: run when the answer is to keep playing)
  const newRef = React.useRef(null);
  useDismiss(newMenu, newRef, () => setNewMenu(false));
  React.useEffect(() => {
    if (phone) setNewMenu(false);
  }, [phone]);
  const dockRef = React.useRef(null);
  useDismiss(menu, dockRef, () => setMenu(false));
  // F turns the board round (not in a game, whose board turns by itself)
  useKeydown((e) => {
    if (e.repeat || (e.key || '').toLowerCase() !== 'f' || hasModifier(e) || X.video.busy || (board && board.game))
      return;
    setTweak('flip', !t.flip);
  });
  // a game with moves and no result yet is thrown away only after asking (one with every move taken back is kept in My
  // games already, PlayCore.begun)
  // an online one from its start: the other player is there
  const inGame = !!board && window.PlayCore.inProgress(board),
    playing = inGame && (!!board.game.online || !!window.PlayCore.played(board));
  // (a game left to open the editor was kept then, and isn't asked about again)
  const guard = (run, stay) => {
    if (playing && !editing) setLeave({ run, stay });
    else run();
  };
  const guardRef = React.useRef(guard);
  guardRef.current = guard;
  const hf = useHfAuth();
  const Q = useQueen(M, hf);
  // Ask Queen reads standard chess only: not on a free board, nor in a Chess960 game (its start, never position 518);
  // nor while Edit position covers the game (its arrows would have no board)
  const askable = !board && !editing && !window.ChessCore.is960(M.start.pos);
  // the engine drop-down: Full runs once its download is kept; until then Lite does
  const full = useFullEngine(t.sfEngine === 'Full');
  const sfKind = !SF_SIMD ? 'asm' : t.sfEngine === 'Full' && full.state === 'ready' ? 'full' : 'lite';
  // threads where the page allows them, lite or full
  const threading = useSfThreading();
  // a hash table this device couldn't give memory for: for the rest of this visit sizes from the one that failed up aren't
  // offered (a stored size among them gets the default, what the engine now runs with), and a note says why. The saved
  // setting is left alone: the memory may be there next time
  const [hashCap, setHashCap] = React.useState(Infinity),
    [hashNote, setHashNote] = React.useState('');
  const hashChoices = React.useMemo(() => SF_HASH_CHOICES.filter((mb) => mb < hashCap), [hashCap]);
  const ES = React.useMemo(
    () => window.AnalysisCore.engineSettings(t, sfKind, threading, hashChoices),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- lists the settings engineSettings reads, not every setting in t
    [
      t.sfDepth,
      t.sfTime,
      t.sfOwnDepth,
      t.sfOwnTime,
      t.sfHash,
      t.sfLines,
      t.sfGameLines,
      t.sfThreads,
      t.sfGameHash,
      t.sfGameThreads,
      sfKind,
      threading,
      hashChoices,
    ],
  );
  const hashAsked = React.useRef(ES.game.hash_mb);
  hashAsked.current = Math.max(ES.game.hash_mb, ES.own.hash_mb);
  const onHashFail = React.useCallback((mb, to) => {
    setHashCap((c) => Math.min(c, mb, hashAsked.current));
    setHashNote(`This device couldn’t give Stockfish ${mb} MB for its hash table, so it uses ${to} MB for this visit.`);
  }, []);
  const engine = useEngine(ES.own.hash_mb, ES.own.threads, sfKind, full.broken, onHashFail);
  const queenInVideo = t.queenInVideo !== false;
  const showCommentary = t.commentary !== false;
  const sayFrom = window.ChessCore.sayFrom(t);
  const sources = React.useMemo(() => window.ChessCore.commentarySources(M), [M]);
  // commentary off (or a source off): no comments, intro or conclusion from it, so the video's timing drops their reading time too
  const MV = React.useMemo(() => {
    const G = queenInVideo ? withQueen(M, Q.resultAt) : M;
    const hidden = !showCommentary ? sources.length > 0 : sources.some((k) => !sayFrom[k]);
    const C = !showCommentary
      ? { ...G, intro: '', conclusion: '', plies: G.plies.map((p) => ({ ...p, comment: '' })) }
      : window.ChessCore.withCommentary(G, sayFrom);
    const D =
      showCommentary && sayFrom.queen
        ? C
        : { ...C, plies: C.plies.map((p) => (p.queenText ? { ...p, queenText: '' } : p)) };
    return hidden ? { ...D, commentaryHidden: true } : D;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- Q.resultAt reads Q.cache, listed; sayFrom (a new object every render) is listed by its fields
  }, [M, Q.cache, queenInVideo, showCommentary, sources, sayFrom.pgn, sayFrom.notes, sayFrom.queen]);
  // the replay's key: a new number for each game loaded (another PGN or game in it), not for an analysis, notes or a
  // setting added to the same game, which keep the playhead on its move
  const gameSeq = React.useRef({ pgn: undefined, i: undefined, n: 0 });
  if (gameSeq.current.pgn !== files.pgn || gameSeq.current.i !== files.gameIndex)
    gameSeq.current = { pgn: files.pgn, i: files.gameIndex, n: gameSeq.current.n + 1 };
  const gameKey = gameSeq.current.n;
  const queenSays =
    queenInVideo &&
    M.plies.some((p, i) => {
      const r = Q.resultAt(i + 1);
      return r && r.evalText;
    });
  const TM = React.useMemo(
    () =>
      window.ChessCore.timing(MV, { secondsPerMove: t.secondsPerMove, keyHold: t.keyHold, fastOpening: t.fastOpening }),
    [MV, t.secondsPerMove, t.keyHold, t.fastOpening],
  );
  const fmtLen = window.ChessCore.fmtLen;
  const closePanel = React.useCallback(() => setPanel(false), []);
  const closeQueen = React.useCallback(() => setQueenOpen(false), []);
  // a menu item closes what is open over the board first: both menus, Settings and Queen's panel
  const closeOverlays = () => {
    setNewMenu(false);
    setMenu(false);
    setPanel(false);
    setQueenOpen(false);
  };
  React.useEffect(() => {
    setQueenArrow(null);
  }, [M]);
  // Queen's panel is tied to the game it was opened for (queenLive, read when its late answers land), and a game
  // being replaced stops the call or test still running for the old one
  const gameNow = React.useRef(gameKey);
  gameNow.current = gameKey;
  const queenLive = React.useCallback(() => gameNow.current === gameKey, [gameKey]);
  // Queen's panel closes when another game loads or the board takes the game's place, whichever way (a file, a paste, My
  // games, Back to the loaded game, a game started...), in the render that brings it: the panel never shows the next game
  // with the last one's state. A Queen file loaded with its PGN keeps it open for that game (queenStays, set by loadFiles)
  const queenFor = onBoard ? 'board' : gameKey,
    queenSeen = React.useRef(queenFor),
    queenStays = React.useRef(false);
  if (queenSeen.current !== queenFor) {
    queenSeen.current = queenFor;
    if (queenStays.current) queenStays.current = false;
    else if (queenOpen) setQueenOpen(false);
  }
  const queenStop = React.useRef(null);
  queenStop.current = Q.stop;
  React.useEffect(
    () => () => {
      queenStop.current();
    },
    [gameKey],
  );
  // and its error and note were about the old game (not the note of Queen answers dropped with the new game's PGN)
  const { setErr: setQueenErr, setMsg: setQueenMsg } = Q;
  const queenNoteNext = React.useRef(false); // set by a load whose answers came with the game it switches to
  React.useEffect(() => {
    setQueenErr('');
    if (!queenNoteNext.current) setQueenMsg('');
    queenNoteNext.current = false;
  }, [gameKey, setQueenErr, setQueenMsg]);

  const newBoard = () => {
    closeOverlays();
    guard(() => {
      commitBoard(window.BoardCore.fromFen());
    });
  };
  // Chess960's Random / number choice is remembered as last started, in both Play dialogs and Explore's
  const remember960 = (pick) => {
    setTweak('play960Random', pick.random);
    setTweak('play960No', pick.no);
  };
  const explore960 = () => {
    closeOverlays();
    guard(() => setOpen960(true));
  };
  const open960Board = ({ fen, chess960, pick }) => {
    setOpen960(false);
    remember960(pick);
    commitBoard(window.BoardCore.fromFen(fen, { chess960 }));
  };
  const close960 = React.useCallback(() => setOpen960(false), []);
  const editPosition = () => {
    closeOverlays();
    guard(() => openEditor());
  };
  const importGame = () => {
    closeOverlays();
    guard(() => setImportOpen({ text: '' }));
  };
  // where the clipboard is refused, Share and export closes and the note shows the text to select; where the text
  // couldn't be made (err), the note says so
  const copyFailed = (what) => (text, err) => {
    setShareOpen(null);
    setFenNote(
      err
        ? { what, err: (err.name && err.name !== 'Error' ? err.name + ': ' : '') + (err.message || err) }
        : { what, fen: text },
    );
  };
  // the Play dialog's choices to open with (after the editor's Cancel), else its defaults
  const [playInit, setPlayInit] = React.useState(null);
  // the position on the board when a Play dialog opens, with the moves to it, for its This position
  const [playHere, setPlayHere] = React.useState(null);
  const playIn = (mode) => () => {
    const here = editing ? null : (nav.current && nav.current.line && nav.current.line()) || null;
    closeOverlays();
    guard(() => {
      setPlayInit(null);
      setPlayHere(here);
      setPlayOpen(mode);
    });
  };
  const playHuman = playIn('human'),
    playOnline = playIn('online'),
    playSf = playIn('stockfish');
  // against Stockfish or online the side is remembered as picked, and Random resolved here, for this game. Online, the
  // room's list starts the game once the friend joins: until then a game in progress makes way for a free board
  // This position (here): a game played on after the moves to it, which it keeps. chess960: the Chess960 start's number
  // (pick960 the choice that gave it); a game from the open board's position (Set-up position, This position) keeps that
  // board's Chess960 label, and one from a loaded Chess960 game's moves that game's. names: the dialog's, as typed,
  // remembered as they are kept (an emptied one too)
  const startGame = (mode, { fen, here, chess960, pick960, tc, you, names }) => {
    setTweak('playClock', tc || 'Off');
    const one = mode !== 'human'; // the player has a side
    if (one) setTweak('playSide', you);
    if (pick960) remember960(pick960);
    const side = you === 'random' ? (Math.random() < 0.5 ? 'w' : 'b') : you;
    const { cleanName } = window.PlayCore;
    if (one) setTweak('playName', cleanName(names.you));
    else {
      setTweak('playWhite', cleanName(names.w));
      setTweak('playBlack', cleanName(names.b));
    }
    const startFen = here ? here.fen : fen;
    // (Starting position from a board labelled 518 is a standard game: only here, or a set-up FEN, inherits)
    const label =
      chess960 != null
        ? chess960
        : board
          ? board.fen === startFen && (here || fen !== window.ChessCore.START_FEN)
            ? board.chess960
            : undefined
          : here && M.chess960 != null && M.chess960 !== false
            ? M.chess960
            : undefined;
    const from = here && window.BoardCore.restore({ fen: here.fen, moves: here.moves, chess960: label });
    const start = from || window.BoardCore.fromFen(fen, { chess960: label });
    if (mode === 'online') {
      // (a position from the editor too: kept if the friend never comes)
      if (inGame || editing) commitBoard(start);
      setEditing(null);
      online.make(window.OnlineCore.setupOf(start, tc, side), cleanName(names.you));
      return;
    }
    commitBoard(
      window.PlayCore.start(start, tc, null, {
        ...(mode === 'stockfish' ? { mode, you: side, names: { [side]: names.you } } : { names }),
        keep: !!from,
      }),
    );
  };
  const playStart = (choice) => {
    const mode = playOpen;
    setPlayOpen(null);
    startGame(mode, choice);
  };
  // Set-up position with no position set up: the editor first, keeping the dialog's choices
  const playSetUp = ({ tc, you, names }) => {
    const mode = playOpen;
    setPlayOpen(null);
    openEditor({ mode, tc, you, names });
  };
  // Start from › From image: the picture's dialog, keeping the Play dialog's choices for the editor it opens
  const playFromImage = ({ tc, you, names }) => {
    const mode = playOpen;
    setPlayOpen(null);
    setVision({ play: { mode, tc, you, names }, again: null });
  };
  // The invite's dialog (InviteDialog): what it says, null while a link's room waits for the player's name; and its
  // question before it goes, { then } what goes on after (a link opened over it)
  const { invite } = online,
    inviteView =
      invite && !invite.asks
        ? window.OnlineView.invite(online.r, {
            made: invite.made,
            err: invite.err,
            online: net.online,
            href: location.href,
          })
        : null;
  const [cancelAsk, setCancelAsk] = React.useState(null);
  const inviteOpen = !!invite,
    inviteCode = invite && invite.code;
  React.useEffect(() => {
    if (!inviteOpen) setCancelAsk(null);
  }, [inviteOpen]);
  // the address has the invite's link (#join=CODE) while its dialog is open, so a reload comes back to it. Written by
  // replaceState, which fires no hashchange, and taken away after, so that opening the same link again is a change
  const writeLink = (code) => {
    const at = location.pathname + location.search;
    if (code) history.replaceState(history.state, '', `${at}#join=${code}`);
    else if (window.OnlineView.codeIn(location.hash)) history.replaceState(history.state, '', at);
  };
  const linkWritten = React.useRef(false);
  React.useEffect(() => {
    if (inviteCode || linkWritten.current) writeLink(inviteCode);
    linkWritten.current = !!inviteCode;
  }, [inviteCode]);
  // the room of a link the page was opened with, or that was put in its address, until it is dealt with
  const [linkCode, setLinkCode] = React.useState(() => window.OnlineView.codeIn(location.hash));
  React.useEffect(() => {
    const read = () => setLinkCode(window.OnlineView.codeIn(location.hash));
    window.addEventListener('hashchange', read);
    return () => window.removeEventListener('hashchange', read);
  }, []);
  const closeDialogs = React.useCallback(() => {
    setImportOpen(false);
    setPlayOpen(null);
    setOpen960(false);
    setGamesOpen(null);
    setKeysOpen(false);
    setShareOpen(null);
    setAnalyseOpen(false);
    setResetOpen(false);
    setVision(null);
  }, [setVision]);
  // an online game that starts by itself (a rematch the friend agreed to) isn't left under a dialog opened meanwhile,
  // whose Start game or Import would leave it without a question
  const onlineNow =
    board && board.game && board.game.online && window.PlayCore.inProgress(board) ? board.game.id : null;
  React.useEffect(() => {
    if (onlineNow) closeDialogs();
  }, [onlineNow, closeDialogs]);
  // a link opened: the question about a game left comes first, then a seat this browser has is taken at once, and a new
  // one after the player's name
  const openLink = (code) => {
    const join = () =>
      guardRef.current(
        () => {
          closeOverlays();
          closeDialogs();
          const b = store.get().board;
          if (b && window.PlayCore.inProgress(b) && !editing) commitBoard(window.BoardCore.fromFen());
          online.open(code, { asks: !online.hasSeat(code) });
        },
        () => writeLink(null),
      );
    const step = window.OnlineView.linkStep({
      code,
      invite,
      waiting: !!inviteView && inviteView.waiting,
      board,
      editing: !!editing,
      hasSeat: online.hasSeat(code),
    });
    if (step === 'join') join();
    else if (step === 'cancel first') setCancelAsk({ then: join });
    else if (!invite) writeLink(null);
  };
  const openLinkRef = React.useRef(null);
  openLinkRef.current = openLink;
  const closePlay = React.useCallback(() => setPlayOpen(null), []);
  const myGames = () => {
    closeOverlays();
    setGamesOpen(store.games());
  };
  const closeGames = React.useCallback(() => setGamesOpen(null), []);
  // a game on the board that ends while My games is open (the opponent resigns, a flag falls) is listed as it ended
  const playingId = inGame ? board.game.id : null;
  React.useEffect(() => {
    setGamesOpen((open) => open && store.games());
  }, [playingId, store]);
  const openKeys = () => {
    closeOverlays();
    setKeysOpen(true);
  };
  const closeKeys = React.useCallback(() => setKeysOpen(false), []);
  // the dialog shows the FEN of the position on the board, whichever view it's in, as it was when opened
  const openShare = () => {
    closeOverlays();
    setShareOpen({ fen: (nav.current && nav.current.fen && nav.current.fen()) || '' });
  };
  const closeShare = React.useCallback(() => setShareOpen(null), []);
  // a finished game replays as a loaded game; one in progress goes back on the board, the side to move's clock running
  // from now (the time away isn't charged)
  const replayGame = (e) => {
    setGamesOpen(null);
    guard(() => {
      const b = window.BoardCore.restore(e.board);
      if (!b) return;
      commit({ pgn: window.PlayCore.pgn(b), pgnName: `my-game-${b.game.date}.pgn`, gameIndex: 0 });
    });
  };
  const resumeGame = (e) => {
    setGamesOpen(null);
    guard(() => {
      const b = store.inProgress(e.id);
      // over since it was listed, or deleted in another tab: the list shows it
      if (!b) return setGamesOpen(store.games());
      commitBoard(window.PlayCore.runClock(b, Date.now()));
    });
  };
  const deleteGame = (id) => {
    const next = removeGame(id);
    if (next) setGamesOpen(next);
  };
  // Import game's tiles and paste box (guard asked before the dialog opened): the picker's files close the dialog as they load
  const chooseFiles = () => inputRef.current.click();
  const importImage = (text) => {
    setImportOpen(false);
    setVision({ play: null, again: null, back: text });
  };
  // a pasted PGN is a loaded game, as a picked file; the dialog has checked it is standard chess or Chess960 and builds
  // (ImportCore.pgn, a fetched one too), so closing it first loses nothing. link: the Lichess link it was fetched from
  // (LichessCore.gameLink), which sets Flip as Lichess shows it (from Black's side for /black, else White's), and whose
  // #ply opens the replay paused after that ply
  const pgnLoad = (text, link) => {
    setImportOpen(false);
    if (link) setTweak('flip', link.side === 'b');
    seekPly.current = link && link.ply ? link.ply : null;
    if (!commit({ pgn: text, pgnName: link ? `lichess-${link.id}.pgn` : 'pasted.pgn', gameIndex: 0 }))
      seekPly.current = null;
  };
  // the explorer's games (Open games: Here): Import game on the game's link, fetched at once
  const openLichess = (url) =>
    guard(() => {
      closeOverlays();
      setImportOpen({ text: url, auto: true });
    });
  // a pasted FEN: a legal position on the free board, else Edit position on it, saying what's wrong
  const fenLoad = (setup, text) => {
    setImportOpen(false);
    // a numbered Chess960 start keeps its number (Game info's "Chess960 #n", the PGN tag)
    if (window.EditCore.ok(setup)) {
      commitBoard(
        window.BoardCore.fromFen(window.EditCore.toFen(setup), { chess960: window.EditCore.number960(setup) }),
      );
    } else openEditor(null, { setup, image: null, back: text });
  };
  const closeImport = React.useCallback(() => setImportOpen(false), []);
  // the board's moves as a loaded game (replay, Analyse with Stockfish, PGN and video export); the board is kept with it, to go back to
  const boardAsGame = () => {
    commit({
      pgn: boardPgn(),
      pgnName: 'free-board.pgn',
      gameIndex: 0,
      fromBoard: files.board,
      fromLastGame: files.lastGame || null,
    });
  };
  // the game left for the board comes back as it was, paused where the playhead was (the board is kept to go back to)
  const backToGame = () =>
    guard(() => {
      const l = files.lastGame;
      if (!l) return;
      seekAfter.current = l.at;
      if (!commit({ ...l.files, fromBoard: files.board })) seekAfter.current = null;
    });
  // a Lichess link's #ply: once the replay has its timeline (probe), paused just after that ply, as Queen's moves seek
  const seekPly = React.useRef(null);
  React.useEffect(() => {
    if (seekPly.current == null || files.board) return;
    const ply = seekPly.current;
    seekPly.current = null;
    let tries = 0,
      id;
    const go = () => {
      const { S, CUES } = probe.current || {};
      if (!S || S.N !== MV.plies.length) {
        if (++tries < 60) id = requestAnimationFrame(go);
        return;
      }
      const i = Math.min(ply, S.N) - 1;
      window.dispatchEvent(
        new CustomEvent('chess-video:seek', { detail: { time: window.ChessCore.settledAt(S, CUES, i) } }),
      );
    };
    id = requestAnimationFrame(go);
    return () => cancelAnimationFrame(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- MV.plies.length follows files, which a new game changes in the same render
  }, [files]);
  React.useEffect(() => {
    if (seekAfter.current == null || files.board) return;
    const time = seekAfter.current;
    seekAfter.current = null;
    window.dispatchEvent(new CustomEvent('chess-video:seek', { detail: { time } }));
  }, [files]);
  // a dialog or Settings closed (Esc, Cancel, Set up, Start game) with the focus in it, and the control it opened from
  // is gone (a menu item; ReturnFocus gives the focus back to one that still shows, and says chess-video:focus-lost
  // otherwise): the focus goes to the control focusBack names (a selector) where that shows, else to Menu
  const newBtn = React.useRef(null),
    menuBtn = React.useRef(null),
    fenWasOpen = React.useRef(false),
    focusLost = React.useRef(false),
    dialogOpen =
      !!importOpen ||
      !!playOpen ||
      !!gamesOpen ||
      keysOpen ||
      !!vision ||
      !!shareOpen ||
      analyseOpen ||
      resetOpen ||
      !!open960 ||
      !!leave ||
      !!online.invite ||
      panel;
  React.useEffect(() => {
    const lost = () => (focusLost.current = true);
    window.addEventListener('chess-video:focus-lost', lost);
    return () => window.removeEventListener('chess-video:focus-lost', lost);
  }, []);
  React.useEffect(() => {
    const lost = focusLost.current && (!document.activeElement || document.activeElement === document.body);
    if (!dialogOpen) focusLost.current = false;
    if (fenWasOpen.current && !dialogOpen && lost) {
      const back = focusBack.current && document.querySelector(focusBack.current);
      const b = back || (phone ? menuBtn.current : newBtn.current);
      if (b) b.focus();
    }
    focusBack.current = null;
    fenWasOpen.current = dialogOpen;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- focus goes back only when a dialog closes; phone is read as it is then
  }, [dialogOpen]);
  const loadFiles = async (list) => {
    const batch = {};
    try {
      const big = window.StoredFiles.tooBig(list);
      if (big) {
        setErr(big);
        return;
      }
      for (const f of Array.from(list)) {
        const text = await f.text();
        const kind = window.ChessCore.classifyFile(f.name, text);
        batch[kind] = text;
        batch[kind + 'Name'] = f.name;
      }
    } catch (e) {
      setErr('Could not read that file: ' + ((e && e.message) || e));
      return;
    }
    // the files as they are now, after the reads: an analysis or a load may have been committed meanwhile
    const cur = store.get().files;
    // Queen answers join the cache once the files with them are loaded, so their note counts against the game shown
    let answers = null,
      badAnswers = '';
    if (batch.queen) {
      ({ answers, err: badAnswers } = window.QueenCore.openQueenFile(batch.queen, batch.queenName));
      delete batch.queen;
      delete batch.queenName;
      if (answers) {
        setErr('');
        setQueenOpen(true);
        setPanel(false);
      }
      if (!batch.pgn && !batch.analysis && !batch.notes) {
        if (answers) Q.merge(answers);
        else setErr(badAnswers);
        return;
      }
    }
    const { next, err: why } = window.StoredFiles.merge(batch, cur);
    if (why) {
      if (answers) Q.merge(answers);
      setErr(why);
      return;
    }
    const ok = commit(next);
    // said once the rest of the batch has loaded, unless that has something to say itself
    if (badAnswers) setErr((e) => e || badAnswers);
    if (answers) {
      let game;
      if (ok && batch.pgn)
        try {
          game = window.ChessCore.buildGame(next);
        } catch (e) {}
      Q.merge(answers, game);
      // the note outlives the game change this load makes, and no other: one that keeps the open game makes none
      queenNoteNext.current = !!game && (next.pgn !== cur.pgn || next.gameIndex !== cur.gameIndex);
      queenStays.current = queenNoteNext.current;
    }
  };
  // Drag-and-drop: the overlay shows while files are held over the page (watchFileDrag); Position from image takes
  // the drags while it is open
  const loadRef = React.useRef(loadFiles);
  loadRef.current = loadFiles; // the listeners below are registered once and always load with the current files
  const visionOpen = React.useRef(false),
    importRef = React.useRef(false),
    exportRef = React.useRef(false);
  visionOpen.current = !!vision;
  importRef.current = importOpen;
  React.useEffect(
    () =>
      watchFileDrag({
        skip: () => visionOpen.current,
        // no files during an export (its overlay, failed or not), nor under a dialog but Import game, which asks for them
        block: () => exportRef.current || (!importRef.current && !!document.querySelector('[aria-modal="true"]')),
        over: (e) => {
          e.dataTransfer.dropEffect = 'copy';
          setDrag(true);
        },
        off: () => setDrag(false),
        drop: (e) => {
          const list = droppedFiles(e);
          // over Import game, which asked before it opened, the files load at once
          if (list.length) {
            if (importRef.current) {
              setImportOpen(false);
              loadRef.current(list);
            } else guardRef.current(() => loadRef.current(list));
          } else setErr('The drop arrived without a file. Use “Import game” to pick the files instead.');
        },
      }),
    [],
  );
  React.useEffect(() => {
    if (vision) setDrag(false);
  }, [vision]);

  // txt is a string or a Blob. The Blob URL is kept for a minute: iOS Safari asks "Download …?" before it fetches the
  // file, and a URL revoked meanwhile saved nothing (a minutes-long export lost). FileSaver.js waits 40 s for this
  const saveFile = (name, txt, type) => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([txt], { type }));
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  };
  const fileStem = window.ChessCore.fileStem(M);
  const browserAnalysis = React.useMemo(() => sfIsBrowserAnalysis(files.analysis), [files.analysis]);
  const saveAnalysis = () => {
    const a = typeof files.analysis === 'string' ? files.analysis : JSON.stringify(files.analysis, null, 2);
    saveFile(files.analysisName || fileStem + '_analysis.json', a, 'application/json');
  };
  // the whole annotation whatever the video shows: commentary even when hidden, Queen's answers even when out of the video,
  // and Go deeper's evals in place of the analysis's on the moves it searched
  const annotatedPgn = () => window.ChessCore.annotatedPgn(withQueen(DEEPER.apply(M), Q.resultAt));
  const rawPgn = () => window.ChessCore.annotatedPgn(M, { raw: true });
  // a free board's moves (with a game's result and clocks)
  const boardPgn = () => (board.game ? window.PlayCore.pgn(board) : window.BoardCore.pgn(board));
  const savePgn = () => saveFile(fileStem + '_annotated.pgn', annotatedPgn(), 'application/x-chess-pgn');
  const saveRawPgn = () => saveFile(fileStem + '.pgn', rawPgn(), 'application/x-chess-pgn');
  // the game's notes (a loaded notes file's, or the sample's own) as a notes file; none without notes
  const notes = React.useMemo(() => window.ChessCore.notesText(M), [M]);
  const saveNotes = () => saveFile(fileStem + '_notes.txt', notes, 'text/plain');
  const saveBoardPgn = () =>
    saveFile(board.game ? `my-game-${board.game.date}.pgn` : 'free-board.pgn', boardPgn(), 'application/x-chess-pgn');
  const saveQueen = () => saveFile(fileStem + '_queen.json', JSON.stringify(Q.saved(), null, 1), 'application/json');
  const analysis = useGameAnalysis(
    M,
    files,
    () => store.get().files,
    (next) => commit(next, true),
    engine,
    ES.game,
    t.tablebase !== false,
  );
  // Lichess's opening book per ply, built after the first paint (about 0.25 s the first time)
  // kept with the moves it was built for (bookKey: the start and the moves): in the render after another game loads,
  // before the effect builds its own, the old game's book would name the new game's moves; the same moves rebuilt (an
  // analysis landing) keep theirs, where keying it by M blinked the book's name off for 50 ms (audit 2026-11-27)
  const bookKey = React.useMemo(() => M.start.fen + '|' + M.plies.map((p) => p.uci).join(' '), [M]);
  const [bookOf, setBook] = React.useState(null);
  // no book for the start on show when it is Chess960 (a free board's, else the replay's)
  const noBook = window.ChessCore.is960(board ? board.start.pos : M.start.pos);
  const book = !noBook && bookOf && bookOf.key === bookKey ? bookOf.byPly : null;
  React.useEffect(() => {
    if (noBook) return undefined;
    const id = setTimeout(() => {
      try {
        setBook({
          key: bookKey,
          byPly: window.Openings.book().byPly(
            M.plies.map((p) => p.uci),
            M.start.fen,
          ),
        });
      } catch (e) {}
    }, 50);
    return () => clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- bookKey stands for M's start and moves, all the book is built from: a rebuilt M with the same moves keeps its book
  }, [bookKey, noBook]);
  const soundSet = window.Sfx.SETS.includes(t.soundSet) ? t.soundSet : window.Sfx.SETS[0];
  const soundVolume = Number.isFinite(+t.soundVolume) ? +t.soundVolume : 70;
  // the page's rem is 16 px × this, so the overlays (dock, bars, Settings, menus, dialogs) follow the Text size setting; the panels get it through Stage's text
  React.useLayoutEffect(() => {
    document.documentElement.style.setProperty('--text', String(LayoutCore.textScale(t.textSize)));
  }, [t.textSize]);
  const pieces = usePieceSet(t.pieceSet);
  const pieceSet = window.PieceSets.byId(t.pieceSet);
  const boardTheme = window.BoardThemes.byId(t.boardTheme);
  const boardAdj = window.BoardThemes.adjust({
    brightness: t.boardBrightness,
    contrast: t.boardContrast,
    tint: t.boardTint,
    saturation: t.boardSaturation,
    hue: t.boardHue,
  });
  const X = useExportSettings({
      t,
      setTweak,
      gameKey,
      MV,
      TM,
      frameW,
      stem: fileStem,
      saveFile,
      pieceSet,
      boardTheme,
      boardAdj,
      soundSet,
      soundVolume,
    }),
    video = X.video;
  // (a link waits for an export to end)
  React.useEffect(() => {
    if (!linkCode || video.busy) return;
    setLinkCode(null);
    openLinkRef.current(linkCode);
  }, [linkCode, video.busy]);
  exportRef.current = !!video.state; // file drops wait for the export (watchFileDrag's block)
  // while exporting, the stage shows the game and timing the export started from (useExportSettings' held), not what
  // an analysis or a Queen answer landing meanwhile makes of them, which would shift every later frame
  const shown = (video.busy && X.held.current) || { MV, TM };
  const scenes = JSON.stringify(shown.TM.scenes);
  // Settings' Reset colours to default, while the mouse is on it, shows the board as the reset would leave it (never in an export)
  const [resetPreview, setResetPreview] = React.useState(false);
  const boardLook = useBoardLook(
    boardTheme.id,
    resetPreview && !video.busy ? window.BoardThemes.adjust() : boardAdj,
    video.busy,
  );
  // never while Edit position covers the game: the export draws the stage, which is then the editor
  const exportVideo = () => {
    if (editing) return;
    setShareOpen(null);
    setPanel(false);
    setQueenOpen(false);
    const p = probe.current;
    exportFrom.current = p ? { S: p.S, T: p.T, c: p.c } : null;
    X.run();
  };
  // the export steps the player through every frame and leaves it on the last: once it ends (saved, cancelled or
  // failed), the replay goes back to where the viewer was. The same moment if the timing is the one exported; else (an
  // analysis or a Queen answer landed meanwhile, moving every later move) the same move, settled
  const exportFrom = React.useRef(null);
  React.useEffect(() => {
    const from = exportFrom.current,
      p = probe.current;
    if (video.busy || !from || !p) return;
    exportFrom.current = null;
    const time = p.S === from.S ? from.T : window.ChessCore.settledAt(p.S, p.CUES, Math.min(from.c, p.S.N - 1));
    window.dispatchEvent(new CustomEvent('chess-video:seek', { detail: { time } }));
  }, [video.busy]);
  const askQueen = () => {
    setQueenOpen((q) => !q);
    setPanel(false);
  };
  // the Queen panel opens centred over its button in the transport bar, or over the menu button when the dock is folded
  // into a menu (a phone frame, or a window under 900 px), kept on screen
  const [queenLeft, setQueenLeft] = React.useState(null);
  React.useLayoutEffect(() => {
    if (!queenOpen) {
      setQueenLeft(null);
      return;
    }
    const place = () => {
      const btn = phone ? menuBtn.current : newBtn.current,
        b = btn && btn.getBoundingClientRect();
      if (!b) return;
      const w = Math.min(400, window.innerWidth - 32);
      setQueenLeft(Math.round(Math.max(16, Math.min(b.left + b.width / 2 - w / 2, window.innerWidth - 16 - w))));
    };
    place();
    window.addEventListener('resize', place);
    return () => window.removeEventListener('resize', place);
  }, [queenOpen, phone]);
  // sfOn: the Analysis panel's switch; off, Stockfish searches nothing live (your moves, the free board, Go deeper),
  // while a loaded analysis still shows and the game analysis still runs from its dialog (ask opens it). A running game
  // analysis turns the live searches off too (busy: the panel says why), so the engine never switches between the
  // run's threads and theirs (Stockfish resizes its thread pool and clears its hash table on each change)
  const sfOn = t.sfOn === true,
    running = analysis.state === 'running',
    askAnalysis = () => {
      closeOverlays();
      setAnalyseOpen(true);
    };
  const sf = {
    engine,
    own: ES.own,
    game: ES.game,
    book,
    status: engine.status,
    why: engine.why,
    off: !sfOn || running,
    busy: running,
    run: analysis,
    start: analysis.start,
    stop: analysis.stop,
    ask: askAnalysis,
    estimateMin: analysis.estimateMin,
  };

  // the Analysis panel's engine menu (EngineMenuContext): the Lite/Full choice in its title row, and EngineSettings in the
  // panel while the menu is open
  const hashProp = { choices: hashChoices, note: hashNote, clearNote: () => setHashNote('') };
  const engineBody = (
    <EngineSettings
      t={t}
      setTweak={setTweak}
      full={full}
      ES={ES}
      sfKind={sfKind}
      threading={threading}
      hash={hashProp}
      board={board}
    />
  );
  // picking Full before it is downloaded opens the menu, where its Download button is
  // on/setOn: the switch left of the engine; analyse: the computer button right of it (a loaded game only)
  const engineMenu = {
    name: engineLabel(ES.game.name),
    body: engineBody,
    on: sfOn,
    setOn: (v) => setTweak('sfOn', v),
    analyse: board ? null : askAnalysis,
    // run: the game analysis going on ({ done, total, k }), for the computer button's ring and the panel's progress line
    // runErr: why the last run stopped, shown at the top of the panel (the dialog it started from has closed)
    runErr: !board && analysis.err ? analysis.err : '',
    // runNote: what the run going on or the last one has to say (Lichess's tablebase lost part-way), under runErr
    runNote: !board && analysis.note ? analysis.note : '',
    run:
      !board && analysis.state === 'running'
        ? { done: analysis.done, total: analysis.total, k: analysis.total ? analysis.done / analysis.total : 0 }
        : null,
    pick: full.offered
      ? {
          value: t.sfEngine === 'Full' ? 'Full' : 'Lite',
          options: [
            { value: 'Lite', label: engineLabel(window.AnalysisCore.ENGINE_NAMES.lite) },
            { value: 'Full', label: engineLabel(window.AnalysisCore.ENGINE_NAMES.full) + ' full' },
          ],
          onChange: (v) => {
            setTweak('sfEngine', v);
            return v === 'Full' && full.state === 'absent';
          },
        }
      : null,
  };

  const gameName = (g) => {
    const you = g.online ? g.online.you : g.you;
    return PLAY_MODES[g.online ? 'online' : g.mode] + (you ? ` · you play ${sideName(you)}` : '');
  };
  const gameEnd =
    board && board.game && !inGame
      ? board.game.result
        ? window.PlayCore.resultText(board.game.result)
        : window.PlayCore.endedText(board.game.online.ended)
      : null;
  const boardStatus =
    board && board.game
      ? `${gameName(board.game)} · ${board.game.tc || 'no clock'} · ${window.PlayCore.played(board)} move${window.PlayCore.played(board) === 1 ? '' : 's'}${gameEnd ? ' · ' + gameEnd.score : ''}`
      : board &&
        `Free board · ${window.PlayCore.fromText(board)} · ${board.steps.length} move${board.steps.length === 1 ? '' : 's'}`;
  const status = boardStatus || (
    <>
      <PlayerBdi {...M.white} /> – <PlayerBdi {...M.black} />
      {` · ${M.plies.length} plies` +
        (M.evalSource === 'analysis' ? ' · analysis evals' : M.evalSource === 'pgn' ? ' · PGN evals' : '') +
        (M.hasNotes ? ' · notes' : '') +
        (files.sample ? ' (sample)' : '') +
        ' · ' +
        fmtLen(TM.total)}
    </>
  );

  const fsLabel = fullscreenLabel(fullscreen.on);
  // a phone held sideways with its browser's bars showing (tiny) has Full screen on the transport bar too, by the menu:
  // the bars cost the page a third of its height there (863×286 in Firefox for Android), so the way out of them is one tap
  const fsOnBar = fullscreen.ok && phone && short && tiny;
  const dock = (
    <Dock
      a={{
        importGame,
        newBoard,
        editPosition,
        explore960,
        playHuman,
        playOnline,
        playSf,
        myGames,
        openKeys,
        askQueen,
        openShare,
      }}
      phone={phone}
      short={short}
      shownErr={err}
      status={status}
      askable={askable}
      queenOpen={queenOpen}
      setQueenOpen={setQueenOpen}
      newMenu={newMenu}
      setNewMenu={setNewMenu}
      menu={menu}
      setMenu={setMenu}
      panel={panel}
      setPanel={setPanel}
      refs={{ newRef, newBtn, menuBtn, dockRef }}
      fullscreen={fullscreen}
      sound={!t.mute}
      setSound={(v) => setTweak('mute', !v)}
    />
  );
  return (
    <React.Fragment>
      <EngineMenuContext.Provider value={board && board.game ? null : engineMenu}>
        <CompositionStage
          clock={clockRef}
          fps={X.exportFps}
          nav={nav}
          forceVideo={video.busy}
          text={LayoutCore.textScale(t.textSize)}
          top={
            !net.online ? (
              <span className="net-chip" role="status" title={OFFLINE_NOTE}>
                Offline
              </span>
            ) : (
              online.r.status === 'reconnecting' && (
                <span className="net-chip" role="status" title="The connection to the game server was lost">
                  Reconnecting
                </span>
              )
            )
          }
          menu={
            <React.Fragment>
              {!(phone && short) && <SoundButton on={!t.mute} onChange={(v) => setTweak('mute', !v)} />}
              {fsOnBar && (
                <button
                  type="button"
                  className="pbtn pbtn-fs"
                  aria-label={fsLabel}
                  title={fsLabel}
                  onClick={() => {
                    setMenu(false);
                    fullscreen.toggle();
                  }}
                >
                  <FullscreenIcon on={fullscreen.on} />
                </button>
              )}
              {dock}
            </React.Fragment>
          }
          dockExtra={fsOnBar ? 40 : 0}
          onLayout={onLayout}
          scenes={scenes}
          bg={C.bg}
          still={!!board || !!editing}
        >
          {editing ? (
            <EditBoard
              setup={editing.setup}
              onChange={editTo}
              onDone={editDone}
              onCancel={editCancel}
              fenText={editing.text}
              onFenText={editText}
              fenMsg={editing.msg}
              doneLabel={editing.play ? startLabel(editing.play.mode) : 'Done'}
              orient={t.flip ? 'b' : 'w'}
              nav={nav}
              overlay={panel || newMenu || menu || queenOpen}
              image={editing.image}
              onTurn={editTurn}
              onBackToCrop={backToCrop}
            />
          ) : board ? (
            <FreeBoard
              board={board}
              onChange={commitBoard}
              onStep={stepBoard}
              tw={t}
              setTweak={setTweak}
              onLichess={openLichess}
              sf={sf}
              nav={nav}
              orient={t.flip ? 'b' : 'w'}
              book={book && !board.game ? window.Openings.book() : null}
              online={online}
            />
          ) : (
            <GameVideo
              key={gameKey}
              M={shown.MV}
              tw={video.busy ? { ...t, exporting: true } : t}
              d={shown.TM.d}
              probe={probe}
              queen={queenArrow}
              nav={nav}
              sf={sf}
              orient={t.flip ? 'b' : 'w'}
            />
          )}
        </CompositionStage>
      </EngineMenuContext.Provider>
      <input
        ref={inputRef}
        id="game-files"
        type="file"
        multiple
        accept=".pgn,.txt,.json,application/json,text/plain"
        hidden
        onChange={(e) => {
          if (e.target.files.length) setImportOpen(false);
          loadFiles(e.target.files);
          e.target.value = '';
        }}
      />
      {hf.note && (
        <div className="signin-note" role="status">
          {hf.note}
          <button type="button" className="twk-x" aria-label="Dismiss" onClick={hf.clearNote}>
            ✕
          </button>
        </div>
      )}
      {fenNote && !hf.note && (
        <div className="signin-note net-note copy-note" role="status">
          <span>
            {fenNote.err
              ? `The ${fenNote.what} couldn’t be made, so nothing was copied: ${fenNote.err}`
              : `Copy this ${fenNote.what}`}
            {!fenNote.err && (
              <>
                :{' '}
                <textarea
                  className="copy-note-fen"
                  readOnly
                  rows={2}
                  value={fenNote.fen}
                  aria-label={fenNote.what}
                  onFocus={(e) => e.target.select()}
                />
              </>
            )}
          </span>
          <button type="button" className="twk-x" aria-label="Dismiss" onClick={() => setFenNote(null)}>
            ✕
          </button>
        </div>
      )}
      {net.note && !hf.note && !fenNote && (
        <div className={'signin-note net-note ' + (net.online ? 'net-note-on' : 'net-note-off')} role="status">
          {net.note}
          <button type="button" className="twk-x" aria-label="Dismiss" onClick={net.clearNote}>
            ✕
          </button>
        </div>
      )}
      {online.note && !hf.note && !fenNote && !net.note && (
        <div className="signin-note net-note" role="status">
          {online.note}
          <button type="button" className="twk-x" aria-label="Dismiss" onClick={online.clearNote}>
            ✕
          </button>
        </div>
      )}
      {drag && (
        <div className={importOpen ? 'drop drop-top' : 'drop'}>
          <div className="drop-box">
            Drop a PGN
            <br />
            <span>
              with this page’s analysis or notes files too, if you have them · if dropping doesn’t work here, use Import
              game
            </span>
          </div>
        </div>
      )}
      <ExportOverlay x={video} />
      {importOpen && (
        <ImportDialog
          text={importOpen.text}
          auto={importOpen.auto}
          onChoose={chooseFiles}
          onPgn={pgnLoad}
          onFen={fenLoad}
          onImage={visionOk ? importImage : null}
          onClose={closeImport}
        />
      )}
      {resetOpen && (
        <DialogBox label="Reset all settings" part="reset-settings" onClose={() => setResetOpen(false)}>
          <DialogBody>
            <div className="dlg-note">
              Every setting goes back to its default, and the player names filled in for new games are cleared. Your
              saved games and the downloaded engine are kept.
            </div>
          </DialogBody>
          <div className="dlg-btns">
            <button type="button" className="twk-btn secondary" data-autofocus onClick={() => setResetOpen(false)}>
              Cancel
            </button>
            <button
              type="button"
              className="twk-btn danger"
              onClick={() => {
                setResetOpen(false);
                Object.keys(window.TWEAK_DEFAULTS)
                  .filter((k) => k !== 'sfEngine')
                  .forEach((k) => setTweak(k, window.TWEAK_DEFAULTS[k]));
              }}
            >
              Reset
            </button>
          </div>
        </DialogBox>
      )}
      {playOpen && (
        <PlayDialog
          key={playOpen}
          mode={playOpen}
          setUpFen={board && board.fen !== window.ChessCore.START_FEN ? board.fen : null}
          here={playHere}
          clock={t.playClock}
          side={t.playSide}
          initial={playInit}
          names={{
            w: window.PlayCore.cleanName(t.playWhite),
            b: window.PlayCore.cleanName(t.playBlack),
            you: window.PlayCore.cleanName(t.playName),
          }}
          pick960={pick960Of(t)}
          onStart={playStart}
          onSetUp={playSetUp}
          onFromImage={visionOk ? playFromImage : null}
          onClose={closePlay}
        />
      )}
      {vision && <VisionDialog again={vision.again} onRead={visionRead} onClose={visionClose} />}
      {keysOpen && <ShortcutsDialog onClose={closeKeys} />}
      {shareOpen && (
        <ShareDialog
          fen={shareOpen.fen}
          board={board}
          editing={!!editing}
          x={X}
          setTweak={setTweak}
          onFail={copyFailed}
          onClose={closeShare}
          onExport={exportVideo}
          onReplay={() => {
            setShareOpen(null);
            boardAsGame();
          }}
          pgn={{
            board: boardPgn,
            saveBoard: saveBoardPgn,
            annotated: annotatedPgn,
            saveAnnotated: savePgn,
            raw: rawPgn,
            saveRaw: saveRawPgn,
            saveAnalysis: browserAnalysis ? saveAnalysis : null,
            notes: notes ? () => notes : null,
            saveNotes,
          }}
        />
      )}
      {analyseOpen && !board && (
        <GameAnalysisDialog
          t={t}
          setTweak={setTweak}
          ES={ES}
          sfKind={sfKind}
          threading={threading}
          hash={hashProp}
          analysis={analysis}
          engine={engine}
          files={files}
          M={MV}
          onRemoveAnalysis={() => {
            setAnalyseOpen(false);
            commit({ ...files, analysis: null, analysisName: null, evalSource: null });
          }}
          onClose={() => setAnalyseOpen(false)}
        />
      )}
      {gamesOpen && (
        <MyGamesDialog
          games={gamesOpen}
          current={playingId}
          onReplay={replayGame}
          onResume={resumeGame}
          onDelete={deleteGame}
          onClose={closeGames}
        />
      )}
      {open960 && <Chess960Dialog pick={pick960Of(t)} onOpen={open960Board} onClose={close960} />}
      {online.invite && (
        <InviteDialog
          key={online.invite.asks ? 'join' : 'invite'}
          view={inviteView}
          name={window.PlayCore.cleanName(t.playName)}
          onJoin={(name) => {
            setTweak('playName', window.PlayCore.cleanName(name));
            online.open(online.invite.code);
          }}
          asking={!!cancelAsk && !!inviteView && inviteView.waiting}
          onAsk={(on) => {
            setCancelAsk(on ? {} : null);
            // the link that asked is dropped for the invite's own
            if (!on) writeLink(online.invite.code);
          }}
          onCancel={() => {
            const { then } = cancelAsk;
            setCancelAsk(null);
            online.cancel(then);
          }}
          onClose={online.leave}
          onAct={online.act}
        />
      )}
      {leave && (
        <LeaveDialog
          online={!!board && !!board.game && !!board.game.online}
          clock={clockRuns(board)}
          onStay={() => {
            setLeave(null);
            if (leave.stay) leave.stay();
          }}
          onLeave={() => {
            const run = leave.run;
            setLeave(null);
            store.keepLeft();
            run();
          }}
        />
      )}
      {queenOpen && askable && (
        <QueenPanel
          key={gameKey}
          M={M}
          Q={Q}
          hf={hf}
          probe={probe}
          live={queenLive}
          onClose={closeQueen}
          onOverlay={setQueenArrow}
          onSave={saveQueen}
          left={queenLeft}
        />
      )}
      <TweaksPanel
        open={panel}
        onClose={closePanel}
        tab={panelTab}
        onTab={setPanelTab}
        tabs={[
          {
            id: 'game',
            label: 'Game',
            body: (
              <GameSettings
                M={M}
                files={files}
                board={board}
                status={status}
                err={err}
                commit={commit}
                commentary={
                  !board && (
                    <CommentarySettings
                      t={t}
                      setTweak={setTweak}
                      files={files}
                      sources={sources}
                      queenSays={queenSays}
                    />
                  )
                }
                go={{
                  importGame,
                  boardAsGame,
                  backToGame,
                  backToBoard: () => {
                    const b = window.BoardCore.restore(files.fromBoard);
                    if (b) commitBoard(b, { back: true });
                  },
                  backToSample: () => guard(() => commit(SAMPLE)),
                  reset: () => setResetOpen(true),
                }}
              />
            ),
          },
          {
            id: 'view',
            label: 'View',
            body: (
              <ViewSettings
                t={t}
                setTweak={setTweak}
                board={board}
                TM={TM}
                pieceSet={pieceSet}
                pieces={pieces}
                boardTheme={boardTheme}
                boardAdj={boardAdj}
                boardLook={boardLook}
                resetPreview={resetPreview}
                setResetPreview={setResetPreview}
              />
            ),
          },
          { id: 'online', label: 'Online', body: <OnlineSettings t={t} setTweak={setTweak} sfKind={sfKind} /> },
          {
            id: 'sound',
            label: 'Sound',
            body: (
              <SoundSettings t={t} setTweak={setTweak} soundSet={soundSet} soundVolume={soundVolume} music={music} />
            ),
          },
        ]}
      />
    </React.Fragment>
  );
}

// A render error would leave a blank page, and saved data could bring it back on every visit: offer to clear it
// (the loaded game, Queen's answers and settings; the Hugging Face sign-in and My games stay)
class Recover extends React.Component {
  constructor(props) {
    super(props);
    this.state = { error: null };
  }
  static getDerivedStateFromError(error) {
    return { error };
  }
  render() {
    if (!this.state.error) return this.props.children;
    const reset = () => {
      try {
        window.StoredFiles.keysToClear(Object.keys(localStorage)).forEach((k) => localStorage.removeItem(k));
      } catch (e) {}
      location.reload();
    };
    return (
      <div
        role="alert"
        style={{
          maxWidth: 520,
          margin: '15vh auto',
          padding: '0 16px',
          display: 'flex',
          flexDirection: 'column',
          gap: 14,
          color: 'var(--ink)',
          font: '15px/1.55 var(--sans)',
        }}
      >
        <strong style={{ fontSize: 18 }}>Something on this page broke.</strong>
        <span>
          It may be a file loaded earlier, which the page reloads on every visit. Clearing the saved game, Queen’s
          answers and settings usually fixes it.
        </span>
        <span style={{ font: '13px var(--mono)', color: 'var(--dim)' }}>
          {String((this.state.error && this.state.error.message) || this.state.error)}
        </span>
        <button type="button" className="twk-btn" style={{ alignSelf: 'flex-start' }} onClick={reset}>
          Clear saved data and reload
        </button>
      </div>
    );
  }
}

ReactDOM.createRoot(document.getElementById('root')).render(
  <Recover>
    <GameApp />
  </Recover>,
);
