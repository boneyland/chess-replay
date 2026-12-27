// BoardGeo (app/board-geo.js): squares and pixels of the drawn board, and where a dragged piece is held and lands
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadUnit } = require('./load.cjs');
loadUnit('board-geo.js');
const G = window.BoardGeo;
const sq = (name) => name.charCodeAt(0) - 97 + (8 - +name[1]) * 8;
const { SQ, BW } = G;
// the centre of a square as drawn
const mid = (o, name) => G.squareAt(o, sq(name)).map((v) => (v + 0.5) * SQ);
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-6, `${a} is not ${b}`);

test('squares are drawn from the side at the bottom', () => {
  assert.deepEqual(G.squareAt('w', sq('a8')), [0, 0]);
  assert.deepEqual(G.squareAt('w', sq('e2')), [4, 6]);
  assert.deepEqual(G.squareAt('b', sq('a8')), [7, 7]);
  assert.deepEqual(G.squareAt('b', sq('e2')), [3, 1]);
});

test('every square is found again at its own centre, both ways round', () => {
  for (const o of ['w', 'b'])
    for (let i = 0; i < 64; i++) {
      const [x, y] = G.squareAt(o, i);
      assert.equal(G.boardSquare(o, (x + 0.5) * SQ, (y + 0.5) * SQ, false).sq, i, o + i);
    }
});

test('a square runs from its left and top edge up to the next one', () => {
  assert.equal(G.boardSquare('w', 0, 0, false).sq, sq('a8'));
  assert.equal(G.boardSquare('w', SQ - 0.01, SQ - 0.01, false).sq, sq('a8'));
  assert.equal(G.boardSquare('w', SQ, 0, false).sq, sq('b8'));
  assert.equal(G.boardSquare('w', 0, SQ, false).sq, sq('a7'));
});

test("a point past the edge is off the board, or with clamp on the edge's square", () => {
  for (const [x, y, edge] of [
    [-1, 10, 'a8'],
    [10, -1, 'a8'],
    [BW, BW - 1, 'h1'],
    [BW - 1, BW, 'h1'],
    [-500, BW + 500, 'a1'],
  ]) {
    assert.deepEqual(G.boardSquare('w', x, y, false), { x, y, sq: -1 });
    assert.deepEqual(G.boardSquare('w', x, y, true), { x, y, sq: sq(edge) });
  }
  assert.equal(G.boardSquare('b', -1, -1, true).sq, sq('h1'));
});

test("a pointer is read in board pixels, whatever the board's size and place", () => {
  const r = { left: 100, top: 50, width: 384, height: 192 }; // half size across, a quarter down
  const e = { clientX: 100 + 48, clientY: 50 + 24 };
  assert.deepEqual(G.pointIn('w', r, e, false), { x: 96, y: 96, sq: sq('b7') });
  assert.equal(G.pointIn('b', r, e, false).sq, sq('g2'));
  assert.equal(G.pointIn('w', r, { clientX: 99, clientY: 60 }, false).sq, -1);
  assert.equal(G.pointIn('w', r, { clientX: 99, clientY: 51 }, true).sq, sq('a8'));
});

test("a touch released at 0,0 (iOS Safari) ends where the drag last was; a mouse's 0,0 is a real point", () => {
  const d = { x: 4.5 * SQ, y: 4.5 * SQ },
    at = () => 'its own point',
    up = (pointerType, clientX, clientY) => G.liftPoint('w', { pointerType, clientX, clientY }, d, at, false);
  assert.deepEqual(up('touch', 0, 0), { ...d, sq: sq('e4') });
  assert.equal(up('mouse', 0, 0), 'its own point');
  assert.equal(up('touch', 0, 5), 'its own point');
  assert.equal(up('touch', 5, 0), 'its own point');
  const zero = { pointerType: 'touch', clientX: 0, clientY: 0 };
  assert.equal(G.liftPoint('b', zero, d, at, false).sq, sq('d5'));
  // where the drag was past the edge: clamp decides, as for any point
  const out = { x: -5, y: 10 };
  assert.equal(G.liftPoint('w', zero, out, at, false).sq, -1);
  assert.equal(G.liftPoint('w', zero, out, at, true).sq, sq('a8'));
});

test('a press is a drag past 14 board pixels, and stays one', () => {
  const d = { x0: 100, y0: 100, moved: false };
  assert.equal(G.dragMoved(d, { x: 114, y: 100 }), false);
  assert.equal(G.dragMoved(d, { x: 114.5, y: 100 }), true);
  assert.equal(G.dragMoved(d, { x: 100, y: 85 }), true);
  assert.equal(G.dragMoved(d, { x: 110, y: 110 }), true, 'measured straight, not along one side');
  assert.equal(G.dragMoved({ ...d, moved: true }, { x: 100, y: 100 }), true);
});

test("a piece is held where it was grabbed, measured from its square's centre as drawn", () => {
  for (const o of ['w', 'b']) {
    const [cx, cy] = mid(o, 'e2');
    assert.deepEqual(G.grabOffset(o, sq('e2'), { x: cx + 30, y: cy - 20 }), { ox: 30, oy: -20 }, o);
  }
});

test('the lifted piece grows about the point it is held by', () => {
  const [x, y] = G.liftedAt(500, 400, 30, -20);
  near(x, 500 - 33);
  near(y, 400 + 22);
  assert.deepEqual(G.liftedAt(500, 400), [500, 400], 'a tray piece: held by its centre');
});

test('a piece lands on the square under its centre, not under the pointer', () => {
  for (const o of ['w', 'b']) {
    // held near its right edge: the pointer is over the next square, the piece's centre isn't yet
    const [cx, cy] = mid(o, 'e2'),
      grab = G.grabOffset(o, sq('e2'), { x: cx + 40, y: cy }),
      p = { x: cx + SQ / 2 + 5, y: cy };
    assert.notEqual(G.boardSquare(o, p.x, p.y, false).sq, sq('e2'));
    assert.equal(G.dropSquare(o, grab, p), sq('e2'), o);
    const [tx, ty] = mid(o, 'e4');
    assert.equal(G.dropSquare(o, grab, { x: tx + 40, y: ty }), sq('e4'), o);
  }
});

test('a piece whose centre is off the board lands nowhere, though the pointer is still on it', () => {
  const [cx, cy] = mid('w', 'h2'),
    held = (dx) => G.grabOffset('w', sq('h2'), { x: cx + dx, y: cy });
  assert.equal(G.dropSquare('w', held(-40), { x: BW - 20, y: cy }), -1);
  assert.equal(G.dropSquare('w', held(-40), { x: BW + 20, y: cy }), -1);
  // and the other way: the pointer just past the edge, the centre still on it
  assert.equal(G.dropSquare('w', held(40), { x: BW + 20, y: cy }), sq('h2'));
  assert.equal(G.dropSquare('w', {}, { x: -1, y: 10 }), -1, 'held by its centre (no offset)');
});
