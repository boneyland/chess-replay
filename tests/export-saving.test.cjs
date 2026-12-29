// The export's sound encoding and the page's file saving, run from their source in export.jsx and game-app.jsx (joined
// JSX files, so not units loadUnit can load): each function is taken out by name and run against fakes of the browser
// APIs it calls.
const test = require('node:test');
const assert = require('node:assert');
const vm = require('vm');
const { source, line } = require('./load.cjs');

// ---- encodeSound: the soundtrack through WebCodecs' AudioEncoder ----
// A fake AudioEncoder that fails as WebCodecs does: once failed (failAt: the encode() count after which it fails, in a
// timer as the browser's task would), its state is 'closed' and the error callback has run; encode(), flush() and
// close() on a closed codec throw an InvalidStateError
// fullAfter: the encode() count from which its queue stays full (4 slices waiting)
function fakeEncoder({ failAt = Infinity, fullAfter = Infinity, failMs = 5 } = {}) {
  const made = [];
  class AudioEncoder {
    constructor({ output, error }) {
      this.output = output;
      this.error = error;
      this.state = 'unconfigured';
      this.encoded = 0;
      made.push(this);
    }
    get encodeQueueSize() {
      return this.encoded >= fullAfter ? 4 : 0;
    }
    shut() {
      if (this.state === 'closed') {
        const e = new Error('Cannot call on a closed codec');
        e.name = 'InvalidStateError';
        throw e;
      }
    }
    configure() {
      this.shut();
      this.state = 'configured';
    }
    encode() {
      this.shut();
      this.encoded++;
      this.output({ data: new Uint8Array([0]), type: 'key' }, { decoderConfig: { codec: 'mp4a.40.2' } });
      if (this.encoded === failAt)
        setTimeout(() => {
          this.state = 'closed';
          const e = new Error('Encoding error');
          e.name = 'EncodingError';
          this.error(e);
        }, failMs);
    }
    async flush() {
      this.shut();
    }
    close() {
      this.shut();
      this.state = 'closed';
    }
  }
  return { AudioEncoder, made };
}
class AudioData {
  constructor(o) {
    Object.assign(this, o);
  }
  close() {}
}
const MB = {
  EncodedPacket: class {
    constructor(data, type, t, dur) {
      Object.assign(this, { data, type, t, dur });
    }
    static fromEncodedChunk(c) {
      return { data: c.data, type: c.type };
    }
  },
};
// a sound of `windows` windows, each a second of stereo at 8 kHz, with a pause between windows (rendering one)
const fakeSound = (windows = 2, gapMs = 20) => ({
  sampleRate: 8000,
  numberOfChannels: 2,
  async *chunks() {
    for (let w = 0; w < windows; w++) {
      if (w) await new Promise((ok) => setTimeout(ok, gapMs));
      const ch = new Float32Array(8000);
      yield { at: w * 8000, buffer: { length: 8000, getChannelData: () => ch } };
    }
  },
});
function encodeSoundWith(fake) {
  const ctx = vm.createContext({ AudioEncoder: fake.AudioEncoder, AudioData, setTimeout, clearTimeout, Promise });
  vm.runInContext(
    [
      source('export.jsx', 'const opusPacketSeconds'),
      line('export.jsx', 'const CANCELLED ='),
      source('export.jsx', 'async function encodeSound'),
    ].join('\n'),
    ctx,
  );
  return Object.assign(ctx.encodeSound, { CANCELLED: vm.runInContext('CANCELLED', ctx) });
}

test('encodeSound: the soundtrack comes out as packets, one per slice, timed by AAC frames', async () => {
  const fake = fakeEncoder();
  const out = await encodeSoundWith(fake)(MB, fakeSound(2), 'aac');
  assert.equal(out.length, 4); // half-second slices of two one-second windows
  assert.deepEqual(out[0][1], { decoderConfig: { codec: 'mp4a.40.2' } });
  assert.equal(out[1][0].t, 1024 / 8000);
  assert.equal(fake.made[0].state, 'closed');
});

test('encodeSound: an encoder that fails between windows rejects with its own error, not a closed codec’s', async () => {
  const fake = fakeEncoder({ failAt: 1 });
  await assert.rejects(encodeSoundWith(fake)(MB, fakeSound(2), 'aac'), { name: 'EncodingError' });
});

test('encodeSound: an encoder that fails while the slices wait for room isn’t given another slice', async () => {
  // the queue full after the first slice: the second waits for room (a 20 ms poll), and the encoder fails meanwhile
  const fake = fakeEncoder({ failAt: 1, fullAfter: 1 });
  await assert.rejects(encodeSoundWith(fake)(MB, fakeSound(1), 'aac'), { name: 'EncodingError' });
  assert.equal(fake.made[0].encoded, 1);
});

test('encodeSound: Cancel ends the encode at the next slice, the codec closed', async () => {
  const fake = fakeEncoder(),
    encodeSound = encodeSoundWith(fake);
  await assert.rejects(
    encodeSound(MB, fakeSound(2), 'aac', () => fake.made[0].encoded >= 1),
    (e) => e === encodeSound.CANCELLED,
  );
  assert.equal(fake.made[0].encoded, 1);
  assert.equal(fake.made[0].state, 'closed');
});

