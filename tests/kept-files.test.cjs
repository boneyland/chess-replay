// The shared "download, check, keep" module (app/kept-files.js) against a fake host, Cache Storage and storage estimate,
// with a two-file set of small stand-ins.
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const { loadUnit } = require('./load.cjs');

const store = new Map();
globalThis.caches = {
  async open(name) {
    if (!store.has(name)) store.set(name, new Map());
    const m = store.get(name);
    return {
      async match(url) {
        return m.has(url) ? new Response(m.get(url)) : undefined;
      },
      async put(url, r) {
        if (globalThis.putFails) throw globalThis.putFails;
        m.set(url, new Uint8Array(await r.arrayBuffer()));
        if (globalThis.onPut) globalThis.onPut();
      },
      async delete(url) {
        return m.delete(url);
      },
    };
  },
  async delete(name) {
    return store.delete(name);
  },
};
const storage = { quota: 1e9, usage: 0, persisted: 0 };
Object.defineProperty(navigator, 'storage', {
  configurable: true,
  value: {
    estimate: async () => ({ quota: storage.quota, usage: storage.usage }),
    persist: async () => {
      storage.persisted++;
      return true;
    },
  },
});

loadUnit('kept-files.js');

const bytes = (n, seed) => Uint8Array.from({ length: n }, (_, i) => (i * 31 + seed) & 255);
const hex = (b) => crypto.createHash('sha256').update(b).digest('hex');
const A = bytes(300, 1),
  B = bytes(5000, 2);
const BASE = 'https://site.test/vision/';
let served = {};
const fetched = [];
globalThis.fetch = async (url, opts = {}) => {
  fetched.push(url);
  const b = served[url.slice(BASE.length)];
  if (!b) return new Response('not found', { status: 404 });
  let at = 0;
  return new Response(
    new ReadableStream({
      pull(c) {
        if (opts.signal && opts.signal.aborted) {
          c.error(new DOMException('aborted', 'AbortError'));
          return;
        }
        if (globalThis.stallAt != null && at >= globalThis.stallAt)
          return new Promise((res) =>
            opts.signal.addEventListener('abort', () => {
              c.error(new DOMException('aborted', 'AbortError'));
              res();
            }),
          );
        if (at >= b.length) {
          c.close();
          return;
        }
        c.enqueue(b.slice(at, at + 1024));
        at += 1024;
      },
    }),
  );
};

const files = [
  { name: 'a.bin', size: A.length, type: 'application/octet-stream', sha256: hex(A) },
  { name: 'b.bin', size: B.length, type: 'application/octet-stream', sha256: hex(B) },
];
const K = window.KeptFiles.make({ cache: 'kept-test', base: BASE, files, host: 'the site', what: 'board reader' });

function reset() {
  store.clear();
  fetched.length = 0;
  storage.quota = 1e9;
  storage.usage = 0;
  storage.persisted = 0;
  globalThis.putFails = null;
  globalThis.stallAt = null;
  globalThis.onPut = null;
  K.limits.stallMs = 30000;
  served = { 'a.bin': A, 'b.bin': B };
}

test('both files are kept when they match; progress to the total, persistence asked for', async () => {
  reset();
  assert.equal(K.total(), 5300);
  assert.equal(K.urlOf(files[0]), BASE + 'a.bin');
  assert.equal(await K.present(), false);
  const seen = [];
  await K.download({ onProgress: (got, total) => seen.push([got, total]) });
  assert.deepEqual(seen[0], [0, 5300]);
  assert.deepEqual(seen.at(-1), [5300, 5300]);
  assert.equal(storage.persisted, 1);
  assert.equal(await K.present(), true);
});

test('nothing is kept when the second file does not match its checksum', async () => {
  reset();
  served['b.bin'] = bytes(5000, 9);
  await assert.rejects(K.download(), /b\.bin does not match its pinned checksum/);
  assert.equal(await K.present(), false);
  assert.equal(store.get('kept-test').size, 0);
});

