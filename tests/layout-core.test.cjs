const test = require('node:test');
const assert = require('node:assert/strict');
const { loadUnit } = require('./load.cjs');
loadUnit('layout-core.js');
const LC = window.LayoutCore;
const VIEWS = ['replay', 'free', 'game', 'edit'];
const PANELS = ['header', 'moves', 'comment', 'analysis', 'plot', 'tray', 'panel', 'dock'];
const boxes = (L) => PANELS.filter((k) => L[k]).map((k) => [k, L[k]]);
// MoveList's chrome as it draws it (tx() sizes, 0.8 × the text): the panel's padding (2 × 16), title row (15 × 1.4)
// and its margin (12), and the borders (2, not scaled); the tight panel (off the desktop in one column, and on a
// phone) has 0.6 of the padding and half the margin
const chromeOf = (L) => {
  const tight = L.tier !== 'desktop' && (L.cols === 1 || L.tier === 'phone');
  return 0.8 * L.text * (2 * L.pad[0] * (tight ? 0.6 : 1) + 15 * 1.4 + (tight ? 6 : 12)) + 2;
};
const overlap = (a, b) =>
  a.x < b.x + b.w - 0.5 && b.x < a.x + a.w - 0.5 && a.y < b.y + b.h - 0.5 && b.y < a.y + a.h - 0.5;

test('two columns on a desktop', () => {
  const L = LC.compute({ w: 1440, h: 818 });
  assert.equal(L.cols, 2);
  assert.ok(L.board.size <= 900 && L.board.size >= 360, L.board.size);
  assert.ok(L.moves.x >= L.board.x + L.board.size);
  assert.equal(L.plot.x, 12);
  assert.equal(L.plot.x + L.plot.w, 1440 - 12);
});

// every box of L inside the w × h stage and clear of the others, the board, the eval bar and the player bars included
function checkBoxes(L, w, h, id) {
  const all = boxes(L);
  const b = { x: L.board.x, y: L.board.y, w: L.board.size, h: L.board.size };
  all.push(['board', b]);
  if (L.eval) all.push(['eval', { x: L.eval.x, y: b.y, w: L.eval.w, h: b.h }]);
  // over and under the board, or in a column beside it, level with its top and foot
  const { h: bh, gap, side } = L.bars;
  all.push(
    ['top bar', side ? { ...side, y: b.y, h: bh } : { x: b.x, y: b.y - gap - bh, w: b.w, h: bh }],
    ['bottom bar', side ? { ...side, y: b.y + b.h - bh, h: bh } : { x: b.x, y: b.y + b.h + gap, w: b.w, h: bh }],
  );
  // a flowing box's height is its contents' (the view lays the column out), so only its width and start are checked; the
  // page it is on scrolls, so in a very short window its board may end below the fold
  const scrolls = L.flow && h <= 320;
  for (const [k, x] of all)
    assert.ok(
      x.x >= -0.5 && x.y >= -0.5 && x.x + x.w <= w + 0.5 && (x.flow || scrolls || x.y + x.h <= h + 0.5),
      `${id}: ${k} outside ${JSON.stringify(x)}`,
    );
  const fixed = all.filter(([, x]) => !x.flow);
  for (let i = 0; i < fixed.length; i++)
    for (let j = i + 1; j < fixed.length; j++)
      assert.ok(!overlap(fixed[i][1], fixed[j][1]), `${id}: ${fixed[i][0]} overlaps ${fixed[j][0]}`);
  if (L.flow)
    for (const [k, x] of all.filter(([, x]) => x.flow))
      assert.ok(
        x.y >= L.flow.top - 0.5 && Math.abs(x.x - L.flow.x) < 0.5 && Math.abs(x.w - L.flow.w) < 0.5,
        `${id}: ${k} off the flowing column`,
      );
}

// [dw, dh]: a viewport as large as the stage, and one larger by the Transport bar and the stage's padding
test('boxes stay inside and never overlap', () => {
  for (const [w, h] of [
    [1920, 1000],
    [1440, 818],
    [1024, 690],
    [1280, 520],
    [768, 950],
    [844, 340],
    [390, 770],
    [320, 500],
    [2560, 1000],
  ])
    for (const [name, text] of Object.entries(LC.TEXT_SIZES))
      for (const view of VIEWS)
        for (const video of [false, true])
          for (const [dw, dh] of [
            [0, 0],
            [20, 82],
          ]) {
            const id = `${w}x${h} in ${w + dw}x${h + dh} ${name} ${view} video=${video}`;
            const L = LC.compute({ w, h, vw: w + dw, vh: h + dh, text, view, video });
            assert.ok(L.board.size >= 200, `${id}: board ${L.board.size}`);
            checkBoxes(L, w, h, id);
            if (video) assert.equal(L.h, h, id);
          }
});

test('boxes stay inside and never overlap in a short window with the Transport bar in the sidebar', () => {
  let docked = 0,
    beside = 0;
  for (const [w, h] of [
    [863, 286],
    [863, 407],
    [740, 300],
    [667, 375],
    [667, 300],
    [568, 320],
    [568, 260],
    [769, 257],
  ])
    for (const [name, text] of Object.entries(LC.TEXT_SIZES))
      for (const view of VIEWS)
        for (const video of [false, true]) {
          const id = `${w}x${h} docked ${name} ${view} video=${video}`,
            L = LC.compute({ w, h, vw: w + 8, vh: h, text, view, video, dock: true });
          checkBoxes(L, w, h, id);
          if (L.dock) docked++;
          if (L.bars.side) beside++;
        }
  assert.ok(docked > 100 && beside > 10, `${docked} docked, ${beside} with the player bars beside the board`);
});

