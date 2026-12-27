// ---------- video export ----------
// Steps the player through every frame, draws the stage into a canvas (export-draw.js paints most layers itself and
// hands the few it can't read to html2canvas-pro, each layer only when its markup changes) and encodes it in the
// browser: an MP4 or a WebM (WebCodecs, muxed by Mediabunny), or an animated WebP (each frame a still WebP from
// libwebp, joined by webp-core.js). The libraries load on the first export only: html2canvas-pro from the CDN,
// Mediabunny and libwebp from the site.
// a new version of html2canvas-pro needs a new hash. Mediabunny 1.66.8 (an ES module) is served next to the page
// (vendor/): an import() can't carry an integrity hash, and not every browser honours an import map's
const EXPORT_LIBS = {
  html2canvas: 'https://cdn.jsdelivr.net/npm/html2canvas-pro@2.5.0/dist/html2canvas-pro.min.js',
  html2canvasHash: 'sha384-IT/7L8+t0nqitKnKyUD1rh3hC/qPQehh1Et4A2dTqUuxKbomoRs73yhSQoALaYeI',
  mediabunny: 'mediabunny.min.js',
};
// MP4 and WebM need WebCodecs' VideoEncoder, which Firefox for Android lacks (2026-11): there only the WebP is offered
const VIDEO_EXPORT = typeof VideoEncoder === 'function';
const EXPORT_NO_VIDEO =
  'MP4 and WebM need a video encoder this browser doesn’t have (Firefox for Android has none yet), so the export is an animated WebP.';
// The WebP's encoder (webp_enc_simd) needs WebAssembly SIMD, as Stockfish's wasm does (SFEngine.simdSupport: Firefox on
// 32-bit Android lacks it), so the WebP isn't offered without it
const WEBP_EXPORT = !window.SFEngine || window.SFEngine.simdSupport();
const EXPORT_NO_WEBP = 'No animated WebP here: its encoder needs WebAssembly SIMD, which this browser lacks.';
const EXPORT_NONE =
  'This browser can’t export a video: MP4 and WebM need a video encoder, and the animated WebP needs WebAssembly SIMD. Try a recent Chrome, Edge, Safari or desktop Firefox.';
// A WebM is VP9 with Opus sound. It is offered where the encoder takes VP9 at 1080p (not every browser's does); the
// frame's own size is checked again when the export starts. WEBM_OK: the answer once known (null before)
let WEBM_OK = VIDEO_EXPORT ? null : false;
const WEBM_EXPORT = !VIDEO_EXPORT
  ? Promise.resolve(false)
  : Promise.resolve()
      .then(() => VideoEncoder.isConfigSupported({ codec: 'vp09.00.10.08', width: 1920, height: 1080 }))
      .then(
        (r) => !!(r && r.supported),
        () => false,
      )
      .then((ok) => (WEBM_OK = ok));
// The move sounds' encoders, as the soundtrack is made (Sfx.renderTrack's 48 kHz stereo) at videoEncoder's bitrate: AAC
// for an MP4, else Opus (which MP4 and WebM both hold). Where neither encodes, the video is silent, and Share and export
// says so before the export. AUDIO_OK: { aac, opus } once known (null before)
let AUDIO_OK = null;
const AUDIO_EXPORT = Promise.all(
  ['mp4a.40.2', 'opus'].map((codec) =>
    VIDEO_EXPORT && typeof AudioEncoder === 'function'
      ? Promise.resolve()
          .then(() => AudioEncoder.isConfigSupported({ codec, sampleRate: 48000, numberOfChannels: 2, bitrate: 96000 }))
          .then(
            (r) => !!(r && r.supported),
            () => false,
          )
      : false,
  ),
).then(([aac, opus]) => (AUDIO_OK = { aac, opus }));
// MP4 and WebM quality (ExportChoices.MP4_QUALITIES): Mediabunny's quality levels as a target bitrate, which scales with the frame's size (not its rate). Left to
// itself Mediabunny asks an encoder that offers it for a per-frame quantizer instead, and Firefox's H.264 encoder takes
// that mode but ignores the quantizer: every quality gave the same file. preferBitrate keeps every browser on the bitrate,
// but for Chromium's VP9 (vp9Quality)
const mp4Bitrate = (MB, q, codec) =>
  new MB.Quality({ quality: window.ExportChoices.bitrateLevel(q, codec, navigator.userAgent), preferBitrate: true });
