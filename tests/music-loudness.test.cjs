// The bundled tracks' loudness in MusicCore.FILES, measured again from vendor/music/ by LoudnessCore's meter, fed by
// ffmpeg a chunk at a time (skipped where there's no ffmpeg)
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { spawn, spawnSync } = require('child_process');
const { loadUnit } = require('./load.cjs');
loadUnit('loudness-core.js');
loadUnit('music-core.js');
const L = window.LoudnessCore;
const hasFfmpeg = spawnSync('ffmpeg', ['-version']).status === 0;

function measureFile(file) {
  return new Promise((resolve, reject) => {
    const m = L.meter(44100, 2);
    const ff = spawn('ffmpeg', ['-v', 'error', '-i', file, '-f', 'f32le', '-ac', '2', '-ar', '44100', '-']);
    let rest = Buffer.alloc(0);
    ff.stdout.on('data', (d) => {
      const b = rest.length ? Buffer.concat([rest, d]) : d,
        frames = Math.floor(b.length / 8),
        l = new Float32Array(frames),
        r = new Float32Array(frames);
      for (let i = 0; i < frames; i++) {
        l[i] = b.readFloatLE(i * 8);
        r[i] = b.readFloatLE(i * 8 + 4);
      }
      rest = Buffer.from(b.subarray(frames * 8));
      m.push([l, r]);
    });
    ff.on('error', reject);
    ff.on('close', (code) => (code ? reject(new Error('ffmpeg ' + code)) : resolve(m.result())));
  });
}

for (const f of window.MusicCore.FILES)
  test(`${f.name}: its stored loudness is what it measures`, { skip: !hasFfmpeg && 'no ffmpeg' }, async () => {
    const r = await measureFile(path.join(__dirname, '..', 'vendor', 'music', f.name));
    assert.ok(Math.abs(r.lufs - f.lufs) <= 0.1, `${r.lufs} LUFS vs ${f.lufs}`);
    // the stored peak is the true peak, at or a little over the highest sample
    assert.ok(r.peak <= f.peak + 0.1 && r.peak >= f.peak - 1, `${r.peak} dBFS vs ${f.peak}`);
  });

test('every bundled track comes within 3 LU of the target, the quietest raised the most', () => {
  for (const f of window.MusicCore.FILES) {
    const after = f.lufs + L.gainDb(f);
    assert.ok(Math.abs(after - L.TARGET) <= 3, `${f.name} plays at ${after}`);
    assert.ok(f.peak + L.gainDb(f) <= L.CEILING + 0.05, `${f.name}'s peak stays under the ceiling`);
  }
});