// a video in a very short window (a phone held sideways, 568×260): the board gives up its 200 px so the player bars and
// the board's edge stay inside the stage
test('a very short video keeps everything inside', () => {
  for (const [name, text] of Object.entries(LC.TEXT_SIZES))
    for (const view of VIEWS) {
      const L = LC.compute({ w: 568, h: 260, text, view, video: true });
      const id = `${name} ${view}`;
      assert.equal(L.cols, 2, id);
      assert.ok(L.board.size > 0 && L.board.size < 200, `${id}: board ${L.board.size}`);
      assert.ok(L.board.y + L.board.size + L.bars.gap + L.bars.h <= 260 + 0.5, `${id}: bottom bar past the stage`);
    }
});

test('stacking thresholds', () => {
  assert.equal(LC.compute({ w: 1024, h: 690 }).cols, 2);
  assert.equal(LC.compute({ w: 748, h: 958 }).cols, 1); // an iPad upright (768x1024), less the stage's padding and bar
  const s = LC.compute({ w: 844, h: 340 });
  assert.equal(s.cols, 2);
  assert.ok(s.plot === null || s.plot.x >= s.board.x + s.board.size);
});

test('device tiers: smaller screens are tighter', () => {
  const d = LC.compute({ w: 1440, h: 818 }),
    t = LC.compute({ w: 748, h: 958 }),
    f = LC.compute({ w: 900, h: 860 }),
    p = LC.compute({ w: 390, h: 770 });
  assert.deepEqual([d.tier, t.tier, f.tier, p.tier], ['desktop', 'tablet', 'foldable', 'phone']);
  assert.equal(LC.compute({ w: 844, h: 340 }).tier, 'phone'); // held sideways
  assert.ok(p.eval.w < t.eval.w && t.eval.w < d.eval.w);
  assert.ok(p.text < t.text && t.text < d.text);
  assert.ok(p.board.x - p.eval.w < d.board.x - d.eval.w, 'phone margins are thinner');
  // a square foldable keeps the sidebar; a tablet upright stacks
  assert.equal(f.cols, 2);
  assert.equal(t.cols, 1);
});

// a squarish window keeps the sidebar, Analysis and the eval graph filling the height under the board (it stacked,
// for a larger board, until 2026-10-28)
test('a squarish window keeps the sidebar, Analysis and the graph under the board', () => {
  const L = LC.compute({ w: 772, h: 905 });
  assert.equal(L.cols, 2);
  assert.ok(L.analysis.x < L.board.x && L.plot && L.plot.y > L.analysis.y, JSON.stringify([L.analysis, L.plot]));
  // a window just as tall but wide enough for a big board keeps the sidebar
  assert.equal(LC.compute({ w: 1440, h: 818 }).cols, 2);
  assert.equal(LC.compute({ w: 1024, h: 690 }).cols, 2);
});

test('larger text stacks sooner', () => {
  let found = false;
  for (let w = 700; w <= 1100; w++)
    if (LC.compute({ w, h: 800, text: 1 }).cols === 2 && LC.compute({ w, h: 800, text: 1.3 }).cols === 1) found = true;
  assert.ok(found);
});

test('board stops at 900', () => {
  const a = LC.compute({ w: 2560, h: 1400 }),
    b = LC.compute({ w: 1920, h: 1400 });
  assert.equal(a.board.size, 900);
  assert.ok(a.moves.w > b.moves.w);
});

test('video fits the screen', () => {
  const v = LC.compute({ w: 390, h: 770, video: true });
  assert.equal(v.h, 770);
  for (const [k, x] of boxes(v)) assert.ok(x.y + x.h <= 770, k);
  // paused, the panels flow under the board and the page scrolls
  assert.ok(LC.compute({ w: 390, h: 770 }).flow);
});

test('no Game info on a phone held upright', () => {
  for (const view of ['replay', 'free']) {
    assert.equal(LC.compute({ w: 390, h: 770, view }).header, null, view);
    assert.equal(LC.compute({ w: 390, h: 770, view }).moves.order, 0, 'Moves comes first under the board');
    assert.ok(LC.compute({ w: 768, h: 1024, cols: 1, view }).header, "a tablet's one column keeps it: " + view);
    assert.ok(
      LC.compute({ w: 844, h: 390, vw: 844, vh: 390, cols: 2, view }).header,
      'a phone held sideways, two columns: ' + view,
    );
  }
});

test('game and edit views', () => {
  const g = LC.compute({ w: 1440, h: 818, view: 'game' });
  assert.equal(g.eval, null);
  assert.equal(g.plot, null);
  assert.equal(g.header, null, 'no Game info in a game');
  assert.equal(LC.compute({ w: 390, h: 770, view: 'game' }).header, null);
  assert.equal(LC.compute({ w: 390, h: 770, view: 'game', video: true }).header, null);
  const leftW = g.moves.x - 10 - 12;
  assert.ok(Math.abs(g.board.x + g.board.size / 2 - (12 + leftW / 2)) <= 1);
  const e = LC.compute({ w: 390, h: 770, view: 'edit' });
  assert.ok(e.tray.y >= e.board.y + e.board.size);
  assert.ok(e.panel.y >= e.tray.y + e.tray.h);
  assert.equal(e.header, null);
  assert.equal(LC.compute({ w: 1440, h: 818, view: 'edit' }).moves, null);
});

