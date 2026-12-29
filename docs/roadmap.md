# Roadmap

[Spec](spec.md) › planned features.

Planned, roughly in this order; each item gets its own PR(s) on a branch. Items marked *needs design* have open questions to settle with the user before a plan.

## Square layouts and breakpoints (*needs design*)

Built so far (2026-10-28): a square-ish two-column layout (at least 0.77 times as tall as wide, up to 1.25: Analysis the full width under the board, the eval graph under it where there's room, Moves 40% of the sidebar; see [Responsive layout](spec/layout.md)), and a foldable tier (a viewport 0.8–1.2 times as tall as wide, spaced as a tablet). Device tiers (`LayoutCore.tierOf`): phone under 600 px wide or 500 px high, tablet and foldable 600–1180, desktop from 1181 (since 2026-10-31; `shell.html`'s @media alike). Open: whether a square screen wants more than that (the panels in a band beside the board, sized for both, rather than the sidebar's shares); whether these breakpoints and the stacking rules hold up on real devices (iPhone Duo's viewports per WebKit: 382–951 wide, 368–902 high); whether a half-folded screen (`device-posture: folded`, viewport segments, in preview in Safari 27.1) puts the board and the panels on separate halves. Asked for 2026-10-27.

## Player names (*designed 2026-12-30, not built*)

