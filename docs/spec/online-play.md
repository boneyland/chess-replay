# Online play

[Spec](../spec.md) › what is built. Play vs human between two devices, for people who know each other: one player makes a game and sends a link, the other opens it and joins. Built 2026-12-31; what may come after (correspondence games, chat…) is in the [roadmap](../roadmap.md).

## Playing

- **Starting**: Menu › Play online asks for Your name, the time control, the side (White, Black, Random) and the start position, as Play vs human does, then makes the room and shows the **Invite dialog** with the link (`#join=CODE`: the fragment never reaches Render) and Copy link, on a phone Share link too. An unused invite expires after an hour. Closing the dialog while it waits asks first, as the link then stops working (not before there is a link). A friend who joins just as the invite is cancelled gets a cancelled game, and it never reaches the other player's board.
- **Joining**: the link opens the same dialog, asking for a name and Join game. Whoever has the link can take the empty seat; later visitors hear that the game already has two players. A browser that holds a seat key for the code goes straight back in. With a game running the page asks before a link replaces it (it stays in My games); with an invite waiting it asks to cancel that one. Cancel while it says "Joining…" also cancels the game if the join had reached the server; if the page can't find out within 10 s, or goes back to a game in progress meanwhile (whose room comes first), a note says that the game may have started.
- **The board** is the free board's with a game on it, from the player's own side throughout. A move is drawn at once and counts when the server has listed it; one unsent for a while says "Sending your move…". The clocks run by the server's time and start with the first move. No eval bar, explorer, tablebase, hints, DEAD pill or engine search while the game goes on.
- **The Game panel** has Cancel game until both sides have moved (it asks; no result, and neither My games keeps it), then Ask for a takeback, Offer a draw or Claim a draw, and Resign (it asks). The other player's offer, or how they are away, is a notice under the buttons, so that nothing moves under the pointer when it comes. After the game: Rematch, colours swapped, in the same room.
- **Away**: the opponent's lost connection is told with the time left until Claim win and Call it a draw; a side that can't mate gets only the draw. This page's own shows a Reconnecting chip and "Reconnecting…"; a move made meanwhile is sent when the connection is back.
- **Stepping back**: the player's move is on their board from the drop, before the room has counted it. A step back meanwhile goes one move, as at any other time, and stays when the room's list arrives; only the opponent's next move brings the board back to the last one. A step is taken on the board the page holds then, never on the one last drawn (`BoardCore.step`).
- **Two tabs**: the last one opened has the seat; the other says "This game is open in another tab" with Play here.
- **Leaving** a running game asks, and says that the clock keeps running and that the opponent may claim the win after 5 minutes. My games has Rejoin. Edit position closes the room's connection while it is open; Cancel there comes back to the game.
- **Not available**: offline, without the server, or on a copy of the page that has none, the dialog says so and the rest of the page is untouched. A room takes no rematch once either player has sent 500 messages in it: both pages count them (`OnlineView.NEXT_CAP`, the server's own number) and say "This room is full" in place of Rematch.

The server (`server/`) keeps score for two players and knows no chess: it gives out the two seats of a room, then numbers, timestamps, stores and passes on their messages, never reading a message's `body`. The two pages play the game from that list.

- `server/room-core.js`: every rule, pure (a state and an event in, a new state and what to do out). `server/http-core.js`: which pages may connect, room codes, how a message is read. `server/worker.js`: the Worker and one Durable Object per room, which run them.
- Everything there is an ES module (Cloudflare's local server fails on CommonJS). The packages are locked in `server/package-lock.json`; the page and the repo root still have none.

## Messages (version 1)

Each page makes its own seat key (22 to 64 of `A-Z a-z 0-9 _ -`) and stores it before sending it, so a second player whose answer was lost still has the seat. (A creator whose answer is lost never learns the code: that room expires.) A key travels in a body or a first message, never in an address, and is told to nobody.

- **`POST /rooms`** `{ v, key, name, rules, setup }` → 201 `{ code }`, ten characters. `name` up to 160 characters, `rules` (the page's rules version) up to 32, `setup` an object: the time control, the creator's side (Random already drawn), the start position. 400 a bad body, 413 over 4096 bytes, 503 the room couldn't be made. Another site gets 403, which its page sees as a network error.
- **`GET /rooms/<code>/ws`**: the WebSocket. The page sends JSON text, at most 4096 bytes each:
  - `{ t: 'join', v, key, name, rules, after }` first, within 10 s; `after` is the last entry it holds (0 for none).
  - `{ t: 'msg', id, kind, body }`: `id` a whole number that grows with each message from that seat. One sent again with the same `id` counts once; after a refusal it is sent again with a new `id`.
  - The text `ping` every 20 s, answered `pong`.
- The server sends:
  - `{ t: 'joined', seat, lastId, now }` (`seat` 0 the creator, 1 the friend; `now` the server's clock, to work out how far the page's own is off when it draws running clocks; the next `id` must be above `lastId`), then `{ t: 'list', entries }` with the entries after `after`, if any.
  - `{ t: 'list', entries }` for each new entry, to both players, its sender too.
  - `{ t: 'refused', id, why }`: `waiting` (no second player yet), `not-over` (a rematch while a game is on), `full` (the message cap).
- **An entry** is `{ n, at, seat, id, kind, body }`: `n` from 1 without gaps, `at` in ms and never decreasing. The server writes `create` (`{ setup, name, rules }`), `join` (`{ name, rules }`), `away` (`{ since }`) and `back`, with `id` null; `seat` is the player it is about (in `away`, the one who is away). The pages send `move`, `offer`, `answer`, `claim`, `resign`, `flag`, `proof`, `cancel`, `over` and `next`.
- The server acts on four kinds: `over` (a game ended) and `move` time the room's deletion, `next` starts another game in the room, and `cancel` before the second player joins deletes the room.
- **Close codes**: 4001 another tab took the seat, 4002 the room is full, 4003 silent, 4004 no such room (never made, expired or deleted), 4005 an unsupported version, 4006 no join in time (or pushed out by newer connections that haven't joined either), 4008 too many messages, 4009 a malformed message, 1011 the message couldn't be stored (join again, and send again what isn't in the list).
- `VERSIONS` lists the message versions taken: the current one and the one before it, for pages still open or kept offline.

What the page has to keep to:

- **Connecting again:** after 4003, 4006, 4008, 1011 and any ordinary drop (1006), with growing gaps. Never by itself after 4001 (two tabs would take the seat from each other for ever), 4002, 4004, 4005 or 4009. It ignores the close of a connection it has itself replaced, which gets 4001 too.
- **What counted:** a message counted if the list holds an entry with its seat and `id`. `lastId` doesn't tell: an earlier message may have been refused, and the answer lost with the connection. One that isn't in the list is sent again, under an `id` above `lastId` (its own, if that still is).
- **The 5 minutes** before Claim win run from the opponent's `since`, or from the waiting player's own latest `back` if that is later, and end at the opponent's `back`. A claim's `at` is what decides, on both pages. Without the second rule a player back from a long outage would be offered a win at once.
- **Cancelling** once both have joined is only passed on: the page sends `over` after it, as after every end of a game, or a rematch is refused and the room isn't deleted.
- It sends its `over` before it agrees to a rematch, and never after `next`: the server would take the new game for ended.
- It waits for `joined` with a time limit of its own. Cloudflare's local runtime passes a close on only to a page that has sent something; the real one passes it on, but a page that never joined heard its 4006 after 20 s, not 10 (checked 2026-12-30).
- Both pages' rules versions are in `create` and `join`; one that changes on a later join (a reload after a deploy) is not passed on.

## The page's side

- `app/online-core.js` (`OnlineCore`): the list read as the room's games. Pure, and the same on both pages (but for the game's date, which is in the browser's time zone): every time is an entry's `at`, and every proof is one both pages have sent, never this browser's prover alone. An online game is a vs-human game of `PlayCore`'s with `game.online` (`{ code, g, you, proven }`).
- `app/online-room.js` (`OnlineRoom`): making a room, joining, sending, coming back, and this browser's seat keys, and which rooms it made, so that a reloaded invite is its maker's before the server answers (`chess-video.rooms.v1`, the newest ten; Clear saved data forgets them). Where a key can't be stored (storage full or blocked) the game goes on, but a reload loses the seat: `get().seatKept` says so.
- `app/online-view.js` (`OnlineView`): everything the interface says and offers, pure: the Game panel's text, buttons and notice (`panel`), the Invite dialog's (`invite`), which room the page should be in (`wanted`), when the list's board replaces the page's (`commits`), and what a link does (`linkStep`). `app/online.jsx` draws them; its `useOnlineGame` holds the one `OnlineRoom` and hands its board to the page.
- `game.online.ended` says how an online game ended without a result: `cancelled`, `mismatch` (the pages disagreed) or `gone` (its room was deleted). Such a game isn't rejoined, and its clock stands still. My games drops a cancelled one and lists the others as "No result".
- `window.ROOMS_URL`, written by `build.cjs` from the page's own address, says which server a build talks to, and its CSP allows only that one: the site's, the PR previews', or, for a build on this machine, one on port 8788.
- `OnlineCore.RULES` is the rules version. Any change that makes the same list give another game raises it (`tests/online-core.test.cjs` has a fixture that fails then), and two pages with different ones don't start.

### Bodies

`g` is the game's number in the room, from 0. `rev` is the `n` of the last entry that changed the board, so a message made for another position is known, and ignored.

| kind | body | counts when |
|---|---|---|
| `create` | `setup: { tc, side, fen, chess960?, moves? }` | `side` is the creator's; `moves` led to the start position and count towards repetitions (left out, for the position alone, when the setup is over 3000 bytes) |
| `move` | `{ rev, uci, key }` | it is the seat's turn; `key` names the position after it (`PlayCore.positionKey`) |
| `offer` | `{ g, what }`, and `rev` for a draw or a takeback | `draw` or `takeback` in a game that goes on, `rematch` after one; one open offer each |
| `answer` | `{ to, yes }` | `to` is the `n` of the other's open offer (a rematch is agreed to with `next`, only declined with this) |
| `claim` | `{ rev, what: 'draw' }`, `{ g, what: 'left-win' }` or `'left-draw'` | a draw by the rules, on the seat's turn; or the opponent away for 5 minutes, and for the win a side that can still mate |
| `resign`, `flag`, `over` | `{ g }` | a `flag` only if the time is out by its `at`; `over` always |
| `proof` | `{ g, j, key, side }` | `side` can't mate from the position after step `j` (-1 the start), which is still on the board |
| `cancel` | `{ g }`, or with `why: 'mismatch'` | until both sides have moved; a mismatch at any time |
| `next` | `{ to }` | the other's open rematch offer |

- **A takeback** goes back to before the asker's own last move: one move, or two once the opponent has replied. Any move ends the request.
- **A draw offer** stands until the other player answers or moves; the asker's own move leaves it. One made before a move of the opponent's (or a takeback) that the list had first counts for nothing: it was about another position.
- **The 5 minutes** also never start before the game does, so a rematch agreed to with a player who has gone gives nobody a win at once.
- **The pages disagree** when a move with the current `rev` is illegal or gives another position than its `key`. The game stops with no result, on both pages (`cancel` with `why`). A tampered page could get out of a lost game this way: accepted, between friends.
- **Proofs**: a side can't mate any more once both pages have sent a proof for it, for the same position or not. A takeback past a proof's position ends it. A dead position ends the game when the last proof arrives; a loss on time becomes a draw, after a rematch too.
- **Sent unasked** (`OnlineCore.duties`): that a flag fell (again after a second if it was too early), `over`, and a disagreement.

### The connection

- No answer to a join, a ping or a request for a room in 10 s, and the page gives it up. It tries again after 0.5, 1, 2, 4, 8, then every 10 s, at once when woken (back online, the tab shown); the gaps start over once a ping has been answered.
- What isn't in the list yet is kept and sent again after a join, unless it can't count any more (`OnlineCore.stale`). A report refused as `full` isn't sent again.
- The server's time is this page's clock plus what `joined` said the difference was, no later than an entry of ours says it was when we sent it on this connection, and above all never earlier than the last entry (so a computer's clock changed during a game puts itself right).
- After a join that wasn't answered, a 4001 within 30 s of getting back in is taken, once, for that join arriving late, not for another tab: the page connects again. So a second tab opened just then may be the one that is turned away; opening it again works.
- A prover that couldn't say (not loaded, or it gave up) is asked again after 30 s while the position still matters.

## Who is away

- 10 s after a player's connection closes, or once nothing has been heard from them for 75 s, the list gets `away`. `since` is when the connection closed, or when they were last heard from. A reload within 10 s shows nothing. On their next join it gets `back`.
- A silent player's connection is closed, so a page that is still there connects again: a ping alone doesn't wake a sleeping room.
- `since` is never before the second player joined, nor before a server restart that cut the connections, so nobody is offered a win on arrival. The 5 minutes themselves are for the pages to count (above).

## When a room is deleted

An hour after it was made if nobody took the invite; an hour after the last game's `over` (or a move stamped after it) unless `next` came; an hour after the second of the two players left. Everything in it goes, names and moves too. The alarm may run late: a room past its time answers as deleted.

An alarm that fails is tried again until it works: by Cloudflare at first, then set again every minute. The exception is a room that can't start or set an alarm at all for the two minutes or so that Cloudflare tries. Past the free plan's daily limit of stored rows no room can start until 00:00 UTC, so a room whose alarm falls due then loses it: nobody is told who is away, and nothing is deleted, until something other than a ping reaches the room (a message, or a page connecting).

## Limits

20 messages at once and 2 a second after that, for each player; past it the connection is closed (4008). In one room each player may send 1,000 messages, then only those that aren't a `move` or an `offer` up to 1,100, and a rematch needs both under 500: counted for each, so that one can't use up the other's. At most 4 connections that haven't joined: a fifth closes the oldest (4006).

Pages are told apart by `Origin`: the live server takes `https://chess-replay.onrender.com`, the test server `https://chess-replay-pr-<n>.onrender.com`, a local one port 8765 of this machine. A script can forge it and make rooms, up to the free plan's daily limits; no limit by address is built.

## Hosting and deploys

Cloudflare Workers, free plan, on the user's account: `chess-replay-rooms` for the site and `chess-replay-rooms-test`, shared by the PR previews (`server/cloudflare.config.ts`, modes `production` and `preview`). A room sleeps between messages with its connections open, so the code uses no `setTimeout` or `setInterval`, which would keep it awake; one alarm wakes it for whatever is due next.

Cloudflare's request logs are off, as an address holds its room's code.

CI's `rooms` job runs the tests in `server/test/`, the whole server included, run locally by `cf dev` (once as it is, once with shorter waits and injected faults). Then `rooms-deploy` runs `server/deploy.sh`: the live server from `main`, the test server from a PR that changes `server/`. It deploys only when `GET /version` (a hash of `server/` without its tests and the script) isn't its own, as a deploy cuts every live connection, and the live one only from what `main` holds now, so an old run started again can't put an old server back. A PR that leaves the server alone deploys the test server only if there is none. A server that is down or past its daily limit doesn't hold a push that leaves it alone. Render waits for the job, so the server is up before the page. Without a token (a fork's PR, or no account yet) it says so and passes; on `main`, once `ROOMS_SUBDOMAIN` is set, a missing token fails it.

It needs the secrets `CLOUDFLARE_API_TOKEN` (limited to editing Workers) and `CLOUDFLARE_ACCOUNT_ID`, and the variable `ROOMS_SUBDOMAIN`, the account's `workers.dev` subdomain. Set up 2026-12-30; both servers are deployed.

Checked on Cloudflare 2026-12-30: two players connected for 10 minutes, only pinging, used 0.03 GB-s of the free plan's 13,000 a day (about 80 had the room stayed awake), and about 50 of its 100,000 stored rows. So rows are the limit met first, at very roughly 300 hours of play a day.
