// Assemble the page (out/site): plain scripts inlined as written, JSX precompiled with Babel, comments dropped
// (build-js.cjs), each unit in its own scope.
const fs = require('fs'),
  path = require('path');
const dir = __dirname,
  src = path.join(dir, 'src'),
  app = path.join(dir, 'app');
// JSX compiled and comments dropped as build-js.cjs says
const { jsx, plain } = require('./build-js.cjs');
const read = (p) => fs.readFileSync(p, 'utf8');
// Lichess's sound sets (vendor/sounds: Enigmahack's AGPL-3.0-or-later ones and EdinburghCollective's lisp, CC BY-NC-SA 4.0),
// served next to the page as sounds/<set>/<Kind>.mp3 (Sfx.soundUrl) and kept by the service worker from the first visit
const SOUNDS = path.join(dir, 'vendor', 'sounds');
const SOUND_FILES = ['futuristic', 'lisp', 'nes', 'piano', 'sfx'].flatMap((set) =>
  ['Move', 'Capture', 'Check', 'Victory', 'Draw'].map((f) => `sounds/${set}/${f}.mp3`),
);
// the theme's colours (app/theme.js), which the page also loads: shell.html's CSS tokens and the manifest's colour
const THEME = (() => {
  const w = {};
  new Function('window', read(path.join(app, 'theme.js')))(w);
  return w.THEME;
})();
const units = [
  ['theme.js', read(path.join(app, 'theme.js'))],
  ['pieces.js', read(path.join(src, 'pieces.js'))],
  ['piece-sets.js', read(path.join(app, 'piece-sets.js'))],
  ['board-themes.js', read(path.join(app, 'board-themes.js'))],
  ['chess-core.js', read(path.join(app, 'chess-core.js'))],
  ['analysis-core.js', read(path.join(app, 'analysis-core.js'))],
  ['lichess-core.js', read(path.join(app, 'lichess-core.js'))],
  ['pkce.js', read(path.join(app, 'pkce.js'))],
  [
    'openings-data.js',
    'window.OPENINGS_TSV = ' +
      JSON.stringify(require('./openings-data.cjs').openingsTsv()).replace(/</g, '\\u003c') +
      ';',
  ],
  ['openings-core.js', read(path.join(app, 'openings-core.js'))],
  ['board-core.js', read(path.join(app, 'board-core.js'))],
  ['edit-core.js', read(path.join(app, 'edit-core.js'))],
  ['import-core.js', read(path.join(app, 'import-core.js'))],
  ['draw-core.js', read(path.join(app, 'draw-core.js'))],
  ['vision-core.js', read(path.join(app, 'vision-core.js'))],
  ['vision-grid.js', read(path.join(app, 'vision-grid.js'))],
  ['board-geo.js', read(path.join(app, 'board-geo.js'))],
  ['deeper-store.js', read(path.join(app, 'deeper-store.js'))],
  ['layout-core.js', read(path.join(app, 'layout-core.js'))],
  ['play-core.js', read(path.join(app, 'play-core.js'))],
  ['online-core.js', read(path.join(app, 'online-core.js'))],
  ['online-room.js', read(path.join(app, 'online-room.js'))],
  ['online-view.js', read(path.join(app, 'online-view.js'))],
  ['dead-core.js', read(path.join(app, 'dead-core.js'))],
  ['games-core.js', read(path.join(app, 'games-core.js'))],
  ['stored-files.js', read(path.join(app, 'stored-files.js'))],
  ['settings-store.js', read(path.join(app, 'settings-store.js'))],
  ['sf-engine.js', read(path.join(app, 'sf-engine.js'))],
  ['move-eval.js', read(path.join(app, 'move-eval.js'))],
  ['game-run.js', read(path.join(app, 'game-run.js'))],
  ['engine-opponent.js', read(path.join(app, 'engine-opponent.js'))],
  ['kept-files.js', read(path.join(app, 'kept-files.js'))],
  ['sf-full.js', read(path.join(app, 'sf-full.js'))],
  ['vision.js', read(path.join(app, 'vision.js'))],
  ['queen-core.js', read(path.join(app, 'queen-core.js'))],
  ['sfx-core.js', read(path.join(app, 'sfx-core.js'))],
  ['loudness-core.js', read(path.join(app, 'loudness-core.js'))],
  ['music-core.js', read(path.join(app, 'music-core.js'))],
  ['music-library.js', read(path.join(app, 'music-library.js'))],
  ['music.js', read(path.join(app, 'music.js'))],
  ['drag-scroll.js', read(path.join(app, 'drag-scroll.js'))],
  ['webp-core.js', read(path.join(app, 'webp-core.js'))],
  ['export-choices.js', read(path.join(app, 'export-choices.js'))],
  ['export-draw.js', read(path.join(app, 'export-draw.js'))],
  ['sample-game.js', read(path.join(src, 'sample-game.js'))],
  ['game-data.js', read(path.join(src, 'game-data.js'))],
  ['sample-analysis.js', read(path.join(app, 'sample-analysis.js'))],
  ['engine.jsx', jsx(read(path.join(app, 'engine.jsx')), 'engine.jsx')],
  ['tweaks.jsx', jsx(read(path.join(app, 'tweaks.jsx')), 'tweaks.jsx')],
  [
    'game-video.jsx',
    jsx(
      read(path.join(app, 'game-video-core.jsx')) +
        '\n' +
        read(path.join(app, 'queen.jsx')) +
        '\n' +
        read(path.join(app, 'kept-download.jsx')) +
        '\n' +
        read(path.join(app, 'stockfish.jsx')) +
        '\n' +
        read(path.join(app, 'tablebase.jsx')) +
        '\n' +
        read(path.join(app, 'dead.jsx')) +
        '\n' +
        read(path.join(app, 'explorer.jsx')) +
        '\n' +
        read(path.join(app, 'free-board.jsx')) +
        '\n' +
        read(path.join(app, 'online.jsx')) +
        '\n' +
        read(path.join(app, 'dialogs.jsx')) +
        '\n' +
        read(path.join(app, 'dock.jsx')) +
        '\n' +
        read(path.join(app, 'edit-board.jsx')) +
        '\n' +
        read(path.join(app, 'sfx.jsx')) +
        '\n' +
        read(path.join(app, 'music.jsx')) +
        '\n' +
        read(path.join(app, 'export.jsx')) +
        '\n' +
        read(path.join(app, 'vision.jsx')) +
        '\n' +
        read(path.join(app, 'settings-tabs.jsx')) +
        '\n' +
        read(path.join(app, 'share-dialog.jsx')) +
        '\n' +
        read(path.join(app, 'game-app.jsx')),
      'game-video.jsx',
    ),
  ],
];
const scripts = units
  .map(([name, src]) => {
    const code = name.endsWith('.jsx') ? src : plain(src, name);
    if (/<\/script/i.test(code)) throw new Error(name + ' contains </script');
    return `<script>\n// ${name}\n(function () {\n${code}\n})();\n</script>`;
  })
  .join('\n');
