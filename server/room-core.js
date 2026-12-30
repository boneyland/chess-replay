// A room's rules, apart from Cloudflare (worker.js runs them): who has the two seats, the numbered list of messages, who
// is away, and when the room is deleted. Pure: a state and an event in, a new state and what to do out; times are in ms.
// The server knows no chess: a message's body is stored and passed on unread. The format is in docs/spec/online-play.md.

// the message versions taken: the current one and the one before it
export const VERSIONS = [1];
export const KINDS = ['move', 'offer', 'answer', 'claim', 'resign', 'flag', 'proof', 'cancel', 'over', 'next'];
// WebSocket close codes
export const CLOSE = {
  replaced: 4001,
  full: 4002,
  silent: 4003,
  gone: 4004,
  version: 4005,
  late: 4006,
  rate: 4008,
  bad: 4009,
};
export const HOUR = 3600e3;
// away after this long without a ping, or this long after the connection closed (a reload is quicker)
export const SILENT = 75e3;
export const CLOSED = 10e3;
// connections that have not joined: how many a room holds, and how long each has to join
const UNJOINED = 4;
const JOIN_BY = 10e3;
// a seat's allowance of messages: this many at once, and one more every REFILL ms
const TOKENS = 20;
const REFILL = 500;
// How many messages each player may send in a room, all its games together: from NEXT_CAP no new game starts (one that
// did could reach the cap part-way), from CAP no move or offer is taken, and from HARD_CAP nothing. Counted for each, so
// that one player can't use up the other's
export const NEXT_CAP = 500;
export const CAP = 1000;
export const HARD_CAP = 1100;

const text = (s, max) => typeof s === 'string' && s.length <= max;
const key = (s) => typeof s === 'string' && /^[A-Za-z0-9_-]{22,64}$/.test(s);
const player = (p) => key(p.key) && text(p.name, 160) && text(p.rules, 32);

// conn counts the seat's connections, so an event from a replaced one can be told apart; heard is when the player last
// sent anything; closedAt is null while open
const newSeat = (k, now) => ({
  key: k,
  lastId: 0,
  sent: 0,
  conn: 0,
  open: false,
  heard: now,
  closedAt: now,
  away: false,
  tokens: TOKENS,
  tokensAt: now,
});

// append: entries to store and pass on; send and close: `to` a seat, or 'conn', the connection the event came from. On a
// join, close's seat means the connection that seat had before it
const result = (state) => ({ state, append: [], send: [], close: [], joined: null, remove: false });

// the next entry of the list; the list's times never run backwards
function add(r, now, seat, id, kind, body) {
  const s = r.state;
  s.at = Math.max(s.at, now);
  s.n++;
  r.append.push({ n: s.n, at: s.at, seat, id, kind, body });
}

// A new room with its first entry, or null for bad input. The creator's seat starts closed: the page joins with its key
export function create(p, now) {
  const setup = p.setup;
  if (!VERSIONS.includes(p.v) || !player(p) || !setup || typeof setup !== 'object' || Array.isArray(setup)) return null;
  const r = result({ v: 1, created: now, n: 0, at: now, over: null, moved: null, seats: [newSeat(p.key, now), null] });
  add(r, now, 0, null, 'create', { setup, name: p.name, rules: p.rules });
  return r;
}

// Events: { type: 'join', v, key, name, rules, after, heard }, { type: 'msg', seat, conn, id, kind, body },
// { type: 'closed', seat, conn }, { type: 'tick', heard } (each open seat's last ping, or null; a
// join has it too, as the alarm that should have found a silence may be late) and
// { type: 'lost', seats } (these open seats have no connection any more: the server restarted, or a close wasn't stored)
export function step(state, event, now) {
  const r = result(structuredClone(state));
  if (event.type === 'lost') {
    // before anything that is due: `heard` may be old, and nobody is away since before a restart
    for (const i of event.seats) leave(r.state.seats[i], now);
    return r;
  }
  // the alarm may be late: a room past its time is gone, whatever comes in
  if (now >= removeAt(r.state)) return remove(r, event);
  if (event.heard) silence(r, event, now);
  else nowAway(r, now);
  if (event.type === 'join') join(r, event, now);
  else if (event.type === 'msg') message(r, event, now);
  else if (event.type === 'closed') closed(r, event, now);
  return r;
}

// When the next tick is due. Not a time that a tick has dealt with and leaves standing: the alarm
// would fire again at once, for ever. opened: when each connection that has not joined was opened
export function deadline(s, opened = []) {
  let t = Math.min(removeAt(s), ...opened.map((at) => at + JOIN_BY));
  for (const seat of s.seats) {
    if (seat && seat.open) t = Math.min(t, seat.heard + SILENT);
    else if (seat && !seat.away && s.seats[1]) t = Math.min(t, seat.closedAt + CLOSED);
  }
  return t;
}

// Of the connections that have not joined, by when each was opened, the ones to close (their indexes): those out of time,
// and the oldest, to make room for one more. Closed with `late`, as a slow join is no fault of the page: it may try again
export const late = (opened, now) => [...opened.keys()].filter((i) => now >= opened[i] + JOIN_BY);
export const crowded = (opened) =>
  [...opened.keys()].sort((i, j) => opened[i] - opened[j]).slice(0, Math.max(0, opened.length - UNJOINED + 1));

