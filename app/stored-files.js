// The loaded game or free board, as the page shows it and as the browser keeps it, and the games left for later (My
// games, GamesCore). StoredFiles.create reads what the last visit kept; after that every change goes through it. It
// knows no React and shows nothing: what couldn't be kept comes back as err, for the page to say.
// The files are { pgn, pgnName, gameIndex, analysis, analysisName, notes, notesName, evalSource, … } for a game, plus
// fromBoard (the board its moves came from, or was left for it) and fromLastGame (that board's lastGame); a free board
// is { board: BoardCore.save(…), lastGame } in the game's place
(function () {
  const FILES = 'chess-video.files.v1',
    GAMES = 'chess-video.games.v1',
    // a stored list that can't be read is set aside here, once, before the next write replaces it
    GAMES_UNREADABLE = 'chess-video.games.v1.unreadable',
    // what Clear saved data leaves: My games and the two sign-ins (AUTH_STORE in queen.jsx, LI_AUTH_STORE in explorer.jsx)
    KEPT = [GAMES, GAMES_UNREADABLE, 'chess-video.hf-auth.v1', 'chess-video.lichess-auth.v1'];
  // a picked or dropped file is read whole into the page, so a huge one (a dropped video, a PGN database) is refused first
  const MAX_FILE_BYTES = 50e6;
  const BEHIND = 'Back to the loaded game works only until you reload: the browser’s storage is full.';
  const build = (files) => window.ChessCore.buildGame(files);

  // storage: localStorage's getItem, setItem and removeItem, any of which may throw; now(): a time in ms; sample: the
  // sample game's files, shown when nothing is kept
  function create({ storage, now, sample }) {
    let note = '';

    // A stored game that no longer reads (one kept before the reader got stricter) is dropped, and note says so, rather
    // than the error showing on every visit; a free board's lastGame that no longer reads is let go the same way, and so
    // is a board that no longer restores
    const unread = (files) => {
      try {
        build(files);
        return '';
      } catch (e) {
        return e.message || String(e);
      }
    };
    const drop = () => {
      try {
        storage.removeItem(FILES);
      } catch (e) {}
    };
    const cant = (what, why) => `${what} can’t be read any more (${why.replace(/\.$/, '')})`;
    function read() {
      try {
        const s = JSON.parse(storage.getItem(FILES) || 'null');
        if (s && s.board) {
          if (!window.BoardCore.restore(s.board)) {
            const why = window.BoardCore.refused(s.board) || 'its moves don’t read';
            drop();
            note = `${cant('The board kept from your last visit', why)}, so the sample game is shown.`;
            return sample;
          }
          const lost = s.lastGame && s.lastGame.files ? unread(s.lastGame.files) : '',
            last = s.lastGame && s.lastGame.files && !lost ? s.lastGame : undefined;
          if (lost) note = `${cant('The loaded game kept behind the board', lost)}, so there’s no going back to it.`;
          if (s.lastGame && !last)
            try {
              storage.setItem(FILES, JSON.stringify({ ...s, lastGame: last }));
            } catch (e) {}
          return { board: s.board, lastGame: last };
        }
        if (s && (s.pgn || s.analysis)) {
          const why = unread(s);
          if (!why) return s;
          drop();
          note = `${cant('The game kept from your last visit', why)}, so the sample game is shown.`;
        }
      } catch (e) {}
      return sample;
    }

    // { files, board, M }, replaced whole by each change. board: the board restored from files.board (on a reload, a
    // game's running clock charged for the time away), null while a game shows. M: the game the files build; while a
    // board shows, the last one built (the sample on a fresh page), for the parts of the page that want one
    const first = read();
    let held = first.board
      ? { files: first, board: window.BoardCore.restore(first.board, now()), M: build(sample) }
      : { files: first, board: null, M: build(first) };

    // The sample as it comes: neither stored nor kept behind a board. With its analysis replaced (a run, Remove analysis)
    // or its PGN's own evals shown it is kept as any game is
    const plainSample = (files) => files.sample && !files.evalSource && files.analysis === sample.analysis;

    // Files shown and stored: { shown, err }. shown is false when they aren't a game (err says why, and nothing
    // changes). Shown but not stored, err says so, and nothing is stored in their place, so a reload doesn't bring back
    // what was there before. board: the restored board, when the caller has it.
    // The loaded game left for a board is kept in the board's place (lastGame: { files, at }, at its playhead) for Back
    // to the loaded game; the board's own commits carry it, loading or replacing a game drops it. Where the two don't fit
    // in storage together the board is stored alone, and err says the game is kept only until a reload
    function put(next, at, board) {
      let M = held.M;
      if (!next.board)
        try {
          M = build(next);
        } catch (e) {
          return { shown: false, err: e.message };
        }
      const cur = held.files;
      let withLast = next;
      if (next.board && !next.lastGame) {
        const { lastGame, fromBoard, fromLastGame, ...game } = cur;
        const last = cur.board
          ? lastGame
          : 'fromLastGame' in cur
            ? fromLastGame
            : plainSample(cur)
              ? null
              : { files: game, at: at || 0 };
        if (last) withLast = { ...next, lastGame: last };
      }
      held = { files: withLast, board, M };
      try {
        if (plainSample(next)) storage.removeItem(FILES);
        else
          try {
            storage.setItem(FILES, JSON.stringify(withLast));
          } catch (e) {
            if (!withLast.lastGame) throw e;
            storage.setItem(FILES, JSON.stringify({ ...withLast, lastGame: undefined }));
            return { shown: true, err: BEHIND };
          }
      } catch (e) {
        try {
          storage.removeItem(FILES);
        } catch (e2) {}
        return {
          shown: true,
          err: next.board
            ? 'The board couldn’t be remembered after reload: the browser’s storage is full.'
            : 'Loaded, but the files are too large to remember after reload.',
        };
      }
      return { shown: true, err: '' };
    }
    // at: the playhead (s) a loaded game is left at
    const commit = (next, at) =>
      put(
        next,
        at,
        !next.board ? null : next.board === held.files.board ? held.board : window.BoardCore.restore(next.board, now()),
      );

    const games = () => {
      try {
        return window.GamesCore.read(storage.getItem(GAMES));
      } catch (e) {
        return [];
      }
    };
    // The board of a game in progress in My games, as it is there now (a list shown may be older, and the game over since);
    // null when it isn't there or is over
    function inProgress(id) {
      const e = games().find((x) => x.id === id),
        b = e && window.BoardCore.restore(e.board);
      return b && window.PlayCore.inProgress(b) ? b : null;
    }
    // My games changed by fn, read afresh so games kept by another tab stay: the new list, or null when it couldn't be
    // stored. Nothing is written when fn gives the list back as it was
    function changeGames(fn) {
      try {
        const raw = storage.getItem(GAMES),
          list = games(),
          next = fn(list);
        if (next === list) return list;
        if (!window.GamesCore.readable(raw) && storage.getItem(GAMES_UNREADABLE) == null)
          storage.setItem(GAMES_UNREADABLE, raw);
        storage.setItem(GAMES, JSON.stringify(next));
        return next;
      } catch (e) {
        return null;
      }
    }

    const isOver = (b) => !!b.game.online && !window.PlayCore.inProgress(b);
    // An online game that this page only knows can't be rejoined. My games may know more, from another tab: it was
    // cancelled (or deleted), and has no entry now, or how it ended, and that stays
    const gone = (b) => !!b.game.online && b.game.online.ended === 'gone';
    const finished = (list, b) =>
      gone(b) &&
      list.some(({ id, board: { game: g } }) => id === b.game.id && (g.result || (g.online && g.online.ended)));
    // An online game's entry in My games brought up to date, if it is still there (an earlier game of the room, whose
    // result a proof changed): the list, or null when it couldn't be stored
    const keepGame = (b) => changeGames((list) => (finished(list, b) ? list : window.GamesCore.update(list, b)));

    // A board shown and stored, its game kept in My games as it goes (a full storage doesn't stop the board). Only a game
    // that changed (a move, a takeback, its clocks or result) is kept again: stepping through it isn't, so a finished game
    // deleted while on the board stays deleted, nor is a board brought back as it was left (back: Back to the free board).
    // An online game that was over and still is (its room's list read again, a late proof) only changes its entry,
    // as does one whose room has gone
    function commitBoard(b, { back = false, at = 0 } = {}) {
      const prev = held.board,
        r = put({ board: window.BoardCore.save(b) }, at, b);
      if (!b.game || back || (prev && prev.game === b.game && prev.steps === b.steps)) return r;
      const known = prev && prev.game && prev.game.id === b.game.id && isOver(prev) && isOver(b),
        kept = known || gone(b) ? keepGame(b) : changeGames((list) => window.GamesCore.keep(list, b, now()));
      // a board that couldn't be stored has said so already; the game on it matters more than the loaded one behind it
      return kept || (r.err && r.err !== BEHIND)
        ? r
        : { ...r, err: 'This game couldn’t be kept in My games: the browser’s storage is full.' };
    }

    // A game left (for another board, a loaded game, or by closing the page) is kept with its clock charged up to then, so
    // Resume goes on from there; the stored board keeps its running clock, which a reload charges for the time away. An
    // online game's clock is its room's, and every move of it is kept already
    function keepLeft() {
      const b = held.board;
      if (b && window.PlayCore.inProgress(b) && !b.game.online && window.PlayCore.begun(b))
        changeGames((list) => window.GamesCore.keep(list, window.PlayCore.pause(b, now()), now()));
    }

    // { games: the list without that game, err }; games is null when it couldn't be stored
    function removeGame(id) {
      const list = changeGames((l) => window.GamesCore.remove(l, id));
      return { games: list, err: list ? '' : 'The game couldn’t be deleted: the browser’s storage is full.' };
    }

    return { note, get: () => held, commit, commitBoard, keepGame, keepLeft, games, inProgress, removeGame };
  }

  // Why these picked or dropped files (File, or { name, size }) aren't read at all, or ''
  function tooBig(list) {
    const big = Array.from(list).find((f) => f.size > MAX_FILE_BYTES);
    return big ? `${big.name} is too large to load (over ${MAX_FILE_BYTES / 1e6} MB).` : '';
  }

  // What a batch of files read together ({ pgn, pgnName, analysis, analysisName, notes, notesName }, any of them) makes of
  // the files shown (cur): { next } to commit, or { err }. A new PGN drops the old notes, and keeps the analysis only if
  // it is of the same moves
  function merge(batch, cur) {
    if (!batch.pgn && !batch.analysis && !batch.notes)
      return { err: 'That file isn’t a PGN, an analysis JSON or a notes file.' };
    // a free board has no game for notes or an analysis to go with
    if (cur.board && !batch.pgn) return { err: 'Load a PGN first: notes and analysis files go with a game.' };
    if (!batch.pgn) return { next: { ...cur, ...batch, sample: false } };
    const next = { ...batch, gameIndex: 0 };
    if (!batch.analysis && cur.analysis && !cur.sample) {
      try {
        build({ ...next, analysis: cur.analysis });
        next.analysis = cur.analysis;
        next.analysisName = cur.analysisName;
      } catch (e) {}
    }
    return { next };
  }

  // Of localStorage's keys, those the crash screen's Clear saved data removes
  const keysToClear = (keys) => keys.filter((k) => k.startsWith('chess-video.') && !KEPT.includes(k));

  window.StoredFiles = { create, tooBig, merge, keysToClear };
})();
