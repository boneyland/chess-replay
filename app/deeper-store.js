// Go deeper's finished results on the loaded analysis's moves, for the session: by position (the start, the analysis's
// engine, the moves), the deepest kept (whichever engine or the cloud gave it), its eval and line. The annotated PGN
// writes their evals and lines (apply); an analysis with other settings starts afresh, as Go deeper's presses do (one with
// the same settings keeps them, as the panel does: they are deeper searches of the same positions).
// useGoDeeper in game-video-core.jsx puts them in
(function () {
  const baseOf = (M) => M.start.fen + '|' + M.engine + '|';
  const keyOf = (M, c) =>
    baseOf(M) +
    M.plies
      .slice(0, c + 1)
      .map((q) => q.uci)
      .join(' ');

  // the live eval of a move (MoveEval's after) as a result to keep, or null: only on a loaded analysis (a PGN's own evals
  // stay the PGN's), and only a finished search's own eval
  const finished = (M, after) =>
    M.evalSource === 'analysis' && after && !after.stored && !after.partial && after.cp != null ? after : null;

  function create() {
    const shown = new Map();
    return {
      // r: finished()'s answer for the position after ply c. The annotated PGN takes only results as deep as the
      // analysis's search of the move (the panel shows a shallower live search too); where the analysis doesn't say how
      // deep that went (an analysis JSON without search_depth_after), only a pressed Go deeper's (pressed). The deepest
      // result stands: a shallower one (the automatic search after Go deeper went further) changes nothing
      add(M, c, r, pressed) {
        const p = M.plies[c],
          known = p && p.search && p.search.depth;
        if (!r || (known ? r.depth < known : !pressed)) return;
        const k = keyOf(M, c);
        shown.set(k, window.ChessCore.keepDeeper(shown.get(k) || null, r));
      },
      // M with the results in place of the analysis's on the moves they searched (ChessCore.withSearches: the eval on
      // the move, the line on the next one; the marks and everything rated from the evals stay the analysis's)
      apply(M) {
        if (M.evalSource !== 'analysis' || !shown.size) return M;
        let key = baseOf(M);
        const found = M.plies.map((p, i) => {
          key += (i ? ' ' : '') + p.uci; // keyOf(M, i), built a move at a time
          return shown.get(key) || null;
        });
        return window.ChessCore.withSearches(M, (i) => found[i]);
      },
    };
  }

  window.DeeperStore = { create, finished };
})();
