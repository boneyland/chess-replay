# Background music — design

2026-12-01. Builds the roadmap's "Background music" item (`docs/roadmap.md`), settling its open questions.

## Intent

Calm music under the page while a viewer replays, explores or plays a game. It comes from five bundled classical recordings and from the viewer's own audio files, which they add to a small library. Their files stay in the browser, never uploaded, and survive reloads and app updates (deploys).

## Goals

- Five bundled tracks (below), plus the viewer's own files, in one list.
- The viewer ticks which tracks are in the playlist (one or all). The playlist plays in list order and loops; a single ticked track loops on its own.
- The viewer's files are kept across reloads and deploys.
- Music plays on the replay (playing or paused), the free board, Edit position and games (Play vs human, Play vs computer), and carries on when switching between them or loading a game.

## Non-goals

- No music in exported videos (MP4, WebM, WebP keep the move sounds only).
- No shuffle, no reordering, no seek bar, no per-track volume.
- No dock or phone-menu control: Settings only (approach A). A dock button can come later.
- No ducking under move sounds, Queen or a game's end.
- No syncing of the library between devices.

## Anti-goals

- Existing viewers hearing anything new until they turn music on.
- A deploy re-downloading the bundled tracks, or losing the viewer's files.
- Downloading any track the viewer hasn't played (no precaching: 34 MB).
- A "tap to play" prompt or banner.

## Bundled tracks

Re-encoded to 128 kbps CBR MP3, 44.1 kHz stereo, with cover art and other tags stripped (`ffmpeg -map 0:a -map_metadata -1 -c:a libmp3lame -b:a 128k -ar 44100`). Satie is already 128 kbps / 44.1 kHz and is copied byte for byte (tags stripped with `-c copy` only if it carries art). Sources are in the user's `~/OneDrive/Music/BGM chess replay/`.

| # | Track (as shown) | Performer | Length | Licence | Source |
|---|---|---|---|---|---|
| 1 | Bach — Goldberg Variations: Var. 29 | Kimiko Ishizaka (piano) | 2:09 | CC BY 4.0 | kimikoishizaka.bandcamp.com/album/j-s-bach-open-goldberg-variations-bwv-988-piano |
| 2 | Satie — Gymnopédie No. 1 | Agathe Laforge (harp) | 2:46 | Public Domain Mark 1.0 | musopen.org/music/8010-3-gymnopedies/ |
| 3 | Beethoven — Moonlight Sonata: I. Adagio sostenuto | Paul Pitman (piano) | 5:36 | Public Domain Mark 1.0 | musopen.org/music/2547-… |
| 4 | Bach — English Suite No. 3: II. Allemande | Martha Goldstein (harpsichord) | 5:51 | EFF Open Audio License | imslp.org/wiki/English_Suite_No.3_in_G_minor,_BWV_808_(Bach,_Johann_Sebastian) |
| 5 | Bach — Cello Suite No. 1, BWV 1007 (whole suite) | Colin Carr (cello) | 18:43 | CC BY-NC-ND 3.0 | musopen.org/music/3998-… |

About 34 MB in all, 18 MB of it the Cello Suite. Files: `vendor/music/<slug>.mp3` (`goldberg-29.mp3`, `satie-gymnopedie-1.mp3`, `moonlight-1.mp3`, `english-suite-3-allemande.mp3`, `cello-suite-1.mp3`). The Cello Suite's ND licence allows the format change, not edits: it is not trimmed or faded. Since music never goes into exports, NC on the Cello Suite has no bearing on exported videos. Credits: README (with the other vendored media), LAYOUT.md (with a SHA-256 for each file, checked by a test like the other pins), and Settings › Sound's note and Settings › About.

## Approaches (picked: A)

- **A. Everything in Settings › Sound** — Music toggle, volume, the track list with ticks, Add music…, remove, Previous/Next. Chosen: follows how Settings works today, no new dialog.
- **B. A Music dialog from the dock's Menu** — more room, quicker to reach, but another dialog to build and fit on phones.
- **C. A plus a play/pause in the dock** — fastest mute, but the dock is full on phones.

## Design

### Settings › Sound

Below the move sounds, a "Music" group:

```
Music                        [ on/off ]
Music volume   ───●────────  40%
  ☑ ▶ Bach — Goldberg Variations: Var. 29         2:09
  ☐   Satie — Gymnopédie No. 1                     2:46
  …
  ☑   my-track.mp3                          4:12   ×
[ Add music… ]   [ ◀ Previous ] [ Next ▶ ]
note: credits and licences; "Your files stay in this browser."
```

