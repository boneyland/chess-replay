// Starting the local room server for the tests: never mistaken for another one
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { start, URL_ } from './local.js';

test('a server already on the port is not taken for the one to test', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rooms-')),
    other = http.createServer((q, r) => r.end('another'));
  await new Promise((done) => other.listen(new URL(URL_).port, '127.0.0.1', done));
  t.after(() => {
    other.closeAllConnections();
    other.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });
  await assert.rejects(start(dir), /another server is running/);
});
