// When deploy.sh deploys and when it leaves the server as it is: in a real git repository, with curl and cf played by
// scripts
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const SCRIPT = path.join(import.meta.dirname, '..', 'deploy.sh');

// changed: the file the last commit changes; first: the last commit is the one that adds the server. moved: main has a newer server. live: what /version answers before a
// deploy ('same' this version, or a text, and its HTTP status), flaky: only after one failed try; after: what it answers once deployed,
// and ready: from how many seconds later (nothing until then). took: the seconds each try takes, on a clock of its own
function run(
  target,
  {
    changed = 'server/worker.js',
    first = false,
    moved = false,
    live = ['old', 200],
    flaky = false,
    after = ['same', 200],
    ready = 0,
    took = 0,
    env = {},
  } = {},
) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'deploy-')),
    repo = path.join(dir, 'repo');
  const git = (...args) =>
    execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'commit.gpgsign=false', ...args], {
      cwd: repo,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
  const write = (f, text) => {
    fs.mkdirSync(path.dirname(path.join(repo, f)), { recursive: true });
    fs.writeFileSync(path.join(repo, f), text);
  };
  const commit = (f) => {
    write(f, String(Math.random()));
    git('add', '.');
    git('commit', '-qm', f);
  };
  fs.mkdirSync(repo);
  git('init', '-q', '-b', 'main');
  commit('app/page.js');
  fs.mkdirSync(path.join(repo, 'server'));
  fs.copyFileSync(SCRIPT, path.join(repo, 'server/deploy.sh'));
  if (!first) for (const f of ['server/worker.js', 'server/test/a.test.js']) commit(f);
  if (changed) commit(changed);
  git('remote', 'add', 'origin', repo);
  git('checkout', '-q', '--detach');
  if (moved) {
    git('checkout', '-q', 'main');
    commit('server/worker.js');
    git('checkout', '-q', '--detach', 'HEAD^');
  }
  const bin = (name, body) =>
    fs.writeFileSync(path.join(dir, name), `#!/bin/bash\ncd ${dir}\n${body}\n`, { mode: 0o755 });
  // the answer, then its status on a line of its own, as curl -w writes it
  const answer = ([text, status]) => `printf '%s\\n%s' "${text}" ${status}`;
  bin(
    'curl',
    `echo "$*" >> curl.log
     now=$(($(cat clock) + ${took})); echo $now > clock
     if [ -f deployed ] && [ $((now - $(cat deployed))) -lt ${ready} ]; then ${answer(['', '000'])}; exit; fi
     if ${flaky} && [ ! -f tried ]; then touch tried; ${answer(['error page', 503])}; exit; fi
     if [ -f deployed ]; then ${answer([after[0] === 'same' ? '$SERVER_VERSION' : after[0], after[1]])}
     else ${answer([live[0] === 'same' ? '$SERVER_VERSION' : live[0], live[1]])}; fi`,
  );
  bin(
    'npx',
    `echo "$* version=\${#SERVER_VERSION} token=\${CLOUDFLARE_API_TOKEN:-none}" >> npx.log
     case "$*" in *deploy*) cat clock > deployed;; esac`,
  );
  fs.writeFileSync(path.join(dir, 'clock'), '1000');
  bin('sleep', 'echo $(($(cat clock) + $1)) > clock');
  bin('date', 'cat clock');
  const r = spawnSync('bash', [path.join(repo, 'server/deploy.sh'), target], {
    encoding: 'utf8',
    env: {
      PATH: dir + ':' + process.env.PATH,
      CLOUDFLARE_API_TOKEN: 'secret',
      CLOUDFLARE_ACCOUNT_ID: 'acc',
      ROOMS_SUBDOMAIN: 'me',
      ...env,
    },
  });
  const read = (f) => (fs.existsSync(path.join(dir, f)) ? fs.readFileSync(path.join(dir, f), 'utf8') : '');
  const out = {
    status: r.status,
    text: r.stdout + r.stderr,
    npx: read('npx.log'),
    curl: read('curl.log'),
    seconds: read('clock') - 1000,
  };
  fs.rmSync(dir, { recursive: true });
  return out;
}
const deployed = (r) => r.npx.includes('cf deploy');

test('a new version is built without the token, deployed, and seen to answer', () => {
  for (const [target, mode, host] of [
    ['live', 'production', 'chess-replay-rooms.me.workers.dev'],
    ['test', 'preview', 'chess-replay-rooms-test.me.workers.dev'],
  ]) {
    const r = run(target);
    assert.equal(r.status, 0, r.text);
    assert.deepEqual(r.npx.trim().split('\n'), [
      `cf build --mode ${mode} version=40 token=none`,
      `cf deploy --prebuilt --mode ${mode} version=40 token=secret`,
    ]);
    assert.ok(r.curl.includes(`https://${host}/version`));
    assert.ok(!r.text.includes('secret'));
  }
});

test('a push that leaves the server alone still sends out one that is not there yet', () => {
  assert.ok(deployed(run('live', { changed: 'app/page.js' })), 'an old version answers');
  assert.ok(deployed(run('live', { changed: 'app/page.js', live: ['', 404] })), 'nothing was ever deployed');
});

test('the first deploy of all: the commit that adds the server', () => {
  for (const target of ['live', 'test']) {
    const r = run(target, { first: true, live: ['', 404] });
    assert.deepEqual([r.status, deployed(r)], [0, true], r.text);
  }
});

test('a PR that leaves the server alone still gets a test server if there is none', () => {
  assert.ok(deployed(run('test', { changed: 'app/page.js', live: ['', 404] })));
});

test('nothing is deployed when there is nothing to deploy', () => {
  const cases = {
    'this version is already there': run('live', { live: ['same', 200] }),
    'this version is there, after a failed try': run('live', { live: ['same', 200], flaky: true }),
    'an old run, main has moved on': run('live', { moved: true }),
    'a PR that leaves the server alone': run('test', { changed: 'app/page.js' }),
    'a PR that changes only its tests': run('test', { changed: 'server/test/a.test.js' }),
    'the server is down, and the push is not about it': run('live', { changed: 'app/page.js', live: ['', '000'] }),
    'past its daily limit, likewise': run('live', { changed: 'app/page.js', live: ['', 429] }),
    'no token (a fork)': run('test', { env: { CLOUDFLARE_API_TOKEN: '' } }),
    'no account yet': run('live', { env: { CLOUDFLARE_API_TOKEN: '', ROOMS_SUBDOMAIN: '' } }),
  };
  for (const [why, r] of Object.entries(cases)) assert.deepEqual([r.status, r.npx], [0, ''], `${why}: ${r.text}`);
});

test('what goes wrong fails the job', () => {
  const lost = run('live', { env: { CLOUDFLARE_API_TOKEN: '' } });
  assert.deepEqual([lost.status, lost.npx], [1, ''], 'the token is gone, the account is not');
  assert.equal(run('test', { env: { ROOMS_SUBDOMAIN: '' } }).status, 1);
  assert.equal(run('live', { after: ['old', 200] }).status, 1, 'the new version never answers');
  assert.equal(run('nonsense').status, 1);
});

test("a deployed server that never answers is given up on well within the job's 10 minutes", () => {
  const r = run('live', { after: ['', '000'], took: 10 });
  assert.equal(r.status, 1);
  assert.match(r.text, /::error::.*doesn't answer/);
  assert.ok(r.seconds > 200 && r.seconds < 360, `after ${r.seconds} s`);
});

test('a new address that refuses at once for a few minutes is waited for', () => {
  const r = run('live', { first: true, live: ['', '000'], ready: 200 });
  assert.equal(r.status, 0, r.text);
});
