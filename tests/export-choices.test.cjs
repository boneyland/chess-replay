// ExportChoices (app/export-choices.js): what Share and export offers, and what it makes of the stored settings
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadUnit } = require('./load.cjs');
loadUnit('chess-core.js');
loadUnit('piece-sets.js');
loadUnit('sfx-core.js');
loadUnit('export-choices.js');
const E = window.ExportChoices,
  CC = window.ChessCore;
const CAN = { video: true, webm: true, webp: true };
const NOTHING = { video: false, webm: false, webp: false };
const read = (t = {}, can = {}, w = 1440) => E.read(t, { ...CAN, ...can }, w);

test('the formats offered are those the browser encodes', () => {
  assert.deepEqual(read().formats, ['MP4', 'WebM', 'WebP']);
  assert.deepEqual(read({}, { webm: false }).formats, ['MP4', 'WebP']);
  assert.deepEqual(read({}, { webm: null }).formats, ['MP4', 'WebP'], 'not known yet');
  assert.deepEqual(read({}, { webp: false }).formats, ['MP4', 'WebM']);
  assert.deepEqual(read({}, { video: false }).formats, ['WebP'], 'no video encoder: no WebM either');
  assert.deepEqual(read({}, NOTHING).formats, []);
});

test("a stored format the browser can't write falls back to the first it can", () => {
  assert.equal(read({ exportFormat: 'WebM' }).format, 'WebM');
  assert.equal(read({ exportFormat: 'WebM' }, { webm: false }).format, 'MP4');
  assert.equal(read({ exportFormat: 'MP4' }, { video: false }).format, 'WebP');
  assert.equal(read({ exportFormat: 'GIF' }).format, 'MP4');
  assert.equal(read({}, NOTHING).format, undefined);
  assert.equal(read({ exportFormat: 'WebP' }).webp, true);
  assert.equal(read({ exportFormat: 'MP4' }).webp, false);
});

test('frame rate: a listed one, stored as a number or text, else 8', () => {
  assert.equal(read({ exportFps: 24 }).fps, 24);
  assert.equal(read({ exportFps: '30' }).fps, 30);
  for (const bad of [undefined, 60, 'fast']) assert.equal(read({ exportFps: bad }).fps, 8);
});

test("WebP widths: the page's own, its half and the fixed ones below it, largest first", () => {
  assert.deepEqual(read({}, {}, 1440).webpWidths, [0, 1280, 960, 838, 'Half', 640]);
  assert.deepEqual(read({}, {}, 390).webpWidths, [0, 'Half']);
  assert.deepEqual(read({}, {}, 1280).webpWidths, [0, 960, 838, 'Half'], 'neither its own width nor its half twice');
  assert.deepEqual(read({}, {}, 3000).webpWidths, [0, 1676, 'Half', 1280, 960, 838, 640]);
});

test("a stored WebP width no longer offered is the page's own", () => {
  const at = (webpWidth) => read({ webpWidth }).webpWidth;
  assert.equal(at(960), 960);
  assert.equal(at('960'), 960);
  assert.equal(at('Half'), 'Half');
  assert.equal(at(1676), 0, 'wider than the page');
  assert.equal(at(undefined), 0);
  assert.equal(at('wide'), 0);
});

test('WebP widths as listed', () => {
  assert.equal(E.widthLabel(0, 1440), '1440 px (full)');
  assert.equal(E.widthLabel('Half', 1441), '721 px (half)');
  assert.equal(E.widthLabel(960, 1440), '960 px');
});

test('WebP quality is 50 to 100, by default 75', () => {
  const q = (webpQuality) => read({ webpQuality }).webpQuality;
  assert.deepEqual([undefined, 'x', 10, 50, '85', 100, 400].map(q), [75, 75, 50, 50, 85, 100, 100]);
});

test('MP4 quality and variable frame rate', () => {
  assert.equal(read({ mp4Quality: 'Low' }).mp4Quality, 'Low');
  assert.equal(read({ mp4Quality: 'Very high' }).mp4Quality, 'High', 'no longer offered');
  assert.equal(read().mp4Quality, 'High');
  assert.equal(read({ mp4Vfr: true }).mp4Vfr, true);
  for (const off of [undefined, false, 'yes']) assert.equal(read({ mp4Vfr: off }).mp4Vfr, false);
});

test('a video with sound on is silent where nothing encodes its sound', () => {
  const none = { aac: false, opus: false },
    aac = { aac: true, opus: false },
    opus = { aac: false, opus: true };
  assert.equal(E.silent('MP4', true, none), true);
  assert.equal(E.silent('MP4', true, aac), false);
  assert.equal(E.silent('MP4', true, opus), false, 'an MP4 can hold Opus');
  assert.equal(E.silent('WebM', true, opus), false);
  assert.equal(E.silent('WebM', true, aac), true, "a WebM can't hold AAC");
  assert.equal(E.silent('MP4', true, null), false, 'not known yet');
  assert.equal(E.silent('MP4', false, none), false, 'sound off: nothing is missing');
  assert.equal(E.silent('WebP', true, none), false, 'a WebP never has any');
});

