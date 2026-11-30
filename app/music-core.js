// Background music's rules (pure): the five bundled tracks with their pins and credits (vendor/music/, LAYOUT.md), and
// which ticked tracks play in what order. A track's id is 'b:<slug>' for a bundled one, 'u:<n>' for one of the viewer's
// own (MusicLibrary). A playlist is the ticked ids (null: never chosen, so all the bundled ones); it plays in the list's
// order and loops
(function () {
  // kept apart from the per-deploy copy (sw.js answers music/ from it and never deletes it), so a deploy doesn't
  // download the tracks again; build.cjs reads this line for sw.js's MUSIC_CACHE
  const CACHE = 'chess-music-1';
  const BASE = 'music/';
  const MAX_BYTES = 50 * 1024 * 1024;
  // { id, name, type, size, sha256 } is what KeptFiles reads; duration in seconds; lufs (integrated loudness) and peak
  // (true peak, dBFS) as ffmpeg's ebur128 measures them, for LoudnessCore.gainDb (tests/music-loudness.test.cjs checks them)
  const FILES = [
    {
      name: 'goldberg-29.mp3',
      size: 2066016,
      sha256: 'dc23380b4db6becd7ce68bfc121948448032e7bc69321ac8682b8c873d9fa502',
      duration: 129,
      lufs: -19.3,
      peak: -4.6,
      title: 'Bach: Goldberg Variations, Var. 29',
      performer: 'Kimiko Ishizaka, piano',
      licence: 'CC BY 4.0',
      licenceUrl: 'https://creativecommons.org/licenses/by/4.0/',
      source: 'https://kimikoishizaka.bandcamp.com/album/j-s-bach-open-goldberg-variations-bwv-988-piano',
    },
    {
      name: 'satie-gymnopedie-1.mp3',
      size: 2661339,
      sha256: 'adec83fd7c4cda28f6b9074f792ec2ce3ff834ff36cc196df6778862f9718d6d',
      duration: 167,
      lufs: -21.7,
      peak: -1.5,
      title: 'Satie: Gymnopédie No. 1',
      performer: 'Agathe Laforge, harp',
      licence: 'Public Domain Mark 1.0',
      licenceUrl: 'https://creativecommons.org/publicdomain/mark/1.0/',
      source: 'https://musopen.org/music/8010-3-gymnopedies/',
    },
    {
      name: 'moonlight-1.mp3',
      size: 5375417,
      sha256: '16407106d014c683340b07f76d0cc3889af74e8f805f08f23a12f007508360cb',
      duration: 336,
      lufs: -32.9,
      peak: -14.2,
      title: 'Beethoven: Moonlight Sonata, I. Adagio sostenuto',
      performer: 'Paul Pitman, piano',
      licence: 'Public Domain Mark 1.0',
      licenceUrl: 'https://creativecommons.org/publicdomain/mark/1.0/',
      source: 'https://musopen.org/music/2547-piano-sonata-no-14-in-c-sharp-minor-moonlight-sonata-op-27-no-2/',
    },
    {
      name: 'english-suite-3-allemande.mp3',
      size: 5616579,
      sha256: '5262f0f1b6de7f1cae1977a90f354d81a5ebd6ed9efbb6692be637a2020d30a0',
      duration: 351,
      lufs: -19.3,
      peak: -3.4,
      title: 'Bach: English Suite No. 3, II. Allemande',
      performer: 'Martha Goldstein, harpsichord',
      licence: 'EFF Open Audio License',
      licenceUrl: 'https://web.archive.org/web/20040202095416/http://www.eff.org/IP/Open_licenses/eff_oal.php',
      source: 'https://imslp.org/wiki/English_Suite_No.3_in_G_minor%2C_BWV_808_(Bach%2C_Johann_Sebastian)',
    },
    {
      name: 'cello-suite-1.mp3',
      size: 17961004,
      sha256: '741d63ba95735ba21b9cee9e51438cf4997e4139e293e2b9ddd6fa30adf7af1b',
      duration: 1123,
      lufs: -24.5,
      peak: -5.9,
      title: 'Bach: Cello Suite No. 1',
      performer: 'Colin Carr, cello',
      licence: 'CC BY-NC-ND 3.0',
      licenceUrl: 'https://creativecommons.org/licenses/by-nc-nd/3.0/',
      source: 'https://musopen.org/music/3998-cello-suite-no-1-in-g-major-bwv-1007/',
    },
  ].map((f) => ({ id: 'b:' + f.name.replace(/\.mp3$/, ''), type: 'audio/mpeg', ...f }));
  const BUNDLED_IDS = FILES.map((f) => f.id);

  // the ids of `available` (the list's order) that are ticked; none ticked that still exist: the bundled ones
  function order(playlist, available) {
    const on = playlist ? available.filter((id) => playlist.includes(id)) : [];
    return on.length ? on : available.filter((id) => BUNDLED_IDS.includes(id));
  }
  const step = (list, current, by) => {
    if (!list.length) return null;
    const i = list.indexOf(current);
    if (i < 0) return by > 0 ? list[0] : list[list.length - 1];
    return list[(i + by + list.length) % list.length];
  };
  const next = (list, current) => step(list, current, 1);
  const prev = (list, current) => step(list, current, -1);
  // the first after `current`, wrapping, that hasn't failed; null when every one has
  function nextAfterFailure(list, current, failed) {
    let id = current;
    for (let n = 0; n < list.length; n++) {
      id = next(list, id);
      if (!failed.has(id)) return id;
    }
    return null;
  }
  // the playlist with id ticked or not, written out in full; unticking the last ticked track that exists does nothing
  function toggle(playlist, available, id, on) {
    // from what shows ticked (gone files dropped; none left: the bundled tracks), so an empty or stale playlist ticks as it looks
    const now = order(playlist, available);
    if (on) return now.includes(id) ? now : [...now, id];
    const left = now.filter((x) => x !== id);
    return left.some((x) => available.includes(x)) ? left : now;
  }
  const nameOf = (file) => file.replace(/\.[^.]*$/, '').trim() || 'Untitled';
  const tooBig = (size) => size > MAX_BYTES;
  const formatTime = (s) => {
    if (!Number.isFinite(s)) return '';
    const t = Math.round(s);
    return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`;
  };

  window.MusicCore = {
    CACHE,
    BASE,
    MAX_BYTES,
    FILES,
    BUNDLED_IDS,
    order,
    next,
    prev,
    nextAfterFailure,
    toggle,
    nameOf,
    tooBig,
    formatTime,
  };
})();
