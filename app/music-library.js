// The viewer's own music: audio files they add in Settings › Sound, kept in this browser's IndexedDB (too big for
// localStorage), never uploaded. A deploy, a reload, Reset all settings and the crash screen's Clear saved data all leave
// it alone. Records { id: 'u:<n>', name, type, size, duration, added, blob }; the store META keeps { id: 'next', n }, the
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
  const num = (id) => +String(id).slice(2) || 0;

  // the tracks without their files, oldest first
  async function list() {
    if (!supported()) return [];
    const rows = await all();
    return rows
      .sort((a, b) => a.added - b.added || num(a.id) - num(b.id))
      .map(({ id, name, size, duration, added }) => ({ id, name, size, duration, added }));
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
      const rec = {
        name: C.nameOf(file.name),
        type: file.type || 'audio/mpeg',
        size: file.size,
        duration: Number.isFinite(duration) ? duration : null,
        added: Date.now() + added.length,
        blob: file,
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
      const { blob, type, ...track } = rec;
      added.push(track);
    }
    if (added.length && !askedPersist && navigator.storage && navigator.storage.persist) {
      askedPersist = true;
      navigator.storage.persist().catch(() => {});
    }
    return { added, errors };
  }

  const remove = (id) => tx('readwrite', (s) => s.delete(id));
  // the file, or null when it's gone
  async function blob(id) {
    if (!supported()) return null;
    const rec = await tx('readonly', (s) => s.get(id));
    return rec ? rec.blob : null;
  }

  window.MusicLibrary = { supported, list, add, remove, blob };
})();
