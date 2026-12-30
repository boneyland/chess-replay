// When deploy.sh deploys and when it leaves the server as it is, with git, curl and cf played by scripts
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const SCRIPT = path.join(import.meta.dirname, '..', 'deploy.sh');

// head, main: server/'s version here and on main; live: what the server answers, and after: once deployed
function run(target, { head = 'v2', main = 'v2', live = 'v1', after = 'v2', changed = true, env = {} } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'deploy-'));
  const bin = (name, body) => fs.writeFileSync(path.join(dir, name), '#!/bin/bash\n' + body, { mode: 0o755 });
  bin(
    'git',
    `case "$*" in *diff*) exit ${changed ? 1 : 0};; *FETCH_HEAD:server) echo ${main};; *HEAD:server) echo ${head};; esac`,
  );
  bin('curl', `echo "$*" >> ${dir}/curl.log; if [ -f ${dir}/deployed ]; then echo ${after}; else echo ${live}; fi`);
  bin(
    'npx',
    `echo "$* version=$SERVER_VERSION token=\${CLOUDFLARE_API_TOKEN:-none}" >> ${dir}/npx.log; case "$*" in *deploy*) touch ${dir}/deployed;; esac`,
  );
  bin('sleep', '');
  const r = spawnSync('bash', [SCRIPT, target], {
    encoding: 'utf8',
    env: {
      PATH: dir + ':/usr/bin:/bin',
      CLOUDFLARE_API_TOKEN: 'secret',
      CLOUDFLARE_ACCOUNT_ID: 'acc',
      ROOMS_SUBDOMAIN: 'me',
      ...env,
    },
  });
  const read = (f) => (fs.existsSync(path.join(dir, f)) ? fs.readFileSync(path.join(dir, f), 'utf8') : '');
  const out = { status: r.status, text: r.stdout + r.stderr, npx: read('npx.log'), curl: read('curl.log') };
  fs.rmSync(dir, { recursive: true });
  return out;
}

test('a new version is built without the token, deployed, and seen to answer', () => {
  for (const [target, mode, host] of [
    ['live', 'production', 'chess-replay-rooms.me.workers.dev'],
    ['test', 'preview', 'chess-replay-rooms-test.me.workers.dev'],
  ]) {
    const r = run(target);
    assert.equal(r.status, 0, r.text);
    assert.deepEqual(r.npx.trim().split('\n'), [
      `cf build --mode ${mode} version=v2 token=none`,
      `cf deploy --prebuilt --mode ${mode} version=v2 token=secret`,
    ]);
    assert.ok(r.curl.includes(`https://${host}/version`));
    assert.ok(!r.text.includes('secret'));
  }
});

test('nothing is deployed when there is nothing to deploy', () => {
  const cases = {
    'this version is already there': run('live', { live: 'v2' }),
    'an old run, main has moved on': run('live', { main: 'v3' }),
    'a PR that leaves the server alone': run('test', { changed: false }),
    'no token (a fork)': run('test', { env: { CLOUDFLARE_API_TOKEN: '' } }),
    'no account yet': run('live', { env: { CLOUDFLARE_API_TOKEN: '', ROOMS_SUBDOMAIN: '' } }),
  };
  for (const [why, r] of Object.entries(cases)) assert.deepEqual([r.status, r.npx], [0, ''], `${why}: ${r.text}`);
});

test('what goes wrong fails the job', () => {
  const lost = run('live', { env: { CLOUDFLARE_API_TOKEN: '' } });
  assert.deepEqual([lost.status, lost.npx], [1, ''], 'the token is gone, the account is not');
  assert.equal(run('test', { env: { ROOMS_SUBDOMAIN: '' } }).status, 1);
  assert.equal(run('live', { after: 'v1' }).status, 1, 'the new version never answers');
  assert.equal(run('nonsense').status, 1);
});
