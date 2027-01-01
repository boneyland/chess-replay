// ---------- Share and export ----------
// The Share and export dialog: the position's FEN, the game's PGN, a browser analysis to download, and the video export
// with its settings (useExportSettings)

// Share and export's copy button: an icon that turns to a tick for 1.5 s once the clipboard has taken text();
// onFail(text) where the clipboard is refused, onFail(null, error) where text() itself failed
function CopyButton({ label, text, onFail }) {
  const [done, setDone] = React.useState(false);
  React.useEffect(() => {
    if (done) {
      const id = setTimeout(() => setDone(false), 1500);
      return () => clearTimeout(id);
    }
  }, [done]);
  const run = () => {
    let v = null;
    try {
      v = text();
      navigator.clipboard.writeText(v).then(
        () => setDone(true),
        () => onFail(v),
      );
    } catch (e) {
      if (v != null) return onFail(v);
      console.error('Copy failed', e);
      onFail(null, e);
    }
  };
  return (
    <button
      type="button"
      className={'twk-btn secondary xfer-copy' + (done ? ' done' : '')}
      aria-label={label}
      title={done ? 'Copied' : label}
      onClick={run}
    >
      <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
        <path
          d={done ? TICK : COPY}
          stroke="currentColor"
          strokeWidth="1.6"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    </button>
  );
}

