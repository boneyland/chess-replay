// Online play: what the page shows of a room (docs/spec/online-play.md): the Game panel's and the invite dialog's words
// and actions, the invite's link, which room the page should be in and what the room's list changes on its board. Pure:
// r is OnlineRoom's get(), and what a list means is OnlineCore's.
// An action is { id, label, primary?, ask? }, ask the question it needs first ({ text, yes, no }).
(function () {
  const B = () => window.BoardCore,
    O = () => window.OnlineCore,
    P = () => window.PlayCore;

  // a move not on the list after this long says that it is being sent
  const SENDING_MS = 600;
  // once either player has sent this many messages in a room, its server starts no new game there (server/room-core.js)
  const NEXT_CAP = 500;
  const UNREACHABLE = 'The game server can’t be reached. Trying again…',
    NOT_HERE = 'Online play isn’t available on this copy of the page.',
    NO_SEAT = 'This browser can’t store your place in the game: if you reload this page, you lose it.';

  // ---------- the invite's link ----------
  const link = (code, href) => `${href.split(/[?#]/)[0]}#join=${code}`;
  // the room a page's fragment names, or null (the letters are online-room.js's CODE_RE)
  function codeIn(hash) {
    const m = /^#join=([2-9a-hjkmnp-z]{10})$/i.exec(hash || '');
    return m ? m[1].toLowerCase() : null;
  }

  // ---------- the Game panel ----------
  const act = (id, label, more) => ({ id, label, ...more });
  const RESIGN = act('resign', 'Resign', { ask: { text: 'Resign this game?', yes: 'Resign', no: 'Keep playing' } }),
    CANCEL = act('cancel', 'Cancel game', {
      ask: {
        text: 'Cancel this game? It ends for both of you, with no result.',
        yes: 'Cancel game',
        no: 'Keep playing',
      },
    }),
    ANALYSE = act('analyse', 'Analyse on the free board'),
    DECLINE = act('decline', 'Decline'),
    RELOAD = act('reload', 'Reload', { primary: true }),
    HERE = act('here', 'Play here', { primary: true });

  const isOver = (b) => !!(b && b.game && b.game.online) && !P().inProgress(b);
  const lastPos = (b) => (b.steps.length ? b.steps[b.steps.length - 1].pos : b.start.pos);
  const side = (s) => (s === 'w' ? 'White' : 'Black');
  const dead = (r) => r.status === 'closed' && (r.why === 'gone' || r.why === 'full');

  // The room's current game as a board to keep, or null while there is none
  function roomBoard(r) {
    const s = r.state;
    return s && r.seat != null && O().game(s) ? O().boardOf(s, s.games.length - 1, r.seat) : null;
  }

  // m:ss, whole seconds rounded up, so it reads 0:01 until the time is there
  function clock(ms) {
    const s = Math.max(0, Math.ceil(ms / 1000));
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  }

  // { head, sub, warn, notice, note, actions, who }. now: this page's clock (the server's time comes from r); board: the
  // game on the page, which is shown as it was kept where the room says nothing of it (not joined yet, or never again).
  // warn: sub is an alert; notice: { text, said, actions, at } or null, said what of the text is announced (the rest
  // ticks), at where the opponent's name (who) stands in it; note: a warning that stays
  function panel(r, now, board = null) {
    const listed = roomBoard(r),
      kept = board && board.game && board.game.online ? board : null;
    let shown = listed || kept;
    if (isOver(kept) && !isOver(listed) && !(listed && listed.game.id !== kept.game.id)) shown = kept;
    else if (listed && dead(r)) shown = P().endOnline(listed, 'gone');
    const view = (head, sub = '', more = {}) => ({
      head,
      sub,
      warn: false,
      notice: null,
      note: null,
      actions: [],
      who: null,
      ...more,
    });
    const live = r.status === 'live',
      connecting = view('Connecting…', r.status === 'joining' && r.tries > 0 ? UNREACHABLE : '');
    if (!shown) return connecting;

    const { game } = shown,
      { you } = game.online,
      them = you === 'w' ? 'b' : 'w',
      who = P().playerName(game, them),
      // {} is the opponent's name
      say = (text, actions = []) => {
        const t = text.replace('{}', () => who);
        return { text: t, said: t, actions, at: text.indexOf('{}') };
      };
    const s = r.state,
      can = listed ? O().can(s, r.seat, r.serverNow()) : null,
      away = live && listed && s.away[1 - r.seat] != null,
      // what the player has sent that the list doesn't have yet
      sent = (kind) => r.unsent.some((u) => u.kind === kind),
      full = r.refused && r.refused.why === 'full' ? r.refused : null;
    const theirs = can && !sent('answer') && !sent('next') ? can.answer : null,
      offering = r.unsent.find((u) => u.kind === 'offer'),
      mine = (listed && s.offers[r.seat]) || (offering && offering.body) || null;

    if (isOver(shown)) {
      const words = game.result ? P().resultText(game.result) : P().endedText(game.online.ended),
        talk = live && isOver(listed);
      let notice = null,
        rematch = talk && can.rematch && !mine && !theirs;
      if (talk && (noMore(s) || (full && (full.kind === 'next' || full.body.what === 'rematch')))) {
        notice = say('This room is full. Make a new invite to play again.');
        rematch = false;
      } else if (talk && away) {
        notice = say('{} has left.');
        rematch = false;
      } else if (talk && theirs)
        notice = say('{} wants a rematch.', [act('playAgain', 'Play again', { primary: true }), DECLINE]);
      else if (talk && mine) notice = say('Rematch offered. Waiting for {}.');
      else if (talk) notice = declined(s, r.seat, say, true);
      const actions = [
        ...(rematch ? [act('rematch', 'Rematch', { primary: true })] : []),
        ...(r.status === 'closed' && r.why === 'replaced' ? [HERE] : []),
        ANALYSE,
      ];
      return view(words.score, words.why, { notice, actions, who });
    }

    const pos = lastPos(shown),
      turn = pos.turn === you ? 'Your move' : `${who} to move`,
      closed = (text, actions) => view(turn, '', { who, notice: say(text, actions) });
    if (r.status === 'closed') {
      if (r.why === 'replaced') return closed('This game is open in another tab.', [HERE]);
      if (r.why === 'unavailable') return closed(NOT_HERE);
      if (r.why === 'version' || r.why === 'error')
        return closed('This page can’t go on with the game as it is. Reload it to try again.', [RELOAD]);
    }
    if (!listed || r.status === 'joining') return connecting;

    const moving = r.unsent.find((u) => u.kind === 'move'),
      claim = can.claimDraw && P().claimable(shown);
    const actions = [
      ...(can.claimDraw && !moving && !sent('claim') ? [act('claimDraw', 'Claim a draw', { primary: true })] : []),
      ...(can.takeback && !mine && !moving ? [act('takeback', 'Ask for a takeback')] : []),
      // as in Play vs human: not before a move, nor where a draw can be claimed
      ...(can.draw && !mine && !can.claimDraw && P().played(shown) && !(theirs && theirs.what === 'draw')
        ? [act('draw', 'Offer a draw')]
        : []),
      ...(can.cancel ? (sent('cancel') ? [] : [CANCEL]) : sent('resign') ? [] : [RESIGN]),
    ];
    const last = shown.steps[shown.steps.length - 1];
    let sub = '';
    if (r.status === 'reconnecting') sub = 'Reconnecting…';
    else if (moving && (moving.at == null || now - moving.at > SENDING_MS)) sub = 'Sending your move…';
    else if (last && last.checkSq) sub = 'Check';
    else if (claim) sub = `${claim === 'repetition' ? 'Threefold repetition' : 'Fifty moves'}: claim a draw`;
    else if (game.clock && !P().begun(shown)) sub = `The clocks start with ${side(pos.turn)}’s first move`;

    let notice = null;
    const claimable = away && can.leftDraw;
    // (the server was told that the game ended, by a page whose rules saw an end that this one's don't)
    if (s.over) notice = say('The other page says this game has ended. Reload this page to catch up.', [RELOAD]);
    else if (theirs && !claimable)
      notice = say(theirs.what === 'draw' ? '{} offers a draw.' : '{} asks to take back their last move.', [
        act('accept', 'Accept', { primary: true }),
        DECLINE,
      ]);
    else if (away) {
      const may = can.leftDraw ? can.leftWin : canWin(shown, you),
        what = may ? 'you can claim the win or call it a draw.' : 'you can call it a draw.',
        lost = '{} has lost the connection.';
      if (claimable)
        notice = say(
          `${lost} ${what[0].toUpperCase() + what.slice(1)}`,
          sent('claim')
            ? []
            : [...(can.leftWin ? [act('claimWin', 'Claim win')] : []), act('claimLeft', 'Call it a draw')],
        );
      else
        notice = {
          ...say(`${lost} If they aren’t back in ${clock(can.leftAt - r.serverNow())}, ${what}`),
          said: say(lost).text,
        };
    } else if (full) notice = say('The room takes no more messages for this game.');
    else if (mine)
      notice = say(mine.what === 'draw' ? 'Draw offered. Waiting for {}.' : 'Takeback asked for. Waiting for {}.');
    else notice = declined(s, r.seat, say, false);
    return view(turn, sub, {
      warn: r.status === 'reconnecting',
      notice,
      note: r.seatKept === false ? NO_SEAT : null,
      actions,
      who,
    });
  }

  // whether this side could still be given the win if the opponent stays away (OnlineCore.can says so only once they
  // have been away long enough)
  const canWin = (b, you) => P().canMate(lastPos(b), you) && !b.game.online.proven[you];

  // whether the room takes no new game: the server refuses one to whoever agrees to it, and doesn't tell the other
  const noMore = (s) =>
    [0, 1].some((seat) => s.entries.filter((e) => e.seat === seat && e.id != null).length >= NEXT_CAP);

  // The last thing that happened, when it was the opponent declining an offer of this seat's; what says nothing to the
  // players (a connection, a proof) is passed over. Once the game is over, only a rematch's: a draw declined before the
  // flag fell is no news under the result
  const QUIET = ['away', 'back', 'proof', 'over', 'flag'];
  const WHAT = { draw: 'the draw', takeback: 'the takeback', rematch: 'the rematch' };
  function declined(s, seat, say, over) {
    const e = [...s.entries].reverse().find((x) => !QUIET.includes(x.kind)),
      no = e && e.kind === 'answer' && e.seat === 1 - seat && e.body && e.body.yes === false,
      offer = no && s.entries.find((x) => x.n === e.body.to && x.kind === 'offer' && x.seat === seat),
      what = offer && offer.body && Object.hasOwn(WHAT, offer.body.what) && WHAT[offer.body.what];
    return what && over === (offer.body.what === 'rematch') ? say(`{} declined ${what}.`) : null;
  }

  // ---------- the invite dialog ----------
  // { text, link, actions, bad, warn, waiting } while the room is made, the invite waits or a link's room is joined.
  // made: null while the room is asked for, true for an invite this browser made, else false or left out; err: what
  // make() gave instead ('none': there is no server); online: the browser's word for it; href: the page's address. bad:
  // text is an error; waiting: closing the dialog would give up an invite whose link is out, so it asks first
  function invite(r, { made, err = null, online = true, href }) {
    const view = (text, more) => ({ text, link: null, actions: [], bad: false, warn: null, waiting: false, ...more }),
      bad = (text, ...actions) => view(text, { bad: true, actions }),
      retry = () =>
        bad(
          'The game server can’t be reached. Check that you’re online, then try again.',
          act('retry', 'Try again', { primary: true }),
        ),
      versions = () =>
        bad(
          'You and your friend have different versions of this page. Reload it on both sides, then make a new invite.',
        );
    if (err === 'none') return bad(NOT_HERE);
    if (err === 'refused') return bad('The server won’t take this position. Start from another one.');
    if (err) return retry();
    if (made === null || !r) return view('Creating the invite…');

    const s = r.state,
      own = made || r.seat === 0;
    if (s && s.broken) return versions();
    if (r.status === 'closed') {
      if (r.why === 'unavailable') return bad(NOT_HERE);
      if (r.why === 'version') return versions();
      if (r.why === 'full') return bad('This game already has two players.');
      if (r.why === 'gone')
        return bad(
          own
            ? 'This invite has expired. Make a new one.'
            : 'This invite has expired or was cancelled. Ask for a new one.',
        );
      if (r.why === 'replaced')
        return bad('This invite is open in another tab.', act('here', 'Use it here', { primary: true }));
      if (r.why === 'error') return bad('The game server refused this page. Reload it, then try again.', RELOAD);
    }
    const joining = r.status === 'joining';
    if (joining && !online) return own ? { ...retry(), link: link(r.code, href), waiting: true } : retry();
    const warn = r.seatKept === false ? NO_SEAT : null,
      trouble = joining && r.tries > 0 ? UNREACHABLE : r.status === 'reconnecting' ? 'Reconnecting…' : '';
    if (!own) return view(trouble || 'Joining…', { warn });
    const send =
      'Send this link to your friend. The game starts when they open it. An unused invite expires after an hour.';
    return view(trouble || send, { link: link(r.code, href), warn, waiting: true });
  }

  // ---------- the board ----------
  // The list's board (next) for the page that shows `shown`: at the step the viewer is on when the moves are the same,
  // or when the only new one is the player's own and the viewer has stepped back since playing it; else at its last move
  function follow(shown, next) {
    const last = next.steps.length - 1,
      n = shown ? shown.steps.length : 0;
    if (
      !shown ||
      !shown.game ||
      shown.game.id !== next.game.id ||
      n > last + 1 ||
      !shown.steps.every((x, i) => x.uci === next.steps[i].uci)
    )
      return B().go(next, last);
    if (n === last + 1) return { ...next, steps: shown.steps, upto: shown.upto, stay: !!shown.stay };
    const back = shown.upto < n - 1 || shown.stay,
      own = n === last && B().pos(B().go(shown, n - 1)).turn === next.game.online.you;
    return B().go(next, back && own ? shown.upto : last);
  }

  // The room this page should be in, or null: the invite's (or a link's being joined), else that of the game on the
  // board, unless the editor covers it or it can't go on. One that is over only with its seat: for a rematch. An invite
  // being given up (closing) doesn't keep a game in progress, whose clock may be running, waiting for its room
  function wanted({ invite: code, closing = false, board, editing, hasSeat }) {
    const o = board && board.game && board.game.online;
    if (code && !(closing && o && !editing && !isOver(board))) return code;
    if (!o || editing || o.ended === 'gone' || o.ended === 'mismatch') return null;
    return isOver(board) && !hasSeat ? null : o.code;
  }

  // Whether the room has the game on the board as its last one: two rooms' games can have the same number
  function isBoards(r, board) {
    const o = board && board.game && board.game.online;
    return !!o && !!r.state && r.seat != null && r.code === o.code && r.state.games.length - 1 === o.g;
  }

  // What the page does with an invite's link (code): 'stay' when it is in that room already, 'cancel first' when an invite
  // of its own waits (waiting), whose dialog asks; else 'join'
  function linkStep({ code, invite: open, waiting, board, editing, hasSeat }) {
    const here = open ? open.code : wanted({ invite: null, board, editing, hasSeat });
    if (here === code) return 'stay';
    return open && waiting ? 'cancel first' : 'join';
  }

  // What the room's list changes on the page: { board, earlier }. board: the one to show, or null for no change: only
  // the invite's room, or that of the game held (the page's board at this moment), has a say, so a late word never
  // replaces a board just opened. A room that can't be joined any more ends the game held, unless My games (kept: its
  // entry's board, or null) has its end from another tab. invite: { code, asks: the link's player has yet to say yes,
  // closing: it was given up }, or null; only one that still stands starts a game. earlier: the room's games before this
  // one, for My games
  function commits(r, held, { invite: inv, kept }) {
    const s = r.state,
      o = held && held.game && held.game.online,
      games = s && r.seat != null ? s.games : [],
      earlier = games.slice(0, -1).map((g, i) => O().boardOf(s, i, r.seat));
    const ours = !!o && o.code === r.code;
    if (dead(r)) {
      const ends = ours && !isOver(held);
      return { board: !ends ? null : kept && isOver(kept) ? kept : P().endOnline(held, 'gone'), earlier };
    }
    const invited = !!inv && !inv.asks && !inv.closing && inv.code === r.code;
    return { board: ours || invited ? roomBoard(r) : null, earlier };
  }

  // Whether no game can come any more of a room being given up: it is closed, or its game, which the other player's join
  // may have started meanwhile, is over (cancelled) or could not start
  const cancelled = (r) => r.status === 'closed' || (!!r.state && !O().can(r.state, r.seat, r.serverNow()).cancel);

  // Whether a link's player who gives up joining (inv, its fresh: they had no seat there before) may have a game by now:
  // the server may have their join, and the friend would be left playing against nobody
  const mayHaveJoined = (r, inv) =>
    !!inv && !!inv.fresh && !inv.asks && inv.code === r.code && r.asked && !cancelled(r);

  window.OnlineView = {
    NEXT_CAP,
    link,
    codeIn,
    panel,
    invite,
    follow,
    wanted,
    isBoards,
    linkStep,
    commits,
    cancelled,
    mayHaveJoined,
  };
})();
