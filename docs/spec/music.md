# Background music

[Spec](../spec.md) › what is built. Music under the page from five bundled recordings and the viewer's own audio files. Built 2026-12-01 (design: `docs/plans/2026-12-01-background-music-design.md`, plan: `docs/plans/2026-12-01-background-music.md`).

## What the viewer sees

**Settings › Sound › Music**, under the **Sound effects** group (Move sounds, Sound set, Volume; `MusicSettings`, `app/music.jsx`):

- **Play music** (off by default, `music: false`) and **Music volume** (70%, `musicVolume`), separate from the move sounds' toggle and volume. The volume is a Web Audio gain the audio element plays through (iPhone and iPad Safari ignore an element's own `volume`); where Web Audio is missing, the element's volume. A context the browser holds suspended pauses the track until the next click or key, as a refused `play()` does.
- **Play in background** (off by default, `musicBackground: false`): music carries on while the page is away: its tab hidden (another tab, a minimised window) or its window not focused (another window in front, the address bar, a file picker; window `blur`, as a window over this one leaves the tab visible). Off, it pauses there and resumes on return; turned off while away, it pauses as if the page had just gone.
- **The tracks**: the five bundled ones, then the viewer's own files (oldest first, "Your file" and the length under each). Each has a tick for the playlist; the ticked tracks play in the list's order and loop, and a single ticked track loops alone. Unticking the last ticked track does nothing. Clicking a title plays it (ticking it, and turning music on if it was off); clicking the one downloading or playing leaves it be (Previous or Next round a one-track playlist starts it again). The playing track is marked ▶ (`aria-current`).
- **Previous** and **Next**, while music is on.
- **Add your music**: a file picker for `audio/*`, several at once. A file over 50 MB, or one the browser can't play (no length within 10 s), is left out with a message naming it; the rest are added ticked. Your own tracks have a × that asks first, under the track: "Remove from this browser?" with Remove and Keep.
- The track loading shows it in its own row: a determinate circular progress ring (Material style, accent arc over a faint track, clockwise from the top) left of its title, and "Downloading · 6 of 18 MB" (a bundled track's first download) or "Loading…" (a kept one or your file being read) in place of its performer and length until it plays. Screen readers hear "Downloading <track>…" or "Loading <track>…" once, from the status line.
- A status line (announced): "Music starts when you next click or press a key on the page." while the browser holds sound back; why a track was skipped ("<track> couldn’t be downloaded: check that you’re online.", "<your file> is no longer in this browser: add it again." only when it is gone, "<your file> couldn’t be read from this browser (<why>)." when IndexedDB fails, a kept copy found incomplete is removed and downloads again next time), cleared once a track plays.
- A note: the viewer's files stay in this browser, are never uploaded and may be cleared by the browser if it runs short of space; each bundled track downloads the first time it plays (2 to 18 MB); music isn't in exported videos; the five recordings' performers and licences, linked. Settings › About names them among the parts outside the GPL.

Where IndexedDB is unavailable (some private windows) Add your music is disabled and the note says so; the bundled tracks still play.

## Where it plays

On the replay (playing or paused), the free board, Edit position and games (Play vs human, Play vs computer). It carries on across a view switch or a loaded game: `useMusic` runs in `GameApp`, above every view, and drives one `MusicPlayer` (`app/music.js`), a single audio element outside React. It pauses while the tab is hidden or the window isn't focused and resumes on return, unless **Play in background** is on. It never goes into an export (MP4, WebM or WebP) and doesn't duck under move sounds.

**Mute** (2026-12-01): the speaker in the Transport bar (in the Dock's folded menu on a phone held sideways; `SoundButton`, `app/sfx.jsx`) mutes the move sounds and the music together (`mute: false` by default), leaving Move sounds and Play music as they are. Muted, the track pauses where it is and goes on from there on unmute (`MusicPlayer`'s `muted`, held as when away); a track picked or turned on meanwhile waits too. Settings › Sound says so at its top ("Muted by the speaker button: move sounds and music stay silent until you unmute.", with **Unmute**). Settings' Sound set and Volume still play their one sample. An export's move sounds follow Move sounds, not the mute. Before, the speaker was Move sounds' own switch; a viewer who had turned it off keeps move sounds off, with the speaker unmuted.

After a reload with music on, it starts at once where the browser allows it (Chromium does for a site the viewer has clicked on), else on the page's next click or key, which isn't held back (the click still does what it was for). A stored `musicTrack` (the last playing) is where it starts.

## The tracks

`MusicCore.FILES` (`app/music-core.js`, with pins; LAYOUT.md has the same, checked by `tests/pins.test.cjs`), in `vendor/music/`, each re-encoded to 128 kbps CBR MP3, 44.1 kHz stereo, tags and art dropped:

| Track | Performer | Length | Licence |
|---|---|---|---|
| Bach: Goldberg Variations, Var. 29 | Kimiko Ishizaka, piano | 2:09 | CC BY 4.0 |
| Satie: Gymnopédie No. 1 | Agathe Laforge, harp | 2:47 | Public Domain Mark 1.0 |
| Beethoven: Moonlight Sonata, I. Adagio sostenuto | Paul Pitman, piano | 5:36 | Public Domain Mark 1.0 |
| Bach: English Suite No. 3, II. Allemande | Martha Goldstein, harpsichord | 5:51 | EFF Open Audio License |
| Bach: Cello Suite No. 1 (the whole suite) | Colin Carr, cello | 18:43 | CC BY-NC-ND 3.0 (re-encoded only, never cut) |

The site serves them as `music/<file>`, outside `sw.js`'s per-deploy copy. A track downloads on its first play through `KeptFiles` (checked against its size and SHA-256) into the cache `chess-music-1` (`MusicCore.CACHE`, which `build.cjs` gives `sw.js` as `MUSIC_CACHE`); `sw.js` answers `music/` from there or the network, never fills it, and deletes it only once the name changes (an older `chess-music-N`, by `prune()` as for the board reader), so a deploy doesn't download the tracks again and they play offline once played. Where the browser can't keep a track (no CacheStorage, site data blocked, a private window, not enough space, a put refused) it plays from the checked download without keeping it (`KeptFiles.download({ loose: true })`), downloading again next time. The download never asks for persistent storage (`persist: false`): Firefox would ask the viewer mid-game, at a track change they didn't click. Every track plays from a Blob URL (the audio element asks for byte ranges, which a service worker can't keep). Changing a file means new pins and a new cache name (`chess-music-2`).

## The viewer's files

`MusicLibrary` (`app/music-library.js`): IndexedDB `chess-video.music.v1`, store `tracks`, records `{ id: 'u:<n>', name, type, size, duration, added, data, loud }` (`loud` below; `data` is the file's bytes as an ArrayBuffer, as WebKit's private windows and Playwright's WebKit refuse a Blob or File in IndexedDB, failing the write), and store `meta` (database version 2) holding `{ id: 'next', n }`, the highest `n` given: a removed file's id is never reused, so a stored `musicTrack` or another tab's playlist can't come to mean a new file. Adds in one tab run one at a time, each ticking its files in the playlist as it then stands. The first add asks the browser to persist the site's storage (`navigator.storage.persist()`). Reloads, deploys, Reset all settings and the crash screen's Clear saved data leave it alone; only the × removes a file.

## Loudness

Every track plays at about the same loudness (`LoudnessCore`, `app/loudness-core.js`): the player's gain is the Music volume times the playing track's correction, `gainDb({ lufs, peak })`. That's the gain that brings the track's integrated loudness (EBU R128 / ITU-R BS.1770-4: K-weighted, 400 ms blocks, the −70 LUFS and −10 LU gates) to −21 LUFS, held so its peak stays under −1 dBFS, at most +15 dB and at least −20 dB, rounded to 0.1 dB. The quietest tracks need the most gain; one whose peak is already near full scale stays a little under the target rather than clip. A track whose loudness isn't known plays uncorrected.

- **Bundled tracks**: `lufs` and `peak` (true peak) in `MusicCore.FILES`, measured with ffmpeg's `ebur128`; the files themselves are unchanged. `tests/music-loudness.test.cjs` measures them again with `LoudnessCore.meter` (through ffmpeg; skipped without it). Corrections: Moonlight +11.9 dB, Cello Suite +3.5, Gymnopédie +0.5 (its peak), Goldberg and English Suite −1.7.
- **The viewer's files**: measured after they're added, one at a time in the background (`MusicLibrary.measure`, started by `useMusic` for each file whose `loud` is missing), and kept with the file as `loud: { lufs, peak, from }`. A ReplayGain track gain and peak (an MP3's `TXXX` frames, FLAC and Ogg comments; reference −18 LUFS) or Opus's `R128_TRACK_GAIN` are read first (`from: 'tag'`). Otherwise Mediabunny (the video export's, `vendor/`) decodes the file a chunk at a time through WebCodecs into the meter, so a long file is never held decoded (`from: 'measured'`; a 40-minute MP3 took about 45 s in Chromium and 52 s in Firefox on the user's laptop, 2026-12-01); its peak is the highest sample. Where WebCodecs can't decode it, a file up to 6 minutes is decoded whole (`decodeAudioData`) instead. `loud: null`: it couldn't be decoded, so it plays uncorrected; a measuring that couldn't start (Mediabunny not loaded, offline) keeps nothing and is tried on the next visit. A file measured while it plays eases to its correction over about a second.

## Settings and rules

`TWEAK_DEFAULTS`: `music: false`, `musicVolume: 70`, `musicPlaylist: null` (all bundled tracks ticked until the viewer ticks something), `musicTrack: null`. Ids are `b:<slug>` and `u:<n>`. `MusicCore.order` drops ticked ids whose files are gone and falls back to the bundled tracks when none is left; `next`/`prev` wrap; a track that fails to load or play is skipped (`nextAfterFailure`; a bad source's error event and its refused `play()` count as one failure, keyed by the load), including when the playlist comes round to it again, and when all have failed music stops and says why, and tries again only when music is turned on or the playlist changes (not on a volume change). A newer choice supersedes a load still downloading (a load token), so quick Next clicks end on the last one; the old track is paused while the next loads, and its end or error then changes nothing.