// (an unknown mark's name throws: THEME.css reads THEME[name])
const page = read(path.join(app, 'shell.html')).replace(/\/\*THEME:(\w+)\*\//g, (_, m) => THEME.css(m));
const out = page.replace('<!--SCRIPTS-->', () => scripts); // a function, so $' or $& in the code stay as they are
fs.mkdirSync(path.join(dir, 'out', 'site'), { recursive: true });
// what a shared link and the browser tab show
const DESCRIPTION =
  'Replay an annotated chess game as a broadcast-style video: move ratings, best lines, commentary and an eval graph, with Stockfish in your browser.';
// A link preview's image needs an absolute URL: the host's own (Render sets RENDER_EXTERNAL_URL; a local build points at Render)
const SITE_URL = (process.env.RENDER_EXTERNAL_URL || 'https://chess-replay.onrender.com').replace(/\/$/, '');
// Online play's room server (docs/spec/online-play.md), each of which takes only its own pages: the site's, the one the
// PR previews share, or, for a build on this machine, one run here. '' for a page elsewhere: no online play
const ROOMS_URL = !process.env.RENDER_EXTERNAL_URL
  ? 'http://127.0.0.1:8788'
  : SITE_URL === 'https://chess-replay.onrender.com'
    ? 'https://chess-replay-rooms.boneyland.workers.dev'
    : /^https:\/\/chess-replay-pr-\d+\.onrender\.com$/.test(SITE_URL)
      ? 'https://chess-replay-rooms-test.boneyland.workers.dev'
      : '';
// vendor/'s own files (the engines, the WebP encoder, Mediabunny, chasolver; not its licences or folders), all served
// next to the page and kept: a file added there is served without a list to update (LAYOUT.md pins each, tests/pins.test.cjs)
const VENDOR = fs
  .readdirSync(path.join(dir, 'vendor'))
  .filter((f) => !f.startsWith('.') && !/\.LICENSE$/.test(f) && fs.statSync(path.join(dir, 'vendor', f)).isFile())
  .sort(); // the same order on every system, so VERSION's hash is too
const ICON =
  'data:image/svg+xml,' +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="6" fill="#9a6a1c"/><circle cx="16" cy="9.5" r="4" fill="#fffaf2"/><path d="M12.5 14h7l1.5 9h-10z M8.5 24h15v3h-15z" fill="#fffaf2"/></svg>',
  );
