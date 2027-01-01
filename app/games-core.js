// My games: the games played at the board (PlayCore), kept in the browser as they go. The list is
// [{ id, updated, board }], newest first: id the game's (board.game.id), updated a time in ms, board in BoardCore.save's
// form, so a game in progress resumes with its clocks and result. Lists are never mutated.
(function () {
  const KEEP = 50;
  const B = () => window.BoardCore;

  // An online game that may yet be cancelled, and leave the list: both sides haven't moved
  function open({ board: { game: g, moves } }) {
    return !!g.online && !g.online.ended && !g.result && moves.length - (g.from || 0) < 2;
  }
  // The newest KEEP of a list (newest first), and one open game beside them, so that one that comes to nothing doesn't
  // cost the oldest its place
  function cut(list) {
    let spare = true,
      n = 0;
    return list.filter((e) => {
      if (!spare || !open(e)) return ++n <= KEEP;
      spare = false;
      return true;
    });
  }

  // The stored list back (a JSON string, or null): entries shaped like a kept game (an id, a time, a board whose game
  // has that id), the first of each id, the newest (cut). Never throws, whatever localStorage held. Only the shape is
  // checked, as this runs on every move: whether a board still restores is the list's reader's business (playable), so a
  // game a later version can't read isn't dropped from storage by the next write.
  function read(raw) {
    const list = parse(raw);
    if (!list) return [];
    const seen = new Set(),
      out = [];
    for (const e of list) {
      if (!e || typeof e !== 'object' || typeof e.id !== 'string' || seen.has(e.id) || !Number.isFinite(e.updated))
        continue;
      const b = e.board,
        g = b && typeof b === 'object' && b.game;
      if (!g || typeof g !== 'object' || g.id !== e.id || typeof b.fen !== 'string' || !Array.isArray(b.moves))
        continue;
      seen.add(e.id);
      out.push({ id: e.id, updated: e.updated, board: b });
    }
    return cut(out.sort((a, b) => b.updated - a.updated));
  }

  // The stored text as an array, or null when there is text that isn't one (a write would replace every game in it)
  function parse(raw) {
    if (raw == null || raw === '') return [];
    try {
      const list = JSON.parse(raw);
      return Array.isArray(list) ? list : null;
    } catch (e) {
      return null;
    }
  }
  const readable = (raw) => parse(raw) != null;

  // Whether a game belongs in the list: one that has begun (PlayCore.begun). An online one does from its start, as it can
  // be rejoined; once over, only with a move to replay, and never when it was cancelled
  function belongs(b) {
    const P = window.PlayCore,
      { online } = b.game;
    if (!online) return P.begun(b);
    return P.inProgress(b) || (online.ended !== 'cancelled' && P.played(b) > 0);
  }

  // An entry's board restored, when its game still belongs in the list; null otherwise
  function playable(e) {
    const b = B().restore(e.board);
    return b && b.game && belongs(b) && b.game.id === e.id ? b : null;
  }

  // Why an entry's game doesn't open (its start is a setup now refused), or ''
  const refused = (e) => B().refused(e.board);

  // The list with this game kept, first, from its first move; a game that doesn't belong in it leaves the list
  function keep(list, board, now) {
    const g = board && board.game;
    if (!g || !g.id) return list;
    const rest = list.filter((e) => e.id !== g.id);
    if (!belongs(board)) return rest;
    return cut([{ id: g.id, updated: now, board: B().save(board) }].concat(rest));
  }

  // The list with this game's entry brought up to date where it stands, its time unchanged; the same list when it has no
  // entry (one that was deleted isn't added) or nothing changed
  function update(list, board) {
    const i = list.findIndex((e) => e.id === board.game.id);
    if (i < 0) return list;
    if (!belongs(board)) return remove(list, board.game.id);
    const next = B().save(board),
      what = (b) => JSON.stringify([b.fen, b.moves, b.game]);
    return what(next) === what(list[i].board) ? list : list.map((e, k) => (k === i ? { ...e, board: next } : e));
  }

  const remove = (list, id) => list.filter((e) => e.id !== id);

  window.GamesCore = { KEEP, read, readable, playable, refused, keep, update, remove };
})();
