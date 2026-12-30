// The room server for online play: a Cloudflare Worker that checks who asks and makes rooms, and one Durable Object per
// room, which holds the players' WebSockets and stores the list. The rules are room-core.js's; the message format is in
// docs/spec/online-play.md. Nothing here may use setTimeout or setInterval, which would keep a room awake (and use up
// the free plan's allowance): a room sleeps between messages with its connections open, and one alarm wakes it.
import { DurableObject } from 'cloudflare:workers';
import { CLOSE, create, crowded, deadline, late, step } from './room-core.js';
import { allowed, CODE_RE, MAX, newCode, read } from './http-core.js';

// the close code for a message that couldn't be stored (the standard's "internal error")
const FAILED = 1011;
// an alarm that fails is left to Cloudflare this many times (after 2, 4 and 8 s), then set again this much later for as
// long as it takes: Cloudflare gives up after 6
const RETRIES = 3;
const AGAIN = 60e3;
// a player's leaving that couldn't be stored is looked at again after this long
const SOON = 1000;
const entryKey = (n) => 'e:' + String(n).padStart(6, '0');

export class Room extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.kv = ctx.storage.kv;
    this.state = this.kv.get('state') ?? null;
    // answered without waking the room; the time of each connection's last ping is kept for the alarm
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));
    // connections that went without a word: the server restarted
    if (this.state) this.findLost();
  }

  // Open seats without a connection, told to the rules
  findLost() {
    const seats = [0, 1].filter((i) => this.state.seats[i]?.open && !this.socketOf(i));
    if (seats.length) this.run({ type: 'lost', seats });
  }

  // Make this room: 'made', 'taken' (the code is in use) or 'bad' input
  make(input) {
    if (this.state) return 'taken';
    const r = create(input, Date.now());
    if (!r) return 'bad';
    this.store(r);
    this.schedule();
    return 'made';
  }

  async fetch() {
    const [client, ws] = Object.values(new WebSocketPair());
    if (!this.state) {
      // accepted, then closed: a browser tells the page a close code, but not why a connection was refused
      ws.accept();
      ws.close(CLOSE.gone);
    } else {
      const idle = this.unjoined();
      for (const i of crowded(idle.map(openedAt))) hangUp(idle[i], CLOSE.late);
      this.ctx.acceptWebSocket(ws);
      ws.serializeAttachment({ since: Date.now() });
      this.schedule();
    }
    return new Response(null, { status: 101, webSocket: client });
  }

  webSocketMessage(ws, data) {
    if (!this.state) return hangUp(ws, CLOSE.gone);
    // cut off, and this was on its way: a join taken now would put the player on a connection that can't be sent to
    if (ws.readyState !== 1) return;
    const who = ws.deserializeAttachment(),
      m = read(data).value;
    if (who.seat == null) {
      if (m?.t !== 'join') return hangUp(ws, CLOSE.bad);
      const { v, key, name, rules, after } = m;
      this.run({ type: 'join', v, key, name, rules, after, heard: this.heard() }, ws);
    } else {
      // anything but a message has no id, which the rules refuse as malformed
      const { id, kind, body } = m?.t === 'msg' ? m : {};
      this.run({ type: 'msg', ...who, id, kind, body }, ws);
    }
  }

  webSocketClose(ws) {
    hangUp(ws, 1000);
    const who = ws.deserializeAttachment();
    if (!this.state || who?.seat == null) return;
    try {
      this.run({ type: 'closed', ...who });
    } catch (e) {
      // Cloudflare tells of a close once: the alarm finds the seat without its connection
      return this.ctx.storage.setAlarm(Date.now() + SOON);
    }
  }

  webSocketError(ws) {
    return this.webSocketClose(ws);
  }

  async alarm(info) {
    try {
      this.wake();
    } catch (e) {
      if (info.retryCount < RETRIES) throw e;
      // should this fail too, it is thrown, and Cloudflare's last tries come back here
      await this.ctx.storage.setAlarm(Date.now() + AGAIN);
    }
  }

  // Whatever is due
  wake() {
    this.kv.delete('alarm');
    if (!this.state) return;
    const idle = this.unjoined();
    for (const i of late(idle.map(openedAt), Date.now())) hangUp(idle[i], CLOSE.late);
    this.findLost();
    this.run({ type: 'tick', heard: this.heard() });
  }

  // each seat's last ping, or null
  heard() {
    return [0, 1].map((i) => {
      const ws = this.socketOf(i);
      return (ws && this.ctx.getWebSocketAutoResponseTimestamp(ws)?.getTime()) ?? null;
    });
  }

  // An event put to the rules, and what they answer done. Stored before anything is sent, with no await in between
  run(event, from) {
    const before = [0, 1].map((i) => this.socketOf(i)),
      r = step(this.state, event, Date.now());
    if (r.remove) return this.remove(r, before, from);
    try {
      this.store(r);
    } catch (e) {
      // not counted, so the page has to send it again: cut off, it joins again and sees that it is missing. Without a
      // sender, the caller sees to it
      if (!from) throw e;
      return hangUp(from, FAILED);
    }
    for (const { to, code } of r.close) hangUp(to === 'conn' ? from : before[to], code);
    if (r.joined) from.serializeAttachment({ seat: r.joined.seat, conn: r.joined.conn });
    for (const { msg } of r.send) say(from, msg);
    // the joiner gets all it hasn't seen, this event's entries included, in one list
    if (r.joined) this.catchUp(from, r.joined.after);
    if (r.append.length)
      for (const i of [0, 1]) if (i !== r.joined?.seat) say(this.socketOf(i), { t: 'list', entries: r.append });
    this.schedule();
  }

  // All of it or nothing: a state ahead of the list would lose a message without a word
  store(r) {
    this.ctx.storage.transactionSync(() => {
      this.kv.put('state', r.state);
      for (const e of r.append) this.kv.put(entryKey(e.n), e);
    });
    this.state = r.state;
  }

  catchUp(ws, after) {
    const entries = Array.from(this.kv.list({ prefix: 'e:', start: entryKey(after + 1) }), ([, e]) => e);
    if (entries.length) say(ws, { t: 'list', entries });
  }

  remove(r, before, from) {
    for (const { to, code } of r.close) hangUp(to === 'conn' ? from : before[to], code);
    for (const ws of this.ctx.getWebSockets()) hangUp(ws, CLOSE.gone);
    this.state = null;
    this.ctx.storage.deleteAlarm();
    this.ctx.storage.deleteAll();
  }

  // The seat's own connection, if it is open: not one since replaced, nor one closing, which can't be sent to
  socketOf(i) {
    const conn = this.state.seats[i]?.conn;
    return this.ctx.getWebSockets().find((ws) => {
      const who = ws.deserializeAttachment();
      return ws.readyState === 1 && who?.seat === i && who.conn === conn;
    });
  }

  unjoined() {
    return this.ctx.getWebSockets().filter((ws) => ws.readyState === 1 && openedAt(ws) != null);
  }

  // The one alarm, for the next thing due. Each time it is set is a stored row, so one set for earlier is left to fire:
  // it finds nothing to do and is set again. Its time is kept beside the state, as getAlarm() can't be read at once
  schedule() {
    const due = deadline(this.state, this.unjoined().map(openedAt)),
      set = this.kv.get('alarm');
    // a kept time already past is no alarm: Cloudflare gives one up after it has failed a few times
    if (set != null && set <= due && set > Date.now()) return;
    // in this order: a time kept for an alarm that couldn't be set would stop the next one
    this.ctx.storage.setAlarm(due);
    this.kv.put('alarm', due);
  }
}

