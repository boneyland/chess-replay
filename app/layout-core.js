// The page's boxes, from the window's size: where the board, eval bar, player bars and each panel go, in one column
// or two. Pure numbers in, plain boxes { x, y, w, h, scroll } out (null where a view or size has none), so the views
// only place what this says. columns() makes the one decision that depends on the size alone; compute() lays a view out.
(function () {
  // Device tiers, by the viewport's size (vw × vh, as the @media rules in shell.html judge it, with the same breakpoints;
  // never the stage's, which is narrower and shorter by the transport bar): a phone (under 600 px wide, or under 500 px
  // high when held sideways), a foldable or square-ish window (600–1180 wide, between 0.8 and 1.2 times as tall as
  // wide: an unfolded foldable), a tablet (600–1180 otherwise) and a desktop (1181 up). Smaller devices
  // are tighter, not just rearranged: thinner margins, gaps and panel padding, a thinner eval bar, and text a little
  // smaller (scale multiplies the viewer's text size). A foldable is spaced as a tablet; whether either keeps the sidebar
  // is columns()'s call, by the room
  const TIERS = {
    phone: { margin: 6, gap: 6, evalW: 14, evalGap: 4, pad: [10, 13], scale: 0.9 },
    foldable: { margin: 8, gap: 8, evalW: 20, evalGap: 8, pad: [12, 16], scale: 0.95 },
    tablet: { margin: 8, gap: 8, evalW: 20, evalGap: 8, pad: [12, 16], scale: 0.95 },
    desktop: { margin: 12, gap: 10, evalW: 24, evalGap: 10, pad: [16, 22], scale: 1 },
  };
  // a phone in one column (held upright) has no margin over the top player bar (the stage's own 2 px padding is all),
  // shorter player bars hugging the board (barK: their height at text 1, before TX; barGap: the space to the board), and the
  // panels under the board run wider than it (a 2 px margin, 6 px from the screen's edge with the stage's padding) with
  // narrower side padding
  const PHONE_ONE = { top: 0, side: 2, padX: 10, barK: 32, barGap: 1 };
  const DESKTOP_VW = 1181;
  const tierOf = (vw, vh) =>
    vw < 600 || vh < 500
      ? 'phone'
      : vw >= DESKTOP_VW
        ? 'desktop'
        : vh >= 0.8 * vw && vh <= 1.2 * vw
          ? 'foldable'
          : 'tablet';
  let MARGIN = 12,
    TOP = 12,
    SIDE = 12,
    GAP = 10,
    EVAL_W = 24,
    EVAL_GAP = 10,
    EVAL_TOTAL = 34,
    PAD = [16, 22];
  let BAR_GAP = 4,
    BAR_K = 40;
  // the full-width eval graph's largest height: thinner in a viewport under PLOT_WIDE px wide (desktops included); by the
  // viewport's width (vw), as the viewer measures it, not the stage's
  const PLOT_WIDE = 1181;
  const plotMax = (vw) => (vw >= PLOT_WIDE ? 110 : 80);
  // the tier's spacing, for the layout being worked out (compute and columns are called one at a time)
  const tierFor = (vw, vh) => {
    const t = TIERS[tierOf(vw, vh)];
    MARGIN = t.margin;
    GAP = t.gap;
    EVAL_W = t.evalW;
    EVAL_GAP = t.evalGap;
    EVAL_TOTAL = EVAL_W + EVAL_GAP;
    PAD = t.pad;
    BAR_K = 40;
    BAR_GAP = 4; // compute() shortens them for a phone in one column
    return t;
  };
  const BOARD_MAX = 900,
    BOARD_MIN = 200,
    BOARD_OK = 360,
    BOARD_BACK = 380;
  // the board is never more than half the viewport's longer side (its height upright, its width held sideways), nor 900 px
  let boardMax = BOARD_MAX;
  // the sidebar: 320 px at least, and 380 px and a gap while the board keeps 360 px (the width that once held the moves
  // list and the commentary side by side, which Analysis's lines still use)
  const SIDEBAR_MIN = 320,
    SIDEBAR_W = 380;
  const HEADER_H = 76,
    PLOT_SIDE_H = 80,
    PLOT_BELOW_MIN_H = 700,
    PLOT_MIN_H = 670; // no eval graph under 670 px high
  // a square-ish two-column window (at least 0.77 times as tall as wide: a 760 px wide window from about 640 px high) has
  // the eval graph only where Analysis keeps ANALYSIS_PLOT_MIN (times text) over it: Analysis runs the full width
  // under the board, at least ANALYSIS_BELOW_MIN high (times text), and the sidebar keeps the header, Moves and Commentary
  const SQUARE = 0.77,
    ANALYSIS_BELOW_MIN = 160,
    ANALYSIS_PLOT_MIN = 240;
  // a short two-column window (a phone held sideways; Stage's call, as dock): the transport bar sits at the foot of the
  // sidebar rather than under the whole page, the header goes and the margins are slimmer, so the board gets the height.
  // DOCK_H is the bar's height (shell.html's .stage-short .pbar --pbar-h; its --pbar-total adds the 4 px under it)
  const DOCK_H = 34,
    DOCK_MARGIN = 4;
  // a phone held sideways (docked) with the room of full screen (minH: the stage at least that high) also hugs the player
  // bars to the board (1 px, as upright) and widens the eval bar to 18 px, whose number grows with it: the 14 px bar
  // squeezed it (Firefox for Android full screen, 863×407, 2026-11-18). Shorter (the browser's bars showing, 863×286)
  // puts the player bars beside the board instead (SIDE_COL, below)
  const PHONE_DOCK = { evalW: 18, barGap: 1, minH: 340 };
  // shorter than that (the browser's bars showing, 863×286 in Firefox for Android: the bars over and under the board took
  // 66 px of it), the player bars stand in a column between the board and the sidebar (SIDE_COL wide, times text), the
  // top one level with the board's top, the bottom one with its foot, and the board takes the whole height; only where
  // that makes the board bigger and leaves the sidebar its minimum (not a 568×320 phone, held by its width)
  const SIDE_COL = 124;
  // The paused one-column page, scrolled past its board, pins a smaller board at the top of the screen (L.pin): the eval
  // bar at its left (18 px, as a phone's sideways bar, from the screen's edge on a phone and the panels' edge elsewhere),
  // the player bars stacked in a column at its right (as SIDE_COL's), board 200 px on a phone and 400 px elsewhere, less
  // where the column would be under colMin (times text) or the strip over maxH of the height; none under minBoard. From
  // the first pixel of scroll the board stays at the top and shrinks toward the strip (L.flow.strip, its boxes), reaching
  // it at L.flow.pinAt, where the page pins it (Stage's call); the panels' column keeps its place, so the page doesn't move
  const PIN = {
    pad: 6,
    evalW: 18,
    evalGap: 4,
    colGap: 12,
    colMin: 140,
    phone: 200,
    other: 400,
    minBoard: 150,
    maxH: 0.45,
  };
  const ONE_COL = { comment: 200, analysis: 260, panel: 260 }; // paused heights, times text (Moves: its three lines)
  const VIDEO_PREF = [96, 120, 96],
    PANEL_FLOOR = 48; // comment, analysis, moves under a video's board, times text
  // MoveList's chrome as it draws it (game-video-core.jsx, whose tx() sizes are 0.8 × the text size): a move row, and
  // the panel's padding, title row and its margin and the borders around the rows. All but the borders grow with the text
  // Moves stands over Commentary in every layout, and is never taller than MOVE_LINES lines of moves (MOVE_LINES_ONE in
  // one column)
  const MOVE_ROW = 38,
    MOVE_BORDER = 2,
    MOVE_LINES = 5,
    MOVE_LINES_ONE = 3,
    TX = 0.8;
  const moveRow = (text) => MOVE_ROW * TX * text;
  // TIGHT: the panel's tighter padding (0.6 of it) and title gap (half) off the desktop in one column, and on a phone
  // (L.tight, which the views read), set by compute()
  let TIGHT = false;
  const moveChrome = (text) => (2 * PAD[0] * (TIGHT ? 0.6 : 1) + 15 * 1.4 + (TIGHT ? 6 : 12)) * TX * text + MOVE_BORDER;
  const movesMax = (text, lines = MOVE_LINES) => moveChrome(text) + lines * moveRow(text);

  const TEXT_SIZES = { Small: 0.9, Default: 1, Large: 1.15, Larger: 1.3 };
  const textScale = (name) => (Object.prototype.hasOwnProperty.call(TEXT_SIZES, name) ? TEXT_SIZES[name] : 1);

  const barH = (text) => BAR_K * text * 0.8;
  const barsTotal = (text) => 2 * barH(text) + 2 * BAR_GAP;
  // the sidebar's width in two columns: 380 px and a gap while the board keeps 360 px; never under the minimum
  const sideW = (w, text) =>
    Math.max(SIDEBAR_MIN * text, Math.min(SIDEBAR_W * text + GAP, w - 2 * MARGIN - GAP - EVAL_TOTAL - BOARD_OK));
  // what goes under a two-column board, and the height that leaves it. A square-ish window (not the editor, not with
  // the bar in the sidebar) has Analysis there. The replay's eval graph runs the full width under the board from 700 px
  // high, and from 670 px wherever that doesn't make the board smaller (it is held by the width), as short as the room
  // under it there (PLOT_SIDE_H at least): a graph in the sidebar beside a board with room under it looked lopsided.
  // cap: the board's largest size
  function under({ w, h, text, view, dock = false, cap, vw = w }) {
    const square = !dock && view !== 'edit' && h >= SQUARE * w;
    const bare = h - 2 * MARGIN - barsTotal(text);
    const byWidth = Math.min(cap, w - 2 * MARGIN - GAP - sideW(w, text) - EVAL_TOTAL);
    const plotBelow =
      view === 'replay' &&
      !square &&
      !dock &&
      h >= PLOT_MIN_H &&
      (h >= PLOT_BELOW_MIN_H || byWidth <= bare - GAP - PLOT_SIDE_H);
    const plotH = h >= PLOT_BELOW_MIN_H ? plotMax(vw) : Math.min(plotMax(vw), bare - GAP - byWidth);
    // a square-ish window's eval graph, under Analysis, where Analysis keeps ANALYSIS_PLOT_MIN over it at the board's
    // size by the width (twoColumns() places it by the room actually left); as short as the sidebar's (PLOT_SIDE_H),
    // in a window narrower than a desktop's
    const plotRoom = 2 * GAP + PLOT_SIDE_H + ANALYSIS_PLOT_MIN * text;
    const plotUnder = square && view === 'replay' && byWidth <= bare - plotRoom;
    return {
      square,
      plotBelow,
      plotH,
      byWidth,
      hLimit: bare - (plotBelow ? GAP + plotH : plotUnder ? plotRoom : square ? GAP + ANALYSIS_BELOW_MIN * text : 0),
    };
  }
  const box = (x, y, w, h) => ({ x, y, w: Math.max(0, w), h: Math.max(0, h), scroll: true });

  // 1 or 2 columns. One column when the window is tall for its width (over 1.25 times as tall as wide; 0.05 more to leave
  // two columns and 0.05 less to come back), or the board beside the sidebar would be under 360 px (380 to come back),
  // or it would be held small by the width and leave over 30% of the height empty under it (25% to come back: a
  // squarish window such as 772×965, where the board under the panels is the larger one). By the room left, not by device. A window too
  // short for the one-column layout (board, bars and three panels at their floors) keeps two columns where they still
  // fit a 200 px board beside the sidebar (a phone held sideways at Larger text), and always for a video, which must
  // fit; a paused page in a narrow short window (a phone with its keyboard up) takes one column, which scrolls.
  function columns({ w, h, text = 1, prevCols = null, video = false, vw = w, vh = h }) {
    const tier = tierFor(vw, vh);
    text *= tier.scale;
    const boardW = w - 2 * MARGIN - GAP - SIDEBAR_MIN * text - EVAL_TOTAL;
    const aspect = 1.25 + (prevCols === 2 ? 0.05 : prevCols === 1 ? -0.05 : 0);
    const tall = prevCols === 1 ? h >= aspect * w : h > aspect * w;
    const narrow = boardW < (prevCols === 1 ? BOARD_BACK : BOARD_OK);
    // the two-column board as twoColumns() sizes it by the width (the sidebar's share), against the height it could have
    // under what twoColumns() puts below it (Analysis in a square-ish window, or the eval graph)
    const { byWidth, hLimit } = under({ w, h, text, view: 'replay', cap: BOARD_MAX, vw });
    const wasted = byWidth < BOARD_MAX && (hLimit - byWidth) / h > (prevCols === 1 ? 0.25 : 0.3);
    const short = h < 2 * MARGIN + barsTotal(text) + BOARD_MIN + GAP + 3 * PANEL_FLOOR + 2 * GAP;
    const keepTwo = short && (video || boardW >= BOARD_MIN);
    return !keepTwo && (tall || narrow || wasted) ? 1 : 2;
  }

  // The column count for the stage area as just measured (w × h, in a vw × vh viewport), switching from was (the last
  // count, null at first) only where columns() would still say so for the area the new layout will have. A switch
  // resizes the area, which can cross columns()'s line the other way (the eval graph goes under the board from 700 px
  // high): the page flipped between layouts for good at about 820×755. off holds what each count left of the viewport
  // for the area (other bars, a scrollbar), as last seen, and is kept up to date here. The viewport is
  // document.documentElement's client size, never innerWidth/innerHeight: Firefox for Android, turned from landscape to
  // portrait, reported 763×1470 inner for a 366×705 viewport, and the offset that left for two columns kept the page in
  // one column once turned back
  function pickColumns({ w, h, vw, vh, text = 1, video = false, was = null, off = {} }) {
    if (was != null) off[was] = [vw - w, vh - h];
    const cols = columns({ w, h, text, video, prevCols: was, vw, vh });
    const o = off[cols];
    if (
      was != null &&
      cols !== was &&
      o &&
      columns({ w: vw - o[0], h: vh - o[1], text, video, prevCols: cols, vw, vh }) !== cols
    )
      return was;
    return cols;
  }
  // pickColumns for a stage measured again and again: the last count, and what each count left of the window, kept while
  // the page plays and pauses; another text size changes the bar's height, so what was left is seen afresh
  function columnPicker() {
    let was = null,
      off = {},
      at = null;
    return (o) => {
      if (o.text !== at) {
        off = {};
        at = o.text;
      }
      was = pickColumns({ ...o, was, off });
      return was;
    };
  }

  // moves.rows: how many lines of moves fit under the list's title; moves.chrome: the height around the list (MoveList
  // gives the list the rest of the box)
  function withMoves(m, text) {
    if (!m) return m;
    m.chrome = moveChrome(text);
    m.rows = Math.max(0, Math.floor((m.h - m.chrome) / moveRow(text) + 1e-6));
    return m;
  }

  // the board with the player bars in a column beside it (SIDE_COL): the whole height, where the width leaves room for it
  // and the sidebar's minimum and that beats size, the board with them over and under it; else 0
  function sideBoard({ w, h, text, size }) {
    const evalTotal = PHONE_DOCK.evalW + EVAL_GAP,
      col = SIDE_COL * text;
    const s = Math.min(boardMax, h - 2 * MARGIN);
    return s > size + 1 && s <= w - 2 * MARGIN - evalTotal - col - 2 * GAP - SIDEBAR_MIN * text ? s : 0;
  }

  function twoColumns({ w, h, text, view, dock, vw, sideOk }) {
    if (dock) MARGIN = DOCK_MARGIN;
    const hasEval = view === 'replay' || view === 'free';
    const { square, plotBelow, plotH, hLimit } = under({ w, h, text, view, dock, cap: boardMax, vw });
    const bar = barH(text);
    // the sidebar's share (sideW); the left column (board plus its eval bar) is what is left
    const wLimit = w - 2 * MARGIN - GAP - sideW(w, text);
    // 200 px at least by width; a window too short for that (a video in a phone held sideways at its smallest) shrinks the board to the height
    const plain = Math.max(40, Math.min(Math.max(BOARD_MIN, Math.min(boardMax, wLimit - EVAL_TOTAL)), hLimit));
    const sideSize = dock && sideOk && view !== 'edit' ? sideBoard({ w, h, text, size: plain }) : 0;
    if (sideSize) {
      EVAL_W = PHONE_DOCK.evalW;
      EVAL_TOTAL = EVAL_W + EVAL_GAP;
    }
    const size = sideSize || plain,
      col = sideSize ? SIDE_COL * text + GAP : 0;
    const left = size + EVAL_TOTAL + col; // same sidebar position whether or not the view draws an eval bar
    const boardX = hasEval ? MARGIN + EVAL_TOTAL : MARGIN + (left - col - size) / 2;
    const boardY = sideSize ? MARGIN : MARGIN + bar + BAR_GAP;
    const sx = MARGIN + left + GAP,
      sw = w - MARGIN - sx;
    const top = MARGIN;
    const plotY = h - MARGIN - plotH;
    const analysisY = boardY + size + BAR_GAP + bar + GAP; // a square-ish window's Analysis, under the board
    const bottom = plotBelow ? plotY - GAP : square ? analysisY - GAP : dock ? h - MARGIN - DOCK_H - GAP : h - MARGIN;
    const L = {
      cols: 2,
      w,
      h,
      board: { x: boardX, y: boardY, size },
      eval: hasEval ? { x: MARGIN, w: EVAL_W } : null,
      // side: the player bars' column beside the board (x, w; each bar half the board's height, less half a gap)
      bars: sideSize
        ? { h: (size - GAP) / 2, gap: GAP, side: { x: boardX + size + GAP, w: SIDE_COL * text } }
        : { h: bar, gap: BAR_GAP },
      header: null,
      moves: null,
      comment: null,
      analysis: null,
      plot: null,
      tray: null,
      panel: null,
      dock: dock ? box(sx, h - MARGIN - DOCK_H, sw, DOCK_H) : null,
    };
    if (view === 'edit') {
      L.panel = box(sx, top, sw, bottom - top);
      return L;
    }
    // no Game info in a game (vs human or vs computer): the panels under it move up
    L.header = dock || view === 'game' ? null : box(sx, top, sw, HEADER_H * text);
    let rest = L.header ? bottom - top - L.header.h - GAP : bottom - top; // under the header
    let plotSide = false;
    if (view === 'replay' && !plotBelow && !square && h >= PLOT_MIN_H && rest - GAP - PLOT_SIDE_H >= 190 * text) {
      plotSide = true;
      rest -= GAP + PLOT_SIDE_H;
    }
    // Moves (30% of the room, 40% where Analysis is under the board, between its title and one line and its five lines),
    // then Commentary and Analysis sharing what's left, 45:55 (Commentary all of it where Analysis is under the board)
    const avail = Math.max(0, rest - (square ? GAP : 2 * GAP));
    const movesShare = Math.min(
      avail,
      Math.max(moveChrome(text) + moveRow(text), Math.min(movesMax(text), avail * (square ? 0.4 : 0.3))),
    );
    // rounded down to whole lines, so none shows cut off (Commentary takes the rest); a box too short for one line keeps its height
    const lines = Math.floor((movesShare - moveChrome(text)) / moveRow(text) + 1e-6);
    const movesH = lines >= 1 ? moveChrome(text) + lines * moveRow(text) : movesShare;
    const commentH = Math.max(0, square ? avail - movesH : Math.round((avail - movesH) * 0.45)),
      analysisH = Math.max(0, avail - movesH - commentH);
    const rowY = L.header ? top + L.header.h + GAP : top;
    L.moves = withMoves(box(sx, rowY, sw, movesH), text);
    L.comment = box(sx, rowY + movesH + GAP, sw, commentH);
    // a square-ish window's eval graph: at the bottom, under Analysis, where Analysis keeps its minimum
    const underH = h - MARGIN - analysisY,
      plotUnder = square && view === 'replay' && underH - GAP - PLOT_SIDE_H >= ANALYSIS_PLOT_MIN * text;
    L.analysis = square
      ? box(MARGIN, analysisY, w - 2 * MARGIN, plotUnder ? underH - GAP - PLOT_SIDE_H : underH)
      : box(sx, L.comment.y + commentH + GAP, sw, analysisH);
    if (plotBelow) L.plot = box(MARGIN, plotY, w - 2 * MARGIN, plotH);
    else if (plotUnder) L.plot = box(MARGIN, h - MARGIN - PLOT_SIDE_H, w - 2 * MARGIN, PLOT_SIDE_H);
    else if (plotSide) L.plot = box(sx, L.analysis.y + analysisH + GAP, sw, PLOT_SIDE_H);
    return L;
  }

  // the pinned strip's boxes (PIN), in the strip's own space (its top at 0), or null where the board would be too small
  function pinStrip({ w, h, text, px, phone, hasEval }) {
    const evalX = phone ? 0 : px,
      boardX = hasEval ? evalX + PIN.evalW + PIN.evalGap : evalX;
    const size = Math.floor(
      Math.min(
        phone ? PIN.phone : PIN.other,
        w - px - boardX - PIN.colGap - PIN.colMin * text,
        PIN.maxH * h - 2 * PIN.pad,
      ),
    );
    if (size < PIN.minBoard) return null;
    const colX = boardX + size + PIN.colGap;
    return {
      h: size + 2 * PIN.pad,
      boxes: {
        board: { x: boardX, y: PIN.pad, size },
        eval: hasEval ? { x: evalX, w: PIN.evalW } : null,
        bars: { h: (size - GAP) / 2, gap: GAP, side: { x: colX, w: w - px - colX }, pinned: true },
      },
    };
  }

  function oneColumn({ w, h, text, view, video, phone, pinned }) {
    const hasEval = view === 'replay' || view === 'free';
    const ev = hasEval ? EVAL_TOTAL : 0;
    const bar = barH(text),
      bars = barsTotal(text);
    const pw = Math.min(w - 2 * SIDE, BOARD_MAX + ev); // panels' width; the board and eval bar sit centred in it
    const px = (w - pw) / 2;
    const natural = Math.min(boardMax, w - 2 * MARGIN - ev);
    // what goes under the board, top to bottom, with its paused height and, in a video, its preferred one
    let parts;
    // [name, paused height, preferred in a video, floor in a video]; the Moves box never gets less than its title and one row
    const movesMin = moveChrome(text) + moveRow(text);
    if (view === 'edit') parts = [['tray'], ['panel', ONE_COL.panel * text, 120 * text, PANEL_FLOOR * text]];
    else {
      // Commentary last, at the bottom
      parts = [
        [
          'moves',
          movesMax(text, MOVE_LINES_ONE),
          Math.min(movesMax(text, MOVE_LINES_ONE), Math.max(VIDEO_PREF[2] * text, movesMin)),
          movesMin,
        ],
        ['analysis', ONE_COL.analysis * text, VIDEO_PREF[1] * text, PANEL_FLOOR * text],
        ['comment', ONE_COL.comment * text, VIDEO_PREF[0] * text, PANEL_FLOOR * text],
      ];
      // no Game info in a game, nor on a phone held upright (a tablet's one column keeps it)
      if (!video && view !== 'game' && !phone) parts.unshift(['header', HEADER_H * text]);
    }
    const cell = Math.min(56, Math.floor((pw - 5 * 4) / 6));
    const trayH = 2 * cell + 4;
    const sized = parts.filter((p) => p[0] !== 'tray');
    const fixed = parts.length > sized.length ? trayH + GAP : 0;
    const gaps = (parts.length - 1) * GAP;
    let size = natural,
      heights;
    if (!video) heights = sized.map((p) => p[1]);
    else {
      const prefs = sized.map((p) => p[2]);
      const sumPref = prefs.reduce((a, b) => a + b, 0);
      const room = (s) => h - TOP - MARGIN - bars - s - GAP - fixed - gaps; // for the panels, given a board of size s
      size = Math.max(BOARD_MIN, Math.min(natural, h - TOP - MARGIN - bars - GAP - fixed - gaps - sumPref));
      const avail = room(size),
        sum = (a) => a.reduce((x, y) => x + y, 0);
      // a window too small for those floors at the 200 px board gives up the Moves minimum, then the text scaling, before the board shrinks (R5)
      const tiers = [sized.map((p) => p[3]), sized.map(() => PANEL_FLOOR * text), sized.map(() => PANEL_FLOOR)];
      const floors = tiers.find((f) => avail >= sum(f)) || tiers[2];
      const floor = sum(floors);
      if (avail >= sumPref) {
        // the room past the preferred heights goes to the panels in proportion, but Moves stops at its three lines
        const mi = sized.findIndex((p) => p[0] === 'moves');
        heights = prefs.map((p) => (p * avail) / sumPref);
        if (mi >= 0 && heights[mi] > movesMax(text, MOVE_LINES_ONE)) {
          const extra = heights[mi] - movesMax(text, MOVE_LINES_ONE),
            others = sumPref - prefs[mi];
          heights = heights.map((x, i) =>
            i === mi ? movesMax(text, MOVE_LINES_ONE) : x + (extra * prefs[i]) / others,
          );
        }
      } else {
        const t = Math.max(0, (avail - floor) / (sumPref - floor));
        heights = prefs.map((p, i) => floors[i] + (p - floors[i]) * t);
      }
      // Moves rounded down to whole lines, as in two columns, so no part-line of empty room shows under its lines;
      // Analysis, under it, takes the rest. A box too short for one line keeps its height
      const mi = sized.findIndex((p) => p[0] === 'moves'),
        ai = sized.findIndex((p) => p[0] === 'analysis');
      const lines = mi >= 0 ? Math.floor((heights[mi] - moveChrome(text)) / moveRow(text) + 1e-6) : 0;
      if (lines >= 1 && ai >= 0) {
        const movesH = moveChrome(text) + lines * moveRow(text);
        heights[ai] += heights[mi] - movesH;
        heights[mi] = movesH;
      }
    }
    const gx = (w - (size + ev)) / 2;
    const L = {
      cols: 1,
      w,
      h,
      board: { x: gx + ev, y: TOP + bar + BAR_GAP, size },
      eval: hasEval ? { x: gx, w: EVAL_W } : null,
      bars: { h: bar, gap: BAR_GAP },
      header: null,
      moves: null,
      comment: null,
      analysis: null,
      plot: null,
      tray: null,
      panel: null,
    };
    let y = TOP + bars + size + GAP;
    // A paused page flows: the panels stack under the board in a column, each as tall as its contents (Moves up to
    // MOVE_LINES_ONE lines, then it scrolls), and the page scrolls. The boxes keep their order and width; the heights here are
    // only the paused defaults, which the views don't use. L.flow says where the column starts
    if (!video) L.flow = { top: y, x: px, w: pw, gap: GAP, bottom: MARGIN, pinAt: null };
    const strip = !video && view !== 'edit' ? pinStrip({ w, h, text, px, phone, hasEval }) : null;
    if (strip) {
      L.flow.pinAt = y - GAP - strip.h;
      L.flow.strip = { h: strip.h, ...strip.boxes }; // where the board shrinks to, scrolling from 0 to pinAt
      if (pinned) Object.assign(L, strip.boxes, { pin: { h: strip.h } });
    }
    if (fixed) {
      L.tray = box(px, y, pw, trayH);
      y += trayH + GAP;
    }
    sized.forEach((p, i) => {
      L[p[0]] = box(px, y, pw, heights[i]);
      y += heights[i] + GAP;
    });
    withMoves(L.moves, text);
    if (L.flow) {
      parts.forEach((p, i) => {
        if (L[p[0]]) Object.assign(L[p[0]], { flow: true, order: i, scroll: false });
      });
      if (L.moves) L.moves.maxRows = MOVE_LINES_ONE;
    }
    return L;
  }

  // view: 'replay' | 'free' | 'game' | 'edit'. video: playing or recording, when the page must fit the screen exactly.
  // cols overrides columns()'s choice; otherwise prevCols gives it hysteresis.
  // L.text is the text size the boxes were sized for (the viewer's, times the tier's scale); L.pad the panels' padding
  // at text 1 (the views scale it with their text); L.tight: the panels pack tighter (TIGHT).
  // vw, vh: the viewport's size (the stage area's when not given), which caps the board and sets the device tier.
  // dock: a short two-column window whose transport bar sits in the sidebar (L.dock is its box)
  // pinned: the paused one-column page is scrolled past its board (Stage, by L.flow.pinAt): the board, eval bar and player
  // bars take the strip's boxes (PIN), L.pin its height; the panels keep theirs
  function compute({
    w,
    h,
    text = 1,
    view = 'replay',
    video = false,
    prevCols = null,
    cols = null,
    vw = w,
    vh = h,
    dock = false,
    pinned = false,
  }) {
    const c = cols || columns({ w, h, text, prevCols, video, vw, vh });
    boardMax = Math.max(BOARD_MIN, Math.min(BOARD_MAX, 0.5 * Math.max(vw, vh)));
    const tier = tierFor(vw, vh),
      t = text * tier.scale;
    TIGHT = tierOf(vw, vh) !== 'desktop' && (c === 1 || tierOf(vw, vh) === 'phone');
    TOP = MARGIN;
    SIDE = MARGIN; // the one-column page's margins over the top bar and beside the panels
    if (c === 1 && tierOf(vw, vh) === 'phone') {
      TOP = PHONE_ONE.top;
      SIDE = PHONE_ONE.side;
      PAD = [PAD[0], PHONE_ONE.padX];
      BAR_K = PHONE_ONE.barK;
      BAR_GAP = PHONE_ONE.barGap;
    } else if (c === 2 && dock && tierOf(vw, vh) === 'phone' && h >= PHONE_DOCK.minH) {
      EVAL_W = PHONE_DOCK.evalW;
      EVAL_TOTAL = EVAL_W + EVAL_GAP;
      BAR_GAP = PHONE_DOCK.barGap;
    }
    return Object.assign(
      (c === 1 ? oneColumn : twoColumns)({
        w,
        h,
        text: t,
        view,
        video,
        dock: c === 2 && dock,
        sideOk: tierOf(vw, vh) === 'phone' && h < PHONE_DOCK.minH,
        vw,
        phone: tierOf(vw, vh) === 'phone',
        pinned,
      }),
      { text: t, tier: tierOf(vw, vh), pad: PAD, tight: TIGHT },
    );
  }

  // The export's pixel scale for a w × h page: the screen's density, held so the longer side stays within 1920 px
  const exportScale = (w, h, dpr) => Math.min(dpr || 1, 1920 / Math.max(w, h, 1));
  // the export's canvas size on one side: the page's CSS size at that scale, rounded down to even (video wants even sides)
  const exportPx = (v, scale) => Math.max(2, 2 * Math.floor((v * scale) / 2));

  // What of a full-screen layer, height px tall, is outside the visual viewport (view: { height, offsetTop, scale }, or null
  // where the browser has none), in px: { top, bottom }. That is an on-screen keyboard over the page, and above it what a
  // browser pans away to show the field. Under 100 px is a browser bar, and a pinch zoom is neither
  function covered({ height, view }) {
    if (!view || view.scale > 1.01 || height - view.height < 100) return { top: 0, bottom: 0 };
    const top = Math.max(0, Math.round(view.offsetTop)); // (under 0 while iOS bounces past the page's top)
    return { top, bottom: Math.max(0, Math.round(height - view.height - top)) };
  }

  // Whether a dialog's buttons go beside its middle instead of under it: the room left over the keyboard of a phone held
  // sideways, 43 px in Firefox for Android (863x286 with its bars) over Gboard with its number row and suggestions
  const dialogStrip = ({ width, room }) => room < 200 && width >= 480;

  // DOCK_FULL_H: under this stage height a docked bar (a phone held sideways, its browser's bars showing) also carries
  // the Full screen button (GameApp)
  window.LayoutCore = {
    TEXT_SIZES,
    textScale,
    columns,
    pickColumns,
    columnPicker,
    compute,
    exportScale,
    exportPx,
    covered,
    dialogStrip,
    DOCK_FULL_H: PHONE_DOCK.minH,
  };
})();
