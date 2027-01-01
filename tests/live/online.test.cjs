// Online play with two browsers' worth of storage (two contexts), a local build and the room server run on this machine
// (server/test/local.js: `cd server && npm ci --ignore-scripts` once). The server takes a local page only from port 8765:
//   node --test tests/live/online.test.cjs
// LIVE_BROWSERS, LIVE_ONLY, LIVE_SKIP and the browsers' own variables are site.test.cjs's.
const test = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync } = require('child_process');
const fs = require('fs'),
  os = require('os'),
  path = require('path');
const { serve } = require('./serve.cjs');
const { LAUNCH, IPHONE, open, opened, checkErrors, warmUp } = require('./browser.cjs');
const { loadedOn, settled, square } = require('./board.cjs');

const ROOT = path.join(__dirname, '..', '..'),
  OUT = path.join(ROOT, 'tests', 'out', 'live'),
  PORT = 8765;
const BROWSERS = (process.env.LIVE_BROWSERS || 'chromium,firefox').split(',').map((b) => b.trim());
const ONLY = process.env.LIVE_ONLY ? new RegExp(process.env.LIVE_ONLY) : null,
  SKIP = process.env.LIVE_SKIP ? new RegExp(process.env.LIVE_SKIP) : null;
const DESKTOP = { width: 1440, height: 900 };
const WAIT = 15000;
// what the browsers log when the server is down
const DOWN =
  /127\.0\.0\.1:8788|WebSocket|Failed to load resource|NetworkError|Could not connect|due to access control/i;

let site, rooms, dir, startRooms;
test.before(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  execFileSync(process.execPath, [path.join(ROOT, 'build.cjs')], { cwd: ROOT });
  const { start } = await import('../../server/test/local.js');
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rooms-'));
  startRooms = async () => (rooms = await start(dir));
  site = await serve(path.join(ROOT, 'out', 'site'), PORT);
  await startRooms();
});
test.after(async () => {
  if (rooms) await rooms.stop();
  if (site) await site.close();
  if (dir) fs.rmSync(dir, { recursive: true, force: true });
});

// ---------- a player's page ----------
const panel = (p) => p.locator('.part-game');
const dialog = (p) => p.locator('.part-invite-dialog');
const btn = (scope, name) => scope.getByRole('button', { name, exact: true });
// the text of a part of the page once it matches (its line breaks as spaces); an uppercase label reads as it is written
async function says(where, re) {
  const read = async () => (await where.count()) && (await where.first().textContent());
  let text = '';
  for (const end = Date.now() + WAIT; Date.now() < end; await new Promise((r) => setTimeout(r, 50))) {
    text = (await read().catch(() => '')) || '';
    if (re.test(text)) return text;
  }
  assert.fail(`${re} never showed; the last text was: ${text}`);
}
const leftHash = (p) => p.waitForFunction(() => !location.hash, null, { timeout: WAIT });
// the focus on the element with this label or text
const focused = (p, what) =>
  p.waitForFunction((w) => [document.activeElement.ariaLabel, document.activeElement.textContent].includes(w), what, {
    timeout: WAIT,
  });
const gone = (where) => where.waitFor({ state: 'detached', timeout: WAIT });
async function typeName(scope, name) {
  const field = scope.getByLabel('Your name');
  await field.press('ControlOrMeta+a');
  await field.pressSequentially(name);
}
async function menu(p, item) {
  await btn(p, 'Menu').click();
  await btn(p, item).click();
}
// Menu › Play online, up to the link it gives
async function invite(p, { name = 'Ann', tc = 'Off', side = 'White' } = {}) {
  await menu(p, 'Play online');
  const d = p.locator('.part-play-dialog');
  await typeName(d, name);
  await d.getByRole('radio', { name: side, exact: true }).click();
  await d.getByRole('radio', { name: tc, exact: true }).click();
  await btn(d, 'Create invite link').click();
  return linkOf(p);
}
const linkOf = async (p) => {
  await says(dialog(p), /Send this link to your friend/);
  return dialog(p).getByLabel('Invite link').inputValue();
};
async function join(p, name = 'Ben') {
  await typeName(dialog(p), name);
  await btn(dialog(p), 'Join game').click();
}
// a move dragged with the mouse, on a board drawn from Black's side when the player is Black
async function move(p, uci, black = false) {
  await settled(p);
  const r = await p.locator('[title="Drag a piece to try your own move"]').boundingBox(),
    b = { x0: r.x, y0: r.y, sq: r.width / 8 },
    from = square(b, uci.slice(0, 2), black),
    to = square(b, uci.slice(2, 4), black);
  await p.mouse.move(from.x, from.y);
  await p.mouse.down();
  await p.mouse.move((from.x + to.x) / 2, (from.y + to.y) / 2, { steps: 4 });
  await p.mouse.move(to.x, to.y, { steps: 4 });
  await p.mouse.up();
}
const plies = (p) => p.locator('.part-moves [data-ply]').count();
const reached = (p, n) =>
  p.waitForFunction((k) => document.querySelectorAll('.part-moves [data-ply]').length === k, n, { timeout: WAIT });
