'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const { runDone } = require('../plugin/scripts/done');
const { FAKE_OPENAI } = require('./helpers');

function git(cwd, args) {
  const result = spawnSync('git', ['-C', cwd, ...args], { encoding: 'utf8' });
  if (result.status !== 0) {
    throw new Error(`git ${args.join(' ')} failed: ${result.stderr}`);
  }
}

function makeRepo(sample) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sg-done-'));
  fs.cpSync(sample, dir, { recursive: true });
  git(dir, ['init', '-b', 'main']);
  git(dir, ['config', 'user.email', 'test@example.com']);
  git(dir, ['config', 'user.name', 'Safety Guard Test']);
  git(dir, ['add', '.']);
  git(dir, ['commit', '-m', 'initial']);
  return dir;
}

test('/done passes on a clean sample with passing tests', () => {
  const dir = makeRepo(path.join(__dirname, '..', 'examples', 'clean-sample'));
  const previous = process.env.HOME;
  process.env.HOME = dir;
  try {
    const result = runDone({ cwd: dir });
    assert.equal(result.exitCode, 0, result.text);
    assert.match(result.text, /Test result: PASS/);
    assert.match(result.text, /Diffstat/);
    assert.match(result.text, /\[x\] Tests passed/);
    assert.match(result.text, /\[x\] No secrets in the diff or test output/);
    assert.match(result.text, /Result: PASS/);
  } finally {
    process.env.HOME = previous;
  }
});

test('/done fails when the configured tests fail and still prints the checklist', () => {
  const dir = makeRepo(path.join(__dirname, '..', 'examples', 'failing-sample'));
  const previous = process.env.HOME;
  process.env.HOME = dir;
  try {
    const result = runDone({ cwd: dir });
    assert.equal(result.exitCode, 1);
    assert.match(result.text, /Test result: FAIL/);
    assert.match(result.text, /\[ \] Tests passed/);
    assert.match(result.text, /Diffstat/);
    assert.match(result.text, /Result: FAIL/);
  } finally {
    process.env.HOME = previous;
  }
});

test('/done fails when a fake API key appears in the diff, without printing the key', () => {
  const dir = makeRepo(path.join(__dirname, '..', 'examples', 'clean-sample'));
  fs.writeFileSync(path.join(dir, 'notes.txt'), `token=${FAKE_OPENAI}\n`);
  const previous = process.env.HOME;
  process.env.HOME = dir;
  try {
    const result = runDone({ cwd: dir });
    assert.equal(result.exitCode, 1);
    assert.match(result.text, /Test result: PASS/);
    assert.match(result.text, /Secrets in diff: OpenAI API key/);
    assert.match(result.text, /\[ \] No secrets in the diff or test output/);
    assert.equal(result.text.includes(FAKE_OPENAI), false);
    assert.match(result.text, /Result: FAIL/);
  } finally {
    process.env.HOME = previous;
  }
});

test('/done fails when an untracked .env is in the tree', () => {
  const dir = makeRepo(path.join(__dirname, '..', 'examples', 'clean-sample'));
  fs.writeFileSync(path.join(dir, '.env'), 'PORT=3000\n');
  const previous = process.env.HOME;
  process.env.HOME = dir;
  try {
    const result = runDone({ cwd: dir });
    assert.equal(result.exitCode, 1);
    assert.match(result.text, /Sensitive paths in diff: \.env/);
    assert.match(result.text, /\[ \] No sensitive files/);
  } finally {
    process.env.HOME = previous;
  }
});
