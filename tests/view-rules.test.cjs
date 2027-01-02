// Small rules kept inside the views' joined JSX files (load.cjs: source, line, between), taken out by name and run in a vm
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'),
  path = require('path'),
  vm = require('vm');
const { loadUnit, source, line, between } = require('./load.cjs');
loadUnit('chess-core.js');
loadUnit('analysis-core.js');
loadUnit('board-themes.js');
loadUnit('theme.js');
const CC = window.ChessCore,
  A = window.AnalysisCore;

// the declarations' value of `name`, run together in one context with `fakes`
function rule(name, code, fakes = {}) {
  const ctx = vm.createContext({ window, ...fakes });
  vm.runInContext(code.join('\n'), ctx);
  return vm.runInContext(name, ctx);
}
// an object made in the vm, as one of this realm's (deepEqual compares prototypes)
const plain = (x) => JSON.parse(JSON.stringify(x));

// WCAG's contrast between two #rrggbb colours
const lum = (hex) => {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a, b) => (Math.max(lum(a), lum(b)) + 0.05) / (Math.min(lum(a), lum(b)) + 0.05);

test('coordInk: the board’s own colours, or black or white at 4.5:1 and over with more contrast asked for', () => {
  const inkWith = (more) =>
    rule(
      'coordInk',
      [source('game-video-core.jsx', 'const relLum ='), source('game-video-core.jsx', 'const coordInk =')],
      {
        MORE_MQ: more == null ? null : { matches: more },
      },
    );
  const B = { onLight: '#b58863', onDark: '#f0d9b5' }; // each square's colour on the other: a light square is onDark
  for (const off of [null, false])
    assert.deepEqual([inkWith(off)(B, true), inkWith(off)(B, false)], ['#b58863', '#f0d9b5']);
  const ink = inkWith(true);
  // every board the page has, and greys through the range where black and white swap
  const squares = Array.from({ length: 256 }, (_, i) => '#' + i.toString(16).padStart(2, '0').repeat(3));
  for (const b of window.BoardThemes.THEMES) {
    const c = window.BoardThemes.colours(b.id);
    squares.push(c.onLight, c.onDark);
  }
  for (const sq of squares) {
    for (const light of [true, false]) {
      const got = ink(light ? { onLight: '#777777', onDark: sq } : { onLight: sq, onDark: '#777777' }, light);
      assert.match(got, /^#(000000|ffffff)$/, sq);
      assert.ok(contrast(got, sq) >= 4.5, `${got} on ${sq}: ${contrast(got, sq).toFixed(2)}`);
    }
  }
  assert.equal(
    ink({ onLight: 'rgb(1, 2, 3)', onDark: 'red' }, true),
    'rgb(1, 2, 3)',
    'a colour it can’t read: its own',
  );
});

test('fmtEta: to 5 s under a minute, to 10 s under 5 min, then to the minute', () => {
  const eta = rule('fmtEta', [source('stockfish.jsx', 'const fmtEta =')]);
  for (const [s, want] of [
    [null, ''],
    [0, 'about 5 s left'],
    [12, 'about 10 s left'],
    [57, 'about 55 s left'],
    [58, 'about 1 min left'], // never "60 s"
    [64, 'about 1 min left'],
    [66, 'about 1 min 10 s left'],
    [118, 'about 2 min left'],
    [299, 'about 5 min left'],
    [300, 'about 5 min left'],
    [340, 'about 6 min left'],
  ])
    assert.equal(eta(s), want, String(s));
});

test('lineArrows: one per line, as thick as its winning chances stand between the worst line and the best', () => {
  const arrows = (r) => plain(rule('lineArrows', [source('stockfish.jsx', 'const lineArrows =')])(r));
  assert.equal(arrows(null), null);
  assert.equal(arrows({ pv: [] }), null);
  assert.deepEqual(arrows({ pv: ['e2e4', 'e7e5'] }), [{ uci: 'e2e4', k: 1 }], 'one line');
  const lines = [
    { k: 1, cp: 60, pv: ['e2e4'] },
    { k: 2, cp: 20, pv: ['d2d4'] },
    { k: 3, cp: -300, pv: ['g2g4'] },
    { k: 4, cp: 0, pv: [] }, // a line with no move yet has no arrow
  ];
  const got = arrows({ lines });
  assert.deepEqual(
    got.map((a) => [a.uci, a.k]),
    [
      ['e2e4', 1],
      ['d2d4', 2],
      ['g2g4', 3],
    ],
  );
  assert.equal(got[0].w, 1);
  assert.equal(got[2].w, 0);
  const gap = (cp) => Math.abs(CC.winChance(60) - CC.winChance(cp));
  assert.ok(Math.abs(got[1].w - (1 - gap(20) / gap(-300))) < 1e-9, String(got[1].w));
  // Black's best is the lowest score: the same rule
  const black = arrows({
    lines: [
      { k: 1, cp: -80, pv: ['a7a6'] },
      { k: 2, cp: 90, pv: ['b7b6'] },
    ],
  });
  assert.deepEqual([black[0].w, black[1].w], [1, 0]);
  // lines level with each other are all as thick as the best; one with no score is the thinnest
  assert.deepEqual(
    arrows({
      lines: [
        { k: 1, cp: 10, pv: ['a2a3'] },
        { k: 2, cp: 10, pv: ['a2a4'] },
        { k: 3, cp: null, pv: ['b2b3'] },
      ],
    }).map((a) => a.w),
    [1, 1, 0],
  );
});

test('nextArrows: Go deeper’s lines or move first, else the analysis’s lines, else its Best line’s first move', () => {
  const next = (M, c, deeper) => {
    const got = rule(
      'nextArrows',
      [source('game-video-core.jsx', 'function nextArrows('), source('game-video-core.jsx', 'const nextLinesOf =')],
      {
        lineArrows: (r) => r.lines.map((l) => 'line ' + l.pv[0]),
        // the SAN of the position after ply c turned into a move, asked with that position's own ply
        playLineCached: (m, at, sans) => [{ uci: `${at}:${sans[0]}` }],
      },
    )(M, c, deeper);
    return got && plain(got);
  };
  const two = [{ pv: ['a2a3'] }, { pv: ['a2a4'] }];
  const M = {
    plies: [{ next: ['Nf3', 'Nc6'] }, { next: ['Nf3'], nextLines: two }, { next: [], nextLines: [two[0]] }, {}],
  };
  assert.deepEqual(next(M, 0), [{ uci: '1:Nf3', k: 1 }], 'the Best line’s first move');
  assert.deepEqual(next(M, 1), ['line a2a3', 'line a2a4'], 'the analysis’s lines');
  assert.equal(next(M, 2), null, 'a single line is not several, and it has no Best line');
  assert.equal(next(M, 3), null);
  assert.equal(next(M, -1), null, 'the start of a game with no analysis');
  assert.deepEqual(next(M, 1, { pv: ['h2h4'], lines: null }), [{ uci: 'h2h4', k: 1 }], 'Go deeper’s one line wins');
  assert.deepEqual(next(M, 0, { pv: ['a2a3'], lines: two }), ['line a2a3', 'line a2a4'], 'and so do its several');
});

// one typewriter across the comment, then Queen's sentence: nh letters of the comment show and nq of Queen's
test('the Commentary typewriter writes the comment out, then Queen’s sentence; a paused page shows it all', () => {
  const code = between('game-video-core.jsx', '  const total = txt.length + qtxt.length;', '  // about 22–27 px');
  const at = (since, { video = true, txt = 'x'.repeat(60), qtxt = 'q'.repeat(40), next = 100 } = {}) =>
    plain(
      vm.runInNewContext(`(() => { ${code}; return [nh, nq]; })()`, {
        txt,
        qtxt,
        video,
        T: 10 + since,
        t0: 10,
        c: 0,
        S: { N: 2, tp: [9, 10 + next] },
        cl01: (x) => Math.max(0, Math.min(1, x)),
        Math,
      }),
    );
  assert.deepEqual(at(0, { video: false }), [60, 40], 'paused');
  assert.deepEqual(at(0), [0, 0]);
  // 100 letters at 60 a second
  assert.deepEqual(at(0.5), [30, 0]);
  assert.deepEqual(at(1.25), [60, 15], 'the comment whole before Queen begins');
  assert.deepEqual(at(5), [60, 40]);
  // a move held briefly: done within 45% of its time
  assert.deepEqual(at(0.95, { next: 2 }), [60, 40]);
  assert.deepEqual(at(1, { txt: '', qtxt: '' }), [0, 0]);
});

test('writeQueenCache: false when the storage is full, null when there is none, so the panel says which', () => {
  const write = (setItem) =>
    rule('writeQueenCache', [source('queen.jsx', 'function writeQueenCache(')], {
      QUEEN_STORE: 'q',
      localStorage: { setItem },
    })({ e2e4: {} });
  const failing = (name) => () => {
    throw Object.assign(new Error('no'), { name });
  };
  const kept = [];
  assert.equal(
    write((k, v) => kept.push([k, v])),
    true,
  );
  assert.deepEqual(kept, [['q', '{"e2e4":{}}']]);
  assert.equal(write(failing('QuotaExceededError')), false);
  assert.equal(write(failing('NS_ERROR_DOM_QUOTA_REACHED')), false, 'Firefox’s name for it');
  assert.equal(write(failing('SecurityError')), null);
});

// ---- app/theme.js: the ratios its comments give ----
// a over b, where a is '#rrggbb' or 'rgba(r, g, b, a)'
const over = (a, b) => {
  const m = a.match(/^rgba\((\d+), (\d+), (\d+), ([\d.]+)\)$/);
  if (!m) return a;
  const hex = [1, 2, 3].map((i) => {
    const under = parseInt(b.slice(2 * i - 1, 2 * i + 1), 16);
    return Math.round(+m[i] * m[4] + under * (1 - m[4]))
      .toString(16)
      .padStart(2, '0');
  });
  return '#' + hex.join('');
};
test('the themes’ text keeps 4.5:1 where it stands and Queen’s 5:1, in both and with more contrast', () => {
  const T = window.THEME;
  for (const [mode, t] of [
    ['light', T.light],
    ['dark', T.dark],
    ['light, more contrast', { ...T.light, ...T.lightMore }],
    ['dark, more contrast', { ...T.dark, ...T.darkMore }],
  ]) {
    const btn = t.btn === 'var(--raise)' ? t.raise : t.btn;
    const check = (ink, on, least) => {
      const c = contrast(over(t[ink], on), on);
      assert.ok(c >= least, `${mode}: ${ink} on ${on} is ${c.toFixed(2)}:1, under ${least}:1`);
    };
    for (const ink of ['ink', 'dim']) check(ink, t.bg, 4.5);
    for (const ink of ['ink', 'dim', 'accent', 'danger', 'ok', 'warn']) check(ink, t.panel, 4.5);
    check('queen', t.panel, 5);
    check('ink', btn, 4.5);
    check('queen', btn, 5);
    check('accentInk', t.accent, 4.5);
    if (/more/.test(mode)) check('dim', t.panel, 7);
  }
});

// ---- lists kept by hand ----
const read = (f) => fs.readFileSync(path.join(__dirname, '..', 'app', f), 'utf8');
const defaults = JSON.parse(
  // the literal in shell.html, a script's object
  JSON.stringify(vm.runInNewContext('(' + read('shell.html').match(/window\.TWEAK_DEFAULTS = (\{.*?\});?\n/)[1] + ')')),
);

// each Reset puts back a list of settings by name: one left out would leave the button up, doing nothing
test('the two engine Resets put back every setting their engine reads, and no other', () => {
  const threading = { on: true, cores: 8 };
  const settings = (t) => A.engineSettings(t, 'lite', threading, A.HASH_MB);
  const was = settings(defaults);
  // values each setting takes, to see which settings change which engine's
  const tries = [1, 2, 3, 4, 5, 8, 10, 12, 16, 18, 20, 30, 32, 64, 128, 256];
  const read = (which) =>
    Object.keys(defaults)
      .filter((k) =>
        tries.some((v) => JSON.stringify(settings({ ...defaults, [k]: v })[which]) !== JSON.stringify(was[which])),
      )
      .sort();
  const listed = (name) =>
    vm.runInNewContext(line('settings-tabs.jsx', `const ${name} = [`).replace(/^const \w+ = /, '')).sort();
  assert.deepEqual(plain(listed('SF_KEYS')), read('own'), 'the Analysis panel’s engine settings');
  assert.deepEqual(plain(listed('KEYS')), read('game'), 'the Analyse the game dialog’s');
});

// Menu › Keyboard shortcuts against the handlers: every key listed is one its group's code reads, and the other way round
test('the Keyboard shortcuts dialog lists the keys the handlers read, group by group', () => {
  const NAMES = {
    '←': ['ArrowLeft'],
    '→': ['ArrowRight'],
    '↑': ['ArrowUp'],
    '↓': ['ArrowDown'],
    Arrows: ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'],
    Esc: ['Escape'],
  };
  const MODIFIERS = ['+', 'Shift', 'Ctrl/Cmd'];
  const groups = vm.runInNewContext(
    source('dialogs.jsx', 'const SHORTCUTS =')
      .replace(/^const \w+ = /, '')
      .replace(/;$/, ''),
  );
  const listed = (title) => {
    const g = groups.find((x) => x.title === title);
    assert.ok(g, title);
    const keys = g.rows.flatMap(([k]) => k.split(/\s+/)).filter((k) => !MODIFIERS.includes(k));
    return [...new Set(keys.flatMap((k) => NAMES[k] || [k]))].sort();
  };
  // the keys a piece of code names: quoted, as an object's keys, or a class of letters
  const handled = (...codes) => {
    const src = codes.join('\n').replace(/\/\/.*$/gm, ''),
      out = new Set();
    for (const [, k] of src.matchAll(
      /\b(Arrow(?:Left|Right|Up|Down)|Escape|Enter|Home|End|PageUp|PageDown|Delete|Backspace|Space|Tab)\b/g,
    ))
      out.add(k);
    for (const [, k] of src.matchAll(/(?:===|!==) '([0f,.])'/g)) out.add(k === 'f' ? 'F' : k);
    if (/' '/.test(src)) out.add('Space');
    for (const [, k] of src.matchAll(/\b([qrbn]): '\1'/g)) out.add(k.toUpperCase());
    for (const [, set] of src.matchAll(/\^\[([a-z]+)\]\$/g)) for (const k of set) out.add(k.toUpperCase());
    return [...out].sort();
  };
  const GVC = 'game-video-core.jsx';
  const flip = between('game-app.jsx', '// F turns the board round', 'setTweak('),
    cursor = source(GVC, 'const cursorStep ='),
    esc = "if (e.code === 'Escape' && (input.promo || input.castle))";
  // TAB: the browser's own, moving the focus
  const TAB = "'Tab'";
  const code = {
    Replay: [between('engine.jsx', 'if (e.code ===', '{ on: !still'), between(GVC, esc, '{ on: keys }'), flip],
    'Free board and games': [between('free-board.jsx', esc, 'if (to == null)'), flip],
    'On the board': [
      between(GVC, '    const to = cursorStep(cursor, e.key);\n    if (promo)', 'const say = promo'),
      cursor,
      TAB,
    ],
    'Seek bar and move list': [
      between('engine.jsx', 'const step = { ArrowLeft', 'if (to == null'),
      between(GVC, 'const moveKey =', 'const moves = []'),
    ],
    'Edit position': [
      between('edit-board.jsx', 'const to = cursorStep(cursor, e.key);', 'else return;'),
      between('edit-board.jsx', "if (e.key !== 'Escape' || overlay", 'onCancel()'),
      cursor,
    ],
    'Menus and dialogs': [
      between('dialogs.jsx', "if (e.key === 'Enter' && (e.ctrlKey", '{'),
      between('dialogs.jsx', "if (e.key === 'Escape') {", 'const stops'),
      line('tweaks.jsx', 'const j = { ArrowRight'),
    ],
  };
  assert.deepEqual(plain(groups.map((g) => g.title)).sort(), Object.keys(code).sort());
  for (const [title, codes] of Object.entries(code)) assert.deepEqual(plain(listed(title)), handled(...codes), title);
});

// Online play: nothing on the page may help a player while the game goes on, and its clock is the room's
test('an online game shows no proof marks while it goes on', () => {
  for (const f of ['board-core.js', 'play-core.js']) loadUnit(f);
  const P = window.PlayCore,
    shows = rule('showsProofs', [line('free-board.jsx', 'const showsProofs =')]);
  const online = { code: 'abcdefghjk', g: 0, you: 'w', proven: { w: false, b: false } },
    free = window.BoardCore.fromFen(),
    game = P.start(free, null, null, { online });
  assert.equal(shows(free), true);
  assert.equal(shows(P.start(free, null)), true, 'a game here ends at once when the position is dead');
  assert.equal(shows(game), false);
  assert.equal(shows(P.resign(game, 0, 'w')), true);
  assert.equal(shows(P.endOnline(game, 'gone')), true);
  // and FreeBoard asks it before it marks a move
  assert.match(source('free-board.jsx', 'function FreeBoard('), /useFirstDead\(showsProofs\(/);
});
test('the editor leaves an online game’s clock alone', () => {
  const P = window.PlayCore,
    B = window.BoardCore,
    left = rule('leftForEditor', [source('edit-board.jsx', 'const leftForEditor =')], { Date: { now: () => 9e15 } });
  const start = (more) => {
    const b = P.start(B.fromFen(), '5+3', null, more);
    return P.move(b, CC.stepFromUci(b.start.pos, 'e2e4'), 1000);
  };
  const online = start({ online: { code: 'abcdefghjk', g: 0, you: 'w', proven: { w: false, b: false } } });
  assert.equal(left(online), online, 'neither charged nor flagged by this page’s clock');
  assert.equal(left(start({})).game.result.reason, 'time');
  assert.equal(left(B.fromFen()), null);
  assert.equal(left(null), null);
  assert.match(source('edit-board.jsx', 'function useEditorFlow('), /leftForEditor\(b\)/);
});

test('clockRuns: the Leave dialog speaks of a running clock only once the game has begun', () => {
  loadUnit('board-core.js');
  loadUnit('play-core.js');
  const clockRuns = rule('clockRuns', [line('game-app.jsx', 'const clockRuns =')]),
    B = window.BoardCore,
    P = window.PlayCore;
  const fresh = P.start(B.fromFen(), '5+0');
  assert.ok(fresh.game.clock, 'a clocked game');
  assert.equal(clockRuns(fresh), false, 'no move played yet');
  const moved = P.move(fresh, CC.stepFromUci(B.pos(fresh), 'e2e4'), 1000);
  assert.equal(clockRuns(moved), true, 'after the first move');
  assert.equal(clockRuns(P.start(B.fromFen(), null)), false, 'no clock');
  assert.equal(clockRuns(null), false);
});