// The document shell around the page. It doesn't zoom (maximum-scale, user-scalable): a browser set to ignore that (iPhone Safari, Chrome's Force
// enable zoom) still lets the viewer pinch
// Firefox for Android reports the gesture bar as a bottom safe-area inset though it never draws the page under it, so
// in a browser tab (not full screen, which reports 0 anyway) the bottom padding would leave that strip empty
const site = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no, viewport-fit=cover">
<meta name="description" content="${DESCRIPTION}">
<meta property="og:title" content="Chess Replay">
<meta property="og:description" content="${DESCRIPTION}">
<meta property="og:type" content="website">
<meta property="og:url" content="${SITE_URL}/">
<meta property="og:image" content="${SITE_URL}/og-image.png">
<meta property="og:image:width" content="1653">
<meta property="og:image:height" content="944">
<meta property="og:image:alt" content="A game replaying: the board with a best-move arrow, the move list, commentary, Stockfish and Queen's analysis and the eval graph">
<meta name="twitter:card" content="summary_large_image">
<meta name="theme-color" content="${THEME.light.bg}" media="(prefers-color-scheme: light)">
<meta name="theme-color" content="${THEME.dark.bg}" media="(prefers-color-scheme: dark)">
<link rel="icon" href="${ICON}">
<link rel="manifest" href="manifest.webmanifest">
<link rel="apple-touch-icon" href="apple-touch-icon.png">
<meta name="apple-mobile-web-app-capable" content="yes">
<meta name="mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-title" content="Chess Replay">
<meta name="apple-mobile-web-app-status-bar-style" content="black-translucent">
<style>:root{--safe-b:env(safe-area-inset-bottom,0px);padding-top:env(safe-area-inset-top,0px);padding-bottom:var(--safe-b)}body{margin:0}img{max-width:100%}[hidden]{display:none!important}@media (display-mode:browser){@supports (-moz-appearance:none){:root:not(:fullscreen){--safe-b:0px}}}</style>
<script>
// A Worker or library served next to the page is asked for with this deploy's version (sw.js's VERSION, filled in by
// build.cjs), so a page fresh from the network never runs another deploy's copy that the service worker kept
window.siteFile = (f) => f + '?v=__SITE_VERSION__';
window.ROOMS_URL = '${ROOMS_URL}';
</script>
</head>
<body>
${out}
<script>
// sw.js keeps a copy of the page and its files, so it works offline
if ('serviceWorker' in navigator) window.addEventListener('load', () => { navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).catch(() => {}); });
</script>
</body>
</html>
`;
// The page's Content-Security-Policy, as a <meta> so the build can list a hash of each of its inline scripts (no
// 'unsafe-inline' for scripts, so an injected one doesn't run). It names every host the page talks to: React and
// html2canvas-pro (CDNs), the fonts, Hugging Face (sign-in, the Queen Space), Lichess's tablebase and explorer, the full engine's
// download (unpkg), this build's room server. The engines and the export's encoders are WebAssembly ('wasm-unsafe-eval'); the full engine and
// Mediabunny start workers from Blob URLs, and the full engine's glue fetches its wasm from one. Scripts from a CDN are
// allowed by their exact URLs (those in shell.html and export.jsx), not the whole host, so no other file there can run.
// Framing (frame-ancestors) can't be set in a <meta>: render.yaml sends it as a header
// The hosts of the CDN files and fonts: allowed by the CSP, and their files kept by the service worker (KEEP_HOSTS in
// sw.js: as they're used; SW_REMOTE, the files shell.html and export.jsx name there: at install)
const CDN_HOSTS = ['cdnjs.cloudflare.com', 'cdn.jsdelivr.net', 'fonts.googleapis.com', 'fonts.gstatic.com'];
// the other hosts the page talks to, never kept: Hugging Face (sign-in, the Queen Space), Lichess (tablebase, explorer,
// games), the full engine's download (unpkg, kept in a cache of its own)
const API_HOSTS = [
  'huggingface.co',
  'boneyland-queen-pawn-8.hf.space',
  'tablebase.lichess.ovh',
  'explorer.lichess.ovh',
  'lichess.org',
  'unpkg.com',
];
// The CDN URLs are read only where the page uses them: shell.html's src and href attributes, export.jsx's quoted strings
// (EXPORT_LIBS), never a comment's (each read with its comments dropped: shell.html's <!-- -->, export.jsx's as
// build-js.cjs drops them, which may change a string's quotes). (A folder URL, such as a preconnect's, names no file:
// cache.addAll would fail the worker's install on it)
const cdnUrl = `https://(?:${CDN_HOSTS.map((h) => h.replace(/\./g, '\\.')).join('|')})/[^'"\\s\`]+`;
const SW_REMOTE = [
  ...new Set([
    ...[
      ...read(path.join(app, 'shell.html'))
        .replace(/<!--[\s\S]*?-->/g, '')
        .matchAll(new RegExp(`\\s(?:src|href)="(${cdnUrl})"`, 'g')),
    ].map((m) => m[1]),
    ...[...jsx(read(path.join(app, 'export.jsx')), 'export.jsx').matchAll(new RegExp(`(['"])(${cdnUrl})\\1`, 'g'))].map(
      (m) => m[2],
    ),
  ]),
].filter((u) => !/\/$/.test(u));
const CDN_SCRIPTS = SW_REMOTE.filter((u) => /\.js$/.test(u));
// each CDN script's integrity hash, as the page pins it (shell.html's integrity attribute; in export.jsx a URL's key
// with Hash after it, as html2canvasHash): the service worker fetches the script with it and keeps only a copy that
// passes, so a wrong answer once (a proxy, a CDN edge) can't be kept and refused by the page on every later visit
const SW_INTEGRITY = (() => {
  const out = {};
  const shell = read(path.join(app, 'shell.html')).replace(/<!--[\s\S]*?-->/g, '');
  for (const [tag] of shell.matchAll(/<(?:script|link)\b[^>]*>/g)) {
    const u = tag.match(new RegExp(`\\s(?:src|href)="(${cdnUrl})"`)),
      h = tag.match(/\sintegrity="([^"]+)"/);
    if (u && h) out[u[1]] = h[1];
  }
  const ex = jsx(read(path.join(app, 'export.jsx')), 'export.jsx');
  for (const m of ex.matchAll(new RegExp(`(\\w+): (['"])(${cdnUrl})\\2`, 'g'))) {
    const h = ex.match(new RegExp(`\\b${m[1]}Hash: (['"])(sha(?:256|384|512)-[\\w+/=]+)\\1`));
    if (h) out[m[3]] = h[2];
  }
  for (const u of CDN_SCRIPTS) if (!out[u]) throw new Error('no integrity hash for the CDN script ' + u);
  return out;
})();
const cspFor = (html) => {
  const inlineHashes = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(
    (m) => `'sha256-${require('crypto').createHash('sha256').update(m[1]).digest('base64')}'`,
  );
  return [
    "default-src 'self'",
    `script-src 'self' 'wasm-unsafe-eval' ${CDN_SCRIPTS.join(' ')} ${inlineHashes.join(' ')}`,
    "worker-src 'self' blob:",
    `connect-src 'self' blob: data: ${API_HOSTS.concat(CDN_HOSTS)
      .map((h) => 'https://' + h)
      .concat(ROOMS_URL ? [ROOMS_URL, ROOMS_URL.replace(/^http/, 'ws')] : [])
      .join(' ')}`,
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "font-src 'self' data: https://fonts.gstatic.com",
    "img-src 'self' data: blob:",
    "media-src 'self' data: blob:",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'none'",
  ].join('; ');
};
// Everything served next to the page goes through put(), which says whether the service worker keeps it at install
// (SW_LOCAL below is built from those, so a file copied here is never left out of the offline copy by mistake)
// the page's file name: render.yaml's rewrite of `/` (also sw.js's, and the local server's)
const SITE = path.join(dir, 'out', 'site'),
  PAGE = require('./render-headers.cjs').page();
