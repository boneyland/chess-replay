// Preloaded (node -r) into a build: the file CHANGE_READ names reads as if a line had been added to it, so a test sees what
// the build makes of a changed file without touching the tracked one (tests/build.test.cjs)
const fs = require('fs'),
  path = require('path');
const target = path.resolve(process.env.CHANGE_READ),
  real = fs.readFileSync;
fs.readFileSync = function (file, opts) {
  const got = real.apply(this, arguments);
  if (typeof file !== 'string' || path.resolve(file) !== target) return got;
  return typeof got === 'string' ? got + '\n' : Buffer.concat([got, Buffer.from('\n')]);
};