// VP9's quality at W × H: Chromium's fixed quantizer (ExportChoices.vp9Quantizer) where its encoder takes one, else the bitrate
async function vp9Quality(MB, q, W, H) {
  const quantizer = window.ExportChoices.vp9Quantizer(q, navigator.userAgent);
  if (quantizer != null) {
    const quality = new MB.Quality({ quantizer });
    if (await MB.canEncodeVideo('vp9', { width: W, height: H, quality, latencyMode: 'realtime' })) return quality;
  }
  return mp4Bitrate(MB, q, 'vp9');
}
// Seconds between the MP4's and WebM's key frames, each the whole picture afresh. The stage is mostly still, so at
// Mediabunny's own 2 s they were over half the file: 5 s makes it 27–41% smaller at the same sharpness (measured
// 2026-12-27). A seek decodes from the key frame before, so it takes up to twice as long (0.1–0.15 s at 1920 px and 30 fps)
const KEY_FRAME_S = 5;
// libwebp 1.1.0 built to WebAssembly (Squoosh's codec, as packaged in @jsquash/webp 1.5.0), served next to the page.
// The browser's own encoder (canvas.toBlob) takes only a quality, and at most qualities it sometimes chose a strong deblocking
// filter for a frame, smearing the board's square edges and the text for that one frame. Here the filter is off, so
// every frame is as sharp as its quality allows. These are all of libwebp's WebPConfig fields, which the codec needs
const WEBP_LIB = { js: 'webp_enc_simd.js', wasm: 'webp_enc_simd.wasm' };
const WEBP_CONFIG = {
  quality: 75,
  target_size: 0,
  target_PSNR: 0,
  method: 4,
  sns_strength: 50,
  filter_strength: 0,
  filter_sharpness: 0,
  filter_type: 1,
  partitions: 0,
  segments: 4,
  pass: 1,
  show_compressed: 0,
  preprocessing: 0,
  autofilter: 0,
  partition_limit: 0,
  alpha_compression: 1,
  alpha_filtering: 1,
  alpha_quality: 100,
  lossless: 0,
  exact: 0,
  image_hint: 0,
  emulate_jpeg_size: 0,
  thread_level: 0,
  low_memory: 0,
  near_lossless: 100,
  use_delta_palette: 0,
  use_sharp_yuv: 0,
};
// quality 100 is lossless: libwebp then reads `quality` as effort, so it is left at the top
const WEBP_LOSSLESS = { lossless: 1 };
// A canvas no longer needed, emptied so its memory goes now rather than when it is collected (export-draw.js's free)
const freeCanvas = (cv) => {
  if (cv && cv.width) {
    cv.width = 0;
    cv.height = 0;
  }
};
// each library loads once; a failed load is tried again on the next export
const once = (load) => {
  let p = null;
  return () =>
    (p =
      p ||
      load().catch((e) => {
        p = null;
        throw e;
      }));
};
const loadHtml2canvas = once(
  () =>
    new Promise((ok, fail) => {
      if (window.html2canvas) return ok(window.html2canvas);
      const s = document.createElement('script');
      s.src = EXPORT_LIBS.html2canvas;
      s.integrity = EXPORT_LIBS.html2canvasHash;
      s.crossOrigin = 'anonymous';
      s.onload = () => ok(window.html2canvas);
      s.onerror = () => fail(new Error('could not load html2canvas-pro'));
      document.head.appendChild(s);
    }),
);
const loadMediabunny = once(() => import(new URL(window.siteFile(EXPORT_LIBS.mediabunny), document.baseURI).href));
// the codec's glue is an ES module; given the wasm's bytes, it doesn't fetch them itself
const loadWebp = once(async () => {
  const at = (f) => new URL(window.siteFile(f), document.baseURI).href;
  const [glue, wasm] = await Promise.all([
    import(at(WEBP_LIB.js)),
    fetch(at(WEBP_LIB.wasm)).then((r) => {
      if (!r.ok) throw new Error('could not load the WebP encoder');
      return r.arrayBuffer();
    }),
  ]);
  return glue.default({ noInitialRun: true, wasmBinary: wasm });
});

