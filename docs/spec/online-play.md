# Online play

[Spec](../spec.md) › what is built. **Only the room server is built** (2026-12-30): nothing in the page uses it yet. The design of the whole, and what the page still needs, is in the [roadmap](../roadmap.md) (Online play).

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
- It waits for `joined` with a time limit of its own. Cloudflare's local runtime passes a close on only to a page that has sent something; the real one is not checked yet.
- Both pages' rules versions are in `create` and `join`; one that changes on a later join (a reload after a deploy) is not passed on.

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

It needs the secrets `CLOUDFLARE_API_TOKEN` (limited to editing Workers) and `CLOUDFLARE_ACCOUNT_ID`, and the variable `ROOMS_SUBDOMAIN`, the account's `workers.dev` subdomain. **Not set up yet**, so nothing is deployed.
