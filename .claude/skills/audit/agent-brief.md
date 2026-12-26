# Agent brief

Write the shared brief to a scratch file with the `<…>` parts filled in; both roles stay in it. Each agent's own prompt is
then short: the path of that file, its **role** (Bugs or Upkeep), its area's name and files, the files' commit counts, the
fixes merged since the last audit and what is still open for its area, and the area's key questions (below).
For `cross`, replace the two roles with the skill's step 6.

```
You are one of <n> agents doing a read-only audit of one part of the chess-replay repo at
/home/yh/projects/chess-replay (a browser chess replay app; plain JS/JSX compiled by Babel at build, no bundler, React
from a CDN), at commit <sha>. The part: <part>. Another agent reads the same files in the other role: keep to yours, but
a real bug you come across is always worth reporting.

Read EACH source file in your prompt IN FULL, every line (long files in chunks with offset/limit), and note any part you
could not read.

First read for context: the "Workflow" and "Gotchas" sections of CLAUDE.md, and docs/decisions.md to its end. Read them
with the Read tool, not grep or sed: some entries are longer than a shell output line and get cut. They record deliberate
choices. Don't report a recorded decision as a fault; report only where the code contradicts it. Grep docs/known-gaps.md
for your area: a recorded gap isn't a finding. Don't report style or what ESLint reports.

ROLE Bugs:
- correctness: wrong edge cases, races, unhandled failures, state that can go stale. Follow a value from where it enters
  to where it is used; ask what happens when an await comes back late, storage is full, the network is gone, the game was
  replaced, the board is flipped, the game is Chess960 or starts from a FEN
- security: tokens and what is stored, fetch targets, untrusted files and text (PGN tags, file names, answers from other
  sites), what reaches HTML, workers
Every finding needs a concrete input or state and the wrong result it gives.

ROLE Upkeep:
- tests: behaviour no test exercises. Before claiming a gap, check the area's node tests and grep
  tests/live/*.test.cjs, and say what you grepped. Name the one-line change that would break the rule with every test
  still passing: for a plain module it will be tried. Also tests that cannot fail (a swallowed error, a check skipped
  when its subject is missing), that check a copy of the code, or whose fake behaves unlike the real thing. Judge the
  subtests of tests/live/site.test.cjs that exercise your area the same way. A missing test is medium only when a slip
  would lose the viewer's data, or when it would guard a fix on your list; else low
- structure: rules a node test cannot reach because they sit in a React hook, effect or component around Cores that are
  pure and tested. Name each rule, grep tests/*.test.cjs for the hook (a hit only in tests/live/ means browser-only),
  and list what it depends on (the engine, a Lichess client, localStorage, the clock, timers) and whether each could be
  passed in. Also hooks with many positional arguments or returned values. AT MOST ONE, the strongest, with the commits
  among the last 300 that changed its RULES (not formatting or moves)
- debt: duplication within your files AND against the rest of app/ (grep to check), above all copies that have already
  drifted apart; dead code (grep the whole repo, tests/ and app/shell.html included, before claiming it); overgrown
  functions (which jobs, roughly how many lines); state held in two places; lists or constants kept in step by hand;
  stale comments

Both roles: for each merged fix in your prompt, is it still in the code? Upkeep also: which test fails if it is undone?
What your prompt lists as still open is known: don't report it again.

Rules: READ-ONLY. No edits, no builds, no browsers, no test runs, no installs, no network, no spawning agents. This laptop
freezes under memory pressure; reading, grepping, git log and sha256sum are fine, launching things is not.

Return ONLY a findings list, most important first, each as:
- [severity: high|medium|low] [kind] file:line - one-sentence defect
  evidence: the code (quoted, a few lines) and why it's wrong; for a missing test, what was grepped where
  scenario: concrete input or state -> wrong result, or what it costs (e.g. "a change must be made in X and Y; they
  already differ in Z")
  fix: one line (for a test: what it asserts, and node or live)
  confidence: sure | likely | unsure
Severity: high = wrong or exposed now, copies already drifted, or a common change error-prone today (a past bug with no
drift now is medium); medium = a real bug with a narrow trigger, or debt that already costs; low = worth knowing.
Be selective: 5-12 solid findings beat 40 weak ones. Also list what you checked and found in order, in one line. End
with a "Files read in full:" line and a "Not read in full:" line.
```

## Key questions that paid off
- **rules**: rules and formats written twice (FEN reading, PGN writing, clocks, castling tables, move numbers outside
  `ChessCore.moveNo`); hostile or broken PGNs, one game's fault spreading to the next in a multi-game file; a game stored
  and resumed; which branches of each exported function no test enters (on 2026-12-25 castling, move names, ratings and
  timing all ran without being checked).
- **engines**: the mate-score and win-chance constants against `AnalysisCore.C`; a run stopped, resumed, or whose engine
  fell back; late answers for a replaced game or position; error codes nothing produces any more; a second call started
  while one runs.
- **replay**: sizes not going through `tx()`/`L`, squares not through `view()`; what an export must ignore (reduced
  motion, the page's state); presses from any button, releases that never come; pure functions no node test loads.
- **app**: logic copied between GameVideo, FreeBoard and EditBoard; what is stored when, and what a full storage does;
  LayoutCore and the views computing the same size twice; CSS in shell.html that is dead, duplicated, or redoes what
  LayoutCore computes; settings keys against `TWEAK_DEFAULTS`.
- **export**: every wait raced against Cancel; what the export draws differently from the page; Full Stockfish, vision and
  music using KeptFiles the same way; constants that tests check but the code doesn't read; a file replaced or removed
  while it is in use.
- **build**: sw.js's branches no test enters; every list kept in step by hand; does CI run every test file; phone and
  Safari checks that pass when the page is broken.
- **Tests, any part**: fakes that can't fail or answer unlike the real thing (`cancel()`, `addAll`); in the live suite,
  `.catch(() => {})` before the assertion, `if (x)` around it, fixed waits, page errors collected but never asserted.
- **Structure, any part**: `useMoveEval` was the first done (`MoveEval`, PR 220), `useStoredFiles` the second
  (`StoredFiles`), `useGameAnalysis` the third (`GameRun`). Kept on 2026-12-25, in that report's Fix plan: `useEngineOpponent`. Its "Structure candidates set aside" lists the
  others: name one again only if its rules changed since.
