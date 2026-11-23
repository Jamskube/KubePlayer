// Guard for Chromium M69 / classic workers: no `?.`, no `??`, no import/export in src/js.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { SRC } from './load.mjs';

// One leftmost-match pass, so a quote inside a comment or `//` inside a string cannot desynchronise it.
const NOISE = /\/\*[\s\S]*?\*\/|\/\/[^\n]*|'(?:\\.|[^'\\\n])*'|"(?:\\.|[^"\\\n])*"|`(?:\\[\s\S]|[^`\\])*`/g;

export function violations(source) {
  const code = source.replace(NOISE, (m) => m.replace(/[^\n]/g, ' '));
  const found = [];
  code.split('\n').forEach((line, i) => {
    if (/\?\.(?!\d)/.test(line)) found.push(`${i + 1}: ?.`);
    if (/\?\?/.test(line)) found.push(`${i + 1}: ??`);
    if (/^\s*(import|export)\b/.test(line)) found.push(`${i + 1}: import/export`);
  });
  return found;
}

function jsFiles(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? jsFiles(path.join(dir, e.name)) : e.name.endsWith('.js') ? [path.join(dir, e.name)] : []);
}

test('scanner witnesses: flags what M69 rejects, spares strings, comments and ternaries', () => {
  assert.deepEqual(violations('var a = b?.c;'), ['1: ?.']);
  assert.deepEqual(violations('var a = b ?? c;'), ['1: ??']);
  assert.deepEqual(violations('import x from "y";'), ['1: import/export']);
  assert.deepEqual(violations('export var x = 1;'), ['1: import/export']);
  assert.deepEqual(violations('var a = ok ? .5 : 1; var s = "a?.b ??"; // c?.d\n/* e ?? f */ var u = \'http://x?.y\';'), []);
});

test('src/js uses ES2017 classic-script syntax only', () => {
  const files = jsFiles(SRC);
  assert.ok(files.length >= 6, `expected the src/js modules, found ${files.length}`);
  const bad = files.flatMap((f) => violations(fs.readFileSync(f, 'utf8')).map((v) => `${path.basename(f)}:${v}`));
  assert.deepEqual(bad, []);
});