// The soundtrack encoded to packets, with times of our own. WebKitGTK's audio encoder stamps every packet of a slice it is
// given with the slice's start (and some with the slice's length), so the track's clock jumped and players stuttered and
// drifted from the picture. A packet's length is known from its data instead: an Opus packet says it in its first bytes,
// an AAC one is always 1024 samples; the times are those lengths added up
const opusPacketSeconds = (d) => {
  const toc = d[0],
    c = toc >> 3,
    frame =
      c < 12 ? [0.01, 0.02, 0.04, 0.06][c & 3] : c < 16 ? [0.01, 0.02][c & 1] : [0.0025, 0.005, 0.01, 0.02][c & 3];
  const n = (toc & 3) === 0 ? 1 : (toc & 3) === 3 ? d[1] & 63 : 2;
  return frame * n;
};
// what an export step throws once the viewer has pressed Cancel: run() ends the export with no failure
const CANCELLED = new Error('the export was cancelled');
// stopped(): the viewer pressed Cancel, which ends the encode as an error would (with CANCELLED)
async function encodeSound(MB, sound, acodec, stopped = () => false) {
  const sr = sound.sampleRate,
    ch = sound.numberOfChannels,
    out = [];
  let err = null,
    config = null;
  const enc = new AudioEncoder({
    output: (chunk, meta) => {
      out.push(MB.EncodedPacket.fromEncodedChunk(chunk));
      config = config || meta?.decoderConfig || null;
    },
    error: (e) => {
      err = e;
    },
  });
  enc.configure({
    codec: acodec === 'aac' ? 'mp4a.40.2' : 'opus',
    sampleRate: sr,
    numberOfChannels: ch,
    bitrate: 96000,
  });
  const step = Math.round(sr / 2);
  // a few slices queued at a time: queued all at once, every slice's copy of the sound was held until the encoder got to
  // it (a second whole soundtrack in memory). The encoder says when it takes one ('dequeue'); a browser that doesn't is
  // polled
  const QUEUED = 4;
  const room = () =>
    new Promise((ok) => {
      const t = setTimeout(ok, 20);
      if ('ondequeue' in enc)
        enc.addEventListener(
          'dequeue',
          () => {
            clearTimeout(t);
            ok();
          },
          { once: true },
        );
    });
  // the track comes a window at a time (Sfx.renderTrack), each let go once it is sliced and queued
  for await (const { at: w0, buffer } of sound.chunks()) {
    for (let at = 0; at < buffer.length && !err; at += step) {
      if (stopped()) err = CANCELLED;
      while (enc.encodeQueueSize >= QUEUED && !err) await room();
      // a codec that failed while the slice waited is closed already, and encode() on it would throw in place of err
      if (err) break;
      const n = Math.min(step, buffer.length - at),
        data = new Float32Array(n * ch);
      for (let c = 0; c < ch; c++) data.set(buffer.getChannelData(c).subarray(at, at + n), c * n);
      const ad = new AudioData({
        format: 'f32-planar',
        sampleRate: sr,
        numberOfFrames: n,
        numberOfChannels: ch,
        timestamp: Math.round(((w0 + at) / sr) * 1e6),
        data,
      });
      enc.encode(ad);
      ad.close();
    }
    if (err) break;
  }
  if (!err) await enc.flush();
  // WebCodecs closes a failed codec before it reports the error: closing it again would throw over the real error
  if (enc.state !== 'closed') enc.close();
  if (err) throw err;
  let t = 0;
  return out.map((p, k) => {
    const dur = acodec === 'aac' ? 1024 / sr : opusPacketSeconds(p.data),
      packet = new MB.EncodedPacket(p.data, p.type, t, dur);
    t += dur;
    return [packet, k === 0 ? { decoderConfig: config } : undefined];
  });
}

