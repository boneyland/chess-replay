// PGN / analysis / notes → normalized game model for game-video.jsx
(function () {
  const FILES = 'abcdefgh';
  const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR';
  const START_FEN = START + ' w KQkq - 0 1';
  const sqIdx = (s) => (8 - +s[1]) * 8 + (s.charCodeAt(0) - 97);
  const idxSq = (i) => FILES[i % 8] + (8 - Math.floor(i / 8));
  const fx = (i) => i % 8,
    fy = (i) => Math.floor(i / 8);
  const at = (x, y) => (x >= 0 && x < 8 && y >= 0 && y < 8 ? y * 8 + x : -1);
  const colorOf = (p) => (p ? (p === p.toUpperCase() ? 'w' : 'b') : null);

  function fromFen(f) {
    const b = new Array(64).fill(null);
    let i = 0;
    for (const ch of f.split(' ')[0]) {
      if (ch === '/') continue;
      if (/\d/.test(ch)) {
        i += +ch;
        continue;
      }
      b[i++] = ch;
    }
    return b;
  }
  function geo(b, from, to, type) {
    const dx = fx(to) - fx(from),
      dy = fy(to) - fy(from),
      ax = Math.abs(dx),
      ay = Math.abs(dy);
    if (type === 'n') return (ax === 1 && ay === 2) || (ax === 2 && ay === 1);
    if (type === 'k') return Math.max(ax, ay) === 1;
    if (type === 'r' && dx && dy) return false;
    if (type === 'b' && ax !== ay) return false;
    if (type === 'q' && !(dx === 0 || dy === 0 || ax === ay)) return false;
    if (!dx && !dy) return false;
    const sx = Math.sign(dx),
      sy = Math.sign(dy);
    let x = fx(from) + sx,
      y = fy(from) + sy;
    while (x !== fx(to) || y !== fy(to)) {
      if (b[at(x, y)]) return false;
      x += sx;
      y += sy;
    }
    return true;
  }
  function canReach(b, from, to, type, color, ep) {
    const target = b[to];
    if (target && colorOf(target) === color) return false;
    if (type === 'p') {
      const dir = color === 'w' ? -1 : 1,
        dx = fx(to) - fx(from),
        dy = fy(to) - fy(from);
      if (dx === 0 && !target) {
        if (dy === dir) return true;
        return fy(from) === (color === 'w' ? 6 : 1) && dy === 2 * dir && !b[at(fx(from), fy(from) + dir)];
      }
      return Math.abs(dx) === 1 && dy === dir && (!!target || to === ep);
    }
    return geo(b, from, to, type);
  }
  function attacked(b, sq, by) {
    for (let i = 0; i < 64; i++) {
      const p = b[i];
      if (!p || colorOf(p) !== by) continue;
      const t = p.toLowerCase();
      if (t === 'p') {
        if (fy(sq) - fy(i) === (by === 'w' ? -1 : 1) && Math.abs(fx(sq) - fx(i)) === 1) return true;
        continue;
      }
      if (geo(b, i, sq, t)) return true;
    }
    return false;
  }
  // Each castling right's king and rook squares (e1/h1, e1/a1, e8/h8, e8/a8), the one place they are written; CASTLE_LOSS:
  // the rights a move from or to each of those squares takes away
  const CASTLE_HOME = { K: [60, 63], Q: [60, 56], k: [4, 7], q: [4, 0] };
  const CASTLE_LOSS = {};
  for (const [r, sqs] of Object.entries(CASTLE_HOME))
    for (const sq of sqs) CASTLE_LOSS[sq] = (CASTLE_LOSS[sq] || '') + r;
  // Chess960. A position whose castling rights aren't all the standard homes carries rooks: { K?, Q?, k?, q? }, each
  // right's rook square, kept (the same object) for the whole game, so it stays 960 once its rights are gone. There a
  // castle is the king taken onto its own rook (uci king square + rook square); after it the king and rook stand as in
  // standard chess (a-side: king c, rook d; h-side: king g, rook f)
  const rightSide = (r) => (r === 'K' || r === 'k' ? 'h' : 'a');
  const rightOf = (color, side) => (color === 'w' ? (side === 'h' ? 'K' : 'Q') : side === 'h' ? 'k' : 'q');
  // The rook of right r: the right's king stands on its first rank and rooks[r] (if given and holding that side's rook
  // on that side of the king), else the outermost rook of that colour on that side of the king on that rank; -1 if none
  function castleRook(b, r, rooks) {
    const w = r < 'a',
      y = w ? 7 : 0,
      k = b.indexOf(w ? 'K' : 'k'),
      R = w ? 'R' : 'r',
      h = rightSide(r) === 'h';
    if (k < 0 || fy(k) !== y) return -1;
    const ok = (sq) => sq >= 0 && fy(sq) === y && b[sq] === R && (h ? fx(sq) > fx(k) : fx(sq) < fx(k));
    if (rooks && rooks[r] != null && ok(rooks[r])) return rooks[r];
    for (let x = h ? 7 : 0; h ? x > fx(k) : x < fx(k); x += h ? -1 : 1) if (ok(at(x, y))) return at(x, y);
    return -1;
  }
  // the right a castle from → to would use in a 960 position (the king onto its own rook), whether legal or not; null
  // for any other move
  function castleRight(pos, from, to) {
    const p = pos.b[from];
    if (!pos.rooks || !p || tOf(p) !== 'k' || pos.b[to] !== (p === 'K' ? 'R' : 'r') || fy(from) !== fy(to)) return null;
    return rightOf(colorOf(p), fx(to) > fx(from) ? 'h' : 'a');
  }
  function applyMove(pos, from, to, promo) {
    const b = pos.b.slice(),
      p = b[from],
      t = p.toLowerCase(),
      color = colorOf(p);
    let ep = -1,
      epCap = -1;
    if (t === 'p' && to === pos.ep && !b[to]) {
      epCap = at(fx(to), fy(from));
      b[epCap] = null;
    }
    if (t === 'p' && Math.abs(fy(to) - fy(from)) === 2) ep = at(fx(from), (fy(from) + fy(to)) / 2);
    const c960 = castleRight(pos, from, to);
    if (c960) {
      const y = fy(from),
        h = rightSide(c960) === 'h',
        R = b[to];
      b[from] = null;
      b[to] = null;
      b[at(h ? 5 : 3, y)] = R;
      b[at(h ? 6 : 2, y)] = p;
    } else {
      if (!pos.rooks && t === 'k' && Math.abs(fx(to) - fx(from)) === 2) {
        const y = fy(from);
        if (fx(to) === 6) {
          b[at(5, y)] = b[at(7, y)];
          b[at(7, y)] = null;
        } else {
          b[at(3, y)] = b[at(0, y)];
          b[at(0, y)] = null;
        }
      }
      b[to] = promo ? (color === 'w' ? promo.toUpperCase() : promo.toLowerCase()) : p;
      b[from] = null;
    }
    // castling rights go when the king or a rook leaves its square, or a rook is taken there
    let castle = pos.castle == null ? 'KQkq' : pos.castle;
    if (pos.rooks) {
      castle = [...castle]
        .filter((r) => {
          const rk = castleRook(pos.b, r, pos.rooks);
          return !(t === 'k' && r < 'a' === (color === 'w')) && rk !== from && rk !== to;
        })
        .join('');
    } else
      for (const sq of [from, to])
        if (CASTLE_LOSS[sq]) castle = castle.replace(new RegExp(`[${CASTLE_LOSS[sq]}]`, 'g'), '');
    const out = { b, ep, epCap, turn: color === 'w' ? 'b' : 'w', castle };
    if (pos.rooks) out.rooks = pos.rooks;
    return out;
  }
  function toFen(pos) {
    const rows = [];
    for (let y = 0; y < 8; y++) {
      let s = '',
        e = 0;
      for (let x = 0; x < 8; x++) {
        const p = pos.b[y * 8 + x];
        if (p) {
          if (e) {
            s += e;
            e = 0;
          }
          s += p;
        } else e++;
      }
      if (e) s += e;
      rows.push(s);
    }
    return rows.join('/') + ' ' + pos.turn;
  }
  const kingIdx = (b, color) => b.findIndex((p) => p === (color === 'w' ? 'K' : 'k'));
  const inCheck = (b, color) => {
    const k = kingIdx(b, color);
    return k >= 0 && attacked(b, k, color === 'w' ? 'b' : 'w');
  };
  // the squares of the pieces giving check to color's king (none without a king)
  function checkers(b, color) {
    const k = kingIdx(b, color),
      by = color === 'w' ? 'b' : 'w',
      out = [];
    if (k < 0) return out;
    for (let i = 0; i < 64; i++) {
      const p = b[i];
      if (!p || colorOf(p) !== by) continue;
      const t = p.toLowerCase();
      if (t === 'p' ? fy(k) - fy(i) === (by === 'w' ? -1 : 1) && Math.abs(fx(k) - fx(i)) === 1 : geo(b, i, k, t))
        out.push(i);
    }
    return out;
  }
  function hasLegal(pos) {
    for (let i = 0; i < 64; i++) {
      const p = pos.b[i];
      if (!p || colorOf(p) !== pos.turn) continue;
      for (let j = 0; j < 64; j++) {
        if (!canReach(pos.b, i, j, p.toLowerCase(), pos.turn, pos.ep)) continue;
        if (!inCheck(applyMove(pos, i, j, null).b, pos.turn)) return true;
      }
    }
    // a Chess960 castle is a king move onto its rook, which canReach doesn't know; legalMove checks it without SAN, so no recursion
    if (pos.rooks) {
      const k = kingIdx(pos.b, pos.turn);
      if (k >= 0)
        for (const side of ['a', 'h']) {
          const rk = castleRook(pos.b, rightOf(pos.turn, side), pos.rooks);
          if (rk >= 0 && legalMove(pos, k, rk)) return true;
        }
    }
    return false;
  }
  const tOf = (p) => p.toLowerCase();

  const FIGURINE = {
    '♔': 'K',
    '♕': 'Q',
    '♖': 'R',
    '♗': 'B',
    '♘': 'N',
    '♙': '',
    '♚': 'K',
    '♛': 'Q',
    '♜': 'R',
    '♝': 'B',
    '♞': 'N',
    '♟': '',
  };
  function sanToMove(pos, san) {
    if (/^(--|Z0|0000|@@@@)$/.test(san))
      throw new Error(`The game has a null move ("${san}"), which this player can't show`);
    // besides plain SAN: figurines (♘f3), an e.p. suffix, long algebraic (e2-e4, Ng1-f3) and castling with zeros
    let s = san
      .replace(/[♔-♟]/g, (c) => FIGURINE[c])
      .replace(/[+#!?]+$/, '')
      .replace(/e\.p\.$/, '')
      .replace(/[+#]+$/, '');
    s = s.replace(/^([NBRQK]?[a-h][1-8])-([a-h][1-8])/, '$1$2');
    if (/^0-0/.test(s)) s = s.replace(/0/g, 'O');
    const color = pos.turn;
    // castling is checked in full (rights, rook, empty squares, no check on the king's path): a PGN's O-O isn't trusted
    if (/^O-O(-O)?$/.test(s) && pos.rooks) {
      const from = kingIdx(pos.b, color),
        to = castleRook(pos.b, rightOf(color, s.length > 3 ? 'a' : 'h'), pos.rooks);
      if (from < 0 || to < 0 || !legalMove(pos, from, to)) throw new Error(`"${san}" is not a legal move here`);
      return { from, to, promo: null };
    }
    if (/^O-O(-O)?$/.test(s)) {
      const y = color === 'w' ? 7 : 0,
        from = at(4, y),
        to = at(s.length > 3 ? 2 : 6, y);
      if (pos.b[from] !== (color === 'w' ? 'K' : 'k') || !legalMove(pos, from, to))
        throw new Error(`"${san}" is not a legal move here`);
      return { from, to, promo: null };
    }
    const m = s.match(/^([NBRQK])?([a-h])?([1-8])?x?([a-h][1-8])(?:=?([NBRQnbrq]))?$/);
    if (!m) throw new Error(`Can't read the move "${san}"`);
    const type = (m[1] || 'P').toLowerCase(),
      to = sqIdx(m[4]),
      promo = m[5] ? m[5].toLowerCase() : null;
    // a promotion piece only on a pawn reaching the last rank, and there always one
    if (promo ? type !== 'p' || (fy(to) !== 0 && fy(to) !== 7) : type === 'p' && (fy(to) === 0 || fy(to) === 7))
      throw new Error(`"${san}" is not a legal move here`);
    const cands = [];
    for (let i = 0; i < 64; i++) {
      const p = pos.b[i];
      if (!p || colorOf(p) !== color || p.toLowerCase() !== type) continue;
      if (m[2] && FILES[fx(i)] !== m[2]) continue;
      if (m[3] && String(8 - fy(i)) !== m[3]) continue;
      if (!canReach(pos.b, i, to, type, color, pos.ep)) continue;
      if (inCheck(applyMove(pos, i, to, promo).b, color)) continue;
      cands.push(i);
    }
    if (cands.length !== 1) throw new Error(`"${san}" is not a legal move here`);
    return { from: cands[0], to, promo };
  }

  // Games split at a tag line that follows moves, or at the next text after a game's result. A tag line inside a
  // {comment} stays text, and a result inside a comment or a variation ends nothing
  function splitGames(text) {
    const games = [];
    let cur = [],
      inMoves = false,
      ended = false,
      inComment = false,
      depth = 0;
    const flush = () => {
      games.push(cur.join('\n'));
      cur = [];
      inMoves = false;
      ended = false;
      depth = 0; // a variation never closed ends with its game
    };
    const RESULT = /^(?:1-0|0-1|1\/2-1\/2|½-½|\*)$/;
    // a line, or the part of one up to where a game's result is followed by more moves (header-less games on one line)
    const take = (line, hdr, outside) => {
      if ((hdr && inMoves) || (ended && outside.trim())) flush();
      if (outside.trim()) inMoves = true;
      if (depth === 0 && /(?:^|\s)(?:1-0|0-1|1\/2-1\/2|½-½|\*)\s*$/.test(outside)) ended = true;
      cur.push(line);
    };
    text
      .replace(/\r/g, '')
      .split('\n')
      .forEach((whole) => {
        // a line starting with % is PGN's escape: kept with its game, never moves
        if (!inComment && whole[0] === '%') {
          cur.push(whole);
          return;
        }
        let line = whole;
        for (;;) {
          const hdr = !inComment && /^\s*\[\w+\s+".*"\]\s*$/.test(line);
          let outside = '',
            word = '',
            afterResult = false,
            cut = -1;
          if (!hdr) {
            for (let i = 0; i < line.length; i++) {
              const ch = line[i];
              if (inComment) {
                if (ch === '}') inComment = false;
                continue;
              }
              if (ch === '{') {
                inComment = true;
                outside += ' ';
                continue;
              }
              if (ch === ';') break;
              if (ch === '(') depth++;
              else if (ch === ')') depth = Math.max(0, depth - 1);
              else if (depth === 0) {
                if (/\s/.test(ch)) {
                  if (word) afterResult = RESULT.test(word);
                  word = '';
                } else {
                  if (!word && afterResult) {
                    cut = i;
                    break;
                  }
                  word += ch;
                }
                outside += ch;
              }
            }
          }
          if (cut < 0) {
            take(line, hdr, outside);
            break;
          }
          take(line.slice(0, cut).trimEnd(), false, outside);
          line = line.slice(cut);
        }
      });
    if (cur.join('').trim()) games.push(cur.join('\n'));
    return games.filter((g) => /\S/.test(g));
  }
  const NAG = { 1: '!', 2: '?', 3: '!!', 4: '??', 5: '!?', 6: '?!' };
  // the longest game the page opens: each ply costs about 1 KB once replayed, so a pasted or dropped file of millions of
  // plies would take gigabytes; no real game comes near (the longest on record is 269 moves)
  const MAX_PLIES = 6000,
    TOO_LONG = 'That game is longer than 3,000 moves, the most this page opens.';
  function parsePGN(text) {
    const headers = {};
    // a line starting with % is PGN's escape: no part of the game
    // a comment ({…} or ; to the end of the line) is passed over whole, so a tag written inside one stays its text. A tag
    // whose value has a stray quote or ends in a backslash ([Event "The "Big" Match"], [Annotator "C:\"]) is read as the
    // whole line, as splitGames reads it (only where the tag isn't a well-formed one: an indented line of two tags is two)
    const body = text
      .replace(/^%[^\n]*/gm, '')
      .replace(
        /\{[^}]*\}?|;[^\n]*|\[(\w+)\s+"((?:[^"\\]|\\.)*)"\]|^[ \t]*(?!\[\w+\s+"(?:[^"\\]|\\.)*"\])\[(\w+)[ \t]+"(.*)"\][ \t]*$/gm,
        (m, k, v, lk, lv) => {
          if (!k && !lk) return m;
          headers[k || lk] = (k ? v : lv).replace(/\\(["\\])/g, '$1');
          return ' ';
        },
      );
    // ½-½ (ChessBase and some exports) is written 1/2-1/2, so the game's headers (an analysis file's result) carry it too
    if (headers.Result === '½-½') headers.Result = '1/2-1/2';
    // a [FEN] start with Black to move: the first ply is Black's (cutechess evals below are the mover's)
    const black0 = (headers.FEN || '').trim().split(/\s+/)[1] === 'b';
    const plies = [];
    let intro = '',
      depth = 0,
      varPly = -1,
      varSans = null,
      varAt = 0,
      i = 0;
    const addComment = (raw) => {
      if (depth > 0) return;
      const ev = raw.match(/\[%eval\s+([^\]\s]+)/),
        ck = raw.match(/\[%clk\s+([\d:.]+)/);
      // cutechess engine comments: {+0.25/20 1.2s}, {+M5/30 0.8s} (M counts plies), {book}; cutechess
      // stores them for the side that just moved (its whitepov option only fixes engines that report White's view)
      const ae = ev ? null : raw.match(/^\s*([+-]?)(?:(\d+\.\d+)|M(\d+))\/\d+(?:\s+[\d.]+s\b|\s*$)/);
      const txt = (ae ? raw.slice(ae[0].length) : raw)
        .replace(/\[%[^\]]*\]/g, '')
        .replace(/^\s*book\s*$/, '')
        .replace(/\s+/g, ' ')
        .trim();
      const t = plies[plies.length - 1];
      if (!t) {
        if (txt) intro = (intro + ' ' + txt).trim();
        return;
      }
      // an eval or clock that isn't a number ([%eval abc], [%clk .]) is left out
      if (ev) {
        const n = ev[1][0] === '#' ? parseInt(ev[1].slice(1), 10) : Math.round(parseFloat(ev[1]) * 100);
        if (Number.isFinite(n)) t[ev[1][0] === '#' ? 'mate' : 'cp'] = n;
      }
      if (ae) {
        const sign = (ae[1] === '-' ? -1 : 1) * ((plies.length - 1 + (black0 ? 1 : 0)) % 2 ? -1 : 1);
        if (ae[3]) t.mate = sign * Math.ceil(parseInt(ae[3], 10) / 2);
        else t.cp = sign * Math.round(parseFloat(ae[2]) * 100);
      }
      const clk =
        ck &&
        ck[1]
          .split(':')
          .map(Number)
          .reduce((a, x) => a * 60 + x, 0);
      if (Number.isFinite(clk)) t.clk = clk;
      if (txt) t.comment = (t.comment ? t.comment + ' ' : '') + txt;
    };
    while (i < body.length) {
      const ch = body[i];
      if (ch === '{') {
        const j = body.indexOf('}', i);
        addComment(body.slice(i + 1, j < 0 ? body.length : j));
        i = j < 0 ? body.length : j + 1;
        continue;
      }
      if (ch === ';') {
        const j = body.indexOf('\n', i);
        i = j < 0 ? body.length : j + 1;
        continue;
      }
      if (ch === '(') {
        depth++;
        if (depth === 1) {
          varPly = plies.length - 1;
          varSans = [];
          varAt = i;
        }
        i++;
        continue;
      }
      if (ch === ')') {
        if (depth === 1 && varPly >= 0) {
          const P = plies[varPly];
          if (!P.variation) P.variation = varSans;
          // every variation as written, nested ones and comments included, so an annotated PGN keeps them
          (P.vars = P.vars || []).push(body.slice(varAt, i + 1));
        }
        depth = Math.max(0, depth - 1);
        i++;
        continue;
      }
      if (/\s/.test(ch)) {
        i++;
        continue;
      }
      let j = i;
      // a NAG glued to its move (e4$1) is a token of its own
      while (j < body.length && !/[\s{}();]/.test(body[j]) && !(body[j] === '$' && j > i)) j++;
      // a stray } (a comment with a { inside it) has no token: skip it, or the loop never moves on
      if (j === i) {
        i++;
        continue;
      }
      let tok = body.slice(i, j);
      i = j;
      if (/^\$\d+$/.test(tok)) {
        const P = depth === 0 && plies[plies.length - 1],
          n = +tok.slice(1);
        // $1–$6 are the move's mark; the rest ($14 White is slightly better, …) are kept as they are
        if (P) {
          if (NAG[n]) P.mark = NAG[n];
          else (P.nags = P.nags || []).push(n);
        }
        continue;
      }
      tok = tok.replace(/^\d+\.+/, '');
      if (!tok || /^(1-0|0-1|1\/2-1\/2|½-½|\*|e\.p\.[+#]?)$/.test(tok)) continue;
      const mm = tok.match(/^(.*?)([!?]{1,2})?$/);
      if (depth === 0) {
        if (plies.length >= MAX_PLIES) throw new Error(TOO_LONG);
        plies.push({ san: mm[1], mark: mm[2] || null });
      } else if (depth === 1) varSans.push(mm[1]);
    }
    if (depth > 0) throw new Error('A variation isn’t closed: a “(” has no “)” after it.');
    return { headers, plies, intro };
  }
  function parseNotes(text) {
    const out = { plies: {} },
      re = /^[ \t]*\[(\d+|INTRO|RESULT|CONCLUSION)\]/gim,
      keys = [];
    let m;
    while ((m = re.exec(text))) keys.push({ k: m[1].toUpperCase(), s: m.index, e: m.index + m[0].length });
    keys.forEach((k, i) => {
      const txt = text
        .slice(k.e, i + 1 < keys.length ? keys[i + 1].s : text.length)
        .replace(/\s+/g, ' ')
        .trim();
      if (/^\d+$/.test(k.k)) out.plies[+k.k] = txt;
      else out[k.k.toLowerCase()] = txt;
    });
    return out;
  }

  const MARK_CLASS = {
    '?!': 'inaccuracy',
    '?': 'mistake',
    '??': 'blunder',
    '!': 'good',
    '!!': 'brilliant',
    '!?': 'interesting',
  };
  const ENGINE_MARK = { inaccuracy: '?!', mistake: '?', blunder: '??' };
  const MONTHS = 'Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split(' ');
  // a month or day of 00 is an unknown one, as ?? is; with no month, only the year is said
  const fmtDate = (d) => {
    const t = (d || '').replace(/\.00(?=\.|$)/g, '.??'),
      m = t.match(/^(\d{4})\.(\d{2})\.(\d{2})$/),
      month = m && MONTHS[+m[2] - 1];
    return month ? `${+m[3]} ${month} ${m[1]}` : t.replace(/^(\d{4})\.\?\?.*$/, '$1').replace(/\.\?\?/g, '');
  };
  // a clock's time from its seconds: m:ss, with tenths under 20 s (counted in tenths: 9.7 % 1 is a little under 0.7)
  const fmtClock = (s) => {
    s = Math.max(0, s);
    if (s >= 20) return `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
    const t = Math.floor(s * 10 + 1e-6);
    return `0:${String(Math.floor(t / 10)).padStart(2, '0')}.${t % 10}`;
  };
  // the loaded files turned to another game of the PGN: the analysis and the notes were the game before's (notes are
  // matched to moves by number only), so they go
  const pickGame = (files, gameIndex) => ({
    ...files,
    gameIndex,
    analysis: null,
    analysisName: null,
    notes: null,
    notesName: null,
  });
  // the part before the first comma ("Carlsen, Magnus"); a name starting with a comma has its first part that isn't empty
  const surname = (n) =>
    (n || '')
      .split(',')
      .map((x) => x.trim())
      .find(Boolean) || (n || '').trim();
  // who won game M, as { player, verb } for the end card's "Carlsen wins", or null. "You win" for the player who gave no
  // name against Stockfish, whose whole name is You ("You, Xiaozi" is somebody's)
  const winnerOf = (M) => {
    const player = M.result === '1-0' ? M.white : M.result === '0-1' ? M.black : null;
    return player && { player, verb: player.name === 'You' ? 'win' : 'wins' };
  };
  // a game's files' name (Share and export's downloads): the players' surnames, letters of any script, digits, - and _
  // kept (every other run of characters one _, so no path characters), at most 50 characters to leave room for the
  // suffix and the extension within a file system's 255 bytes
  const fileStem = (M) =>
    [...(M.white.short + '_' + M.black.short).normalize('NFC').replace(/[^\p{L}\p{M}\p{N}_-]+/gu, '_')]
      .slice(0, 50)
      .join('');
  const clean = (v) => (v && v !== '?' && v !== '-' ? v : '');

  function classifyFile(name, text) {
    try {
      const j = JSON.parse(text);
      if (j && j.format === 'queen-answers') return 'queen';
      if (j && Array.isArray(j.moves)) return 'analysis';
    } catch (e) {}
    if (
      /_notes\.txt$/i.test(name) ||
      (/^[ \t]*\[(\d+|INTRO|RESULT|CONCLUSION)\]/im.test(text) && !/^[ \t]*\[\w+[ \t]+"/m.test(text))
    )
      return 'notes';
    return 'pgn';
  }

  // the number of the move a ply belongs to (12 for White's and Black's); absPly as moveNo's
  const fullMove = (absPly) => Math.floor(absPly / 2) + 1;
  // "12." for White's ply, "12…" for Black's; absPly counts half-moves from the standard start (Black's first move is 1)
  const moveNo = (absPly) => fullMove(absPly) + (absPly % 2 ? '…' : '.');

  // ---------- FEN and setups ----------
  // A setup is { b, turn, castle, ep, half, full }: b a board (64 squares, 0 = a8), castle the rights in KQkq order ('' for
  // none), ep a square index or -1. Any placement is a setup; setupProblems says what stops it being a position.
  const canCastle = (b, r) => {
    const [k, rk] = CASTLE_HOME[r],
      w = r < 'a';
    return b[k] === (w ? 'K' : 'k') && b[rk] === (w ? 'R' : 'r');
  };
  // the en passant square stands if the pawn that just moved two is in front of it and the squares it crossed are empty
  function epFits(b, turn, ep) {
    const dir = turn === 'w' ? 1 : -1;
    return (
      Math.floor(ep / 8) === (turn === 'w' ? 2 : 5) &&
      !b[ep] &&
      !b[ep - 8 * dir] &&
      b[ep + 8 * dir] === (turn === 'w' ? 'p' : 'P')
    );
  }

  // A FEN's castling field (X-FEN or Shredder-FEN: K/Q the outermost rook on that side of the king, a file letter the
  // rook on that file, in any order) read against board b: { castle: the rights the pieces support in KQkq order, rooks
  // (only when some right isn't the standard king e1/e8 with rook a/h), dropped: the letters left out }
  function readRights(b, field) {
    const rooks = {},
      dropped = [];
    for (const ch of field === '-' ? '' : field) {
      const w = ch < 'a',
        y = w ? 7 : 0,
        k = b.indexOf(w ? 'K' : 'k');
      let r, rk;
      if (/[KQkq]/.test(ch)) {
        r = ch;
        rk = castleRook(b, r);
      } else {
        rk = at(ch.toLowerCase().charCodeAt(0) - 97, y);
        r = k >= 0 && fy(k) === y && fx(rk) !== fx(k) ? rightOf(w ? 'w' : 'b', fx(rk) > fx(k) ? 'h' : 'a') : null;
        if (r && castleRook(b, r, { [r]: rk }) !== rk) r = null;
      }
      if (r && rk >= 0 && rooks[r] === rk) continue; // the same right twice
      if (!r || rk < 0 || r in rooks) {
        dropped.push(ch);
        continue;
      }
      rooks[r] = rk;
    }
    const order = (c) => ('KQkq'.includes(c) ? 'KQkq'.indexOf(c) : 4);
    dropped.sort((a, c) => order(a) - order(c));
    const castle = 'KQkq'
      .split('')
      .filter((r) => r in rooks)
      .join('');
    return stdRights(b, castle, rooks)
      ? { castle, dropped: dropped.join('') }
      : { castle, rooks, dropped: dropped.join('') };
  }
  // whether every right in castle is the standard king e1/e8 with rook a/h (rooks: each right's rook square), so the
  // position plays as standard chess and carries no rooks
  const stdRights = (b, castle, rooks) =>
    [...castle].every((r) => rooks[r] === CASTLE_HOME[r][1] && b[CASTLE_HOME[r][0]] === (r < 'a' ? 'K' : 'k'));
  // A position's or setup's castling field: standard rights in KQkq order where the king and rook are at home; with
  // rooks (960), X-FEN, K/Q where the right's rook is the outermost, else its file letter
  function castleField(b, asked, rooks) {
    if (!rooks)
      return (
        'KQkq'
          .split('')
          .filter((r) => asked.includes(r) && canCastle(b, r))
          .join('') || '-'
      );
    return (
      'KQkq'
        .split('')
        .map((r) => {
          const rk = castleRook(b, r, rooks);
          if (!asked.includes(r) || rk < 0 || (rooks[r] != null && rk !== rooks[r])) return '';
          return rk === castleRook(b, r) ? r : r < 'a' ? FILES[fx(rk)].toUpperCase() : FILES[fx(rk)];
        })
        .join('') || '-'
    );
  }

  // A FEN's text as a setup: the fields after the board optional, rights in any order (X-FEN or Shredder-FEN, so a
  // Chess960 position's setup carries rooks, as a position does). Only malformed text is an error ({ error }); castling
  // rights or an en passant square the pieces don't support are left out of the setup and named in
  // dropped: { castle: the rights left out, ep: whether the square was }
  function readFen(text) {
    const t = String(text == null ? '' : text).trim(),
      f = t.split(/\s+/),
      bad = { error: `That isn't a FEN: ${t.replace(/\s+/g, ' ').slice(0, 80)}` };
    const ranks = f[0].split('/'),
      width = (r) => [...r].reduce((n, c) => n + (/\d/.test(c) ? +c : 1), 0);
    if (f.length > 6 || ranks.length !== 8 || !ranks.every((r) => /^[pnbrqkPNBRQK1-8]+$/.test(r) && width(r) === 8))
      return bad;
    const turn = f[1] || 'w',
      castle = f[2] || '-',
      ep = f[3] || '-',
      half = f[4] || '0',
      full = f[5] || '1';
    if (!/^[wb]$/.test(turn) || !/^\d+$/.test(half) || !/^\d+$/.test(full) || !/^(-|[a-h][1-8])$/.test(ep)) return bad;
    // a move number no game reaches (the longest possible is under 9,000 moves) is a mistake, and past 2^53 not a number;
    // a half-move clock that big would be written back as 1e+21 or Infinity, which no FEN reader takes
    if (+full > 9999 || +half > 9999) return bad;
    if (castle !== '-' && !/^[KQkqA-Ha-h]{1,4}$/.test(castle)) return bad;
    const b = fromFen(f[0]),
      epIdx = ep === '-' ? -1 : sqIdx(ep),
      rr = readRights(b, castle);
    const epOk = epIdx >= 0 && epFits(b, turn, epIdx);
    const setup = { b, turn, castle: rr.castle, ep: epOk ? epIdx : -1, half: +half, full: Math.max(1, +full) };
    if (rr.rooks) setup.rooks = rr.rooks;
    return { setup, dropped: { castle: rr.dropped, ep: epIdx >= 0 && !epOk } };
  }
  const is960 = (pos) => !!(pos && pos.rooks);
  // a PGN's Variant tag says Chess960, by any of its names
  const isVariant960 = (v) => /^(chess ?960|fischer ?r?andom( ?chess)?)$/i.test(String(v || '').trim());
  // The variant a PGN's tags name when the page can't play it by its own rules, else null: no tag, standard chess (as
  // Lichess's From Position is), Chess960, or No Castling from a FEN without castling rights. Every way in asks this
  function refusedVariant(tags) {
    const v = String(tags.Variant || '').trim();
    if (!v || /^(\?|-|standard|normal|chess|from position)$/i.test(v) || isVariant960(v)) return null;
    if (/^no ?castling$/i.test(v) && /^\s*\S+\s+[wb]\s+-(\s|$)/.test(tags.FEN || '')) return null;
    return v;
  }
  const fenIs960 = (fen) => {
    const r = readFen(fen);
    return !r.error && is960(r.setup);
  };

  // Chess960 starts by Scharnagl's numbering (as Lichess and Wikipedia use; 518 is the standard start): the six-field FEN
  // with X-FEN rights KQkq
  const KNIGHTS960 = [
    [0, 1],
    [0, 2],
    [0, 3],
    [0, 4],
    [1, 2],
    [1, 3],
    [1, 4],
    [2, 3],
    [2, 4],
    [3, 4],
  ];
  function backRank960(n) {
    const r = new Array(8).fill(null),
      empty = () => r.map((p, i) => (p ? -1 : i)).filter((i) => i >= 0);
    r[2 * (n % 4) + 1] = 'B';
    n = Math.floor(n / 4);
    r[2 * (n % 4)] = 'B';
    n = Math.floor(n / 4);
    r[empty()[n % 6]] = 'Q';
    n = Math.floor(n / 6);
    const e = empty();
    for (const j of KNIGHTS960[n]) r[e[j]] = 'N';
    empty().forEach((i, j) => {
      r[i] = 'RKR'[j];
    });
    return r.join('');
  }
  const chess960Fen = (n) => {
    const r = backRank960(n);
    return `${r.toLowerCase()}/pppppppp/8/8/8/8/PPPPPPPP/${r} w KQkq - 0 1`;
  };
  // a number from 0 to 959 but 518, uniformly
  const chess960Random = (rand = Math.random) => {
    const k = Math.min(958, Math.max(0, Math.floor(rand() * 959)));
    return k >= 518 ? k + 1 : k;
  };
  let RANKS960 = null;
  // the number of the Chess960 start this FEN's placement is (both back ranks mirrored, pawns on 2 and 7, nothing else), else null
  function chess960Number(fen) {
    if (!RANKS960) {
      RANKS960 = new Map();
      for (let n = 0; n < 960; n++) RANKS960.set(backRank960(n), n);
    }
    const m = /^([a-z]{8})\/pppppppp\/8\/8\/8\/8\/PPPPPPPP\/([A-Z]{8})$/.exec(
      String(fen || '')
        .trim()
        .split(/\s+/)[0],
    );
    return m && m[1] === m[2].toLowerCase() && RANKS960.has(m[2]) ? RANKS960.get(m[2]) : null;
  }

  // two pieces on one rank, file or diagonal with the king: no single move gives both checks
  function inLine(a, c, k) {
    const dx = (k % 8) - (a % 8),
      dy = Math.floor(k / 8) - Math.floor(a / 8),
      ex = (c % 8) - (a % 8),
      ey = Math.floor(c / 8) - Math.floor(a / 8);
    const line = ex === 0 || ey === 0 || Math.abs(ex) === Math.abs(ey);
    return line && dx * ey === dy * ex;
  }
  const SIDE_NAME = { w: 'White', b: 'Black' };
  // What stops the setup being a position, in plain words, each a sentence; [] when it is one
  function setupProblems(s) {
    const out = [],
      count = (p) => s.b.filter((x) => x === p).length;
    for (const [side, K] of [
      ['w', 'K'],
      ['b', 'k'],
    ]) {
      const n = count(K);
      if (n === 0) out.push(`${SIDE_NAME[side]} has no king.`);
      else if (n > 1) out.push(`${SIDE_NAME[side]} has ${n} kings.`);
    }
    // more than a game can give: Stockfish exits on these
    for (const [side, set] of [
      ['w', 'PNBRQK'],
      ['b', 'pnbrqk'],
    ]) {
      const [pawns, n, b, r, q, k] = [...set].map(count),
        all = pawns + n + b + r + q + k,
        promoted = Math.max(0, n - 2) + Math.max(0, b - 2) + Math.max(0, r - 2) + Math.max(0, q - 1),
        gone = 8 - pawns;
      if (all > 16) out.push(`${SIDE_NAME[side]} has ${all} pieces and pawns: a side has at most 16.`);
      if (pawns > 8) out.push(`${SIDE_NAME[side]} has ${pawns} pawns: a side has at most 8.`);
      else if (all <= 16 && promoted > gone)
        out.push(
          `${SIDE_NAME[side]} has ${promoted} promoted piece${promoted === 1 ? '' : 's'}, but ${gone ? `only ${gone} pawn${gone === 1 ? '' : 's'} missing` : 'all 8 of its pawns'}.`,
        );
    }
    s.b.forEach((p, i) => {
      if ((p === 'P' || p === 'p') && (i < 8 || i > 55))
        out.push(`The pawn on ${idxSq(i)} can't stand on the first or last rank.`);
    });
    if (count('K') !== 1 || count('k') !== 1) return out;
    const other = s.turn === 'w' ? 'b' : 'w';
    if (inCheck(s.b, other)) out.push(`${SIDE_NAME[other]} is in check, but it's ${SIDE_NAME[s.turn]}'s turn.`);
    const ch = checkers(s.b, s.turn),
      k = s.b.indexOf(s.turn === 'w' ? 'K' : 'k');
    if (ch.length > 2) out.push(`${SIDE_NAME[s.turn]} is in check from ${ch.length} pieces, which no move can give.`);
    else if (ch.length === 2 && inLine(ch[0], ch[1], k))
      out.push(`${SIDE_NAME[s.turn]} is in check from two pieces in a line, which no move can give.`);
    return out;
  }
  // ---------- evals ----------
  // Evals are centipawns from White's point of view. A mate in N is ±(MATE_CP − MATE_STEP·N), as in Python's _eval_to_cp
  // (a checkmate on the board ±MATE_CP); any eval at least MATE_MIN from zero is a mate score (Python calls MATE_CP − MATE_MIN its MATE_BAND_CP)
  const MATE_CP = 10000,
    MATE_STEP = 10,
    MATE_MIN = 9000;
  const mateCp = (n) => (n > 0 ? 1 : -1) * (MATE_CP - MATE_STEP * Math.abs(n)); // n > 0: White mates
  const isMateCp = (cp) => Math.abs(cp) >= MATE_MIN;
  const mateIn = (cp) => Math.round((MATE_CP - Math.abs(cp)) / MATE_STEP); // the N of a mate score (0 for a checkmate)
  // The one decoder of a stored eval (cp as above; tb: the position's tablebase answer, if it has one): { cp }, { mate }
  // (N moves, a checkmate's ±MATE_CP as 1), or { cp, won: 'w' | 'b' } for a tablebase win with no distance to mate (6 and
  // 7 pieces), which the analysis JSON stores as a mate in 1 (±9990) and which is never shown or weighed as one
  function decodeEval(cp, tb) {
    if (!isMateCp(cp)) return { cp };
    if (tb && !tb.dtm && Math.abs(cp) < MATE_CP) return { cp, won: cp > 0 ? 'w' : 'b' };
    return { mate: Math.sign(cp) * Math.max(1, mateIn(cp)) };
  }
  // Lichess's win chances (−1 to 1) and the drops in them, for the mover, that make a move ?!, ? or ??
  const WIN_K = 0.00368208,
    WIN_DROP = { inaccuracy: 0.1, mistake: 0.2, blunder: 0.3 };
  const winChance = (cp) => 2 / (1 + Math.exp(-WIN_K * cp)) - 1;

  // Can the side to move take en passant (a legal capture on pos.ep)? Only then does a position's key name the square
  // (FIDE's repetition rule, python-chess's epd())
  function epCapturable(pos) {
    if (pos.ep < 0) return false;
    // only a pawn beside the one that moved two, one rank behind the square, can take there
    const pawn = pos.turn === 'w' ? 'P' : 'p',
      row = pos.turn === 'w' ? 8 : -8,
      x = pos.ep % 8;
    for (const dx of [-1, 1]) {
      const from = pos.ep + row + dx;
      if (x + dx >= 0 && x + dx < 8 && pos.b[from] === pawn && legalTargets(pos, from).includes(pos.ep)) return true;
    }
    return false;
  }
  // A position's FEN: castling rights only where the king and rook are still at home ('KQkq' asked where pos records
  // none; a 960 position's in X-FEN, castleField), the en passant square pos records (ep: 'legal', only where a capture
  // there is legal), then `counters` ([half, full]; none gives the four-field form a position's key uses)
  function fullFen(pos, { ep = 'any', counters = [] } = {}) {
    const castle = castleField(pos.b, pos.castle == null ? 'KQkq' : pos.castle, pos.rooks);
    const e = pos.ep >= 0 && (ep !== 'legal' || epCapturable(pos)) ? idxSq(pos.ep) : '-';
    return [toFen(pos), castle, e, ...counters].join(' ');
  }
  // a setup's six-field FEN (a 960 setup's rights in X-FEN)
  const setupFen = (s) => {
    const castle = s.rooks ? castleField(s.b, s.castle, s.rooks) : s.castle || '-';
    return [toFen({ b: s.b, turn: s.turn }), castle, s.ep >= 0 ? idxSq(s.ep) : '-', s.half, s.full].join(' ');
  };

  // A FEN → { pos, ply0, fen }: fen is the six-field form, ply0 the half-moves before the position (so the move
  // number of the next move is moveNo(ply0)). Throws an Error a reader can act on: unlike readFen, rights or an en
  // passant square the pieces don't support are refused, not dropped
  function parseFen(fen) {
    const r = readFen(fen);
    if (r.error) throw new Error(r.error);
    const s = r.setup,
      problems = setupProblems(s);
    if (problems.length) throw new Error(problems[0]);
    if (r.dropped.castle) throw new Error("Castling rights don't match the pieces");
    if (r.dropped.ep) throw new Error("The en passant square doesn't match the pieces");
    return {
      pos: s.rooks
        ? { b: s.b, ep: s.ep, turn: s.turn, castle: s.castle, rooks: s.rooks }
        : { b: s.b, ep: s.ep, turn: s.turn, castle: s.castle },
      ply0: (s.full - 1) * 2 + (s.turn === 'b' ? 1 : 0),
      fen: setupFen(s),
    };
  }

  // The six-field FEN of the position reached by playing `sans` from `startFen`: pos is that position (castling rights
  // and en passant square from it), the half-move clock counted on from the start's, the move number from its ply0
  function fenAfter(startFen, sans, pos) {
    const s = parseFen(startFen);
    return fullFen(pos, {
      counters: [halfMoves(+s.fen.split(' ')[4], sans), fullMove(s.ply0 + sans.length)],
    });
  }
  // the half-move clock after `sans` (standard SAN: a pawn move starts with its file) from `half`: 0 after a capture or
  // pawn move, one more after any other
  const halfMoves = (half, sans) => {
    let n = half || 0;
    for (const san of sans) n = /^[a-h]/.test(san) || san.includes('x') ? 0 : n + 1;
    return n;
  };

  const ends = (N) => ({ intro: (N && N.intro) || '', conclusion: (N && (N.conclusion || N.result)) || '' });
  const SAY_ORDER = ['notes', 'pgn']; // a notes file wins over the PGN's comments

  // the sources of commentary this game has
  const commentarySources = (M) =>
    SAY_ORDER.filter(
      (k) => M.says && (M.says[k].intro || M.says[k].conclusion || M.plies.some((p) => p.says && p.says[k])),
    );

  // the sources the settings t leave on (Settings › Game › Commentary), as withCommentary takes them
  const sayFrom = (t) => ({
    pgn: t.commentPgn !== false,
    notes: t.commentNotes !== false,
    queen: t.commentQueen !== false,
  });
  // M with only the commentary of the sources show leaves on ({ pgn, notes }; a missing key is on)
  function withCommentary(M, show) {
    if (!M.says || SAY_ORDER.every((k) => show[k] !== false)) return M;
    const on = SAY_ORDER.filter((k) => show[k] !== false);
    const first = (f) => {
      for (const k of on) {
        const v = f(k);
        if (v) return v;
      }
      return '';
    };
    return {
      ...M,
      intro: first((k) => M.says[k].intro),
      conclusion: first((k) => M.says[k].conclusion),
      plies: M.plies.map((p) => ({ ...p, comment: p.says ? first((k) => p.says[k]) : p.comment })),
    };
  }

  // text without the words an annotated PGN added after it (annotatedPgn writes the PGN's words, then the note's): the
  // same words alone stay unless whole (the conclusion after the last move, which no PGN comment matches by chance)
  function unsaid(text, added, whole = false) {
    if (!text || !added) return text;
    for (const t of new Set([added, pgnEsc(added)])) {
      if (whole && text === t) return '';
      if (text.endsWith(' ' + t)) return text.slice(0, -t.length - 1);
    }
    return text;
  }

  // chess-animator's engine_lines of an analysis move: [{ move, eval, depth, line }], best first; [] where the file has none
  const engineLinesOf = (am) =>
    am && Array.isArray(am.engine_lines)
      ? am.engine_lines.filter((l) => l && Array.isArray(l.line) && l.line.length)
      : [];
  const engineLinesSan = (am) => engineLinesOf(am).map((l) => l.line);
  // those lines from pos as { k, cp, depth, pv: uci moves }, each cut at its first illegal move; a line that doesn't start legally is left out
  function linesFromSan(pos, ls) {
    const out = [];
    ls.forEach((l) => {
      const pv = [];
      let p = pos;
      for (const san of l.line) {
        try {
          const mv = sanToMove(p, san);
          pv.push(idxSq(mv.from) + idxSq(mv.to) + (mv.promo || ''));
          p = applyMove(p, mv.from, mv.to, mv.promo);
        } catch (e) {
          break;
        }
      }
      if (pv.length) out.push({ k: out.length + 1, cp: l.eval, depth: l.depth, pv });
    });
    return out;
  }

  // moves are compared as written and as standard SAN (a PGN's 0-0 or e2-e4 is the analysis file's O-O or e4)
  const bare = (x) => x.replace(/[+#]/g, '');
  const canon = (p, mv) => sanOf(p, { ...mv, after: applyMove(p, mv.from, mv.to, mv.promo) });

  // The game's plies: each of sans replayed from start (a move that isn't legal throws, with its number), with what the
  // PGN (P), the analysis file (A, its evals where useA) and the notes (NT) say of it
  function replay({ sans, start, P, A, useA, NT }) {
    const ply0 = start.ply0,
      plies = [];
    let pos = start.pos;
    sans.forEach((san, i) => {
      const am = useA && A.moves[i];
      let mv;
      try {
        mv = sanToMove(pos, san);
      } catch (e) {
        throw new Error(`${e.message} (move ${moveNo(ply0 + i)})`);
      }
      const before = pos,
        std = canon(pos, mv);
      if (A && P && am && bare(am.move_san) !== bare(san) && bare(am.move_san) !== bare(std))
        throw new Error(`The analysis file doesn't match this PGN at ply ${i + 1}`);
      pos = applyMove(pos, mv.from, mv.to, mv.promo);
      const pp = P ? P.plies[i] : {};
      const check = inCheck(pos.b, pos.turn);
      const ply = { san: std, uci: idxSq(mv.from) + idxSq(mv.to) + (mv.promo || ''), side: (ply0 + i) % 2 ? 'b' : 'w' };
      ply.checkmate = ply.san.endsWith('#');
      if (check) ply.checkSq = idxSq(kingIdx(pos.b, pos.turn));
      ply.fen = toFen(pos); // placement and side: a key, not a position (castling and en passant are in pos)
      ply.pos = { b: pos.b, turn: pos.turn, castle: pos.castle, ep: pos.ep }; // the whole position after the move
      if (pos.rooks) ply.pos.rooks = pos.rooks;
      ply.capture = (!!before.b[mv.to] && !castleRight(before, mv.from, mv.to)) || pos.epCap >= 0;
      // the position after it from the tablebase (decodeEval: a win with no distance to mate is won, not a mate count)
      if (am && am.tb_after) ply.tb = am.tb_after;
      if (am && am.tb_before) ply.tbBefore = am.tb_before; // its best move and line came from the tablebase
      if (am && typeof am.eval_after === 'number') Object.assign(ply, decodeEval(am.eval_after, ply.tb));
      else if (pp.cp != null) ply.cp = pp.cp;
      else if (pp.mate != null) ply.mate = pp.mate;
      if (ply.checkmate) {
        ply.mate = ply.side === 'w' ? 0.5 : -0.5;
        delete ply.cp;
      }
      const eng = am ? am.classification || '' : '';
      ply.mark = pp.mark || ENGINE_MARK[eng] || null;
      ply.cls = ply.mark ? MARK_CLASS[ply.mark] : eng === 'best' ? 'best' : 'none';
      if (am && am.eval_loss) ply.loss = Math.round(am.eval_loss);
      if (am && am.best_move_uci && am.best_move_uci !== ply.uci) {
        ply.best = { uci: am.best_move_uci, line: am.best_line || [] };
        // the search's other lines (chess-animator's engine_lines, line 1 the best line), each from the position before the move, none starting with the move played
        const more = engineLinesSan(am)
          .slice(1)
          .filter((l) => bare(l[0]) !== bare(san) && bare(l[0]) !== bare(std));
        if (more.length) ply.best.more = more;
      } else if (!useA && pp.variation && pp.variation.length) {
        try {
          const bm = sanToMove(before, pp.variation[0]);
          ply.best = { uci: idxSq(bm.from) + idxSq(bm.to) + (bm.promo || ''), line: pp.variation };
        } catch (e) {}
      }
      // the engine's line from the position after the move, as Lichess shows it: the next move's best line (one search a
      // position, so the same search), or after the last move its short pv_line
      if (am) {
        const an = A.moves[i + 1],
          next = an ? an.best_line : am.pv_line;
        if (next && next.length) ply.next = next;
      }
      // the search's several lines from the position after the move (the next move's engine_lines), as { k, cp, depth, pv: uci }, none when it has one
      if (am && A.moves[i + 1]) {
        const ls = linesFromSan(pos, engineLinesOf(A.moves[i + 1]));
        if (ls.length > 1) ply.nextLines = ls;
      }
      if (am && am.mate_advice) ply.advice = am.mate_advice;
      // the search of the position after the move, as it actually ran
      if (ply.tb) ply.search = { tablebase: true };
      else if (am && am.search_depth_after)
        ply.search = {
          depth: am.search_depth_after,
          maxDepth: am.search_maxdepth_after || am.search_depth_after,
          timeMs: am.search_time_after_ms == null ? null : am.search_time_after_ms,
          nodes: am.search_nodes_after == null ? null : am.search_nodes_after,
        };
      if (pp.clk != null) ply.clk = pp.clk;
      const note = (NT && NT.plies[i + 1]) || '';
      if (pp.vars) ply.pgnVars = pp.vars;
      if (pp.nags) ply.nags = pp.nags;
      // an annotated PGN imported with its notes file: the note (and after the last move the conclusion) it wrote into
      // the PGN's comment is the notes file's, not the PGN's
      const own = unsaid(
        i === sans.length - 1 ? unsaid(pp.comment || '', NT && ends(NT).conclusion, true) : pp.comment || '',
        note,
      );
      ply.pgnComment = own;
      ply.comment = note || own;
      ply.says = { pgn: own, notes: note };
      plies.push(ply);
    });
    return plies;
  }

  // A game with the PGN's evals and no analysis file: its unmarked moves rated by their drop in win chances (Lichess's
  // thresholds), in place. stdStart: the game starts from the standard position (+0.20 before the first move)
  function ratePgnOnly(plies, stdStart) {
    const known = (p) => p && (p.cp != null || (p.mate != null && !p.checkmate)),
      cpv = plyCp;
    plies.forEach((p, i) => {
      const prev = i ? plies[i - 1] : stdStart ? { cp: 20 } : null; // no known eval before a custom start's first move
      if (p.mark || !known(p) || !known(prev) || p.mate != null || prev.mate != null) return;
      const sgn = p.side === 'w' ? 1 : -1;
      const drop = sgn * (winChance(cpv(prev)) - winChance(cpv(p)));
      const mk =
        drop >= WIN_DROP.blunder ? '??' : drop >= WIN_DROP.mistake ? '?' : drop >= WIN_DROP.inaccuracy ? '?!' : null;
      if (mk) {
        p.mark = mk;
        p.cls = MARK_CLASS[mk];
      }
      const loss = Math.round(sgn * (cpv(prev) - cpv(p)));
      if (loss > 0) p.loss = loss;
    });
  }

  // What the PGN's headers (H), else the analysis file (A), say of the game: its players, event, opening, result and
  // engine (useA: the evals are the analysis file's; pgnHasEval: the PGN has its own); plies and start find an opening
  // neither names
  function headersOf({ H, A, useA, pgnHasEval, plies, start }) {
    const eng = useA && A.engine;
    // search as Python's describe_search; one line and one thread (the browser engine) go unsaid
    const search =
      eng &&
      (eng.depth && eng.time_limit
        ? `depth ${eng.depth}, max ${eng.time_limit}s per position`
        : eng.time_limit
          ? `${eng.time_limit}s per position`
          : eng.depth
            ? `depth ${eng.depth}`
            : '');
    const single = eng && eng.lines === 1 && eng.threads === 1;
    const engine = eng
      ? [
          eng.name,
          search,
          !single && eng.lines ? `${eng.lines} line${eng.lines > 1 ? 's' : ''}` : '',
          !single && eng.threads ? `${eng.threads} thread${eng.threads > 1 ? 's' : ''}` : '',
          eng.tablebase ? 'Lichess tablebase' : '',
        ]
          .filter(Boolean)
          .join(' · ')
      : pgnHasEval
        ? 'Evaluations from the PGN'
        : '';
    const player = (side) => {
      const S = side === 'w' ? 'White' : 'Black',
        s = side === 'w' ? 'white' : 'black';
      const name = clean(H[S]) || (A && A[s]) || S;
      return {
        name,
        named: name !== S,
        short: surname(name),
        title: clean(H[S + 'Title']),
        elo: clean(H[S + 'Elo']) || (A && clean(A[s + '_elo'])) || '',
        team: clean(H[S + 'Team']),
        acc: useA && A[s + '_stats'] && A[s + '_stats'].accuracy,
      };
    };
    // ½-½ (ChessBase and some exports) is written 1/2-1/2
    const result = (clean(H.Result) || (A && A.result) || '*').replace(/^½-½$/, '1/2-1/2');
    // the PGN's opening, else the analysis file's, else Lichess's opening book (as AnalysisData.name_opening)
    const known = (n) => clean(n) && n !== 'Unknown';
    let opening = known(H.Opening)
      ? { eco: clean(H.ECO), name: H.Opening }
      : A && known(A.opening_name)
        ? { eco: A.opening_eco || '', name: A.opening_name }
        : null;
    if (!opening && window.Openings && !is960(start.pos)) {
      try {
        opening = window.Openings.book().identify(
          plies.map((p) => p.uci),
          start.fen,
        );
      } catch (e) {}
    }
    if (!opening) opening = { eco: clean(H.ECO), name: '' };
    const round = clean(H.Round) || (A && clean(A.round_num)) || '';
    const site = clean(H.Site) || (A && A.site) || '';
    // Chess.com's PGNs give the game's page in a Link tag (Site is "Chess.com" or empty); Game info shows it after Site
    const link = !/https?:\/\//i.test(site) && /^https?:\/\/\S+$/i.test((H.Link || '').trim()) ? H.Link.trim() : '';
    return {
      white: player('w'),
      black: player('b'),
      event: clean(H.Event) || (A && A.event) || '',
      round,
      site,
      link,
      date: fmtDate(clean(H.Date) || (A && A.date)),
      pgnDate: clean(H.Date) || (A && clean(A.date)) || '',
      eco: opening.eco,
      opening: opening.name,
      result,
      engine,
      engineName: eng ? eng.name || '' : '',
    };
  }

  function buildGame(files) {
    const { pgn, analysis, notes } = files;
    const gameIndex = files.gameIndex || 0;
    let P = null,
      gameCount = 1;
    if (pgn) {
      const games = splitGames(pgn);
      if (!games.length) throw new Error('The PGN has no games');
      gameCount = games.length;
      P = parsePGN(games[Math.min(gameIndex, games.length - 1)]);
    }
    const A = analysis ? (typeof analysis === 'string' ? JSON.parse(analysis) : analysis) : null;
    // commentary layers, lowest priority first: bundled sample notes, user's notes file; each source is
    // kept apart too (ply.says, M.says), so withCommentary can show some of them
    const merge = (ls) =>
      ls.length ? ls.reduce((acc, n) => ({ ...acc, ...n, plies: { ...acc.plies, ...n.plies } }), { plies: {} }) : null;
    const NT = merge([files.sampleNotes, notes].filter(Boolean).map(parseNotes));
    const pgnHasEval = !!P && P.plies.some((p) => p.cp != null || p.mate != null);
    const useA = !!A && !(files.evalSource === 'pgn' && pgnHasEval);
    const H = P ? P.headers : {};
    const odd = refusedVariant(H);
    if (odd)
      throw new Error(
        `That’s a${/^[aeiou]/i.test(odd) ? 'n' : ''} ${odd} game: only standard chess and Chess960 open here.`,
      );
    // a PGN's [FEN] header, else the analysis file's start; both are normalised, so equal starts compare equal
    const start = parseFen(H.FEN || (!P && A && A.start_fen) || START_FEN);
    const ply0 = start.ply0,
      stdStart = start.fen === START_FEN;
    const sans = P ? P.plies.map((p) => p.san) : A ? A.moves.map((m) => m.move_san) : [];
    if (!sans.length) throw new Error('No moves found');
    if (sans.length > MAX_PLIES) throw new Error(TOO_LONG);
    const firstStd = () => {
      try {
        return canon(start.pos, sanToMove(start.pos, sans[0]));
      } catch (e) {
        return sans[0];
      }
    };
    if (
      A &&
      P &&
      A.moves.length &&
      bare(A.moves[0].move_san) !== bare(sans[0]) &&
      bare(A.moves[0].move_san) !== bare(firstStd())
    )
      throw new Error("The analysis file doesn't match this PGN");
    // chess-animator's analysis JSON never has start_fen (its moves come from the PGN's [FEN] board): then the per-ply SAN match and the side to move decide
    if (A && P && A.start_fen && parseFen(A.start_fen).fen !== start.fen)
      throw new Error("The analysis file doesn't match this PGN");
    if (
      A &&
      P &&
      A.moves.length &&
      typeof A.moves[0].is_white_move === 'boolean' &&
      A.moves[0].is_white_move !== (start.pos.turn === 'w')
    )
      throw new Error("The analysis file doesn't match this PGN");

    const plies = replay({ sans, start, P, A, useA, NT });
    if (!useA) ratePgnOnly(plies, stdStart);
    // carry evals forward so the plot has no gaps
    const aStart = useA && A.moves[0] && typeof A.moves[0].eval_before === 'number';
    const first = plies.find((p) => p.cp != null || (p.mate != null && !p.checkmate));
    // the +0.20 first-move edge is the standard start's; a custom start has only its first known eval
    let lastCp = aStart ? A.moves[0].eval_before : stdStart ? 20 : first ? plyCp(first) : 20;
    const evalStart = lastCp,
      evalStartKnown = aStart || stdStart;
    plies.forEach((p) => {
      if (p.cp == null && p.mate == null) p.cpFill = lastCp;
      else lastCp = plyCp(p);
    });
    // the checkmate on the last move is a fact of the game, not an engine eval
    const hasEval = plies.some((p) => p.cp != null || (p.mate != null && !p.checkmate));
    const hasClock = plies.some((p) => p.clk != null);
    // the first period's seconds: 300+2, 40/7200:3600 (40 moves in 7200 s), not a sandclock (*60)
    const tc = (H.TimeControl || '').match(/^(?:\d+\/)?(\d+)/);
    const clockStart = tc
      ? +tc[1]
      : hasClock
        ? Math.ceil(Math.max(plies[0].clk || 0, (plies[1] && plies[1].clk) || 0) / 60) * 60
        : 0;
    const pgnIntro = unsaid((P && P.intro) || '', NT && NT.intro),
      n960 = chess960Number(start.fen);
    return {
      ...headersOf({ H, A, useA, pgnHasEval, plies, start }),
      intro: (NT && NT.intro) || pgnIntro,
      conclusion: ends(NT).conclusion,
      says: { pgn: { intro: pgnIntro, conclusion: '' }, notes: ends(NT) },
      ...(isVariant960(H.Variant) ? { chess960: n960 == null ? true : n960 } : {}),
      start: { fen: start.fen, pos: start.pos },
      ply0,
      plies,
      evalStart,
      evalStartKnown,
      hasEval,
      hasClock,
      clockStart,
      gameCount,
      hasAnalysis: !!A,
      hasNotes: !!notes,
      headers: H,
      evalSource: useA ? 'analysis' : pgnHasEval ? 'pgn' : 'none',
      canChooseSource: !!A && pgnHasEval,
    };
  }

  // a move as the page names it: '3. Nf3!?', '3… Nc6'
  const moveLabel = (M, i) => `${moveNo(M.ply0 + i)} ${M.plies[i].san}${M.plies[i].mark || ''}`;
  // the position before ply i of a game (i = 0: its start), or after the last with i = M.plies.length
  const posAt = (M, i) => (i ? M.plies[i - 1].pos : M.start.pos);
  const plyCp = (p) => (p.mate != null ? Math.sign(p.mate) * MATE_CP : p.cp != null ? p.cp : p.cpFill);

  // Split plies across the timeline sections: opening / middlegame / critical window around the biggest swing / endgame
  function plan(M) {
    const N = M.plies.length;
    let crit = -1;
    if (M.hasEval) {
      let best = 0;
      M.plies.forEach((p, i) => {
        const d = Math.abs(winChance(plyCp(p)) - winChance(i ? plyCp(M.plies[i - 1]) : M.evalStart));
        if (d > best) {
          best = d;
          crit = i;
        }
      });
    }
    if (crit < 0) {
      crit = M.plies.findIndex((p) => p.cls === 'blunder' || p.cls === 'brilliant');
      if (crit < 0) crit = Math.floor(N * 0.65);
    }
    let cs = Math.max(0, crit - 3),
      ce = Math.min(N - 1, crit + 5);
    const oe = Math.round(cs * 0.45) - 1;
    return [
      ['Opening', 0, oe],
      ['Middlegame', oe + 1, cs - 1],
      ['Critical', cs, ce],
      ['Endgame', ce + 1, N - 1],
    ];
  }

  // Per-ply hold times and the resulting scene list. The only padding is LEAD before the first move (the title card
  // fading out) and TAIL after the last; sections follow one another with no gap, so no move holds longer for ending one.
  const KEY_CLS = ['blunder', 'mistake', 'inaccuracy', 'brilliant', 'good', 'interesting'];
  const MAX_TOTAL = 300,
    TITLE = 5,
    OUTRO = 7,
    READ_CAP = 6,
    LEAD = 1.2,
    TAIL = 2.6;
  // a stored setting that isn't a number in range is its default (a string would join instead of add, NaN would end the
  // scene list and the Stage with it)
  const setting = (x, dflt, min) => (typeof x === 'number' && Number.isFinite(x) && x >= min ? x : dflt);
  function timing(M, o) {
    const spm = setting(o.secondsPerMove, 1.6, 0.1),
      hold = setting(o.keyHold, 1.5, 0),
      read = setting(o.readSpeed, 22, 1); // characters a second
    const ranges = plan(M);
    let d = M.plies.map((p) => {
      // reading time for the comment and Queen's sentence together, at most READ_CAP s; on a marked move it stands in
      // for the extra hold, which only a marked move with nothing to read gets
      const chars = (p.comment || '').length + (p.queenText || '').length;
      if (chars) return Math.max(spm, Math.min(READ_CAP, chars / read));
      return KEY_CLS.includes(p.cls) || p.checkmate ? spm + hold * (p.cls === 'blunder' || p.checkmate ? 1.3 : 1) : spm;
    });
    if (o.fastOpening) {
      const [, a, b] = ranges[0];
      for (let i = a; i <= b; i++) if (!M.plies[i].comment && !M.plies[i].mark) d[i] *= 0.55;
    }
    const live = ranges.filter((r) => r[2] >= r[1]);
    const lt = (name) => {
      const gi = live.findIndex((r) => r[0] === name);
      return gi < 0 ? 0 : (gi === 0 ? LEAD : 0) + (gi === live.length - 1 ? TAIL : 0);
    };
    const fixed = TITLE + OUTRO + ranges.reduce((s, r) => s + (r[2] >= r[1] ? lt(r[0]) : 0.1), 0);
    const sum = d.reduce((s, x) => s + x, 0);
    const capped = fixed + sum > MAX_TOTAL;
    if (capped) {
      const k = (MAX_TOTAL - fixed - 0.5) / sum;
      d = d.map((x) => x * k);
    }
    const mv = (i) => fullMove((M.ply0 || 0) + i);
    const DESC = {
      Opening: 'The opening moves',
      Middlegame: 'Middlegame moves leading up to the critical moment',
      Critical: 'The biggest eval swing and the moves around it, with camera push',
      Endgame: 'The rest of the game to the final move',
    };
    const scenes = [{ name: 'Title', dur: TITLE, desc: 'Title card from the PGN headers: players, event, opening' }];
    ranges.forEach(([name, a, b]) => {
      let dur = 0.1;
      if (b >= a) {
        dur = lt(name);
        for (let i = a; i <= b; i++) dur += d[i];
      }
      scenes.push({
        name,
        dur: Math.round(dur * 10) / 10,
        desc: b >= a ? `${DESC[name]} (moves ${mv(a)}–${mv(b)})` : 'Empty for this game',
      });
    });
    scenes.push({ name: 'Outro', dur: OUTRO, desc: 'End card: result, accuracy, engine settings, fade out' });
    return { d, scenes, capped, total: scenes.reduce((s, x) => s + x.dur, 0) };
  }

  // When each ply plays on the timeline (tp) and how long its move animates (md). CUES is each scene's start time.
  const AFTER = { Opening: 'Middlegame', Middlegame: 'Critical', Critical: 'Endgame', Endgame: 'Outro' };
  function schedule(M, CUES, d) {
    const N = M.plies.length,
      tp = new Array(N),
      groups = [];
    let pendingStart = null;
    plan(M).forEach(([name, a, b]) => {
      if (b >= a) {
        groups.push({ a, b, start: pendingStart != null ? pendingStart : CUES[name], end: CUES[AFTER[name]] });
        pendingStart = null;
      } else if (groups.length) groups[groups.length - 1].end = CUES[AFTER[name]];
      else if (pendingStart == null) pendingStart = CUES[name];
    });
    groups.forEach((g, gi) => {
      const lead = gi === 0 ? LEAD : 0,
        tail = gi === groups.length - 1 ? TAIL : 0;
      let tot = 0;
      for (let i = g.a; i <= g.b; i++) tot += d[i];
      const span = g.end - g.start - lead - tail;
      let acc = 0;
      for (let i = g.a; i <= g.b; i++) {
        tp[i] = g.start + lead + (acc / tot) * span;
        acc += d[i];
      }
    });
    const md = tp.map((t, i) => Math.min(0.5, 0.6 * ((i + 1 < N ? tp[i + 1] : t + 1) - t)));
    const blunders = M.plies.map((p, i) => i).filter((i) => M.plies[i].cls === 'blunder');
    return { tp, md, N, blunders };
  }
  // the scene start times the stage derives from timing()'s scenes (engine.jsx)
  function cues(scenes) {
    let start = 0;
    const table = {};
    scenes.forEach((s) => {
      if (!(s.name in table)) table[s.name] = Math.round(start * 1000) / 1000;
      start += s.dur;
    });
    return table;
  }
  // The time at which ply i has settled on the board (its highlight and badge in place, before the next move starts): what
  // a jump to a move shows. i = -1 is the starting position, just before the first move; the last move holds no later than
  // just before the end card. S: schedule(), CUES: cues()
  const settledAt = (S, CUES, i) =>
    i < 0 ? S.tp[0] - 0.3 : i + 1 < S.N ? S.tp[i + 1] - 0.12 : Math.min(S.tp[i] + S.md[i] + 3, CUES.Outro - 0.1);
  // A paused playhead inside a move (its piece sliding, its badge popping or its best-move arrow growing: the 0.9 s after
  // it lands) shows a frame that is neither move. settleTo gives the time to glide to, or null where T already shows a
  // settled board: back to the previous move's settled time, or on to the first moment this move is still, which keeps
  // the rest of its hold for Play. dir: 1 on, -1 back, 0 whichever side of its slide's middle the piece is
  const SETTLE_AFTER = 0.9;
  function settleTo(S, CUES, T, dir = 0) {
    let c = -1;
    for (let i = 0; i < S.N && T >= S.tp[i]; i++) c = i;
    if (c < 0) return null;
    const still = Math.min(S.tp[c] + S.md[c] + SETTLE_AFTER, settledAt(S, CUES, c));
    if (T >= still - 1e-6) return null;
    const on = dir > 0 || (dir === 0 && T - S.tp[c] >= S.md[c] / 2);
    return on ? still : settledAt(S, CUES, c - 1);
  }
  // ---------- the replay at a time T ----------
  // S: schedule(). The last move played by T (-1 before the first)
  function lastPly(T, S) {
    let k = -1;
    for (let i = 0; i < S.N; i++) {
      if (T >= S.tp[i]) k = i;
      else break;
    }
    return k;
  }
  const lerp = (a, b, k) => a + (b - a) * k,
    cl01 = (v) => Math.max(0, Math.min(1, v));
  // the eval after ply i, or the start's (-1)
  const cpOf = (M, i) => (i < 0 ? M.evalStart : plyCp(M.plies[i]));
  // a move on screen for under a second (a short Seconds per move, or a long game squeezed into the video) moves the eval
  // bar and graph at once: their glide would end too late to read
  const QUICK_MOVE = 1;
  const quickMove = (S, c) => c + 1 < S.N && S.tp[c + 1] - S.tp[c] < QUICK_MOVE;
  // The eval bar's and graph's place: { c: the move shown, k: how far its glide from the eval before has come (0 to 1,
  // through ease), cp: the eval there }
  function evalNow(M, T, S, ease) {
    const c = lastPly(T, S);
    if (c < 0) return { c, cp: M.evalStart, k: 1 };
    const k = quickMove(S, c) ? 1 : ease(cl01((T - S.tp[c] - S.md[c] * 0.3) / 0.55));
    return { c, k, cp: lerp(cpOf(M, c - 1), cpOf(M, c), k) };
  }
  // a move's eval as text (White's view): the result it ended the game with, a mate count, or pawns
  function fmtEval(p) {
    if (!p) return '0.00';
    if (p.checkmate) return p.side === 'w' ? '1-0' : '0-1';
    if (p.won) return p.won === 'w' ? '1-0' : '0-1'; // a tablebase win with no distance to mate
    if (p.mate != null) return (p.mate > 0 ? 'M' : '−M') + Math.abs(Math.round(p.mate));
    const v = plyCp(p) / 100;
    return (v > 0.004 ? '+' : v < -0.004 ? '−' : '') + Math.abs(v).toFixed(2);
  }
  // a search's eval as text (tb: its tablebase answer, if it came from one; decodeEval)
  function fmtSf(cp, tb) {
    if (cp == null) return '…';
    const ev = decodeEval(cp, tb);
    if (ev.won) return ev.won === 'w' ? '1-0' : '0-1';
    if (ev.mate != null) return mateIn(cp) === 0 ? (cp > 0 ? '1-0' : '0-1') : (cp > 0 ? 'M' : '−M') + Math.abs(ev.mate);
    return (cp > 0 ? '+' : cp < 0 ? '−' : '') + Math.abs(cp / 100).toFixed(2);
  }
  // ---------- the eval bar over a line ----------
  // A line's score is the eval of the position it starts from: { cp, tb } as decodeEval takes them, or null for none
  // (Queen's). The score of the game's position after ply i (-1: the start), null where no eval says
  function scoreAt(M, i) {
    if (!M.hasEval) return null;
    if (i < 0) return M.evalStartKnown ? { cp: M.evalStart, tb: M.plies[0] && M.plies[0].tbBefore } : null;
    const p = M.plies[i];
    const cp = p.cp != null ? p.cp : p.mate != null ? mateCp(p.mate) : null;
    return cp == null ? null : { cp, tb: p.tb };
  }
  // The line's steps, each with the line's score as it stands after that step (step.score): the same eval all along, a
  // mate counted down by the moves made. steps: the line from its start
  function scoreLine(steps, score) {
    if (!score || score.cp == null || !steps.length) return steps.map((s) => ({ ...s, score: null }));
    const { cp, tb } = score,
      n = decodeEval(cp, tb).mate;
    if (n == null) return steps.map((s) => ({ ...s, score: { cp, tb } }));
    // the plies left to the mate: the side to move makes the last of them, or its opponent does
    const mates = n > 0 ? 'w' : 'b',
      plies = 2 * Math.abs(n) - (steps[0].pos.turn === mates ? 0 : 1);
    return steps.map((s, j) => ({
      ...s,
      score: { cp: mateCp(Math.sign(n) * Math.max(1, Math.ceil((plies - j - 1) / 2))), tb },
    }));
  }
  // the eval bar on a line's step: a checkmate or stalemate on the board, else the line's score, else unknown
  function stepBar({ pos, score }) {
    const at = (cp, txt) => ({ cp, side: cp, txt });
    if (!hasLegal(pos))
      return inCheck(pos.b, pos.turn) ? (pos.turn === 'b' ? at(MATE_CP, '1-0') : at(-MATE_CP, '0-1')) : at(0, '½–½');
    return score ? at(score.cp, fmtSf(score.cp, score.tb)) : at(0, '…');
  }
  // What the eval bar draws in place of the game's evals (evalBar's shape, null for nothing), first to last: preview
  // (the step of a line under the mouse: nothing about the position behind it shows), dead (a dead position's
  // { cp, txt }), tb (the tablebase's), deep (the live eval of the position on the board, once it shows), picked (the
  // step of a line picked from the panel, until or without a search of its own)
  function overBar({ preview, dead, tb, deep, picked } = {}) {
    if (preview) return stepBar(preview);
    const fixed = dead || tb;
    if (fixed) return { cp: fixed.cp, side: fixed.cp, txt: fixed.txt };
    if (deep != null) return { cp: deep, side: deep, txt: fmtSf(deep) };
    return picked ? stepBar(picked) : null;
  }
  // What the eval bar shows: { cp: where the bar stands, txt: its number, side: the eval the number says, whose sign puts
  // it at White's or Black's end }. over: what is drawn instead of the game's evals (overBar)
  function evalBar(M, T, S, over, ease) {
    const drawn = overBar(over);
    if (drawn) return drawn;
    if (!M.hasEval) return { cp: 0, side: 0, txt: '' };
    const { c, cp } = evalNow(M, T, S, ease);
    const shown = c >= 0 ? M.plies[c] : null,
      side = cpOf(M, c);
    // the move's eval at once: the bar glides, its number doesn't count. The number's side and colour go with the
    // number, not with the gliding bar ("+1.20" sat at Black's end for half a second after a move that swung the eval,
    // audit 2026-11-27)
    const txt =
      shown && ((shown.checkmate && T > S.tp[c] + 1) || shown.mate != null || shown.won)
        ? fmtEval(shown)
        : fmtEval({ cp: side });
    return { cp, side, txt };
  }
  // A player's clock (color: 'w' or 'b'): { s: seconds left, active: whether it is running }. It runs down to the time
  // the player's next move left them while that move is awaited (from the last move landing, or just before the first);
  // a clock that move raised (an increment) or doesn't give stands until it is played
  function clockOf(M, color, T, S) {
    const c = lastPly(T, S);
    let own = M.clockStart;
    for (let i = 0; i <= c; i++) if (M.plies[i].side === color && M.plies[i].clk != null) own = M.plies[i].clk;
    const n = c + 1;
    if (n < S.N && M.plies[n].side === color) {
      const t0 = c >= 0 ? S.tp[c] + S.md[c] : S.tp[0] - 0.8,
        t1 = S.tp[n];
      const target = M.plies[n].clk;
      return {
        s: target != null && target < own ? lerp(own, target, cl01((T - t0) / (t1 - t0))) : own,
        active: T > t0 - 0.01,
      };
    }
    return { s: own, active: false };
  }

  // The pieces that moved between two boards one move apart (64 squares, 'N'/'p'/null): [{ from, to }] square indexes,
  // matched by letter, so castles (the rook too, a 960 king-takes-rook one included) and en passant come out right and a
  // promoted pawn moves to its new piece. null when more than one move's worth of squares changed (a jump, a new game)
  function movedPieces(a, b) {
    const changed = [];
    for (let i = 0; i < 64; i++) if (a[i] !== b[i]) changed.push(i);
    if (!changed.length || changed.length > 4) return null;
    const left = changed.filter((i) => a[i]),
      used = new Set(),
      out = [];
    const near = (d, ok) =>
      left
        .filter((s) => s !== d && !used.has(s) && ok(a[s]))
        .sort(
          (x, y) =>
            Math.abs((x >> 3) - (d >> 3)) +
            Math.abs((x & 7) - (d & 7)) -
            Math.abs((y >> 3) - (d >> 3)) -
            Math.abs((y & 7) - (d & 7)),
        )[0];
    const arrived = changed.filter((d) => b[d]);
    // same letter first, then a promotion's pawn (or, stepping back, the pawn it was)
    for (const pass of [
      (d) => (p) => p === b[d],
      (d) => (p) =>
        (p === 'P' || p === 'p') !== (b[d] === 'P' || b[d] === 'p') &&
        (p === p.toUpperCase()) === (b[d] === b[d].toUpperCase()),
    ])
      arrived.forEach((d) => {
        if (out.some((m) => m.to === d)) return;
        const s = near(d, pass(d));
        if (s == null) return;
        used.add(s);
        out.push({ from: s, to: d });
      });
    return out.length ? out : null;
  }
  // Whether a line board that showed was ({ board, prev, upto }: the board, the one a move before it or null, its index in
  // the line) and now shows now took one step along one line: now's board one move on from was's, or back. Checked by
  // the boards themselves, so another line from the same move, a jump or another game is no step
  const sameBoard = (a, b) => a === b || (!!a && !!b && a.every((p, i) => p === b[i]));
  function lineStep(was, now) {
    if (now.upto === was.upto + 1) return sameBoard(now.prev, was.board);
    if (now.upto === was.upto - 1) return sameBoard(now.board, was.prev);
    return false;
  }
  // Seconds of the video to export for plies from..to: from -1 starts on the title card, to N ends after the end card.
  // A move's clip starts just before it is played and ends once it has settled, as the player shows it on a jump.
  // Returns a function of (from, to), so that the schedule is worked out once.
  function clipRange(M, TM) {
    const CUES = cues(TM.scenes),
      S = schedule(M, CUES, TM.d),
      N = S.N;
    return (from, to) => {
      const start = from < 0 ? 0 : Math.max(0, S.tp[from] - 0.3);
      const end = to >= N ? TM.total : settledAt(S, CUES, to);
      return { start, end: Math.max(start, end) };
    };
  }

  // ---------- annotated PGN ----------
  const NB = '\u00a0';
  const NAG_OF = Object.fromEntries(Object.entries(NAG).map(([n, m]) => [m, +n]));
  const pgnEsc = (t) =>
    String(t)
      .replace(/[{}]/g, (c) => (c === '{' ? '(' : ')'))
      .replace(/\s+/g, ' ')
      .trim();
  // a variation as written, on one line: ; comments become { } ones, whitespace collapses (also inside comments)
  function flatVar(raw) {
    let out = '',
      i = 0;
    while (i < raw.length) {
      const ch = raw[i];
      if (ch === '{') {
        const j = raw.indexOf('}', i);
        const e = j < 0 ? raw.length : j;
        out += '{' + pgnEsc(raw.slice(i + 1, e)) + '}';
        i = e + 1;
        continue;
      }
      if (ch === ';') {
        const j = raw.indexOf('\n', i);
        const e = j < 0 ? raw.length : j;
        out += ' {' + pgnEsc(raw.slice(i + 1, e)) + '} ';
        i = e + 1;
        continue;
      }
      out += /\s/.test(ch) ? ' ' : ch;
      i++;
    }
    return out.replace(/ +/g, ' ').replace(/\( /g, '(').replace(/ \)/g, ')').trim();
  }
  // a length as m:ss (the video's, a clip's, an export's), whole seconds floored: 119.6 s is 1:59, never 1:60
  const fmtLen = (x) => {
    const s = Math.max(0, Math.floor(x));
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  };
  // clock as h:mm:ss, keeping tenths (Lichess writes them under 10 s)
  const pgnClk = (s) => {
    const t = Math.round(s * 10) / 10,
      sec = t % 60;
    return `${Math.floor(t / 3600)}:${String(Math.floor(t / 60) % 60).padStart(2, '0')}:${Number.isInteger(t) ? String(sec).padStart(2, '0') : sec.toFixed(1).padStart(4, '0')}`;
  };
  // PGN's move number before a move's SAN, the two kept on one line (NB becomes a space once wrapped): "12." before White's
  // move, "12..." before Black's where one is needed (the first move of a line, after a comment or a variation), else ''
  const pgnMoveNo = (abs, needed) =>
    abs % 2 === 0 ? fullMove(abs) + '.' + NB : needed ? fullMove(abs) + '...' + NB : '';
  // does Black's move after this token need its number again (it closes a comment or a variation)?
  const pgnReopens = (tok) => /[})]$/.test(tok || '');
  // PGN text from tags ([[name, value]]) and movetext tokens (moves, comments, the result): values escaped, the moves
  // wrapped at 80 columns, breaking on spaces, comments included; a line never starts with % (in column 1 it makes an
  // escape line)
  // A PGN's tags for its start (decision 2026-11-13): Variant "Chess960" when the game is labelled one (label: true or
  // its number) or its start has 960 castling rights, even without a number; SetUp and FEN when it's 960 or doesn't
  // start from the standard position. Both PGN writers (annotatedPgn, BoardCore.pgnOf) take them from here
  function setupTags(fen, pos, label) {
    const c = label === true || Number.isInteger(label) || is960(pos);
    return [
      ...(c ? [['Variant', 'Chess960']] : []),
      ...(c || fen !== START_FEN
        ? [
            ['SetUp', '1'],
            ['FEN', fen],
          ]
        : []),
    ];
  }
  function pgnText(tags, toks) {
    const head = tags.map(([k, v]) => `[${k} "${String(v).replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"]`).join('\n');
    const lines = [];
    let cur = '';
    toks
      .join(' ')
      .split(' ')
      .forEach((w) => {
        if (cur && cur.length + 1 + w.length > 80 && w[0] !== '%') {
          lines.push(cur);
          cur = w;
        } else cur = cur ? cur + ' ' + w : w;
      });
    if (cur) lines.push(cur);
    return head + '\n\n' + lines.join('\n').replace(/\u00a0/g, ' ') + '\n';
  }
  // the game as PGN: marks after the moves and the source's other NAGs, evals and clocks as [%eval]/[%clk], the PGN's comments and a
  // notes file's (and Queen's sentence) as comments, the source's variations as written, and with an analysis's evals
  // its line on every move it didn't rate best in place of the source's first variation there; wrapped at 80 columns.
  // raw: the tags and the moves alone (no comments, NAGs, evals, clocks or variations)
  function annotatedPgn(M, { raw = false } = {}) {
    const H = { ...(M.headers || {}) };
    const set = (k, v) => {
      if (!H[k] && v) H[k] = v;
    };
    set('Event', M.event || '?');
    set('Site', M.site || '?');
    set('Date', String(M.pgnDate || '').replace(/-/g, '.') || '????.??.??');
    set('Round', M.round || '?');
    set('White', M.white.named ? M.white.name : '?');
    set('Black', M.black.named ? M.black.name : '?');
    set('WhiteElo', M.white.elo);
    set('BlackElo', M.black.elo);
    set('ECO', M.eco);
    set('Opening', M.opening);
    H.Result = M.result || '*';
    delete H.Variant;
    delete H.SetUp;
    delete H.FEN;
    if (M.start) for (const [k, v] of setupTags(M.start.fen, M.start.pos, M.chess960)) H[k] = v;
    const order = ['Event', 'Site', 'Date', 'Round', 'White', 'Black', 'Result'];
    const keys = order.filter((k) => H[k] != null).concat(Object.keys(H).filter((k) => !order.includes(k)));
    const toks = [];
    // the PGN's own words and a notes file's, the PGN's first (the same words once): a note sits beside the PGN's
    // comment, never in its place
    const both = (pgn, notes, fallback) =>
      (M.says ? [...new Set([pgn, notes].filter(Boolean))] : [fallback].filter(Boolean)).map(pgnEsc);
    const intro = both(M.says && M.says.pgn.intro, M.says && M.says.notes.intro, M.intro);
    if (intro.length && !raw) toks.push(`{${intro.join(' ')}}`);
    M.plies.forEach((p, i) => {
      const abs = (M.ply0 || 0) + i;
      // the mark after the move as it reads (Qb7?!), as Lichess and chess books write it; the other NAGs as $n
      toks.push(
        pgnMoveNo(abs, !i || pgnReopens(toks[toks.length - 1])) + p.san + (raw || !NAG_OF[p.mark] ? '' : p.mark),
      );
      if (raw) return;
      (p.nags || []).forEach((g) => toks.push('$' + g));
      const tags = [];
      if (!p.checkmate && p.mate != null) tags.push(`[%eval #${p.mate}]`);
      else if (!p.checkmate && p.cp != null) tags.push(`[%eval ${(p.cp / 100).toFixed(2)}]`);
      if (p.clk != null) tags.push(`[%clk ${pgnClk(p.clk)}]`);
      const said = p.says ? both(p.says.pgn, p.says.notes) : both(null, null, p.comment);
      const words = tags.concat(said, p.queenText ? [pgnEsc('Queen: ' + p.queenText)] : []);
      if (words.length) toks.push(`{${words.join(' ')}}`);
      // the PGN's own variations as written, and with the analysis's evals (Game › Evaluations from) the engine's line on
      // every move it didn't rate best (the Analysis panel's Best line after the move before), first, in place of the
      // PGN's first variation there (the PGN's better line), so a move never carries two
      let vars = p.pgnVars || [];
      if (M.evalSource === 'analysis' && p.best && p.best.line && p.best.line.length && p.cls !== 'best') {
        const before = posAt(M, i);
        const line = playLine(before, p.best.line);
        const v = line.map((m, j) => pgnMoveNo(abs + j, j === 0) + m.san);
        if (v.length) {
          toks.push('(' + v.join(' ') + ')');
          vars = vars.slice(1);
          // the search's other lines follow, by rank
          (p.best.more || []).forEach((sans) => {
            const o = playLine(before, sans);
            if (o.length) toks.push('(' + o.map((m, j) => pgnMoveNo(abs + j, j === 0) + m.san).join(' ') + ')');
          });
        }
      }
      vars.forEach((v) => toks.push(flatVar(v)));
    });
    if (M.conclusion && !raw) toks.push(`{${pgnEsc(M.conclusion)}}`);
    toks.push(H.Result);
    return pgnText(
      keys.map((k) => [k, H[k]]),
      toks,
    );
  }

  // What a position's Go deeper results keep, given the one kept so far (had, or null) and a newly finished one (r: { cp,
  // depth, pv, lines }): the deepest finished result stands (decisions, 2026-11-08), so a shallower one never replaces
  // it, even with more lines; one as deep replaces it when it brings the several lines (Lines above one) it lacks.
  // Returns had when it stays, else the entry to keep
  function keepDeeper(had, r) {
    const many = (x) => !!(x && x.lines && x.lines.length > 1);
    if (had && !(r.depth > had.depth || (r.depth === had.depth && many(r) && !many(had)))) return had;
    return { cp: r.cp, depth: r.depth, pv: r.pv || [], lines: many(r) ? r.lines : null };
  }

  // The pieces a side has taken and its material edge, from the pieces on the board (left(colour, type)): { taken, pts }
  // for a player bar. taken[t]: how many more of type t the side has than the other (a capture, or a promotion), drawn
  // when above 0; pts: its edge in points. Counted piece by piece, not against a full set: a pawn promoted with the queen
  // still on is a queen more (and a pawn less) for its side, and a position set up with an edge shows it
  const MATERIAL = { q: 9, r: 5, b: 3, n: 3, p: 1 };
  function materialOf(side, left) {
    const opp = side === 'w' ? 'b' : 'w',
      taken = {};
    let pts = 0;
    Object.keys(MATERIAL).forEach((t) => {
      taken[t] = left(side, t) - left(opp, t);
      pts += taken[t] * MATERIAL[t];
    });
    return { taken, pts };
  }

  // M with deeper searches of its positions in place of the analysis's (Go deeper): at(i) is the search of the position
  // after ply i ({ cp, pv: UCI moves }, or null). Its eval goes on ply i; its line on ply i + 1 as the engine's better
  // line there (what the annotated PGN writes), up to 12 plies, none where it starts with the move played (the search
  // agrees with the game). The marks and everything rated from the evals stay the analysis's
  function withSearches(M, at) {
    let any = false;
    const plies = M.plies.slice();
    M.plies.forEach((p, i) => {
      const d = at(i);
      if (!d) return;
      any = true;
      const ev = decodeEval(d.cp, d.tb);
      if (!p.checkmate)
        plies[i] = { ...plies[i], cp: d.cp, mate: ev.mate == null ? null : ev.mate, won: ev.won || null };
      // several lines (Go deeper with Lines above one) replace the analysis's lines of this position
      if (d.lines && d.lines.length > 1) plies[i].nextLines = d.lines;
      else delete plies[i].nextLines;
      const next = M.plies[i + 1];
      if (!next || !d.pv || !d.pv.length) return;
      if (d.pv[0] === next.uci) {
        plies[i + 1] = { ...plies[i + 1], best: null };
        return;
      }
      let pos = p.pos;
      const line = [];
      for (const u of d.pv.slice(0, 12)) {
        const s = stepFromUci(pos, u);
        if (!s) break;
        line.push(s.san);
        pos = s.pos;
      }
      if (!line.length) return;
      const best = { uci: d.pv[0], line };
      const sansOfPv = (pv) => {
        let q = p.pos;
        const out = [];
        for (const u of pv.slice(0, 12)) {
          const s = stepFromUci(q, u);
          if (!s) break;
          out.push(s.san);
          q = s.pos;
        }
        return out;
      };
      const more = (d.lines || [])
        .slice(1)
        .filter((l) => l.pv && l.pv[0] && l.pv[0] !== next.uci)
        .map((l) => sansOfPv(l.pv))
        .filter((l) => l.length);
      if (more.length) best.more = more;
      plies[i + 1] = { ...plies[i + 1], best };
    });
    return any ? { ...M, plies } : M;
  }

  // a game's notes (a notes file's, and the sample's own) as a notes file that parseNotes reads back: [INTRO], [n] for
  // the note after ply n, [CONCLUSION], each with its text on its line (a note is one line), so a note that starts like a
  // key ([RESULT], [12]) is never read as one; '' when the game has none
  function notesText(M) {
    const N = (M.says && M.says.notes) || {},
      out = [];
    if (N.intro) out.push(`[INTRO] ${N.intro}`);
    M.plies.forEach((p, i) => {
      if (p.says && p.says.notes) out.push(`[${i + 1}] ${p.says.notes}`);
    });
    if (N.conclusion) out.push(`[CONCLUSION] ${N.conclusion}`);
    return out.length ? out.join('\n\n') + '\n' : '';
  }

  // a line of SANs played from pos (a ply's pos, or posAt), as steps; it stops at the first move that isn't legal
  function playLine(pos, sans) {
    const out = [];
    for (const raw of sans) {
      const san = String(raw).replace(/^\d+\.+/, '');
      if (!san) continue;
      let mv;
      try {
        mv = sanToMove(pos, san);
      } catch (e) {
        break;
      }
      const std = canon(pos, mv);
      pos = applyMove(pos, mv.from, mv.to, mv.promo);
      const check = inCheck(pos.b, pos.turn);
      out.push({
        san: std,
        uci: idxSq(mv.from) + idxSq(mv.to) + (mv.promo || ''),
        board: pos.b.slice(),
        checkSq: check ? idxSq(kingIdx(pos.b, pos.turn)) : null,
        pos,
      });
    }
    return out;
  }

  // ---------- moves the viewer plays on the board ----------
  // castling rights from the FEN's third field; a FEN without one (the page's own) allows every castle. The en passant
  // field is kept only where a pawn just moved two squares past it (epFits)
  // (a 960 position's rights read as readFen reads them, with its rooks)
  const posFromFen = (fen) => {
    const f = fen.split(' '),
      b = fromFen(fen),
      turn = f[1] || 'w',
      ep = /^[a-h][1-8]$/.test(f[3] || '') ? sqIdx(f[3]) : -1;
    const pos = {
      b,
      ep: ep >= 0 && epFits(b, turn, ep) ? ep : -1,
      turn,
      castle: f[2] == null ? 'KQkq' : f[2].replace('-', ''),
    };
    const rr = f[2] != null && /^[KQkqA-Ha-h]{1,4}$/.test(f[2]) ? readRights(b, f[2]) : null;
    if (!rr) return pos;
    return rr.rooks ? { ...pos, castle: rr.castle, rooks: rr.rooks } : { ...pos, castle: rr.castle };
  };
  // A legal move from `from` to `to` (square indices, 0 = a8), or null. A pawn reaching the last rank becomes `promo`
  // (q, r, b or n; a queen by default).
  function legalMove(pos, from, to, promo = 'q') {
    const p = pos.b[from];
    if (!p || colorOf(p) !== pos.turn || from === to) return null;
    const t = tOf(p),
      color = pos.turn,
      opp = color === 'w' ? 'b' : 'w';
    const alias = castleAlias(pos, from, to);
    if (alias >= 0) {
      const mv = legalMove(pos, from, alias);
      return mv && { ...mv, to: alias };
    }
    if (pos.rooks && castleRight(pos, from, to)) {
      if (!castleOk(pos, from, to)) return null;
    } else if (!pos.rooks && t === 'k' && fy(from) === fy(to) && Math.abs(fx(to) - fx(from)) === 2) {
      const y = color === 'w' ? 7 : 0,
        king = fx(to) === 6;
      if (fy(from) !== y || fx(from) !== 4 || pos.b[at(king ? 7 : 0, y)] !== (color === 'w' ? 'R' : 'r')) return null;
      const right = color === 'w' ? (king ? 'K' : 'Q') : king ? 'k' : 'q';
      if (pos.castle != null && !pos.castle.includes(right)) return null;
      if ((king ? [5, 6] : [1, 2, 3]).some((x) => pos.b[at(x, y)])) return null;
      if ([4, king ? 5 : 3, king ? 6 : 2].some((x) => attacked(pos.b, at(x, y), opp))) return null;
    } else if (!canReach(pos.b, from, to, t, color, pos.ep)) return null;
    const pr = t === 'p' && (fy(to) === 0 || fy(to) === 7) ? promo : null;
    if (pr && !'qrbn'.includes(pr)) return null;
    const after = applyMove(pos, from, to, pr);
    return inCheck(after.b, color) ? null : { from, to, promo: pr, after };
  }
  // In a 960 position whose castle looks standard (king on e of its first rank, the right's rook in the a/h corner), the
  // king's two steps to c or g as a standard engine or FEN writes it: the rook's square (the page's castle, the king
  // taking it), else -1. A 960 position can look standard once a rook has moved, and its FEN then reads as one
  function castleAlias(pos, from, to) {
    const p = pos.b[from];
    if (
      !pos.rooks ||
      !p ||
      tOf(p) !== 'k' ||
      pos.b[to] ||
      fy(from) !== fy(to) ||
      fx(from) !== 4 ||
      Math.abs(fx(to) - fx(from)) !== 2
    )
      return -1;
    const h = fx(to) === 6,
      rk = castleRook(pos.b, rightOf(colorOf(p), h ? 'h' : 'a'), pos.rooks);
    return rk >= 0 && fx(rk) === (h ? 7 : 0) ? rk : -1;
  }
  // Whether the king on `from` taking its own rook on `to` is a legal castle in a 960 position (Chess960's rules): the
  // right held and `to` its rook; every square between the king and its destination and between the rook and its
  // destination empty but for the two; the king's square, path and destination not attacked, looked at with the king
  // and rook lifted (as Stockfish and Lichess do, so a rook shielding the king hides no attack). The check after the
  // move is legalMove's
  function castleOk(pos, from, to) {
    const r = castleRight(pos, from, to);
    if (!r || colorOf(pos.b[from]) !== pos.turn || !(pos.castle == null ? 'KQkq' : pos.castle).includes(r))
      return false;
    if (castleRook(pos.b, r, pos.rooks) !== to) return false;
    const y = fy(from),
      h = rightSide(r) === 'h',
      kTo = h ? 6 : 2,
      rTo = h ? 5 : 3,
      b = pos.b.slice(),
      opp = pos.turn === 'w' ? 'b' : 'w';
    b[from] = null;
    b[to] = null;
    const span = (a, z) => {
      const out = [];
      for (let x = Math.min(a, z); x <= Math.max(a, z); x++) out.push(at(x, y));
      return out;
    };
    if (
      span(fx(from), kTo)
        .concat(span(fx(to), rTo))
        .some((sq) => b[sq])
    )
      return false;
    return !span(fx(from), kTo).some((sq) => attacked(b, sq, opp));
  }
  // the legal castles of the side to move in a 960 position, a-side first: [{ side: 'a' | 'h', step }] (step as userMove's); [] in a standard one
  function castleMoves(pos) {
    if (!pos.rooks) return [];
    const k = kingIdx(pos.b, pos.turn),
      out = [];
    if (k < 0) return out;
    for (const side of ['a', 'h']) {
      const rk = castleRook(pos.b, rightOf(pos.turn, side), pos.rooks),
        step = rk >= 0 ? userMove(pos, k, rk) : null;
      if (step) out.push({ side, step });
    }
    return out;
  }
  // In a 960 position, whether the king dropped from `from` on `to` is a legal castle: { side, ask } or null. On its own
  // castling rook it castles at once (ask: false, as on Lichess); on c or g of its first rank too when the king stands two
  // or more squares away (no king move goes that far), and ask: true from one square away, where a king step could be meant
  function castleTarget(pos, from, to) {
    if (!pos.rooks || from === to || pos.b[from] !== (pos.turn === 'w' ? 'K' : 'k')) return null;
    const ms = castleMoves(pos),
      onRook = ms.find((m) => sqIdx(m.step.uci.slice(2, 4)) === to);
    if (onRook) return { side: onRook.side, ask: false };
    const onDest = ms.find((m) => at(m.side === 'h' ? 6 : 2, fy(from)) === to);
    return onDest ? { side: onDest.side, ask: Math.abs(fx(from) - fx(to)) === 1 } : null;
  }
  const legalTargets = (pos, from) => {
    const out = [];
    for (let to = 0; to < 64; to++) if (legalMove(pos, from, to)) out.push(to);
    return out;
  };
  function sanOf(pos, mv) {
    const p = pos.b[mv.from],
      t = tOf(p),
      cap = !!pos.b[mv.to] || (t === 'p' && mv.to === pos.ep);
    let san;
    const c960 = castleRight(pos, mv.from, mv.to);
    if (c960) san = rightSide(c960) === 'h' ? 'O-O' : 'O-O-O';
    else if (!pos.rooks && t === 'k' && Math.abs(fx(mv.to) - fx(mv.from)) === 2)
      san = fx(mv.to) === 6 ? 'O-O' : 'O-O-O';
    else if (t === 'p')
      san = (cap ? FILES[fx(mv.from)] + 'x' : '') + idxSq(mv.to) + (mv.promo ? '=' + mv.promo.toUpperCase() : '');
    else {
      const others = [];
      for (let i = 0; i < 64; i++) if (i !== mv.from && pos.b[i] === p && legalMove(pos, i, mv.to)) others.push(i);
      const dis = !others.length
        ? ''
        : !others.some((i) => fx(i) === fx(mv.from))
          ? FILES[fx(mv.from)]
          : !others.some((i) => fy(i) === fy(mv.from))
            ? String(8 - fy(mv.from))
            : idxSq(mv.from);
      san = t.toUpperCase() + dis + (cap ? 'x' : '') + idxSq(mv.to);
    }
    if (inCheck(mv.after.b, mv.after.turn)) san += hasLegal(mv.after) ? '+' : '#';
    return san;
  }
  // whether the move from `from` to `to` is legal and promotes, so the viewer picks the piece
  const isPromotion = (pos, from, to) => {
    const mv = legalMove(pos, from, to);
    return !!(mv && mv.promo);
  };
  // The viewer's move as a line step (same shape as playLine's), or null when it isn't legal; promo as legalMove's
  function userMove(pos, from, to, promo) {
    const mv = legalMove(pos, from, to, promo);
    if (!mv) return null;
    const check = inCheck(mv.after.b, mv.after.turn);
    return {
      san: sanOf(pos, mv),
      uci: idxSq(from) + idxSq(mv.to) + (mv.promo || ''),
      board: mv.after.b.slice(),
      checkSq: check ? idxSq(kingIdx(mv.after.b, mv.after.turn)) : null,
      pos: mv.after,
    };
  }

  // The rook's move in the castle `uci` of the position before it: { from, to } as squares, or null when it isn't one. A
  // king taking its own rook is a Chess960 castle (the king lands on c or g, the rook on d or f, by the rook's side); a
  // king two squares along its rank is a standard one
  function castleRookStep(pos, uci) {
    const f = uci.slice(0, 2),
      t = uci.slice(2, 4),
      p = pos.b[sqIdx(f)],
      q = pos.b[sqIdx(t)],
      r = f[1];
    if (p !== 'K' && p !== 'k') return null;
    if (q === (p === 'K' ? 'R' : 'r') && t[1] === r) return { from: t, to: (t > f ? 'f' : 'd') + r };
    if (!q && Math.abs(f.charCodeAt(0) - t.charCodeAt(0)) === 2)
      return t[0] === 'g' ? { from: 'h' + r, to: 'f' + r } : { from: 'a' + r, to: 'd' + r };
    return null;
  }

  // Each piece of the game M's start, with its moves: { id, color, type, home, track: [{ ply, from, to }], captured (the
  // ply it was taken on, else -1), promo: { ply, type } or null }, for the replay board's sliding pieces
  function pieceTracks(M) {
    const board = {},
      pieces = [];
    M.start.pos.b.forEach((ch, i) => {
      if (!ch) return;
      const sq = idxSq(i);
      const p = {
        id: sq,
        color: ch === ch.toUpperCase() ? 'w' : 'b',
        type: ch.toLowerCase(),
        home: sq,
        track: [],
        captured: -1,
        promo: null,
      };
      pieces.push(p);
      board[sq] = p;
    });
    const step = (from, to, i) => {
      const p = board[from];
      if (board[to]) board[to].captured = i;
      board[to] = p;
      delete board[from];
      p.track.push({ ply: i, from, to });
      return p;
    };
    M.plies.forEach((pl, i) => {
      const f = pl.uci.slice(0, 2),
        t = pl.uci.slice(2, 4),
        p = board[f];
      // a pawn's diagonal step to an empty square is en passant; a promoted pawn is that piece now, and takes nothing beside it
      if (p.type === 'p' && !p.promo && f[0] !== t[0] && !board[t]) {
        const epSq = t[0] + f[1];
        if (board[epSq]) {
          board[epSq].captured = i;
          delete board[epSq];
        }
      }
      // a 960 castle is the king taking its own rook: the rook is lifted first, so the king's step captures nothing
      const rook = castleRookStep(i ? M.plies[i - 1].pos : M.start.pos, pl.uci);
      if (rook) {
        const rp = board[rook.from];
        delete board[rook.from];
        const kt = (rook.to[0] === 'f' ? 'g' : 'c') + f[1];
        if (kt === f) p.track.push({ ply: i, from: f, to: kt });
        else step(f, kt, i);
        board[rook.to] = rp;
        rp.track.push({ ply: i, from: rook.from, to: rook.to });
      } else step(f, t, i);
      if (pl.uci.length === 5) p.promo = { ply: i, type: pl.uci[4] };
    });
    return pieces;
  }

  // A SAN move → { pos after it, uci }; throws when it isn't legal
  function applySan(pos, san) {
    const mv = sanToMove(pos, san);
    return { pos: applyMove(pos, mv.from, mv.to, mv.promo), uci: idxSq(mv.from) + idxSq(mv.to) + (mv.promo || '') };
  }
  // A UCI move (e2e4, e7e8n) → { pos after it, san }, or null when it isn't legal
  function applyUci(pos, uci) {
    const m = /^([a-h][1-8])([a-h][1-8])([qrbn])?$/.exec(uci || '');
    if (!m) return null;
    const from = sqIdx(m[1]),
      to = sqIdx(m[2]),
      mv = legalMove(pos, from, to);
    if (!mv) return null;
    const promo = mv.promo ? m[3] || 'q' : null;
    const full = promo === mv.promo ? mv : { from, to: mv.to, promo, after: applyMove(pos, from, mv.to, promo) };
    return { pos: full.after, san: sanOf(pos, full), uci: idxSq(from) + idxSq(mv.to) + (promo || '') };
  }

  // A UCI move as a line step (same shape as userMove's), or null when it isn't legal
  function stepFromUci(pos, uci) {
    const r = applyUci(pos, uci);
    if (!r) return null;
    const check = inCheck(r.pos.b, r.pos.turn);
    return {
      san: r.san,
      uci: r.uci,
      board: r.pos.b.slice(),
      checkSq: check ? idxSq(kingIdx(r.pos.b, r.pos.turn)) : null,
      pos: r.pos,
    };
  }

  // move-number gridlines for the eval plot: multiples of `step` among the absolute move numbers, at their offset in plies from the first move
  function evalTicks(ply0, N) {
    const step = N > 120 ? 20 : 10,
      ticks = [];
    // from the first multiple of step at or after the game's first move
    for (let m = Math.max(step, Math.ceil((ply0 / 2 + 1) / step) * step); 2 * m - ply0 <= N; m += step)
      if (2 * (m - 1) - ply0 >= 0) ticks.push({ m, at: 2 * (m - 1) - ply0 });
    return ticks;
  }
  // A header line cut into text and web links: [{ text, url }], url only on an http(s) address (Lichess and Chess.com put
  // the game's page in Site). Trailing punctuation (.,;:!?) and an unmatched closing bracket stay text
  const links = (text) => {
    const out = [],
      re = /https?:\/\/[^\s<>"']+/gi;
    let at = 0,
      m;
    while ((m = re.exec(text))) {
      // the brackets counted once, then the end moved back a character at a time (a recount per character was quadratic)
      const w = m[0],
        open = (w.match(/\(/g) || []).length;
      let close = (w.match(/\)/g) || []).length,
        e = w.length;
      for (;;) {
        const t = w[e - 1];
        if (/[.,;:!?]/.test(t)) e--;
        else if (t === ')' && open < close) {
          e--;
          close--;
        } else break;
      }
      const u = w.slice(0, e);
      if (u.length <= u.indexOf('//') + 2) continue;
      if (m.index > at) out.push({ text: text.slice(at, m.index) });
      out.push({ text: u, url: u });
      at = m.index + u.length;
      re.lastIndex = at;
    }
    if (at < text.length) out.push({ text: text.slice(at) });
    return out;
  };
  window.ChessCore = {
    START_FEN,
    fileStem,
    winnerOf,
    links,
    splitGames,
    fmtDate,
    fmtClock,
    pickGame,
    fmtLen,
    hasLegal,
    inCheck,
    checkers,
    evalTicks,
    sqName: idxSq,
    canCastle,
    castleRook,
    castleMoves,
    castleTarget,
    castleRookStep,
    pieceTracks,
    is960,
    isVariant960,
    refusedVariant,
    stdRights,
    fenIs960,
    chess960Fen,
    chess960Random,
    chess960Number,
    readFen,
    epFits,
    setupProblems,
    setupFen,
    epCapturable,
    fullFen,
    parseFen,
    fenAfter,
    halfMoves,
    moveNo,
    fullMove,
    moveLabel,
    sqIndex: sqIdx,
    applySan,
    applyUci,
    stepFromUci,
    toFen,
    playLine,
    posAt,
    posFromFen,
    legalTargets,
    isPromotion,
    userMove,
    buildGame,
    withCommentary,
    commentarySources,
    sayFrom,
    classifyFile,
    plan,
    timing,
    schedule,
    cues,
    settledAt,
    settleTo,
    lastPly,
    cpOf,
    evalNow,
    evalBar,
    overBar,
    scoreAt,
    scoreLine,
    fmtEval,
    fmtSf,
    clockOf,
    movedPieces,
    lineStep,
    clipRange,
    MATE_CP,
    MATE_STEP,
    MATE_MIN,
    mateCp,
    isMateCp,
    mateIn,
    decodeEval,
    WIN_K,
    WIN_DROP,
    winChance,
    plyCp,
    pgnClk,
    pgnMoveNo,
    pgnReopens,
    pgnText,
    setupTags,
    annotatedPgn,
    withSearches,
    keepDeeper,
    materialOf,
    notesText,
  };
})();
