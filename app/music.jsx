// Background music in the page: useMusic (in GameApp, above every view, so a view switch doesn't touch it) drives the
// one MusicPlayer from the settings and the viewer's library; MusicSettings is Settings › Sound's Music group
// (docs/spec/music.md)

// the library (bundled tracks, then the viewer's own, oldest first), the player's state and the viewer's actions
function useMusic(t, setTweak) {
  const C = window.MusicCore;
  const [own, setOwn] = React.useState([]);
  const [ready, setReady] = React.useState(false);
  // the library has been read at least once (until then, or while it can't be, own is empty or left as it was)
  const [listed, setListed] = React.useState(false);
  const [state, setState] = React.useState(() => window.MusicPlayer.state());
  const [notes, setNotes] = React.useState([]);
  // a read that fails keeps the library as it was (null), so a playing file of the viewer's isn't taken for removed
  const reload = React.useCallback(
    () =>
      window.MusicLibrary.list().then(
        (rows) => {
          setOwn(rows);
          setListed(true);
          setReady(true);
          return rows;
        },
        () => {
          setReady(true);
          return null;
        },
      ),
    [],
  );
  React.useEffect(() => {
    reload();
  }, [reload]);
  React.useEffect(() => window.MusicPlayer.subscribe(setState), []);
  React.useEffect(() => window.MusicPlayer.onTrack((id) => setTweak('musicTrack', id)), [setTweak]);

  const tracks = React.useMemo(
    () => [
      ...C.FILES.map((f) => ({ id: f.id, title: f.title, sub: f.performer, duration: f.duration, own: false })),
      ...own.map((r) => ({ id: r.id, title: r.name, sub: 'Your file', duration: r.duration, own: true })),
    ],
    [C, own],
  );
  const ids = React.useMemo(() => tracks.map((x) => x.id), [tracks]);
  const order = React.useMemo(() => C.order(t.musicPlaylist, ids), [C, t.musicPlaylist, ids]);
  const orderKey = order.join('\n');
  // the viewer's tracks' names, so the player's messages name them, and their loudness, so they play as loud as the rest
  const names = React.useMemo(() => Object.fromEntries(own.map((r) => [r.id, r.name])), [own]);
  const levels = React.useMemo(() => Object.fromEntries(own.map((r) => [r.id, r.loud || null])), [own]);
  // the player hears the settings once the library is read, so a playlist of the viewer's files doesn't start a bundled
  // track first
  React.useEffect(() => {
    if (!ready) return;
    window.MusicPlayer.set({
      on: !!t.music,
      volume: t.musicVolume,
      background: !!t.musicBackground,
      muted: !!t.mute,
      ids: order,
      current: t.musicTrack,
      names,
      levels,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- order stands for itself by orderKey; musicTrack is read only to start, and changes as each track plays
  }, [ready, t.music, t.musicVolume, t.musicBackground, t.mute, orderKey, names, levels]);
  // each of the viewer's files not yet measured is measured, one at a time, the library read again after each; one
  // whose measuring couldn't start isn't tried again until the next visit
  const measuring = React.useRef(new Set()),
    queue = React.useRef(Promise.resolve());
  React.useEffect(() => {
    const todo = own.filter((r) => r.loud === undefined && !measuring.current.has(r.id));
    if (!todo.length) return;
    for (const r of todo) {
      measuring.current.add(r.id);
      queue.current = queue.current.then(async () => {
        const loud = await window.MusicLibrary.measure(r.id).catch(() => undefined);
        if (loud !== undefined) await reload();
      });
    }
  }, [own, reload]);

  // the latest settings and ids, for the actions that finish after an await
  const latest = React.useRef(null);
  latest.current = { t, ids };
  // before the library is first read, the viewer's files in the playlist count as there, so a tick doesn't drop them
  const toggle = (id, on) =>
    setTweak('musicPlaylist', (p) =>
      C.toggle(
        p,
        listed ? ids : [...new Set([...ids, ...(p || []).filter((x) => !C.BUNDLED_IDS.includes(x))])],
        id,
        on,
      ),
    );
  const play = (id) => {
    if (!order.includes(id)) toggle(id, true);
    if (!t.music) {
      setTweak('musicTrack', id);
      setTweak('music', true);
    } else window.MusicPlayer.play(id);
  };
  // adds run one after another: each ticks its files in a playlist built from the library as the one before left it
  const adding = React.useRef(Promise.resolve());
  const add = (files) => (adding.current = adding.current.then(() => addNow(files)).catch(() => {}));
  async function addNow(files) {
    setNotes([]);
    const { added, errors } = await window.MusicLibrary.add(files);
    const rows = await reload();
    // built from the playlist as it is when it's set, not as this add found it
    if (added.length) {
      const all = [...new Set([...latest.current.ids, ...(rows || []).map((r) => r.id), ...added.map((a) => a.id)])];
      setTweak('musicPlaylist', (p) => {
        for (const a of added) p = C.toggle(p, all, a.id, true);
        return p;
      });
    }
    setNotes(errors);
  }
  async function remove(id) {
    setNotes([]);
    try {
      await window.MusicLibrary.remove(id);
    } catch (e) {
      // still there, so it stays ticked as it was
      setNotes(['That file couldn’t be removed from this browser.']);
      await reload();
      return;
    }
    await reload();
    setTweak('musicPlaylist', (p) => (p && p.includes(id) ? p.filter((x) => x !== id) : p));
  }
  return {
    tracks,
    order,
    state,
    notes,
    supported: window.MusicLibrary.supported(),
    add,
    remove,
    toggle,
    play,
    next: () => window.MusicPlayer.next(),
    prev: () => window.MusicPlayer.prev(),
  };
}

// a Material-style determinate circular progress ring (0–1), drawn from the top clockwise, left of the loading track's
// title
function MusicRing({ fraction }) {
  const r = 6.5,
    len = 2 * Math.PI * r;
  return (
    <svg className="twk-music-ring" viewBox="0 0 18 18" width="18" height="18" aria-hidden="true">
      <circle className="twk-music-ring-track" cx="9" cy="9" r={r} />
      <circle
        className="twk-music-ring-arc"
        cx="9"
        cy="9"
        r={r}
        strokeDasharray={len}
        strokeDashoffset={len * (1 - fraction)}
      />
    </svg>
  );
}

// Settings › Sound's Music group: on/off, its volume, the tracks with a tick each for the playlist, the viewer's files
// (added here, removed after a confirmation), Previous and Next, and the credits
function MusicSettings({ t, setTweak, music }) {
  const C = window.MusicCore;
  const [confirm, setConfirm] = React.useState(null);
  const fileRef = React.useRef(null);
  const { tracks, order, state, notes } = music;
  const now = state.loading || state.playing;
  const titleOf = (id) => (tracks.find((x) => x.id === id) || {}).title || '';
  const MB = (n) => `${Math.round(n / 1e6)}\u00a0MB`;
  // announced: what's loading (once), to screen readers only (the track's own row shows it), and the wait for a click
  const loadingSay =
    t.music && state.loading
      ? state.progress
        ? `Downloading ${titleOf(state.loading)}…`
        : `Loading ${titleOf(state.loading)}…`
      : '';
  const status =
    t.music && !state.loading && state.waiting ? 'Music starts when you next click or press a key on the page.' : '';
  // the loading track's row: a ring for how far, and "Downloading · 6 of 18 MB" or "Loading…" in place of its details
  const p = state.progress;
  const fraction = p && p.total ? Math.min(1, p.got / p.total) : 0;
  const loadLine = p ? `Downloading · ${MB(p.got)} of ${MB(p.total)}` : 'Loading…';
  return (
    <TweakSection label="Music">
      <TweakToggle id="tw-music" label="Play music" value={!!t.music} onChange={(v) => setTweak('music', v)} />
      <TweakSlider
        id="tw-music-vol"
        label="Music volume"
        value={t.musicVolume}
        min={0}
        max={100}
        step={5}
        unit="%"
        onChange={(v) => setTweak('musicVolume', v)}
      />
      <TweakToggle
        id="tw-music-bg"
        label="Play in background"
        info="With this on, music keeps playing when you switch to another tab or window. Off by default: it pauses whenever this window isn’t the one in front (another tab or window, or the address bar), and carries on when you come back."
        value={!!t.musicBackground}
        onChange={(v) => setTweak('musicBackground', v)}
      />
      <ul className="twk-music-list" aria-label="Tracks">
        {tracks.map((x) => {
          const ticked = order.includes(x.id),
            current = t.music && now === x.id;
          return (
            <li key={x.id} className="twk-music-row" aria-current={current ? 'true' : undefined}>
              <input
                type="checkbox"
                className="twk-music-tick"
                checked={ticked}
                aria-label={`In the playlist: ${x.title}`}
                onChange={(e) => music.toggle(x.id, e.target.checked)}
              />
              <button
                type="button"
                className="twk-music-title"
                onClick={() => music.play(x.id)}
                title={`Play ${x.title}`}
              >
                <span className="twk-music-name">
                  {current && state.loading ? (
                    <MusicRing fraction={fraction} />
                  ) : (
                    current && (
                      <span className="twk-music-now" aria-hidden="true">
                        ▶{' '}
                      </span>
                    )
                  )}
                  {x.title}
                </span>
                {current && state.loading ? (
                  <small className="twk-music-far">{loadLine}</small>
                ) : (
                  <small>
                    {x.sub}
                    {x.duration ? ` · ${C.formatTime(x.duration)}` : ''}
                  </small>
                )}
              </button>
              {x.own &&
                (confirm === x.id ? (
                  <span className="twk-music-confirm" role="group" aria-label={`Remove ${x.title}?`}>
                    <span className="twk-music-ask">Remove from this browser?</span>
                    <button
                      type="button"
                      className="twk-btn danger"
                      onClick={() => {
                        setConfirm(null);
                        music.remove(x.id);
                      }}
                    >
                      Remove
                    </button>
                    <button type="button" className="twk-btn secondary" onClick={() => setConfirm(null)}>
                      Keep
                    </button>
                  </span>
                ) : (
                  <button
                    type="button"
                    className="twk-music-x"
                    aria-label={`Remove ${x.title}`}
                    title={`Remove ${x.title}`}
                    onClick={() => setConfirm(x.id)}
                  >
                    ×
                  </button>
                ))}
            </li>
          );
        })}
      </ul>
      {t.music && (
        <div className="twk-music-btns">
          <button type="button" className="twk-btn secondary" onClick={music.prev}>
            Previous
          </button>
          <button type="button" className="twk-btn secondary" onClick={music.next}>
            Next
          </button>
        </div>
      )}
      <input
        ref={fileRef}
        id="music-files"
        type="file"
        accept="audio/*"
        multiple
        hidden
        onChange={(e) => {
          const files = [...e.target.files];
          e.target.value = '';
          if (files.length) music.add(files);
        }}
      />
      <TweakButton
        secondary
        label="Add your music"
        disabled={!music.supported}
        onClick={() => fileRef.current && fileRef.current.click()}
      />
      <div className="twk-note" role="status">
        {loadingSay && <div className="sr-only">{loadingSay}</div>}
        {[...new Set([status, state.error, ...notes].filter(Boolean))].map((m) => (
          <div key={m}>{m}</div>
        ))}
      </div>
      <div className="twk-note">
        {music.supported
          ? 'Your files stay in this browser and are never uploaded; the browser may clear them if it runs short of space. Up to 50\u00a0MB each. '
          : 'This browser can’t keep music files here (a private window may not allow it); the five tracks still play. '}
        {
          'Each of the five tracks downloads the first time it plays (2 to 18\u00a0MB) and is kept for next time. Music isn’t in exported videos. The recordings: '
        }
        {C.FILES.map((f, i) => (
          <React.Fragment key={f.id}>
            {i ? '; ' : ''}
            {f.title} by{' '}
            <a href={f.source} target="_blank" rel="noopener">
              {f.performer.replace(/,.*/, '')}
            </a>{' '}
            (
            <a href={f.licenceUrl} target="_blank" rel="noopener">
              {f.licence}
            </a>
            )
          </React.Fragment>
        ))}
        .
      </div>
    </TweakSection>
  );
}
