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
const pending = {};
window.KeptFiles = {
  make: ({ files: [f] }) => ({
    present: async () => false,
    download: ({ signal }) =>
      new Promise((resolve, reject) => {
        pending[f.name] = resolve;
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
