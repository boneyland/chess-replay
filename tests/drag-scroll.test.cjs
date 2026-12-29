// Drag to scroll (app/drag-scroll.js) in a vm with a fake window: its listeners, a scrolling box and a clock the test sets
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'),
  path = require('path'),
  vm = require('vm');
const SRC = fs.readFileSync(path.join(__dirname, '..', 'app', 'drag-scroll.js'), 'utf8');

// calm: the system asks for reduced motion
function load({ calm = false } = {}) {
  const on = {},
    frames = [];
  let now = 1000;
  class Element {
    constructor() {
      this.parentElement = null;
      this.isConnected = true;
      this.scrollLeft = 0;
      this.scrollTop = 0;
      this.events = [];
    }
    closest() {
      return null;
    }
    getBoundingClientRect() {
      return { width: 300, height: 400 };
    }
    setPointerCapture() {}
    dispatchEvent(e) {
      this.events.push(e.type);
    }
  }
  // a list that scrolls up and down
  const box = Object.assign(new Element(), {
    offsetWidth: 300,
    offsetHeight: 400,
    clientWidth: 300,
    clientHeight: 400,
    scrollWidth: 300,
    scrollHeight: 4000,
    overflowY: 'auto',
  });
  const win = {
    Element,
    Event: class {
      constructor(type) {
        this.type = type;
      }
    },
    addEventListener: (type, fn) => (on[type] = on[type] || []).push(fn),
    matchMedia: (q) => ({ matches: calm && q === '(prefers-reduced-motion: reduce)' }),
    getComputedStyle: (el) => ({ overflowX: 'visible', overflowY: el.overflowY || 'visible' }),
    requestAnimationFrame: (fn) => frames.push(fn),
    cancelAnimationFrame: () => {},
    setTimeout: (fn) => fn(),
    performance: { now: () => now },
    document: { documentElement: { style: {} } },
  };
  win.window = win;
  vm.runInNewContext(SRC, win);
  const fire = (type, e) => (on[type] || []).forEach((fn) => fn({ preventDefault() {}, ...e, type }));
  return {
    box,
    frames,
    fire,
    at: (t) => (now = t),
    root: win.document.documentElement,
    DragScroll: win.DragScroll,
    // the left button is down except at the let-go
    ptr: (type, y, extra) =>
      fire(type, {
        pointerId: 1,
        pointerType: 'mouse',
        clientX: 10,
        clientY: y,
        buttons: type === 'pointerup' ? 0 : 1,
        ...extra,
      }),
  };
}

// runs the glide's frames 16 ms apart, at most n of them; how many ran
function runFrames(d, from, n) {
  let i = 0;
  for (; i < n && d.frames.length; i++) d.frames.shift()(from + 16 * (i + 1));
  return i;
}

test('a drag scrolls the box and a let-go while moving glides on, then stops', () => {
  const d = load();
  d.ptr('pointerdown', 300, { button: 0, target: d.box });
  d.at(1010);
  d.ptr('pointermove', 290);
  d.at(1020);
  d.ptr('pointermove', 250);
  assert.equal(d.box.scrollTop, 50);
  d.at(1025);
  d.ptr('pointerup', 250);
  assert.ok(d.DragScroll.gliding(d.box));
  const ran = runFrames(d, 1025, 2000);
  assert.ok(ran < 2000, 'the glide ends');
  assert.ok(d.box.scrollTop > 50);
  assert.ok(!d.DragScroll.gliding(d.box));
  assert.deepEqual(d.box.events, ['dragscroll-end']);
});

// audit 2026-11-27: the let-go speed divided by the time between the drag's last two points, which can be 0 (a coarse
// clock, e.g. Firefox's): NaN never fell under the glide's stopping speed, so the glide never ended (nor BoardGroup's
// settle after it), and a move with 0 ms gave a full-speed fling
test('a let-go whose last two points share a time does not glide forever or fling', () => {
  for (const [y1, y2] of [
    [300, 300],
    [300, 240],
  ]) {
    const d = load();
    d.ptr('pointerdown', 400, { button: 0, target: d.box });
    d.at(1000);
    d.ptr('pointermove', 300); // the drag's points 200 ms before: dropped from the speed's window
    d.at(1200);
    d.ptr('pointermove', y1);
    d.ptr('pointermove', y2); // the same millisecond
    const top = d.box.scrollTop;
    d.ptr('pointerup', y2);
    const ran = runFrames(d, 1200, 2000);
    assert.ok(ran < 2000, `the glide ends (${y1} → ${y2})`);
    assert.ok(!d.DragScroll.gliding(d.box));
    assert.ok(Number.isFinite(d.box.scrollTop), 'no NaN scroll');
    assert.ok(d.box.scrollTop - top < 100, `no full-speed fling (${d.box.scrollTop - top} px)`);
  }
});

// audit 2026-12-27, L21: a button let go where the page doesn't hear it (another window) left the drag on, and moves with
// no button down went on scrolling
test('a move with no button down ends a drag whose let-go never came', () => {
  const d = load();
  d.ptr('pointerdown', 300, { button: 0, target: d.box });
  d.at(1010);
  d.ptr('pointermove', 250);
  assert.equal(d.box.scrollTop, 50);
  assert.equal(d.root.style.cursor, 'grabbing');
  d.at(1020);
  d.ptr('pointermove', 200, { buttons: 0 });
  assert.equal(d.box.scrollTop, 50, 'no more scrolling');
  assert.equal(d.root.style.cursor, '');
  assert.ok(!d.DragScroll.gliding(d.box), 'and no glide');
  // the right button held is no drag either, and a press not yet moved is forgotten too
  d.ptr('pointerdown', 300, { button: 0, target: d.box });
  d.ptr('pointermove', 299, { buttons: 2 });
  d.ptr('pointermove', 200);
  assert.equal(d.box.scrollTop, 50);
});

// a drag let go while moving, as the first test's, which glides
function fling(d, end = 'pointerup') {
  d.ptr('pointerdown', 300, { button: 0, target: d.box });
  d.at(1010);
  d.ptr('pointermove', 290);
  d.at(1020);
  d.ptr('pointermove', 250);
  assert.equal(d.box.scrollTop, 50, 'the drag itself scrolls');
  d.at(1025);
  d.ptr(end, 250);
}

test('under reduced motion a drag scrolls but never glides on', () => {
  const d = load({ calm: true });
  fling(d);
  assert.ok(!d.DragScroll.gliding(d.box));
  assert.equal(d.frames.length, 0);
  assert.equal(d.box.scrollTop, 50);
});

test('a drag the browser cancels stops where it is, with no glide', () => {
  const d = load();
  fling(d, 'pointercancel');
  assert.ok(!d.DragScroll.gliding(d.box));
  assert.equal(d.frames.length, 0);
  assert.equal(d.box.scrollTop, 50);
  assert.equal(d.root.style.cursor, '');
});

test('only the left mouse button drags: not another button, nor a finger, which scrolls by itself', () => {
  for (const press of [
    { button: 1, buttons: 5 },
    { button: 2, buttons: 3 },
    { button: 0, pointerType: 'touch' },
  ]) {
    const d = load();
    d.ptr('pointerdown', 300, { target: d.box, ...press });
    d.at(1010);
    // the left button is held in these moves, so only the press itself says it is no drag
    d.ptr('pointermove', 250, { buttons: press.buttons || 1 });
    assert.equal(d.box.scrollTop, 0, JSON.stringify(press));
  }
});
