const test = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync } = require('child_process');
const fs = require('fs'),
  path = require('path');
require('./load.cjs'); // sets window
const ROOT = path.join(__dirname, '..');

// The sample game the page opens with: its PGN, analysis and commentary all come from separate units
test('the built page defines the sample game, its analysis and its commentary', () => {
  execFileSync(process.execPath, [path.join(ROOT, 'build.cjs')], { cwd: ROOT });
  const page = fs.readFileSync(path.join(ROOT, 'out', 'site', 'chess-game-video.html'), 'utf8');
  for (const name of ['SAMPLE_PGN', 'SAMPLE_ANALYSIS', 'SAMPLE_NOTES'])
    assert.match(page, new RegExp('window\\.' + name + ' = '), name);
});

test('the sample commentary has an intro and comments on moves', () => {
  require(path.join(ROOT, 'src', 'game-data.js'));
  assert.match(window.SAMPLE_NOTES, /^\[INTRO\]\n/);
  assert.ok((window.SAMPLE_NOTES.match(/^\[\d+\] /gm) || []).length >= 5);
});

// String.replace would expand $' or $& in a script; the page must carry each plain unit's code as written (less its
// comments, which build-js.cjs drops)
test('the built page inlines the plain units verbatim', () => {
  const { plain } = require(path.join(ROOT, 'build-js.cjs'));
  const page = fs.readFileSync(path.join(ROOT, 'out', 'site', 'chess-game-video.html'), 'utf8');
  // from build.cjs's own list: the scripts it reads as they are (the .jsx ones are compiled, and the made-up units have
  // no file)
  const src = fs.readFileSync(path.join(ROOT, 'build.cjs'), 'utf8'),
    list = src.slice(src.indexOf('const units = ['), src.indexOf('\n];', src.indexOf('const units = [')));
  const units = [...list.matchAll(/^ {2}\['[\w-]+\.js', read\(path\.join\((app|src), '([\w-]+\.js)'\)\)\],$/gm)].map(
    (m) => `${m[1]}/${m[2]}`,
  );
  const named = [...list.matchAll(/read\(path\.join\((?:app|src), '[\w-]+\.js'\)\)/g)];
  assert.equal(units.length, named.length, 'every plain script build.cjs reads is checked');
  assert.ok(units.includes('app/chess-core.js') && units.length > 30, units.join(' '));
  for (const u of units) {
    const code = plain(fs.readFileSync(path.join(ROOT, u), 'utf8'), path.basename(u));
    assert.ok(page.includes(code), u);
  }
});

