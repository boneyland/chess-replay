// LoudnessCore: the BS.1770 meter on signals whose loudness is known, its gates, the gain rule and the tags read
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadUnit } = require('./load.cjs');
loadUnit('loudness-core.js');
const L = window.LoudnessCore;

// seconds of a 997 Hz sine of amplitude amp at rate, then of silence
function sine(rate, seconds, amp, silence = 0) {
  const n = Math.round(rate * seconds),
    out = new Float32Array(n + Math.round(rate * silence));
  for (let i = 0; i < n; i++) out[i] = amp * Math.sin((2 * Math.PI * 997 * i) / rate);
  return out;
}
const measure = (rate, planes, chunk) => {
  const m = L.meter(rate, planes.length);
  if (!chunk) m.push(planes);
  else for (let i = 0; i < planes[0].length; i += chunk) m.push(planes.map((p) => p.subarray(i, i + chunk)));
  return m.result();
};
const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg || ''} ${a} vs ${b}`);

test('a 997 Hz sine reads its mean square in LUFS: amplitude 0.1 in one channel is -23.0, in two -20.0', () => {
  const s = sine(48000, 5, 0.1);
  near(measure(48000, [s]).lufs, -23.01, 0.05, 'mono');
  near(measure(48000, [s, s]).lufs, -20.0, 0.05, 'stereo');
  near(measure(48000, [s]).peak, -20, 0.01, 'peak');
});

test('the same at 44.1 kHz, and pushed in odd-sized chunks', () => {
  const s = sine(44100, 5, 0.1);
  near(measure(44100, [s, s], 1153).lufs, -20.0, 0.05);
});

test('channel weights follow libebur128: quad L R Ls Rs, 5.0 L R C Ls Rs, 5.1 L R C LFE Ls Rs', () => {
  const ws = (n) => Array.from({ length: n }, (_, c) => L.channelWeight(c, n));
  assert.deepEqual(ws(2), [1, 1]);
  assert.deepEqual(ws(4), [1, 1, 1.41, 1.41]);
  assert.deepEqual(ws(5), [1, 1, 1, 1.41, 1.41]);
  assert.deepEqual(ws(6), [1, 1, 1, 0, 1.41, 1.41]);
  const s = sine(48000, 5, 0.1),
    z = new Float32Array(s.length);
  // the same sine in either surround of a 5.0 file reads the same
  near(measure(48000, [z, z, z, s, z]).lufs, measure(48000, [z, z, z, z, s]).lufs, 0.01, '5.0 surrounds');
});

// 4 s of sine is 37 whole 400 ms blocks; the three blocks across its end hold 3/4, 1/2 and 1/4 of its energy, which
// pass both gates (as BS.1770 has it): 38.5/40 of the sine's mean square
const ENDED = -23.01 + 10 * Math.log10(38.5 / 40);

test('silence is gated out: a sine then twice as long of silence reads as the sine', () => {
  near(measure(48000, [sine(48000, 4, 0.1, 8)]).lufs, ENDED, 0.02);
});

test('the relative gate leaves out the quiet part of a loud-then-quiet signal', () => {
  const a = sine(48000, 4, 0.1),
    b = sine(48000, 4, 0.001),
    both = new Float32Array(a.length + b.length);
  both.set(a);
  both.set(b, a.length);
  near(measure(48000, [both]).lufs, ENDED, 0.02);
});

test('all silence has no loudness', () => {
  assert.equal(measure(48000, [new Float32Array(48000 * 2)]).lufs, null);
});

test('the gain brings a track to the target, held under the peak ceiling and the boost limit', () => {
  assert.equal(L.gainDb({ lufs: -19.3, peak: -4.6 }), -1.7);
  assert.equal(L.gainDb({ lufs: -32.9, peak: -14.2 }), 11.9);
  assert.equal(L.gainDb({ lufs: -21.7, peak: -1.5 }), 0.5, 'its peak holds it back');
  assert.equal(L.gainDb({ lufs: -50, peak: -40 }), L.MAX_BOOST);
  assert.equal(L.gainDb({ lufs: -25, peak: null }), -1, 'an unknown peak is taken as 0 dBFS');
  assert.equal(L.gainDb(null), 0);
  assert.equal(L.gainDb({ lufs: null, peak: -3 }), 0);
  near(L.gainOf({ lufs: -27, peak: -20 }), 2, 0.01, '+6 dB');
});

test("a file's ReplayGain and R128 tags are read as its loudness", () => {
  assert.deepEqual(L.fromTags({ TXXX: { REPLAYGAIN_TRACK_GAIN: '-6.50 dB', REPLAYGAIN_TRACK_PEAK: '1.000000' } }), {
    lufs: -11.5,
    peak: 0,
    from: 'tag',
  });
  const v = L.fromTags({ replaygain_track_gain: ['+3.00 dB'], replaygain_track_peak: '0.5' });
  assert.equal(v.lufs, -21);
  near(v.peak, -6.02, 0.01);
  assert.deepEqual(L.fromTags({ R128_TRACK_GAIN: '-1280' }), { lufs: -18, peak: null, from: 'tag' });
  assert.equal(L.fromTags({ TIT2: 'A song' }), null);
  assert.equal(L.fromTags(null), null);
});