- Ticking or unticking a track changes the playlist; at least one stays ticked (unticking the last is refused, the tick stays). The playing track is marked (▶ and `aria-current`). Clicking a track's name plays it (and ticks it).
- Add music… opens a file picker (`accept="audio/*"`, `multiple`). Each file over 50 MB, or one the browser can't decode, is refused with a plain message naming it; the rest are added, ticked, at the end of the list. Names come from the file name without its extension.
- × removes one of the viewer's tracks (bundled tracks have no ×). Removing the playing one moves on to the next.
- Turning Music on starts playing (this click is the user gesture browsers need). Previous/Next show only while music is on.

### Settings and stored state

- `TWEAK_DEFAULTS` gains `music: false`, `musicVolume: 40`, `musicPlaylist: null` (null = all bundled tracks ticked), `musicTrack: null` (the id last playing). Ids: `b:<slug>` for bundled tracks, `u:<n>` for the viewer's. Reset all settings resets these but keeps the viewer's files.
- The viewer's files: IndexedDB database `chess-video.music.v1`, store `tracks`, records `{ id, name, type, size, duration, added, blob }`. On first add the page calls `navigator.storage.persist()` (asked once; refusal is fine). The crash screen's Clear saved data leaves the library alone (like My games): the viewer asked for it to survive. Where IndexedDB is unavailable (some private windows), Add music… says the files can't be kept here, and is disabled.

### Player

- One `MusicCore` module (`app/music-core.js`, pure: playlist order, next/previous, id handling) and one player (`app/music.js`, a single `HTMLAudioElement` made once at page level, outside React, like `sfxPlayer`), driven by a hook in `GameApp`, which sits above `GameVideo`, `FreeBoard` and `EditBoard`, so switching views or loading a game doesn't restart it.
- Every track plays from a Blob URL: the viewer's from IndexedDB, the bundled ones from the cache `chess-music-1`. That avoids the audio element's range requests through `sw.js` (a 206 can't be kept) and keeps the bundled tracks across deploys.
- Bundled tracks are fetched only when first played, with `KeptFiles` (`app/kept-files.js`) into `chess-music-1` with pinned size and SHA-256 (`MusicCore.FILES`), and then read from there, offline too. `sw.js` never deletes `chess-music-*` (pass it like `VISION_CACHE`) and never caches `music/` requests itself. `build.cjs` serves `vendor/music/*` as `music/<file>`, not in `SW_LOCAL`, and the `VENDOR` list keeps skipping folders.
- On `ended` the next ticked track plays, wrapping at the end. Only the playing track's Blob URL is alive (revoked on change). While the next track downloads, there is silence; a failed download or decode skips to the next ticked track, and if every ticked track fails, music stops and Settings says why.
- Autoplay: turning music on or choosing a track starts it. After a reload with music on, it starts on the first `pointerdown` or `keydown` on the page; it never prompts. If `play()` is refused, it waits for the next gesture.
- Pauses while the tab is hidden (`visibilitychange`) and resumes on return if it was playing. Volume is `musicVolume / 100`, independent of the move-sound volume and the Move sounds toggle.
- Not touched by the export pipeline.

### CSP and hosts

No new host. `media-src 'self' data: blob:` already allows Blob URLs; `connect-src 'self'` covers the fetch.

## Constraints

- Files in IndexedDB can be cleared by the browser under storage pressure unless persisted; Safari evicts script-written storage after 7 days without a visit for sites not added to the Home Screen. Say so in the note ("kept in this browser; the browser may clear it if it runs short of space").
- iOS Safari: audio needs a gesture each page load; a hidden tab stops audio anyway.
- Memory: one track's Blob in memory at a time (the Cello Suite, 18 MB, is the largest bundled one; a viewer's file up to 50 MB).

## Docs to update when built

`docs/spec/` gets a `music.md` (contents line in `docs/spec.md`), the roadmap item is removed, `docs/decisions.md` gets an entry (A picked; tracks; Clear saved data keeps the library; no ducking or dock control), `docs/parts.md` if the Music group counts as a part, README and LAYOUT.md credits and pins.

## Left to the builder

- Exact track titles' wording (check with the `ui-text` skill) and the note's text.
- How the list looks at phone width (it must not overflow at 390 px).
- Test split: `MusicCore` unit tests (playlist order, wrap, removing the playing track, last-tick refusal); a pins test for `vendor/music/`; a live test that turns music on, checks the audio element plays a Blob URL, adds a small fixture file (as `{ name, mimeType, buffer }`) and finds it after a reload.