// The two encoders behind one interface: frame(isNew) after each frame is drawn into the canvas (isNew false when
// run() left the canvas as it was, its markup unchanged), then finish() gives the file as { blob, ext }, or cancel().
// vfr: a frame whose picture didn't change (isNew false) isn't encoded: the frame before is held for its time, so a
// pause is one long frame and fps is the most frames a second a move's animation gets. The picture is kept in a copy
// of the canvas, as the canvas itself is drawn over with the next new frame before the held one's length is known
// webm: VP9 in a WebM; else H.264 in an MP4, or VP9 in a WebM where the browser has no H.264 encoder
// stop: the export's Cancel (run's), which the loads and the soundtrack's render and encode end on
async function videoEncoder(cv, W, H, fps, audio, { webm = false, quality = 'High', vfr = false, stop = null } = {}) {
  const race = stop ? stop.race : (p) => p;
  const MB = await race(loadMediabunny());
  const avc = !webm && (await race(MB.canEncodeVideo('avc', { width: W, height: H })));
  const codec = avc ? 'avc' : (await race(MB.canEncodeVideo('vp9', { width: W, height: H }))) ? 'vp9' : null;
  if (!codec)
    throw new Error(
      webm
        ? 'this browser can’t encode VP9 video at this size. Export an MP4 or an animated WebP instead.'
        : 'this browser can’t encode the video (as H.264 or VP9, at this size). Export an animated WebP instead.',
    );
  let output = new MB.Output({
    format: avc ? new MB.Mp4OutputFormat() : new MB.WebMOutputFormat(),
    target: new MB.BufferTarget(),
  });
  const hold = vfr ? Object.assign(document.createElement('canvas'), { width: W, height: H }) : null,
    hx = vfr ? hold.getContext('2d') : null;
  // VP9 is asked for in realtime mode. Left to its default ('quality'), Firefox's encoder (libvpx) looks ~25 frames ahead
  // and spends ~75 ms on a 1440×900 frame: a WebM export took three times an MP4's, holding more memory. In realtime it
  // holds ~4 and takes ~13 ms, as sharp against a lossless copy (39.2 against 39.3 dB) in a file ~30% larger (measured
  // 2026-11-20). Chromium's VP9 runs the same either way; H.264 is left to its default (Firefox's was a little slower)
  const src = new MB.CanvasSource(vfr ? hold : cv, {
    codec,
    quality: codec === 'vp9' ? await race(vp9Quality(MB, quality, W, H)) : mp4Bitrate(MB, quality, codec),
    keyFrameInterval: KEY_FRAME_S,
    ...(codec === 'vp9' ? { latencyMode: 'realtime' } : {}),
  });
  output.addVideoTrack(src, { frameRate: fps });
  // the move sounds, when the browser can encode them: AAC in an MP4, else Opus (which MP4 and WebM both hold)
  const sound = audio ? await race(audio()) : null;
  let asrc = null,
    packets = null;
  if (sound) {
    const acodec = await MB.getFirstEncodableAudioCodec(avc ? ['aac', 'opus'] : ['opus'], {
      numberOfChannels: sound.numberOfChannels,
      sampleRate: sound.sampleRate,
    });
    if (acodec) {
      asrc = new MB.EncodedAudioPacketSource(acodec);
      output.addAudioTrack(asrc);
      packets = await encodeSound(MB, sound, acodec, () => !!(stop && stop.asked));
    }
  }
  await output.start();
  if (asrc) {
    for (const [packet, meta] of packets) await asrc.add(packet, meta);
    asrc.close();
  }
  let i = 0,
    from = null; // from: when the picture in hold began, in frames
  return {
    frame: async (isNew) => {
      if (!vfr) {
        await src.add(i / fps, 1 / fps);
        i++;
        return;
      }
      if (isNew || from == null) {
        if (from != null) await src.add(from / fps, (i - from) / fps);
        hx.drawImage(cv, 0, 0);
        from = i;
      }
      i++;
    },
    finish: async () => {
      if (vfr && from != null) await src.add(from / fps, (i - from) / fps);
      await output.finalize();
      const blob = new Blob([output.target.buffer], { type: avc ? 'video/mp4' : 'video/webm' });
      // the file's buffer let go now that the Blob holds its own copy, so saving it doesn't hold two
      output = null;
      freeCanvas(hold);
      return { blob, ext: avc ? '.mp4' : '.webm' };
    },
    cancel: async () => {
      freeCanvas(hold);
      if (output && output.state === 'started') await output.cancel();
    },
  };
}

