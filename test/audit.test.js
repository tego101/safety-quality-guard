'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const audit = require('../plugin/modules/audit');
const { run } = require('../plugin/scripts/guard');
const { FAKE_OPENAI, DEFAULTS, ROOT } = require('./helpers');

test('the audit log records a block without the secret and report summarizes it', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sg-audit-'));
  const config = {
    preset: 'solo',
    audit: { enabled: true, path: path.join(dir, 'audit.jsonl') },
    secrets: { action: 'block', allow: [], extraPatterns: [] },
    actions: { gitPushForce: 'block' },
  };
  audit.append(dir, config, { hook_event_name: 'UserPromptSubmit', session_id: 's1' }, [
    { outcome: 'blocked', rule: 'secrets', summary: 'OpenAI API key' },
  ]);
  audit.append(dir, config, { tool_name: 'Bash', session_id: 's1' }, [
    { outcome: 'blocked', rule: 'gitPushForce', summary: 'git push --force (or a + refspec) rewrites remote history' },
    { outcome: 'confirmed', rule: 'publish', summary: 'this command publishes a package or GitHub release' },
  ]);
  const raw = fs.readFileSync(config.audit.path, 'utf8');
  assert.equal(raw.includes(FAKE_OPENAI), false);
  const text = audit.reportText(config.audit.path);
  assert.match(text, /blocked: 2/);
  assert.match(text, /confirmed: 1/);
  assert.match(text, /gitPushForce: 1 blocked/);
  assert.match(text, /Events: 3/);
});

test('guard.js appends a blocked force-push when the hook runs', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sg-audit-hook-'));
  const configFile = path.join(dir, 'guard.config.json');
  fs.writeFileSync(configFile, JSON.stringify({
    preset: 'solo',
    audit: { enabled: true, path: 'audit.jsonl' },
  }));
  const previousHome = process.env.HOME;
  const previousConfig = process.env.SAFETY_GUARD_CONFIG;
  const previousProject = process.env.CLAUDE_PROJECT_DIR;
  process.env.HOME = dir;
  process.env.SAFETY_GUARD_CONFIG = configFile;
  process.env.CLAUDE_PROJECT_DIR = dir;
  try {
    const blocked = run(JSON.stringify({
      hook_event_name: 'UserPromptSubmit',
      prompt: `token ${FAKE_OPENAI}`,
      cwd: dir,
      session_id: 'demo',
    }));
    assert.equal(blocked.stdout.includes(FAKE_OPENAI), false);
    const ran = run(JSON.stringify({
      hook_event_name: 'PostToolUse',
      tool_name: 'Bash',
      tool_input: { command: 'npm publish' },
      cwd: dir,
      session_id: 'demo',
    }));
    assert.equal(ran.stdout.trim(), '');
  } finally {
    process.env.HOME = previousHome;
    if (previousConfig === undefined) delete process.env.SAFETY_GUARD_CONFIG;
    else process.env.SAFETY_GUARD_CONFIG = previousConfig;
    if (previousProject === undefined) delete process.env.CLAUDE_PROJECT_DIR;
    else process.env.CLAUDE_PROJECT_DIR = previousProject;
  }
  const log = fs.readFileSync(path.join(dir, 'audit.jsonl'), 'utf8');
  assert.equal(log.includes(FAKE_OPENAI), false);
  assert.match(log, /"outcome":"blocked"/);
  assert.match(log, /"rule":"secrets"/);
  assert.match(log, /"outcome":"confirmed"/);
  assert.match(log, /"rule":"publish"/);

  const report = spawnSync(process.execPath, [path.join(ROOT, 'plugin', 'scripts', 'cli.js'), 'report', '--cwd', dir], {
    encoding: 'utf8',
    env: { ...process.env, HOME: dir, SAFETY_GUARD_CONFIG: configFile, CLAUDE_PROJECT_DIR: dir },
  });
  assert.equal(report.status, 0, report.stderr);
  assert.match(report.stdout, /secrets:/);
  assert.match(report.stdout, /publish:/);
  assert.equal(report.stdout.includes(FAKE_OPENAI), false);
});

test('the template config file is the one the hook documents', () => {
  assert.equal(fs.existsSync(DEFAULTS), true);
  const body = JSON.parse(fs.readFileSync(DEFAULTS, 'utf8'));
  assert.equal(body.preset, 'solo');
});
