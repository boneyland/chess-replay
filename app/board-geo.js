// The drawn board's squares and pixels: where a square is drawn with either side at the bottom (o: 'w' or 'b'), the square
// under a pointer, and where a dragged piece is held and lands. The board is a 768 px picture (BW), whatever its size on
// the page; squares are numbered 0 = a8 to 63 = h1. Used by the views' board input (useBoardInput, useEditInput)
(function () {
  const SQ = 96,
    BW = SQ * 8;
  // A board column and row (0 = a, 0 = rank 8) to the column and row it is drawn at, and back
  const view = (o, x, y) => (o === 'b' ? [7 - x, 7 - y] : [x, y]);
  const squareAt = (o, i) => view(o, i % 8, Math.floor(i / 8));

  // The square under a point of the board: { x, y, sq }. clamp: a point past the edge is on the edge's square; else sq
  // is -1 off the board
  function boardSquare(o, x, y, clamp) {
    const on = clamp || (x >= 0 && x < BW && y >= 0 && y < BW);
    if (!on) return { x, y, sq: -1 };
    const [vx, vy] = view(
      o,
      Math.max(0, Math.min(7, Math.floor(x / SQ))),
      Math.max(0, Math.min(7, Math.floor(y / SQ))),
    );
    return { x, y, sq: vy * 8 + vx };
  }
  // the same for a pointer event e, with r the board element's place on the page (getBoundingClientRect)
  const pointIn = (o, r, e, clamp) =>
    boardSquare(o, ((e.clientX - r.left) / r.width) * BW, ((e.clientY - r.top) / r.height) * BW, clamp);
  // Where a press was let go: the pointerup's point (at(e)), or where the drag d last was when the pointerup says 0,0. On
  // iOS Safari a captured touch's pointerup came at 0,0 (its touchend had the real point; safaridriver, 2026-11-17), so
  // the board read a tap as a drag to the corner and dropped the selection. A mouse's 0,0 is a real point, so it's kept
  function liftPoint(o, e, d, at, clamp) {
    if (e.pointerType !== 'mouse' && e.clientX === 0 && e.clientY === 0) return boardSquare(o, d.x, d.y, clamp);
    return at(e);
  }
  // A press is a drag once the pointer is DRAG_PX board pixels from where it went down; also asked where it is let go, as
  // the render with the last move's state may not have run yet (a quick flick read as a tap). d: { x0, y0, moved }
  const DRAG_PX = 14;
  const dragMoved = (d, p) => d.moved || Math.hypot(p.x - d.x0, p.y - d.y0) > DRAG_PX;
  // A dragged piece is drawn LIFT times its size, held where it was grabbed: grabOffset is that point from the centre of
  // the piece's square (board pixels; sq as the board shows it), liftedAt the lifted piece's centre with the pointer at
  // x, y, and dropSquare the square under that centre, where it lands (-1 off the board: never the edge's square)
  const LIFT = 1.1;
  function grabOffset(o, sq, p) {
    const [vx, vy] = squareAt(o, sq);
    return { ox: p.x - (vx + 0.5) * SQ, oy: p.y - (vy + 0.5) * SQ };
  }
  const liftedAt = (x, y, ox = 0, oy = 0) => [x - LIFT * ox, y - LIFT * oy];
  const dropSquare = (o, d, p) => boardSquare(o, ...liftedAt(p.x, p.y, d.ox, d.oy), false).sq;

  window.BoardGeo = {
    SQ,
    BW,
    LIFT,
    view,
    squareAt,
    boardSquare,
    pointIn,
    liftPoint,
    dragMoved,
    grabOffset,
    liftedAt,
    dropSquare,
  };
})();
