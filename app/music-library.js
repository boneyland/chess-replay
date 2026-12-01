// The viewer's own music: audio files they add in Settings › Sound, kept in this browser's IndexedDB (too big for
// localStorage), never uploaded. A deploy, a reload, Reset all settings and the crash screen's Clear saved data all leave
// it alone. Records { id: 'u:<n>', name, type, size, duration, added, data, loud }, data being the file's bytes (an
// ArrayBuffer: WebKit's private windows refuse a Blob or File in IndexedDB, failing the write), loud the file's loudness
// { lufs, peak, from: 'tag' | 'measured' } (null: it couldn't be had; missing: not measured yet, measure() does it); the store META keeps { id: 'next', n }, the
// highest n ever given, so a removed file's id is never given to a new one (a stored musicTrack or another tab's
// playlist naming it would otherwise mean the new file)
(function () {
  const DB = 'chess-video.music.v1',
    STORE = 'tracks',
    META = 'meta';
  // a file that hasn't said its length by then won't play
  const DECODE_MS = 10000;
  const supported = () => {
    try {
      return typeof indexedDB !== 'undefined' && !!indexedDB;
    } catch (e) {
      return false;
    }
  };
  let dbp = null;
  const db = () =>
    dbp ||
    (dbp = new Promise((resolve, reject) => {
      // version 2 added META
      const rq = indexedDB.open(DB, 2);
      rq.onupgradeneeded = () => {
        const d = rq.result;
        if (!d.objectStoreNames.contains(STORE)) d.createObjectStore(STORE, { keyPath: 'id' });
        if (!d.objectStoreNames.contains(META)) d.createObjectStore(META, { keyPath: 'id' });
      };
      rq.onsuccess = () => {
        const d = rq.result;
        // a newer page in another tab upgrading the library: this one lets go, and opens it afresh next time
        d.onversionchange = () => {
          d.close();
          dbp = null;
        };
        resolve(d);
      };
      rq.onerror = () => reject(rq.error);
      rq.onblocked = () => reject(new Error('The music library is open in another tab being updated'));
    }).catch((e) => {
      dbp = null;
      throw e;
    }));
  // run fn(store) in one transaction; resolves with fn's request's result once the transaction completes
  async function tx(mode, fn) {
    const d = await db();
    return new Promise((resolve, reject) => {
      const t = d.transaction(STORE, mode);
      const rq = fn(t.objectStore(STORE));
      t.oncomplete = () => resolve(rq && rq.result);
      t.onerror = () => reject(t.error);
      t.onabort = () => reject(t.error || new Error('The music library could not be written'));
    });
  }
  const all = () => tx('readonly', (s) => s.getAll());
  // a record's file as a Blob (records from before data kept it as blob)
  const fileOf = (rec) => rec.blob || new Blob([rec.data], { type: rec.type });
  const num = (id) => +String(id).slice(2) || 0;

  // the tracks without their files, oldest first
  async function list() {
    if (!supported()) return [];
    const rows = await all();
    return rows
      .sort((a, b) => a.added - b.added || num(a.id) - num(b.id))
      .map(({ id, name, size, duration, added, loud }) => ({ id, name, size, duration, added, loud }));
  }

  // the file's length in seconds, or a refusal when the browser can't play it
  function decode(file) {
    return new Promise((resolve, reject) => {
      const a = new Audio(),
        url = URL.createObjectURL(file);
      let timer = null;
      const done = (ok, v) => {
        clearTimeout(timer);
        a.removeAttribute('src');
        a.load();
        URL.revokeObjectURL(url);
        (ok ? resolve : reject)(v);
      };
      a.preload = 'metadata';
      a.onloadedmetadata = () => done(true, a.duration);
      a.onerror = () => done(false, new Error('unplayable'));
      timer = setTimeout(() => done(false, new Error('unplayable')), DECODE_MS);
      a.src = url;
    });
  }

  // stores rec under a new id ('u:<n>', set on rec), one past the highest ever given (or still in the store, for a
  // library from before META), picked inside the write: write transactions on one store run one at a time (other tabs'
  // too), so two adds at once never take the same id
  async function putNew(rec) {
    const d = await db();
    return new Promise((resolve, reject) => {
      const t = d.transaction([STORE, META], 'readwrite'),
        s = t.objectStore(STORE),
        m = t.objectStore(META),
        keys = s.getAllKeys(),
        hi = m.get('next');
      let got = 0;
      const pick = () => {
        if (++got < 2) return;
        const n =
          Math.max(
            keys.result.reduce((x, k) => Math.max(x, num(k)), 0),
            (hi.result && hi.result.n) || 0,
          ) + 1;
        rec.id = 'u:' + n;
        m.put({ id: 'next', n });
        s.add(rec);
      };
      keys.onsuccess = pick;
      hi.onsuccess = pick;
      t.oncomplete = () => resolve();
      t.onerror = () => reject(t.error);
      t.onabort = () => reject(t.error || new Error('The music library could not be written'));
    });
  }

  let askedPersist = false;
  // { added: tracks, errors: messages }: each file over the size cap or that won't play is left out, named in errors
  async function add(files) {
    const C = window.MusicCore,
      added = [],
      errors = [];
    if (!supported()) return { added, errors: ['This browser can’t keep music files.'] };
    for (const file of files) {
      if (C.tooBig(file.size)) {
        errors.push(`${file.name} is over 50\u00a0MB, so it wasn’t added.`);
        continue;
      }
      let duration;
      try {
        duration = await decode(file);
      } catch (e) {
        errors.push(`${file.name} couldn’t be played in this browser, so it wasn’t added.`);
        continue;
      }
      let data;
      try {
        data = await file.arrayBuffer();
      } catch (e) {
        errors.push(`${file.name} couldn’t be read, so it wasn’t added.`);
        continue;
      }
      const rec = {
        name: C.nameOf(file.name),
        type: file.type || 'audio/mpeg',
        size: file.size,
        duration: Number.isFinite(duration) ? duration : null,
        added: Date.now() + added.length,
        data,
      };
      try {
        await putNew(rec);
      } catch (e) {
        errors.push(
          /quota/i.test((e && e.name) + (e && e.message))
            ? `${file.name} wasn’t added: not enough storage space in this browser.`
            : `${file.name} couldn’t be kept in this browser.`,
        );
        continue;
      }
      const { data: _, type, ...track } = rec;
      added.push(track);
    }
    if (added.length && !askedPersist && navigator.storage && navigator.storage.persist) {
      askedPersist = true;
      navigator.storage.persist().catch(() => {});
    }
    return { added, errors };
  }

  // the longest file decoded whole where it can't be decoded a chunk at a time (6 minutes of 48 kHz stereo is 110 MB)
  const WHOLE_MAX_S = 360;
  const yieldNow = () => new Promise((r) => setTimeout(r, 0));
  // file's loudness: its ReplayGain or R128 tags, else measured. Mediabunny (the video export's, vendor/) reads the tags
  // and decodes a chunk at a time through WebCodecs, so a long file is never held decoded; where it can't, a file of
  // up to WHOLE_MAX_S is decoded whole. null: the browser can't decode it either way. Throws when Mediabunny can't be
  // loaded (offline before it was kept), so the caller tries again another time
  async function level(file, duration) {
    const L = window.LoudnessCore;
    const MB = await import(new URL(window.siteFile('mediabunny.min.js'), document.baseURI).href);
    const input = new MB.Input({ source: new MB.BlobSource(file), formats: MB.ALL_FORMATS });
    try {
      let track = null;
      try {
        const tags = await input.getMetadataTags();
        const t = L.fromTags(tags && tags.raw);
        if (t) return t;
        track = await input.getPrimaryAudioTrack();
        if (track && !(await track.canDecode())) track = null;
      } catch (e) {
        track = null;
      }
      // a decoding error partway (a bad frame) falls through to the whole-file decoder, then to null: kept as no measure,
      // so the file isn't decoded again on every visit
      if (track) {
        try {
          let m = null,
            planes = null,
            k = 0;
          for await (const smp of new MB.AudioSampleSink(track).samples()) {
            const n = smp.numberOfFrames,
              ch = smp.numberOfChannels;
            if (!m) m = L.meter(smp.sampleRate, ch);
            if (!planes || planes[0].length !== n) planes = Array.from({ length: ch }, () => new Float32Array(n));
            for (let c = 0; c < ch; c++) smp.copyTo(planes[c], { planeIndex: c, format: 'f32-planar' });
            smp.close();
            m.push(planes);
            // a moment for the page every so often: a long file is thousands of chunks
            if (++k % 200 === 0) await yieldNow();
          }
          return m ? { ...m.result(), from: 'measured' } : null;
        } catch (e) {}
      }
    } finally {
      input.dispose();
    }
    const OAC = window.OfflineAudioContext || window.webkitOfflineAudioContext;
    if (!OAC || !(duration > 0) || duration > WHOLE_MAX_S) return null;
    let buf;
    try {
      buf = await new OAC(1, 1, 44100).decodeAudioData(await file.arrayBuffer());
    } catch (e) {
      return null;
    }
    const m = L.meter(buf.sampleRate, buf.numberOfChannels),
      all = Array.from({ length: buf.numberOfChannels }, (_, c) => buf.getChannelData(c)),
      step = buf.sampleRate * 10;
    for (let i = 0; i < buf.length; i += step) {
      m.push(all.map((d) => d.subarray(i, Math.min(buf.length, i + step))));
      await yieldNow();
    }
    return { ...m.result(), from: 'measured' };
  }
  // measures one of the viewer's files and keeps the answer with it: its loud, or undefined when it's gone or the
  // measuring couldn't start (nothing kept, so it's tried again on a later visit)
  async function measure(id) {
    const rec = await tx('readonly', (s) => s.get(id));
    if (!rec) return undefined;
    if (rec.loud !== undefined) return rec.loud;
    let loud;
    try {
      loud = await level(fileOf(rec), rec.duration);
    } catch (e) {
      return undefined;
    }
    await tx('readwrite', (s) => {
      const g = s.get(id);
      g.onsuccess = () => {
        if (g.result) s.put({ ...g.result, loud });
      };
      return g;
    });
    return loud;
  }

  const remove = (id) => tx('readwrite', (s) => s.delete(id));
  // the file, or null when it's gone
  async function blob(id) {
    if (!supported()) return null;
    const rec = await tx('readonly', (s) => s.get(id));
    return rec ? fileOf(rec) : null;
  }

  window.MusicLibrary = { supported, list, add, remove, blob, measure };
})();
