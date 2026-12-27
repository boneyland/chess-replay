// The parts of the repo an audit takes one at a time, and which is due next (the audit skill).
//   node .claude/skills/audit/parts.cjs          every part: lines, last audit, commits and lines changed since
//   node .claude/skills/audit/parts.cjs replay   one part: its areas and files with line counts, its commit counts
// A file in no part (or in two) is an error: put a new file in the area it belongs to by what it does.
// Read-only: it runs git and reads files.
const fs = require('fs'),
  path = require('path'),
  { execFileSync } = require('child_process');
const ROOT = path.join(__dirname, '..', '..', '..');
const git = (...a) => execFileSync('git', a, { cwd: ROOT, encoding: 'utf8', maxBuffer: 1 << 26 });

// The last full read before audits went by part (2026-11-27, correctness and security): a part with no report of its
// own yet counts its changes from here
const BASE = '04db4ed';

// part → area → files. Two agents read each area, so keep an area under about 3,000 lines of source
const app = (s) => s.split(' ').map((f) => 'app/' + f);
const tests = (s) => s.split(' ').map((f) => 'tests/' + f + '.test.cjs');
const PARTS = {
  rules: {
    'Rules and records': [
      ...app('chess-core.js import-core.js games-core.js openings-core.js'),
      'openings-data.cjs',
      'src/game-data.js',
      'src/sample-game.js',
      ...tests('chess-core import-core games-core openings-core'),
      'tests/check_browser_json.py',
      'tests/make_openings_expected.py',
      'tests/make_rating_expected.py',
    ],
    'Games and the free board': [
      ...app(
        'play-core.js engine-opponent.js board-core.js edit-core.js dead-core.js dead-worker.js dead.jsx free-board.jsx',
      ),
      ...tests('play-core engine-opponent board-core edit-core dead-core chasolver'),
    ],
  },
  engines: {
    'Engines and analysis': [
      ...app('stockfish.jsx sf-engine.js sf-full.js move-eval.js game-run.js analysis-core.js'),
      ...tests('sf-engine sf-full move-eval game-run analysis-core'),
    ],
    'Online services': [
      ...app('queen.jsx queen-core.js lichess-core.js explorer.jsx tablebase.jsx pkce.js'),
      ...tests('queen queen-core lichess-core pkce tablebase-analysis'),
    ],
  },
  // one file: its two areas are its halves, cut at a function (the skill's step 2)
  replay: {
    'Replay (two halves)': [
      ...app('game-video-core.jsx board-geo.js deeper-store.js'),
      ...tests('board-geo deeper-store replay-now'),
    ],
  },
  app: {
    'App and stage': [
      ...app('game-app.jsx stored-files.js settings-store.js engine.jsx'),
      ...tests('stored-files settings-store'),
    ],
    'Boards, layout, shell': [
      ...app('edit-board.jsx layout-core.js shell.html tweaks.jsx drag-scroll.js theme.js'),
      ...tests('layout-core drag-scroll'),
    ],
    'Dialogs and settings': [
      ...app('dialogs.jsx dock.jsx settings-tabs.jsx share-dialog.jsx board-themes.js piece-sets.js'),
      ...tests('board-themes piece-sets'),
    ],
  },
  export: {
    'Export and sound effects': [
      ...app('export.jsx export-choices.js export-draw.js webp-core.js draw-core.js'),
      ...app('kept-files.js kept-download.jsx sfx-core.js sfx.jsx'),
      ...tests('export-saving export-choices webp-core draw-core kept-files sfx-core'),
    ],
    'Vision and music': [
      ...app('vision-core.js vision-grid.js vision-worker.js vision.js vision.jsx'),
      ...app('music-core.js music-library.js music.js music.jsx loudness-core.js'),
      ...tests('vision-core vision-grid vision music-core music-loudness music-player loudness-core'),
    ],
  },
  build: {
    'Build, offline and CI': [
      'build.cjs',
      'build-js.cjs',
      'eslint.config.mjs',
      'render-headers.cjs',
      'render.yaml',
      'app/sw.js',
      '.github/workflows/test.yml',
      '.gitignore',
      '.gitattributes',
      '.prettierignore',
      '.prettierrc.json',
      '.git-blame-ignore-revs',
      'tools/chasolver-wasm/Cargo.toml',
      'tools/chasolver-wasm/build.sh',
      'tools/chasolver-wasm/rust-toolchain.toml',
      'tools/chasolver-wasm/src/lib.rs',
      'tests/load.cjs',
      'tests/node-worker.cjs',
      'tests/live/serve.cjs',
      'tests/live/board.cjs',
      'tests/live/android.test.cjs',
      'tests/live/ios.test.cjs',
      'tests/live/safari.test.cjs',
      ...tests('build sw ci-patterns pins'),
    ],
  },
};
// data, third-party files (their pins are checked in `build`), docs (in `cross`), and the live suite, whose subtests
// go to the part whose behaviour they test
const LEFT_OUT = [
  /^(vendor|vision|openings|babel|media|docs|\.claude|\.impeccable)\//,
  /^tests\/(fixtures|out)\//,
  /^tests\/live\/site\.test\.cjs$/,
  /^app\/(icons\/|og-image\.png$|sample-analysis\.js$)/,
  /^src\/pieces(\/|\.js$)/,
  /(^|\/)(Cargo\.lock|LICENSE)$/,
  /^[^/]+\.md$/,
];

