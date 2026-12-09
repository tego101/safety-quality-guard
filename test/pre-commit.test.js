'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const { runPreCommit } = require('../plugin/modules/pre-commit/pre-commit');
const { FAKE_OPENAI, ROOT } = require('./helpers');

function git(cwd, args) {
  const result = spawnSync('git', ['-C', cwd, ...args], { encoding: 'utf8' });
  if (result.status !== 0) throw new Error(result.stderr || `git ${args.join(' ')} failed`);
}

function repo() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sg-commit-'));
  git(dir, ['init', '-b', 'main']);
  git(dir, ['config', 'user.email', 'test@example.com']);
  git(dir, ['config', 'user.name', 'Safety Guard Test']);
  fs.writeFileSync(path.join(dir, 'guard.config.json'), JSON.stringify({
    preset: 'solo',
    audit: { enabled: true, path: 'audit.jsonl' },
  }));
  git(dir, ['add', 'guard.config.json']);
  git(dir, ['commit', '-m', 'config']);
  return dir;
}

test('pre-commit blocks a staged fake key and a staged .env, and allows a normal file', () => {
  const dir = repo();
  const previous = process.env.SAFETY_GUARD_CONFIG;
  delete process.env.SAFETY_GUARD_CONFIG;
  try {
    fs.writeFileSync(path.join(dir, 'notes.txt'), `token=${FAKE_OPENAI}\n`);
    git(dir, ['add', 'notes.txt']);
    const blocked = runPreCommit(dir);
    assert.equal(blocked.exitCode, 1);
    assert.match(blocked.text, /OpenAI API key/);
    assert.equal(blocked.text.includes(FAKE_OPENAI), false);
    const log = fs.readFileSync(path.join(dir, 'audit.jsonl'), 'utf8');
    assert.equal(log.includes(FAKE_OPENAI), false);
    assert.match(log, /pre-commit/);

    git(dir, ['reset', 'HEAD']);
    fs.rmSync(path.join(dir, 'notes.txt'));
    fs.writeFileSync(path.join(dir, '.env'), 'PORT=3000\n');
    git(dir, ['add', '.env']);
    const envFile = runPreCommit(dir);
    assert.equal(envFile.exitCode, 1);
    assert.match(envFile.text, /\.env/);

    git(dir, ['reset', 'HEAD']);
    fs.rmSync(path.join(dir, '.env'));
    fs.writeFileSync(path.join(dir, 'readme.txt'), 'hello\n');
    git(dir, ['add', 'readme.txt']);
    const clean = runPreCommit(dir);
    assert.equal(clean.exitCode, 0, clean.text);
  } finally {
    if (previous === undefined) delete process.env.SAFETY_GUARD_CONFIG;
    else process.env.SAFETY_GUARD_CONFIG = previous;
  }
});

test('install-hook writes a marked pre-commit block and keeps an existing hook', () => {
  const dir = repo();
  const hook = path.join(dir, '.git', 'hooks', 'pre-commit');
  fs.mkdirSync(path.dirname(hook), { recursive: true });
  fs.writeFileSync(hook, '#!/bin/sh\necho existing-hook\n');
  const result = spawnSync(process.execPath, [path.join(ROOT, 'plugin', 'scripts', 'cli.js'), 'install-hook', '--cwd', dir], {
    encoding: 'utf8',
  });
  assert.equal(result.status, 0, result.stderr);
  const body = fs.readFileSync(hook, 'utf8');
  assert.match(body, /#!\/bin\/sh/);
  assert.match(body, /safety-quality-guard:start/);
  assert.match(body, /pre-commit\.js/);
  assert.match(body, /existing-hook/);
});