// The video export's settings, read from the stored ones (a value no longer offered gets the default), the stretch of
// the game to export (clip: plies from -1, the title card, to N, after the end card), and run() to export it: the
// picture board drawn through the sliders first, as an export paints that picture rather than the page's CSS filter.
// gameKey: the game's number (a new one starts the clip over; an analysis landing on the same game doesn't); MV, TM: the
// game as the video shows it and its timing; frameW the page's width, for the WebP widths; stem the files' name
// held.current: { MV, TM } as the last export started, which the stage shows while the export runs
function useExportSettings({
  t,
  setTweak,
  gameKey,
  MV,
  TM,
  frameW,
  stem,
  saveFile,
  pieceSet,
  boardTheme,
  boardAdj,
  soundSet,
  soundVolume,
}) {
  const EC = window.ExportChoices;
  // whether this browser encodes WebM and the sounds is known a moment after the page loads
  const [webmOk, setWebmOk] = React.useState(WEBM_OK),
    [audioOk, setAudioOk] = React.useState(AUDIO_OK);
  React.useEffect(() => {
    let on = true;
    WEBM_EXPORT.then((ok) => on && setWebmOk(ok));
    AUDIO_EXPORT.then((ok) => on && setAudioOk(ok));
    return () => {
      on = false;
    };
  }, []);
  const {
    fps: exportFps,
    formats,
    format: exportFormat,
    webp,
    webpWidths,
    webpWidth,
    webpQuality,
    mp4Quality,
    mp4Vfr,
  } = EC.read(t, { video: VIDEO_EXPORT, webm: webmOk, webp: WEBP_EXPORT }, frameW);
  const webpPx = (x) => EC.widthLabel(x, frameW),
    sound = t.sound !== false;
  // the old setting was a ratio, 'Full' or 'Half': carry it over once
  React.useEffect(() => {
    if (t.webpSize !== undefined) {
      setTweak('webpWidth', t.webpSize === 'Full' ? 0 : 'Half');
      setTweak('webpSize', undefined);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- carries the old setting over once, when the dialog opens
  }, []);
  const silent = EC.silent(exportFormat, sound, audioOk);
  const video = useVideoExport({
    fps: exportFps,
    format: exportFormat,
    webp: { width: webpWidth, quality: webpQuality },
    mp4Quality,
    mp4Vfr: mp4Vfr && !webp,
    stem,
    save: (name, blob) => saveFile(name, blob, blob.type),
  });
  const ncNote = EC.ncNote({ pieceSet, soundSet, sound, format: exportFormat });
  const [clip, setClip] = React.useState(EC.ALL);
  React.useEffect(() => {
    setClip(window.ExportChoices.ALL);
  }, [gameKey]);
  const stretch = EC.clip(clip, MV.plies.length),
    { from: clipFrom, to: clipTo } = stretch;
  const clipOpts = React.useMemo(
    () => ({
      ...EC.clipLists(MV, TM),
      S: window.ChessCore.schedule(MV, window.ChessCore.cues(TM.scenes), TM.d),
    }),
    [EC, MV, TM],
  );
  const clipT = clipOpts.at(clipFrom, clipTo),
    clipFromOpts = clipOpts.from,
    clipToOpts = clipOpts.to.filter((o) => o.i >= clipFrom);
  const clipSuffix = EC.clipSuffix(MV, stretch);
  // the game and timing the export started from: the stage keeps showing them until it ends (GameApp), as its stretch,
  // frame count and soundtrack were worked out from them, though an analysis or a Queen answer that lands meanwhile
  // changes MV and TM (new marks and reading times move every later move)
  const held = React.useRef(null);
  // the export's overlay shows (and the page is inert) from the click; the board's picture renders under it, as the
  // export's first step. A second Export meanwhile starts nothing (video.run's own guard, set at once)
  const run = () => {
    if (video.busy) return Promise.resolve();
    held.current = { MV, TM };
    return video.run({
      start: clipT.start,
      end: clipT.end,
      suffix: clipSuffix,
      prepare: () => window.BoardThemes.render(boardTheme.id, boardAdj).catch(() => null),
      audio:
        !sound || webp
          ? null
          : () =>
              window.Sfx.renderTrack(
                window.Sfx.fetchSound,
                soundSet,
                window.Sfx.track(MV, clipOpts.S, clipT.start, clipT.end),
                soundVolume,
                clipT.end - clipT.start,
              ),
    });
  };
  return {
    video,
    held,
    exportFps,
    formats,
    exportFormat,
    webp,
    webpWidths,
    webpWidth,
    webpPx,
    webpQuality,
    mp4Quality,
    mp4Vfr,
    ncNote,
    silent,
    clipFrom,
    clipTo,
    clipFromOpts,
    clipToOpts,
    setClip,
    clipT,
    clipSuffix,
    run,
  };
}

// fen: the position's, as it was when the dialog opened; board: a free board (its moves are the PGN), else the loaded
// game's annotated and raw PGN; editing: Edit position covers the loaded game, so it can't be exported.
// pgn: { board, saveBoard, annotated, saveAnnotated, raw, saveRaw, saveAnalysis (or null), notes (or null: the game has
// none), saveNotes }, each text a function. x: useExportSettings. onFail(what) is the copy button's onFail; onReplay replays a board's moves
// as a game; onExport runs the export. Both are in the button row, in reach wherever the settings are scrolled to
function ShareDialog({ fen, board, editing, pgn, x, setTweak, onFail, onReplay, onExport, onClose }) {
  return (
    <DialogBox label="Share and export" part="share" className="xfer-box" onClose={onClose}>
      <DialogBody>
        <TweakSection label="FEN">
          <div className="xfer-row">
            <input
              className="xfer-field"
              type="text"
              readOnly
              value={fen}
              aria-label="FEN"
              spellCheck={false}
              onFocus={(e) => e.target.select()}
            />
            <CopyButton label="Copy FEN" text={() => fen} onFail={onFail('FEN')} />
          </div>
        </TweakSection>
        <TweakSection label="PGN">
          {board ? (
            <div className="xfer-row">
              <TweakButton secondary label="Download" onClick={pgn.saveBoard} />
              <CopyButton label="Copy PGN" text={pgn.board} onFail={onFail('PGN')} />
            </div>
          ) : (
            <>
              <div className="xfer-row">
                <TweakButton secondary label="Download annotated" onClick={pgn.saveAnnotated} />
                <CopyButton label="Copy annotated PGN" text={pgn.annotated} onFail={onFail('PGN')} />
              </div>
              <div className="xfer-row">
                <TweakButton secondary label="Download raw" onClick={pgn.saveRaw} />
                <CopyButton label="Copy raw PGN" text={pgn.raw} onFail={onFail('PGN')} />
              </div>
              <div className="twk-note">
                Annotated: the marks, evals, clocks, commentary, Queen’s answers and better lines (the PGN’s or the
                analysis’s, as Game › Evaluations from is set). Raw: the tags and the moves alone.
              </div>
            </>
          )}
        </TweakSection>
        {!board && pgn.notes && (
          <TweakSection label="Notes">
            <div className="xfer-row">
              <TweakButton secondary label="Download notes" onClick={pgn.saveNotes} />
              <CopyButton label="Copy notes" text={pgn.notes} onFail={onFail('notes file')} />
            </div>
            <div className="twk-note">The game’s notes, as a notes file that Import game reads back.</div>
          </TweakSection>
        )}
        {!board && pgn.saveAnalysis && (
          <TweakSection label="Analysis">
            <TweakButton secondary label="Download analysis" onClick={pgn.saveAnalysis} />
          </TweakSection>
        )}
        {!board && editing ? (
          <TweakSection label="Export video">
            <div className="twk-note">
              Edit position is open over the game: close it (Done or Cancel) to export the game.
            </div>
          </TweakSection>
        ) : !board && !x.formats.length ? (
          <TweakSection label="Export video">
            <div className="twk-note twk-err">{EXPORT_NONE}</div>
          </TweakSection>
        ) : !board ? (
          <TweakSection label="Export video">
            {x.formats.length > 1 && (
              <TweakRadio
                id="tw-format"
                label="Export as"
                value={x.exportFormat}
                options={x.formats}
                onChange={(v) => setTweak('exportFormat', v)}
              />
            )}
            {!VIDEO_EXPORT && <div className="twk-note twk-err">{EXPORT_NO_VIDEO}</div>}
            {!WEBP_EXPORT && <div className="twk-note">{EXPORT_NO_WEBP}</div>}
            {x.webp && (
              <>
                <TweakSelect
                  id="tw-webp-width"
                  label="WebP width"
                  value={x.webpPx(x.webpWidth)}
                  options={x.webpWidths.map(x.webpPx)}
                  onChange={(v) =>
                    setTweak(
                      'webpWidth',
                      x.webpWidths.find((w) => x.webpPx(w) === v),
                    )
                  }
                />
                <TweakSlider
                  id="tw-webp-q"
                  label="WebP quality"
                  value={x.webpQuality}
                  min={window.ExportChoices.WEBP_QUALITY.min}
                  max={window.ExportChoices.WEBP_QUALITY.max}
                  step={window.ExportChoices.WEBP_QUALITY.step}
                  format={(v) => (v >= 100 ? 'Lossless' : v)}
                  onChange={(v) => setTweak('webpQuality', v)}
                />
              </>
            )}
            {!x.webp && (
              <TweakSelect
                id="tw-mp4-q"
                label={`${x.exportFormat} quality`}
                value={x.mp4Quality}
                options={window.ExportChoices.MP4_QUALITIES}
                onChange={(v) => setTweak('mp4Quality', v)}
              />
            )}
            {!x.webp && (
              <TweakToggle
                id="tw-mp4-vfr"
                label="Variable frame rate"
                info="A frame that doesn’t change (a pause, the title and end cards) isn’t encoded: the frame before is held for its time. The frame rate is then the most frames a second a move’s animation gets. Some players and editors seek a variable-rate video less smoothly."
                value={x.mp4Vfr}
                onChange={(v) => setTweak('mp4Vfr', v)}
              />
            )}
            <TweakSelect
              id="tw-fps"
              label={!x.webp && x.mp4Vfr ? 'Export frame rate (at most)' : 'Export frame rate'}
              value={x.exportFps + ' fps'}
              options={window.ExportChoices.FPS.map((f) => f + ' fps')}
              onChange={(v) => setTweak('exportFps', parseInt(v, 10))}
            />
            <div className="twk-pair">
              <TweakSelect
                id="tw-clip-from"
                label="From"
                aria="Export from"
                value={x.clipFromOpts.find((o) => o.i === x.clipFrom).s}
                options={x.clipFromOpts.map((o) => o.s)}
                onChange={(v) => x.setClip((c) => ({ ...c, from: x.clipFromOpts.find((o) => o.s === v).i }))}
              />
              <TweakSelect
                id="tw-clip-to"
                label="To"
                aria="Export to"
                value={x.clipToOpts.find((o) => o.i === x.clipTo).s}
                options={x.clipToOpts.map((o) => o.s)}
                onChange={(v) => x.setClip((c) => ({ ...c, to: x.clipToOpts.find((o) => o.s === v).i }))}
              />
            </div>
            <div className="twk-note">
              Renders every frame in this tab: about{' '}
              {window.ChessCore.fmtLen(Math.ceil((x.clipT.end - x.clipT.start) * x.exportFps * 0.04))} for{' '}
              {x.clipSuffix ? 'these moves' : 'this game'}, longer on a phone. Higher frame rates are smoother but
              slower. Each move’s clip runs from just before it until the board settles. {x.ncNote}
              {x.webp
                ? 'No sound, and it loops; a smaller width or quality makes a smaller file, and Lossless a much larger one.'
                : x.silent
                  ? `No move sounds: this browser can’t encode ${x.exportFormat === 'WebM' ? 'Opus' : 'AAC or Opus'} audio, so the video is silent. A lower quality makes a smaller file.`
                  : 'Includes move sounds when on; a lower quality makes a smaller file.'}
            </div>
          </TweakSection>
        ) : (
          !window.PlayCore.inProgress(board) && (
            <TweakSection label="Export video">
              <div className="twk-note">
                {board.steps.length
                  ? 'A video or WebP is made from a loaded game: replay these moves as one, then export it here.'
                  : 'Play some moves first; then they can be replayed as a game and exported as a video.'}
              </div>
            </TweakSection>
          )
        )}
      </DialogBody>
      <div className="dlg-btns">
        <button type="button" className="twk-btn secondary" data-autofocus onClick={onClose}>
          Close
        </button>
        {!board && !editing && x.formats.length > 0 && (
          <button type="button" className="twk-btn" disabled={x.video.busy} onClick={onExport}>
            {window.ExportChoices.exportLabel(x.exportFormat, x.clipT.end - x.clipT.start)}
          </button>
        )}
        {board && !window.PlayCore.inProgress(board) && board.steps.length > 0 && (
          <button type="button" className="twk-btn" onClick={onReplay}>
            Replay these moves as a game
          </button>
        )}
      </div>
    </DialogBox>
  );
}
