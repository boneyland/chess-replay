// MusicPlayer's ordering rules, with a fake audio element and fake downloads (the browser's are covered by the live test)
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadUnit } = require('./load.cjs');

// one fake audio element: events by name, play() resolves, src as an attribute; an error event sets error, and a new
// source clears it
class FakeAudio {
  constructor() {
    this.attrs = {};
    this.error = null;
    this.on = {};
    this.paused = true;
    this.volume = 1;
    this.currentTime = 0;
    FakeAudio.last = this;
  }
  addEventListener(t, f) {
    (this.on[t] = this.on[t] || []).push(f);
  }
  removeEventListener(t, f) {
    this.on[t] = (this.on[t] || []).filter((g) => g !== f);
  }
  fire(t) {
    if (t === 'error') this.error = { code: 4 };
    for (const f of [...(this.on[t] || [])]) f();
  }
  set src(v) {
    this.attrs.src = v;
    this.error = null;
    if (!this.slow) queueMicrotask(() => this.fire('loadedmetadata'));
  }
  getAttribute(k) {
    return this.attrs[k] == null ? null : this.attrs[k];
  }
  removeAttribute(k) {
    delete this.attrs[k];
    if (k === 'src') this.error = null;
  }
  load() {}
  play() {
    this.paused = false;
    return Promise.resolve();
  }
  pause() {
    this.paused = true;
  }
}
globalThis.Audio = FakeAudio;
// the page's listeners by event, so a test can click
const docOn = {};
globalThis.document = {
  hidden: false,
  addEventListener(t, f) {
    (docOn[t] = docOn[t] || new Set()).add(f);
  },
  removeEventListener(t, f) {
    if (docOn[t]) docOn[t].delete(f);
  },
};
// the window's blur and focus
const winOn = {};
globalThis.addEventListener = (t, f) => (winOn[t] = winOn[t] || []).push(f);
const winFire = (t) => (winOn[t] || []).forEach((f) => f({ target: globalThis }));
const click = () => [...(docOn.pointerup || [])].forEach((f) => f());
// a Web Audio context: running unless a test holds it suspended, resumed only during a click when `gesture` is set
class FakeContext {
  constructor() {
    this.state = 'running';
    this.destination = {};
    this.wired = [];
    FakeContext.last = this;
  }
  createGain() {
    const gain = {
      value: 1,
      cancelScheduledValues() {},
      setValueAtTime(v) {
        gain.value = v;
      },
      setTargetAtTime(v) {
        gain.value = v;
      },
    };
    return { gain, connect: (to) => this.wired.push(['gain', to]) };
  }
  createMediaElementSource(el) {
    return { connect: (to) => this.wired.push([el, to]) };
  }
  resume() {
    if (FakeContext.gesture) this.state = 'running';
    return Promise.resolve();
  }
}
globalThis.AudioContext = FakeContext;
// each bundled track's download waits until the test lets it finish
const pending = {},
  failing = {},
  progress = {},
  starts = [];
window.KeptFiles = {
  make: ({ files: [f] }) => ({
    present: async () => {
      starts.push(f.name);
      return false;
    },
    download: ({ signal, onProgress }) =>
      new Promise((resolve, reject) => {
        if (onProgress) onProgress(0, f.size);
        pending[f.name] = (v = { kept: true }) => resolve(v);
        failing[f.name] = reject;
        progress[f.name] = onProgress;
        signal.addEventListener('abort', () => reject(Object.assign(new Error('Cancelled'), { name: 'AbortError' })));
      }),
    blobUrls: async () => ({ url: (n) => 'blob:' + n, revoke() {} }),
  }),
};
loadUnit('loudness-core.js');
loadUnit('music-core.js');
loadUnit('music.js');
const M = window.MusicCore,
  P = window.MusicPlayer;
