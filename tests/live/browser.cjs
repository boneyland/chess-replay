// Launching the browsers and opening pages in them, for the live tests that drive them with Playwright (site.test.cjs,
// online.test.cjs). The environment variables that pick the browsers are described in site.test.cjs
const assert = require('node:assert/strict');
const { execSync } = require('child_process');
const fs = require('fs'),
  path = require('path');
const pw = (() => {
  try {
    return require('playwright');
  } catch (e) {
    return require(path.join(execSync('npm root -g').toString().trim(), 'playwright'));
  }
})();
const { loadedOn, namePending, engineOn } = require('./board.cjs');

const PROXY_CA = !!process.env.CCR_AGENT_PROXY_ENABLED;
const firstFile = (...files) => files.find((f) => f && fs.existsSync(f));
const FIREFOX_PREFS = { 'ui.useOverlayScrollbars': 1 };
const LAUNCH = {
  chromium: () =>
    pw.chromium.launch({
      channel: process.env.CHROMIUM_CHANNEL,
      executablePath:
        process.env.CHROMIUM_PATH || (process.env.CHROMIUM_CHANNEL ? undefined : firstFile('/usr/bin/google-chrome')),
    }),
  // overlay scrollbars, as a desktop Firefox with "Always show scrollbars" off draws them: Playwright's fresh profile
  // otherwise takes 12 px for classic ones, which narrows the layout and shows in every screenshot
  firefox: () =>
    process.env.FIREFOX_PATH === 'playwright'
      ? pw.firefox.launch({ firefoxUserPrefs: FIREFOX_PREFS })
      : pw.firefox.launch({
          channel: 'moz-firefox',
          executablePath: process.env.FIREFOX_PATH || firstFile('/usr/bin/firefox-devedition', '/usr/bin/firefox'),
          firefoxUserPrefs: FIREFOX_PREFS,
        }),
  webkit: () => pw.webkit.launch(),
};
const IPHONE = {
  userAgent: pw.devices['iPhone 13'].userAgent,
  deviceScaleFactor: pw.devices['iPhone 13'].deviceScaleFactor,
};

// every page open() gave the running subtest, for the check after it (checkErrors)
const opened = [];
// known (set on what open() returned): a pattern for the errors a subtest means to cause
const checkErrors = (gs) => {
  const errs = gs.flatMap((g) => (g.closed || g.errors.splice(0)).filter((e) => !(g.known && g.known.test(e))));
  assert.deepEqual(errs, [], 'errors on the page during this subtest');
};
// opts: the context's options, newViewer: true for a page with no settings stored (the Stockfish switch left at its
// default), and in: what open() gave before, whose context gets another tab
async function open(browser, viewport, opts) {
  const { newViewer, in: other, ...ctxOpts } = opts || {};
  if (other) return openTab(other.ctx, browser);
  const ctx = await browser.newContext({
    viewport,
    ...(PROXY_CA && browser.browserType().name() === 'firefox' ? { ignoreHTTPSErrors: true } : {}),
    ...ctxOpts,
  });
  const cdn = process.env.LIVE_CDN_DIR;
  if (cdn)
    await ctx.route('https://cdnjs.cloudflare.com/ajax/libs/**', (r) => {
      const m = r
        .request()
        .url()
        .match(/\/(react|react-dom)\/18\.3\.1\/umd\/([\w.-]+)$/);
      return m
        ? r.fulfill({ path: path.join(cdn, m[1], 'package', 'umd', m[2]), contentType: 'text/javascript' })
        : r.continue();
    });
  // the Stockfish switch on (off by default), unless a test sets sfOn itself
  if (!newViewer) await ctx.addInitScript(engineOn);
  // whatever the page's Content-Security-Policy blocks is an error, whether or not the browser logs it
  await ctx.addInitScript(() =>
    document.addEventListener('securitypolicyviolation', (e) =>
      console.error(`CSP blocked ${e.blockedURI || 'inline'} (${e.effectiveDirective})`),
    ),
  );
  return openTab(ctx, browser);
}

