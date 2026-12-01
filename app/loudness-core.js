// Loudness matching for background music (pure): an EBU R128 / ITU-R BS.1770-4 integrated-loudness meter fed a
// track's samples in chunks (so a long file is never held decoded), ReplayGain and R128 tags read as the same
// measure, and the gain that brings a track to TARGET without its peak passing CEILING (docs/spec/music.md)
(function () {
  const TARGET = -21; // LUFS: where every track is brought
  const CEILING = -1; // dBFS: no track is raised so far that its peak passes this
  const MAX_BOOST = 15; // dB: a near-silent file isn't raised without end
  const MIN_GAIN = -20;

  // the K-weighting filter's two biquads at a sample rate (BS.1770's, as libebur128 derives them for any rate)
  function kWeights(rate) {
    let K = Math.tan((Math.PI * 1681.974450955533) / rate);
    const Vh = Math.pow(10, 3.999843853973347 / 20),
      Vb = Math.pow(Vh, 0.4996667741545416),
      Q1 = 0.7071752369554196;
    let a0 = 1 + K / Q1 + K * K;
    const shelf = {
      b0: (Vh + (Vb * K) / Q1 + K * K) / a0,
      b1: (2 * (K * K - Vh)) / a0,
      b2: (Vh - (Vb * K) / Q1 + K * K) / a0,
      a1: (2 * (K * K - 1)) / a0,
      a2: (1 - K / Q1 + K * K) / a0,
    };
    K = Math.tan((Math.PI * 38.13547087602444) / rate);
    const Q2 = 0.5003270373238773;
    a0 = 1 + K / Q2 + K * K;
    const high = { a1: (2 * (K * K - 1)) / a0, a2: (1 - K / Q2 + K * K) / a0 };
    return [shelf, high];
  }
  // a channel's weight by its place, in libebur128's default orders: 4 channels L R Ls Rs, 5 L R C Ls Rs, 6 or more
  // L R C LFE Ls Rs …; the LFE isn't counted, the surrounds count more
  const channelWeight = (c, n) =>
    n < 4 ? 1 : n === 4 ? (c >= 2 ? 1.41 : 1) : n === 5 ? (c >= 3 ? 1.41 : 1) : c === 3 ? 0 : c >= 4 ? 1.41 : 1;
  const toLufs = (ms) => -0.691 + 10 * Math.log10(ms);

  // meter(rate, channels): push(planes) with one Float32Array per channel (any length, any number of times), then
  // result() → { lufs, peak } (peak: the highest sample, in dBFS), or lufs null when it was all silence
  function meter(rate, channels) {
    const [s, h] = kWeights(rate);
    const step = Math.round(rate / 10); // 100 ms: blocks are 400 ms, overlapping by 75%
    // per channel, the two biquads' last inputs and outputs: x the shelf's input, y its output (the high-pass's input), o the
    // high-pass's output
    const st = Array.from({ length: channels }, () => ({ x1: 0, x2: 0, y1: 0, y2: 0, o1: 0, o2: 0 }));
    const w = Array.from({ length: channels }, (_, c) => channelWeight(c, channels));
    const subs = []; // each 100 ms step's weighted mean square
    let acc = 0,
      n = 0,
      peak = 0;
    function push(planes) {
      const len = planes[0].length;
      let i = 0;
      while (i < len) {
        const end = Math.min(len, i + (step - n));
        for (let c = 0; c < channels; c++) {
          const x = planes[c],
            z = st[c];
          let { x1, x2, y1, y2, o1, o2 } = z,
            sum = 0;
          for (let k = i; k < end; k++) {
            const v = x[k],
              a = v < 0 ? -v : v;
            if (a > peak) peak = a;
            const y = s.b0 * v + s.b1 * x1 + s.b2 * x2 - s.a1 * y1 - s.a2 * y2;
            const o = y - 2 * y1 + y2 - h.a1 * o1 - h.a2 * o2;
            x2 = x1;
            x1 = v;
            y2 = y1;
            y1 = y;
            o2 = o1;
            o1 = o;
            sum += o * o;
          }
          Object.assign(z, { x1, x2, y1, y2, o1, o2 });
          acc += w[c] * sum;
        }
        n += end - i;
        i = end;
        if (n === step) {
          subs.push(acc / step);
          acc = 0;
          n = 0;
        }
      }
    }
    function result() {
      const blocks = [];
      for (let j = 3; j < subs.length; j++) blocks.push((subs[j] + subs[j - 1] + subs[j - 2] + subs[j - 3]) / 4);
      const above = (list, gate) => list.filter((e) => e > 0 && toLufs(e) > gate);
      const mean = (list) => list.reduce((a, b) => a + b, 0) / list.length;
      const loud = above(blocks, -70);
      const peakDb = peak > 0 ? 20 * Math.log10(peak) : null;
      if (!loud.length) return { lufs: null, peak: peakDb };
      const gated = above(loud, toLufs(mean(loud)) - 10);
      return { lufs: toLufs(mean(gated)), peak: peakDb };
    }
    return { push, result };
  }

  // the gain in dB that brings { lufs, peak } to TARGET, held so the peak stays under CEILING (peak null: unknown, taken
  // as 0 dBFS); 0 when the loudness isn't known
  function gainDb(level) {
    if (!level || !Number.isFinite(level.lufs)) return 0;
    const peak = Number.isFinite(level.peak) ? level.peak : 0;
    const g = Math.min(TARGET - level.lufs, CEILING - peak, MAX_BOOST);
    return Math.max(MIN_GAIN, Math.round(g * 10) / 10);
  }
  const gainOf = (level) => Math.pow(10, gainDb(level) / 20);

  // a file's own loudness tags as { lufs, peak }, or null: ReplayGain's track gain (to its reference, -18 LUFS) and peak
  // (linear), or Opus's R128_TRACK_GAIN (Q7.8 dB to -23 LUFS). `raw` is the container's tags by name, an MP3's TXXX
  // frames as their own object (Mediabunny's getMetadataTags().raw); names in any case
  function fromTags(raw) {
    if (!raw || typeof raw !== 'object') return null;
    const tags = {};
    const take = (o) => {
      for (const k of Object.keys(o)) {
        const v = o[k];
        if (v && typeof v === 'object' && !Array.isArray(v) && !(v instanceof Uint8Array)) take(v);
        else tags[k.toUpperCase()] = Array.isArray(v) ? v[0] : v;
      }
    };
    take(raw);
    const num = (v) => (typeof v === 'string' || typeof v === 'number' ? parseFloat(v) : NaN);
    const rg = num(tags.REPLAYGAIN_TRACK_GAIN),
      rp = num(tags.REPLAYGAIN_TRACK_PEAK),
      r128 = num(tags.R128_TRACK_GAIN);
    const peak = rp > 0 ? 20 * Math.log10(rp) : null;
    if (Number.isFinite(rg)) return { lufs: -18 - rg, peak, from: 'tag' };
    if (Number.isFinite(r128)) return { lufs: -23 - r128 / 256, peak: null, from: 'tag' };
    return null;
  }

  window.LoudnessCore = { TARGET, CEILING, MAX_BOOST, kWeights, channelWeight, meter, gainDb, gainOf, fromTags };
})();