const near = (a, b, msg) => assert.ok(Math.abs(a - b) < 1e-6, `${msg || ''} ${a} vs ${b}`);
const tick = () => new Promise((r) => setTimeout(r, 0));
const [A, B, C] = M.BUNDLED_IDS;
const nameOf = (id) => M.FILES.find((f) => f.id === id).name;
const titleOf = (id) => M.FILES.find((f) => f.id === id).title;
const settle = async () => {
  for (let i = 0; i < 5; i++) await tick();
};
const off = () => P.set({ on: false, volume: 40, ids: M.BUNDLED_IDS, current: null });

test('a track ending while the chosen one downloads leaves the choice alone', async () => {
  P.set({ on: true, volume: 40, ids: M.BUNDLED_IDS, current: null });
  await tick();
  pending[nameOf(A)]();
  await tick();
  await tick();
  assert.equal(P.state().playing, A);
  P.next();
  P.next();
  assert.equal(P.state().loading, C, 'the second Next is the choice');
  FakeAudio.last.fire('ended');
  FakeAudio.last.fire('error');
  await tick();
  assert.equal(P.state().loading, C, 'still the viewer’s choice');
  pending[nameOf(C)]();
  await tick();
  await tick();
  assert.equal(P.state().playing, C);
  assert.ok(!B || P.state().playing !== B);
  P.set({ on: false, volume: 40, ids: M.BUNDLED_IDS, current: null });
});

test('a download shows how far it has got, in MB', async () => {
  P.set({ on: true, volume: 40, ids: M.BUNDLED_IDS, current: C });
  await settle();
  const size = M.FILES.find((f) => f.id === C).size;
  progress[nameOf(C)](6e6, size);
  assert.deepEqual(P.state().progress, { got: 6e6, total: size });
  pending[nameOf(C)]();
  await settle();
  assert.equal(P.state().progress, null);
  off();
});

test('offline, the message says so; a later track that plays clears it', async () => {
  P.set({ on: true, volume: 40, ids: [A, B], current: A });
  await settle();
  failing[nameOf(A)](new TypeError('Failed to fetch'));
  await settle();
  assert.equal(P.state().loading, B, 'on to the next');
  assert.match(P.state().error, new RegExp(`^${titleOf(A)} couldn’t be downloaded: check that you’re online\\.`));
  assert.ok(!/Failed to fetch/.test(P.state().error));
  pending[nameOf(B)]();
  await settle();
  assert.equal(P.state().playing, B);
  assert.equal(P.state().error, '', 'cleared once a track plays');
  off();
});

test("one of the viewer's own files is named by its name in a message", async () => {
  window.MusicLibrary = { blob: async () => null };
  P.set({ on: true, volume: 40, ids: ['u:1'], current: null, names: { 'u:1': 'My song' } });
  await settle();
  assert.match(P.state().error, /^My song /);
  off();
});

// the source won't decode: play() is refused and the element reports an error, on the first `times` tries
const refuseTimes = (a, times) => {
  const play = a.play;
  let tries = 0;
  a.play = function () {
    tries++;
    if (tries >= times) a.play = play;
    a.fire('error');
    return Promise.reject(Object.assign(new Error('x'), { name: 'NotSupportedError' }));
  };
  return () => tries;
};

test('a track that fails on both tries (each its error event, then its refused play) is skipped once', async () => {
  P.set({ on: true, volume: 40, ids: [A, B, C], current: A });
  await settle();
  const tries = refuseTimes(FakeAudio.last, 2);
  starts.length = 0;
  pending[nameOf(A)]();
  await settle();
  assert.equal(tries(), 2, 'tried again once');
  assert.deepEqual(starts, [nameOf(B)], 'one load of the next track, not two');
  off();
});

test('a track whose source fails once (WebKit on Linux, a Blob URL just given) plays on its second try', async () => {
  P.set({ on: true, volume: 40, ids: [A, B, C], current: A });
  await settle();
  const a = FakeAudio.last,
    tries = refuseTimes(a, 1);
  starts.length = 0;
  pending[nameOf(A)]();
  await settle();
  assert.equal(tries(), 1);
  assert.equal(P.state().playing, A, 'not skipped');
  assert.equal(P.state().error, '');
  assert.equal(a.paused, false, 'playing');
  assert.equal(P.sounding().blob, true, 'the same Blob URL');
  assert.deepEqual(starts, [], 'nothing else loaded');
  off();
});