test('a connection that stops sending is given up, naming the host', async () => {
  reset();
  K.limits.stallMs = 50;
  globalThis.stallAt = 2048;
  await assert.rejects(K.download(), /the site stopped sending b\.bin/);
  assert.equal(await K.present(), false);
});

test('a missing file, or one bigger or smaller than pinned, is refused', async () => {
  reset();
  delete served['a.bin'];
  await assert.rejects(K.download(), /the site answered 404 for a\.bin/);
  reset();
  served['a.bin'] = bytes(400, 1);
  await assert.rejects(K.download(), /bigger than expected/);
  reset();
  served['a.bin'] = bytes(200, 1);
  await assert.rejects(K.download(), /arrived incomplete/);
});

test('too little storage (under total x 1.1) stops it before fetching; a refused put keeps nothing', async () => {
  reset();
  storage.quota = 5300 * 1.1 - 1;
  await assert.rejects(K.download(), /Not enough storage space/);
  assert.equal(fetched.length, 0);
  reset();
  globalThis.putFails = Object.assign(new Error('full'), { name: 'QuotaExceededError' });
  await assert.rejects(K.download(), /Not enough storage space/);
  globalThis.putFails = new Error('nope');
  await assert.rejects(K.download(), /The browser would not keep the board reader/);
  assert.equal(await K.present(), false);
});

test('loose: no room or a refused put still gives the checked bytes, kept false; persist: false never asks', async () => {
  reset();
  storage.quota = 5300 * 1.1 - 1;
  let r = await K.download({ loose: true, persist: false });
  assert.equal(r.kept, false);
  assert.deepEqual(
    r.bodies.map((b) => b.length),
    [A.length, B.length],
  );
  assert.equal(await K.present(), false);
  reset();
  globalThis.putFails = new Error('nope');
  r = await K.download({ loose: true });
  assert.equal(r.kept, false);
  assert.equal(r.bodies.length, 2);
  assert.equal(await K.present(), false);
  reset();
  r = await K.download({ persist: false });
  assert.equal(r.kept, true);
  assert.equal(storage.persisted, 0);
  reset();
  const open = caches.open;
  caches.open = async () => {
    throw Object.assign(new Error('The operation is insecure.'), { name: 'SecurityError' });
  };
  try {
    r = await K.download({ loose: true });
    assert.equal(r.kept, false);
    await assert.rejects(K.download(), /insecure/);
  } finally {
    caches.open = open;
  }
});

test('Cancel during the checksum check or the cache puts keeps nothing and rejects as a cancel', async () => {
  reset();
  const subtle = globalThis.crypto.subtle,
    digest = subtle.digest;
  let ctl = new AbortController();
  // the abort lands while the last file is hashed, after its fetch has finished
  subtle.digest = async function (...a) {
    const r = await digest.apply(subtle, a);
    if (a[1].length === B.length) ctl.abort();
    return r;
  };
  try {
    await assert.rejects(K.download({ signal: ctl.signal }), (e) => e.name === 'AbortError');
  } finally {
    subtle.digest = digest;
  }
  assert.equal(await K.present(), false);
  assert.equal(store.has('kept-test') ? store.get('kept-test').size : 0, 0);
  reset();
  ctl = new AbortController();
  globalThis.onPut = () => ctl.abort(); // between the two puts
  await assert.rejects(K.download({ signal: ctl.signal }), (e) => e.name === 'AbortError');
  assert.equal(await K.present(), false);
  assert.equal(store.get('kept-test').size, 0);
  assert.equal(storage.persisted, 0);
});

