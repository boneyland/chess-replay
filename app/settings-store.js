// The viewer's settings as the browser keeps them (useTweaks in tweaks.jsx), as one JSON object; and
// pageStorage, the localStorage it and StoredFiles are handed
(function () {
  const KEY = 'chess-video.tweaks.v1';

  // The settings to open with: what is stored over the defaults. carry(stored): settings to add to what a returning viewer
  // stored, or null, read before anything else writes the store (a setting renamed or split carries the old one's value over)
  function read(storage, defaults, carry) {
    try {
      const stored = JSON.parse(storage.getItem(KEY) || 'null') || {},
        add = carry ? carry(stored) : null;
      // a write that fails (full storage) still keeps what was read: the viewer's next change writes it all back
      if (add && Object.keys(add).length) {
        try {
          storage.setItem(KEY, JSON.stringify({ ...stored, ...add }));
        } catch (e) {}
      }
      return { ...defaults, ...stored, ...add };
    } catch (e) {
      return defaults;
    }
  }

  // One changed setting (key, of the page's values) stored. Only this key is written over what's stored: another tab's
  // newer settings (the music moving on in a background tab writes musicTrack) stay as that tab left them
  function write(storage, values, key) {
    try {
      let stored = null;
      try {
        stored = JSON.parse(storage.getItem(KEY) || 'null');
      } catch (e) {}
      const keep = stored && typeof stored === 'object' ? stored : {};
      storage.setItem(KEY, JSON.stringify({ ...values, ...keep, [key]: values[key] }));
    } catch (e) {}
  }

  // the game analysis's Threads and Hash table were the live searches' until it had its own (2026-11-08): a viewer
  // who stored those keeps them for the game analysis too (and a stopped run, keyed by them, still resumes), once
  const carryEngine = (s) =>
    'sfGameThreads' in s || 'sfGameHash' in s
      ? null
      : { ...('sfThreads' in s && { sfGameThreads: s.sfThreads }), ...('sfHash' in s && { sfGameHash: s.sfHash }) };

  window.SettingsStore = { read, write, carryEngine };

  // localStorage, looked up on each call: a browser that blocks the page's storage throws on the name itself
  window.pageStorage = {
    getItem: (k) => localStorage.getItem(k),
    setItem: (k, v) => localStorage.setItem(k, v),
    removeItem: (k) => localStorage.removeItem(k),
  };
})();