test('hysteresis, by width and by aspect', () => {
  // width rule, on a tablet: the board beside the sidebar is 370 px (its eval bar, margins and gap, and the sidebar at
  // the tablet's 0.95 text, come off the width)
  const w = 370 + 22 + 16 + 8 + 320 * 0.95;
  assert.equal(LC.compute({ w, h: w * 0.7, prevCols: 2 }).cols, 2);
  assert.equal(LC.compute({ w, h: w * 0.7, prevCols: 1 }).cols, 1);
  // aspect rule: a window 1.25 times as tall as wide
  // (a window wide enough for the 900 px board beside the sidebar, so the empty-height rule stays out of it)
  const h = Math.round(1.27 * 1600); // over 1.25, under 1.3
  assert.equal(LC.compute({ w: 1600, h, prevCols: null }).cols, 1);
  assert.equal(LC.compute({ w: 1600, h, prevCols: 2 }).cols, 2);
  const h2 = 1.15 * 1600; // under 1.2 w
  assert.equal(LC.compute({ w: 1600, h: Math.round(1.22 * 1600), prevCols: 1 }).cols, 1);
  assert.equal(LC.compute({ w: 1600, h: h2, prevCols: 1 }).cols, 2);
});

test('video one column: board shrinks first, panels keep a floor', () => {
  // the panels at their preferred heights at least (Moves rounded down to whole lines: up to a line less, which Analysis takes)
  const v = LC.compute({ w: 390, h: 770, video: true }),
    line = 38 * 0.8 * v.text;
  assert.ok(v.comment.h >= 96 - 1 && v.analysis.h >= 120 - 1 && v.moves.h > 96 - line && v.moves.rows >= 1);
  const s = LC.compute({ w: 320, h: 500, video: true });
  assert.ok(s.board.size >= 200);
  for (const k of ['comment', 'analysis', 'moves']) assert.ok(s[k].h >= 48 - 0.5, k);
  // Moves keeps room for its title and one row at every text size, as MoveList draws them (MoveList takes its rows from here)
  for (const [name, text] of Object.entries(LC.TEXT_SIZES)) {
    assert.ok(LC.compute({ w: 390, h: 760, text, video: true }).moves.rows >= 1, `Moves at 390x760 ${name}`);
    const L = LC.compute({ w: 390, h: 770, text, video: true });
    assert.ok(L.board.size >= 200 && L.h === 770, `390x770 ${name}: board ${L.board.size}`);
  }
});

test('cols override and moves rows', () => {
  assert.equal(LC.compute({ w: 1440, h: 818, cols: 1 }).cols, 1);
  const L = LC.compute({ w: 1440, h: 818 });
  // rows: what fits under the title at MoveList's sizes, which are tx() sizes (0.8 × the text): 38 px rows, the panel's
  // padding (2 × 16), title row (15 × 1.4) and its margin (12), and the borders (2, not scaled)
  assert.equal(L.moves.rows, Math.floor((L.moves.h - (0.8 * (2 * 16 + 15 * 1.4 + 12) + 2)) / (38 * 0.8) + 1e-6));
  const big = LC.compute({ w: 1440, h: 818, text: 1.3 });
  assert.equal(
    big.moves.rows,
    Math.floor((big.moves.h - (0.8 * 1.3 * (2 * 16 + 15 * 1.4 + 12) + 2)) / (38 * 0.8 * 1.3) + 1e-6),
  );
  assert.equal(LC.columns({ w: 1440, h: 818 }), 2);
});

// the sidebar keeps 380 px and a gap where the board can stay at 360 px or more beside it
test('the sidebar keeps its width while the board keeps 360 px', () => {
  for (const [w, h, text] of [
    [1024, 690, 1],
    [1100, 900, 1],
    [960, 800, 1],
  ]) {
    const L = LC.compute({ w, h, text });
    assert.equal(L.cols, 2, `${w}x${h}`);
    assert.ok(L.moves.w >= 380 * L.text - 0.5, `${w}x${h} sidebar ${L.moves.w}`);
  }
  for (let w = 700; w <= 1200; w += 5) {
    const L = LC.compute({ w, h: 800 });
    if (L.cols === 2) assert.ok(L.board.size >= 360, `${w}: board ${L.board.size}`);
  }
});

// a narrow, short window (a phone with its keyboard up): paused, the one-column page scrolls, as two columns would
// leave no sidebar; a video, which must fit, keeps two columns there. A phone held sideways at Larger text has room
// for both columns, and keeps them
test('a short window keeps two columns when they fit, or for a video', () => {
  assert.equal(LC.columns({ w: 390, h: 400 }), 1);
  assert.equal(LC.compute({ w: 390, h: 400 }).cols, 1);
  assert.equal(LC.columns({ w: 390, h: 400, video: true }), 2);
  assert.equal(LC.compute({ w: 390, h: 400, video: true }).cols, 2);
  assert.equal(LC.columns({ w: 844, h: 346, text: 1.3 }), 2);
});