Names for the players of a game, so the bars, My games and a saved PGN say who played. Built before [Online play](#online-play-approach-picked-design-to-be-approved), which sends "Your name" on joining.

- **Asked in the Play dialogs, always optional.** Play vs human: White and Black, with a Swap button that exchanges them. Play vs computer: Your name (the computer stays "Stockfish 19").
- **Empty** shows what shows today: "White" and "Black", or "You".
- **Remembered** in this browser only and filled in next time: White's and Black's last names, and Your name apart from them. Online play uses the same Your name.
- **Shown** in the player bars, My games' rows ("Anna – Ben", "Anna – Stockfish 19") and the PGN's `White` and `Black`, so a finished game reopened from My games has them in the replay and the video.
- **Not shown** in messages about the rules, which keep the colours ("White resigned", "Black offers a draw").
- **Play again** keeps the names on the same sides.
- **Limits**: 40 characters, any script; the bars shorten what doesn't fit.
- Games kept before this stay as they are. A game stores its names with it (`board.game`), read back as untrusted input.
- **Not in it**: changing a name once the game has started (start again, or edit the saved PGN).

Approaches: the dialogs (picked by the user); typing into the player bar (allows a rename in the middle of a game, but puts a text field by the board, where keys step the moves); a name in Settings (suits Your name, not two people at one screen).

## Typed commentary (*needs design*)

The user types their own comment on a move. Open: where (replay, free board, a game from My games, all); how it sits with PGN comments, the notes file and Queen in the Commentary box (each now a Settings toggle) and in the video; whether Save PGN writes it as `{ }`; where it is kept (with the loaded game, with a My games entry, which ties in with replayed games losing their analysis and commentary today).

## Maia3 (*needs design*)

Maia predicts human moves at a chosen rating, unlike Stockfish's best move. Open: what for (an opponent in Play vs Maia, "what a human would play" beside Stockfish, or both); whether it runs in the browser (weights, runtime, size, licence) or would need a server; which ratings.

## Online play (*approach picked, design to be approved*)

Play vs human between two devices, for people who know each other: one player makes a game and sends a link, the other opens it and joins. Built after [Player names](#player-names-designed-2026-12-30-not-built), which it uses. Single-sitting games first. Discussed with the user 2026-12-29 and 30; points marked † are proposals the user has seen and not objected to, not decisions.

**Approach (decided): a scorekeeper server.** A small room server, on Cloudflare Durable Objects †, that knows no chess: it gives out the two seats, then numbers, timestamps, stores and passes on each message (move, offer, answer, claim, resignation, a player's connection lost or back). Both browsers run the same list through `PlayCore`, with the server's timestamps as `now`, so they agree on the board, the clocks and the result; a reload replays the list. Each side ignores an illegal or out-of-date message. Weighed against it: a referee server running `PlayCore` itself (one authority, but the rules deployed in two places in step), and PeerJS with no server of ours (fails on some networks, shows players each other's IP addresses, and one player's browser keeps the clock). boardgame.io and PurrNet Cheetah were looked at too: neither has the clocks, takebacks or offers.

- **Start** †: Play online asks for the time control, the side (White, Black, Random) and the start position, as the Play dialogs do. The link is `#join=CODE` (the fragment never reaches Render); whoever has it can take the empty seat, later visitors hear the game is full. An unused invite expires after an hour. Clocks start with White's first move.
- **Moves** †: shown at once, counted when the server stamps them; unsent ones are marked while the player's clock runs. The board stays on the player's side.
- **Consent** †: a takeback and a draw offer need the other player's answer; the opponent's move declines them. A claimed draw (repetition, fifty moves) needs none. Resign on either turn, after asking. Rematch swaps colours in the same room.
- **Opponent disconnected (decided)**: after 5 minutes away, timed game or not, the player left is offered Claim win and Call it a draw, or waits on. The clock runs meanwhile, so a flag may fall first †. The wait goes by the server's timestamps, starts afresh each time, and ends when the opponent is back †. A side that can't mate is offered only the draw †.
- **Seat** †: a secret key kept in the browser, so a reload gives the seat back; a second tab takes over from the first, which says so.
- **No help** †: no evals, explorer, tablebase or hints during the game. Nothing stops a player consulting an engine elsewhere.
- **After** †: the game goes into both players' My games. The room, with its names and moves, is deleted an hour after the last game ends or both players leave.
- **Guards** †: connections only from the site and its PR previews; message size, message rate and game length capped. Each move carries a check of the position it gives; if the browsers disagree the game stops and says so. The two pages compare their rules' version on joining. A flag fall counts only when a connected browser reports it.
- **Offline or server down** †: Play online is "not available"; the rest of the page is untouched.
- **For the plan**: the chasolver prover answers late and may differ between browsers, so a dead position it finds must reach the result as a message; a deploy during a game must not strand it; the CSP needs the server's `wss://` address (`API_HOSTS` writes `https://` only); the room's logic in a plain module, tested in node.
- **Not in the first version** †: chat, spectators, ratings. Correspondence games come later (decided): rooms kept for weeks, no disconnect rule, and a way to hear it is your move.

## Chess variants (*needs design*)

Open, replay and play variants by their own rules; until then they are refused (decided 2026-12-27; Chess960 is [built](spec/chess960.md)). Suggested order: King of the Hill and Three-check (standard moves with new endings, and a check counter), Racing Kings (no checks allowed, its own finish), then Atomic, Antichess and Horde (their own captures, compulsory captures, a side without a king), and Crazyhouse last (pieces in hand and drops, in the board, the notation and the video). What it takes:

- The rules in `ChessCore` and `PlayCore` (legal moves, captures, check, endings, dead positions) by variant, with the variant carried by the game through storage, My games, Share, Save PGN and the export.
- A variant choice in the Play dialogs and Edit position, each with its own setup limits.
- An engine: the bundled Stockfish plays only standard chess and Chess960. Fairy-Stockfish (GPL v3) has a browser build; its results would be keyed apart from Stockfish's (`AnalysisCore.ENGINE_NAMES`).
- The tablebase, explorer, opening names, dead-position prover and Ask Queen off, unless they know the variant.

Open: which variants are wanted; whether the first ones ship without an engine; the engine's size and whether it downloads on a click, as Full Stockfish; whether Lichess's cloud evaluation, tablebase and explorer answer for them.

## App walk-through (*needs design*)

A short guided tour for a first visit: steps that point at the dock, the transport bar, Analyse, Menu and Settings, each with a sentence and Next/Skip, on desktop and phone layouts. Open: shown once by itself (a flag in localStorage) or only from a menu item ("Take the tour"); whether it uses a demo game (e.g. `media/demo-game.pgn`) so there is something to point at; how it keeps up with the layout (steps keyed to elements, not coordinates); whether separate short tours cover the free board, Edit position and games.