// The page keeps a Hugging Face token in localStorage, so no CDN script may run unchecked
test('every script from a CDN is pinned by an integrity hash', () => {
  const page = fs.readFileSync(path.join(ROOT, 'out', 'site', 'chess-game-video.html'), 'utf8');
  const tags = page.match(/<script\b[^>]*\ssrc="https:[^"]*"[^>]*>/g) || [];
  assert.ok(tags.length >= 2);
  for (const tag of tags) assert.match(tag, /\sintegrity="sha384-[\w+/=]+"\s+crossorigin="anonymous"/, tag);
  // an import() can't be pinned, so ES modules come from the site
  assert.doesNotMatch(page, /https:\/\/[^'"\s]+\.mjs/);
  assert.match(page, /\.integrity = EXPORT_LIBS\.html2canvasHash/);
});

// an injected inline script doesn't run: the policy allows each of the page's own by its hash, and none other
test('the page has a Content-Security-Policy listing a hash for each inline script', () => {
  const page = fs.readFileSync(path.join(ROOT, 'out', 'site', 'chess-game-video.html'), 'utf8');
  const csp = page.match(/<meta http-equiv="Content-Security-Policy" content="([^"]+)">/)[1];
  assert.ok(page.indexOf(csp) < page.indexOf('<script'), 'the policy comes before any script');
  const scriptSrc = csp.split('; ').find((d) => d.startsWith('script-src '));
  assert.doesNotMatch(scriptSrc, /'unsafe-inline'|'unsafe-eval'/);
  const inline = [...page.matchAll(/<script>([\s\S]*?)<\/script>/g)];
  assert.ok(inline.length > 10);
  for (const m of inline)
    assert.ok(scriptSrc.includes(`'sha256-${require('crypto').createHash('sha256').update(m[1]).digest('base64')}'`));
  assert.doesNotMatch(
    page,
    /<script\b(?![^>]*\ssrc=)[^>]+>/,
    'every inline script is a plain <script>, so its hash is listed',
  );
});

// a script on a CDN runs only if it is one the page names: a whole host would let any package there run
test('the policy allows CDN scripts by their exact URLs, not their hosts', () => {
  const page = fs.readFileSync(path.join(ROOT, 'out', 'site', 'chess-game-video.html'), 'utf8');
  const scriptSrc = page
    .match(/<meta http-equiv="Content-Security-Policy" content="([^"]+)">/)[1]
    .split('; ')
    .find((d) => d.startsWith('script-src '));
  const hosts = scriptSrc.split(' ').filter((s) => /^https:/.test(s));
  for (const h of hosts) assert.match(h, /^https:\/\/[^/]+\/.+\.js$/, h);
  for (const u of [...page.matchAll(/<script src="([^"]+)"/g)].map((m) => m[1])) assert.ok(hosts.includes(u), u);
  assert.ok(
    hosts.some((h) => h.includes('html2canvas-pro')),
    "the export's library too",
  );
});

// The live tests replace the page's fetch for these services, so a host missing from the policy would show nowhere else.
// Every https origin the page's code names (comments dropped) is either one it talks to, in connect-src, or one it only
// links to: a new one fails here until it is put in API_HOSTS (build.cjs) or, for a link, below
test('the policy lets the page reach every service its code talks to', () => {
  const { loadUnit } = require('./load.cjs');
  const { jsx, plain } = require(path.join(ROOT, 'build-js.cjs'));
  const page = fs.readFileSync(path.join(ROOT, 'out', 'site', 'chess-game-video.html'), 'utf8');
  const connect = page
    .match(/<meta http-equiv="Content-Security-Policy" content="([^"]+)">/)[1]
    .split('; ')
    .find((d) => d.startsWith('connect-src '))
    .split(' ');
  const LINKS = [
    'https://chess-replay.onrender.com',
    'https://creativecommons.org',
    'https://github.com',
    'https://polyformproject.org',
    'https://www.apache.org',
    'https://www.gnu.org',
  ];
  // data the page shows as links: where the piece sets and the music come from
  const CREDITS = ['piece-sets.js', 'music-core.js', 'sample-analysis.js'];
  const app = path.join(ROOT, 'app'),
    found = new Map();
  for (const f of fs.readdirSync(app).filter((f) => /\.jsx?$/.test(f) && f !== 'sw.js' && !CREDITS.includes(f))) {
    const code = (/x$/.test(f) ? jsx : plain)(fs.readFileSync(path.join(app, f), 'utf8'), f);
    for (const [u] of code.matchAll(/https:\/\/[a-z0-9-]+(\.[a-z0-9-]+)+/gi)) found.set(u, f);
  }
  for (const [u, f] of found)
    assert.ok(connect.includes(u) || LINKS.includes(u), `${u} (${f}) is in neither connect-src nor the links`);
  // the services themselves, by name: a scan that found nothing would pass the loop above
  loadUnit('chess-core.js');
  loadUnit('lichess-core.js');
  const L = window.LichessCore,
    START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
  const asked = [
    L.tablebaseUrl(START),
    L.cloudUrl(START, 1),
    L.explorerUrl(START, {}),
    'https://huggingface.co/oauth/token',
    'https://boneyland-queen-pawn-8.hf.space/gradio_api',
    'https://unpkg.com/stockfish',
  ].map((u) => new URL(u).origin);
  for (const o of asked) {
    assert.ok(connect.includes(o), o + ' in connect-src');
    assert.ok(found.has(o), o + " in the page's code");
  }
});

