// What Share and export offers and what it makes of the stored settings: the formats, sizes and qualities, the stretch of
// the game and the file name's part for it, and the notes on silence and licences. useExportSettings in share-dialog.jsx
// draws it and runs the export (export.jsx)
(function () {
  // frame rates offered in Settings; the export's time scales with it (Share and export's estimate: about 0.04 s a frame)
  const FPS = [8, 12, 15, 24, 30];
  const FORMATS = ['MP4', 'WebM', 'WebP'];
  // WebP widths offered besides the frame's own (the screen-sized page's width at the screen's density): 1676 fills GitHub's 838 px README
  // column on 2× screens. Quality is 50–95 (lossy), or 100: lossless. Encoded straight from the drawn frames, a WebP looks better than one
  // converted from the MP4, though it is larger than the MP4 of the same clip
  const WEBP_WIDTHS = [1676, 1280, 960, 838, 640];
  const WEBP_QUALITY = { min: 50, max: 100, step: 5 };
  // MP4 and WebM quality (one setting, mp4Quality; mp4Bitrate in export.jsx). No Very high: a stage is mostly still, and
  // High already reaches what the encoders do with it (a 1440×900 clip came out the same size at both, 58–63 dB apart); a
  // saved Very high falls back to High
  const MP4_QUALITIES = ['Very low', 'Low', 'Medium', 'High'];

  // The fixed quantizer (0-255, higher is rougher) a WebM's VP9 is encoded at in Chromium, by quality; null for the
  // browsers that keep a bitrate (Firefox says it takes a quantizer and ignores it: Mozilla's bug 1871457). A stage is
  // mostly still, so a bitrate is never used up and only made the WebM 1.5–3 times the MP4. Mediabunny's own numbers
  // (High is 112) are for camera video: tinted patches start to show there on the page's flat colours. Before version 145
  // Chromium's scale ended at 63
  const VP9_QUANTIZERS = { 'Very low': 136, Low: 112, Medium: 88, High: 64 };
  function vp9Quantizer(quality, userAgent) {
    const version = +(/Chrome\/(\d+)/.exec(userAgent) || [])[1];
    if (!version) return null;
    const q = VP9_QUANTIZERS[quality] || VP9_QUANTIZERS.High;
    return version < 145 ? Math.round(q / 4) : q;
  }

  // Mediabunny's level (its bitrate goes by exp(2.5538 × level)) for a quality given as a bitrate. Four times the bitrate for
  // Chromium's H.264: its encoder starved the camera push and the blunder glow, which change the whole picture on every
  // frame (at 30 fps the board went to blocks). On a still stage it spends no more than it needs, so other videos are no
  // larger. Firefox's holds its quality there without
  const LEVELS = { 'Very low': 0, Low: 0.25, Medium: 0.5, High: 0.75 };
  const bitrateLevel = (quality, codec, userAgent) =>
    (LEVELS[quality] ?? LEVELS.High) + (codec === 'avc' && /Chrome\/\d/.test(userAgent) ? Math.log(4) / 2.5538 : 0);

  // The settings to export with, from the stored ones (t): a value no longer offered, or not by this browser, gets the
  // default; the stored one is kept for another browser. can: what the browser encodes { video, webm, webp } (no MP4 or
  // WebM without a video encoder, no WebM without VP9, no WebP without WebAssembly SIMD; maybe none: format is then
  // undefined). frameW: the page's width, for the WebP widths: its own (0, the default), half of it ('Half') and fixed
  // ones below it, largest first
  function read(t, can, frameW) {
    const formats = FORMATS.filter((f) => (f === 'WebP' ? can.webp : can.video && (f !== 'WebM' || can.webm)));
    const format = formats.includes(t.exportFormat) ? t.exportFormat : formats[0];
    const halfW = Math.round(frameW / 2),
      px = (x) => (x === 'Half' ? halfW : x || frameW);
    const webpWidths = [0]
      .concat(
        WEBP_WIDTHS.filter((x) => x < frameW && x !== halfW),
        'Half',
      )
      .sort((a, b) => px(b) - px(a));
    return {
      fps: FPS.includes(+t.exportFps) ? +t.exportFps : 8,
      formats,
      format,
      webp: format === 'WebP',
      webpWidths,
      webpWidth: webpWidths.includes(t.webpWidth) ? t.webpWidth : webpWidths.includes(+t.webpWidth) ? +t.webpWidth : 0,
      webpQuality: Math.min(WEBP_QUALITY.max, Math.max(WEBP_QUALITY.min, +t.webpQuality || 75)),
      mp4Quality: MP4_QUALITIES.includes(t.mp4Quality) ? t.mp4Quality : 'High',
      mp4Vfr: t.mp4Vfr === true,
    };
  }
  // a WebP width as the list shows it
  const widthLabel = (x, frameW) =>
    x === 'Half' ? `${Math.round(frameW / 2)} px (half)` : x ? x + ' px' : `${frameW} px (full)`;

  // Sound on, but no encoder for it here: the MP4 or WebM comes out silent. audio: { aac, opus }, or null while unknown
  const silent = (format, sound, audio) =>
    format !== 'WebP' && sound && !!audio && !(format === 'WebM' ? audio.opus : audio.aac || audio.opus);

  // What an export would carry under a non-commercial licence (CC BY-NC-SA), as the note to show ('' for none): such a
  // video may not be used commercially. pieceSet: PieceSets' entry; soundSet: the sounds' name; sound: whether the file
  // gets any (a WebP has none)
  function ncNote({ pieceSet, soundSet, sound, format }) {
    const parts = [
      window.PieceSets.NON_COMMERCIAL.includes(pieceSet.id) && `${pieceSet.name} pieces`,
      format !== 'WebP' &&
        sound &&
        window.Sfx.NON_COMMERCIAL.includes(soundSet) &&
        `${soundSet.replace(/^Lichess /, '')} sounds`,
    ].filter(Boolean);
    if (!parts.length) return '';
    const them = parts.length > 1 ? 'them' : 'it';
    return `The ${parts.join(' and ')} are under a non-commercial licence (CC BY-NC-SA): a video made with ${them} may not be used commercially, on a monetised channel for one, and should credit ${them} (Settings › View and Sound name the authors). `;
  }

  // The stretch to export, in plies: from -1 starts on the title card, to n (the ply count) ends after the end card.
  // ALL is the whole game; clip() holds a chosen stretch to a game of n plies, its end never before its start
  const ALL = { from: -1, to: Infinity };
  function clip(c, n) {
    const from = Math.min(c.from, n - 1);
    return { from, to: Math.max(from, Math.min(c.to, n)) };
  }
  // The From and To lists, [{ i: the ply, s: its name and time }], and at(from, to): the stretch in seconds
  // (ChessCore.clipRange). M, TM: the game as the video shows it and its timing
  function clipLists(M, TM) {
    const { clipRange, moveLabel, fmtLen } = window.ChessCore,
      at = clipRange(M, TM),
      plies = M.plies.map((p, i) => ({ i, l: moveLabel(M, i), t: at(i, i) }));
    return {
      at,
      from: [{ i: -1, s: 'Title card · 0:00' }].concat(
        plies.map((o) => ({ i: o.i, s: `${o.l} · ${fmtLen(o.t.start)}` })),
      ),
      to: plies
        .map((o) => ({ i: o.i, s: `${o.l} · ${fmtLen(o.t.end)}` }))
        .concat([{ i: M.plies.length, s: `End card · ${fmtLen(TM.total)}` }]),
    };
  }
  // the file name's part for a stretch, by move number and side ("_3w-12b"); '' for the whole game
  function clipSuffix(M, { from, to }) {
    const tag = (i) => `${window.ChessCore.fullMove(M.ply0 + i)}${(M.ply0 + i) % 2 ? 'b' : 'w'}`,
      n = M.plies.length;
    if (from < 0 && to >= n) return '';
    return `_${from < 0 ? 'start' : tag(from)}-${to >= n ? 'end' : tag(to)}`;
  }

  // The button that exports: the format and the stretch's length. The frame rate is left to its setting: the name has to
  // fit beside Close on a phone
  const exportLabel = (format, seconds) => `Export ${format} · ${window.ChessCore.fmtLen(seconds)}`;

  window.ExportChoices = {
    FPS,
    WEBP_QUALITY,
    MP4_QUALITIES,
    vp9Quantizer,
    bitrateLevel,
    ALL,
    read,
    widthLabel,
    silent,
    ncNote,
    clip,
    clipLists,
    clipSuffix,
    exportLabel,
  };
})();