// when a connection that has not joined was opened; undefined once it has
const openedAt = (ws) => ws.deserializeAttachment()?.since;

// one player's connection failing must not cost the other the message
function say(ws, msg) {
  try {
    ws?.send(JSON.stringify(msg));
  } catch (e) {}
}
function hangUp(ws, code) {
  try {
    ws?.close(code);
  } catch (e) {}
}

// a request's body as text, or null when it is longer than any message may be (without reading the rest)
async function bodyOf(request) {
  const chunks = [];
  let size = 0;
  for await (const chunk of request.body ?? []) {
    size += chunk.byteLength;
    if (size > MAX) return null;
    chunks.push(chunk);
  }
  return new Blob(chunks).text();
}

async function makeRoom(request, rooms) {
  const text = await bodyOf(request);
  if (text == null) return new Response(null, { status: 413 });
  const { value } = read(text);
  if (!value) return new Response(null, { status: 400 });
  for (let i = 0; i < 3; i++) {
    const code = newCode(crypto.getRandomValues(new Uint8Array(10))),
      made = await rooms.getByName(code).make(value);
    if (made === 'made') return Response.json({ code }, { status: 201 });
    if (made === 'bad') return new Response(null, { status: 400 });
  }
  return new Response(null, { status: 503 });
}

export default {
  async fetch(request, env, ctx) {
    const { pathname } = new URL(request.url),
      { method, headers } = request,
      rooms = ctx.exports.Room;
    if (method === 'GET' && pathname === '/version') return new Response(env.VERSION);
    const [, code] = pathname.match(/^\/rooms\/([^/]+)\/ws$/) || [];
    const make = pathname === '/rooms' && (method === 'POST' || method === 'OPTIONS');
    if (!make && !(method === 'GET' && CODE_RE.test(code))) return new Response(null, { status: 404 });
    const origin = headers.get('origin');
    if (!allowed(origin, env.ORIGINS)) return new Response(null, { status: 403 });
    if (!make) {
      if (headers.get('upgrade')?.toLowerCase() !== 'websocket') return new Response(null, { status: 426 });
      return rooms.getByName(code).fetch(request);
    }
    const answer =
      method === 'POST'
        ? await makeRoom(request, rooms).catch(() => new Response(null, { status: 503 }))
        : new Response(null, { status: 204 });
    // what lets the page's own origin read the answer, errors too
    answer.headers.set('Access-Control-Allow-Origin', origin);
    answer.headers.set('Vary', 'Origin');
    if (method === 'OPTIONS') {
      answer.headers.set('Access-Control-Allow-Methods', 'POST');
      answer.headers.set('Access-Control-Allow-Headers', 'content-type');
    }
    return answer;
  },
};
