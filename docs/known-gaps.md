# Known gaps

[Spec](spec.md) › what is built but falls short.


Deferred by the per-plan reviews; each was true when recorded and may since have been fixed.

**Drawing on the board** (2026-11-04): Firefox always opens its own context menu on Shift+right-click (the page gets no `contextmenu` event to cancel), so a red shape drawn with Shift there comes with the menu, as on Lichess; Ctrl draws red without it. Not tried with a Mac's Ctrl+click (a right click there).

**iOS Safari** (2026-11-02, the `ios` job: Safari 26.5 on an iPhone 17 Simulator)
- **Verify** on a real iPhone that tap-tap and drag moves work. In the Simulator a captured touch's pointerup came at 0,0 (its touchend had the real point), so every tap read as a drag to the board's corner and played nothing; the board now lets go where the drag last was there (`liftPoint`, 2026-11-17) and the job passes. Whether a real iPhone does the same, or only safaridriver's input, is unknown.
- The service worker is slow to take over in the Simulator (often still installing after 60 s, its cache not yet opened); Playwright's WebKit runs the same worker, so this isn't asserted there.

**Export** (2026-11-27, audit item 5)
- Sound files the service worker never kept (a first visit gone offline) give a silent MP4 or WebM with no word; only a browser without an audio encoder is said before the export.
- The 60 s Blob URL `saveFile` keeps for iOS Safari's download question isn't checked on a device: the 1 s it replaced failed there in theory (FileSaver.js waits 40 s), not in a test.
- Chromium's MP4s and WebMs are full-range colour (frames come from a canvas), where most video is limited-range. They're tagged as such and decode to the right colours in FFmpeg; a player that ignores the tag would show the wrong contrast (none seen yet). Firefox's are limited-range. Measured 2026-12-27, Chromium 159 and Firefox 163 on Linux.
- A WebM export is about eight times slower to encode in Fedora's own Firefox package (162.0.2: ~510 ms a 1920×912 VP9 frame, against ~70 ms in Mozilla's build of the same version and in Developer Edition 163; measured 2026-12-27). The package uses the system's libvpx; the page can't change that. MP4 isn't affected.

**Dialogs** (2027-01-01, pinned buttons)
- **Verify** on a real phone (Chrome and Firefox for Android, an iPhone) that a dialog stays above the on-screen keyboard, upright and sideways, as it opens and closes and with a pinch zoom: it was checked only with a stand-in for `visualViewport`.
- Sideways with the keyboard up, a tap on a line low in an already filled Import game box can leave that line under the buttons until the first key is pressed.
- The keyboard put away, or the phone turned, while the page is pinched in: the dialog keeps the room it had until the zoom ends.
- On a 320 px wide screen at Text size Larger, Analyse the game's three buttons are wider than the dialog: Remove analysis runs 12 px off the screen's left edge (it did before the buttons were pinned too).
- No live test checks that an iOS pan leaves the scrolled middle alone, or that Analyse the game's error, the Invite dialog's question and warning, and the board reader's download progress are scrolled into view (they use `useIntoView`, tested elsewhere).
- The README's demo video (`media/demo.mp4`) still shows Export in its old place. `media/record-demo.cjs` has the button's new name, but hasn't been run since; its zoom on Export as may leave the button out of the picture.

**Free board** (2026-10-19)
- Playwright's Firefox drops mouse drags when `hasTouch` is on, so the phone parts of the free-board live tests tap or check layout only.

**Play vs human** (2026-10-19)
- A draw can only be claimed in the position on the board, not by announcing the move that would make the repetition or the fiftieth move.
- Dead positions need chasolver's worker: before its module loads (the first move of a game), offline before it was ever kept, or for a position it gives up on (5 s), only `PlayCore.canMate` and `lockedDead` end a game, and a flag fall against mating material is a loss (the flag rule asks the prover's cache about every position of the game so far, as a side unable to mate stays so: a proof from an earlier move draws though the position now has no answer).

