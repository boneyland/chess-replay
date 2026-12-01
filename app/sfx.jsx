// ---------- move sounds ----------
const sfxPlayer = window.Sfx.createPlayer(window.Sfx.fetchSound);

// A sound when a piece lands: in playback, stepping through the game, and on the moves of a line shown on the board.
// Silent while exporting (the export steps through the player) and when a new game loads. A seek into the middle of
// a move sounds when the board is still again (Sfx.hold).
function useMoveSounds(M, T, S, tw, playing, vline) {
  const on = tw.sound !== false && !tw.mute && !tw.exporting;
  const ply = window.Sfx.landed(T, S);
  const flight = window.Sfx.flying(T, S, ply);
  const step = vline && vline.upto >= 0 ? vline.moves[vline.upto] : null;
  const lineKey = step ? `${vline.at}:${vline.upto}:${step.uci}` : null;
  const prev = React.useRef({ M, ply, held: null, lineKey });
  React.useEffect(() => {
    sfxPlayer.prepare(tw.soundSet);
  }, [tw.soundSet]);
  React.useEffect(() => {
    const p = prev.current;
    const { next, from } = window.Sfx.hold(p, ply, flight);
    prev.current = { M, lineKey, ...next };
    if (!on || p.M !== M) {
      prev.current.held = null;
      return;
    }
    if (lineKey) {
      if (lineKey !== p.lineKey) sfxPlayer.play(tw.soundSet, window.Sfx.kinds(step.san), tw.soundVolume);
      return;
    }
    const c = from === null ? null : window.Sfx.cue(M, from, ply, playing);
    if (c) sfxPlayer.play(tw.soundSet, c.kinds, tw.soundVolume, c.end);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- a sound only when a piece lands (a new ply or line move, or the board still again after a seek into a move); the settings and playing are read as they are then
  }, [M, ply, flight, lineKey]);
}

// the speaker in the transport bar (in the folded menu when the bar is in the sidebar): mutes the move sounds and the
// music at once (the mute setting), leaving Settings › Sound's own toggles as they are
function SoundButton({ on, onChange, className = 'pbtn' }) {
  const label = on ? 'Mute sounds and music' : 'Unmute sounds and music';
  return (
    <button
      type="button"
      className={className}
      onClick={() => onChange(!on)}
      aria-label={label}
      title={label}
      aria-pressed={!on}
    >
      <svg width="28" height="28" viewBox="0 0 16 16" fill="none" aria-hidden="true">
        <path d="M2 6h3l4-3v10l-4-3H2V6z" fill="currentColor" />
        {on ? (
          <path
            d="M11 5.5a3.5 3.5 0 0 1 0 5M12.5 3.5a6 6 0 0 1 0 9"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinecap="round"
          />
        ) : (
          <path d="M11 6l4 4M15 6l-4 4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
        )}
      </svg>
    </button>
  );
}
