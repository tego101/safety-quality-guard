'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const { scan } = require('../plugin/modules/quality');
const { runDone } = require('../plugin/scripts/done');

const quality = { todo: true, consoleLog: true, debugger: true, weakenedTests: true };

function diff(file, removed, added) {
  return [
    `diff --git a/${file} b/${file}`,
    `--- a/${file}`,
    `+++ b/${file}`,
    '@@ -1,1 +1,1 @@',
    ...removed.map((line) => `-${line}`),
    ...added.map((line) => `+${line}`),
  ].join('\n');
}

test('flags TODO, console.log, and debugger on added lines', () => {
  const findings = scan({
    diff: diff('src/app.js', [], ['  // TODO: remove', '  console.log(value);', '  debugger;']),
    quality,
  });
  assert.deepEqual(findings.map((finding) => finding.kind).sort(), ['consoleLog', 'debugger', 'todo']);
});

test('flags a skipped test, a removed assertion, and an assertion edited in the same hunk', () => {
  const skipped = scan({
    diff: diff('test/math.test.js', [], ["  test.skip('adds', () => {});"]),
    quality,
  });
  assert.ok(skipped.some((finding) => /skipped/.test(finding.summary)));

  const removed = scan({
    diff: diff('test/math.test.js', ['  assert.equal(1, 2);'], ['  return;']),
    quality,
  });
  assert.ok(removed.some((finding) => /removes/.test(finding.summary)));

  const edited = scan({
    diff: diff('test/math.test.js', ['  assert.equal(1, 2);'], ['  assert.equal(1, 1);']),
    quality,
  });
  assert.ok(edited.some((finding) => /replaces an assertion/.test(finding.summary)));
});

test('a new assertion without a removal is not a weakened test', () => {
  const findings = scan({
    diff: diff('test/math.test.js', [], ['  assert.equal(1 + 1, 2);']),
    quality,
  });
  assert.equal(findings.some((finding) => finding.kind === 'weakenedTests'), false);
});

function git(cwd, args) {
  const result = spawnSync('git', ['-C', cwd, ...args], { encoding: 'utf8' });
  if (result.status !== 0) throw new Error(result.stderr);
}

test('/done fails on an added TODO while the tests still pass', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sg-quality-'));
  fs.cpSync(path.join(__dirname, '..', 'examples', 'clean-sample'), dir, { recursive: true });
  git(dir, ['init', '-b', 'main']);
  git(dir, ['config', 'user.email', 'test@example.com']);
  git(dir, ['config', 'user.name', 'Safety Guard Test']);
  git(dir, ['add', '.']);
  git(dir, ['commit', '-m', 'initial']);
  fs.writeFileSync(path.join(dir, 'src.txt'), 'TODO: ship this\n');
  const previous = process.env.HOME;
  const previousConfig = process.env.SAFETY_GUARD_CONFIG;
  process.env.HOME = dir;
  delete process.env.SAFETY_GUARD_CONFIG;
  try {
    const result = runDone({ cwd: dir });
    assert.equal(result.exitCode, 1, result.text);
    assert.match(result.text, /Test result: PASS/);
    assert.match(result.text, /TODO or FIXME/);
    assert.match(result.text, /\[ \] No TODO or FIXME added/);
  } finally {
    process.env.HOME = previous;
    if (previousConfig === undefined) delete process.env.SAFETY_GUARD_CONFIG;
    else process.env.SAFETY_GUARD_CONFIG = previousConfig;
  }
});