const kept = [],
  served = [];
// a folder's files (no dotfiles, no folders)
const filesIn = (d) => fs.readdirSync(d).filter((f) => !f.startsWith('.') && fs.statSync(path.join(d, f)).isFile());
const put = (rel, from, { keep = false, text } = {}) => {
  fs.mkdirSync(path.dirname(path.join(SITE, rel)), { recursive: true });
  if (text != null) fs.writeFileSync(path.join(SITE, rel), text);
  else fs.copyFileSync(from, path.join(SITE, rel));
  if (keep) kept.push(rel);
  if (!rel.startsWith('vision/') && !rel.startsWith('music/')) served.push(rel);
};
// the engine, the WebP export's encoder, the MP4 export's muxer and the dead-position prover, kept; the link preview's
// image (a 1653×944 frame from the player), not needed offline
put('og-image.png', path.join(app, 'og-image.png'));
for (const f of VENDOR) put(f, path.join(dir, 'vendor', f), { keep: true });
// the dead-position prover's Worker, which runs chasolver.wasm (a Worker is started from a file of the page's own origin)
put('dead-worker.js', path.join(app, 'dead-worker.js'), { keep: true });
// the board reader's Worker (small, kept with the page; the model and runtime it loads are in vision/, kept only on request)
put('vision-worker.js', path.join(app, 'vision-worker.js'), { keep: true });
// the board reader's model and runtime (vision/, 56 MB), served next to the page for the viewer who asks to keep them
// (sw.js answers them from VISION_CACHE, never from its own copy); the licence texts stay in the repo
for (const f of filesIn(path.join(dir, 'vision')))
  if (!/LICENSE$|^NOTICE$/.test(f)) put('vision/' + f, path.join(dir, 'vision', f));
