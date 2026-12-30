# Roadmap

[Spec](spec.md) › planned features.

Planned, roughly in this order; each item gets its own PR(s) on a branch. Items marked *needs design* have open questions to settle with the user before a plan.

## Square layouts and breakpoints (*needs design*)

Built so far (2026-10-28): a square-ish two-column layout (at least 0.77 times as tall as wide, up to 1.25: Analysis the full width under the board, the eval graph under it where there's room, Moves 40% of the sidebar; see [Responsive layout](spec/layout.md)), and a foldable tier (a viewport 0.8–1.2 times as tall as wide, spaced as a tablet). Device tiers (`LayoutCore.tierOf`): phone under 600 px wide or 500 px high, tablet and foldable 600–1180, desktop from 1181 (since 2026-10-31; `shell.html`'s @media alike). Open: whether a square screen wants more than that (the panels in a band beside the board, sized for both, rather than the sidebar's shares); whether these breakpoints and the stacking rules hold up on real devices (iPhone Duo's viewports per WebKit: 382–951 wide, 368–902 high); whether a half-folded screen (`device-posture: folded`, viewport segments, in preview in Safari 27.1) puts the board and the panels on separate halves. Asked for 2026-10-27.

## Typed commentary (*needs design*)

The user types their own comment on a move. Open: where (replay, free board, a game from My games, all); how it sits with PGN comments, the notes file and Queen in the Commentary box (each now a Settings toggle) and in the video; whether Save PGN writes it as `{ }`; where it is kept (with the loaded game, with a My games entry, which ties in with replayed games losing their analysis and commentary today).

## Maia3 (*needs design*)

Maia predicts human moves at a chosen rating, unlike Stockfish's best move. Open: what for (an opponent in Play vs Maia, "what a human would play" beside Stockfish, or both); whether it runs in the browser (weights, runtime, size, licence) or would need a server; which ratings.

## Online play (*design approved 2026-12-30; the room server is built*)

