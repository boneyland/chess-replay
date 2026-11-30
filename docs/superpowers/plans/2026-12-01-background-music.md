# Background Music Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Music under the page from five bundled recordings and the viewer's own files, chosen and played from Settings › Sound, looping the ticked tracks.

**Architecture:** A pure `MusicCore` (track list, pins, playlist order) and an IndexedDB `MusicLibrary` (the viewer's files) feed one page-level `MusicPlayer` (a single `HTMLAudioElement` playing Blob URLs), driven from `GameApp` by a `useMusic` hook so it survives view switches. Bundled tracks download on first play through `KeptFiles` into the cache `chess-music-1`, which `sw.js` answers but never fills or prunes.

**Tech Stack:** plain browser JS units (`window.*`), React JSX joined into `game-video.jsx`, IndexedDB, Cache Storage, node:test, Playwright live tests, ffmpeg (one-off encode).

**Spec:** `docs/superpowers/specs/2026-12-01-background-music-design.md`

## Global Constraints

- Branch `claude/background-music`, small commits, PR against `main` only when the user asks (CLAUDE.md Workflow).
- Defaults: `music: false`, `musicVolume: 40`, `musicPlaylist: null`, `musicTrack: null`. Ids `b:<slug>` bundled, `u:<n>` the viewer's.
- Bundled files: 128 kbps CBR MP3, 44.1 kHz stereo, no tags or art; Cello Suite not trimmed or faded (ND).
- The viewer's files: IndexedDB `chess-video.music.v1`, store `tracks`, records `{ id, name, type, size, duration, added, blob }`; at most 50 MB each (`50 * 1024 * 1024` bytes).
- Cache name `chess-music-1`; `sw.js` never deletes `chess-music-*`, never puts `music/` responses in its own cache.
- No precaching of tracks, no music in exports, no dock control, no ducking, no prompt.
- Crash screen's Clear saved data and Reset all settings leave the library alone.
- No new CSP host.
- Before each code commit: `npx prettier --write '**/*.{js,jsx,cjs,mjs}'`, `npx eslint .`, `node --test --test-concurrency=1 tests/*.test.cjs` (see CLAUDE.md for the npm install line and `--cache $TMPDIR/npmcache`).
- Wording of every label, note and message goes through the `ui-text` skill.
- Memory: the encode runs one file at a time.

## Review Focus

1. **Reload with Music on:** no error and no sound until the first pointer/key on the page; that first click still does what it was for (e.g. the Play button plays). → live test in Task 6.
2. **A stored playlist naming files that are gone** (a removed `u:` id, or the browser cleared IndexedDB): those ids are ignored; if nothing playable is left, the playlist falls back to all bundled tracks. → `MusicCore.order` tests in Task 2.
3. **Offline, or a download failing, for a track never kept:** skip to the next ticked track; if all fail, music stops and Settings says why. → `MusicCore.nextAfterFailure` test in Task 2, player behaviour in Task 4.
4. **Next clicked several times while a bundled track downloads:** only the last choice plays; an earlier load finishing late doesn't start. → load token in Task 4, checked in the live test in Task 6.
5. **Removing the playing track, or the last ticked one:** playing moves on to the next ticked; the last tick can't be removed by unticking, but removing that file (×) falls back as in 2. → `MusicCore` tests in Task 2.

---

### Task 1: The five tracks, encoded, pinned and credited

**Files:**
- Create: `vendor/music/goldberg-29.mp3`, `vendor/music/satie-gymnopedie-1.mp3`, `vendor/music/moonlight-1.mp3`, `vendor/music/english-suite-3-allemande.mp3`, `vendor/music/cello-suite-1.mp3`
- Modify: `LAYOUT.md` (a `vendor/music/` entry beside `vendor/sounds/`), `README.md` (credits beside the Lichess sounds), `tests/pins.test.cjs` (`fileOf` also looks under `vendor/music/`)

**Interfaces:**
- Produces: each file's byte size and SHA-256, copied into `MusicCore.FILES` in Task 2.

- [ ] **Step 1: Encode, one at a time** (sources in `/home/yh/OneDrive/Music/BGM chess replay/`, readable only with the sandbox disabled):
  - Goldberg (FLAC), Moonlight, Allemande, Cello Suite: `ffmpeg -i "<src>" -map 0:a -map_metadata -1 -c:a libmp3lame -b:a 128k -ar 44100 -ac 2 vendor/music/<slug>.mp3`
  - Satie: `ffmpeg -i "<src>" -map 0:a -map_metadata -1 -c:a copy vendor/music/satie-gymnopedie-1.mp3`
- [ ] **Step 2: Check them**: `ffprobe` on each shows mp3, 44100, 2 channels, ~128 kb/s, durations 2:09, 2:46, 5:36, 5:51, 18:43 (±1 s), and no video stream.
- [ ] **Step 3: Pin**: in LAYOUT.md, one line per file in the existing form ``- `goldberg-29.mp3` (N bytes) sha256 `…` ``, under a `vendor/music/` paragraph naming performer, work, licence and source URL for each (table in the spec). Extend `fileOf` in `tests/pins.test.cjs` with `'vendor/music/' + name`.
- [ ] **Step 4: Run** `node --test tests/pins.test.cjs` → PASS (and it fails if one hash is changed by hand: try once, revert).
- [ ] **Step 5: README credits**: performer, work, licence (linked), source for all five; say the Cello Suite (CC BY-NC-ND 3.0) is re-encoded only, and that music isn't in exported videos.
- [ ] **Step 6: Commit** `Music: the five bundled tracks, encoded to 128 kbps, pinned and credited`.

### Task 2: MusicCore, the track list and the playlist rules

**Files:**
- Create: `app/music-core.js`, `tests/music-core.test.cjs`
- Modify: `build.cjs` (add `['music-core.js', …]` to the plain-unit list beside `sfx-core.js`)

**Interfaces:**
- Produces `window.MusicCore`:
  - `CACHE = 'chess-music-1'`, `BASE = 'music/'`, `MAX_BYTES = 52428800`
  - `FILES: [{ id: 'b:<slug>', name: '<slug>.mp3', type: 'audio/mpeg', size, sha256, title, performer, licence, licenceUrl, source, duration }]` in the spec's order (1–5); `name/size/sha256/type` is the shape `KeptFiles.make` reads.
  - `BUNDLED_IDS: string[]`
  - `order(playlist: string[]|null, available: string[]) → string[]`: the ids in `available` order that are ticked; `null`, or nothing left after dropping ids not in `available`, → the bundled ids present in `available`.
  - `next(order, current) → id` and `prev(order, current) → id`: wrap around; `current` not in `order` → `order[0]` (next) / last (prev).
  - `nextAfterFailure(order, current, failed: Set) → id|null`: the next id after `current` not in `failed`; null when all failed.
  - `toggle(playlist, available, id, on) → string[]`: the playlist with `id` ticked/unticked, written in full (never null); unticking the last ticked id returns it unchanged.
  - `nameOf(fileName) → string`: drops the last extension; empty → `'Untitled'`.
  - `tooBig(size) → boolean`: `size > MAX_BYTES`.
  - `formatTime(seconds) → 'm:ss'`.

- [ ] **Step 1: Write the failing tests** in `tests/music-core.test.cjs` (load with `loadUnit('music-core.js')` as `games-core.test.cjs` does):
  - `order(null, [...BUNDLED_IDS, 'u:1'])` deep-equals `BUNDLED_IDS`.
  - `order(['u:1', 'b:satie-gymnopedie-1'], [...BUNDLED_IDS, 'u:1'])` deep-equals `['b:satie-gymnopedie-1', 'u:1']` (list order, not tick order).
  - `order(['u:9'], [...BUNDLED_IDS, 'u:1'])` deep-equals `BUNDLED_IDS` (gone file → fallback).
  - `next(['a','b'], 'b') === 'a'`, `prev(['a','b'], 'a') === 'b'`, `next(['a'], 'a') === 'a'`, `next(['a','b'], 'zz') === 'a'`.
  - `nextAfterFailure(['a','b','c'], 'a', new Set(['b'])) === 'c'`; with `new Set(['a','b','c'])` → `null`.
  - `toggle(null, avail, 'b:goldberg-29', false)` has 4 ids, not that one; `toggle(['u:1'], avail, 'u:1', false)` deep-equals `['u:1']`.
  - `nameOf('My Song.final.mp3') === 'My Song.final'`, `nameOf('.mp3') === 'Untitled'`.
  - `tooBig(52428800) === false`, `tooBig(52428801) === true`.
  - `formatTime(1123) === '18:43'`, `formatTime(65) === '1:05'`.
  - `FILES.length === 5`, every `id` starts `b:`, every `sha256` is 64 hex.
- [ ] **Step 2: Run** `node --test tests/music-core.test.cjs` → FAIL (`MusicCore` undefined).
- [ ] **Step 3: Implement `app/music-core.js`** as an IIFE assigning `window.MusicCore`, the pins from Task 1, titles from the spec's table.
- [ ] **Step 4: Add pins cross-check** to `tests/pins.test.cjs`: `MusicCore.FILES`' size and sha256 equal LAYOUT.md's for each name (as it checks `VisionCore.FILES`).
- [ ] **Step 5: Run** `node --test tests/music-core.test.cjs tests/pins.test.cjs` → PASS.
- [ ] **Step 6: Commit** `Music: MusicCore, the bundled tracks' pins and the playlist rules`.

### Task 3: Serving the tracks, and sw.js leaving them to their own cache

**Files:**
- Modify: `build.cjs` (put `vendor/music/*` as `music/<file>`, not kept, left out of `served` like `vision/`; fill `__MUSIC_CACHE__` from `music-core.js` as `VISION_CACHE` is read), `app/sw.js` (`const MUSIC_CACHE = '__MUSIC_CACHE__'`; a `music/` request is answered `(await kept(req, MUSIC_CACHE)) || fetch(req)`, routed before `cacheFirst` the way `vision/` is), `tests/build.test.cjs`, `tests/sw.test.cjs`

**Interfaces:**
- Consumes: `MusicCore.CACHE`, `BASE`.
- Produces: `music/<slug>.mp3` served next to the page.

- [ ] **Step 1: Failing tests**:
  - build: each of the five is at `out/site/music/<slug>.mp3`, absent from `sw.js`'s `LOCAL`, and the built `sw.js` contains `'chess-music-1'`; the `VENDOR` list doesn't contain `music`.
  - sw (in `sw.test.cjs`'s existing harness): a `music/x.mp3` fetch with the file in `chess-music-1` is answered from it without a network call; without it, from the network, and no cache gains an entry; `prune()` leaves a `chess-music-1` cache alone.
- [ ] **Step 2: Run** `node --test tests/build.test.cjs tests/sw.test.cjs` → the new tests FAIL.
- [ ] **Step 3: Implement** the `build.cjs` and `sw.js` changes above.
- [ ] **Step 4: Run** the full JS suite → PASS.
- [ ] **Step 5: Commit** `Music: tracks served next to the page, answered from their own cache`.

### Task 4: The viewer's library and the player

**Files:**
- Create: `app/music-library.js` (`window.MusicLibrary`), `app/music.js` (`window.MusicPlayer`)
- Modify: `build.cjs` (both in the plain-unit list after `kept-files.js` and `music-core.js`)

**Interfaces:**
- Consumes: `MusicCore.*`, `window.KeptFiles.make({ cache, base, files, host, what })` with `.download({ signal })`, `.blobUrls() → { url(name), revoke() }` and `present()`.
- Produces:
  - `MusicLibrary.supported() → boolean`
  - `MusicLibrary.list() → Promise<[{ id, name, size, duration, added }]>` (no blobs; oldest first)
  - `MusicLibrary.add(files: File[]) → Promise<{ added: Track[], errors: string[] }>`: per file, `tooBig` → error naming it and "over 50 MB"; else decoded via a throwaway `Audio` on a Blob URL (`loadedmetadata` → duration; `error` or 10 s timeout → error naming it "couldn't be played"); stored with id `u:<n>` (`n` = highest stored + 1). On the first successful add calls `navigator.storage.persist()` once (ignored if missing or refused).
  - `MusicLibrary.remove(id) → Promise<void>`, `MusicLibrary.blob(id) → Promise<Blob|null>`
  - `MusicPlayer.set({ on, volume, ids, current })` (idempotent; called on every settings change), `.next()`, `.prev()`, `.play(id)`, `.subscribe(fn) → unsubscribe` where `fn({ playing: id|null, loading: id|null, waiting: boolean, error: string })`; `.onTrack(fn)` reports the id now playing so the hook can store `musicTrack`.

- [ ] **Step 1: Implement `MusicLibrary`** (one `indexedDB.open('chess-video.music.v1', 1)`, store `tracks` keyed by `id`). Exercised by the live test in Task 6 (no IndexedDB in node).
- [ ] **Step 2: Implement `MusicPlayer`** with these rules (the spec's Player section):
  - One `Audio` element made on first use, `preload='auto'`, volume `volume/100`.
  - Loading a track bumps a load token; a load whose token is stale when it resolves revokes its URL and does nothing (Review Focus 4).
  - Bundled: one `KeptFiles.make` per file (`files: [f]`, `host: 'this site'`, `what: 'track'`); `present()` false → `download()`; then `blobUrls().url(f.name)`. The viewer's: `URL.createObjectURL(await MusicLibrary.blob(id))`. The previous track's URL is revoked on change.
  - `ended` → `next`. A load or `error` failure adds the id to a failed set and goes to `MusicCore.nextAfterFailure`; null → stop, `error` = the last failure's message. The failed set clears on `set`/`play`/`next`/`prev` by the viewer.
  - `play()` rejected (`NotAllowedError`) → `waiting: true`; one capture-phase `pointerdown`/`keydown` listener on `document` retries `play()` and removes itself; it never calls `preventDefault` or `stopPropagation` (Review Focus 1).
  - `visibilitychange`: hidden → pause, remembering it was playing; visible → resume if it was.
  - `on: false` → pause and revoke; nothing downloads while off.
- [ ] **Step 3: Run** the full JS suite and eslint → PASS (the units load in the build test).
- [ ] **Step 4: Commit** `Music: the viewer's library in IndexedDB and the page's one player`.

### Task 5: Settings › Sound's Music group, defaults and credits

**Files:**
- Create: `app/music.jsx` (`useMusic(tw, setTweak)` and `MusicSettings`), joined into `game-video.jsx` in `build.cjs` before `settings-tabs.jsx`
- Modify: `app/shell.html` (`TWEAK_DEFAULTS` gains the four keys), `app/game-app.jsx` (`GameApp` calls `useMusic(t, setTweak)` once, at its top level, not inside a view; passes its result to the Sound tab), `app/settings-tabs.jsx` (`SoundSettings` renders `<MusicSettings …/>` after the move-sound note; About's sentence on parts outside the GPL names the music tracks, "see the Sound tab")

**Interfaces:**
- Consumes: `MusicCore`, `MusicLibrary`, `MusicPlayer`.
- Produces: `useMusic(tw, setTweak) → { tracks: [{ id, title, sub, duration, own }], state, add(files), remove(id), toggle(id, on), play(id), next(), prev() }`; it loads `MusicLibrary.list()` on mount and after add/remove, computes `MusicCore.order(tw.musicPlaylist, ids)`, calls `MusicPlayer.set` on change, and writes `musicTrack` on `onTrack` and `musicPlaylist` via `MusicCore.toggle`.

- [ ] **Step 1: Defaults** in `TWEAK_DEFAULTS`: `music: false, musicVolume: 40, musicPlaylist: null, musicTrack: null`.
- [ ] **Step 2: `MusicSettings`** with the existing `TweakToggle` (`id="tw-music"`, "Music"), `TweakSlider` (`id="tw-music-vol"`, 0–100 step 5, "%"), then a list (`role="list"`, class `twk-music-list`) of rows: a checkbox per track (label = title; performer and length under or beside it), `aria-current="true"` and a ▶ mark on the playing one, a × button (`aria-label="Remove <name>"`) on own tracks only; then `Add music…` (a visually hidden `<input type="file" accept="audio/*" multiple>` behind a `twk-btn`; disabled with a note when `!MusicLibrary.supported()`), Previous/Next buttons shown only while `music` is on; `add`'s errors and `state.error` in a `twk-note` with `role="status"`; the credits note (five performers, licences linked) and "Your files stay in this browser; it may clear them if it runs short of space." Clicking a title ticks it (if unticked) and calls `play(id)`, turning Music on if it was off.
- [ ] **Step 3: CSS** for `.twk-music-list` in `app/shell.html`, hand-formatted: rows wrap rather than overflow at 390 px; the × is a 32 px tap target.
- [ ] **Step 4: Run** `node build.cjs`, the JS suite, prettier and eslint → PASS.
- [ ] **Step 5: Commit** `Music: Settings › Sound's Music group, off by default`.

### Task 6: Live test, docs, screenshots

**Files:**
- Modify: `tests/live/site.test.cjs` (a music test; read the `browser-tests` skill first), `tests/fixtures/` (a 1-second `music-fixture.mp3`, ~16 KB, made with `ffmpeg -f lavfi -i sine=d=1 -b:a 128k`), `docs/spec/music.md` (new), `docs/spec.md` (contents line; roadmap line drops background music), `docs/roadmap.md` (remove the item), `docs/decisions.md` (2026-12-01 entry: approach A, the five tracks with Clair de Lune dropped for the Allemande, the whole Cello Suite, library kept by Clear saved data, no ducking or dock control, own cache because the per-deploy copy and range requests), `docs/parts.md` (only if the Music group becomes a named part: it doesn't, it's inside Settings)

- [ ] **Step 1: Live test** "background music: on, own file kept across a reload" in Chromium and Firefox:
  - Open Settings › Sound with real mouse clicks; turn Music on; within 15 s the page's audio element is playing (`!paused`, `src` starts `blob:`), and `caches.has('chess-music-1')` is true.
  - Click Next three times quickly; after the loads settle, exactly one track plays and it's the third after the first (Review Focus 4).
  - Add the fixture as `{ name, mimeType, buffer }`; its row appears ticked; reload; the row is still there; no audio plays before a click; a click on the transport bar's Play both plays the replay and starts the music (Review Focus 1).
  - Remove it with ×; it's gone after another reload.
- [ ] **Step 2: Run** the live test per the `browser-tests` skill (sandbox disabled, one browser at a time) → PASS.
- [ ] **Step 3: Screenshots** of Settings › Sound with Music on and one own file: desktop 1440×900 and phone 390×844 in Chromium, desktop in Firefox Developer Edition; give the user the PNG paths.
- [ ] **Step 4: Docs** as listed; `docs/spec/music.md` describes what's built, in the spec files' style.
- [ ] **Step 5: Run** the full JS suite and `../chess-animator/.venv/bin/python -m unittest tests/check_browser_json.py` → PASS.
- [ ] **Step 6: Commit** `Music: live test and the spec` (the docs ride the feature branch since they describe it).