test('textScale', () => {
  assert.equal(LC.textScale('Larger'), 1.3);
  assert.equal(LC.textScale('Huge'), 1);
  assert.equal(LC.textScale(undefined), 1);
  assert.equal(LC.textScale('toString'), 1);
});

// the board is never more than half the viewport's longer side: a tablet upright leaves the panels room under it
test('the board stays within half the viewport', () => {
  for (const [w, h, vw, vh] of [
    [768, 975, 768, 1024],
    [1440, 818, 1440, 900],
    [390, 795, 390, 844],
    [844, 346, 844, 390],
    [2560, 1300, 2560, 1440],
  ]) {
    const L = LC.compute({ w, h, vw, vh });
    assert.ok(L.board.size <= 0.5 * Math.max(vw, vh) + 0.5, `${vw}x${vh}: board ${L.board.size}`);
  }
  assert.equal(LC.compute({ w: 768, h: 975, vw: 768, vh: 1024 }).board.size, 512);
});

// Moves stands over Commentary, as wide, in every layout and view, and is never taller than its title and five lines
// (three in one column)
test('Moves sits over Commentary, five lines at most, three in one column', () => {
  const cap = (L) => chromeOf(L) + (L.cols === 1 ? 3 : 5) * 38 * 0.8 * L.text + 0.5;
  for (const [w, h] of [
    [1440, 900],
    [2560, 1400],
    [1024, 690],
    [820, 600],
    [390, 844],
    [768, 1024],
    [844, 390],
    [320, 500],
  ]) {
    for (const text of [1, 1.3])
      for (const video of [false, true])
        for (const view of ['replay', 'free']) {
          const L = LC.compute({ w, h, text, video, view }),
            at = `${w}x${h} text ${text}${video ? ' video' : ''} ${view}`;
          assert.ok(L.moves.h <= cap(L), `${at}: moves ${L.moves.h} over ${cap(L)}`);
          assert.ok(
            Math.abs(L.moves.x - L.comment.x) < 0.5 && Math.abs(L.moves.w - L.comment.w) < 0.5,
            `${at}: not stacked`,
          );
          const gap = L.tier === 'phone' ? 6 : L.tier === 'desktop' ? 10 : 8;
          if (L.flow) assert.ok(L.moves.order < L.comment.order && L.moves.maxRows === 3, `${at}: flow order`);
          // one column: Analysis between Moves and Commentary
          else if (L.cols === 1)
            assert.ok(
              Math.abs(L.analysis.y + L.analysis.h + gap - L.comment.y) < 0.5 &&
                Math.abs(L.moves.y + L.moves.h + gap - L.analysis.y) < 0.5,
              `${at}: not Moves, Analysis, Commentary`,
            );
          else
            assert.ok(Math.abs(L.moves.y + L.moves.h + gap - L.comment.y) < 0.5, `${at}: Commentary not under Moves`);
        }
  }
});

// under 670 px high there is no eval graph; a square-ish two-column window has none either, and its Analysis runs the
// full width under the board; one column puts Commentary at the bottom
test('eval graph height floor, square-ish and portrait layouts', () => {
  assert.equal(LC.compute({ w: 1440, h: 669 }).plot, null);
  assert.ok(LC.compute({ w: 1440, h: 680 }).plot);
  for (const [w, h] of [
    [900, 860],
    [1000, 1000],
    [1280, 1100],
    [1100, 900],
  ])
    for (const video of [false, true]) {
      const L = LC.compute({ w, h, video }),
        at = `${w}x${h}${video ? ' video' : ''}`;
      assert.equal(L.cols, 2, at);
      // the eval graph, if any, under Analysis, the full width, where Analysis keeps 240 px (times text) over it
      if (L.plot)
        assert.ok(
          L.plot.y >= L.analysis.y + L.analysis.h &&
            L.plot.x === L.analysis.x &&
            L.plot.w === L.analysis.w &&
            L.analysis.h >= 240 * L.text - 0.5,
          `${at}: graph ${JSON.stringify(L.plot)}`,
        );
      assert.ok(
        Math.abs(L.analysis.x - L.eval.x) < 0.5 && Math.abs(L.analysis.w - (w - 2 * L.analysis.x)) < 0.5,
        `${at}: analysis not full width`,
      );
      assert.ok(
        L.analysis.y >= L.board.y + L.board.size + L.bars.h && L.analysis.h >= 160 * L.text - 0.5,
        `${at}: analysis ${JSON.stringify(L.analysis)}`,
      );
      assert.ok(L.comment.y + L.comment.h <= L.analysis.y, at);
      // Moves takes 40% of the sidebar's room under the header there (30% elsewhere), up to its five lines
      const room = L.moves.h + L.comment.h,
        cap = chromeOf(L) + 5 * 38 * 0.8 * L.text;
      const line = 38 * 0.8 * L.text;
      assert.ok(
        L.moves.h <= Math.min(cap, 0.4 * room) + 0.5 && L.moves.h > Math.min(cap, 0.4 * room) - line,
        `${at}: moves ${L.moves.h} of ${room}`,
      );
    }
  assert.ok(LC.compute({ w: 1440, h: 900 }).plot); // landscape keeps it
  const p = LC.compute({ w: 390, h: 844 });
  assert.ok(p.moves.order < p.analysis.order && p.analysis.order < p.comment.order);
});

