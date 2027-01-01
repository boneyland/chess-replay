// Online play: this page's connection to a room (docs/spec/online-play.md): making one, joining, sending, and coming
// back after a lost connection. What the room's list means is OnlineCore's; this gets the list here and the player's
// messages there, each counted once. It also sends, unasked, what the page has to report (OnlineCore.duties) and what
// this browser's prover finds. It knows no React and no browser: the socket, the clock, the storage and the prover are
// passed in.
(function () {
  const O = () => window.OnlineCore;

  // the message format's version
  const V = 1;
  const PING_MS = 20e3,
    // no answer to a join, a ping or a request for a room in this long: given up
    ANSWER_MS = 10e3,
    // the waits before the tries to connect again; the last one stays
    GAPS_MS = [500, 1000, 2000, 4000, 8000, 10000],
    // a flag reported too early (the page's clock a little ahead) is reported again after this
    FLAG_AGAIN_MS = 1000,
    // a prover that couldn't say (its worker didn't load, or gave up) is asked again after this
    PROVE_AGAIN_MS = 30e3,
    // a join given up may still reach the server this long after a later one did
    LATE_JOIN_MS = 30e3;
  // the server's close codes after which the page doesn't come back by itself
  const FINAL = { 4001: 'replaced', 4002: 'full', 4004: 'gone', 4005: 'version', 4009: 'error' };
  // the server's codes (server/http-core.js): no letter easily taken for another, so a mistyped one shows
  const CODE_RE = /^[2-9a-hjkmnp-z]{10}$/;

  // The secret keys that give this browser its seats back, by room: the newest SEATS of them, kept for as long as the
  // page is open where they can't be stored. made: this browser made the room, which its server says only once joined
  const STORE = 'chess-video.rooms.v1',
    SEATS = 10;
  function seats(storage) {
    const here = new Map();
    const read = () => {
      try {
        const list = JSON.parse(storage.getItem(STORE));
        return Array.isArray(list)
          ? list.filter((x) => x && typeof x.code === 'string' && typeof x.key === 'string')
          : [];
      } catch (e) {
        return [];
      }
    };
    const write = (list) => {
      try {
        storage.setItem(STORE, JSON.stringify(list.slice(0, SEATS)));
        return true;
      } catch (e) {
        return false;
      }
    };
    const find = (code) => read().find((x) => x.code === code) || here.get(code) || null;
    return {
      get(code) {
        const kept = find(code);
        return kept && kept.key;
      },
      made(code) {
        const kept = find(code);
        return !!kept && !!kept.made;
      },
      // false when it couldn't be stored: a reload loses the seat
      put(code, key, made = false) {
        const seat = made ? { code, key, made } : { code, key };
        here.set(code, seat);
        return write([seat, ...read().filter((x) => x.code !== code)]);
      },
      remove(code) {
        here.delete(code);
        write(read().filter((x) => x.code !== code));
      },
    };
  }

  // url: the room server's ('' when there is none); makeSocket(url): a WebSocket; now(): a time in ms; after(ms, fn):
  // calls fn once after ms, unless the function it returns is called first; seats: seats(storage) above; newKey(): a new
  // secret key; prove(pos, side): a promise of whether side can't mate from pos any more ('unwinnable', or else);
  // onChange(): something in get() changed
  function create({ url, fetch, makeSocket, now, after, seats, newKey, prove, onChange }) {
    let code = null,
      key = null,
      name = '',
      status = 'idle',
      why = null,
      seat = null,
      seatKept = null, // whether the key could be stored (false: a reload loses the seat)
      state = null,
      asked = false, // whether a join of this room has been sent: the server may have it
      offset = 0, // the server's clock less this one's
      conn = null, // the connection: { sock, joined, lastId, ready (the list has all this seat's messages) }
      lateJoin = -Infinity, // until when a join given up may still take the seat from this page's own next connection
      unsent = [], // messages the list doesn't have yet: { id (null until sent), kind, body, own (the player's), at (sent, on this connection) }
      topId = 0, // the last id used
      refused = null,
      tries = 0,
      flagAt = -Infinity,
      full = new Set(), // kinds of report the server has no more room for
      verdicts = new Map(); // what the prover said, by position and side: 'asked', 'proven', 'no' or when to ask again
    const timers = {};
    function wait(what, ms, fn) {
      stop(what);
      timers[what] = after(ms, () => {
        delete timers[what];
        fn();
      });
    }
    function stop(what) {
      if (timers[what]) timers[what]();
      delete timers[what];
    }
    const stopAll = () => Object.keys(timers).forEach(stop);
    const serverNow = () => now() + offset;

    // ---------- the connection ----------
    function connect() {
      stop('retry');
      const me = { sock: null, asked: false, joined: false, lastId: 0, ready: false };
      conn = me;
      try {
        me.sock = makeSocket(`${url.replace(/^http/, 'ws')}/rooms/${code}/ws`);
      } catch (e) {
        return lost(me);
      }
      // events of a connection since replaced or dropped are nobody's business
      const mine =
        (fn) =>
        (...a) => {
          if (conn === me) fn(...a);
        };
      me.sock.onopen = mine(() => {
        me.asked = asked = true;
        send(JSON.stringify({ t: 'join', v: V, key, name, rules: O().RULES, after: state.n }));
      });
      me.sock.onmessage = mine((e) => heard(me, e.data));
      me.sock.onclose = mine((e) => {
        // the seat was taken by this page's own late join, not by another tab (let go once, so two tabs can't fight)
        const own = e.code === 4001 && now() < lateJoin;
        if (own) lateJoin = -Infinity;
        if (FINAL[e.code] && !own) finish(FINAL[e.code]);
        else lost(me);
      });
      wait('answer', ANSWER_MS, () => lost(me));
    }
    function hangUp() {
      const { sock } = conn || {};
      conn = null;
      try {
        if (sock) sock.close();
      } catch (e) {}
    }
    function lost(me) {
      if (conn !== me) return;
      if (me.asked && !me.joined) lateJoin = Infinity;
      hangUp();
      stopAll();
      if (status === 'live') status = 'reconnecting';
      wait('retry', GAPS_MS[Math.min(tries++, GAPS_MS.length - 1)], connect);
      onChange();
    }
    function finish(reason) {
      hangUp();
      stopAll();
      status = 'closed';
      why = reason;
      // there is no seat to come back to
      if (reason === 'gone' || reason === 'full') seats.remove(code);
      onChange();
    }
    function ping() {
      const me = conn;
      if (!me || !me.joined) return;
      send('ping');
      wait('answer', ANSWER_MS, () => lost(me));
      wait('ping', PING_MS, ping);
    }
    function send(text) {
      try {
        conn.sock.send(text);
      } catch (e) {}
    }

    function heard(me, data) {
      // any word shows that the connection works, but only `joined` answers a join
      if (me.joined) stop('answer');
      if (data === 'pong') return void (tries = 0);
      let m;
      try {
        m = JSON.parse(data);
      } catch (e) {
        return;
      }
      if (!m) return;
      if (m.t === 'joined') {
        me.joined = true;
        // it is behind this one on the way, if it is still coming
        if (lateJoin === Infinity) lateJoin = now() + LATE_JOIN_MS;
        me.lastId = m.lastId;
        seat = m.seat;
        offset = m.now - now();
        // this clock may have been changed since the last connection's were sent: they say nothing about it now
        for (const u of unsent) u.at = null;
        status = 'live';
        stop('answer');
        wait('ping', PING_MS, ping);
      } else if (m.t === 'list' && Array.isArray(m.entries) && me.joined) {
        const entries = m.entries.filter(Boolean),
          last = entries[entries.length - 1];
        if (!last) return;
        state = O().add(state, entries);
        // one was missed: joining again brings it
        if (state.n < last.n) return lost(me);
        // no later than an entry of ours was when we sent it: this page's clock may have been put forward since
        for (const e of entries) {
          const u = e.seat === seat && e.id != null && unsent.find((x) => x.id === e.id);
          if (u && u.at != null) offset = Math.min(offset, e.at - u.at);
        }
        // and never earlier than the last entry, whatever that said: the clock may have been put back since we sent it
        offset = Math.max(offset, last.at - now());
      } else if (m.t === 'refused') {
        const x = unsent.find((u) => u.id === m.id);
        if (!x) return;
        unsent = unsent.filter((u) => u !== x);
        if (x.own) refused = { kind: x.kind, body: x.body, why: m.why };
        if (m.why === 'full') full.add(x.kind);
      } else return;
      changed();
    }

    // ---------- the messages ----------
    // After each change: what the list has now, or can't count any more, isn't unsent; the rest goes out, with whatever
    // this page has to report
    function changed() {
      const mine = new Set(state.entries.filter((e) => e.seat === seat && e.id != null).map((e) => e.id));
      unsent = unsent.filter((u) => !(u.id != null && mine.has(u.id)) && !O().stale(state, seat, u));
      if (conn && conn.joined && !conn.ready && (!conn.lastId || mine.has(conn.lastId))) {
        // Back again: until the list held this seat's last counted message, those cut off with the old connection could
        // have been counted. Those left weren't, and go again; one below the last counted needs a new id
        conn.ready = true;
        topId = conn.lastId;
        unsent.forEach(post);
      }
      if (conn && conn.ready) {
        report();
        lookForProofs();
      }
      onChange();
    }
    function post(u) {
      if (u.id == null || u.id <= topId) u.id = topId + 1;
      topId = u.id;
      u.at = now();
      send(JSON.stringify({ t: 'msg', id: u.id, kind: u.kind, body: u.body }));
    }
    function add(kind, body, own = false) {
      const u = { id: null, kind, body, own, at: null };
      unsent = [...unsent, u];
      if (conn && conn.ready) post(u);
    }
    const waiting = (kind) => unsent.some((u) => u.kind === kind);

    function report() {
      for (const { kind, body } of O().duties(state, seat, serverNow())) {
        if (waiting(kind) || full.has(kind)) continue;
        if (kind === 'flag') {
          // (either way: this computer's clock may have been put back since)
          if (Math.abs(now() - flagAt) < FLAG_AGAIN_MS) continue;
          flagAt = now();
        }
        add(kind, body);
      }
      const ms = O().flagIn(state, serverNow());
      if (ms == null || waiting('flag') || full.has('flag')) stop('flag');
      else wait('flag', Math.max(ms, Math.min(FLAG_AGAIN_MS, flagAt + FLAG_AGAIN_MS - now()), 1), changed);
    }

    function lookForProofs() {
      stop('prove');
      if (full.has('proof')) return;
      let again = Infinity;
      for (const { g, j, key: at, side, pos } of O().toProve(state, seat)) {
        const k = at + ' ' + side,
          v = verdicts.get(k);
        if (v === 'proven') {
          const sent = (u) => u.kind === 'proof' && u.body.g === g && u.body.j === j && u.body.side === side;
          if (!unsent.some(sent)) add('proof', { g, j, key: at, side });
        } else if (v > now() && v <= now() + PROVE_AGAIN_MS) again = Math.min(again, v);
        else if (v !== 'asked' && v !== 'no') {
          verdicts.set(k, 'asked');
          const answer = (x) => {
            verdicts.set(k, x === 'unwinnable' ? 'proven' : x === 'winnable' ? 'no' : now() + PROVE_AGAIN_MS);
            if (x !== 'winnable' && conn && conn.ready) changed();
          };
          prove(pos, side).then(answer, answer);
        }
      }
      if (again < Infinity) wait('prove', again - now(), changed);
    }

    // ---------- the page's side ----------
    // A new room: { code }, to be opened, or { err }: 'refused' (the server won't have this setup) or 'unavailable'. Not
    // tried again by itself, as the first try may have made one
    async function make({ name, setup }) {
      if (!url) return { err: 'unavailable' };
      const k = newKey(),
        ctl = new AbortController();
      let given;
      const late = new Promise((done) => (given = after(ANSWER_MS, () => done(null))));
      const ask = async () => {
        const r = await fetch(url + '/rooms', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ v: V, key: k, name, rules: O().RULES, setup }),
          signal: ctl.signal,
        });
        return { status: r.status, body: r.status === 201 ? await r.json() : null };
      };
      const r = await Promise.race([ask().catch(() => null), late]);
      given();
      ctl.abort();
      if (r && (r.status === 400 || r.status === 413)) return { err: 'refused' };
      if (!r || !r.body || !CODE_RE.test(r.body.code)) return { err: 'unavailable' };
      seats.put(r.body.code, k, true);
      return { code: r.body.code };
    }

    // Join a room, as the player this browser was there before or as the second one
    function open(room, { name: n }) {
      hangUp();
      stopAll();
      code = room;
      name = n;
      status = 'joining';
      why = seat = seatKept = refused = null;
      state = O().empty(room);
      unsent = [];
      topId = tries = offset = 0;
      asked = false;
      flagAt = lateJoin = -Infinity;
      full = new Set();
      verdicts = new Map();
      if (!url || !CODE_RE.test(room)) {
        status = 'closed';
        why = url ? 'gone' : 'unavailable';
        return onChange();
      }
      key = seats.get(room) || newKey();
      // stored again even if it was before: the room in use is the last to be dropped for newer ones
      seatKept = seats.put(room, key, seats.made(room));
      connect();
      onChange();
    }

    // The player's message (OnlineCore.body writes its body): false when it can't count, or one like it is on its way
    function say(kind, body) {
      if (!body || seat == null || status === 'closed') return false;
      if (waiting(kind) || O().stale(state, seat, { kind, body })) return false;
      refused = null;
      add(kind, body, true);
      onChange();
      return true;
    }

    // Back online, or the tab shown again: connect now rather than after the wait, or see if the connection still works
    function wake() {
      if (timers.retry) connect();
      else ping();
    }

    function leave() {
      if (status !== 'idle' && status !== 'closed') finish('left');
    }

    // tries: how many connections in a row have failed (while 'joining': the server may not be there)
    const get = () => ({ code, status, why, tries, asked, seat, seatKept, state, unsent, refused, serverNow });
    return { make, open, send: say, wake, leave, get };
  }

  window.OnlineRoom = { STORE, seats, create };
})();