// Each frame is drawn at the WebP's width (width 0: the frame's own), compared with the last one pixel by pixel, and
// only the rectangle that changed is encoded, straight from the drawn pixels: nothing is encoded twice, so quality
// doesn't drift. A picture that didn't change lengthens the frame before: isNew false says so without reading the
// pixels (no layer changed: pauses, the title and end cards), and the comparison catches a changed layer that draws the
// same picture.
// frames: how many the export draws, for their durations. stop: the export's Cancel (run's), which the load ends on
async function webpEncoder(cv, W, H, fps, frames, { width = 0, quality = 75, stop = null } = {}) {
  const scale = width && width < W ? width / W : 1;
  const w = Math.round(W * scale),
    h = Math.round(H * scale);
  let codec;
  try {
    codec = await (stop ? stop.race(loadWebp()) : loadWebp());
  } catch (e) {
    if (e === CANCELLED) throw e;
    throw new Error(
      'the WebP encoder couldn’t be downloaded from this site. Check the connection and try again, or export an MP4.',
    );
  }
  // at the frame's own size the pixels are read straight from cv; a smaller WebP is drawn into its own canvas first
  const out = scale === 1 ? cv : Object.assign(document.createElement('canvas'), { width: w, height: h });
  const ox = out.getContext('2d', { willReadFrequently: true });
  ox.imageSmoothingQuality = 'high';
  const config = { ...WEBP_CONFIG, quality, ...(quality >= window.ExportChoices.WEBP_QUALITY.max && WEBP_LOSSLESS) };
  // whole milliseconds that add up to the clip, so the file keeps time
  const durs = window.WebPAnim.durations(frames, fps),
    stills = [];
  let i = 0,
    prev = null;
  return {
    frame: async (isNew) => {
      if (i >= durs.length) throw new Error('more frames than the export said');
      const last = stills[stills.length - 1],
        dur = durs[i];
      i++;
      if (!isNew && last) {
        last.duration += dur;
        return;
      }
      if (out !== cv) {
        ox.clearRect(0, 0, w, h);
        ox.drawImage(cv, 0, 0, w, h);
      }
      const pixels = ox.getImageData(0, 0, w, h).data;
      const box = prev ? window.WebPAnim.changedBox(prev, pixels, w, h) : { x: 0, y: 0, w, h };
      prev = pixels;
      if (!box) {
        last.duration += dur;
        return;
      }
      const part = box.w === w && box.h === h ? pixels : ox.getImageData(box.x, box.y, box.w, box.h).data;
      const still = codec.encode(part, box.w, box.h, config);
      if (!still) throw new Error('the WebP encoder failed on frame ' + i);
      const { offset, alpha } = window.WebPAnim.stillImage(still);
      stills.push({
        data: new Blob([still.subarray(offset)]),
        size: still.length - offset,
        duration: dur,
        alpha,
        ...box,
      });
    },
    finish: async () => {
      if (out !== cv) freeCanvas(out);
      return {
        blob: new Blob(window.WebPAnim.mux(stills, { width: w, height: h }), { type: 'image/webp' }),
        ext: '.webp',
      };
    },
    cancel: async () => {
      if (out !== cv) freeCanvas(out);
    },
  };
}
// the stage re-renders synchronously inside dispatchEvent, so the frame can be drawn straight after
const seekStage = (t) => window.dispatchEvent(new CustomEvent('chess-video:seek', { detail: { time: t, sync: true } }));