// a placed Moves box (two columns, or a video in one) holds whole lines, none cut off and no part-line of empty room
// under them
test('a placed Moves box holds whole lines', () => {
  const sizes = [
    [1440, 900],
    [1440, 818],
    [1024, 690],
    [1000, 960],
    [900, 860],
    [1280, 520],
    [844, 390],
    [2560, 1400],
    [390, 844],
    [320, 456],
    [435, 940],
    [600, 900],
    [768, 1024],
    [1024, 1366],
  ];
  for (const [w, h] of sizes)
    for (const text of [0.9, 1, 1.15, 1.3])
      for (const video of [false, true]) {
        const L = LC.compute({ w, h, text, video }),
          at = `${w}x${h} text ${text}${video ? ' video' : ''}`;
        if (L.moves.flow) continue;
        const line = 38 * 0.8 * L.text,
          chrome = chromeOf(L);
        const n = (L.moves.h - chrome) / line;
        if (n >= 1 - 1e-6) assert.ok(Math.abs(n - Math.round(n)) < 1e-6, `${at}: ${n} lines`);
      }
});

test('a short window docks the transport bar at the foot of the sidebar', () => {
  for (const [w, h] of [
    [814, 366],
    [844, 390],
    [568, 320],
  ]) {
    const L = LC.compute({ w, h, dock: true }),
      plain = LC.compute({ w, h });
    assert.equal(L.cols, 2);
    assert.equal(L.header, null, 'no header');
    assert.ok(L.board.size > plain.board.size, `${w}x${h}: the board grows`);
    const d = L.dock,
      a = L.analysis;
    assert.equal(d.x, a.x);
    assert.equal(d.w, a.w);
    assert.ok(a.y + a.h <= d.y, 'the bar under the panels');
    assert.ok(
      Math.abs(d.y + d.h - (L.board.y + L.board.size + L.bars.gap + L.bars.h)) < 1,
      'its foot level with the bottom player bar',
    );
    assert.equal(
      LC.compute({ w, h, dock: true, view: 'edit' }).panel.y + LC.compute({ w, h, dock: true, view: 'edit' }).panel.h <=
        d.y,
      true,
    );
  }
  assert.equal(LC.compute({ w: 1440, h: 818 }).dock, null);
});

test('a phone held sideways at full screen hugs the player bars to the board and widens the eval bar', () => {
  for (const [w, h] of [
    [863, 407],
    [844, 390],
  ]) {
    const L = LC.compute({ w, h, dock: true }),
      plain = LC.compute({ w, h });
    assert.equal(L.bars.gap, 1, `${w}x${h}`);
    assert.equal(L.eval.w, 18, `${w}x${h}`);
    assert.equal(plain.eval.w, 14, `${w}x${h}: undocked keeps the phone's bar`);
    assert.ok(L.board.y + L.board.size + L.bars.gap + L.bars.h <= h - 4 + 1e-6, `${w}x${h}: fits`);
  }
  assert.equal(LC.compute({ w: 863, h: 286, dock: true }).bars.side.w > 0, true, 'shorter: the bars beside the board');
  assert.equal(LC.compute({ w: 1440, h: 818, dock: true }).eval.w, 24, 'not on a desktop');
});

test('a very short phone held sideways puts the player bars in a column beside the board', () => {
  for (const text of [1, 1.3]) {
    for (const [w, h] of text > 1
      ? [[863, 286]]
      : [
          [863, 286],
          [740, 300],
          [844, 300],
        ]) {
      const at = `${w}x${h} text ${text}`,
        L = LC.compute({ w, h, text, dock: true }),
        plain = LC.compute({ w, h, text });
      const b = L.board,
        side = L.bars.side;
      assert.ok(side, at);
      assert.equal(L.eval.w, 18, at);
      assert.ok(b.size > plain.board.size, `${at}: the board grows`);
      assert.ok(Math.abs(b.y - 4) < 1e-6 && Math.abs(b.y + b.size - (h - 4)) < 1e-6, `${at}: the whole height`);
      assert.ok(side.x >= b.x + b.size && side.x + side.w < L.moves.x, `${at}: the column between board and sidebar`);
      assert.ok(L.moves.w >= 320 * L.text - 1e-6, `${at}: the sidebar keeps its minimum`);
      assert.ok(Math.abs(L.dock.y + L.dock.h - (b.y + b.size)) < 1e-6, `${at}: the dock's foot level with the board's`);
      assert.ok(2 * L.bars.h + L.bars.gap <= b.size + 1e-6, at);
    }
  }
  // held by its width (a small phone), or not docked, or tall enough: the bars stay over and under the board
  for (const [w, h, dock] of [
    [568, 320, true],
    [667, 300, true],
    [863, 286, false],
    [863, 407, true],
  ])
    assert.equal(LC.compute({ w, h, dock }).bars.side, undefined, `${w}x${h}`);
  assert.equal(LC.compute({ w: 863, h: 286, dock: true, view: 'edit' }).bars.side, undefined, 'not in Edit position');
  assert.equal(LC.compute({ w: 740, h: 300, text: 1.3, dock: true }).bars.side, undefined, '740 wide at Larger text');
  assert.equal(
    LC.compute({ w: 844, h: 300, text: 1.3, dock: true }).bars.side,
    undefined,
    'no room for the whole height',
  );
});

