// The room server on this machine, as `cf dev` runs it (no Cloudflare account needed), for the tests
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const SERVER = path.join(import.meta.dirname, '..');
const FILES = ['worker.js', 'room-core.js', 'http-core.js', 'cloudflare.config.ts', 'vite.config.js', 'package.json'];
const PORT = 8788;
export const URL_ = `http://127.0.0.1:${PORT}`;
const up = () =>
  fetch(URL_ + '/version').then(
    () => true,
    () => false,
  );
const wait = (ms) => new Promise((done) => setTimeout(done, ms));

// Run the server from a copy in `dir`, which also keeps its rooms: started again there, it still has them. edits,
// [file, from, to], change the copy: shorter waits, and faults that can't be had otherwise
export async function start(dir, edits = []) {
  // or the tests would run against that one
  if (await up()) throw new Error(`port ${PORT} is taken: another server is running`);
  for (const f of FILES) fs.copyFileSync(path.join(SERVER, f), path.join(dir, f));
  for (const [f, from, to] of edits) {
    const code = fs.readFileSync(path.join(dir, f), 'utf8');
    if (code.split(from).length !== 2) throw new Error(`${from} is not in ${f} once`);
    fs.writeFileSync(
      path.join(dir, f),
      code.replace(from, () => to),
    );
  }
  if (!fs.existsSync(path.join(dir, 'node_modules')))
    fs.symlinkSync(path.join(SERVER, 'node_modules'), path.join(dir, 'node_modules'));
  const log = path.join(dir, 'dev.log'),
    out = fs.openSync(log, 'w');
  const child = spawn('npx', ['cf', 'dev', '--port', String(PORT), '--host', '127.0.0.1'], {
    cwd: dir,
    detached: true,
    stdio: ['ignore', out, out],
    env: { ...process.env, CF_SEND_TELEMETRY: 'false' },
  });
  fs.closeSync(out);
  // SIGTERM, not SIGKILL, which would leave the server's own child (workerd) running
  const stop = async () => {
    try {
      process.kill(-child.pid, 'SIGTERM');
    } catch (e) {}
    for (let i = 0; i < 100 && (await up()); i++) await wait(100);
    if (await up()) throw new Error('the local room server is still running');
  };
  for (let i = 0; i < 100 && child.exitCode == null; i++) {
    if (await up()) return { stop };
    await wait(200);
  }
  await stop();
  throw new Error('the local room server did not start:\n' + fs.readFileSync(log, 'utf8'));
}