const isTest = (f) => f.startsWith('tests/');
const lines = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8').split('\n').length - 1;
const sum = (fs) => fs.reduce((n, f) => n + lines(f), 0);
const filesOf = (part) => Object.values(PARTS[part]).flat();

// every tracked file in exactly one area, and every file named here tracked
const tracked = git('ls-files').split('\n').filter(Boolean);
const placed = Object.keys(PARTS).flatMap(filesOf);
const problems = [
  ...tracked
    .filter((f) => !placed.includes(f) && !LEFT_OUT.some((re) => re.test(f)))
    .map((f) => 'in no part: ' + f),
  ...placed.filter((f, i) => placed.indexOf(f) !== i).map((f) => 'in two areas: ' + f),
  ...placed.filter((f) => !tracked.includes(f)).map((f) => 'not tracked any more: ' + f),
];

// a part's last audit: the newest report whose second line is "Commit: <sha> · Part: <part> · …"
function lastAudit(part) {
  const dir = path.join(ROOT, 'docs', 'audits');
  const names = fs.readdirSync(dir).filter((n) => n.endsWith('.md'));
  for (const name of names.sort().reverse()) {
    const m = /^Commit: ([0-9a-f]{7,40}) · Part: (\S+)/m.exec(fs.readFileSync(path.join(dir, name), 'utf8'));
    if (m && m[2] === part) return { sha: m[1], name };
  }
  return { sha: BASE, name: 'none by part' };
}

const part = process.argv[2];
if (part && !PARTS[part]) {
  console.error(`No part "${part}". Parts: ${Object.keys(PARTS).join(', ')}`);
  process.exitCode = 1;
} else if (part) {
  const { sha, name } = lastAudit(part);
  console.log(`${part}: last audit ${name} (${sha})`);
  for (const [area, files] of Object.entries(PARTS[part])) {
    const src = files.filter((f) => !isTest(f));
    console.log(`\n${area}: ${sum(src)} lines of source, ${sum(files) - sum(src)} of tests`);
    for (const f of files) {
      if (!tracked.includes(f)) continue;
      const n = (range) => git('log', '--no-merges', '--format=%h', ...range, '--', f).split('\n').filter(Boolean).length;
      console.log(`  ${f}  ${lines(f)} lines, ${n([sha + '..HEAD'])} commits since`);
    }
  }
  console.log('\nCommits since the last audit:');
  console.log(git('log', '--no-merges', '--format=%h %ad %s', '--date=short', sha + '..HEAD', '--', ...filesOf(part)));
} else {
  const rows = Object.keys(PARTS).map((p) => {
    const { sha, name } = lastAudit(p),
      src = filesOf(p).filter((f) => !isTest(f));
    const commits = git('log', '--no-merges', '--format=%h', sha + '..HEAD', '--', ...src).split('\n').filter(Boolean);
    const changed = git('diff', '--numstat', sha, 'HEAD', '--', ...src)
      .split('\n')
      .filter(Boolean)
      .reduce((n, l) => n + (+l.split('\t')[0] || 0) + (+l.split('\t')[1] || 0), 0);
    return { part: p, areas: p === 'replay' ? 2 : Object.keys(PARTS[p]).length, lines: sum(src), changed, commits: commits.length, last: name };
  });
  rows.sort((a, b) => b.changed - a.changed || b.commits - a.commits);
  console.log('Source changed since each part was last audited, most first:');
  for (const r of rows)
    console.log(
      `  ${r.part.padEnd(8)} ${String(r.changed).padStart(5)} lines changed in ${String(r.commits).padStart(3)} commits` +
        ` · ${r.lines} lines, ${r.areas} area${r.areas > 1 ? 's' : ''} · last: ${r.last}`,
    );
}
if (problems.length) {
  console.error('\nFix the list in parts.cjs:\n  ' + problems.join('\n  '));
  process.exitCode = 1;
}