test('a square-ish window keeps two columns, Analysis under the board, while it shrinks in height', () => {
  // 760 px wide windows from 770 down to 642 px high once went to one column part of the way (the room under the board
  // was judged as if the eval graph went there)
  for (let h = 572; h <= 720; h += 4) {
    const L = LC.compute({ w: 740, h });
    assert.equal(L.cols, 2, `740x${h}`);
    assert.ok(
      L.analysis.x < L.board.x && L.analysis.y > L.board.y + L.board.size,
      `740x${h}: Analysis under the board`,
    );
  }
});

test('the eval graph runs under the board wherever that leaves the board its size', () => {
  for (const h of [670, 690]) {
    const L = LC.compute({ w: 910, h });
    assert.ok(
      L.plot && L.plot.x < L.board.x && L.plot.w > L.board.size + L.analysis.w,
      `910x${h}: the graph the full width`,
    );
  }
  // held by the width with less than the graph's 110 px under it (966x680): the graph shrinks to the room, from 80 px
  for (const [w, h] of [
    [966, 680],
    [966, 690],
    [1000, 685],
  ]) {
    const L = LC.compute({ w, h }),
      alone = LC.compute({ w, h, view: 'free' }),
      at = `${w}x${h}`;
    assert.ok(
      L.plot && L.plot.x < L.board.x && L.plot.h >= 80 && L.plot.h <= 110,
      `${at}: under the board ${JSON.stringify(L.plot)}`,
    );
    assert.ok(Math.abs(L.board.size - alone.board.size) < 0.5, `${at}: the board keeps its size`);
    assert.ok(L.plot.y >= L.board.y + L.board.size + L.bars.gap + L.bars.h + 7.5 && L.plot.y + L.plot.h <= h, at);
  }
  // thinner in a viewport under 1181 px wide (the viewport's width, vw, not the stage's): 80 px, as in the sidebar, against 110
  for (const [w, h, ph, vw] of [
    [966, 684, 80],
    [1000, 760, 80],
    [1100, 720, 80],
    [1180, 760, 110, 1212],
    [1149, 760, 80, 1180],
    [1149, 760, 110, 1181],
    [1440, 900, 110],
  ]) {
    const L = LC.compute({ w, h, vw: vw || w });
    assert.ok(L.plot && L.plot.x < L.board.x && L.plot.h === ph, `${w}x${h}: ${JSON.stringify(L.plot)}`);
  }
  const s = LC.compute({ w: 1100, h: 690 }); // held by the height: the graph under it would shrink the board
  assert.ok(s.plot && s.plot.x > s.board.x + s.board.size, 'beside it in the sidebar');
});

test('a tall square-ish window shows the eval graph under Analysis', () => {
  const s = LC.compute({ w: 738, h: 700 }),
    t = LC.compute({ w: 738, h: 800 });
  assert.equal(s.plot, null, 'not while Analysis would be under 240 px');
  assert.ok(
    t.plot && t.plot.y > t.analysis.y + t.analysis.h && t.plot.y + t.plot.h <= 800 && t.plot.w === t.analysis.w,
  );
  assert.equal(LC.compute({ w: 738, h: 800, view: 'free' }).plot, null, 'the replay only');
});

