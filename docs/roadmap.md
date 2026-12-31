# Roadmap

[Spec](spec.md) › planned features.

Planned, roughly in this order; each item gets its own PR(s) on a branch. Items marked *needs design* have open questions to settle with the user before a plan.

## Square layouts and breakpoints (*needs design*)

Built so far (2026-10-28): a square-ish two-column layout (at least 0.77 times as tall as wide, up to 1.25: Analysis the full width under the board, the eval graph under it where there's room, Moves 40% of the sidebar; see [Responsive layout](spec/layout.md)), and a foldable tier (a viewport 0.8–1.2 times as tall as wide, spaced as a tablet). Device tiers (`LayoutCore.tierOf`): phone under 600 px wide or 500 px high, tablet and foldable 600–1180, desktop from 1181 (since 2026-10-31; `shell.html`'s @media alike). Open: whether a square screen wants more than that (the panels in a band beside the board, sized for both, rather than the sidebar's shares); whether these breakpoints and the stacking rules hold up on real devices (iPhone Duo's viewports per WebKit: 382–951 wide, 368–902 high); whether a half-folded screen (`device-posture: folded`, viewport segments, in preview in Safari 27.1) puts the board and the panels on separate halves. Asked for 2026-10-27.

## Typed commentary (*needs design*)

The user types their own comment on a move. Open: where (replay, free board, a game from My games, all); how it sits with PGN comments, the notes file and Queen in the Commentary box (each now a Settings toggle) and in the video; whether Save PGN writes it as `{ }`; where it is kept (with the loaded game, with a My games entry, which ties in with replayed games losing their analysis and commentary today).

## Maia3 (*needs design*)

Maia predicts human moves at a chosen rating, unlike Stockfish's best move. Open: what for (an opponent in Play vs Maia, "what a human would play" beside Stockfish, or both); whether it runs in the browser (weights, runtime, size, licence) or would need a server; which ratings.

## Online play: what comes after (*needs design*)

[Online play](spec/online-play.md) is built for games played in one sitting. Not in it: correspondence games (rooms kept for weeks, no disconnect rule, and a way to hear it is your move), chat, spectators and ratings.

## Chess variants (*needs design*)

Open, replay and play variants by their own rules; until then they are refused (decided 2026-12-27; Chess960 is [built](spec/chess960.md)). Suggested order: King of the Hill and Three-check (standard moves with new endings, and a check counter), Racing Kings (no checks allowed, its own finish), then Atomic, Antichess and Horde (their own captures, compulsory captures, a side without a king), and Crazyhouse last (pieces in hand and drops, in the board, the notation and the video). What it takes:

- The rules in `ChessCore` and `PlayCore` (legal moves, captures, check, endings, dead positions) by variant, with the variant carried by the game through storage, My games, Share, Save PGN and the export.
- A variant choice in the Play dialogs and Edit position, each with its own setup limits.
- An engine: the bundled Stockfish plays only standard chess and Chess960. Fairy-Stockfish (GPL v3) has a browser build; its results would be keyed apart from Stockfish's (`AnalysisCore.ENGINE_NAMES`).
- The tablebase, explorer, opening names, dead-position prover and Ask Queen off, unless they know the variant.

Open: which variants are wanted; whether the first ones ship without an engine; the engine's size and whether it downloads on a click, as Full Stockfish; whether Lichess's cloud evaluation, tablebase and explorer answer for them.

## App walk-through (*needs design*)

A short guided tour for a first visit: steps that point at the dock, the transport bar, Analyse, Menu and Settings, each with a sentence and Next/Skip, on desktop and phone layouts. Open: shown once by itself (a flag in localStorage) or only from a menu item ("Take the tour"); whether it uses a demo game (e.g. `media/demo-game.pgn`) so there is something to point at; how it keeps up with the layout (steps keyed to elements, not coordinates); whether separate short tours cover the free board, Edit position and games.
