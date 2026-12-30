# Online play

[Spec](../spec.md) › what is built. **Only the room server is built** (2026-12-30): nothing in the page uses it yet. The design of the whole, and what the page still needs, is in the [roadmap](../roadmap.md) (Online play).

The server (`server/`) keeps score for two players and knows no chess: it gives out the two seats of a room, then numbers, timestamps, stores and passes on their messages, never reading a message's `body`. The two pages play the game from that list.

- `server/room-core.js`: every rule, pure (a state and an event in, a new state and what to do out). `server/http-core.js`: which pages may connect, room codes, how a message is read. `server/worker.js`: the Worker and one Durable Object per room, which run them.
- Everything there is an ES module (Cloudflare's local server fails on CommonJS). The packages are locked in `server/package-lock.json`; the page and the repo root still have none.

## Messages (version 1)

Each page makes its own seat key (22 to 64 of `A-Z a-z 0-9 _ -`) and stores it before sending it, so a second player whose answer was lost still has the seat. (A creator whose answer is lost never learns the code: that room expires.) A key travels in a body or a first message, never in an address, and is told to nobody.

- **`POST /rooms`** `{ v, key, name, rules, setup }` → 201 `{ code }`, ten characters. `name` up to 160 characters, `rules` (the page's rules version) up to 32, `setup` an object: the time control, the creator's side (Random already drawn), the start position. 400 a bad body, 403 another site, 413 over 4096 bytes, 503 no free code.
- **`GET /rooms/<code>/ws`**: the WebSocket. The page sends JSON text, at most 4096 bytes each:
  - `{ t: 'join', v, key, name, rules, after }` first, within 10 s; `after` is the last entry it holds (0 for none).
  - `{ t: 'msg', id, kind, body }`: `id` a whole number that grows with each message from that seat. One sent again with the same `id` counts once; after a refusal it is sent again with a new `id`.
  - The text `ping` every 20 s, answered `pong`.
- The server sends:
  - `{ t: 'joined', seat, lastId, now }`, then `{ t: 'list', entries }` with the entries after `after`, if any.
  - `{ t: 'list', entries }` for each new entry, to both players, its sender too.
  - `{ t: 'refused', id, why }`: `waiting` (no second player yet), `not-over` (a rematch while a game is on), `full` (the message cap).
- **An entry** is `{ n, at, seat, id, kind, body }`: `n` from 1 without gaps, `at` in ms and never decreasing. The server writes `create` (`{ setup, name, rules }`), `join` (`{ name, rules }`), `away` (`{ since }`) and `back`, with `id` null. The pages send `move`, `offer`, `answer`, `claim`, `resign`, `flag`, `proof`, `cancel`, `over` and `next`.
- The server acts on four kinds: `over` (a game ended) and `move` time the room's deletion, `next` starts another game in the room, and `cancel` before the second player joins deletes the room.
- **Close codes**: 4001 another tab took the seat, 4002 the room is full, 4003 silent, 4004 no such room (never made, expired or deleted), 4005 an unsupported version, 4008 too many messages, 4009 a malformed message, or no join in time, 1011 the message couldn't be stored (join again: `lastId` says what was taken, and the rest is sent again).
- `VERSIONS` lists the message versions taken: the current one and the one before it, for pages still open or kept offline.

What the page has to keep to:

- After 4001 it does not connect again by itself, or two tabs would take the seat from each other for ever.
- It sends its `over` before it agrees to a rematch, and never after `next`: the server would take the new game for ended.
- It waits for `joined` with a time limit of its own. Cloudflare's local runtime passes a close on only to a page that has sent something; the real one is not checked yet.
- Both pages' rules versions are in `create` and `join`; one that changes on a later join (a reload after a deploy) is not passed on.

## Who is away

- 10 s after a player's connection closes, or once nothing has been heard from them for 75 s, the list gets `away`. `since` is when the connection closed, or when they were last heard from. A reload within 10 s shows nothing. On their next join it gets `back`.
- A silent player's connection is closed, so a page that is still there connects again: a ping alone doesn't wake a sleeping room.
- `since` is never before the second player joined, nor before a server restart that cut the connections, so nobody is offered a win on arrival. The 5 minutes themselves are for the pages to count.

## When a room is deleted

An hour after it was made if nobody took the invite; an hour after the last game's `over` (or a move stamped after it) unless `next` came; an hour after the second of the two players left. Everything in it goes, names and moves too. The alarm may run late: a room past its time answers as deleted.

## Limits

20 messages at once and 2 a second after that, for each player; past it the connection is closed (4008). In one room each player may send 1,000 messages, then only those that aren't a `move` or an `offer` up to 1,100, and a rematch needs both under 500: counted for each, so that one can't use up the other's. At most 4 connections that haven't joined.

Pages are told apart by `Origin`: the live server takes `https://chess-replay.onrender.com`, the test server `https://chess-replay-pr-<n>.onrender.com`, a local one port 8765 of this machine. A script can forge it and make rooms, up to the free plan's daily limits; no limit by address is built.

## Hosting and deploys

Cloudflare Workers, free plan, on the user's account: `chess-replay-rooms` for the site and `chess-replay-rooms-test`, shared by the PR previews (`server/cloudflare.config.ts`, modes `production` and `preview`). A room sleeps between messages with its connections open, so the code uses no `setTimeout` or `setInterval`, which would keep it awake; one alarm wakes it for whatever is due next.

Cloudflare's request logs are off, as an address holds its room's code.

CI's `rooms` job runs the tests in `server/test/`, the whole server included, run locally by `cf dev` (once as it is, once with shorter waits and injected faults). Then `rooms-deploy` runs `server/deploy.sh`: the live server from `main`, the test server from a PR that changes `server/`. It deploys only when `GET /version` (a hash of `server/` without its tests and the script) isn't its own, as a deploy cuts every live connection, and the live one only from what `main` holds now, so an old run started again can't put an old server back. A server that is down or past its daily limit doesn't hold a push that leaves it alone. Render waits for the job, so the server is up before the page. Without a token (a fork's PR, or no account yet) it says so and passes; on `main`, once `ROOMS_SUBDOMAIN` is set, a missing token fails it.

It needs the secrets `CLOUDFLARE_API_TOKEN` (limited to editing Workers) and `CLOUDFLARE_ACCOUNT_ID`, and the variable `ROOMS_SUBDOMAIN`, the account's `workers.dev` subdomain. **Not set up yet**, so nothing is deployed.