// one desktop breakpoint, the viewport's 1181 px (vw), for LayoutCore and shell.html's @media alike: the stage is
// narrower than the viewport, and judging the tier by it once made a second breakpoint (1024 in CSS, ~1056 here)
test('the desktop tier starts at a 1181 px viewport', () => {
  assert.equal(LC.compute({ w: 1149, h: 818, vw: 1181, vh: 900 }).tier, 'desktop');
  assert.notEqual(LC.compute({ w: 1160, h: 818, vw: 1180, vh: 900 }).tier, 'desktop');
  assert.equal(LC.compute({ w: 1408, h: 818, vw: 1440, vh: 900 }).tier, 'desktop');
  const css = require('fs').readFileSync(require('path').join(__dirname, '../app/shell.html'), 'utf8');
  assert.match(css, /@media \(max-width: 1180px\) \{\n  html \{ font-size/);
  assert.doesNotMatch(css, /max-width: 1023px/);
});

// the phone tier by the viewport too, as shell.html's @media (max-width: 599px), (max-height: 499px) judge it: by the
// stage (narrower, and shorter by the transport bar) a 620x844 or 1000x560 window was a phone in the layout only
test('the phone tier starts under a 600 px wide or 500 px high viewport', () => {
  assert.equal(LC.compute({ w: 576, h: 795, vw: 599, vh: 844 }).tier, 'phone');
  assert.notEqual(LC.compute({ w: 577, h: 795, vw: 600, vh: 844 }).tier, 'phone');
  assert.equal(LC.compute({ w: 992, h: 499, vw: 1000, vh: 499 }).tier, 'phone');
  assert.equal(LC.compute({ w: 980, h: 432, vw: 1000, vh: 500 }).tier, 'tablet');
  assert.equal(LC.compute({ w: 980, h: 492, vw: 1000, vh: 560 }).tier, 'tablet');
  const css = require('fs').readFileSync(require('path').join(__dirname, '../app/shell.html'), 'utf8');
  assert.match(css, /@media \(max-width: 599px\), \(max-height: 499px\) \{\n  html \{ font-size/);
});

// Stage's measures, in order, as Firefox for Android (Firefox Beta on a Xiaomi 23090RA98G) reported them, loaded in
// landscape (777×257, the address bar showing), turned to portrait and back: [area w, area h, viewport w, viewport h].
// Mid-turn it reported innerWidth × innerHeight 763×1470 for the 366×705 viewport; offsets taken from that kept the
// page in one column once turned back, where a reload gives two
test('turning a phone to portrait and back to landscape gives two columns again', () => {
  const off = {};
  let was = null;
  const step = (w, h, vw, vh) => (was = LC.pickColumns({ w, h, vw, vh, was, off }));
  assert.equal(step(757, 194, 777, 257), 2);
  assert.equal(step(769, 257, 777, 257), 2);
  assert.equal(step(358, 705, 366, 705), 1);
  assert.equal(step(358, 656, 366, 705), 1);
  assert.equal(step(769, 209, 777, 257), 2);
  assert.equal(step(769, 257, 777, 257), 2);
  assert.equal(LC.pickColumns({ w: 769, h: 257, vw: 777, vh: 257, was: null }), 2, 'a reload at that size');
});

// MoveList takes its chrome and tightness from LayoutCore, so the two never count the panel differently
test('L.moves.chrome and L.tight are what MoveList draws', () => {
  for (const [w, h, vw, vh] of [
    [1440, 900],
    [390, 844],
    [844, 390],
    [800, 1100],
    [1100, 800],
  ]) {
    const L = LC.compute({ w, h, vw: vw || w, vh: vh || h });
    assert.equal(L.tight, L.tier !== 'desktop' && (L.cols === 1 || L.tier === 'phone'), `${w}×${h}`);
    if (L.moves)
      assert.ok(Math.abs(L.moves.chrome - chromeOf(L)) < 1e-9, `${w}×${h}: ${L.moves.chrome} vs ${chromeOf(L)}`);
  }
});

test('the paused one-column page pins a smaller board once scrolled past it', () => {
  // phone 390×844 (the area 382×803), tablet 768×1024 (760×983)
  for (const [w, h, vw, vh, size, evalX] of [
    [382, 803, 390, 844, 200, 0],
    [760, 983, 768, 1024, 400, null],
  ]) {
    const id = `${vw}×${vh}`;
    const open = LC.compute({ w, h, vw, vh, cols: 1 });
    const L = LC.compute({ w, h, vw, vh, cols: 1, pinned: true });
    assert.ok(!open.pin, `${id}: not pinned unless asked`);
    assert.ok(L.pin, `${id}: pinned`);
    assert.equal(L.board.size, size, `${id}: board`);
    assert.equal(L.eval.w, 18, `${id}: eval bar width`);
    // on a phone from the screen's edge, elsewhere from the panels' edge
    assert.equal(L.eval.x, evalX == null ? L.flow.x : evalX, `${id}: eval bar's edge`);
    assert.equal(L.board.x, L.eval.x + 18 + 4, `${id}: board beside the eval bar`);
    assert.equal(L.pin.h, L.board.y * 2 + size, `${id}: strip around the board`);
    // the player bars stacked beside the board, inside the panels' right edge
    assert.ok(L.bars.side && L.bars.pinned, `${id}: stacked bars`);
    assert.ok(L.bars.side.x >= L.board.x + size && L.bars.side.w >= 140 * L.text, `${id}: bar column`);
    assert.ok(L.bars.side.x + L.bars.side.w <= L.flow.x + L.flow.w + 0.5, `${id}: bar column inside`);
    // the panels keep their places, so the page doesn't move as it pins
    assert.deepEqual(L.flow, open.flow, `${id}: same column`);
    for (const k of ['header', 'moves', 'analysis', 'comment']) assert.deepEqual(L[k], open[k], `${id}: ${k}`);
    // it pins once less of the full board shows than the strip
    const full = open.board.y + open.board.size + open.bars.gap + open.bars.h;
    assert.ok(Math.abs(open.flow.pinAt - (full - L.pin.h)) < 0.5, `${id}: pinAt`);
  }
  // a narrow phone keeps the bars' column its minimum, the board giving way
  const n = LC.compute({ w: 352, h: 760, vw: 360, vh: 800, cols: 1, pinned: true });
  assert.ok(n.board.size < 200 && n.bars.side.w >= 140 * n.text - 0.5, 'narrow phone');
  // no pinning in a video, in Edit position, or where the board would be too small (a phone with its keyboard up)
  assert.ok(!LC.compute({ w: 382, h: 803, vw: 390, vh: 844, cols: 1, video: true, pinned: true }).pin, 'video');
  const edit = LC.compute({ w: 382, h: 803, vw: 390, vh: 844, cols: 1, view: 'edit', pinned: true });
  assert.ok(!edit.pin && edit.flow.pinAt == null, 'edit');
  const kb = LC.compute({ w: 382, h: 300, vw: 390, vh: 340, cols: 1, pinned: true });
  assert.ok(!kb.pin && kb.flow.pinAt == null, 'too short');
  // a game (no eval bar) starts the board where the eval bar would be
  const g = LC.compute({ w: 382, h: 803, vw: 390, vh: 844, cols: 1, view: 'game', pinned: true });
  assert.ok(!g.eval && g.board.x === 0, 'game');
});

// what each column count leaves of the viewport for the stage's area, [width, height] (shell.html: the stage's padding
// and gap and the Transport bar)
const leaves = (vw, vh) => ({
  1: [8, 49],
  2: vw < 600 || vh < 500 ? [20, 63] : vw < 1181 ? [20, 68] : [32, 82],
});

// Stage measures its area and picks the columns; the layout it then draws changes the area, which is measured again
test('the column count settles in every window, from either count', () => {
  let guarded = 0;
  for (let vw = 360; vw <= 1600; vw += 20)
    for (let vh = 300; vh <= 1300; vh += 10)
      for (const text of [1, 1.3])
        for (const from of [1, 2]) {
          const room = leaves(vw, vh),
            area = (cols) => ({ w: vw - room[cols][0], h: vh - room[cols][1], vw, vh, text });
          const run = (next) => {
            const seen = [from];
            for (let i = 0; i < 6; i++) seen.push(next(seen[i]));
            return seen;
          };
          const settled = (seen) => new Set(seen.slice(3)).size === 1;
          const off = {},
            picked = run((was) => LC.pickColumns({ ...area(was), was, off }));
          assert.ok(settled(picked), `${vw}x${vh} text ${text}: ${picked}`);
          // by the size alone some windows switch for good
          if (!settled(run((was) => LC.columns({ ...area(was), prevCols: was })))) guarded++;
        }
  assert.ok(guarded > 0, 'no window here needs the guard');
});

// audit 2026-12-27, L20: Stage forgot it at each Play and Pause, so a window that needs the guard changed layout there
test('Play and Pause keep what each column count left of the window', () => {
  const moved = [];
  let checked = 0;
  for (let vw = 360; vw <= 1600; vw += 20)
    for (let vh = 300; vh <= 1300; vh += 10)
      for (const text of [1, 1.3]) {
        const pick = LC.columnPicker(),
          room = leaves(vw, vh),
          area = (c) => ({ w: vw - room[c][0], h: vh - room[c][1], vw, vh, text });
        // a short window is meant to change: a video keeps two columns there
        const same = (c, prevCols) =>
          LC.columns({ ...area(c), prevCols }) === LC.columns({ ...area(c), prevCols, video: true });
        if (![1, 2].every((c) => same(c, 1) && same(c, 2))) continue;
        checked++;
        let cols = 2;
        const settle = (video) => {
          for (let i = 0; i < 6; i++) cols = pick({ ...area(cols), video });
          return cols;
        };
        const seen = [settle(false), settle(true), settle(false)];
        if (new Set(seen).size > 1) moved.push(`${vw}x${vh} text ${text}: ${seen}`);
      }
  assert.ok(checked > 1000, `${checked} windows checked`);
  assert.deepEqual(moved, []);
});

test('a one-column window stays so while two columns would leave over a quarter of the height empty', () => {
  // not tall for its width, and the board beside the sidebar over 380 px: only the empty height decides
  const at = (prevCols) => LC.columns({ w: 780, h: 595, prevCols });
  assert.equal(at(1), 1);
  assert.equal(at(2), 2);
  assert.equal(at(null), 2);
  assert.equal(LC.columns({ w: 780, h: 560, prevCols: 1 }), 2, 'shorter: less of it empty');
});

test("the export's scale and size: the screen's density, the longer side at most 1920 px, even sides", () => {
  assert.equal(LC.exportScale(800, 600, 2), 2);
  assert.equal(LC.exportScale(1440, 900, 2), 1920 / 1440);
  assert.equal(LC.exportScale(390, 844, 3), 1920 / 844, 'by the height when that is longer');
  assert.equal(LC.exportScale(2560, 1440, 1), 0.75, 'a larger page is scaled down');
  assert.equal(LC.exportScale(800, 600, undefined), 1);
  assert.equal(LC.exportPx(1440, 1920 / 1440), 1920);
  assert.equal(LC.exportPx(391, 1), 390);
  assert.equal(LC.exportPx(390.9, 1.5), 586);
  assert.equal(LC.exportPx(0, 1), 2, 'never nothing');
});

test('dialogStrip: a wide, very short room puts a dialog’s buttons beside its middle', () => {
  assert.equal(LC.dialogStrip({ width: 863, room: 43 }), true, 'Firefox for Android sideways, over Gboard');
  assert.equal(LC.dialogStrip({ width: 844, room: 125 }), true);
  assert.equal(LC.dialogStrip({ width: 863, room: 286 }), false, 'the same phone without its keyboard');
  assert.equal(LC.dialogStrip({ width: 390, room: 150 }), false, 'too narrow for both side by side');
});
test('covered: what the on-screen keyboard hides of a full-screen layer', () => {
  const c = (height, offsetTop = 0, scale = 1) => LC.covered({ height: 844, view: { height, offsetTop, scale } });
  assert.deepEqual(c(844), { top: 0, bottom: 0 });
  assert.deepEqual(c(480), { top: 0, bottom: 364 });
  assert.deepEqual(c(480, 100), { top: 100, bottom: 264 }, 'iOS pans the page up to the field');
  assert.deepEqual(c(480, -20), { top: 0, bottom: 364 }, 'iOS bounces past the top');
  assert.deepEqual(c(790), { top: 0, bottom: 0 }, 'under 100 px is a browser bar, not a keyboard');
  assert.deepEqual(c(422, 50, 2), { top: 0, bottom: 0 }, 'pinch zoom is no keyboard');
  assert.deepEqual(LC.covered({ height: 844, view: null }), { top: 0, bottom: 0 });
});