**Clocks of a local game** (2027-01-01, the review of online play's interface)
- A clocked Play vs human or Play vs computer game left with Settings › Back to the loaded game and brought back with Back to the free board has its clock stopped until the next move, which is then charged nothing; the time used on that move before leaving is lost too. `backToBoard` (`app/game-app.jsx`) commits the restored board without `PlayCore.runClock`, which `resumeGame` and the editor's Cancel call.

**Player names** (2026-12-30, the review of PR 322)
- Enter in a name field doesn't start the game (nor does it in the Chess960 number field): Start game has to be pressed.
- A name of only the blank braille character (U+2800) counts as a name, so its bar looks empty: `PlayCore.cleanName` drops only whitespace and default-ignorable characters. Someone would have to paste it.
- No live test checks that Your name is remembered in Play vs computer, that an emptied name is, that Random puts it on the right side, or that names come through From image (read in the code only).

**Online play** (2026-12-31)
- A loss on time that becomes a draw once both browsers have proved it (a later proof, or during a rematch) isn't seen in the My games of a player who has left the room by then.
- A move or a resignation made while the connection is down is lost, without a word, if the player leaves the game before it is back.
- With a move not yet sent, a click on the last listed move in Moves shows the position one move earlier.
- A new invite made within 2 s of cancelling one, with the server not answering, loses the note that the first link may still work. The same goes for another game or link opened within 10 s of giving up a join.
- A friend who reloads while it says "Joining…", then cancels, can leave the other player in a game against nobody: the page takes the seat for one from before.
- A finished game deleted from My games is listed again if its link is opened while the room still exists (an hour).
- "The other page says this game has ended" (only pages with different rules) hides Claim win when the opponent has also gone.
- A phone woken in the middle of a stuck connection attempt can take up to 20 s to connect.
- A link cut short (`#join=` without a whole code) says nothing about an invite: the friend just sees the sample game.
- The Leave dialog says "Your clock keeps running" before the first move too, when no clock runs yet.
- A link joined while Edit position is open drops the position being set up, without a word, when the game starts.
- The question about a link pasted over a waiting invite can come back after another tab took that invite and gave it back.
- Rematch shows again for a moment while Play again is on its way, and a late "no" to a takeback that a move already ended is still announced.
- If storage was full from the start of a game, so that it was never kept, it isn't added to My games once its room is gone.
- A finished game deleted in one tab can be listed again by another tab that still shows it.
- No test covers the guards on re-sending next, claim, cancel and resign, the proven check in `canWin`, or an invite's maker being offline.
- Checked only between browsers on one computer; not yet between two devices over the deployed server.

**Live tests** (2027-01-01): in Firefox "one column: a scroll settles full or pinned" failed once on this laptop (a 6 px step back in a drag's glide), then passed 6 times out of 6, as it did on the code before online play's interface. Not looked into.

**My games** (2026-10-20)
- A replayed game's Stockfish analysis, Queen answers and commentary stay with the loaded game: opening it from My games again starts without them.
- Leaving a game in progress still asks, though the game is kept.
- The same game open in two tabs is one entry; each tab's moves replace the other's.

**Play vs computer** (2026-10-21)
- A move played before the "before" search reaches depth 15 (just after the engine loads; depth 8 for a blunder of a piece or more), and the move before a reload, go unrated. On a slow engine (the asm.js one, a slow phone) the reply search often stops short of depth 15 in its 3 s, so smaller inaccuracies, mistakes and blunders go unflagged, silently.
- On the phone the Commentary box cuts the how-it-works text short (it scrolls).
- No draw offers against Stockfish; the player can resign while Stockfish thinks.

**Endgame tablebase** (2026-10-24)
- In the replay's Tablebase block a cursed win's moves are all listed as draws; which keep the cursed win shows only in a move's tooltip (on the free board too, where the moves are buttons alone).

**asm.js Stockfish** (2026-10-31)
- **Verify** on the SM-T510 itself: checked only with SIMD faked off in desktop Chromium and Firefox. How slow it is on the tablet, and whether its 120 s start timeout (since 2026-11-01) is always enough there, is unknown.

**Position from image** (2026-11-03)
- `tests/fixtures/vision-diagram.png` (a book-style diagram drawn here) reads its c4 bishop as a pawn in both browsers, framed or cropped, though the 2026-11-03 tests found real diagrams exact once cropped; and its read rarely marks a square to check (only cropped, in Chromium at 1440×900). The live test asserts no read of it, and doesn't cover the outlines: an edit dropping one was checked by hand in Chromium, a typed FEN dropping one (the same rule, `sureOf` in `GameApp`) not in a browser.
- Reading speed on a phone is unmeasured.
- Board auto-crop: the tilted-board test picture's noise layer doesn't show in its screenshot (the tilt alone keeps it from being an upright grid); the picture with no board has noise.

**Full Stockfish download** (2026-10-24)
- The benchmarks behind the limits were not redone for Full, and the starting pace factors (asm.js 8, Full 1.3: `AnalysisCore.paceStart`) come from one laptop in Chromium, three positions to depth 16 (2026-11-09).
- The tablebase live tests answer from `tests/fixtures/tb-live.json`: a change in Lichess's answers isn't noticed until `tests/fixtures/fetch-tb-live.cjs` is run again.
- A cancelled or failed download starts over (no resume), and the whole 99 MB is held in memory while it is checked.
- The live suite downloads the 99 MB from unpkg in each browser on every run (a Playwright route can't answer with a body that big: Chromium drops the connection).

**Chess960** (2026-11-13)
- A sloppy standard FEN with stale rights (e.g. `R3K1R1 w KQkq`, the h-rook moved to g1) now reads as a 960 position, allowing a castle standard chess wouldn't.
- In the replay the Castle buttons appear only under the viewer's own line, not at a paused game move (a drag or tap still castles there).
- The castle-or-move question's buttons are small on a phone (about 28 px tall: sized in board pixels like the promotion picker).
- The 17 starts with the king on e and the rooks on a and h (414, 430, 446, 454, 460, 461, 502, 508, 509, 524, 525, 532, 533, 548, 549, 692, 693) play as standard chess, like 518: no Castle buttons, the opening explorer on, Stockfish without `UCI_Chess960` (castling ends the same either way). A FEN pasted for one of them gets no "Chess960 #n" label.
- Game info can need four lines for a "Chess960 #518" game with an opening name, and then clips.

**Firefox for Android's address bar** (2026-11-14, Firefox Beta, with Settings › Accessibility › Zoom on all websites on)
- Once the address bar is hidden by panning a pinch-zoomed page, a swipe doesn't bring it back after zooming out: the page sits at the top of its scroll with no room to scroll up, which is what shows the bar. Reloading or switching tabs does. Firefox's own state, not the page's: given one more bar height of scroll room and scrolled to its end when the bar hides (tried 2026-11-14), the page sits exactly as after hiding the bar by a plain swipe (bar hidden, zoom exactly 1, `scrollY` at its end), where a swipe down brings the bar back, but after a zoom a swipe scrolls the page to the top and the bar stays hidden, then the pull-to-refresh spinner shows. Not new with the fix for the blank strip under the transport bar (PR 244, the `@supports` rule on `body` and `#root` in `app/shell.html`): the build before it does the same.

**Contrast** (2026-11-17): `prefers-contrast: more` strengthens the CSS tokens only; the panels' text the views colour inline (`PALETTES` in `app/game-video-core.jsx`: Moves, Analysis, Commentary, Game info) keeps its usual colours (at least 4.5:1 already). Checked with emulation and Firefox prefs, not on a system with its high-contrast setting on.

**Music on WebKit for Linux** (2026-12-29, Epiphany and Playwright's WebKit): GStreamer can still freeze the page as a track starts, with nothing left for the page to do differently. The player no longer takes a source away while it opens (`setSource` in `app/music.js`), which was most of it: under rapid track changes 3 freezes in 2,028 changes before, 1 in 5,328 after. In CI such a freeze now fails its own subtest after 5 minutes (`SUBTEST_MS`) instead of the whole job after 45.