test('the non-commercial note names the pieces and sounds the file carries', () => {
  const nc = window.PieceSets.byId('xkcd'),
    free = window.PieceSets.byId('merida'),
    lisp = 'Lichess lisp';
  const note = (o) => E.ncNote({ pieceSet: free, soundSet: 'Lichess piano', sound: true, format: 'MP4', ...o });
  assert.equal(note({}), '');
  const pieces = note({ pieceSet: nc });
  assert.ok(pieces.startsWith(`The ${nc.name} pieces are under a non-commercial licence (CC BY-NC-SA)`), pieces);
  assert.match(pieces, /made with it may not be used commercially, .* should credit it \(/);
  const sounds = note({ soundSet: lisp });
  assert.ok(sounds.startsWith('The lisp sounds are under'), sounds);
  assert.equal(note({ soundSet: lisp, sound: false }), '', 'sound off');
  assert.equal(note({ soundSet: lisp, format: 'WebP' }), '', 'a WebP has no sound');
  const both = note({ pieceSet: nc, soundSet: lisp });
  assert.ok(both.startsWith(`The ${nc.name} pieces and lisp sounds are under`), both);
  assert.match(both, /made with them .* should credit them \(/);
  assert.equal(note({ pieceSet: nc, soundSet: lisp, format: 'WebP' }), pieces, 'a WebP still has the pieces');
});

test('the stretch is held to the game, its end never before its start', () => {
  assert.deepEqual(E.clip(E.ALL, 40), { from: -1, to: 40 });
  assert.deepEqual(E.clip({ from: 5, to: 9 }, 40), { from: 5, to: 9 });
  assert.deepEqual(E.clip({ from: 12, to: 9 }, 40), { from: 12, to: 12 });
  assert.deepEqual(E.clip({ from: 60, to: 70 }, 40), { from: 39, to: 40 }, 'a shorter game');
});

test('the From and To lists: each move with its time, the title card before and the end card after', () => {
  const M = CC.buildGame({ pgn: '1. e4 e5 2. Nf3 $1 Nc6 *' }),
    TM = CC.timing(M, { secondsPerMove: 1.6, keyHold: 1.5 }),
    L = E.clipLists(M, TM),
    at = CC.clipRange(M, TM),
    len = CC.fmtLen;
  assert.deepEqual(
    L.from.map((o) => o.i),
    [-1, 0, 1, 2, 3],
  );
  assert.deepEqual(
    L.to.map((o) => o.i),
    [0, 1, 2, 3, 4],
  );
  assert.equal(L.from[0].s, 'Title card · 0:00');
  assert.equal(L.to[4].s, `End card · ${len(TM.total)}`);
  assert.equal(L.from[3].s, `2. Nf3! · ${len(at(2, 2).start)}`, 'From: when it starts');
  assert.equal(L.to[3].s, `2… Nc6 · ${len(at(3, 3).end)}`, 'To: when it has settled');
  assert.notEqual(len(at(3, 3).end), len(at(3, 3).start));
  assert.deepEqual(L.at(1, 2), at(1, 2));
});

test('the file name says which moves, unless it is the whole game', () => {
  const M = CC.buildGame({ pgn: '1. e4 e5 2. Nf3 Nc6 *' }),
    s = (from, to) => E.clipSuffix(M, { from, to });
  assert.equal(s(-1, 4), '');
  assert.equal(s(0, 3), '_1w-2b');
  assert.equal(s(-1, 2), '_start-2w');
  assert.equal(s(1, 4), '_1b-end');
  const B = CC.buildGame({ pgn: '[SetUp "1"]\n[FEN "4k3/8/8/8/8/8/8/4K2R b K - 0 30"]\n\n30... Kd8 31. Kd2 *' });
  assert.equal(E.clipSuffix(B, { from: 0, to: 1 }), '_30b-31w');
});

const UA = {
  chromium: 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.0.0 Safari/537.36',
  chromium144: 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/144.0.0.0 Safari/537.36',
  firefox: 'Mozilla/5.0 (X11; Linux x86_64; rv:163.0) Gecko/20100101 Firefox/163.0',
  safari:
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Safari/605.1.15',
};

test("Chromium's VP9 gets a fixed quantizer, rougher at each lower quality", () => {
  const q = (ua) => E.MP4_QUALITIES.map((quality) => E.vp9Quantizer(quality, ua));
  assert.deepEqual(q(UA.chromium), [136, 112, 88, 64], 'Very low to High');
  assert.deepEqual(q(UA.chromium144), [34, 28, 22, 16], 'before 145 the scale ended at 63');
  assert.equal(E.vp9Quantizer('Very high', UA.chromium), 64, 'an unknown quality is High');
});

test('other browsers keep a bitrate: Firefox takes a quantizer and ignores it', () => {
  assert.equal(E.vp9Quantizer('High', UA.firefox), null);
  assert.equal(E.vp9Quantizer('High', UA.safari), null);
});

test("Chromium's H.264 gets four times the bitrate, which its encoder spends only on a busy stretch", () => {
  const level = (codec, ua) => E.MP4_QUALITIES.map((quality) => E.bitrateLevel(quality, codec, ua));
  const plain = [0, 0.25, 0.5, 0.75];
  assert.deepEqual(level('avc', UA.firefox), plain, "Mediabunny's own levels");
  assert.deepEqual(level('avc', UA.safari), plain);
  assert.deepEqual(level('vp9', UA.chromium), plain, 'only for H.264');
  // Mediabunny's bitrate goes by exp(2.5538 × level)
  for (const [k, l] of level('avc', UA.chromium).entries())
    assert.ok(Math.abs(Math.exp(2.5538 * (l - plain[k])) - 4) < 0.01, `${E.MP4_QUALITIES[k]}: ${l}`);
  assert.equal(E.bitrateLevel('Very high', 'avc', UA.firefox), 0.75, 'an unknown quality is High');
});

test('the Export button names the format and the length', () => {
  assert.equal(E.exportLabel('MP4', 158), 'Export MP4 · 2:38');
  assert.equal(E.exportLabel('WebP', 9), 'Export WebP · ' + CC.fmtLen(9));
});