// the players' names, the top bar's first (under each name stands its clock)
const bars = (p) =>
  p.evaluate(() =>
    ['top', 'bottom'].map((at) => document.querySelector(`.part-player-bar.${at}`).innerText.trim().split('\n')[0]),
  );
const games = (p) => p.evaluate(() => JSON.parse(localStorage.getItem('chess-video.games.v1') || '[]'));
// moves by turns, each seen on both boards; white: White's page
async function play(white, black, ucis, from = 0) {
  for (const [i, uci] of ucis.entries()) {
    const mover = (from + i) % 2 ? black : white;
    await move(mover, uci, mover === black);
    await Promise.all([reached(white, from + i + 1), reached(black, from + i + 1)]);
  }
}

for (const name of BROWSERS)
  test(`${name} · online play`, async (t) => {
    const browser = await LAUNCH[name]();
    t.after(() => browser.close());
    const base = `http://127.0.0.1:${PORT}/`;
    if (name === 'webkit') await warmUp(browser, base);
    const page = async (url = base, opts, size = DESKTOP) => {
      const g = await open(browser, size, opts);
      await g.page.goto(url, { waitUntil: 'load' });
      await loadedOn(g.page);
      return g;
    };
    // two players in a game: a has White
    const pair = async (opts) => {
      const a = await page(),
        link = await invite(a.page, opts),
        b = await page(link);
      await join(b.page);
      await Promise.all([says(panel(a.page), /Your move/), says(panel(b.page), /Ann to move/)]);
      return { a: a.page, b: b.page, link, all: [a, b] };
    };
    const sub = (what, fn) => {
      const skip = ONLY && !ONLY.test(what) ? 'LIVE_ONLY' : SKIP && SKIP.test(what) ? 'LIVE_SKIP' : null;
      return t.test(what, skip ? { skip } : { timeout: 5 * 60000 }, async () => {
        const used = opened.length;
        try {
          await fn();
        } catch (e) {
          for (const [i, g] of opened.slice(used).entries()) {
            await g.page.screenshot({ path: path.join(OUT, `${name}-online-failed-${i}.png`) }).catch(() => {});
            console.log(`${what}: page ${i} logged ${JSON.stringify(g.errors)}`);
          }
          console.log(`the room server's log ends: ${fs.readFileSync(path.join(dir, 'dev.log'), 'utf8').slice(-1000)}`);
          throw e;
        } finally {
          await Promise.all(browser.contexts().map((c) => c.close().catch(() => {})));
        }
        checkErrors(opened.splice(0));
      });
    };
    t.afterEach(() => void opened.splice(0));

    await sub('an invite, a game to mate and a rematch', async () => {
      const { a, b } = await pair({ tc: '5+3' });
      await Promise.all([leftHash(a), leftHash(b)]);
      assert.deepEqual(await bars(a), ['Ben', 'Ann']);
      assert.deepEqual(await bars(b), ['Ann', 'Ben']);
      await play(a, b, ['f2f3', 'e7e5', 'g2g4']);
      for (const p of [a, b]) {
        for (const part of ['eval-bar', 'opening-explorer', 'analysis'])
          assert.equal(await p.locator('.part-' + part).count(), 0, `no ${part} during a game`);
      }
      await a.screenshot({ path: path.join(OUT, name + '-online-a.png') });
      await b.screenshot({ path: path.join(OUT, name + '-online-b.png') });
      await play(a, b, ['d8h4'], 3);
      for (const p of [a, b]) await says(panel(p), /0–1.*Checkmate/s);
      await btn(panel(a), 'Rematch').click();
      await says(panel(b), /Ann wants a rematch/);
      await btn(panel(b), 'Play again').click();
      await Promise.all([says(panel(a), /Ben to move/), says(panel(b), /Your move/)]);
      await play(b, a, ['e2e4', 'e7e5']);
      await btn(panel(b), 'Resign').click();
      await btn(panel(b), 'Resign').click();
      for (const p of [a, b]) {
        await says(panel(p), /0–1.*White resigned/s);
        await menu(p, 'My games');
        const list = p.locator('.part-my-games-dialog');
        await says(list, /White resigned.*Checkmate/s);
        assert.equal(await btn(list, 'Replay').count(), 2);
      }
    });

    await sub('Cancel game asks first', async () => {
      const { a, b } = await pair();
      await play(a, b, ['e2e4']);
      await btn(panel(b), 'Cancel game').click();
      await says(panel(b), /It ends for both of you, with no result/);
      await btn(panel(b), 'Keep playing').click();
      await says(panel(b), /Your move/);
      await says(panel(a), /Ben to move/);
      await btn(panel(b), 'Cancel game').click();
      await btn(panel(b), 'Cancel game').click();
      for (const p of [a, b]) {
        await says(panel(p), /No result.*Game cancelled/is);
        assert.deepEqual(await games(p), []);
      }
      await btn(panel(b), 'Rematch').click();
      await btn(panel(a), 'Play again').click();
      await says(panel(b), /Your move/);
      await play(b, a, ['d2d4']);
    });

    await sub('offers: a draw declined, a takeback accepted, then a draw agreed', async () => {
      const { a, b } = await pair();
      await play(a, b, ['e2e4', 'e7e5']);
      await btn(panel(a), 'Offer a draw').click();
      await says(panel(a), /Draw offered\. Waiting for Ben/);
      await says(panel(b), /Ann offers a draw/);
      await btn(panel(b), 'Decline').click();
      await says(panel(a), /Ben declined the draw/);
      await btn(panel(b), 'Ask for a takeback').click();
      await says(panel(a), /Ben asks to take back their last move/);
      await btn(panel(a), 'Accept').click();
      await Promise.all([reached(a, 1), reached(b, 1)]);
      await says(panel(b), /Your move/);
      await play(a, b, ['c7c5'], 1);
      await btn(panel(a), 'Offer a draw').click();
      await btn(panel(b), 'Accept').click();
      for (const p of [a, b]) await says(panel(p), /½–½/);
    });

    await sub('a step back is kept through an offer, and a move ends it', async () => {
      const { a, b } = await pair();
      await play(a, b, ['e2e4', 'e7e5']);
      // (the move may still be on its way to the room, which makes no difference)
      await b.keyboard.press('ArrowLeft');
      await says(panel(b), /Looking at 1\. e4/);
      await btn(panel(a), 'Offer a draw').click();
      await says(panel(b), /Ann offers a draw.*Looking at 1\. e4/s);
      await move(a, 'g1f3');
      await reached(b, 3);
      assert.doesNotMatch(await says(panel(b), /Your move/), /Looking at/);
    });

    await sub('a reload keeps the seat, waiting and playing', async () => {
      const a = (await page()).page,
        link = await invite(a, { tc: '5+3' });
      assert.equal(a.url(), link);
      await a.reload({ waitUntil: 'load' });
      assert.equal(await linkOf(a), link);
      const b = (await page(link)).page;
      await join(b);
      await says(panel(a), /Your move/);
      await play(a, b, ['e2e4', 'e7e5']);
      // the server tells the other player only after 10 s
      await a.evaluate(() => {
        new MutationObserver(() => {
          if (/lost the connection/.test(document.querySelector('.part-game')?.textContent)) window.__lost = true;
        }).observe(document.body, { subtree: true, childList: true, characterData: true });
      });
      const t0 = Date.now();
      await b.reload({ waitUntil: 'load' });
      await loadedOn(b);
      await says(panel(b), /Ann to move/);
      const quick = Date.now() - t0 < 8000;
      await play(a, b, ['g1f3', 'b8c6'], 2);
      if (quick) assert.equal(await a.evaluate(() => !!window.__lost), false, 'a quick reload is not told');
    });

    await sub('leaving asks, and My games rejoins', async () => {
      const { a, b } = await pair({ tc: '5+3' });
      await play(a, b, ['e2e4', 'e7e5']);
      await menu(b, 'Starting position');
      const ask = b.locator('.part-leave-game-dialog');
      await says(ask, /Your clock keeps running, and after 5 minutes your opponent may claim the win/);
      await btn(ask, 'Keep playing').click();
      assert.equal(await panel(b).count(), 1);
      await menu(b, 'Starting position');
      await btn(ask, 'Leave the game').click();
      await gone(panel(b));
      await says(panel(a), /Ben has lost the connection\. If they aren’t back in \d:\d\d/);
      await play1(a, 'g1f3', 3);
      await menu(b, 'My games');
      const list = b.locator('.part-my-games-dialog');
      await says(list, /In progress.*online · you played Black/s);
      await btn(list, 'Rejoin').click();
      await reached(b, 3);
      await play(a, b, ['b8c6'], 3);
      assert.doesNotMatch(await panel(a).textContent(), /lost the connection/);
    });

    // the buttons only: the server's own times decide whether a claim counts (server/test/page.test.js)
    await sub('an opponent gone for 5 minutes: Claim win and Call it a draw', async () => {
      const { a, b } = await pair();
      await play(a, b, ['e2e4', 'e7e5']);
      await b.context().close();
      await says(panel(a), /Ben has lost the connection\. If they aren’t back in \d:\d\d/);
      assert.equal(await btn(panel(a), 'Claim win').count(), 0);
      await a.evaluate(() => {
        const now = Date.now;
        Date.now = () => now() + 6 * 60e3;
      });
      await btn(panel(a), 'Claim win').waitFor({ timeout: WAIT });
      assert.equal(await btn(panel(a), 'Call it a draw').count(), 1);
      assert.doesNotMatch(await panel(a).textContent(), /back in/);
    });

    await sub('Edit position opened from an online game, and back to it', async () => {
      const { a, b } = await pair();
      await play(a, b, ['e2e4', 'e7e5']);
      const fen = b.getByRole('textbox', { name: 'FEN' });
      const stays = async () => {
        await fen.waitFor({ timeout: WAIT });
        await b.waitForTimeout(1000);
        assert.equal(await fen.count(), 1, 'the editor stays');
      };
      await menu(b, 'Edit position');
      await btn(b.locator('.part-leave-game-dialog'), 'Leave the game').click();
      await stays();
      await btn(b, 'Cancel').click();
      await reached(b, 2);
      await play(a, b, ['g1f3', 'b8c6'], 2);
      // a game that is over, too
      await btn(panel(a), 'Resign').click();
      await btn(panel(a), 'Resign').click();
      await says(panel(b), /White resigned/);
      await menu(b, 'Edit position');
      await stays();
    });

    // left open, Start game there would leave the rematch without a question
    await sub('a rematch that starts closes the dialog open over it', async () => {
      const { a, b } = await pair();
      await play(a, b, ['e2e4', 'e7e5']);
      await btn(panel(b), 'Resign').click();
      await btn(panel(b), 'Resign').click();
      await btn(panel(a), 'Rematch').click();
      await says(panel(b), /Ann wants a rematch/);
      await menu(a, 'Play vs computer');
      await a.locator('.part-play-dialog').waitFor();
      await btn(panel(b), 'Play again').click();
      await gone(a.locator('.part-play-dialog'));
      await says(panel(a), /Ben to move/);
    });

    await sub('a position set up for an invite is on the board after it is cancelled', async () => {
      const a = (await page()).page;
      await menu(a, 'Play online');
      const d = a.locator('.part-play-dialog');
      await d.getByRole('radio', { name: 'Set-up position', exact: true }).click();
      await btn(d, 'Set up position…').click();
      const fen = a.getByRole('textbox', { name: 'FEN' });
      await fen.press('ControlOrMeta+a');
      await fen.pressSequentially('4k3/8/8/8/8/8/4P3/4K3 w - - 0 1');
      await btn(a, 'Create invite link').click();
      await linkOf(a);
      await btn(dialog(a), 'Cancel invite').click();
      await btn(dialog(a), 'Cancel invite').click();
      await gone(dialog(a));
      assert.equal(await a.evaluate(() => document.querySelectorAll('.part-board img').length), 3);
    });

    await sub('a second tab takes the game, and Play here takes it back', async () => {
      const { a, b, all } = await pair();
      await play(a, b, ['e2e4', 'e7e5']);
      const b2 = (await page(base, { in: all[1] })).page;
      await says(panel(b), /This game is open in another tab/);
      await play(a, b2, ['g1f3', 'b8c6'], 2);
      // (a browser draws no frames in a tab behind another)
      await b.bringToFront();
      await btn(panel(b), 'Play here').click();
      await says(panel(b2), /This game is open in another tab/);
      await play(a, b, ['f1c4', 'g8f6'], 4);
    });

    await sub('an invite cancelled, a third visitor, a link that is none', async () => {
      const a = (await page()).page,
        link = await invite(a);
      await focused(a, 'Invite link'); // ready to be copied
      await a.keyboard.press('Escape');
      await focused(a, 'Keep waiting');
      await says(dialog(a), /Cancel this invite\? The link will stop working/);
      await a.keyboard.press('Escape');
      assert.doesNotMatch(await dialog(a).textContent(), /stop working/);
      await focused(a, 'Invite link');
      await btn(dialog(a), 'Cancel invite').click();
      await btn(dialog(a), 'Cancel invite').click();
      await gone(dialog(a));
      await leftHash(a);
      const x = (await page(link)).page;
      await join(x);
      await says(dialog(x), /This invite has expired or was cancelled\. Ask for a new one/);
      const y = (await page(base + '#join=23456789ab')).page;
      await join(y);
      await says(dialog(y), /This invite has expired or was cancelled/);
      const game = await pair(),
        z = (await page(game.link)).page;
      await join(z, 'Cat');
      await says(dialog(z), /This game already has two players/);
      await btn(dialog(z), 'Close').click();
      await leftHash(z);
    });

    await sub('a link opened in a page with a game running asks first', async () => {
      const a = await page(),
        link = await invite(a.page),
        b = await page();
      const b1 = b.page,
        ask = b1.locator('.part-leave-game-dialog');
      await menu(b1, 'Play vs human');
      await btn(b1.locator('.part-play-dialog'), 'Start game').click();
      await move(b1, 'e2e4');
      await reached(b1, 1);
      const paste = (p, url) => p.evaluate((h) => void (location.hash = h), new URL(url).hash);
      await paste(b1, link);
      await says(ask, /It stays in My games/);
      await btn(ask, 'Keep playing').click();
      await leftHash(b1);
      assert.equal(await plies(b1), 1);
      // the same link once more
      await paste(b1, link);
      await btn(ask, 'Leave the game').click();
      await says(dialog(b1), /A friend has invited you/);
      assert.equal(await panel(b1).count(), 0, 'a free board behind it');
      await join(b1);
      await says(panel(a.page), /Your move/);
      // opened with a seat: another tab of an inviter's, where a game is on the board
      const c = await page(),
        own = await invite(c.page, { name: 'Cat' });
      const c2 = (await page(base, { in: c })).page;
      await menu(c2, 'Play vs human');
      await btn(c2.locator('.part-play-dialog'), 'Start game').click();
      await move(c2, 'e2e4');
      await reached(c2, 1);
      const c3 = (await page(own, { in: c })).page;
      await btn(c3.locator('.part-leave-game-dialog'), 'Leave the game').click();
      assert.equal(await linkOf(c3), own, 'its invite, with no name asked for');
      await says(dialog(c.page), /This invite is open in another tab/);
    });

    // what the page's sockets send and get is late by window.__out and window.__in (ms)
    const late = () => {
      const W = window.WebSocket;
      window.WebSocket = class extends W {
        send(x) {
          setTimeout(() => super.send(x), window.__out || 0);
        }
        set onmessage(fn) {
          super.onmessage = (e) => setTimeout(() => fn(e), window.__in || 0);
        }
      };
    };
    const latePage = async (url = base) => {
      const g = await open(browser, DESKTOP);
      await g.page.addInitScript(late);
      await g.page.goto(url, { waitUntil: 'load' });
      await loadedOn(g.page);
      return g.page;
    };
    await sub('an invite cancelled as the friend joins brings no game to the board', async () => {
      const a = await latePage(),
        b = (await page(await invite(a))).page;
      await typeName(dialog(b), 'Ben');
      await btn(dialog(a), 'Cancel invite').click();
      await a.evaluate(() => (window.__out = 1200));
      await btn(dialog(a), 'Cancel invite').click();
      await btn(dialog(b), 'Join game').click();
      await says(panel(b), /No result.*Game cancelled/is);
      await a.waitForTimeout(500);
      assert.equal(await panel(a).count(), 0);
      assert.equal(await a.getByText(/works until it expires/).count(), 0, 'the server was told');
      assert.deepEqual(await games(a), []);
    });

    await sub('a friend who cancels while joining leaves no game behind', async () => {
      const a = (await page()).page,
        b = await latePage(await invite(a));
      await b.evaluate(() => (window.__in = 1500));
      await join(b);
      await says(dialog(b), /Joining…/);
      await btn(dialog(b), 'Cancel').click();
      await gone(dialog(b));
      await says(panel(a), /No result.*Game cancelled/is);
      assert.equal(await panel(b).count(), 0);
      await leftHash(b);
    });

    await sub('a game rejoined just after giving up a join connects at once', async () => {
      const a = (await page()).page,
        b = await latePage(await invite(a, { tc: '5+3' })),
        c = (await page()).page;
      await join(b);
      await play(a, b, ['e2e4', 'e7e5']);
      await menu(b, 'Starting position');
      await btn(b.locator('.part-leave-game-dialog'), 'Leave the game').click();
      await gone(panel(b));
      const link = await invite(c, { name: 'Cat' });
      // the answer to this join never comes
      await b.evaluate(() => (window.__in = 600e3));
      await b.evaluate((h) => void (location.hash = h), new URL(link).hash);
      await join(b);
      await says(dialog(b), /Joining…/);
      await btn(dialog(b), 'Cancel').click();
      await gone(dialog(b));
      await b.evaluate(() => (window.__in = 0));
      await menu(b, 'My games');
      const t0 = Date.now();
      await btn(b.locator('.part-my-games-dialog'), 'Rejoin').click();
      await says(panel(b), /Ann to move/);
      const ms = Date.now() - t0;
      assert.ok(ms < 5000, `connected after ${ms} ms, without waiting for the join given up`);
      await play(a, b, ['g1f3', 'b8c6'], 2);
      await b.getByText(/the game may have started without you/).waitFor({ timeout: WAIT });
      await says(panel(b), /Ann to move/);
    });

    await sub('a game that ends while My games is open is listed as it ended', async () => {
      const { a, b } = await pair();
      await play(a, b, ['e2e4', 'e7e5']);
      await menu(a, 'My games');
      const list = a.locator('.part-my-games-dialog');
      await says(list, /Playing now/);
      await btn(panel(b), 'Resign').click();
      await btn(panel(b), 'Resign').click();
      await says(list, /1–0 · Black resigned/);
      assert.equal(await btn(list, 'Rejoin').count(), 0);
      assert.equal(await btn(list, 'Replay').count(), 1);
    });

    await sub('a friend’s link pasted while an invite waits asks to cancel it', async () => {
      const a = (await page()).page,
        mine = await invite(a),
        b = (await page()).page,
        theirs = await invite(b, { name: 'Ben' });
      const paste = () => a.evaluate((h) => void (location.hash = h), new URL(theirs).hash);
      await paste();
      await says(dialog(a), /Cancel this invite\?/);
      await btn(dialog(a), 'Keep waiting').click();
      assert.equal(a.url(), mine);
      await paste();
      await btn(dialog(a), 'Cancel invite').click();
      await says(dialog(a), /A friend has invited you/);
      await join(a, 'Ann');
      await says(panel(b), /Your move/);
      const x = (await page(mine)).page;
      await join(x);
      await says(dialog(x), /This invite has expired or was cancelled/);
    });

    await sub('a local game left for an invite keeps its clocks', async () => {
      const a = (await page()).page;
      await menu(a, 'Play vs human');
      const d = a.locator('.part-play-dialog');
      await d.getByRole('radio', { name: '5+3', exact: true }).click();
      await btn(d, 'Start game').click();
      await move(a, 'e2e4');
      await reached(a, 1);
      await move(a, 'e7e5', true);
      await reached(a, 2);
      await a.waitForTimeout(1500); // White thinks
      await menu(a, 'Play online');
      await btn(a.locator('.part-leave-game-dialog'), 'Leave the game').click();
      await btn(d, 'Create invite link').click();
      await linkOf(a);
      const kept = JSON.stringify(await games(a));
      const [entry, ...more] = JSON.parse(kept),
        { since, left, clk } = entry.board.game.clock;
      assert.equal(more.length, 0);
      assert.equal(since, null, 'its clock stands still');
      assert.ok(left.w < clk[0] - 1000, `White’s time so far is used: ${left.w} of ${clk[0]}`);
      await a.waitForTimeout(3000);
      assert.equal(JSON.stringify(await games(a)), kept);
      await btn(dialog(a), 'Cancel invite').click();
      await btn(dialog(a), 'Cancel invite').click();
      await gone(dialog(a));
      assert.equal(await panel(a).count(), 0);
      await menu(a, 'My games');
      await btn(a.locator('.part-my-games-dialog'), 'Resume').click();
      await says(panel(a), /White to move/);
      assert.equal(await plies(a), 2);
    });

    // the page's sockets can't get through while window.__asleep is set, and its tries are counted
    const sleeper = () => {
      window.__tries = 0;
      const W = window.WebSocket,
        all = [];
      window.WebSocket = class extends W {
        constructor(url) {
          super(window.__asleep ? url.replace(/\/rooms\/.*/, '/nowhere') : url);
          // (set before the page's own handler, so the count is up to date once that has run)
          this.addEventListener('close', () => window.__tries++);
          all.push(this);
        }
      };
      window.__sleep = () => {
        window.__asleep = true;
        window.__tries = 0;
        for (const s of all) s.close();
      };
    };
    await sub('a phone that slept while the invite waited', async () => {
      const opts = name === 'firefox' ? {} : { isMobile: true, hasTouch: true, ...(name === 'webkit' ? IPHONE : {}) };
      const g = await open(browser, { width: 390, height: 844 }, opts),
        a = g.page;
      g.known = DOWN;
      await a.addInitScript(sleeper);
      await a.goto(base, { waitUntil: 'load' });
      await loadedOn(a);
      await invite(a);
      await a.evaluate(() => window.__sleep());
      await says(dialog(a), /can’t be reached|Reconnecting/);
      // (the connection itself, then five tries: the next one is 10 s later)
      await a.waitForFunction(() => window.__tries === 6, null, { timeout: 40000, polling: 50 });
      const t0 = await a.evaluate(() => {
        window.__asleep = false;
        document.dispatchEvent(new Event('visibilitychange'));
        return Date.now();
      });
      const link = await linkOf(a);
      const ms = (await a.evaluate(() => Date.now())) - t0;
      assert.ok(ms < 5000, `connected ${ms} ms after it woke, before its own next try`);
      const b = (await page(link)).page;
      await join(b);
      await says(panel(a), /Your move/);
    });

    await sub('the server stops and comes back', async () => {
      const { a, b, all } = await pair();
      for (const g of all) g.known = DOWN;
      await play(a, b, ['e2e4']);
      await rooms.stop();
      try {
        await says(a.locator('.net-chip'), /Reconnecting/);
        await says(panel(b), /Reconnecting…/);
        await move(b, 'e7e5', true);
        await reached(b, 2);
        assert.equal(await plies(a), 1);
      } finally {
        await startRooms();
      }
      await reached(a, 2);
      await gone(a.locator('.net-chip'));
      await says(panel(a), /Your move/);
    });

    await sub('the server can’t be reached', async () => {
      const g = await page();
      g.known = DOWN;
      const a = g.page;
      await rooms.stop();
      try {
        await menu(a, 'Play online');
        await btn(a.locator('.part-play-dialog'), 'Create invite link').click();
        await says(dialog(a), /The game server can’t be reached\. Check that you’re online, then try again/);
      } finally {
        await startRooms();
      }
      await btn(dialog(a), 'Try again').click();
      await linkOf(a);
      // and an invite cancelled meanwhile: what is said of it goes with the next one
      const note = a.getByText(/works until it expires/);
      await rooms.stop();
      try {
        await says(dialog(a), /Reconnecting|can’t be reached/);
        await btn(dialog(a), 'Cancel invite').click();
        await btn(dialog(a), 'Cancel invite').click();
        await note.waitFor({ timeout: WAIT });
      } finally {
        await startRooms();
      }
      const link = await invite(a);
      assert.equal(await note.count(), 0);
      // reloaded with no server there, the invite is still its maker's
      await rooms.stop();
      try {
        await a.reload({ waitUntil: 'load' });
        await says(dialog(a), /can’t be reached/);
        assert.equal(await dialog(a).getByLabel('Invite link').inputValue(), link);
        await btn(dialog(a), 'Cancel invite').click();
        await says(dialog(a), /Cancel this invite\?/);
        await btn(dialog(a), 'Cancel invite').click();
        await note.waitFor({ timeout: WAIT });
      } finally {
        await startRooms();
      }
    });
  });

// one move by a player whose opponent's page is gone
async function play1(p, uci, n) {
  await move(p, uci);
  await reached(p, n);
}
