# Audit 2026-12-25: tests and structure
Commit: dd173b0 · Areas: 14 · Findings: 4/62/57 · Dropped on checking: 16 structure candidates set aside (three at most are kept; listed below), 1 claim corrected (3 moved; 11 duplicates merged)

## Summary
The Cores are mostly well tested. The weak spots are the rules that sit in hooks around them, and a set of plain functions that the node tests run but don't check.
- **Rules nobody checks.** 17 rules were broken on purpose, one at a time, in a scratch copy; every node test that covers those files still passed. They include standard queenside castling, SAN disambiguation, `?!`/`?`/`??` from a PGN's evals, the video's 5:00 cap and Mute.
- **Bugs found on the way.** One unclosed `(` merges the games after it in a multi-game PGN, and Take back in an increment game can lose on time (both reproduced in node). Also: Cancel does nothing while the encoder library loads, Queen's Retry can start a second GPU call, a right-click edits the position in Edit position, and three more.
- **Fixes shipped without a test.** #291 and #293 (the last audit's items 4 and 6) fixed the Hint button, the eval graph's lost release, the editor's lost pointer and more, with no test that would notice them coming back.
- **Structure.** The three hooks whose rules change most and can lose the viewer's data or spoil a game are `useStoredFiles`, `useGameAnalysis` and `useEngineOpponent`.

Hot spots (last 300 commits): `tests/live/site.test.cjs` 80, `app/game-video-core.jsx` 70, `app/shell.html` 54, `app/game-app.jsx` 41, `app/free-board.jsx` 38.

