// Board helpers shared by the live tests (site.test.cjs, android.test.cjs)
const { arrivals } = require('./serve.cjs');

// the page has rendered and the board has its pieces
const loadedOn = async (page) => {
  await page.locator('.dock-primary').waitFor({ state: 'attached' });
  await page.waitForFunction(() => document.querySelectorAll('img').length >= 32);
};

// The board is where the 32 pieces stand at the start: the union of the piece images' boxes
async function boardBox(page) {
  return page.evaluate(() => {
    const imgs = [...document.querySelectorAll('img')]
      .map((i) => i.getBoundingClientRect())
      .filter((r) => r.width > 10);
    const w = imgs.map((r) => Math.round(r.width)).sort((a, b) => a - b)[Math.floor(imgs.length / 2)];
    const pcs = imgs.filter((r) => Math.abs(r.width - w) < 2);
    const x0 = Math.min(...pcs.map((r) => r.left)),
      y0 = Math.min(...pcs.map((r) => r.top));
    const x1 = Math.max(...pcs.map((r) => r.right)),
      y1 = Math.max(...pcs.map((r) => r.bottom));
    return { n: pcs.length, x0, y0, sq: (x1 - x0) / 8, h: y1 - y0 };
  });
}
// The board and the stage area have held still for STILL_MS and three animation frames: WebKit on GitHub has read a box
// mid-layout (the board sized for the slim bar's area while the area still read the whole window; a drag that found no
// piece). Frames alone passed before a step's pieces had moved at all: its glide (300 ms, GLIDE_MS in app/engine.jsx)
// starts slowly, and the board read then was the one before the move (Chromium in CI, 2026-12-29)
// 15 s, as WebKit without a GPU can draw a frame a second: this took 4.8 s with nothing wrong on the page
const STILL_MS = 250;
const settled = (page, timeout = 15000) =>
  page
    .waitForFunction(
      (stillMs) => {
        const imgs = [...document.querySelectorAll('img')]
          .map((i) => i.getBoundingClientRect())
          .filter((r) => r.width > 10);
        const now = [
          document.querySelector('.stage-area')?.clientHeight,
          ...imgs.map((r) => [r.left, r.top, r.width, r.height].map(Math.round).join(',')),
        ].join(';');
        const seen = window.__settledSeen,
          t = performance.now();
        if (!seen || seen.now !== now) window.__settledSeen = { now, since: t, frames: 0 };
        else return ++seen.frames >= 2 && t - seen.since >= stillMs;
      },
      STILL_MS,
      { polling: 'raf', timeout },
    )
    .finally(() =>
      page.evaluate(() => {
        delete window.__settledSeen;
      }),
    );
const square = (b, name, flipped) =>
  flipped
    ? { x: b.x0 + (7 - (name.charCodeAt(0) - 97) + 0.5) * b.sq, y: b.y0 + (+name[1] - 1 + 0.5) * b.sq }
    : { x: b.x0 + (name.charCodeAt(0) - 97 + 0.5) * b.sq, y: b.y0 + (8 - +name[1] + 0.5) * b.sq };