// the piece sets other than cburnett (which is in the page), served as pieces/<set>/<piece>.svg (PieceSets.url); the service
// worker keeps a set when it's first drawn, not at install, so a first visit doesn't fetch all 1.4 MB
const PIECES = path.join(dir, 'vendor', 'pieces');
// lila's SVGs as they are, but for a size (its viewBox's) where one has none: Firefox 162 and older draw such an SVG on a
// canvas as 300×150, so an exported video's pieces came out half as wide
const sizedSvg = (from) =>
  fs.readFileSync(from, 'utf8').replace(/<svg\b[^>]*>/, (tag) => {
    const box = /\sviewBox="\S+ \S+ (\S+) (\S+)"/.exec(tag);
    return box && !/\swidth="/.test(tag) ? tag.replace(/>$/, ` width="${box[1]}" height="${box[2]}">`) : tag;
  });
for (const set of fs.readdirSync(PIECES).filter((s) => !s.startsWith('.')))
  for (const f of filesIn(path.join(PIECES, set)))
    put(`pieces/${set}/${f}`, null, { text: sizedSvg(path.join(PIECES, set, f)) });
// the picture boards and every board's picker tile, served as boards/<file> (BoardThemes.url, .thumb), kept by the
// service worker as they're used, as the piece sets are
for (const f of filesIn(path.join(dir, 'vendor', 'boards'))) {
  const from = path.join(dir, 'vendor', 'boards', f);
  put('boards/' + f, from, f.endsWith('.svg') ? { text: sizedSvg(from) } : {});
}
// the bundled background music (vendor/music/, 34 MB), served as music/<file> (MusicCore.FILES); the page downloads a track
// when it's first played, into MusicCore.CACHE, which sw.js answers (MUSIC_CACHE) but never fills
for (const f of filesIn(path.join(dir, 'vendor', 'music'))) put('music/' + f, path.join(dir, 'vendor', 'music', f));
for (const f of SOUND_FILES) put(f, path.join(SOUNDS, f.slice('sounds/'.length)), { keep: true });
// Add to Home Screen opens the page without the browser's bars (iPhone Safari has no other way to lose them).
// The icons are the tab icon above drawn as PNGs; the maskable and Apple ones are full-bleed for the launcher to round.
const ICONS = path.join(app, 'icons');
for (const f of filesIn(ICONS)) put(f, path.join(ICONS, f), { keep: true });
const manifest = {
  name: 'Chess Replay',
  short_name: 'Chess Replay',
  description: DESCRIPTION,
  start_url: './',
  scope: './',
  display: 'fullscreen',
  display_override: ['fullscreen', 'standalone'],
  orientation: 'any',
  background_color: THEME.light.bg,
  theme_color: THEME.light.bg, // --bg (light)
  icons: [
    { src: 'icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
    { src: 'icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
    { src: 'icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
  ],
};
put('manifest.webmanifest', null, { keep: true, text: JSON.stringify(manifest, null, 2) + '\n' });
// The service worker (app/sw.js) and what it keeps: the page and the files put() kept, and the CDN files the page names
// (React and the fonts' stylesheet in shell.html, the export's libraries in export.jsx). The rest it is given here, each
// from the one place it is set: the page's name (render.yaml's rewrite), the board reader's cache name (VisionCore's CACHE, which a model update bumps), the
// cross-origin isolation headers (render.yaml's: removing them there removes them from the worker's answers too) and
// the hosts it keeps files from. Its VERSION is a hash of all that and of the kept files, so a deploy that changes one
// replaces the kept copies; the page itself is fetched afresh on every visit. The hash covers every file served next to
// the page but vision/ and music/ (whose caches are VISION_CACHE and MUSIC_CACHE), also those kept only as they're used (piece sets, boards), so one
// changed in place is fetched again. The page, written last, asks for its Workers and libraries with this VERSION.
const SW_LOCAL = [PAGE, ...kept];
const VISION_CACHE = (() => {
  const m = [...read(path.join(app, 'vision-core.js')).matchAll(/const CACHE = '(chess-vision-\d+)'/g)];
  if (m.length !== 1) throw new Error("vision-core.js: no single `const CACHE = 'chess-vision-N'`");
  return m[0][1];
})();
const MUSIC_CACHE = (() => {
  const m = [...read(path.join(app, 'music-core.js')).matchAll(/const CACHE = '(chess-music-\d+)'/g)];
  if (m.length !== 1) throw new Error("music-core.js: no single `const CACHE = 'chess-music-N'`");
  return m[0][1];
})();
const swFilled = read(path.join(app, 'sw.js'))
  .replace('__LOCAL__', () => JSON.stringify(SW_LOCAL))
  .replace('__REMOTE__', () => JSON.stringify(SW_REMOTE, null, 2))
  .replace('__INTEGRITY__', () => JSON.stringify(SW_INTEGRITY, null, 2))
  .replace('__PAGE__', () => PAGE)
  .replace('__VISION_CACHE__', () => VISION_CACHE)
  .replace('__MUSIC_CACHE__', () => MUSIC_CACHE)
  .replace('__ISOLATION__', () => JSON.stringify(require('./render-headers.cjs').isolation()))
  .replace('__KEEP_HOSTS__', () => JSON.stringify(CDN_HOSTS));
const swHash = require('crypto').createHash('sha256').update(swFilled);
for (const f of served) swHash.update(f + '\0').update(fs.readFileSync(path.join(SITE, f)));
const VERSION = swHash.digest('hex').slice(0, 16);
fs.writeFileSync(path.join(SITE, 'sw.js'), swFilled.replace('__VERSION__', VERSION));
const html = site.replace('__SITE_VERSION__', VERSION);
fs.writeFileSync(
  path.join(SITE, PAGE),
  html.replace(
    '<meta charset="utf-8">\n',
    () => `<meta charset="utf-8">\n<meta http-equiv="Content-Security-Policy" content="${cspFor(html)}">\n`,
  ),
);
console.log('wrote', html.length, 'bytes (site)');