// slow: the element says nothing about the source it was given until the test fires loadedmetadata or error
async function opening() {
  P.set({ on: true, volume: 40, ids: [A, B, C], current: A });
  await settle();
  const a = FakeAudio.last;
  a.slow = true;
  pending[nameOf(A)]();
  await settle();
  assert.equal(P.state().playing, A);
  return a;
}
for (const said of ['loadedmetadata', 'error'])
  test(`a source still opening isn’t taken away until its ${said} (WebKit on Linux freezes)`, async () => {
    const a = await opening(),
      src = a.getAttribute('src');
    starts.length = 0;
    P.next();
    P.next();
    await settle();
    assert.equal(a.getAttribute('src'), src, 'still there');
    assert.equal(a.paused, true, 'silent meanwhile');
    winFire('blur');
    winFire('focus');
    assert.equal(a.paused, true, 'coming back to the page doesn’t start the old track');
    a.fire(said);
    if (said === 'error') {
      await settle();
      assert.equal(a.getAttribute('src'), src, 'a failed one stays a moment more: its streams may still be announced');
      await new Promise((r) => setTimeout(r, 300));
    }
    await settle();
    assert.equal(a.getAttribute('src'), null, 'let go');
    assert.deepEqual(starts, [nameOf(C)], 'only the last choice loads');
    a.slow = false;
    pending[nameOf(C)]();
    await settle();
    assert.equal(P.state().playing, C);
    assert.equal(a.paused, false);
    off();
  });

test('a source that fails as it opens is set again a moment later, not inside its error event', async () => {
  const a = await opening();
  let sets = 0;
  const src = a.getAttribute('src'),
    set = Object.getOwnPropertyDescriptor(FakeAudio.prototype, 'src').set;
  Object.defineProperty(a, 'src', {
    configurable: true,
    set(v) {
      sets++;
      set.call(a, v);
    },
  });
  starts.length = 0;
  a.fire('error');
  a.fire('error');
  await settle();
  assert.equal(sets, 0, 'not yet');
  a.slow = false;
  await new Promise((r) => setTimeout(r, 300));
  await settle();
  delete a.src;
  assert.equal(sets, 1, 'once');
  assert.equal(a.getAttribute('src'), src);
  assert.equal(P.state().playing, A, 'not skipped');
  assert.deepEqual(starts, []);
  assert.equal(a.paused, false);
  off();
});

test('music turned off while a source opens: silent at once, let go when it has opened', async () => {
  const a = await opening();
  off();
  assert.equal(a.paused, true);
  assert.equal(P.state().playing, null);
  await settle();
  assert.notEqual(a.getAttribute('src'), null, 'still there');
  a.fire('loadedmetadata');
  await settle();
  assert.equal(a.getAttribute('src'), null);
  a.slow = false;
});

test('after every track has failed, a volume change starts no download', async () => {
  P.set({ on: true, volume: 40, ids: [A], current: A });
  await settle();
  failing[nameOf(A)](new Error('gone'));
  await settle();
  assert.equal(P.state().playing, null);
  starts.length = 0;
  P.set({ on: true, volume: 45, ids: [A], current: A });
  P.set({ on: true, volume: 50, ids: [A], current: A });
  await settle();
  assert.deepEqual(starts, []);
  off();
});

test('a track that failed is skipped when the playlist comes round again, not loaded and left hanging', async () => {
  P.set({ on: true, volume: 40, ids: [A, B], current: A });
  await settle();
  pending[nameOf(A)]();
  await settle();
  FakeAudio.last.fire('ended');
  await settle();
  assert.equal(P.state().loading, B);
  failing[nameOf(B)](new Error('nope'));
  await settle();
  pending[nameOf(A)]();
  await settle();
  assert.equal(P.state().playing, A);
  starts.length = 0;
  FakeAudio.last.fire('ended');
  await settle();
  assert.deepEqual(starts, [], 'B is not tried again');
  assert.equal(P.state().loading, null);
  assert.equal(P.state().playing, A);
  assert.equal(FakeAudio.last.paused, false, 'A plays again');
  off();
});

