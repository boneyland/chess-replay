# Chess Replay

Browser player for annotated chess games, at https://chess-replay.onrender.com/. Split out of `~/projects/chess-animator` (Python/Manim renderer), which must stay checked out next to this one.

## Commands
- `node build.cjs` - writes `out/site/`; `og:image` uses Render's `RENDER_EXTERNAL_URL`, else the Render site
- `node --test --test-concurrency=1 tests/*.test.cjs` - JS tests (writes `tests/out/`); CI (`.github/workflows/test.yml`) runs them on every push to `main` and every PR, and Render's build runs them before building
- Live browser tests (`tests/live/*.test.cjs`) and the README demo video (`node media/record-demo.cjs`): see the `browser-tests` skill. Sandbox disabled; never in deploy builds
- `../chess-animator/.venv/bin/python -m unittest tests/check_browser_json.py` - checks the browser's analysis JSON against the Python pipeline; run after the JS tests
- Format and lint before committing code: install once with `npm install --no-save --no-package-lock prettier@3.6.2 eslint@9.39.1 @eslint/js@9.39.1 eslint-plugin-react-hooks@7.0.1 globals@16.5.0 espree@10.4.0` (the `lint` job's versions; change both together; in the sandbox add `--cache $TMPDIR/npmcache`), then `npx prettier --write '**/*.{js,jsx,cjs,mjs}'` and `npx eslint .`. Prettier covers JavaScript only (`app/shell.html` stays hand-formatted). A reformat-only commit goes in `.git-blame-ignore-revs`
- `react-hooks/exhaustive-deps` is an error. List what an effect reads (refs, setters, `window.*` modules are free); where it must re-run only on some values, keep the array and add `// eslint-disable-next-line react-hooks/exhaustive-deps -- <why>`. Adding a dependency changes when the effect runs (loops, restarted engine searches)
- Preview: `node tests/live/serve.cjs` (out/site on 127.0.0.1:8765, as Render serves it), sandbox disabled; phone layout = 390×844

## Publishing (only when asked)
Render static site built from `main` on every push (auto-deploy; publishes `out/site`). Settings live in `render.yaml` (a Blueprint): change them there, never the dashboard (the next sync overwrites it, and omitted fields such as `previews` get cleared). Each PR gets a preview deployment.

## Workflow
- App changes (anything that changes the page as served: `app/`, `vendor/`, `openings/`, `build.cjs`, `render.yaml`…) go on a branch as small commits with a PR against `main`; the PR preview is how the user checks it, merging deploys. Everything else (docs, CLAUDE.md, README, tests-only, tooling, demo video) is committed straight to `main`. Push and open PRs only when asked
- `main`'s ruleset requires every CI job (`test`, `lint`, `browsers`, `android`, `ios`, `safari`); admins bypass it. A new, renamed or dropped job must be updated in the ruleset's checks too. Docs-only PRs start no CI (`paths-ignore`)
- A bug fix comes with a test that fails without it: run it against the old code and see it fail. In a hook or view, move the rule into a plain module and test it in node if that's small; else add a live test. If neither is practical, say so in the PR, with the reason. New rules (what is stored, when a search runs, what a move is rated) go in a plain module from the start. Purely visual changes need screenshots, not tests
- Visual changes: screenshot desktop (1440×900) and phone, show the PNG paths, and put them in the PR description with captions (the `pr-screenshots` skill)
- The user uses desktop Firefox. For layout changes (columns, overflow, height caps) screenshot Chromium and Firefox Developer Edition (`firefox.launch({ channel: 'moz-firefox', executablePath: '/usr/bin/firefox-devedition' })`); they have diverged before. Playwright's Firefox has no phone emulation and a 1366×768 headless full screen
- Board/overlay checks: drive with real `page.mouse` input, not `dispatchEvent`
- A new file joined into `game-video.jsx` must be added to `build.cjs`'s list (`eslint.config.mjs` reads it)

## Docs
- Spec: `docs/spec.md` (principles, contents) → `docs/spec/<area>.md`, plus `docs/roadmap.md`, `docs/known-gaps.md`, `docs/decisions.md` (append). Update them when a feature is designed, built or decided; a built roadmap item moves into its area file. `docs/plans/` holds past implementation plans as written
- `docs/audits/`: dated audit reports (the `audit` skill) with Fix plans; check the ones covering the files you're changing before debt or cleanup work
- `docs/parts.md` names the page's parts (Game info, Transport bar, Dock…), each with class `part-<name>`. Use these names with the user, not code names; a new main part gets a name, class and row
- `LAYOUT.md` pins every vendored/downloaded file by SHA-256 (checked by `tests/pins.test.cjs`)
- `games/` and `.superpowers/` are untracked; never commit them

## Gotchas
- Layout: `LayoutCore.compute` (`app/layout-core.js`) is pure → boxes for board, bars, panels in one or two columns; `Stage` (`app/engine.jsx`) holds the hysteresis and gives `useFrame()`. Views read `L` and size text with `tx(px)`; the board is a 768 px picture scaled into `L.board` (`BoardSpace`). `.stage-one`/`.stage-short` in `app/shell.html` carry one-column and small-window CSS
- Move numbers and sides come from `M.ply0` (`ChessCore.moveNo`), never `i % 2`; squares become pixels only through `view()` (the board can flip)
- Settings defaults are `window.TWEAK_DEFAULTS` in `app/shell.html`; viewers' saved settings override new defaults
- Views: `GameVideo` (replay), `FreeBoard` (`app/free-board.jsx`, state in `BoardCore`; games via `PlayCore`, Stockfish opponent `useEngineOpponent`) and `EditBoard` (`app/edit-board.jsx`, rules in `EditCore`). The replay timeline never sees a zero-ply game. During a game: no eval bar or explorer, and a vs-human game starts no search. See `docs/spec/free-board.md`
- My games: `GamesCore` (`chess-video.games.v1`, 50 newest), written by `commitBoard` on move/takeback/result, re-reading storage each time. Clear saved data leaves it alone
- Content-Security-Policy is a `<meta>` written by `build.cjs` (a hash per inline script, no `'unsafe-inline'`). A new host goes in `API_HOSTS`, or `CDN_HOSTS` for CDNs/fonts; CDN scripts are allowed by exact URL. Other headers are in `render.yaml`, read by `render-headers.cjs` for `build.cjs` and `serve.cjs`
- Offline: `sw.js` keeps the page and everything it loads; its `VERSION` hashes those files. Files served next to the page go through `put()` in `build.cjs`. Playwright's Firefox offline emulation is unreliable with a service worker: stop the server instead
- Download-on-click caches (`KeptFiles`, `app/kept-files.js`), answered by `sw.js` but never filled by it: Full Stockfish (`stockfish-full-19`, `app/sf-full.js`), position-from-image (`chess-vision-N`, `app/vision-core.js`) and bundled music (`chess-music-N`, `app/music-core.js`). Changing the vision model/runtime or a music file means bumping that `CACHE` name and re-pinning in LAYOUT.md (and `VisionCore.FILES`). `vision/NOTICE`'s Required Notice line must stay repeated in the page (PolyForm Noncommercial)
- Engine results are keyed by `AnalysisCore.ENGINE_NAMES`, so lite, full and asm results never mix. Playwright can't fulfil Full Stockfish's 99 MB body, so the live test downloads the real files
- `vendor/chasolver.wasm` (dead positions) is built by `tools/chasolver-wasm/build.sh` and committed; Render never runs Rust, so rebuild and re-pin after changing the crate
- Chess960: no mode switch; a position is 960 when `pos.rooks` is set. See `docs/spec/chess960.md`
- Hugging Face sign-in (`HF_OAUTH` in `app/queen.jsx`) returns to the page's folder, which must be listed exactly (trailing slash) in the HF OAuth app's redirect URLs; it's hidden on PR previews (`HF_PREVIEW`)
- Ask Queen calls the HF Space boneyland/queen-pawn-8 (`analyse_position`, answer parsed by `pyParse`). ZeroGPU quota is small (~20–33 s per position): never suggest whole-game runs without the cost
- Lichess explorer (`app/explorer.jsx`): ask without a token and send it only after a 401 (the CORS preflight rejects `Authorization`). Its OAuth `state` starts `lichess.` so the HF handler skips it. The live test replaces the page's `fetch` for that host rather than routing (WebKit/Firefox limits)
- Live tests pass upload fixtures as `{ name, mimeType, buffer }`: the flatpak Chromium reads a repo path as empty
- Render's deploy build runs the full suite including real Stockfish, on purpose. If that test fails a deploy spuriously, skip just it there
- Not on Netlify (dropped: paid credits) or Codeberg (its terms forbid mostly-AI-written projects). Don't add either back