Play vs human between two devices, for people who know each other: one player makes a game and sends a link, the other opens it and joins. It uses the [player names](spec/free-board.md#player-names) (Your name, `playName`), sent on joining. Single-sitting games first. Designed with the user 2026-12-29 and 30. Built so far: the room server and its deploys ([Online play](spec/online-play.md): its messages, limits and rules, and what the page has to keep to). Next: the page's side, then the interface.

**Approach: a scorekeeper server.** A small room server that knows no chess: it gives out the two seats, then numbers, timestamps, stores and passes on each message (move, offer, answer, claim, resignation, proof, a player's connection lost or back). Both browsers run the same list through `PlayCore`, with the server's timestamps as `now`, so they agree on the board, the clocks and the result; a reload replays the list. Each side ignores an illegal or out-of-date message. Weighed against it: a referee server running `PlayCore` itself (one authority, but the rules deployed in two places in step), and PeerJS with no server of ours (fails on some networks, shows players each other's IP addresses, and one player's browser keeps the clock). boardgame.io and PurrNet Cheetah were looked at too: neither has the clocks, takebacks or offers.

- **Hosting**: Cloudflare Durable Objects (SQLite storage, hibernating WebSockets) on the user's account, free plan, at a `workers.dev` address. Its limits (100,000 requests and 100,000 rows written a day, read 2026-12-30) are far above what's expected; past one, Play online is "not available" until 00:00 UTC. Weighed against it: a Node server on Render (sleeps when idle on the free plan, needs a database).
- **Code and deploys**: `server/` in this repo. The live site uses the live server; every PR preview uses one shared test server, deployed from a PR that changes `server/` (the last one deployed wins); local and CI tests start a server locally, without a Cloudflare account. A CI job deploys the live server from `main` once its tests, the unit tests and lint pass, and only when that version isn't there yet; Render waits for it as for any check, so the server is up before the page. The API token, limited to editing Workers, is a GitHub Actions secret. The server accepts the previous message format too, for pages still open or kept offline. Weighed against it: a test server per PR, deploys by hand, a repo of its own.
- **Start**: Play online asks for the time control, the side (White, Black, Random) and the start position, as the Play dialogs do. The link is `#join=CODE` (the fragment never reaches Render); whoever has it can take the empty seat, later visitors hear the game is full. An unused invite expires after an hour. Clocks start with White's first move. Until both sides have moved, either player can cancel the game with no result.
- **Moves**: shown at once, counted when the server stamps them; unsent ones are marked while the player's clock runs. The board stays on the player's side.
- **Consent**: a takeback and a draw offer need the other player's answer; the opponent's next move declines them. A claimed draw (repetition, fifty moves) needs none. Resign on either turn, after asking. Rematch swaps colours in the same room.
- **Connection**: the page pings every 20 s, and 75 s of silence counts as away (a hidden desktop tab's timers may run only once a minute); a closed connection counts at once. The opponent is told only once a closed connection has stayed closed for 10 s, so a reload shows nothing. The page reconnects by itself, at once when the browser is back online or the tab is shown again, else with growing gaps up to 10 s, saying "Reconnecting…" while the player's clock runs.
- **Opponent disconnected**: after 5 minutes away, timed game or not, the player left is offered Claim win and Call it a draw, or waits on. The 5 minutes run by the server's timestamps from when the opponent was last heard from, or from the waiting player's own latest return if later (so an outage that cuts both off gives nobody an instant claim), start afresh each time, and end when the opponent is back. The clock runs meanwhile, so a flag may fall first. A side that can't mate is offered only the draw.
- **Dead positions**: a chasolver proof counts only once both browsers have sent it, never from one browser's own prover (the user's pick over one proof the other browser checks). Play ends as a draw when the second proof arrives, even if moves were played meanwhile (a dead position stays dead). A flag fall is a loss at once and becomes a draw, in My games too, if both have proved, or later prove while the room exists, that the other side can't mate; no other ending is changed. If one browser can't decide or is away, play goes on, or the loss stands. Checkmate, stalemate, too little material and locked pawns need no message: both browsers work them out alike.
- **Seat**: a secret key kept in the browser, so a reload gives the seat back; a second tab takes over from the first, which says so.
- **No help**: no evals, explorer, tablebase or hints during the game. Nothing stops a player consulting an engine elsewhere.
- **After**: the game goes into both players' My games. The room, with its names and moves, is deleted an hour after the last game ends or both players leave.
- **Guards**: connections only from the site and its PR previews; message size, message rate and game length capped. Each move carries a check of the position it gives; if the browsers disagree the game stops and says so. The two pages compare their rules' version on joining. A flag fall counts only when a connected browser reports it.
- **Offline or server down**: Play online is "not available"; the rest of the page is untouched.
- **For the plan**: two more PRs (the browser's side, replaying the list and reconnecting; the dialogs, offers and notices, with live tests in two browsers). Still to check on Cloudflare itself: that a quiet room uses almost none of the free plan's duration allowance (13,000 GB-s a day, about 28 hours of one awake room), as it should. `PlayCore`'s `provenUnable` reads the local prover, so an online game must read the proofs in the list instead. A deploy during a game must not strand it. The CSP needs the server's `wss://` address (`API_HOSTS` writes `https://` only).
- **Not in the first version**: chat, spectators, ratings. Correspondence games come later: rooms kept for weeks, no disconnect rule, and a way to hear it is your move.

## Chess variants (*needs design*)

Open, replay and play variants by their own rules; until then they are refused (decided 2026-12-27; Chess960 is [built](spec/chess960.md)). Suggested order: King of the Hill and Three-check (standard moves with new endings, and a check counter), Racing Kings (no checks allowed, its own finish), then Atomic, Antichess and Horde (their own captures, compulsory captures, a side without a king), and Crazyhouse last (pieces in hand and drops, in the board, the notation and the video). What it takes:

- The rules in `ChessCore` and `PlayCore` (legal moves, captures, check, endings, dead positions) by variant, with the variant carried by the game through storage, My games, Share, Save PGN and the export.
- A variant choice in the Play dialogs and Edit position, each with its own setup limits.
- An engine: the bundled Stockfish plays only standard chess and Chess960. Fairy-Stockfish (GPL v3) has a browser build; its results would be keyed apart from Stockfish's (`AnalysisCore.ENGINE_NAMES`).
- The tablebase, explorer, opening names, dead-position prover and Ask Queen off, unless they know the variant.

Open: which variants are wanted; whether the first ones ship without an engine; the engine's size and whether it downloads on a click, as Full Stockfish; whether Lichess's cloud evaluation, tablebase and explorer answer for them.

## App walk-through (*needs design*)

A short guided tour for a first visit: steps that point at the dock, the transport bar, Analyse, Menu and Settings, each with a sentence and Next/Skip, on desktop and phone layouts. Open: shown once by itself (a flag in localStorage) or only from a menu item ("Take the tour"); whether it uses a demo game (e.g. `media/demo-game.pgn`) so there is something to point at; how it keeps up with the layout (steps keyed to elements, not coordinates); whether separate short tours cover the free board, Edit position and games.