// a tab in a context open() made
async function openTab(ctx, browser) {
  const page = namePending(await ctx.newPage());
  const errors = [];
  // where an error came from, so a failure in CI says which file. WebKit reports a reload that cuts off an engine worker
  // still loading as errors: the wasm fetch "due to access control checks", and unhandled rejections raised in
  // stockfish.js's glue, whose wording varies ("Load failed", "Maximum call stack size exceeded"). Those are left out
  // there: the page did nothing wrong, and an engine that really can't load fails the tests of its verdicts. The wasm
  // fetch cut off can also arrive as a page error (the HEAD check before an engine starts, whose rejection the page handles),
  // whose message WebKit can hand Playwright cut short at the URL's colon (the whole sentence is then in its stack). The
  // dead-position prover's worker (chasolver.wasm) is cut off the same way by a reload while it loads (CI, 2026-11-08).
  // The files carry the deploy's version (?v=, window.siteFile) and a glue script its wasm's URL after a #, so both
  // patterns allow a query and fragment: without that, nothing matched from #232 on and WebKit jobs failed at random.
  // The worker's own script can be cut off too, logged as "Cannot load …stockfish-19-lite.js?v=… due to access control
  // checks." (PR 285's CI, 2026-11-22, a reload in Back to the loaded game)
  const webkit = browser.browserType().name() === 'webkit';
  const wasmCut = (text) =>
    /(Fetch API c|C)annot load \S+\/(stockfish-[\w-]+|chasolver)\.(wasm|js)(\?\S*)? due to access control checks\./.test(
      text,
    );
  const cutOff = (m) =>
    webkit &&
    ((wasmCut(m.text()) && /^(Fetch API|Cannot load)/.test(m.text())) ||
      (/^Unhandled Promise Rejection: /.test(m.text()) && /\/stockfish-[\w-]+\.js([?#].*)?$/.test(m.location().url)));
  page.on('console', (m) => {
    if (m.type() === 'error' && !cutOff(m))
      errors.push(m.text() + (m.location().url ? ` (${m.location().url}:${m.location().lineNumber})` : ''));
  });
  page.on('pageerror', (e) => {
    if (!(webkit && wasmCut(`${e.message} ${e.stack || ''}`)))
      errors.push(e.message + (e.stack ? ' ' + e.stack.split('\n').slice(0, 3).join(' | ') : ''));
  });
  const g = { ctx, page, errors };
  // the errors up to the context's close: WebKit logs what the close itself cuts off
  const close = ctx.close.bind(ctx);
  ctx.close = (...a) => {
    if (!g.closed) g.closed = [...errors];
    return close(...a);
  };
  opened.push(g);
  return g;
}

// The first page in a fresh WebKit on Linux gets no animation frames for 6–8 s, its timers running all the while and
// Stockfish on or off; the next pages are fine. Whichever test ran first then timed out waiting for the board to settle
// (CI, 2026-12-28), so a page of its own takes that wait: until ten frames in a row come less than half a second apart
async function warmUp(browser, base) {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  try {
    const page = await ctx.newPage();
    await page.goto(base, { waitUntil: 'load' });
    await loadedOn(page);
    await page.waitForFunction(
      () => {
        const now = performance.now(),
          w = (window.__warm = window.__warm || { last: now, n: 0 });
        w.n = now - w.last < 500 ? w.n + 1 : 0;
        w.last = now;
        return w.n > 10;
      },
      null,
      { polling: 'raf', timeout: 30000 },
    );
  } catch (e) {
    console.log(`warming WebKit up: ${e.message.split('\n')[0]}`); // the tests still run, and say what is wrong
  } finally {
    await ctx.close();
  }
}

module.exports = { LAUNCH, IPHONE, open, opened, checkErrors, warmUp };