// Online play's room server: the site's, the one the PR previews share, or one run on this machine (server/test/local.js)
test('each build talks to its own room server only', () => {
  const LIVE = 'chess-replay-rooms.boneyland.workers.dev',
    TEST = 'chess-replay-rooms-test.boneyland.workers.dev';
  const built = (RENDER_EXTERNAL_URL) => {
    const env = { ...process.env, RENDER_EXTERNAL_URL };
    if (!RENDER_EXTERNAL_URL) delete env.RENDER_EXTERNAL_URL;
    execFileSync(process.execPath, [path.join(ROOT, 'build.cjs')], { cwd: ROOT, env });
    const page = fs.readFileSync(path.join(ROOT, 'out', 'site', 'chess-game-video.html'), 'utf8');
    return [
      page.match(/^window\.ROOMS_URL = '([^']*)';$/m)[1],
      page
        .match(/connect-src ([^;"]+)/)[1]
        .split(' ')
        .filter((h) => /workers\.dev|127\.0\.0\.1|^wss?:/.test(h)),
    ];
  };
  try {
    assert.deepEqual(built('https://chess-replay.onrender.com'), [
      `https://${LIVE}`,
      [`https://${LIVE}`, `wss://${LIVE}`],
    ]);
    assert.deepEqual(built('https://chess-replay-pr-324.onrender.com'), [
      `https://${TEST}`,
      [`https://${TEST}`, `wss://${TEST}`],
    ]);
    for (const other of ['https://example.com', 'https://chess-replay-pr-1.onrender.com.example.com'])
      assert.deepEqual(built(other), ['', []]);
  } finally {
    assert.deepEqual(built(), ['http://127.0.0.1:8788', ['http://127.0.0.1:8788', 'ws://127.0.0.1:8788']]);
  }
});

test('render.yaml lets no other site frame the page', () => {
  const yaml = fs.readFileSync(path.join(ROOT, 'render.yaml'), 'utf8');
  const h = Object.fromEntries(
    [...yaml.matchAll(/- path: \/\*\n\s+name: (.+)\n\s+value: (.+)/g)].map((m) => [m[1].trim(), m[2].trim()]),
  );
  assert.equal(h['Content-Security-Policy'], "frame-ancestors 'self'");
  assert.equal(h['X-Frame-Options'], 'SAMEORIGIN');
});

// The Lichess sound sets are served next to the page, one MP3 per sound, and the service worker keeps them all
test('the built site serves the five Lichess sound sets as MP3s where Sfx.soundUrl names them, kept by sw.js', () => {
  const { loadUnit } = require('./load.cjs');
  loadUnit('sfx-core.js');
  const X = window.Sfx,
    site = path.join(ROOT, 'out', 'site');
  const page = fs.readFileSync(path.join(site, 'chess-game-video.html'), 'utf8');
  assert.doesNotMatch(page, /SFX_DATA/, 'no sounds inlined in the page');
  const LOCAL = JSON.parse(fs.readFileSync(path.join(site, 'sw.js'), 'utf8').match(/^const LOCAL = (\[.*?\]);/m)[1]);
  const sets = X.SETS.filter((s) => s !== 'Wood');
  assert.deepEqual(sets.map((s) => X.SET_DIR[s]).sort(), ['futuristic', 'lisp', 'nes', 'piano', 'sfx']);
  for (const set of sets)
    for (const kind of X.KINDS) {
      const url = X.soundUrl(set, kind),
        b = fs.readFileSync(path.join(site, url));
      // an ID3 tag, or (lisp) straight into an MPEG audio frame
      assert.ok(b.subarray(0, 3).toString() === 'ID3' || (b[0] === 0xff && (b[1] & 0xe0) === 0xe0), url);
      assert.ok(b.equals(fs.readFileSync(path.join(ROOT, 'vendor', url))), url + ' is the vendored file');
      assert.ok(LOCAL.includes(url), url + ' kept by sw.js');
    }
  assert.equal(LOCAL.filter((f) => f.startsWith('sounds/')).length, sets.length * X.KINDS.length);
});

// cburnett is in the page; the other piece sets are served next to it and kept by sw.js only as they're drawn
test('the built site serves every piece set but cburnett as SVGs where PieceSets.url names them, not kept at install', () => {
  const { loadUnit } = require('./load.cjs');
  loadUnit('piece-sets.js');
  const P = window.PieceSets,
    site = path.join(ROOT, 'out', 'site');
  const LOCAL = JSON.parse(fs.readFileSync(path.join(site, 'sw.js'), 'utf8').match(/^const LOCAL = (\[.*?\]);/m)[1]);
  for (const s of P.SETS.slice(1))
    for (const p of P.PIECES) {
      const url = P.url(s.id, p);
      const served = fs.readFileSync(path.join(site, url), 'utf8'),
        own = fs.readFileSync(path.join(ROOT, 'vendor', url), 'utf8'),
        tag = served.match(/<svg[^>]*>/)[0];
      // Firefox 162 and older draw an <svg> with no size on a canvas as 300×150, so an export's pieces were half as wide
      assert.ok(/ width="/.test(tag) && / height="/.test(tag), url + ' has a size');
      const added = / width="/.test(own.match(/<svg[^>]*>/)[0]) ? '' : / width="[\d.]+" height="[\d.]+"/;
      assert.equal(served.replace(added, ''), own, url + ' is the vendored file, with a size where it had none');
    }
  assert.equal(LOCAL.filter((f) => f.startsWith('pieces/')).length, 0);
});

// the flat boards are colours in the page; the picture boards and the picker's tiles are served next to it
test('the built site serves the boards where BoardThemes.url and .thumb name them, not kept at install', () => {
  const { loadUnit } = require('./load.cjs');
  loadUnit('board-themes.js');
  const B = window.BoardThemes,
    site = path.join(ROOT, 'out', 'site');
  const LOCAL = JSON.parse(fs.readFileSync(path.join(site, 'sw.js'), 'utf8').match(/^const LOCAL = (\[.*?\]);/m)[1]);
  for (const url of B.THEMES.flatMap((t) => [B.url(t.id), B.thumb(t.id)]).filter(Boolean)) {
    // the one SVG gets a size, as the pieces do (Firefox 162 and older)
    const served = fs.readFileSync(path.join(site, url)),
      own = fs.readFileSync(path.join(ROOT, 'vendor', url));
    if (url.endsWith('.svg')) {
      assert.match(served.toString(), /<svg [^>]*width="8" height="8"/);
      assert.equal(served.toString().replace(' width="8" height="8"', ''), own.toString());
    } else assert.ok(served.equals(own), url + ' is the vendored file');
  }
  assert.equal(LOCAL.filter((f) => f.startsWith('boards/')).length, 0);
});

// an unmatched } in the page's stylesheet makes the browser drop the rule after it (it once hid the drop overlay)
test('the page stylesheet opens and closes its braces in pairs', () => {
  const css = fs
    .readFileSync(path.join(ROOT, 'app', 'shell.html'), 'utf8')
    .match(/<style>([\s\S]*?)<\/style>/)[1]
    .replace(/\/\*[\s\S]*?\*\//g, '');
  let depth = 0;
  css.split('\n').forEach((line, n) => {
    for (const ch of line) {
      depth += ch === '{' ? 1 : ch === '}' ? -1 : 0;
      assert.ok(depth >= 0, `unmatched } on line ${n + 1} of the <style>: ${line.trim()}`);
    }
  });
  assert.equal(depth, 0, 'unclosed {');
});

// the page carries its own tab title and link preview
test('the page has a description, a preview title and an icon', () => {
  const head = fs.readFileSync(path.join(ROOT, 'out', 'site', 'chess-game-video.html'), 'utf8').split('</head>')[0];
  assert.match(head, /<meta name="description" content="[^"]{40,}">/);
  assert.match(head, /<meta property="og:title" content="Chess Replay">/);
  assert.match(head, /<link rel="icon" href="data:image\/svg\+xml,/);
});

// link previews: an absolute og:image URL ending in the 1653×944 PNG written next to the page
test('the page has a large link-preview image', () => {
  const site = path.join(ROOT, 'out', 'site');
  const head = fs.readFileSync(path.join(site, 'chess-game-video.html'), 'utf8').split('</head>')[0];
  assert.match(head, /<meta property="og:image" content="https:\/\/[^"/]+\/og-image\.png">/);
  assert.match(head, /<meta name="twitter:card" content="summary_large_image">/);
  const b = fs.readFileSync(path.join(site, 'og-image.png'));
  assert.equal(b.subarray(1, 4).toString(), 'PNG');
  assert.equal(`${b.readUInt32BE(16)}x${b.readUInt32BE(20)}`, '1653x944');
  assert.ok(b.length < 1e6, 'under 1 MB');
});

// Add to Home Screen: the page links a manifest whose icons are PNGs written next to it
test('the page links a web app manifest, and its icons are written next to it', () => {
  const site = path.join(ROOT, 'out', 'site');
  const head = fs.readFileSync(path.join(site, 'chess-game-video.html'), 'utf8').split('</head>')[0];
  assert.match(head, /<link rel="manifest" href="manifest\.webmanifest">/);
  assert.match(head, /<link rel="apple-touch-icon" href="apple-touch-icon\.png">/);
  assert.match(head, /<meta name="apple-mobile-web-app-capable" content="yes">/);
  const m = JSON.parse(fs.readFileSync(path.join(site, 'manifest.webmanifest'), 'utf8'));
  assert.equal(m.start_url, './');
  assert.match(m.display, /^(fullscreen|standalone)$/);
  const bg = fs.readFileSync(path.join(site, 'chess-game-video.html'), 'utf8').match(/--bg: (#\w+)/)[1];
  assert.equal(m.background_color, bg, '--bg in the page');
  const png = (f) => {
    const b = fs.readFileSync(path.join(site, f));
    assert.equal(b.subarray(1, 4).toString(), 'PNG', f);
    return `${b.readUInt32BE(16)}x${b.readUInt32BE(20)}`;
  };
  for (const ic of m.icons) assert.equal(png(ic.src), ic.sizes, ic.src);
  assert.deepEqual(m.icons.map((ic) => ic.sizes).sort(), ['192x192', '512x512', '512x512']);
  assert.ok(m.icons.some((ic) => ic.purpose === 'maskable'));
  assert.equal(png('apple-touch-icon.png'), '180x180');
});

// the site serves the engine and the WebP encoder next to the page, unchanged
test('the site carries the vendored files as they are', () => {
  for (const f of [
    'stockfish-19-lite-single.js',
    'stockfish-19-lite-single.wasm',
    'webp_enc_simd.js',
    'webp_enc_simd.wasm',
    'mediabunny.min.js',
  ]) {
    assert.ok(
      fs.readFileSync(path.join(ROOT, 'out', 'site', f)).equals(fs.readFileSync(path.join(ROOT, 'vendor', f))),
      f,
    );
  }
  assert.match(
    fs.readFileSync(path.join(ROOT, 'app', 'export.jsx'), 'utf8'),
    /WEBP_LIB = \{ js: 'webp_enc_simd\.js', wasm: 'webp_enc_simd\.wasm' \}/,
  );
});

// sw.js keeps every file the page needs, so it works offline
test('the service worker keeps the page, its files and every CDN file the page loads', () => {
  const site = path.join(ROOT, 'out', 'site'),
    page = fs.readFileSync(path.join(site, 'chess-game-video.html'), 'utf8');
  const sw = fs.readFileSync(path.join(site, 'sw.js'), 'utf8');
  const LOCAL = JSON.parse(sw.match(/^const LOCAL = (\[.*?\]);/m)[1]),
    REMOTE = JSON.parse(sw.match(/^const REMOTE = (\[[\s\S]*?\]);/m)[1]);
  assert.match(sw, /^const VERSION = '[0-9a-f]{16}';/m);
  assert.equal(LOCAL[0], 'chess-game-video.html');
  for (const f of LOCAL) assert.ok(fs.existsSync(path.join(site, f)), f);
  for (const f of [
    'stockfish-19-lite-single.js',
    'stockfish-19-lite-single.wasm',
    'webp_enc_simd.js',
    'webp_enc_simd.wasm',
    'mediabunny.min.js',
    'manifest.webmanifest',
  ])
    assert.ok(LOCAL.includes(f), f);
  const cdn = page.match(/https:\/\/(?:cdnjs\.cloudflare\.com|cdn\.jsdelivr\.net)\/[^'"\s]+\.m?js/g);
  for (const u of cdn) assert.ok(REMOTE.includes(u), u);
  assert.ok(
    REMOTE.some((u) => u.startsWith('https://fonts.googleapis.com/css2?')),
    'the fonts',
  );
  assert.match(page, /navigator\.serviceWorker\.register\('sw\.js'/);
  // the page asks for its Workers and libraries with this deploy's VERSION, the one sw.js answers from its copy
  assert.ok(page.includes(`window.siteFile = (f) => f + '?v=${sw.match(/^const VERSION = '([0-9a-f]{16})';/m)[1]}';`));
  for (const u of REMOTE) assert.ok(!/\/$/.test(u), u);
});

test("sw.js's VERSION changes with a file it keeps only as it is used (a piece set), not only the ones it keeps at install", () => {
  const site = path.join(ROOT, 'out', 'site'),
    version = () => fs.readFileSync(path.join(site, 'sw.js'), 'utf8').match(/^const VERSION = '([0-9a-f]+)';/m)[1];
  const piece = path.join(
    ROOT,
    'vendor',
    'pieces',
    fs.readdirSync(path.join(ROOT, 'vendor', 'pieces')).filter((s) => !s.startsWith('.'))[0],
  );
  const file = path.join(piece, fs.readdirSync(piece).filter((f) => !f.startsWith('.'))[0]);
  const build = (...args) =>
    execFileSync(process.execPath, [...args, path.join(ROOT, 'build.cjs')], {
      cwd: ROOT,
      env: { ...process.env, CHANGE_READ: file },
    });
  build();
  const before = version();
  try {
    // changed only as the build reads it: writing to the tracked file left it changed when a run was killed
    build('-r', path.join(ROOT, 'tests', 'fixtures', 'change-read.cjs'));
    assert.notEqual(version(), before);
  } finally {
    build();
  }
  assert.equal(version(), before);
});

// the page doesn't zoom; a browser set to ignore that still can
test('the page asks the browser not to zoom', () => {
  const page = fs.readFileSync(path.join(ROOT, 'out', 'site', 'chess-game-video.html'), 'utf8');
  const vp = page.match(/<meta name="viewport" content="([^"]*)">/)[1].split(/,\s*/);
  for (const v of ['width=device-width', 'initial-scale=1', 'maximum-scale=1', 'user-scalable=no'])
    assert.ok(vp.includes(v), v);
});

// threads need the multi-threaded build where the page is cross-origin isolated; the single-thread pair stays as the fallback
// and the asm.js build for browsers without WebAssembly SIMD
test('the threaded lite and asm.js engines are vendored, pinned in LAYOUT.md and copied next to the page', () => {
  const layout = fs.readFileSync(path.join(ROOT, 'LAYOUT.md'), 'utf8');
  for (const f of ['stockfish-19-lite.js', 'stockfish-19-lite.wasm', 'stockfish-19-asm.js']) {
    const sha = require('crypto')
      .createHash('sha256')
      .update(fs.readFileSync(path.join(ROOT, 'vendor', f)))
      .digest('hex');
    assert.ok(
      layout.split('\n').some((l) => l.includes('`' + f + '`') && l.includes(sha)),
      f + ' pinned',
    );
    assert.ok(fs.existsSync(path.join(ROOT, 'out', 'site', f)), f + ' next to the page');
  }
});

// the service worker as built (build.cjs fills in its lists, cache name and headers)
const builtSw = () => fs.readFileSync(path.join(ROOT, 'out', 'site', 'sw.js'), 'utf8');

// threads need SharedArrayBuffer, which a browser gives only a cross-origin isolated page
test('render.yaml isolates the page: COOP same-origin and COEP require-corp on every path', () => {
  const h = require('../render-headers.cjs').headers();
  assert.equal(h['Cross-Origin-Opener-Policy'], 'same-origin');
  assert.equal(h['Cross-Origin-Embedder-Policy'], 'require-corp');
});

// the worker's self, enough for sw.js's top level to run
const SELF = { addEventListener() {}, location: { href: 'https://site.test/sw.js' } };

// a copy kept before the headers existed, or a HEAD made from a kept GET, still answers isolated
test('the service worker gives its own files the isolation headers', () => {
  const sw = builtSw();
  const run = new Function('self', 'caches', 'fetch', sw + '\nreturn isolated;');
  const isolated = run(SELF, {}, () => {});
  const r = isolated(new Response('x', { status: 200, headers: { 'content-type': 'text/html' } }));
  assert.equal(r.headers.get('cross-origin-opener-policy'), 'same-origin');
  assert.equal(r.headers.get('cross-origin-embedder-policy'), 'require-corp');
  assert.equal(r.headers.get('content-type'), 'text/html');
});

// a server error answering the page gives way to the kept copy; a 404 doesn't, and with no copy the error comes through
test('the service worker answers a navigation with the kept page when the server errs', async () => {
  const sw = builtSw();
  const kept = new Response('kept', { status: 200 });
  const run = (status, copy) =>
    new Function('self', 'caches', 'fetch', sw + '\nreturn page;')(
      SELF,
      { open: async () => ({ put: async () => {}, match: async () => copy }) },
      async () => new Response(String(status), { status }),
    );
  const ev = { request: 'x', waitUntil() {} };
  assert.equal(await (await run(503, kept.clone())(ev)).text(), 'kept');
  assert.equal((await run(404, kept.clone())(ev)).status, 404);
  assert.equal((await run(500, undefined)(ev)).status, 500);
  assert.equal((await run(200, kept.clone())(ev)).status, 200);
});

// a navigation fetched with redirect: 'manual' answers an opaqueredirect (status 0), which can't be rebuilt
test('the service worker passes a navigation redirect through untouched', () => {
  const sw = builtSw();
  const isolated = new Function('self', 'caches', 'fetch', sw + '\nreturn isolated;')(SELF, {}, () => {});
  const redirect = { type: 'opaqueredirect', status: 0, headers: new Headers() };
  assert.equal(isolated(redirect), redirect);
});

// the dead-position prover runs in a Worker from the site, next to its module, and the service worker keeps both
test('the site serves the dead-position worker and chasolver.wasm, and sw.js keeps them', () => {
  for (const f of ['dead-worker.js', 'chasolver.wasm']) assert.ok(fs.existsSync(path.join(ROOT, 'out', 'site', f)), f);
  const sw = fs.readFileSync(path.join(ROOT, 'out', 'site', 'sw.js'), 'utf8');
  assert.match(sw, /"dead-worker\.js"/);
  assert.match(sw, /"chasolver\.wasm"/);
});

// the board reader's Worker is a small file of the page's own, kept with it (only the vision/ files it loads are not)
test("the site serves the board reader's worker, and sw.js keeps it", () => {
  const site = path.join(ROOT, 'out', 'site');
  assert.ok(fs.existsSync(path.join(site, 'vision-worker.js')));
  const LOCAL = JSON.parse(fs.readFileSync(path.join(site, 'sw.js'), 'utf8').match(/^const LOCAL = (\[.*?\]);/m)[1]);
  assert.ok(LOCAL.includes('vision-worker.js'));
});

// The board reader's model and runtime are 55 MB: they are served next to the page but only the viewer who asks keeps
// them, so the per-deploy copy (sw.js's LOCAL) must not list them
test("the built site serves the board reader's files from vision/, byte for byte at their pins, and sw.js does not keep them", () => {
  execFileSync(process.execPath, [path.join(ROOT, 'build.cjs')], { cwd: ROOT });
  const site = path.join(ROOT, 'out', 'site');
  const pins = {
    'chessq-lite-v4-int8.onnx': '89d75e343c5d98f235855a67588efb469a4e7cff1e003ee6b6ee0de67732ae1f',
    'ort.wasm.min.mjs': '219e6a1fc8a9938268d18efca3c91d310bd2f4a59bbd13744df5b2b7fc6cee3b',
    'ort-wasm-simd-threaded.mjs': 'e13f7f94fc51b4ca72b12faeb1ee95f4ace6dfbc8939bc718aabdc0a27c4299b',
    'ort-wasm-simd-threaded.wasm': '3398c10d07d229bd91b364548e130e0e51a8e5704b88c7c083ebbeb78842dee2',
  };
  const crypto = require('crypto');
  for (const [f, sha] of Object.entries(pins)) {
    const built = fs.readFileSync(path.join(site, 'vision', f));
    assert.equal(crypto.createHash('sha256').update(built).digest('hex'), sha, f);
    assert.ok(built.equals(fs.readFileSync(path.join(ROOT, 'vision', f))), f + ' identical to vision/');
  }
  // the licence texts stay in the repo, not on the site
  assert.deepEqual(fs.readdirSync(path.join(site, 'vision')).sort(), Object.keys(pins).sort());
  const LOCAL = JSON.parse(fs.readFileSync(path.join(site, 'sw.js'), 'utf8').match(/^const LOCAL = (\[.*?\]);/m)[1]);
  assert.ok(!LOCAL.some((f) => f.startsWith('vision/')));
});

// Content blockers' social lists (Fanboy's Social and Annoyance, in uBlock Origin) hide elements by generic class names
// such as .share-row, .share-btns and .share-box: one hid the Share and export dialog's box in a Firefox (2026-11-04).
// No class of ours may start with share or social
test('no class name a content blocker hides as a share or social widget', () => {
  const files = [
    'app/shell.html',
    ...fs
      .readdirSync(path.join(ROOT, 'app'))
      .filter((f) => f.endsWith('.jsx'))
      .map((f) => 'app/' + f),
  ];
  for (const f of files) {
    const src = fs.readFileSync(path.join(ROOT, f), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    const css = f.endsWith('.html') ? src.match(/\.(share|social)[\w-]*(?=[\s{,:>.[])/gi) : null;
    const jsx = [...src.matchAll(/className=(?:"([^"]*)"|\{[^}]*?'([^']*)')/g)]
      .map((m) => m[1] || m[2])
      .join(' ')
      .split(/\s+/)
      .filter((c) => /^(share|social)/i.test(c));
    assert.deepEqual([...(css || []), ...jsx], [], f);
  }
});

// What sw.js is given comes from the one place each is set: VisionCore's cache name, render.yaml's isolation headers,
// build.cjs's CDN hosts (which the CSP allows too), and the files build.cjs put next to the page
test('the built sw.js takes its vision cache, isolation headers, hosts and files from where they are set', () => {
  const sw = builtSw(),
    site = path.join(ROOT, 'out', 'site');
  assert.doesNotMatch(sw, /__[A-Z_]+__/, 'every placeholder filled');
  require('./load.cjs').loadUnit('vision-core.js');
  assert.equal(sw.match(/const VISION_CACHE = '([^']+)'/)[1], window.VisionCore.CACHE);
  assert.deepEqual(
    JSON.parse(sw.match(/const ISOLATION = (\{.*\});/)[1]),
    require('../render-headers.cjs').isolation(),
  );
  const hosts = JSON.parse(sw.match(/const KEEP_HOSTS = (\[.*?\]);/)[1]);
  const page = fs.readFileSync(path.join(site, 'chess-game-video.html'), 'utf8'),
    connect = page.match(/connect-src ([^;"]+)/)[1].split(' ');
  for (const h of hosts) assert.ok(connect.includes('https://' + h), h + ' in connect-src');
  for (const u of JSON.parse(sw.match(/const REMOTE = (\[[\s\S]*?\]);/)[1]))
    assert.ok(hosts.includes(new URL(u).hostname), u);
  const local = JSON.parse(sw.match(/const LOCAL = (\[.*\]);/)[1]);
  assert.equal(local[0], 'chess-game-video.html', 'the page first');
  for (const f of local) assert.ok(fs.statSync(path.join(site, f)).isFile(), f + ' is served');
  assert.ok(
    !local.some((f) => /^(vision|pieces|boards)\//.test(f) || f === 'og-image.png'),
    'kept on use or on request, not at install',
  );
});

// render.yaml without the isolation headers (the rollback): the service worker adds none either
test('without isolation headers in render.yaml, the service worker adds none', () => {
  const RH = require('../render-headers.cjs');
  const yaml = fs
    .readFileSync(path.join(ROOT, 'render.yaml'), 'utf8')
    .replace(/\n\s+- path: \/\*\n\s+name: Cross-Origin-(Opener|Embedder)-Policy\n\s+value: .+/g, '');
  assert.deepEqual(RH.isolation(RH.headers(yaml)), {});
  assert.equal(RH.headers(yaml)['X-Frame-Options'], 'SAMEORIGIN', 'the other headers stay');
  const sw = builtSw().replace(/const ISOLATION = \{.*\};/, 'const ISOLATION = {};');
  const isolated = new Function('self', 'caches', 'fetch', sw + '\nreturn isolated;')(SELF, {}, () => {});
  const r = new Response('x', { status: 200, headers: { 'content-type': 'text/html' } });
  assert.equal(isolated(r), r);
  assert.throws(() => RH.headers('headers:\n  - path: /app/*\n    name: X\n    value: y\n'), /only \/\* is read/);
});

// an entry written another way (keys in another order, a comment inside, a quoted value) is read, not skipped; one
// missing a key is refused
test('render-headers reads every header entry, however its keys are written', () => {
  const RH = require('../render-headers.cjs');
  const yaml =
    'x:\n    headers:\n      - path: /*\n        name: A\n        value: 1\n      - name: B\n        path: /*\n        value: two words\n' +
    '      - path: /*\n        # a note\n        name: C\n        value: "3"\n    routes:\n      - path: /x\n';
  assert.deepEqual(RH.headers(yaml), { A: '1', B: 'two words', C: '3' });
  assert.throws(() => RH.headers('headers:\n  - path: /*\n    name: X\n'), /without path, name and value/);
  assert.equal(Object.keys(RH.headers()).length, 7, "render.yaml's seven headers");
});

// the page's name is written once, as render.yaml's rewrite of `/`: the build, sw.js and the local server read it there
test("the page's name is render.yaml's rewrite of /, in the build and sw.js", () => {
  const RH = require('../render-headers.cjs');
  const name = RH.page(),
    sw = fs.readFileSync(path.join(ROOT, 'out', 'site', 'sw.js'), 'utf8');
  assert.equal(name, 'chess-game-video.html');
  assert.equal(sw.match(/^const PAGE = '([^']+)';/m)[1], name);
  assert.ok(fs.statSync(path.join(ROOT, 'out', 'site', name)).isFile());
  assert.equal(
    RH.page(
      'x:\n    routes:\n      # a note\n      - destination: "/p.html"\n        source: /\n        type: rewrite\n',
    ),
    'p.html',
  );
  assert.throws(() => RH.page('routes:\n  - type: rewrite\n    source: /x\n    destination: /p.html\n'), /no rewrite/);
});

// vendor/'s files are served and kept without a list to keep in step
test('every file of vendor/ but the licences is served next to the page and kept at install', () => {
  const sw = fs.readFileSync(path.join(ROOT, 'out', 'site', 'sw.js'), 'utf8'),
    local = JSON.parse(sw.match(/const LOCAL = (\[.*\]);/)[1]);
  const files = fs
    .readdirSync(path.join(ROOT, 'vendor'))
    .filter((f) => fs.statSync(path.join(ROOT, 'vendor', f)).isFile() && !f.startsWith('.'));
  assert.ok(files.includes('chasolver.wasm') && files.includes('mediabunny.min.js'));
  for (const f of files)
    if (/\.LICENSE$/.test(f)) assert.ok(!local.includes(f), f + ' not served');
    else assert.ok(local.includes(f), f + ' kept');
});

// The bundled music is 34 MB: served next to the page as music/<file>, downloaded only when a track is first played,
// into MusicCore.CACHE, so the per-deploy copy (sw.js's LOCAL) must not list it
test('the built site serves the bundled music from music/, byte for byte, and sw.js answers it from its own cache', () => {
  execFileSync(process.execPath, [path.join(ROOT, 'build.cjs')], { cwd: ROOT });
  const site = path.join(ROOT, 'out', 'site');
  const { loadUnit } = require('./load.cjs');
  loadUnit('music-core.js');
  for (const f of window.MusicCore.FILES)
    assert.ok(
      fs
        .readFileSync(path.join(site, 'music', f.name))
        .equals(fs.readFileSync(path.join(ROOT, 'vendor', 'music', f.name))),
      f.name,
    );
  const sw = fs.readFileSync(path.join(site, 'sw.js'), 'utf8');
  const LOCAL = JSON.parse(sw.match(/^const LOCAL = (\[.*?\]);/m)[1]);
  assert.ok(
    !LOCAL.some((f) => f.startsWith('music/') || (/\.mp3$/.test(f) && !f.startsWith('sounds/'))),
    'no track kept at install',
  );
  assert.match(sw, new RegExp(`^const MUSIC_CACHE = '${window.MusicCore.CACHE}';`, 'm'));
});

// Render deploys only when a file its buildFilter names changes: a file the build reads that it leaves out would wait for
// the next deploy to go live (vision/** was missing once). The build runs here with its reads recorded
test("render.yaml's buildFilter covers every file the build reads", () => {
  const spy = path.join(ROOT, 'tests', 'fixtures', 'record-reads.cjs'),
    list = path.join(ROOT, 'tests', 'out', 'build-reads.json');
  fs.mkdirSync(path.dirname(list), { recursive: true });
  fs.rmSync(list, { force: true });
  execFileSync(process.execPath, ['-r', spy, path.join(ROOT, 'build.cjs')], {
    cwd: ROOT,
    env: { ...process.env, RECORD_READS: list },
  });
  const reads = JSON.parse(fs.readFileSync(list, 'utf8'))
    .map((f) => path.relative(ROOT, f).split(path.sep).join('/'))
    .filter((f) => !f.startsWith('../') && !f.startsWith('out/'));
  for (const f of [
    'build.cjs',
    'build-js.cjs',
    'render.yaml',
    'app/shell.html',
    'openings/a.tsv',
    'vision/ort.wasm.min.mjs',
  ])
    assert.ok(reads.includes(f), f + ' recorded');
  const yaml = fs.readFileSync(path.join(ROOT, 'render.yaml'), 'utf8'),
    block = yaml.match(/^( *)buildFilter:\n\1 {2}paths:\n((?:\1 {4}- .+\n)+)/m);
  assert.ok(block, 'buildFilter with paths');
  const paths = [...block[2].matchAll(/- (.+)/g)].map((m) => m[1].trim());
  const covered = (f) => paths.some((p) => (p.endsWith('/**') ? f.startsWith(p.slice(0, -2)) : f === p));
  assert.deepEqual(
    [...new Set(reads)].filter((f) => !covered(f)),
    [],
  );
});