// A goto or reload that times out says which requests were still loading and for how long: in CI a page sometimes
// never fires load in 30 s, in every browser, and the error alone doesn't say what held it back
const HTML_MS = 15000;
function namePending(page) {
  const loading = new Map();
  page.on('request', (r) => loading.set(r, Date.now()));
  for (const ev of ['requestfinished', 'requestfailed']) page.on(ev, (r) => loading.delete(r));
  // WebKit in CI now and then never gets the page's own HTML from the local server (6 runs from 2026-11-19 to 12-26, also
  // with the server's idle connections kept open; 58 loads in a row didn't show it on a laptop): a goto of a local page
  // with no answer at all after HTML_MS is sent once more, and the log says whether the server ever got the first
  // Firefox in CI once never started a reload (2026-12-29: nothing still loading, and Playwright saw no navigation; 30
  // tries of the same steps on a laptop, 8 with every core busy, didn't show it): a reload that hasn't changed the
  // document after HTML_MS is sent once more too
  const twice = async (what, send, started, again = send) => {
    const before = arrivals.length;
    let timer;
    const first = send();
    first.catch(() => {}); // the second one cuts it off
    try {
      const stuck = await Promise.race([
        first.then(() => false),
        new Promise((ok) => {
          timer = setTimeout(() => ok(!started()), HTML_MS);
        }),
      ]);
      if (!stuck) return await first;
      const got = arrivals.slice(before);
      console.log(
        `${what}: no answer in ${HTML_MS / 1000} s, sent again; the server got ${got.length ? got.join(', ') : 'no request'}`,
      );
      return await again();
    } finally {
      clearTimeout(timer);
    }
  };
  const local = (url) => /^http:\/\/127\.0\.0\.1[:/]/.test(url);
  const goto = page.goto.bind(page),
    reload = page.reload.bind(page);
  page.goto = async (url, ...rest) => {
    if (!local(url)) return goto(url, ...rest);
    let answered = false;
    const onAnswer = (r) => {
      if (r.request().isNavigationRequest() && r.frame() === page.mainFrame()) answered = true;
    };
    page.on('response', onAnswer);
    try {
      return await twice(
        `goto ${url}`,
        () => goto(url, ...rest),
        () => answered,
      );
    } finally {
      page.off('response', onAnswer);
    }
  };
  page.reload = async (...args) => {
    if (!local(page.url())) return reload(...args);
    let changed = false;
    const onNav = (f) => {
      if (f === page.mainFrame()) changed = true;
    };
    page.on('framenavigated', onNav);
    try {
      return await twice(
        `reload ${page.url()}`,
        () => reload(...args),
        () => changed,
        // a second reload fails with the first one it cuts off ("Navigation failed"); a goto doesn't
        () => goto(page.url(), ...args),
      );
    } finally {
      page.off('framenavigated', onNav);
    }
  };
  for (const m of ['goto', 'reload']) {
    const f = page[m].bind(page);
    page[m] = async (...args) => {
      try {
        return await f(...args);
      } catch (e) {
        if (e.name === 'TimeoutError') {
          const now = Date.now(),
            list = [...loading].map(
              ([r, t]) => `${r.url().slice(0, 140)} (${r.resourceType()}, ${Math.round((now - t) / 1000)} s)`,
            );
          // Playwright has already written e.stack, which is what the test runner prints: the note goes in both
          const note = `\nstill loading: ${list.join(', ') || 'nothing'}`,
            was = e.message;
          e.message += note;
          if (typeof e.stack === 'string')
            e.stack = e.stack.includes(was) ? e.stack.replace(was, e.message) : e.message + '\n' + e.stack;
        }
        throw e;
      }
    };
  }
  return page;
}

// An init script: the Stockfish switch on, as most tests need it (its default is off since 2026-11-11). It seeds the
// settings store when empty, and adds sfOn: true to a test's own write of the store that leaves sfOn out, so a test
// seeding other settings needn't repeat it; a test that sets sfOn itself keeps its value
const engineOn = () => {
  try {
    const KEY = 'chess-video.tweaks.v1',
      set = Storage.prototype.setItem;
    Storage.prototype.setItem = function (k, v) {
      if (this === window.localStorage && k === KEY) {
        try {
          const o = JSON.parse(v);
          if (o && typeof o === 'object' && !('sfOn' in o)) v = JSON.stringify({ ...o, sfOn: true });
        } catch (e) {}
      }
      return set.call(this, k, v);
    };
    if (!localStorage.getItem(KEY)) localStorage.setItem(KEY, '{}');
  } catch (e) {}
};
// Stockfish's verdict on the viewer's own move ("Your move · Stockfish's choice", "· 35 cp vs …"), once it shows: its
// line of the page. "Can't run here" and "stopped" end the wait too, but as a failure: an engine that never ran rated nothing
const VERDICT = /your move · .*(stockfish’s choice|cp vs|as good as|can’t run here|stopped)/i;
const rated = async (page, timeout = 45000) => {
  const said = await page.waitForFunction(
    (re) => (document.body.innerText.match(new RegExp(re, 'i')) || [])[0],
    VERDICT.source,
    { timeout },
  );
  const line = await said.jsonValue();
  if (/can’t run here|stopped/i.test(line)) throw new Error('Stockfish rated nothing: ' + line);
  return line;
};

module.exports = { loadedOn, boardBox, settled, square, namePending, engineOn, rated };