test('a track the browser could not keep plays from the downloaded bytes', async () => {
  P.set({ on: true, volume: 40, ids: [A], current: A });
  await settle();
  pending[nameOf(A)]({ kept: false, bodies: [new Uint8Array(4)] });
  await settle();
  assert.equal(P.state().playing, A);
  assert.equal(P.state().error, '');
  assert.equal(P.sounding().blob, true);
  off();
});

test('a track just downloaded and kept plays from the downloaded bytes, not read back from the cache', async () => {
  P.set({ on: true, volume: 40, ids: [A], current: A });
  await settle();
  pending[nameOf(A)]({ kept: true, bodies: [new Uint8Array(4)] });
  await settle();
  assert.equal(P.state().playing, A);
  assert.equal(P.sounding().blob, true);
  assert.notEqual(FakeAudio.last.getAttribute('src'), 'blob:' + nameOf(A), 'not the kept copy’s Blob URL');
  off();
});

test('a new load clears the progress of the download it replaced', async () => {
  P.set({ on: true, volume: 40, ids: M.BUNDLED_IDS, current: C });
  await settle();
  progress[nameOf(C)](6e6, M.FILES.find((f) => f.id === C).size);
  assert.ok(P.state().progress);
  P.next();
  assert.equal(P.state().progress, null, 'not the old download’s 6 MB');
  off();
});

test("an own file that can't be read isn't called gone", async () => {
  window.MusicLibrary = { blob: async () => Promise.reject(new Error('The music library is open in another tab')) };
  P.set({ on: true, volume: 40, ids: ['u:1'], current: null, names: { 'u:1': 'My song' } });
  await settle();
  assert.match(P.state().error, /^My song couldn’t be read from this browser/);
  off();
});

test('the volume is a gain the element plays through, the element itself left at full', async () => {
  P.set({ on: true, volume: 40, ids: [A], current: A });
  await settle();
  pending[nameOf(A)]();
  await settle();
  const ctx = FakeContext.last;
  assert.ok(ctx, 'a context was made');
  assert.equal(ctx.wired[0][0], FakeAudio.last, 'the element goes into the gain');
  const k = window.LoudnessCore.gainOf(M.FILES.find((f) => f.id === A));
  near(P.sounding().volume, 0.4 * k, 'the volume times the track’s correction');
  assert.equal(FakeAudio.last.volume, 1);
  P.set({ on: true, volume: 5, ids: [A], current: A });
  near(P.sounding().volume, 0.05 * k);
  off();
});

test('a context the browser holds suspended pauses the track until a click wakes it', async () => {
  const ctx = FakeContext.last;
  ctx.state = 'suspended';
  FakeContext.gesture = false;
  P.set({ on: true, volume: 40, ids: [A], current: A });
  await settle();
  pending[nameOf(A)]();
  await settle();
  assert.equal(P.state().waiting, true, 'waits for a click');
  assert.equal(FakeAudio.last.paused, true, 'not playing on into silence');
  FakeContext.gesture = true;
  click();
  await settle();
  assert.equal(ctx.state, 'running');
  assert.equal(P.state().waiting, false);
  assert.equal(FakeAudio.last.paused, false);
  off();
});

test('clicking the track that is downloading leaves the download alone; Next round one track starts it again', async () => {
  P.set({ on: true, volume: 40, ids: [A], current: A });
  await settle();
  starts.length = 0;
  P.play(A);
  await settle();
  assert.deepEqual(starts, [], 'no new download');
  assert.equal(P.state().loading, A);
  pending[nameOf(A)]();
  await settle();
  assert.equal(P.state().playing, A);
  FakeAudio.last.currentTime = 30;
  P.play(A);
  await settle();
  assert.equal(FakeAudio.last.currentTime, 30, 'playing on');
  P.next();
  await settle();
  assert.deepEqual(starts, [], 'still no download');
  assert.equal(FakeAudio.last.currentTime, 0, 'from its beginning');
  assert.equal(FakeAudio.last.paused, false);
  off();
});

