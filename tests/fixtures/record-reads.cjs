// Loaded before build.cjs (node -r) by build.test.cjs: writes the path of every file the build reads, copies or requires
// to RECORD_READS, as a JSON list
const fs = require('fs'),
  path = require('path'),
  Module = require('module');
const files = new Set();
const { readFileSync, copyFileSync, writeFileSync } = fs;
const note = (f) => typeof f === 'string' && files.add(path.resolve(f));
fs.readFileSync = function (f) {
  note(f);
  return readFileSync.apply(this, arguments);
};
fs.copyFileSync = function (f) {
  note(f);
  return copyFileSync.apply(this, arguments);
};
const resolve = Module._resolveFilename;
Module._resolveFilename = function () {
  const f = resolve.apply(this, arguments);
  if (path.isAbsolute(f)) note(f);
  return f;
};
process.on('exit', () => {
  note(process.argv[1]);
  writeFileSync(process.env.RECORD_READS, JSON.stringify([...files]));
});
