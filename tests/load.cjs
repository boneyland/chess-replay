// Load the page's plain-script units (IIFEs that assign window.*) into Node for tests.
const path = require('path');
const fs = require('fs');
const assert = require('node:assert');
globalThis.window = globalThis;
const APP = path.join(__dirname, '..', 'app');
function loadUnit(rel) {
  require(path.join(APP, rel));
}
const fixture = (name) => require(path.join(__dirname, 'fixtures', name));
// a binary greyscale PGM (P5, maxval 255) from tests/fixtures/vision-grid, as the dialog's greyscale copy { g, w, h }
function readPgm(name) {
  const buf = require('fs').readFileSync(path.join(__dirname, 'fixtures', 'vision-grid', name + '.pgm'));
  const head = buf.toString('latin1', 0, 64).match(/^P5\s+(\d+)\s+(\d+)\s+255\s/);
  const w = +head[1],
    h = +head[2];
  return { g: new Uint8Array(buf.buffer, buf.byteOffset + head[0].length, w * h), w, h };
}
// For the rules in the joined JSX files, which loadUnit can't load: a declaration taken out by name, to run in a vm
// against fakes of what it calls. source: from `start` (a line's text from its indent) to the line closing it at that
// indent; line: a one-line one; between: the text from `from` up to `to`
function at(file, start) {
  const src = fs.readFileSync(path.join(APP, file), 'utf8'),
    i = src.indexOf(start);
  assert.ok(i >= 0, `${start} in ${file}`);
  return { src, i };
}
function source(file, start) {
  const { src, i } = at(file, start),
    indent = src.slice(src.lastIndexOf('\n', i) + 1, i);
  const end = src.slice(i).search(new RegExp('\\n' + indent + '[}\\])]'));
  assert.ok(end >= 0, `the end of ${start} in ${file}`);
  return src.slice(i, src.indexOf('\n', i + end + 1));
}
function line(file, start) {
  const { src, i } = at(file, start);
  return src.slice(i, src.indexOf('\n', i));
}
function between(file, from, to) {
  const { src, i } = at(file, from),
    end = src.indexOf(to, i + from.length);
  assert.ok(end >= 0, `${to} after ${from} in ${file}`);
  return src.slice(i, end);
}
module.exports = { loadUnit, fixture, readPgm, source, line, between };
