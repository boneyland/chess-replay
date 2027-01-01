// Rooms' lists for the online play tests, written as the server writes them. The page's units (chess-core to online-core)
// are loaded first
const { OnlineCore: O, PlayCore: P, ChessCore: CC } = globalThis;

const CODE = 'abcdefghjk',
  T0 = Date.UTC(2026, 11, 30, 12),
  MIN = 60000,
  SHUFFLE = ['g1f3', 'g8f6', 'f3g1', 'f6g8'];
const setup = (x = {}) => ({ tc: null, side: 'w', fen: CC.START_FEN, ...x });

// A room's list as the server would write it. `at` is ms after the room was made; left out, 1 s after the last entry
class Room {
  constructor(x, { rules = O.RULES, names = ['Ann', 'Ben'] } = {}) {
    this.entries = [];
    this.at = -1000;
    this.ids = [0, 0];
    this.sys('create', 0, { setup: x || setup(), name: names[0], rules: O.RULES });
    this.friend = { name: names[1], rules };
  }
  join(at) {
    return this.sys('join', 1, this.friend, at);
  }
  put(kind, seat, id, body, at) {
    this.at = at == null ? this.at + 1000 : at;
    this.entries.push({ n: this.entries.length + 1, at: T0 + this.at, seat, id, kind, body });
    return this;
  }
  sys(kind, seat, body, at) {
    return this.put(kind, seat, null, body, at);
  }
  msg(seat, kind, body, at) {
    return this.put(kind, seat, ++this.ids[seat], body, at);
  }
  // as that seat's page sends it, from what it has seen
  say(seat, kind, x, at) {
    return this.msg(seat, kind, O.body(this.state, kind, x, seat), at);
  }
  // the moves, each by the side to move
  moves(ucis, at) {
    for (const u of ucis) {
      const s = this.state,
        g = O.game(s),
        turn = lastPos(g.board).turn;
      this.say(O.sideOf(s, 0) === turn ? 0 : 1, 'move', u, at);
    }
    return this;
  }
  get state() {
    return O.replay(CODE, this.entries);
  }
  get board() {
    return O.game(this.state).board;
  }
  get result() {
    return this.board.game.result;
  }
}
const lastPos = (b) => (b.steps.length ? b.steps[b.steps.length - 1].pos : b.start.pos);
const sans = (b) => b.steps.map((s) => s.san).join(' ');
const joined = (x, o) => new Room(x, o).join();

// a proof as that seat's page sends it: the game's last position (or step j's), from which `side` can't mate
const prove = (r, seat, side, { g = r.state.games.length - 1, j, at } = {}) => {
  const b = r.state.games[g].board,
    k = j == null ? b.steps.length - 1 : j,
    pos = k < 0 ? b.start.pos : b.steps[k].pos;
  return r.msg(seat, 'proof', { g, j: k, key: P.positionKey(pos), side }, at);
};

module.exports = { CODE, T0, MIN, SHUFFLE, setup, Room, lastPos, sans, joined, prove };
