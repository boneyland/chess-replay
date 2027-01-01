const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'),
  path = require('path');
const ROOT = path.join(__dirname, '..');

// test.yml splits the live suite by subtest name (LIVE_ONLY / LIVE_SKIP): ENGINE_TESTS and HEAVY_TESTS are regular
// expressions whose alternatives each name one or more subtests of tests/live/site.test.cjs. A renamed subtest leaves
// its alternative matching nothing, and the test silently moves back into its browser's main part (PR 254 did that)

// the subtests' names as written: t.test('…', t.test("…" or t.test(`…` (a template's ${…} matches anything)
function subtestNames() {
  const src = fs.readFileSync(path.join(ROOT, 'tests', 'live', 'site.test.cjs'), 'utf8');
  return [...src.matchAll(/\bt\.test\(\s*(['"`])((?:\\.|(?!\1)[^\\])*)\1/g)].map((m) => m[2]);
}

// a pattern '<prefix>(a|b|…)<suffix>' as one RegExp per top-level alternative of its first group
function alternatives(p) {
  let depth = 0,
    open = -1,
    close = -1;
  for (let i = 0; i < p.length && close < 0; i++) {
    if (p[i] === '\\') i++;
    else if (p[i] === '(') {
      if (depth === 0) open = i;
      depth++;
    } else if (p[i] === ')' && --depth === 0) close = i;
  }
  assert.ok(open >= 0 && close > open, 'a group of alternatives in ' + p);
  const body = p.slice(open + 1, close),
    alts = [];
  let cur = '';
  depth = 0;
  for (let i = 0; i < body.length; i++) {
    const c = body[i];
    if (c === '\\') {
      cur += c + body[++i];
      continue;
    }
    if (c === '(') depth++;
    if (c === ')') depth--;
    if (c === '|' && depth === 0) {
      alts.push(cur);
      cur = '';
    } else cur += c;
  }
  alts.push(cur);
  return alts.map((a) => ({ alt: a, re: new RegExp(p.slice(0, open) + '(?:' + a + ')' + p.slice(close + 1)) }));
}

test("test.yml's ENGINE_TESTS and HEAVY_TESTS each name live subtests that exist", () => {
  const yml = fs.readFileSync(path.join(ROOT, '.github', 'workflows', 'test.yml'), 'utf8');
  const names = subtestNames().map((n) => n.replace(/\$\{[^}]*\}/g, '…'));
  assert.ok(names.length > 50, 'the live subtests were found');
  const whole = {};
  for (const key of ['ENGINE_TESTS', 'HEAVY_TESTS']) {
    const m = yml.match(new RegExp('^\\s*' + key + ": '(.*)'$", 'm'));
    assert.ok(m, key + ' is set in test.yml');
    whole[key] = new RegExp(m[1]);
    for (const { alt, re } of alternatives(m[1]))
      assert.ok(
        names.some((n) => re.test(n)),
        `${key}'s "${alt}" matches no subtest in tests/live/site.test.cjs (renamed?)`,
      );
  }
  assert.deepEqual(
    names.filter((n) => whole.ENGINE_TESTS.test(n) && whole.HEAVY_TESTS.test(n)),
    [],
    'a subtest both patterns match runs in two jobs',
  );
});

// the jobs run npm install of unlocked packages, whose install scripts would find a token checkout left in .git/config
test('every checkout in test.yml leaves no token behind (persist-credentials: false)', () => {
  const yml = fs.readFileSync(path.join(ROOT, '.github', 'workflows', 'test.yml'), 'utf8');
  const steps = [...yml.matchAll(/^(\s*)- uses: actions\/checkout@[^\n]*\n((?:\1  [^\n]*\n)*)/gm)];
  assert.ok(steps.length >= 5, 'the checkouts were found');
  for (const s of steps) assert.match(s[2], /^\s+persist-credentials: false$/m, s[0]);
});

// GitHub often has no macOS runner and cancels the job, which would hold Render's deploy of main (checksPass)
test('macOS jobs in test.yml run on pull requests only', () => {
  const yml = fs.readFileSync(path.join(ROOT, '.github', 'workflows', 'test.yml'), 'utf8');
  const jobs = yml
    .slice(yml.indexOf('\njobs:\n'))
    .split(/\n(?=  [\w-]+:\n)/)
    .filter((j) => /^    runs-on: macos/m.test(j));
  assert.equal(jobs.length, 2, 'ios and safari');
  for (const j of jobs) assert.match(j, /^    if: github\.event_name == 'pull_request'$/m, j.split('\n')[0]);
});

// a push that changes only ignored files runs no job: the lint job reads every script, media/record-demo.cjs too
test('test.yml ignores no pushed script', () => {
  const yml = fs.readFileSync(path.join(ROOT, '.github', 'workflows', 'test.yml'), 'utf8');
  const lists = [...yml.matchAll(/^ +paths-ignore: \[(.*)\]$/gm)].map((m) =>
    [...m[1].matchAll(/'([^']+)'/g)].map((x) => x[1]),
  );
  assert.equal(lists.length, 2, 'for pushes and for pull requests');
  // GitHub's patterns, the last one that matches deciding: ** any folders, * within one, ! takes a file back
  const re = (p) =>
    new RegExp(
      '^' +
        p
          .replace(/[.+]/g, '\\$&')
          .replace(/\*\*\/|\*\*|\*/g, (g) => ({ '**/': '(?:.*/)?', '**': '.*' })[g] || '[^/]*') +
        '$',
    );
  const ignored = (list, f) =>
    list.reduce((was, p) => (re(p.replace(/^!/, '')).test(f) ? !p.startsWith('!') : was), false);
  const files = require('child_process').execFileSync('git', ['ls-files'], { cwd: ROOT, encoding: 'utf8' }).split('\n');
  const scripts = files.filter((f) => /\.(js|jsx|cjs|mjs)$/.test(f));
  assert.ok(scripts.includes('media/record-demo.cjs'));
  for (const list of lists) {
    assert.deepEqual(
      scripts.filter((f) => ignored(list, f)),
      [],
    );
    assert.ok(ignored(list, 'docs/spec.md') && ignored(list, 'media/demo.mp4') && !ignored(list, 'LAYOUT.md'));
  }
});

// the room server (server/) goes out only once its tests pass, and its token is read by the one step that needs it, not
// by npm's install or another job
test('test.yml deploys the room server after its tests, with the token in the deploy step only', () => {
  const yml = fs.readFileSync(path.join(ROOT, '.github', 'workflows', 'test.yml'), 'utf8');
  const jobs = yml.slice(yml.indexOf('\njobs:\n')).split(/\n(?=  [\w-]+:\n)/);
  const deploy = jobs.find((j) => j.startsWith('  rooms-deploy:'));
  assert.ok(deploy, 'the job is there');
  assert.match(deploy, /^    needs: \[test, lint, rooms\]$/m);
  assert.ok(jobs.some((j) => j.startsWith('  rooms:') && /test\/\*\.test\.js/.test(j)));
  const steps = deploy.split(/\n(?=      - )/).filter((s) => s.includes('secrets.'));
  assert.equal(steps.length, 1);
  assert.match(steps[0], /server\/deploy\.sh/);
  assert.equal(yml.split('secrets.').length, steps[0].split('secrets.').length, 'no secret anywhere else');
});

// online.test.cjs needs the room server's packages and is a part of its own; the other parts run site.test.cjs
test("test.yml's online part runs online.test.cjs with the room server installed, and no other part does", () => {
  const yml = fs.readFileSync(path.join(ROOT, '.github', 'workflows', 'test.yml'), 'utf8');
  const job = yml.slice(yml.indexOf('\n  browsers:\n'), yml.indexOf('\n  android:\n'));
  const parts = job.match(/^ +part: \[(.*)\]$/m)[1].split(', ');
  assert.ok(parts.includes('online'));
  const file = job.match(/tests\/live\/\$\{\{ matrix\.part == '(\w+)' && '(\w+)' \|\| '(\w+)' \}\}\.test\.cjs$/m);
  assert.deepEqual(file && file.slice(1), ['online', 'online', 'site']);
  for (const f of file.slice(2)) assert.ok(fs.existsSync(path.join(ROOT, 'tests', 'live', f + '.test.cjs')));
  assert.match(
    job,
    /- if: matrix\.part == 'online'\n +run: npm ci --ignore-scripts[^\n]*\n +working-directory: server\n/,
  );
});