// When the room is deleted, as things stand: an hour after an invite was made that nobody took, after the last game
// ended (or a move that came after its end), or after the second of the players left
function removeAt(s) {
  const [a, b] = s.seats;
  if (!b) return s.created + HOUR;
  const ended = s.over == null ? Infinity : Math.max(s.over, s.moved ?? 0) + HOUR;
  const left = a.open || b.open ? Infinity : Math.max(a.closedAt, b.closedAt) + HOUR;
  return Math.min(ended, left);
}

function remove(r, event) {
  r.remove = true;
  if (event.type === 'join' || event.type === 'msg') r.close.push({ to: 'conn', code: CLOSE.gone });
  r.state.seats.forEach((seat, i) => seat && seat.open && r.close.push({ to: i, code: CLOSE.gone }));
  return r;
}

const leave = (seat, now) => Object.assign(seat, { open: false, closedAt: now });

// a player whose connection closed CLOSED ago is away; there is nobody to tell before the second player joins
function nowAway(r, now) {
  const { seats } = r.state;
  if (!seats[1]) return;
  seats.forEach((seat, i) => {
    if (seat.open || seat.away || now < seat.closedAt + CLOSED) return;
    seat.away = true;
    add(r, now, i, null, 'away', { since: seat.closedAt });
  });
}

// A player silent for SILENT is away since they were last heard from. Their connection is closed, so that a page still
// there connects again, which is how the room hears of it (a ping alone doesn't wake the room)
function silence(r, e, now) {
  r.state.seats.forEach((seat, i) => {
    if (!seat || !seat.open) return;
    seat.heard = Math.max(seat.heard, e.heard[i] ?? 0);
    if (now < seat.heard + SILENT) return;
    r.close.push({ to: i, code: CLOSE.silent });
    leave(seat, seat.heard);
  });
  nowAway(r, now);
}

function join(r, e, now) {
  const s = r.state,
    refuse = (code) => r.close.push({ to: 'conn', code });
  if (!VERSIONS.includes(e.v)) return refuse(CLOSE.version);
  if (!player(e) || !Number.isInteger(e.after) || e.after < 0) return refuse(CLOSE.bad);
  let i = s.seats.findIndex((x) => x && x.key === e.key);
  if (i < 0) {
    if (s.seats[1]) return refuse(CLOSE.full);
    i = 1;
    s.seats[1] = newSeat(e.key, now);
    // the wait for a creator who isn't there starts now, not from when they left: nobody was waiting then
    s.seats[0].heard = now;
    if (!s.seats[0].open) s.seats[0].closedAt = now;
    add(r, now, 1, null, 'join', { name: e.name, rules: e.rules });
  }
  const seat = s.seats[i];
  if (seat.open) r.close.push({ to: i, code: CLOSE.replaced });
  if (seat.away) {
    seat.away = false;
    add(r, now, i, null, 'back', {});
  }
  Object.assign(seat, { conn: seat.conn + 1, open: true, closedAt: null, heard: now });
  r.joined = { seat: i, conn: seat.conn, after: e.after };
  r.send.push({ to: 'conn', msg: { t: 'joined', seat: i, lastId: seat.lastId, now } });
}

// a close from a connection since replaced, or told twice, changes nothing
function closed(r, e, now) {
  const seat = r.state.seats[e.seat];
  if (seat && seat.open && seat.conn === e.conn) leave(seat, now);
}

// A player's message. One from a connection since replaced or cut off is ignored (what was in flight still arrives): the
// seat's new connection may use the same id. A message sent again (its id not above the last one taken) counts once
function message(r, e, now) {
  const s = r.state,
    seat = s.seats[e.seat];
  if (!seat || !seat.open || seat.conn !== e.conn) return;
  const cut = (code) => {
    r.close.push({ to: 'conn', code });
    leave(seat, now);
  };
  const refuse = (why) => r.send.push({ to: 'conn', msg: { t: 'refused', id: e.id, why } });
  if (!Number.isInteger(e.id) || e.id < 1 || !KINDS.includes(e.kind)) return cut(CLOSE.bad);
  seat.heard = now;
  seat.tokens = Math.min(TOKENS, seat.tokens + Math.max(0, now - seat.tokensAt) / REFILL);
  seat.tokensAt = now;
  if (seat.tokens < 1) return cut(CLOSE.rate);
  seat.tokens--;
  if (e.id <= seat.lastId) return;
  if (!s.seats[1]) {
    if (e.kind !== 'cancel') return refuse('waiting');
    r.remove = true;
    r.close.push({ to: 'conn', code: CLOSE.gone });
    return;
  }
  const full =
    e.kind === 'next'
      ? s.seats.some((x) => x.sent >= NEXT_CAP)
      : seat.sent >= (e.kind === 'move' || e.kind === 'offer' ? CAP : HARD_CAP);
  if (full) return refuse('full');
  if (e.kind === 'next' && s.over == null) return refuse('not-over');
  if (e.kind === 'move') s.moved = now;
  if (e.kind === 'over') s.over ??= now;
  if (e.kind === 'next') s.over = null;
  seat.lastId = e.id;
  seat.sent++;
  add(r, now, e.seat, e.id, e.kind, e.body ?? null);
}
