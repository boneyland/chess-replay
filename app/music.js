// The page's one music player: a single audio element outside React, so switching between the replay, the free board,
// Edit position and games, or loading a game, never restarts it. Every track plays from a Blob URL: a bundled one from
// its kept copy (KeptFiles into MusicCore.CACHE, downloaded on its first play), the viewer's own from MusicLibrary. The
// ticked tracks play in turn and loop. set() is given the settings on every change; the rest is the viewer's buttons.
// Browsers start sound only after a click or key: a play() they refuse waits for the next one on the page, and that
// click goes on to do whatever it was for. The volume is a Web Audio gain the element plays through, as the move sounds'
// is (sfx-core.js): iPhone and iPad Safari ignore an audio element's own volume
(function () {
  const C = () => window.MusicCore;
  let audio = null;
  let on = false,
    ids = [],
    playing = null, // the id in the audio element
    loading = null, // the id being fetched
    waiting = false, // play() refused until a click or key
    error = '',
    token = 0, // the latest load; an older one that finishes late does nothing
    ctl = null, // aborts the latest load's download
    urlRevoke = null, // lets go of the playing track's Blob URL
    hiddenPause = false,
    progress = null, // { got, total } bytes of the track downloading
    failedToken = -1, // the load whose failure was last reported: one bad source reports twice (error event, refused play())
    names = {}, // the viewer's own tracks' names, by id
    vol = 0.7, // 0–1, from the Music volume setting
    actx = null, // the AudioContext the element plays through, made on the first start()
    gain = null,
    direct = false; // no Web Audio here: the element's own volume is used
  const failed = new Set();
  const subs = new Set(),
    trackSubs = new Set();
  const kept = {};

  const state = () => ({ playing, loading, waiting, error, progress });
  // what the audio element is doing, for the live tests: { paused, blob (its source is a Blob URL), volume }
  const sounding = () => ({
    paused: !audio || audio.paused,
    blob: !!audio && /^blob:/.test(audio.getAttribute('src') || ''),
    volume: gain ? gain.gain.value : audio ? audio.volume : null,
  });
  const emit = () => {
    const s = state();
    for (const f of subs) f(s);
  };
  const file = (id) => C().FILES.find((f) => f.id === id);
  const keptFor = (f) =>
    kept[f.id] ||
    (kept[f.id] = window.KeptFiles.make({
      cache: C().CACHE,
      base: C().BASE,
      files: [f],
      host: 'This site',
      what: 'track',
    }));
  const titleOf = (id) => {
    const f = file(id);
    return f ? f.title : names[id] || 'Your file';
  };
  // why a track couldn't be loaded, in words: offline says so; a kept copy that went bad is dropped and comes again
  function loadMessage(id, e) {
    const t = titleOf(id),
      msg = (e && e.message) || String(e);
    if (!file(id))
      return e && e.message === 'gone'
        ? `${t} is no longer in this browser: add it again.`
        : `${t} couldn’t be read from this browser (${msg}).`;
    if ((e && e.name === 'TypeError') || (typeof navigator !== 'undefined' && navigator.onLine === false))
      return `${t} couldn’t be downloaded: check that you’re online.`;
    if (/kept .* was missing or incomplete/.test(msg))
      return `${t}’s kept copy was incomplete, so it was removed; it downloads again next time.`;
    return `${t} couldn’t be downloaded (${msg}).`;
  }

  function el() {
    if (audio) return audio;
    audio = new Audio();
    audio.preload = 'auto';
    // a load under way is the viewer's (or the playlist's) newer choice: the old track's end or error doesn't replace it
    audio.addEventListener('ended', () => {
      if (loading) return;
      // a track that failed is skipped until music is turned on again or a track is chosen
      const n = C().nextAfterFailure(ids, playing, failed);
      if (n === playing) {
        audio.currentTime = 0;
        start();
      } else if (n) load(n);
    });
    audio.addEventListener('error', () => {
      if (!loading && playing && audio.getAttribute('src')) fail(playing, `${titleOf(playing)} couldn’t be played.`);
    });
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) {
        hiddenPause = on && !audio.paused;
        if (hiddenPause) audio.pause();
      } else if (hiddenPause) {
        hiddenPause = false;
        if (on) start();
      }
    });
    return audio;
  }

  // the element through a gain node, once; where that can't be done, its own volume
  function route() {
    if (actx || direct) return actx;
    const AC = window.AudioContext || window.webkitAudioContext;
    let c = null;
    try {
      if (!AC) throw new Error('no Web Audio');
      c = new AC();
      const g = c.createGain();
      g.gain.value = vol;
      c.createMediaElementSource(el()).connect(g);
      g.connect(c.destination);
      el().volume = 1;
      actx = c;
      gain = g;
    } catch (e) {
      if (c && c.close) c.close().catch(() => {});
      direct = true;
      el().volume = vol;
    }
    return actx;
  }
  function setVolume(v) {
    vol = v;
    if (gain) gain.gain.value = v;
    else el().volume = v;
  }
  // a context the browser holds silent ('suspended' until a click or key; Safari's 'interrupted' after a call)
  const asleep = (c) => !!c && c.state !== 'running';
  function wait() {
    waiting = true;
    arm();
    emit();
  }

  // a refused play() is tried again on the page's next click or key, which isn't stopped or held back
  const GESTURES = ['pointerup', 'keydown'];
  function arm() {
    for (const t of GESTURES) document.addEventListener(t, retry, true);
  }
  function disarm() {
    for (const t of GESTURES) document.removeEventListener(t, retry, true);
  }
  function retry() {
    disarm();
    if (on && playing) start();
  }
  function start() {
    if (document.hidden) {
      hiddenPause = true;
      return;
    }
    const c = route();
    // asked inside the click or key when start() runs from one (Safari resumes only then); a refused or unsettled
    // resume() is given a moment, then the music waits for the next click
    const woke = asleep(c)
      ? Promise.race([Promise.resolve(c.resume()).catch(() => {}), new Promise((r) => setTimeout(r, 300))])
      : null;
    const p = el().play();
    if (!p || !p.then) return;
    const my = token;
    p.then(
      () =>
        Promise.resolve(woke).then(() => {
          if (my !== token || !on || audio.paused) return;
          // the element plays, but into a silent context: held where it is until the click that wakes it
          if (asleep(c)) {
            audio.pause();
            return wait();
          }
          if (waiting) {
            waiting = false;
            emit();
          }
        }),
      (e) => {
        if (e && e.name === 'NotAllowedError') wait();
        else if (e && e.name !== 'AbortError' && playing && !loading)
          fail(playing, `${titleOf(playing)} couldn’t be played.`);
      },
    );
  }

  function unload() {
    token++;
    if (ctl) ctl.abort();
    ctl = null;
    if (audio) {
      audio.pause();
      audio.removeAttribute('src');
      audio.load();
    }
    if (urlRevoke) urlRevoke();
    urlRevoke = null;
    playing = null;
    loading = null;
    progress = null;
    waiting = false;
    disarm();
  }

  async function load(id) {
    const my = ++token;
    if (ctl) ctl.abort();
    const ab = (ctl = new AbortController());
    loading = id;
    progress = null;
    // silence while the next track loads
    if (audio) audio.pause();
    emit();
    let url, revoke;
    try {
      const f = file(id);
      if (f) {
        const k = keptFor(f);
        let bodies = null;
        if (!(await k.present())) {
          let shown = -1;
          // never asks for persistent storage (Firefox would ask the viewer mid-game); a browser that can't keep the
          // track (site data blocked, a private window, no space) plays the downloaded bytes without keeping them
          const r = await k.download({
            signal: ab.signal,
            persist: false,
            loose: true,
            onProgress: (got, total) => {
              if (my !== token) return;
              progress = { got, total };
              const mb = Math.floor(got / 1e6);
              if (mb !== shown || got === total) {
                shown = mb;
                emit();
              }
            },
          });
          if (!r.kept) bodies = r.bodies;
        }
        if (my !== token) return;
        if (bodies) {
          url = URL.createObjectURL(new Blob([bodies[0]], { type: f.type }));
          revoke = () => URL.revokeObjectURL(url);
        } else {
          const b = await k.blobUrls();
          url = b.url(f.name);
          revoke = b.revoke;
        }
      } else {
        const blob = await window.MusicLibrary.blob(id);
        if (!blob) throw new Error('gone');
        url = URL.createObjectURL(blob);
        revoke = () => URL.revokeObjectURL(url);
      }
    } catch (e) {
      if (my !== token || (e && e.name === 'AbortError')) return;
      progress = null;
      return fail(id, loadMessage(id, e));
    }
    if (my !== token) return revoke();
    if (urlRevoke) urlRevoke();
    urlRevoke = revoke;
    ctl = null;
    loading = null;
    progress = null;
    error = '';
    playing = id;
    const a = el();
    a.src = url;
    for (const f of trackSubs) f(id);
    emit();
    if (on) start();
  }

  // the track couldn't load or play: on to the next that hasn't failed; when all have, music stops and says why
  function fail(id, message) {
    // one bad source reports twice (its error event and its refused play()): it's skipped once. Keyed by the load, not
    // the track, so a track that fails again on a later load still moves on
    if (failedToken === token) return;
    failedToken = token;
    failed.add(id);
    error = message;
    const n = C().nextAfterFailure(ids, id, failed);
    if (n) return load(n);
    unload();
    emit();
  }

  // the settings: { on, volume (0–100), ids (the playlist in order, MusicCore.order), current (the last playing) }
  let idsKey = '';
  function set(o) {
    const prevIds = ids;
    ids = o.ids || [];
    names = o.names || {};
    const key = ids.join('\n'),
      changed = key !== idsKey;
    idsKey = key;
    setVolume(Math.max(0, Math.min(1, (o.volume == null ? 70 : o.volume) / 100)));
    if (!o.on) {
      const was = on;
      on = false;
      if (was || playing || loading) {
        unload();
        failed.clear();
        error = '';
        emit();
      }
      return;
    }
    const was = on;
    on = true;
    if (!was) {
      failed.clear();
      error = '';
    }
    const now = loading || playing;
    if (now && ids.includes(now)) {
      if (!was && playing) start();
      return;
    }
    // nothing playing because every track failed: only turning music on or a new playlist tries again (not the volume)
    if (!ids.length || (was && !now && !changed)) return;
    // the playing track was unticked or removed: on to the one after it in the old order that's still ticked
    let n = null;
    if (now) {
      const i = prevIds.indexOf(now);
      for (let k = 1; k <= prevIds.length && !n; k++) {
        const c = prevIds[(i + k) % prevIds.length];
        if (ids.includes(c)) n = c;
      }
    }
    load(n || (ids.includes(o.current) ? o.current : ids[0]));
  }

  // a track picked by its title, or by Previous or Next. The one already downloading goes on downloading; the one
  // playing goes on playing, or (Previous or Next round a one-track playlist: again) starts from its beginning
  const chosen = (id, again) => {
    failed.clear();
    error = '';
    if (!id || id === loading) return emit();
    if (id === playing && !loading) {
      if (again) el().currentTime = 0;
      if (on && (again || audio.paused)) start();
      return emit();
    }
    load(id);
  };

  window.MusicPlayer = {
    set,
    play: (id) => chosen(id, false),
    next: () => chosen(C().next(ids, loading || playing), true),
    prev: () => chosen(C().prev(ids, loading || playing), true),
    state,
    sounding,
    subscribe(f) {
      subs.add(f);
      return () => subs.delete(f);
    },
    onTrack(f) {
      trackSubs.add(f);
      return () => trackSubs.delete(f);
    },
  };
})();