test('each track plays at its own correction: a quiet one raised, a file of your own once it is measured', async () => {
  const quiet = M.FILES.reduce((a, b) => (a.lufs < b.lufs ? a : b));
  P.set({ on: true, volume: 50, ids: [quiet.id], current: quiet.id });
  await settle();
  pending[quiet.name]();
  await settle();
  assert.ok(P.sounding().correction > 6, 'the quietest is raised');
  near(P.sounding().volume, 0.5 * window.LoudnessCore.gainOf(quiet));
  off();
  window.MusicLibrary = { blob: async () => new Blob(['x']) };
  const own = { on: true, volume: 50, ids: ['u:7'], current: 'u:7', names: { 'u:7': 'Loud' } };
  P.set({ ...own, levels: { 'u:7': undefined } });
  await settle();
  assert.equal(P.state().playing, 'u:7');
  assert.equal(P.sounding().correction, 0, 'not measured yet: as it is');
  P.set({ ...own, levels: { 'u:7': { lufs: -11, peak: -0.3, from: 'measured' } } });
  assert.equal(P.sounding().correction, -10);
  near(P.sounding().volume, 0.5 * Math.pow(10, -10 / 20));
  off();
});

test('a hidden tab or unfocused window pauses the music unless Play in background is on', async () => {
  const hide = (h) => {
    document.hidden = h;
    [...(docOn.visibilitychange || [])].forEach((f) => f());
  };
  P.set({ on: true, volume: 40, ids: M.BUNDLED_IDS, current: A });
  await settle();
  if (pending[nameOf(A)]) pending[nameOf(A)]();
  await settle();
  assert.equal(P.state().playing, A);
  assert.equal(FakeAudio.last.paused, false);
  hide(true);
  assert.equal(FakeAudio.last.paused, true, 'off: paused while hidden');
  hide(false);
  assert.equal(FakeAudio.last.paused, false, 'resumed on return');
  P.set({ on: true, volume: 40, background: true, ids: M.BUNDLED_IDS, current: A });
  hide(true);
  assert.equal(FakeAudio.last.paused, false, 'on: keeps playing while hidden');
  FakeAudio.last.fire('ended');
  await settle();
  if (P.state().loading) pending[nameOf(P.state().loading)]();
  await settle();
  assert.equal(FakeAudio.last.paused, false, 'the next track starts while hidden');
  P.set({ on: true, volume: 40, background: false, ids: M.BUNDLED_IDS, current: A });
  assert.equal(FakeAudio.last.paused, true, 'turned off while hidden: paused');
  hide(false);
  assert.equal(FakeAudio.last.paused, false, 'resumed on return');
  // another window in front: the tab stays visible, the window loses focus
  winFire('blur');
  assert.equal(FakeAudio.last.paused, true, 'off: paused while another window is in front');
  winFire('focus');
  assert.equal(FakeAudio.last.paused, false, 'resumed on focus');
  P.set({ on: true, volume: 40, background: true, ids: M.BUNDLED_IDS, current: A });
  winFire('blur');
  assert.equal(FakeAudio.last.paused, false, 'on: keeps playing behind another window');
  winFire('focus');
  off();
  await settle();
});

test("an earlier track's refused play() leaves the track loaded since alone", async () => {
  // the one element, made by an earlier test
  const el = FakeAudio.last,
    play = FakeAudio.prototype.play,
    load = (id) => pending[nameOf(id)] && pending[nameOf(id)]();
  for (const name of ['NotAllowedError', 'NotSupportedError']) {
    // A's play() settles only once B has been loaded and is playing
    let refuse;
    el.play = function () {
      el.play = play;
      this.paused = false;
      return new Promise((_, rej) => (refuse = () => rej(Object.assign(new Error('x'), { name }))));
    };
    P.set({ on: true, volume: 40, ids: [A, B, C], current: A });
    await settle();
    load(A);
    await settle();
    assert.equal(P.state().playing, A, name);
    assert.ok(refuse, `${name}: A was played`);
    P.next();
    await settle();
    load(B);
    await settle();
    assert.equal(P.state().playing, B, name);
    starts.length = 0;
    refuse();
    await settle();
    assert.equal(P.state().playing, B, `${name}: still B`);
    assert.equal(P.state().waiting, false, `${name}: not waiting for a click`);
    assert.equal(P.state().error, '', `${name}: no error`);
    assert.deepEqual(starts, [], `${name}: nothing else loaded`);
    off();
    await settle();
  }
});

