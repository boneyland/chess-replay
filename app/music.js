// The page's one music player: a single audio element outside React, so switching between the replay, the free board,
// Edit position and games, or loading a game, never restarts it. Every track plays from a Blob URL: a bundled one from
// its kept copy (KeptFiles into MusicCore.CACHE, downloaded on its first play), the viewer's own from MusicLibrary. The
// ticked tracks play in turn and loop. set() is given the settings on every change; the rest is the viewer's buttons.
// Browsers start sound only after a click or key: a play() they refuse waits for the next one on the page, and that
// click goes on to do whatever it was for. The volume is a Web Audio gain the element plays through, as the move sounds'
// is (sfx-core.js): iPhone and iPad Safari ignore an audio element's own volume. That gain is the volume times the
// playing track's loudness correction (LoudnessCore.gainOf), so every track plays about as loud as the others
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
    opening = null, // a promise while the element opens a source it was just given; clearSource() waits for it
    awayPause = false, // paused because the page went into the background (away()) or was muted (held())
    blurred = false, // the window lost focus to another
    background = false, // the Play in background setting: music goes on while away()
    muted = false, // the speaker button's mute, over the move sounds and the music: paused, not stopped
    progress = null, // { got, total } bytes of the track downloading
    failedToken = -1, // the load whose failure was last reported: one bad source reports twice (error event, refused play())
    retriedToken = -1, // the load whose source was given its second try
    retryDue = -1, // the load whose second try waits for the first to let go (setSource): what the first still reports is old news
    names = {}, // the viewer's own tracks' names, by id
    levels = {}, // the viewer's own tracks' loudness ({ lufs, peak } or null), by id; a bundled track's is in FILES
    vol = 0.7, // 0–1, from the Music volume setting
    actx = null, // the AudioContext the element plays through, made on the first start()
    gain = null,
    direct = false; // no Web Audio here: the element's own volume is used
  const failed = new Set();
  const subs = new Set(),
    trackSubs = new Set();
  const kept = {};

  const state = () => ({ playing, loading, waiting, error, progress });
  // what the audio element is doing, for the live tests: { paused, time (seconds into the track), blob (its source is a
  // Blob URL), volume }
  const sounding = () => ({
    paused: !audio || audio.paused,
    time: audio ? audio.currentTime : null,
    blob: !!audio && /^blob:/.test(audio.getAttribute('src') || ''),
    volume: audio ? applied : null,
    // the playing track's loudness correction, in dB
    correction: window.LoudnessCore.gainDb(levelOf(playing)),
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
  const levelOf = (id) => (id ? file(id) || levels[id] || null : null);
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

  // WebKit on Linux (GStreamer) freezes the whole page, for good, when a source is taken away while the element still
  // opens it: its thread waits for the page's to announce the track's streams, holding a lock the page's thread waits
  // for to tear the player down (a stack trace of the frozen process; CI from 2026-11-30). So a source stays until the
  // element has read its metadata, OPENING_MS at most (a browser that loads nothing before a click never says). One that
  // failed stays FAILED_MS more, its second try included: the thread can still be announcing streams as the error arrives
  const OPENING_MS = 2000,
    FAILED_MS = 250;
  function setSource(url) {
    const a = el();
    let timer = null;
    const mine = (opening = new Promise((ok) => {
      const done = () => {
        clearTimeout(timer);
        a.removeEventListener('loadedmetadata', done);
        a.removeEventListener('error', failedToOpen);
        if (opening === mine) opening = null;
        ok();
      };
      const failedToOpen = () => {
        clearTimeout(timer);
        timer = setTimeout(done, FAILED_MS);
      };
      a.addEventListener('loadedmetadata', done);
      a.addEventListener('error', failedToOpen);
      timer = setTimeout(done, OPENING_MS);
    }));
    a.src = url;
  }
  // silence, then the element lets go of its source, and only then of the source's URL (WebKit reads a paused element's
  // source again, and a revoked one is a console error). A promise while that waits for a source still opening; a newer
  // load() or unload() meanwhile does it instead
  function clearSource() {
    if (!audio) return null;
    audio.pause();
    const clear = () => {
      audio.removeAttribute('src');
      audio.load();
      if (urlRevoke) urlRevoke();
      urlRevoke = null;
    };
    if (!opening) return void clear();
    const my = token;
    return opening.then(() => {
      if (my === token) clear();
    });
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
    // an error queued before the source was set again (a retry) is old news: setting a source clears audio.error
    audio.addEventListener('error', () => {
      if (!loading && playing && audio.getAttribute('src') && audio.error)
        fail(playing, `${titleOf(playing)} couldn’t be played.`);
    });
    document.addEventListener('visibilitychange', awayChanged);
    // the window losing focus (another window in front, but also the address bar or a file picker): a hidden tab alone
    // misses a window switched to over this one, which leaves the tab visible
    window.addEventListener('blur', (e) => {
      if (e.target !== window) return;
      blurred = true;
      awayChanged();
    });
    window.addEventListener('focus', (e) => {
      if (e.target !== window) return;
      blurred = false;
      awayChanged();
    });
    return audio;
  }
  // the page out of the viewer's sight: its tab hidden, or its window not the one in front
  const away = () => document.hidden || blurred;
  // held where it is: muted, or away with Play in background off
  const held = () => muted || (away() && !background);
  // paused on going away (unless Play in background is on) or on mute; resumed on return or unmute
  function awayChanged() {
    if (held()) {
      if (on && !audio.paused) {
        awayPause = true;
        audio.pause();
      }
    } else if (awayPause) {
      awayPause = false;
      if (on) start();
    }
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
      g.gain.value = applied;
      c.createMediaElementSource(el()).connect(g);
      g.connect(c.destination);
      el().volume = 1;
      actx = c;
      gain = g;
    } catch (e) {
      if (c && c.close) c.close().catch(() => {});
      direct = true;
      el().volume = Math.min(1, applied);
    }
    return actx;
  }
  // the volume times the playing track's correction, set at once (a new track, a step of the slider) or, smooth = true,
  // eased in over a second (a track's loudness measured while it plays)
  let applied = vol;
  function applyGain(smooth) {
    const v = vol * window.LoudnessCore.gainOf(levelOf(playing || loading));
    if (Math.abs(v - applied) < 1e-6) return;
    applied = v;
    if (!gain) return void (el().volume = Math.min(1, v));
    const p = gain.gain;
    if (smooth && p.setTargetAtTime && actx.state === 'running' && audio && !audio.paused) {
      p.cancelScheduledValues(actx.currentTime);
      p.setValueAtTime(p.value, actx.currentTime);
      p.setTargetAtTime(v, actx.currentTime, 0.3);
    } else {
      if (p.cancelScheduledValues) p.cancelScheduledValues(0);
      p.value = v;
    }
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
    if (held()) {
      awayPause = true;
      return;
    }
    const c = route();
    // asked inside the click or key when start() runs from one (Safari resumes only then); a refused or unsettled
    // resume() is given a moment, then the music waits for the next click
    const woke = asleep(c)
      ? Promise.race([Promise.resolve(c.resume()).catch(() => {}), new Promise((r) => setTimeout(r, 300))])
      : null;
    // the load this play() is for, read before play(), which can report an error that moves on to a retry or the next track
    const my = token;
    // between tracks: load() starts the one it fetches (the element may still hold the old one, see clearSource)
    if (!playing || loading) return;
    const p = el().play();
    if (!p || !p.then) return;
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
        // a refusal of an earlier load's play() says nothing about the track loaded since
        if (my !== token) return;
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
    clearSource();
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
    const cleared = clearSource();
    emit();
    if (cleared) await cleared;
    if (my !== token) return;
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
          // the checked bytes play as they are, kept or not: WebKit's audio element sometimes failed a Blob read back
          // from the cache just after it was put (a media error, so the player skipped the track)
          bodies = r.bodies;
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
    ctl = null;
    loading = null;
    progress = null;
    error = '';
    playing = id;
    applyGain(false);
    setSource(url);
    urlRevoke = revoke;
    for (const f of trackSubs) f(id);
    emit();
    if (on) start();
  }

  // the track couldn't load or play: on to the next that hasn't failed; when all have, music stops and says why
  function fail(id, message) {
    // one bad source reports twice (its error event and its refused play()): it's skipped once. Keyed by the load, not
    // the track, so a track that fails again on a later load still moves on
    if (failedToken === token || retryDue === token) return;
    // WebKit on Linux (GStreamer) now and then fails a Blob URL it was just given, live and unrevoked, as it starts to
    // read it ("Failed to load resource", then a media error or a refused play()); the same URL plays when set again.
    // So a failed track gets one more try before it's skipped, under a new token so the first try's refused play() is
    // ignored. A file that really can't play fails the second time too
    if (retriedToken !== token && id === playing && !loading && audio && audio.getAttribute('src')) {
      const my = (retriedToken = retryDue = ++token);
      const again = () => {
        if (my !== token) return;
        retryDue = -1;
        setSource(audio.getAttribute('src'));
        if (on) start();
      };
      if (opening) opening.then(again);
      else again();
      return;
    }
    failedToken = token;
    failed.add(id);
    error = message;
    const n = C().nextAfterFailure(ids, id, failed);
    if (n) return load(n);
    unload();
    emit();
  }

  // the settings: { on, volume (0–100), background (play while away()), muted (paused where it is), ids (the playlist in order, MusicCore.order), current (the last playing) }
  let idsKey = '';
  function set(o) {
    const prevIds = ids;
    ids = o.ids || [];
    names = o.names || {};
    const levelBefore = levelOf(playing);
    levels = o.levels || {};
    const key = ids.join('\n'),
      changed = key !== idsKey;
    idsKey = key;
    vol = Math.max(0, Math.min(1, (o.volume == null ? 70 : o.volume) / 100));
    applyGain(levelOf(playing) !== levelBefore);
    background = !!o.background;
    muted = !!o.muted;
    // muted or unmuted, or Play in background changed while the page is away: paused as if the page had just gone, or
    // resumed. Settings aren't shared live between tabs: a change made in another tab reaches this one on its next load
    if (audio) awayChanged();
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
