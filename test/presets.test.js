'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { loadConfig } = require('../plugin/scripts/lib/config');

function load(body) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sg-preset-'));
  fs.writeFileSync(path.join(dir, 'guard.config.json'), JSON.stringify(body));
  const previous = process.env.SAFETY_GUARD_CONFIG;
  delete process.env.SAFETY_GUARD_CONFIG;
  try {
    return loadConfig({ cwd: dir, projectDir: dir, home: dir }).config;
  } finally {
    if (previous === undefined) delete process.env.SAFETY_GUARD_CONFIG;
    else process.env.SAFETY_GUARD_CONFIG = previous;
  }
}

test('solo asks before publish and force-with-lease', () => {
  const config = load({ preset: 'solo' });
  assert.equal(config.preset, 'solo');
  assert.equal(config.actions.gitPushForce, 'block');
  assert.equal(config.actions.gitPushForceWithLease, 'ask');
  assert.equal(config.actions.publish, 'ask');
  assert.equal(config.actions.rmRfInsideProject, 'ask');
  assert.equal(config.sensitivePaths.action, 'warn');
});

test('team blocks publish and force-with-lease and still asks before discarding local git work', () => {
  const config = load({ preset: 'team' });
  assert.equal(config.actions.publish, 'block');
  assert.equal(config.actions.gitPushForceWithLease, 'block');
  assert.equal(config.actions.rmRfInsideProject, 'block');
  assert.equal(config.actions.gitDiscard, 'ask');
  assert.equal(config.sensitivePaths.action, 'ask');
});

test('strict blocks sensitive paths and a file-level override wins', () => {
  const strict = load({ preset: 'strict' });
  assert.equal(strict.actions.gitDiscard, 'block');
  assert.equal(strict.sensitivePaths.action, 'block');
  const mixed = load({ preset: 'strict', actions: { publish: 'ask' } });
  assert.equal(mixed.actions.publish, 'ask');
  assert.equal(mixed.actions.sendEmail, 'block');
});

test('an unknown preset falls back to solo', () => {
  const config = load({ preset: 'nope' });
  assert.equal(config.preset, 'solo');
  assert.equal(config.actions.publish, 'ask');
});
