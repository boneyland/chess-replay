// The rules for the room server's web requests (http-core.js): who may connect, room codes, message size
import test from 'node:test';
import assert from 'node:assert/strict';
import { allowed, newCode, CODE_RE, read, MAX } from '../http-core.js';

test('each server takes only its own pages', () => {
  const own = {
    live: ['https://chess-replay.onrender.com'],
    test: ['https://chess-replay-pr-1.onrender.com', 'https://chess-replay-pr-322.onrender.com'],
    local: ['http://127.0.0.1:8765', 'http://localhost:8765'],
  };
  for (const rule of Object.keys(own))
    for (const from of Object.keys(own))
      for (const origin of own[from]) assert.equal(allowed(origin, rule), from === rule, `${origin} on ${rule}`);
  for (const rule of [...Object.keys(own), 'nonsense', undefined])
    for (const origin of [
      null,
      '',
      'https://chess-replay-pr-1.onrender.com.evil.com',
      'https://chess-replay-pr-x.onrender.com',
      'http://chess-replay.onrender.com',
    ])
      assert.equal(allowed(origin, rule), false, `${origin} on ${rule}`);
});

test('room codes', () => {
  assert.equal(newCode(new Uint8Array(10)), '2222222222');
  assert.equal(newCode(Uint8Array.from([0, 30, 31, 61, 255, 1, 2, 3, 4, 5])), '2z2z934567');
  assert.match(newCode(crypto.getRandomValues(new Uint8Array(10))), CODE_RE);
  for (const bad of ['222222222', '22222222222', '222222222O', '222222222\n']) assert.doesNotMatch(bad, CODE_RE);
});

test('a message is JSON text of at most 4096 bytes', () => {
  assert.deepEqual(read('{"t":"join"}'), { value: { t: 'join' } });
  for (const bad of ['', 'not json', 'null', '[1]', '"a"', new ArrayBuffer(2)]) assert.deepEqual(read(bad), {});
  const of = (n) => JSON.stringify({ a: 'x'.repeat(n - 8) });
  assert.equal(of(MAX).length, 4096);
  assert.ok(read(of(MAX)).value);
  assert.deepEqual(read(of(MAX + 1)), { big: true });
  // bytes, not characters
  assert.deepEqual(read(JSON.stringify({ a: '♞'.repeat(1500) })), { big: true });
});