// The later checks (halt) would still reject in the end: what a Cancel must do here is stop the bytes at once
test('Cancel while the bytes arrive stops the download there, and one before the start fetches no bytes', async () => {
  reset();
  let ctl = new AbortController(),
    got = 0;
  await assert.rejects(
    K.download({
      signal: ctl.signal,
      onProgress: (n) => {
        got = n;
        if (n > A.length) ctl.abort(); // b.bin's first chunk is in, four are to come
      },
    }),
    (e) => e.name === 'AbortError',
  );
  assert.ok(got > A.length && got < A.length + B.length, `stopped part-way (${got} of ${K.total()})`);
  assert.equal(await K.present(), false);
  reset();
  ctl = new AbortController();
  ctl.abort();
  got = 0;
  await assert.rejects(
    K.download({ signal: ctl.signal, onProgress: (n) => (got = n) }),
    (e) => e.name === 'AbortError',
  );
  assert.equal(got, 0);
  assert.equal(await K.present(), false);
});

test('present is true only with both files; remove empties the cache', async () => {
  reset();
  await K.download();
  await (await caches.open('kept-test')).delete(BASE + 'b.bin');
  assert.equal(await K.present(), false);
  await K.download();
  assert.equal(await K.present(), true);
  assert.equal(await K.remove(), true);
  assert.equal(await K.present(), false);
});

// The kept copy as Blob URLs (Full Stockfish's engine and the board reader's Worker load from these, with or without
// sw.js): typed as the files say, let go by revoke(); a missing or wrong-sized file drops the whole copy and is refused
test('blobUrls: the kept copy as typed Blob URLs; a missing or cut-short file drops the copy', async () => {
  reset();
  await K.download();
  const made = [],
    revoked = [],
    real = { create: URL.createObjectURL, revoke: URL.revokeObjectURL };
  URL.createObjectURL = (b) => {
    made.push(b);
    return 'blob:' + made.length;
  };
  URL.revokeObjectURL = (u) => revoked.push(u);
  try {
    const typed = window.KeptFiles.make({
      cache: 'kept-test',
      base: BASE,
      files: files.map((f, i) => ({ ...f, type: i ? 'application/wasm' : 'text/javascript' })),
      host: 'the site',
      what: 'board reader',
    });
    const k = await typed.blobUrls();
    assert.deepEqual([k.url('a.bin'), k.url('b.bin')], ['blob:1', 'blob:2']);
    assert.deepEqual(
      made.map((b) => b.type),
      ['text/javascript', 'application/wasm'],
    );
    assert.deepEqual(new Uint8Array(await made[1].arrayBuffer()), B);
    k.revoke();
    assert.deepEqual(revoked, ['blob:1', 'blob:2']);
    // b.bin cut short: refused, both files dropped, a.bin's Blob URL let go
    revoked.length = 0;
    await (await caches.open('kept-test')).put(BASE + 'b.bin', new Response(B.slice(0, 4000)));
    await assert.rejects(
      K.blobUrls(),
      /^Error: The kept board reader was missing or incomplete, so it was removed: download it again\.$/,
    );
    assert.equal(store.get('kept-test').size, 0, 'the copy dropped');
    assert.deepEqual(revoked, ['blob:3']);
    await assert.rejects(K.blobUrls(), /missing or incomplete/, 'not kept at all');
  } finally {
    URL.createObjectURL = real.create;
    URL.revokeObjectURL = real.revoke;
  }
});

// the Remove button: onRemove first (whatever holds the files lets them go), and a removal that fails says why and
// whether the copy is still kept
test('removeKept: gone, or why not and whether it is still kept; onRemove runs first', async () => {
  reset();
  let told = 0;
  const R = window.KeptFiles.make({
    cache: 'kept-test',
    base: BASE,
    files,
    host: 'the site',
    what: 'board reader',
    onRemove: () => told++,
  });
  await R.download();
  const real = caches.delete;
  caches.delete = async () => {
    throw new Error('The operation is insecure.');
  };
  try {
    assert.deepEqual(await R.removeKept(), {
      kept: true,
      err: 'The board reader could not be removed: The operation is insecure.',
    });
  } finally {
    caches.delete = real;
  }
  assert.deepEqual(await R.removeKept(), { kept: false, err: '' });
  assert.equal(await R.present(), false);
  assert.equal(told, 2);
});