## Fix plan
All seven items are done. Items 1 and 4–7 are one PR each on a branch (they change the page; see CLAUDE.md's Workflow). Items 2 and 3 change only tests and go straight to `main`. Line numbers are at commit dd173b0: find the code by the quoted evidence if they have moved. Tick an item, with its PR number, in a commit on that PR's own branch.

- [x] 1. **Bugs** (Medium ×8, PR #302), each with a test that reaches it: `splitGames` resets its depth; a takeback that would leave a clock at or below zero is refused (decided 2026-12-25; a player's clock never stops except on the other player's turn, so it isn't held at a minimum either); Cancel races the encoder's load; `paintText`'s leading space; right-click in Edit position; Queen's Retry during a run; `fmtClock`'s tenths; a Game in PGN switch drops the notes (decided 2026-12-25).
  Ride-alongs (Low): `fmtDate`'s month 00, `ev.level` missing from Go deeper's effect, the tablebase's `fen`/`tbKey` mismatch, the vision bitmap closed during a read, Cancel on the last frame.
- [x] 2. **Node tests for the plain functions** (tests only, 2026-12-26): SAN disambiguation against `openings-expected.json`'s `sans`, standard O-O-O, `ratePgnOnly`, `timing`, the `pickColumns` guard and the wider layout grid, the music player's mute, stale error and unticked track, the stopped search in `runAnalysis`, a takeback after a flag fall. Ride-alongs: the lows in the same test files, and the assertion that can't fail (chess-core.test.cjs:624).
  Each rule was broken again in a scratch copy, and the new tests fail. Still untested: `lockedDead`'s last two refusals. In about 13 million random locked positions neither decided one, so its test compares its answers with chasolver's instead. `keyAtOneThread`'s copied key waits for item 5, which moves the function.
- [x] 3. **Live tests that pass when the page is broken** (tests only, 2026-12-26): the seek-bar drag (High), errors asserted after every subtest, the analysis finishing under Edit position, the MP4's sound track and length, the Threads pattern, "can't run here" as a verdict, one faked cloud endpoint, the sw.js install and timeout fakes, CSP hosts, `buildFilter`. Add live tests for the eval graph and the Export failed box.
  The rules behind these tests were broken in a scratch copy, and the tests fail. Not broken there: the cloud tests, and Safari's and Android's, which can't run on this laptop. Errors are now asserted after every subtest on every page it opened, not only the shared one.
  Found on the way, not fixed (it changes the page): the Medium under Export and sound about Firefox's variable-rate MP4.
- [x] 4. **`StoredFiles`** (High, structure; PR #307, 2026-12-26): the storage rules out of `useStoredFiles`, with node tests for full storage, the set-aside My games list and closing the page. `loadFiles`' merge, `keysToClear` and the settings store's merge go with it.
  Now `app/stored-files.js` and `app/settings-store.js`; the hook keeps React's state, the error line and the `pagehide` listener (one new live test reaches it). 34 rules were broken in a scratch copy, one at a time: the node tests fail for 32, and the other two only repeat a check made elsewhere (`PlayCore` gives every change a new `game`; `GamesCore.keep` refuses a game not begun).
  Seen on the way, not fixed (it changes the page), and still open from [2026-11-19](2026-11-19-correctness-debt.md) ("A Queen file that doesn't apply … gives no message"): a Queen answers file with a damaged `answers` part, loaded on its own, does nothing and says nothing (`classifyFile` gives `'queen'`, `readQueenFile` gives null, and `loadFiles` returns).
- [x] 5. **`GameRun`** (High, structure; PR #308, 2026-12-27): `useGameAnalysis` and the partial-run store out of `stockfish.jsx`, with node tests for Stop and Resume.
  Now `app/game-run.js`; the hook tells it what the page shows (`update`) and draws `get()`. The stop on an engine switch moved in from `game-app.jsx`, and `keyAtOneThread` from `analysis-core.js`. 50 rules were broken in a scratch copy, one at a time, and the node tests fail for each. One new live test stops a run, reloads and resumes it.
  Not fixed (it changes the page): the Low about a run that fell back to fewer threads or a smaller hash.
- [x] 6. **`EngineOpponent`** (High, structure; PR #309, 2026-12-27): `useEngineOpponent` and the hint's state out of `free-board.jsx`, with node tests for takeback mid-search, the reply pause and Hint.
  Now `app/engine-opponent.js`; the hook tells it the board shown (`update`) and draws `get()`. `hint()` puts the hint in the game itself. 61 rules were broken in a scratch copy, one at a time: the node tests fail for 59, and the other two only repeat a check made elsewhere (`PlayCore.addHint` refuses a hint on Stockfish's turn; a turn that is over starts no search).
  One bug fixed with it (agreed 2026-12-27; reproduced in Chromium): a game loaded while Hint was still looking was replaced by the old board, as the cancelled search's move was put in it.
- [x] 7. **Pure parts out of the views** (PR #310, 2026-12-27): `clockOf`, `evalNow`, `dropSquare`/`grabOffset`, the Go deeper store, `useExportSettings`' choices, into ChessCore or small plain files, each with node tests.
  Now in ChessCore (`clockOf`, `evalNow`, and `evalBar`, the eval bar's choice of source), `app/board-geo.js`, `app/deeper-store.js` and `app/export-choices.js`. 121 rules were broken in a scratch copy, one at a time: the node tests fail for 120, and the other changes nothing (`quickMove`'s check for a next move: without one the comparison is false anyway).
  The old and new pages drew the same HTML in 74 states (the sample game, one with clocks and a mate, a flipped board, Share and export) in Chromium.

The rest can ride along with the PR that touches the same file, or wait for the next audit.

Items 4–6 move rules without changing what the viewer sees. Before any code, each interface is agreed with the user: what a caller passes, what it gets back, what is passed in. The PR adds node tests at the new module's interface and leaves the live tests unedited, as the proof; anything that looks wrong on the way is reported, not fixed in the same PR.

## Since the last audit
[2026-11-27-correctness-security.md](2026-11-27-correctness-security.md): All six items are done, except:

| Status | What |
|---|---|
| Partly done | Item 5's Cancel in the 'load' phase: the encoder library's load is still not raced (Medium, Export) |
| Not done | Item 4's ride-along "no tablebase ask with castling rights" ([app/analysis-core.js:463](../../app/analysis-core.js#L463), [app/tablebase.jsx:34](../../app/tablebase.jsx#L34)); what Lichess answers is still unchecked |
| Lows still open | `useFirstDead` caching null ([app/dead.jsx:66](../../app/dead.jsx#L66)); the column memory `off` rebuilt on Play/Pause ([app/engine.jsx:279](../../app/engine.jsx#L279)); two quick picks in Position from image ([app/vision.jsx:270](../../app/vision.jsx#L270)); ~~`findBoard` with one averaged square size ([app/vision-grid.js:167](../../app/vision-grid.js#L167))~~ (fixed in PR 305); the eval bar during a line preview ([app/game-video-core.jsx:4763](../../app/game-video-core.jsx#L4763)) |

The structure candidates named on 2026-11-11: `useStoredFiles` and `useEngineOpponent` are kept below. The Transport bar's `nav.current` hand-off has three slightly different shapes (only EditBoard sets `hasFirst`; GameVideo has no `first`), but no break was found.

## Findings
**Broken on purpose** marks a rule changed in a scratch copy with the node tests still passing.

### High
- [high] [tests] [tests/live/site.test.cjs:1599](../../tests/live/site.test.cjs#L1599) - The only test that drags the seek bar passes if the drag does nothing.
  evidence: the wait needs `window.__shown.some((s) => Math.abs(secs(s) - t0) > 0.02)` but ends in `.catch(() => {})`; the assertion after it, `Math.abs(t1 - t0) < 0.02 || t1 > t0 + 0.6`, holds when nothing moved. The other Playhead tests use keys.
  scenario: `onPointerDown`/`onPointerMove` in [app/engine.jsx:792](../../app/engine.jsx#L792) stop seeking: viewers can't scrub, and the test is green after an 8 s wait.
  fix: live: drop the catch, and add a real `page.mouse` click and drag that checks the time moved. confidence: sure
- [high] [structure] [app/game-app.jsx:136](../../app/game-app.jsx#L136) - `useStoredFiles` (with `readStored`, :22) holds what is stored, when, and what happens when storage is full; no node test reaches it.
  rules: refuse files that don't build; store all but the untouched sample; carry `lastGame`; on full storage retry without it, else remove the store and return `'unstored'`; keep a game in My games only when it changed; set an unreadable list aside before writing; charge the clock on Leave and `pagehide`; re-read My games before each write.
  history: 5 of the last 300 commits changed the rules (9e027c3, 254ad25, a0dcff4, 93a3870, c19f7c5); one came with a test of the hook's own rule.
  depends on: localStorage, the clock, the playhead, `setErr`; each can be passed in.
  scenario: `removeItem(STORE)` dropped from the catch: an abandoned game returns on reload with its clock charged.
  fix: `StoredFiles.create({ storage, now, sample })` with `read`, `commit`, `commitBoard`, `keepLeft`, `updateGames`. confidence: sure
- [high] [structure] [app/stockfish.jsx:450](../../app/stockfish.jsx#L450) - `useGameAnalysis(M, files, getFiles, commit, engine, settings, tbOn)` holds the rules of a game-analysis run, and the partial-run store sits beside it (:362–404); no node test loads the file.
  rules: one run at a time; resume from stored searches; re-key when the engine fell back to one thread or a smaller hash; store after each position; another game aborts, the run's own commit doesn't; late results dropped; pace saved only with a depth limit; the hash held and given back.
  history: 8 commits, among them 0381857, cf295e4, 5c0d7c6, 2905787, 44228be, dd65ce8, c438877.
  depends on: the engine, `runAnalysis`, the tablebase client, localStorage, the clock and an interval, `sfThreading.on`; each can be passed in.
  scenario: no test of any kind covers resume, the re-key, a replaced game or an unavailable engine.
  fix: `GameRun.create({ engine, storage, tablebase, now, commit })` with `start`, `stop`, `filesChanged`, `get`, `onChange`. confidence: sure
- [high] [structure] [app/free-board.jsx:253](../../app/free-board.jsx#L253) - `useEngineOpponent`, with `askHint` (:784), holds the rules of a game against Stockfish; no node test reaches them. (Reported by 2 areas.)
  rules: the "before" search and its key; the reply search; the pause `min(movedAt + 600, startAt + think)`; the stale-board check; rating the player's move from both searches, and a drawing move against 0; `down` and Try again; `hint()` waiting for a replaced search; the hint's key.
  history: 5 commits (b583898, 5c0d7c6, c143d88, 2a47feb, c438877), mostly fixes.
  depends on: `sf.engine`, the clock, one timer, the board and `onChange`; each can be passed in, and move-eval.test.cjs already has a scripted engine of that shape.
  scenario: drop the `ucis` comparison in `same()`, or flip the sign for a Black player: every test passes.
  fix: `EngineOpponent.create({ engine, now, setTimer })` with `watch(board)`, giving `{ down, retry, hint, stop }`. confidence: sure

### Medium
**Bugs**
- [medium] [bug] [app/chess-core.js:294](../../app/chess-core.js#L294) - `splitGames` doesn't reset `depth` between games, so an unclosed `(` merges every game after the next one.
  evidence: `flush()` resets `cur`, `inMoves` and `ended` only. Run in node: 6 games with a stray `(` in game 2 give 3 entries.
  fix: `depth = 0` in `flush()`; node test with that file. confidence: sure
- [medium] [bug] [app/play-core.js:319](../../app/play-core.js#L319) - Take back removes the move's increment with no floor, so with little time left it loses the game on time.
  evidence: `c.left[mover] - parseTc(b.game.tc).inc`. Run in node at 15+10: 7 s left, Take back, −3 s, then `{ result: '0-1', reason: 'time' }`.
  note: decisions.md (2026-10-23) says the increment comes off; it doesn't cover going below zero. Decided 2026-12-25: a player's clock never stops except on the other player's turn. So the takeback is refused when taking the increment off would leave no time. confidence: sure
- [medium] [bug] [app/export.jsx:470](../../app/export.jsx#L470) - Cancel does nothing while the encoder library loads: `await webpEncoder(…)`/`await videoEncoder(…)` aren't raced, though the comment at :405 and `docs/spec/export.md` say every wait is.
  scenario: the first export on a stalled connection: Cancel changes nothing and the page stays inert until a reload.
  fix: `stop.race()` on `loadMediabunny`, `loadWebp` and `canEncodeVideo`; test with the request held. confidence: sure
- [medium] [bug] [app/export-draw.js:495](../../app/export-draw.js#L495) - `paintText` trims a text node's leading space but draws from the left of the untrimmed range, so in an exported title card the dash between the ratings sits against White's.
  evidence: `txt = txt.trim()`, then `place(range)`; the card has `{'   —   '}` as its own text node ([app/game-video-core.jsx:3813](../../app/game-video-core.jsx#L3813)).
  fix: draw the leading space; live test of that span against the browser's own picture. confidence: likely (not run)
- [medium] [bug] [app/edit-board.jsx:193](../../app/edit-board.jsx#L193) - Edit position's board and tray take any mouse button: with a piece held, a right-click places or removes one.
  evidence: neither `onDown` nor the tray's `onPointerDown` checks `e.button`; the eval graph was fixed for the same fault in #293.
  fix: return unless `e.button === 0`; live test. confidence: sure (a drag stuck after the menu: unsure)
- [medium] [bug] [app/queen.jsx:723](../../app/queen.jsx#L723) - Retry on a failed "after" position works while another Queen call runs, and starts a second one.
  evidence: `selAfterState` tests `failed` before `Q.busy || running`; `analyse` overwrites the one `ctrlRef` and `scoreAfter` resets `stopRef`.
  scenario: Retry during "Test Queen on N marked moves": two ZeroGPU calls at once, and Stop loses one of them.
  fix: test busy first, and refuse in `analyse` while a call runs. confidence: sure (read, not run)
- [medium] [bug] [app/game-video-core.jsx:572](../../app/game-video-core.jsx#L572) - `fmtClock` drops a tenth under 20 s for some clocks: `Math.floor((s % 1) * 10)` gives 6 for 9.7 and 0 for 4.1 (run).
  scenario: `[%clk 0:00:09.7]` shows 0:09.6, on the page and in exports. fix: `Math.floor(s * 10 + 1e-6)` in tenths. confidence: sure
- [medium] [bug] [app/settings-tabs.jsx:335](../../app/settings-tabs.jsx#L335) - Changing Game in PGN drops the analysis but keeps a loaded notes file, so game 1's notes land on game 2's moves (they are matched by ply only).
  fix: drop `notes` and `notesName` too (decided 2026-12-25); a viewer whose notes are for game 2 loads them after the switch. confidence: sure on the behaviour

**Rules and records**
- [medium] [tests] [app/chess-core.js:1859](../../app/chess-core.js#L1859) - SAN disambiguation has no assertion. **Broken on purpose** (file and rank swapped). Wrong names in the Moves list, and an annotated PGN other sites refuse. fix: node: step through `openings-expected.json`'s `ucis` and compare with its unused `sans`; add rank-only, full-square and pinned cases. confidence: sure
- [medium] [tests] [app/chess-core.js:1761](../../app/chess-core.js#L1761) - Standard queenside castling is almost untested. **Broken on purpose**, twice: refusing O-O-O when b1 is attacked, and jumping a piece on b1. fix: node, both sides and each rule. confidence: sure
- [medium] [tests] [app/chess-core.js:1021](../../app/chess-core.js#L1021) - `ratePgnOnly`, which marks every game that has only PGN evals, is tested for one White `??`. **Broken on purpose**: `sgn` removed (Black's good moves become blunders), and the mistake threshold moved. A move into a forced mate gets no mark (run); no decision records whether that is meant. fix: node, both colours either side of each threshold. confidence: sure
- [medium] [tests] [app/chess-core.js:1269](../../app/chess-core.js#L1269) - `timing`'s rules have no test: reading time, the hold on marked moves, Faster opening, the 5:00 cap. **Broken on purpose**, three of them. fix: node: a 200-ply game is `capped` and at most 300 s; comments of 44 and 220 characters hold 2 s and 6 s. confidence: sure

**Games and boards**
- [medium] [tests] [app/free-board.jsx:397](../../app/free-board.jsx#L397) - Three of #291's Hint fixes, a takeback while Stockfish thinks and the reply pause have no test, live included. scenario: Hint stuck on "Stockfish is looking for a move…" again. fix: node after item 6; else live: Hint, ←, End, Hint. confidence: sure
- [medium] [tests] [app/edit-board.jsx:190](../../app/edit-board.jsx#L190) - #293's editor fixes (a lost pointer ends the drag; a tray piece released on the board is placed) have no test. scenario: after one lost touch the editor ignores every finger. fix: live: `releasePointerCapture` mid-drag, then drag again. confidence: sure

**Layout and settings**
- [medium] [tests] [app/layout-core.js:203](../../app/layout-core.js#L203) - `pickColumns`' guard against switching layouts for good has no test. **Broken on purpose** (guard removed). fix: node: simulate Stage over a grid of windows and assert the count settles. confidence: sure
- [medium] [tests] [tests/layout-core.test.cjs:28](../../tests/layout-core.test.cjs#L28) - The "never overlapping" check runs nine sizes and never a docked short window, a viewport larger than the stage, or the side player bars. fix: add `dock`, `vw`/`vh`, `L.bars` and short sizes (863×286, 667×375). confidence: sure
- [medium] [tests] [app/tweaks.jsx:36](../../app/tweaks.jsx#L36) - The settings store's merge (another tab's newer settings survive), its one-time carry of old Threads and Hash, and bad stored values have no test. scenario: `{ ...keep, ...next }`: one tab silently reverts what another saved. (Reported by 2 areas.) fix: a plain `mergeStored`, node-tested. confidence: sure
- [medium] [tests] [app/shell.html:890](../../app/shell.html#L890) - Nothing ties the settings the page writes to `TWEAK_DEFAULTS`, and Reset all settings resets only its keys. The two match today. fix: node: every `setTweak('x'` in `app/` has a default (but `webpSize`), and the engine and board defaults equal their Cores'. confidence: sure
- [medium] [tests] [app/shell.html:550](../../app/shell.html#L550) - #293's safe-area insets for Settings, the dialogs and Queen's panel have no test; the rule is repeated across layouts. (Reported by 2 areas.) fix: live, android: open Settings and a dialog in full screen and compare with the inset. confidence: sure

**App**
- [medium] [tests] [app/game-app.jsx:193](../../app/game-app.jsx#L193) - No test makes a storage write fail, so #289's fix and the copy of an unreadable My games list are unguarded. fix: node with item 4. confidence: sure
- [medium] [tests] [app/game-app.jsx:260](../../app/game-app.jsx#L260) - Keeping a running game when the page closes (`pagehide`) is untested. scenario: Resume gives back or loses thinking time. fix: live: play, reload, and read the stored game's paused clock. confidence: sure
- [medium] [tests] [app/game-app.jsx:195](../../app/game-app.jsx#L195) - The sample game's own analysis surviving a reload (9e027c3) has no test. fix: with item 4. confidence: sure
- [medium] [tests] [app/game-app.jsx:905](../../app/game-app.jsx#L905) - What a batch of files becomes (`loadFiles`) is pure but untested for notes, the size limit, the refusal on a board and the analysis carried over. scenario: dropping the same PGN again loses a finished analysis. fix: a pure `next(batch, cur)`. confidence: sure
- [medium] [tests] [app/game-app.jsx:1671](../../app/game-app.jsx#L1671) - The crash screen's Clear saved data deletes every `chess-video.*` key but four named by hand, and no test checks them. scenario: a renamed My games key is wiped. (Reported by 2 areas.) fix: `keysToClear(keys)`, node-tested against the keys in `app/`. confidence: sure
- [medium] [tests] [app/share-dialog.jsx:55](../../app/share-dialog.jsx#L55) - `useExportSettings`' choices (format fallback, widths, clip and file name, the non-commercial note) are partly untested; the note, which the 2026-11-04 decision requires, not at all. fix: node after item 7. confidence: sure

**Engines and analysis**
- [medium] [tests] [app/stockfish.jsx:379](../../app/stockfish.jsx#L379) - Stop then Resume has no test at page level, nor has #291's threads-off resume. scenario: a changed key gives `[]` and Start overwrites up to an hour of searches. fix: node with item 5, plus one live Stop, reload, Resume. confidence: sure
- [medium] [tests] [tests/analysis-core.test.cjs:711](../../tests/analysis-core.test.cjs#L711) - `keyAtOneThread` is tested against a copy of `sfPartialKey`, which already differs (no `START_FEN` check). fix: move the function beside it and call it. confidence: sure
- [medium] [tests] [tests/analysis-core.test.cjs:208](../../tests/analysis-core.test.cjs#L208) - The fake engine's `cancel()` gives `null`; the real one gives its last score. **Broken on purpose**: storing a stopped search as finished passes. fix: a fake that answers `{ cp, depth: 6 }`, and assert `onSearched` wasn't called. confidence: sure

**Online services**
- [medium] [tests] [app/queen.jsx:86](../../app/queen.jsx#L86) - `directCall`'s positional body and its 401/403/404/422/429 sorting have no test. scenario: `fen` and `moves` swapped: a wrong answer cached under the right key. fix: node, in queen.test.cjs. confidence: sure
- [medium] [tests] [tests/queen.test.cjs:147](../../tests/queen.test.cjs#L147) - The Stop-during-the-stream test aborts and throws by itself, so it passes when Stop no longer reaches the request. fix: a fetch that rejects only on `opts.signal`. confidence: sure
- [medium] [tests] [app/tablebase.jsx:15](../../app/tablebase.jsx#L15) - Of the Lichess retry's three triggers only `online` is tested, and never for the explorer. fix: node with a fake clock once the rules are out of the hook. confidence: sure
- [medium] [tests] [app/lichess-core.js:295](../../app/lichess-core.js#L295) - The client's 10 s timeout and the abort of a request already sent have no test; both free the one-at-a-time queue. fix: node, with `fakeFetch`'s `wait`. confidence: sure

**Replay**
- [medium] [tests] [app/game-video-core.jsx:4389](../../app/game-video-core.jsx#L4389) - Nothing checks that a live search shallower than the analysis stays out of the annotated PGN; the only test fakes depth 60. fix: node on a small store out of `useGoDeeper`. confidence: sure
- [medium] [tests] [app/game-video-core.jsx:4098](../../app/game-video-core.jsx#L4098) - A piece dropped off the playing board, and the square an off-centre grab lands on, are untested. scenario: `clamp` back to `true` plays a move at the edge. fix: node on `dropSquare`/`grabOffset`; one live drag past the edge. confidence: sure
- [medium] [tests] [app/game-video-core.jsx:2481](../../app/game-video-core.jsx#L2481) - `clockOf`, the replay's player clocks, is pure and untested. fix: into ChessCore; node with an increment, a missing `[%clk]` and Black to move first. confidence: sure
- [medium] [tests] [app/game-video-core.jsx:3589](../../app/game-video-core.jsx#L3589) - The eval graph has no input test, not even for #293's right-click fix. fix: live: click, right-click, drag. confidence: sure
- [medium] [tests] [app/game-video-core.jsx:670](../../app/game-video-core.jsx#L670) - `evalNow`, `quickMove` and `EvalBar`'s choice of source are pure and untested, with #293's side-of-the-number fix. fix: into ChessCore, node. confidence: sure
- [medium] [tests] [app/game-video-core.jsx:971](../../app/game-video-core.jsx#L971) - #293's "a jump cancels a glide", and a dropped piece not gliding again on a line board (:1799), have no test. fix: a pure glide plan beside `movedPieces`, or live through `getAnimations`. confidence: sure
- [medium] [tests] [app/game-video-core.jsx:222](../../app/game-video-core.jsx#L222) - The pinned board's end geometry is written twice (transform steps and `calc()`) and never compared with the strip it lands on. They agree today by hand. fix: node, once in LayoutCore. confidence: sure
- [medium] [tests] [app/game-video-core.jsx:4522](../../app/game-video-core.jsx#L4522) - Reduced motion has no test anywhere, nor has the rule that an export ignores it. fix: one live test with `reducedMotion: 'reduce'`. confidence: sure

**Export and sound**
- [medium] [bug] [app/export.jsx:313](../../app/export.jsx#L313) - Found with item 3 (2026-12-26): in Firefox a variable-rate MP4 gives frames each other's lengths. Its H.264 encoder reorders frames (B-frames), and the durations don't follow them.
  evidence: ffprobe, the same clip: Chromium's last picture is held 0.5 s and the file lasts 9.375 s; Firefox's is held 0.125 s and it lasts 9.25 s.
  scenario: the video ends before the last picture's hold is over; the more it holds there, the more is lost. The pictures start at the right times, and constant frame rate (the default) is right. The live test allows Firefox 0.5 s until this is fixed.
  fix: not tried: H.264 without reordering for variable rate (`latencyMode: 'realtime'`), or durations worked out from the timestamps. confidence: sure on the file, likely on the cause
- [medium] [tests] [app/export.jsx:304](../../app/export.jsx#L304) - A held frame's time is never checked: WebP durations and the variable-rate MP4's length can be wrong with every test green ([tests/live/site.test.cjs:8661](../../tests/live/site.test.cjs#L8661) asserts `Math.abs(…) > 0`). (Reported by 2 areas.) fix: live: durations add up to N/fps, and both MP4s are as long. confidence: sure
- [medium] [tests] [tests/live/site.test.cjs:8643](../../tests/live/site.test.cjs#L8643) - The MP4 test checks sound only `if (sound)`, so a silent MP4 passes. fix: require the track in Chromium. confidence: sure
- [medium] [tests] [app/export.jsx:518](../../app/export.jsx#L518) - The Export failed box (its reason, Esc, keys, a second try) is never reached by a test; three commits changed it. fix: live: make one draw throw. confidence: sure
- [medium] [tests] [app/export-draw.js:193](../../app/export-draw.js#L193) - Title card, end card, player bars, Game info, Commentary and Analysis are never compared with the page, and `paint()` ignores some styles in silence (`::before`, `text-decoration`, `font-variant-numeric`, `object-fit`). fix: one live comparison at three times; `no()` on the cheap ones. confidence: sure
- [medium] [tests] [app/sfx.jsx:7](../../app/sfx.jsx#L7) - `useMoveSounds`' rules (silent on a new game, muted, a line's sounds) have no test, live included. fix: a pure `Sfx.next(prev, now)`. confidence: sure

**Vision and music**
- [medium] [tests] [app/music.js:195](../../app/music.js#L195) - Only mute then unmute is tested. **Broken on purpose**: Next while muted plays aloud. fix: node: Next, focus and turning on while muted. confidence: sure
- [medium] [tests] [app/music.js:99](../../app/music.js#L99) - #301's guard against a stale `error` event has no test. **Broken on purpose** (guard removed). fix: node: the late event after a retry. confidence: sure
- [medium] [tests] [app/music.js:397](../../app/music.js#L397) - What plays after the playing track is unticked is untested. **Broken on purpose** (always the first). fix: node. confidence: sure
- [medium] [tests] [app/music-library.js:96](../../app/music-library.js#L96) - MusicLibrary has no node test, and the live one covers only successes: ids never reused, a mixed add, full storage. fix: node with a small IndexedDB stand-in. confidence: sure
- [medium] [tests] [app/vision.jsx:197](../../app/vision.jsx#L197) - Cancel during a read is untested, in the dialog and in [app/vision.js:85](../../app/vision.js#L85). fix: node: `stop()` before the kept copy opens; live: one Cancel during Reading…. confidence: sure

**Build and offline**
- [medium] [tests] [build.cjs:193](../../build.cjs#L193) - A host missing from `API_HOSTS` fails no test: the live tests replace `fetch`, and the two real ones skip themselves when nothing answers. fix: node: each client's origin is in `connect-src`. confidence: sure
- [medium] [tests] [app/sw.js:172](../../app/sw.js#L172) - The 6 s fallback to the kept page is untested; an offline page visit only live. fix: node, `PAGE_TIMEOUT_MS` at 0 with a fetch that never settles. confidence: sure
- [medium] [tests] [tests/sw.test.cjs:42](../../tests/sw.test.cjs#L42) - The fake `addAll` can't fail, so "a missing local file fails the install" and the CDN retries are untested. fix: record the list and reject on demand. confidence: sure
- [medium] [tests] [render.yaml:18](../../render.yaml#L18) - Nothing checks `buildFilter` against what `build.cjs` reads; `vision/**` was missing once. Complete today. fix: node. confidence: sure

**Live suite and CI**
- [medium] [tests] [tests/live/site.test.cjs:4015](../../tests/live/site.test.cjs#L4015) - "Edit position survives … an analysis finishing" waits 8 s and never checks that the analysis finished. fix: wait for it in the stored files. confidence: sure
- [medium] [tests] [tests/live/site.test.cjs:425](../../tests/live/site.test.cjs#L425) - The shared page's errors are asserted at 464, 518 and 904 only; 13 later subtests, Queen's among them, drop theirs. fix: assert in `t.afterEach`. confidence: sure
- [medium] [tests] [tests/live/site.test.cjs:532](../../tests/live/site.test.cjs#L532) - Fourteen subtests share one page and inherit each other's state (theme, a 640 px window), so one failure spreads. fix: a `fresh()` helper. confidence: sure
- [medium] [tests] [tests/live/site.test.cjs:3488](../../tests/live/site.test.cjs#L3488) - On phones "Stockfish can't run here" counts as a verdict (also :2083). fix: a shared `rated(p)` that refuses it. confidence: sure
- [medium] [tests] [tests/live/site.test.cjs:6587](../../tests/live/site.test.cjs#L6587) - The Threads check also holds for `[1]` and `[]`, so a run that ignores its setting passes. fix: require `[2, 1]` where threads run. confidence: sure
- [medium] [tests] [tests/live/site.test.cjs:5942](../../tests/live/site.test.cjs#L5942) - Two subtests (also :6233) ask the real Lichess cloud and skip when it refuses, with the "no wrong eval on switching off" check inside. fix: fake the endpoint as three others do. confidence: sure
- [medium] [tests] [tests/live/ios.test.cjs:585](../../tests/live/ios.test.cjs#L585) - "so the export writes an MP4" asks the browser about H.264 and never exports (also [tests/live/safari.test.cjs:635](../../tests/live/safari.test.cjs#L635)). fix: export one move in Safari, or rename. confidence: sure
- [medium] [tests] [tests/live/android.test.cjs:88](../../tests/live/android.test.cjs#L88) - No job with a real address bar swipes the page, so the strip under the Transport bar (#269) could return. fix: a swipe on Android, then the bar's bottom edge. confidence: likely

### Low
Unchecked against the code unless noted; each is from its area agent's full read.

**Rules, games and boards**
- [low] [bug] [app/chess-core.js:531](../../app/chess-core.js#L531) - `fmtDate` shows "0 undefined 2026" for `2026.00.00` (run); it has no test.
- [low] [tests] [app/chess-core.js:1186](../../app/chess-core.js#L1186) - `cpFill` and the clock guessed without a TimeControl have no assertion. **Broken on purpose** (`cpFill` lost).
- [low] [tests] [app/chess-core.js:1641](../../app/chess-core.js#L1641) - `withSearches` with several lines is untested.
- [low] [tests] [tests/chess-core.test.cjs:624](../../tests/chess-core.test.cjs#L624) - Always true: `window.EditCore` is never loaded there.
- [low] [tests] [app/play-core.js:310](../../app/play-core.js#L310) - A takeback after the flag fell is untested. **Broken on purpose**, both checks.
- [low] [tests] [app/play-core.js:131](../../app/play-core.js#L131) - `lockedDead`'s last two refusals are never reached; compare it with chasolver over a table.
- [low] [tests] [app/free-board.jsx:573](../../app/free-board.jsx#L573) - Play again after a game against Stockfish, or from a position, is never pressed.
- [low] [tests] [app/play-core.js:679](../../app/play-core.js#L679) - No reload test of a Stockfish game from a position, or of a fifty-move claim.

**Layout, settings and dialogs**
- [low] [tests] [app/layout-core.js:186](../../app/layout-core.js#L186) - The "over 30% empty" rule decides only in rare windows coming back from one column (36 of 253,344 swept, e.g. 780×595) and has no test. **Broken on purpose**. The example in its comment, 772×965, no longer meets it by hand. (An agent called the rule dead; the sweep says it isn't.)
- [low] [tests] [app/layout-core.js:88](../../app/layout-core.js#L88) - The very short sideways phone (863×286) is never drawn in a live test.
- [low] [tests] [app/layout-core.js:513](../../app/layout-core.js#L513) - `exportScale`/`exportPx` have no node test; the live one repeats their arithmetic. (Reported by 2 areas.)
- [low] [tests] [app/drag-scroll.js:80](../../app/drag-scroll.js#L80) - Refused presses, reduced motion and a cancelled drag are untested.
- [low] [tests] [app/theme.js:10](../../app/theme.js#L10) - The recorded contrast ratios are checked by nothing.
- [low] [tests] [app/tweaks.jsx:150](../../app/tweaks.jsx#L150) - #293's ⓘ tooltip fix has no test.
- [low] [bug] [app/shell.html:292](../../app/shell.html#L292) - The Menu's height limits ignore the safe-area insets. Unsure.
- [low] [tests] [app/settings-tabs.jsx:15](../../app/settings-tabs.jsx#L15) - The keys the two engine Reset buttons clear are kept by hand, apart from `engineSettings` (also :181).
- [low] [tests] [app/dialogs.jsx:643](../../app/dialogs.jsx#L643) - The Keyboard shortcuts list matches the handlers by a comment alone. They match today.
- [low] [text] [app/settings-tabs.jsx:237](../../app/settings-tabs.jsx#L237) - "a stopped analysis resumes with its original settings": changing any setting drops the resume.

**App and engines**
- [low] [debt] [app/engine.jsx:841](../../app/engine.jsx#L841) - `deriveCues` copies `ChessCore.cues`; the tests check only the copy the stage doesn't use.
- [low] [tests] [app/engine.jsx:351](../../app/engine.jsx#L351) - The end of playback and the first Play from 0:00 are untested; two of the three end modes are dead code.
- [low] [tests] [app/game-app.jsx:704](../../app/game-app.jsx#L704) - `startGame`'s choice of the Chess960 label is untested for This position.
- [low] [tests] [app/game-app.jsx:1067](../../app/game-app.jsx#L1067) - #293's fix for the blinking book name has no test.
- [low] [tests] [app/game-app.jsx:671](../../app/game-app.jsx#L671) - #292's "nothing was copied" note has no test. (Reported by 2 areas.)
- [low] [bug] [app/stockfish.jsx:379](../../app/stockfish.jsx#L379) - A run that fell back to fewer threads or a smaller hash isn't found after a reload, and Start overwrites it.
- [low] [tests] [tests/sf-engine.test.cjs:780](../../tests/sf-engine.test.cjs#L780) - The hang tests race 20–30 ms real timers in Render's deploy build.
- [low] [tests] [app/stockfish.jsx:902](../../app/stockfish.jsx#L902) - `lineArrows`, `fmtSf`, `fmtEta` and the pace store are pure and untested.
- [low] [tests] [tests/move-eval.test.cjs:532](../../tests/move-eval.test.cjs#L532) - The title says auto runs are bounded; the test makes none.

**Online services**
- [low] [bug] [app/tablebase.jsx:36](../../app/tablebase.jsx#L36) - A failed lookup sticks on "Looking up…" when the next position differs only in its move number (`tbKey` against `st.fen === fen`). Checked by reading.
- [low] [tests] [app/queen.jsx:234](../../app/queen.jsx#L234) - Full storage while saving Queen's answers is untested.
- [low] [tests] [app/explorer.jsx:101](../../app/explorer.jsx#L101) - A cancelled sign-in and a refused token are never shown in a test.
- [low] [docs] [docs/spec/replay.md:26](../../docs/spec/replay.md#L26) - Says a stream cut short is tried once more; since #290 it isn't. Checked.

**Replay**
- [low] [bug] [app/game-video-core.jsx:4384](../../app/game-video-core.jsx#L4384) - A pressed Go deeper can stay out of the annotated PGN: the effect depends on `[r]` only, and a cloud answer is the same object at every level. Likely.
- [low] [tests] [app/game-video-core.jsx:4237](../../app/game-video-core.jsx#L4237) - #293's shown line dropped in the same render has no test.
- [low] [tests] [app/game-video-core.jsx:4133](../../app/game-video-core.jsx#L4133) - Promotion by keyboard is untested.
- [low] [tests] [app/game-video-core.jsx:1302](../../app/game-video-core.jsx#L1302) - `posKey` and `nextLinesOf` are pure and untested; `rooks` in the key was a fix.
- [low] [tests] [app/game-video-core.jsx:617](../../app/game-video-core.jsx#L617) - `coordInk`'s high-contrast choice is untested.
- [low] [tests] [app/game-video-core.jsx:3099](../../app/game-video-core.jsx#L3099) - Commentary's typewriter split and Queen's line parsing are pure and untested.

**Export, vision and music**
- [low] [bug] [app/export.jsx:498](../../app/export.jsx#L498) - A Cancel during the last frame still saves the file. Checked by reading.
- [low] [tests] [app/export.jsx:156](../../app/export.jsx#L156) - `opusPacketSeconds`, which times every WebM's sound, has no direct test.
- [low] [tests] [app/export-draw.js:729](../../app/export-draw.js#L729) - #292's unreadable corner radius fix has no test.
- [low] [tests] [app/kept-files.js:46](../../app/kept-files.js#L46) - Cancel while bytes arrive is untested.
- [low] [bug] [app/vision.jsx:270](../../app/vision.jsx#L270) - A picture still decoding when Read board is pressed closes the bitmap being read. Likely.
- [low] [tests] [app/music.js:201](../../app/music.js#L201) - A `resume()` that never settles is untested.
- [low] [tests] [tests/music-loudness.test.cjs:11](../../tests/music-loudness.test.cjs#L11) - Skips itself without ffmpeg, which the workflow doesn't install.

**Build, CI and live suite**
- [low] [tests] [app/sw.js:245](../../app/sw.js#L245) - The guard that keeps a HEAD answer out of the cache is untested.
- [low] [tests] [tests/sw.test.cjs:372](../../tests/sw.test.cjs#L372) - Two integrity tests compare `sw.js` with itself, not with the page's attributes.
- [low] [tests] [tests/build.test.cjs:28](../../tests/build.test.cjs#L28) - Its list of `app/` units, the live test files each job runs and the lint versions are kept by hand.
- [low] [tests] [tests/build.test.cjs:277](../../tests/build.test.cjs#L277) - Rewrites a tracked file under `vendor/pieces/`; a killed run leaves it changed.
- [low] [ci] [.github/workflows/test.yml:11](../../.github/workflows/test.yml#L11) - `media/**` in `paths-ignore` also skips lint for `media/record-demo.cjs`.
- [low] [tests] [tests/live/ios.test.cjs:296](../../tests/live/ios.test.cjs#L296) - Falls back to mouse input and still passes when touch doesn't arrive.
- [low] [tests] [tests/live/site.test.cjs:5856](../../tests/live/site.test.cjs#L5856) - `/Tablebase/` never matches the uppercase title.
- [low] [tests] [tests/live/site.test.cjs:1977](../../tests/live/site.test.cjs#L1977) - "a flipped board fits the width" checks neither.
- [low] [tests] [tests/live/site.test.cjs:2064](../../tests/live/site.test.cjs#L2064) - Two flipped-board checks vanish when the bars or arrows are missing (also :2197).
- [low] [tests] [tests/live/site.test.cjs:499](../../tests/live/site.test.cjs#L499) - `document.fonts.check` can be true for a font the page never declared.
- [low] [tests] [tests/live/site.test.cjs:9661](../../tests/live/site.test.cjs#L9661) - The pinch test never checks that a pinch happened.
- [low] [debt] [tests/live/site.test.cjs:8725](../../tests/live/site.test.cjs#L8725) - `skip` from export.jsx is still copied five times. The copies have not drifted.
- [low] [debt] [tests/live/site.test.cjs:6930](../../tests/live/site.test.cjs#L6930) - The `panel(title)` helper is pasted five times and gives `''` for a missing panel; the drag and verdict helpers are pasted too.

### Structure candidates set aside
Real, but past the three this audit keeps. Their test gaps are above. `useBoardInput` (6 rule changes, but good live coverage), `BoardGroup`'s settle rules (5; each past bug has a live test; reported by 2 areas), `useGoDeeper` (5; decisions.md leaves it for later), `useEditInput` (4), the export run in `useVideoExport` (4), Queen's calls and test run (3), the explorer's and tablebase's shared asking rules (2), `useEngine` (2; after `GameRun`), `useExportSettings` (2), `useMoveSounds` (2), piece glides (3), `useEditorFlow`, `useMusic`, `VisionDialog`, the Play dialog's start rules, `useDead`.

## Coverage
| Area | Files | Read in full | Not covered |
|---|---|---|---|
| Rules and records | chess-core, import-core, games-core, openings-core, openings-data, game-data, sample-game | all but sample-game | its one long move line (data) |
| Games and the free board | play-core, board-core, edit-core, dead-core, dead-worker, dead.jsx, free-board | all | - |
| Board setup, layout, shell | edit-board, layout-core, shell.html, tweaks, drag-scroll, theme | all | - |
| Engines and analysis | stockfish, sf-engine, sf-full, move-eval, analysis-core | all | - |
| Online services | queen, queen-core, lichess-core, explorer, tablebase, pkce | all | - |
| Replay, first half | game-video-core 1–2480 | all | - |
| Replay, second half | game-video-core 2481–4873 | all | - |
| App and stage | game-app, engine | all | - |
| Dialogs and settings | dialogs, dock, settings-tabs, share-dialog, board-themes, piece-sets | all | - |
| Export and sound effects | export, export-draw, webp-core, draw-core, kept-files, kept-download, sfx-core, sfx.jsx | all | - |
| Vision and music | vision-core, vision-grid, vision-worker, vision.js, vision.jsx, music-core, music-library, music.js, music.jsx, loudness-core | all | - |
| Build, offline, CI, phone suites | build, build-js, eslint.config, render-headers, render.yaml, sw.js, test.yml, the dotfiles, tools/, serve, load, node-worker, build/sw/ci-patterns/pins tests, board, android, ios, safari | all | Cargo.lock |
| Live suite, first half | site.test.cjs 1–5000 | all | - |
| Live suite, second half | site.test.cjs 5001–10071 | all | - |

Node tests read only in part: lichess-core, queen-core and tablebase-analysis (by the online area).

## Not checked
- Nothing was run in a browser: the live-suite findings and the view bugs are read from the code. Run in node: `splitGames`, the takeback, `fmtDate`, `fmtClock`'s arithmetic, the mark on a move into mate, the column sweep, and the 17 rules broken on purpose.
- Most highs and mediums were checked against the cited code, or by a grep for the missing test; the lows mostly weren't. These mediums rest partly or wholly on the agent's evidence: the Android address-bar swipe, the safe-area insets, the pinned board's end geometry, the export styles and layers never compared, the layout grid's missing sizes, the settings against `TWEAK_DEFAULTS`, the Lichess client's untested timeout and abort, and MusicLibrary's missing tests. So do the counts of rule changes under Structure: the commits exist, but not every diff was read.
- How often CI skips the two real-cloud tests, what Lichess's tablebase answers with castling rights, whether the CI images carry ffmpeg, and whether the ruleset's required checks match the job names: all need the network.
- `docs/`, `.claude/skills/` and the pinned third-party files were out of scope.