// run() takes the stretch of the timeline to export in seconds ({ start, end }), a file name suffix, audio: an
// async function giving the stretch's soundtrack as Sfx.renderTrack's windowed track (or null for none; a WebP has no sound),
// and prepare: an async function run first, once the overlay shows (the board's picture drawn through the sliders).
// The overlay shows from the call, so the page is inert from the Export click on, and Cancel ends the export at any
// step until the file is being finished, a wait that never ends (a hidden tab's animation frame) included.
// format: 'MP4', 'WebM' or 'WebP'; webp: { width (0 the frame's own, 'Half', or pixels), quality } for webpEncoder; mp4Quality: one of ExportChoices.MP4_QUALITIES (MP4 and WebM)
function useVideoExport({ fps, format, webp, mp4Quality, mp4Vfr = false, save, stem }) {
  const [state, setState] = React.useState(null); // { phase: 'load' | 'render' | 'save', done, N, eta } or { phase: 'error', msg }
  // stopRef: the running export's stop ({ asked, race, ask }); race(p) settles as p does, or rejects with CANCELLED
  // once Cancel is pressed
  const stopRef = React.useRef(null),
    runningRef = React.useRef(false); // set at once, where state is only set at the next render
  const run = async ({ start, end, suffix = '', audio, prepare }) => {
    if (runningRef.current) return;
    runningRef.current = true;
    let said;
    const asked = new Promise((_, no) => (said = no));
    asked.catch(() => {});
    const stop = (stopRef.current = {
      asked: false,
      race: (p) => Promise.race([p, asked]),
      ask: () => {
        stop.asked = true;
        said(CANCELLED);
      },
    });
    setState({ phase: 'load', done: 0, N: 0 });
    let enc = null,
      stage = null,
      cv = null;
    try {
      if (prepare) {
        await stop.race(prepare());
        // a new state, so the stage renders again with what prepare made (the board's picture) before it is drawn
        setState({ phase: 'load', done: 0, N: 0 });
      }
      const html2canvas = await stop.race(loadHtml2canvas());
      // the stage is in its screen-sized video layout once the busy state has rendered: wait a frame, then draw it from
      // its top (a paused one-column page may have been scrolled)
      await stop.race(new Promise((ok) => requestAnimationFrame(ok)));
      if (stop.asked) throw CANCELLED;
      const el = document.querySelector('.stage-frame > div');
      // its pictures decoded (a picture board's own, drawn through the sliders, has just taken the page's place)
      await stop.race(Promise.all([...el.querySelectorAll('img')].map((im) => im.decode().catch(() => {}))));
      const area = el.closest('.stage-area');
      area.scrollTop = 0;
      // the export is the page as it looks without the transport bar: as wide as the viewport (as Settings' widths assume),
      // the frame where it sits across it, and the page's margins above and below it (stageMargins), all in the page's
      // background (the stage's side padding, and one column's and its scrollbar's room). It is drawn at the screen's
      // density (LayoutCore.exportScale), up to 1920 px on its longer side; the frame has no transform, the page may (onclone)
      const vw = document.documentElement.clientWidth,
        left = el.closest('.stage-frame').getBoundingClientRect().left,
        m = stageMargins(area);
      const cssW = el.offsetWidth,
        cssH = el.offsetHeight,
        fullH = cssH + m.top + m.bottom,
        scale = LayoutCore.exportScale(vw, fullH, window.devicePixelRatio);
      const W = LayoutCore.exportPx(vw, scale),
        H = LayoutCore.exportPx(fullH, scale),
        k = W / vw;
      cv = document.createElement('canvas');
      cv.width = W;
      cv.height = H;
      const cx = cv.getContext('2d', { willReadFrequently: format === 'WebP' }); // the WebP encoder reads every frame back
      // Full (0) and Half are taken against the canvas drawn now, whatever Settings' widths were worked out from
      const wpx = webp.width === 'Half' ? Math.round(W / 2) : webp.width;
      const N = Math.floor((end - start) * fps) + 1;
      enc =
        format === 'WebP'
          ? await webpEncoder(cv, W, H, fps, N, { ...webp, width: wpx, stop })
          : await videoEncoder(cv, W, H, fps, audio, {
              webm: format === 'WebM',
              quality: mp4Quality,
              vfr: mp4Vfr,
              stop,
            });
      if (stop.asked) throw CANCELLED;
      // html2canvas copies the whole document every frame: leave out the scripts (the page inlines its
      // opening tables) and the page around the stage, but keep the head and every stylesheet (fonts and base styles)
      const keep = (n) => n.tagName === 'STYLE' || n.tagName === 'LINK' || n.tagName === 'HEAD' || n.closest('head');
      const skip = (target) => (n) =>
        n.tagName === 'SCRIPT' || (!keep(n) && n !== target && !n.contains(target) && !target.contains(n));
      // the stage drawn layer by layer, each redrawn only when its markup changes (export-draw.js)
      stage = window.ExportDraw.compositor(el, {
        W,
        H,
        scale: k,
        html2canvas,
        skip,
        race: stop.race,
        frame: { x: Math.round(left * k), y: Math.round(m.top * k), w: Math.round(cssW * k), h: Math.round(cssH * k) },
      });
      // loading is over: the first frame, which draws every layer, is the slowest and counts as drawing
      setState({ phase: 'render', done: 0, N });
      const t0 = performance.now();
      let shown = t0;
      for (let i = 0; i < N; i++) {
        if (stop.asked) throw CANCELLED;
        seekStage(start + i / fps);
        // a frame whose layers all match the last one's (holds, the title and end cards) leaves the canvas as it is
        await enc.frame(await stage.draw(cx));
        const now = performance.now(),
          per = (now - t0) / (i + 1);
        setState({ phase: 'render', done: i + 1, N, eta: (per * (N - i - 1)) / 1000 });
        // frames that need no new capture finish in microtasks, which never let React render or the browser paint:
        // give it a turn a few times a second, so the count moves (and Cancel answers) on a fast export too
        if (now - shown > 100) {
          shown = now;
          await new Promise((ok) => setTimeout(ok, 0));
        }
      }
      if (stop.asked) throw CANCELLED; // pressed during the last frame
      stage.done();
      setState({ phase: 'save', done: N, N });
      const { blob, ext } = await enc.finish();
      await save(stem + suffix + ext, blob);
      setState(null);
    } catch (e) {
      // the viewer's own Cancel, at any step: an encoder that fails to stop is no export failure
      const cancelled = e === CANCELLED || stop.asked;
      // the console keeps the stack, which the dialog's one line can't: a failure seen once can be traced afterwards
      if (!cancelled) console.error('Export failed', e);
      if (stage) stage.done();
      try {
        if (enc) await enc.cancel();
      } catch (_) {}
      if (cancelled) return setState(null);
      // its kind too (RangeError, TypeError…): "invalid array length" alone doesn't say whether memory ran out
      const kind = e && e.name && e.name !== 'Error' ? e.name + ': ' : '';
      setState({ phase: 'error', msg: 'Export failed: ' + kind + ((e && e.message) || e) });
    } finally {
      freeCanvas(cv);
      runningRef.current = false;
    }
  };
  return {
    state,
    run,
    format,
    cancel: () => {
      if (stopRef.current) stopRef.current.ask();
    },
    dismiss: () => setState(null),
    busy: !!state && state.phase !== 'error',
  };
}