// track `id` of the three playing (or held silent, when o says muted)
const playTrack = async (id, o = {}) => {
  P.set({ on: true, volume: 40, ids: [A, B, C], current: id, ...o });
  await settle();
  pending[nameOf(id)]();
  await settle();
  assert.equal(P.state().playing, id);
};

test('muted, nothing starts the music: not Next, the window coming back, nor turning it on; unmuting does', async () => {
  const set = (o) => P.set({ on: true, volume: 40, ids: [A, B, C], current: A, ...o });
  await playTrack(A);
  const el = FakeAudio.last;
  assert.equal(el.paused, false);
  set({ muted: true });
  assert.equal(el.paused, true);
  P.next();
  await settle();
  pending[nameOf(B)]();
  await settle();
  assert.equal(P.state().playing, B, 'the next track is loaded');
  assert.equal(el.paused, true, 'and silent');
  winFire('blur');
  winFire('focus');
  await settle();
  assert.equal(el.paused, true, 'the window coming back');
  set({ muted: false });
  await settle();
  assert.equal(el.paused, false, 'unmuted');
  assert.equal(P.state().playing, B);
  off();
  await playTrack(A, { muted: true });
  assert.equal(el.paused, true, 'turned on while muted');
  set({ muted: false });
  await settle();
  assert.equal(el.paused, false);
  off();
});

test('an error event left over from the first try does not skip the track its second try is playing', async () => {
  await playTrack(B); // the one element is made by the first track
  const el = FakeAudio.last;
  off();
  P.set({ on: true, volume: 40, ids: [A, B, C], current: A });
  await settle();
  const tries = refuseTimes(el, 1);
  pending[nameOf(A)]();
  await settle();
  assert.equal(tries(), 1);
  assert.equal(P.state().playing, A);
  starts.length = 0;
  // setting the source again cleared the element's error; the event was already queued
  assert.equal(el.error, null);
  el.on.error.forEach((f) => f());
  await settle();
  assert.equal(P.state().playing, A);
  assert.equal(P.state().error, '');
  assert.deepEqual(starts, [], 'no other track loaded');
  off();
});

test('unticking the playing track moves on to the one after it that is still ticked', async () => {
  for (const [playing, ids, next] of [
    [B, [A, C], C],
    [C, [A, B], A],
    [B, [A], A],
  ]) {
    await playTrack(playing);
    P.set({ on: true, volume: 40, ids, current: playing });
    assert.equal(P.state().loading, next, `${titleOf(playing)} unticked`);
    off();
    await settle();
  }
  await playTrack(B);
  P.set({ on: true, volume: 40, ids: [B, C], current: B });
  assert.equal(P.state().loading, null, 'unticking another leaves it playing');
  assert.equal(P.state().playing, B);
  off();
});

test('a context whose resume() never settles: the music waits for the next click', async () => {
  await playTrack(B); // the one context is made by the first track
  off();
  const ctx = FakeContext.last,
    resume = ctx.resume;
  ctx.state = 'suspended';
  ctx.resume = () => new Promise(() => {});
  try {
    await playTrack(A);
    // the player gives resume() 300 ms
    for (let i = 0; i < 100 && !P.state().waiting; i++) await new Promise((r) => setTimeout(r, 20));
    assert.equal(P.state().waiting, true);
    assert.equal(FakeAudio.last.paused, true, 'not playing on into silence');
  } finally {
    ctx.resume = resume;
    ctx.state = 'running';
  }
  click();
  await settle();
  assert.equal(P.state().waiting, false);
  assert.equal(FakeAudio.last.paused, false);
  off();
});
