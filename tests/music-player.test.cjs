// MusicPlayer's ordering rules, with a fake audio element and fake downloads (the browser's are covered by the live test)
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadUnit } = require('./load.cjs');

// one fake audio element: events by name, play() resolves, src as an attribute
class FakeAudio {
  constructor() {
    this.attrs = {};
    this.on = {};
    this.paused = true;
    this.volume = 1;
    this.currentTime = 0;
    FakeAudio.last = this;
  }
  addEventListener(t, f) {
    (this.on[t] = this.on[t] || []).push(f);
  }
  fire(t) {
    for (const f of this.on[t] || []) f();
  }
  set src(v) {
    this.attrs.src = v;
  }
  getAttribute(k) {
    return this.attrs[k] == null ? null : this.attrs[k];
  }
  removeAttribute(k) {
    delete this.attrs[k];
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
globalThis.document = { hidden: false, addEventListener() {}, removeEventListener() {} };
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
        pending[f.name] = resolve;
        failing[f.name] = reject;
        progress[f.name] = onProgress;
        signal.addEventListener('abort', () => reject(Object.assign(new Error('Cancelled'), { name: 'AbortError' })));
      }),
    blobUrls: async () => ({ url: (n) => 'blob:' + n, revoke() {} }),
  }),
};
loadUnit('music-core.js');
loadUnit('music.js');
const M = window.MusicCore,
  P = window.MusicPlayer;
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

test('a track that fails twice (its error event, then its refused play) is skipped once', async () => {
  P.set({ on: true, volume: 40, ids: [A, B, C], current: A });
  await settle();
  // the source won't decode: play() is refused and the element reports an error
  const a = FakeAudio.last,
    play = a.play;
  a.play = function () {
    a.play = play;
    a.fire('error');
    return Promise.reject(Object.assign(new Error('x'), { name: 'NotSupportedError' }));
  };
  starts.length = 0;
  pending[nameOf(A)]();
  await settle();
  assert.deepEqual(starts, [nameOf(B)], 'one load of the next track, not two');
  off();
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