// The overlay is modal while it shows (the 2026-11-16 dialogs decision): the rest of the page is inert, so no key, click
// or Tab reaches the Transport bar, the Moves chips or Settings behind it, which once let a frame from the wrong moment
// into the file. No key reaches the page's own shortcuts either (F, the arrows, `,` `.`, Home), wherever the focus is:
// they are stopped before anything else hears them, Tab keeps to the overlay and Esc runs onEscape. The focus goes
// into the overlay (its button, else its box) and, once it closes, back where it was.
// key: re-run when the overlay's content changes (the failure's Close replaces Cancel)
function useModal(ref, on, key, onEscape) {
  // where the focus goes back to: kept across the runs a change of content makes, and never the overlay itself
  const back = React.useRef(null),
    escape = React.useRef(onEscape);
  escape.current = onEscape;
  React.useLayoutEffect(() => {
    const box = ref.current;
    if (!on || !box) return;
    const a0 = document.activeElement,
      made = [];
    if (a0 && a0 !== document.body && !box.contains(a0)) back.current = a0;
    for (let el = box; el.parentElement && el !== document.body; el = el.parentElement)
      for (const sib of el.parentElement.children)
        if (sib !== el && !sib.inert && !/^(SCRIPT|STYLE|LINK|TEMPLATE)$/.test(sib.tagName)) {
          sib.inert = true;
          made.push(sib);
        }
    (box.querySelector('button') || box).focus();
    // every key stops here, before the page's listeners and React's; a button's own Enter and Space still press it (the
    // browser's default action). Tab stays on the overlay's one button (or its box), as in the other dialogs
    const keys = (e) => {
      e.stopPropagation();
      if (e.key === 'Tab') {
        e.preventDefault();
        (box.querySelector('button') || box).focus();
      } else if (e.key === 'Escape' && escape.current) {
        e.preventDefault();
        escape.current();
      }
    };
    window.addEventListener('keydown', keys, true);
    return () => {
      window.removeEventListener('keydown', keys, true);
      for (const el of made) el.inert = false;
      const a = document.activeElement,
        to = back.current;
      if (to && to.isConnected && (!a || a === document.body || box.contains(a))) to.focus();
    };
  }, [ref, on, key]);
}