// An Opus packet says its own length (RFC 6716, 3.1): the first byte's top five bits give the frame's, the bottom two how
// many frames (0: one, 1 and 2: two, 3: the number in the next byte's low six bits)
test('opusPacketSeconds: the frame length times the number of frames', () => {
  const ctx = vm.createContext({});
  vm.runInContext(source('export.jsx', 'const opusPacketSeconds'), ctx);
  const seconds = vm.runInContext('opusPacketSeconds', ctx);
  const ms = (config, code, next = 0) => Math.round(seconds([(config << 3) | code, next]) * 1e4) / 10;
  // SILK 10–60 ms, hybrid 10 and 20, CELT 2.5–20: the first and last config of each
  for (const [config, frame] of [
    [0, 10],
    [3, 60],
    [11, 60],
    [12, 10],
    [15, 20],
    [16, 2.5],
    [31, 20],
  ])
    assert.equal(ms(config, 0), frame, `config ${config}`);
  assert.equal(ms(31, 1), 40, 'two frames of one size');
  assert.equal(ms(31, 2), 40, 'two frames of two sizes');
  assert.equal(ms(31, 3, 3), 60, 'three frames');
  assert.equal(ms(16, 3, 0b11000000 | 48), 120, "48 frames, the byte's top bits (VBR, padding) left out");
});

// ---- the export's capture of one layer by html2canvas, with its box-shadow drawn under it ----
// a corner radius or shadow the painter can't read leaves the shadow out; it once failed the whole export (#292)
test('a layer whose corner radius or shadow can’t be read is captured without its shadow, not failed', async () => {
  const captureWith = (style) => {
    const picture = { width: 10, height: 10 },
      drawn = [];
    const ctx = vm.createContext({
      getComputedStyle: () => ({ transform: 'none', opacity: '1', ...style }),
      html2canvas: async () => picture,
      scale: 1,
      skip: () => () => false,
      onclone: () => {},
      MARGIN: 32,
      boxShadows: (cx, bs, b, r) => drawn.push(r),
      free: () => {},
      document: { createElement: () => ({ getContext: () => ({ setTransform() {}, drawImage() {} }) }) },
    });
    for (const s of ['class Unsupported', 'const px =', 'const shadowsOf ='])
      vm.runInContext(line('export-draw.js', s), ctx);
    for (const s of ['const no =', 'const radiusOf =', 'const shadowOf =', 'const capture ='])
      vm.runInContext(source('export-draw.js', s), ctx);
    const capture = vm.runInContext('capture', ctx);
    return { picture, drawn, run: () => capture({}, () => ({ x: 5, y: 6, w: 10, h: 10 })) };
  };
  const corners = (a, b = a) => ({
    borderTopLeftRadius: a,
    borderTopRightRadius: b,
    borderBottomRightRadius: a,
    borderBottomLeftRadius: a,
  });
  const shadow = 'rgba(0, 0, 0, 0.28) 0px 4px 12px 0px';
  // readable: the shadow is drawn, round the corner's radius
  const ok = captureWith({ boxShadow: shadow, ...corners('8px') });
  assert.notEqual((await ok.run()).bmp, ok.picture);
  assert.deepEqual(ok.drawn, [8]);
  for (const style of [
    { boxShadow: shadow, ...corners('50%') },
    { boxShadow: shadow, ...corners('8px', '0px') },
    { boxShadow: 'inset ' + shadow, ...corners('8px') },
  ]) {
    const c = captureWith(style);
    assert.deepEqual(await c.run(), { bmp: c.picture, x: 5, y: 6 }, JSON.stringify(style));
    assert.deepEqual(c.drawn, []);
  }
});

// ---- saveFile: a download through a Blob URL ----
function saveFileWith() {
  const made = [],
    revoked = [],
    timers = [];
  const ctx = vm.createContext({
    Blob: class {
      constructor(parts, o) {
        this.parts = parts;
        this.type = o.type;
      }
    },
    URL: {
      createObjectURL: (b) => (made.push(b), 'blob:' + made.length),
      revokeObjectURL: (u) => revoked.push(u),
    },
    document: {
      createElement: () => ({ click() {}, remove() {} }),
      body: { appendChild() {} },
    },
    setTimeout: (f, ms) => timers.push({ f, ms }),
  });
  vm.runInContext(source('game-app.jsx', 'const saveFile'), ctx);
  return { saveFile: vm.runInContext('saveFile', ctx), made, revoked, timers };
}

test('saveFile keeps the Blob URL for a minute, as iOS Safari asks before it fetches the file', () => {
  const s = saveFileWith();
  s.saveFile('a.pgn', '1. e4', 'application/x-chess-pgn');
  assert.equal(s.made.length, 1);
  assert.deepEqual(s.revoked, []);
  assert.equal(s.timers.length, 1);
  assert.ok(s.timers[0].ms >= 60000, `revoked after ${s.timers[0].ms} ms`);
  s.timers[0].f();
  assert.deepEqual(s.revoked, ['blob:1']);
});