function ExportOverlay({ x }) {
  const s = x.state,
    box = React.useRef(null);
  useModal(
    box,
    !!s,
    s && (s.phase === 'error' ? 'error' : s.phase === 'save' ? 'save' : 'run'),
    s && s.phase === 'error' ? x.dismiss : null,
  );
  if (!s) return null;
  if (s.phase === 'error')
    return (
      <div
        ref={box}
        tabIndex={-1}
        className="export part-export-failed-dialog"
        role="alertdialog"
        aria-modal="true"
        aria-label="Export failed"
      >
        <div className="export-box">
          <div className="export-title">Export failed</div>
          <div className="export-line export-err">{s.msg.replace(/^Export failed: /, '')}</div>
          <button type="button" className="twk-btn secondary" onClick={x.dismiss}>
            Close
          </button>
        </div>
      </div>
    );
  const pct = s.N ? Math.round((100 * s.done) / s.N) : 0;
  // minutes and seconds, as the Settings note gives the export's length
  const left = s.eta != null ? Math.ceil(s.eta) : 0,
    eta = `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`;
  const line =
    s.phase === 'load'
      ? 'Loading the encoder…'
      : s.phase === 'save'
        ? 'Finishing the file…'
        : `Frame ${s.done} of ${s.N}` + (s.eta != null ? ` · about ${eta} left` : '');
  return (
    <div
      ref={box}
      tabIndex={-1}
      className="export part-exporting-dialog"
      role="dialog"
      aria-modal="true"
      aria-label="Exporting"
    >
      <div className="export-box">
        <div className="export-title">Exporting {x.format === 'WebP' ? 'animated WebP' : 'video'}</div>
        <div className="export-bar">
          <div style={{ width: pct + '%' }} />
        </div>
        <div className="export-line">{line}</div>
        <div className="export-note">
          Keep this tab active and in front: the export slows or stops while the tab or window is hidden (another tab,
          or minimized). Resizing the window or turning the phone changes the layout, and the video with it.
        </div>
        {s.phase !== 'save' && (
          <button type="button" className="twk-btn secondary" onClick={x.cancel}>
            Cancel
          </button>
        )}
      </div>
    </div>
  );
}
