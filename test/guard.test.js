'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const { evaluate } = require('../plugin/scripts/lib/evaluate');
const { run } = require('../plugin/scripts/guard');
const { FAKE_OPENAI, DEFAULTS, ROOT, defaults, withConfig } = require('./helpers');

function parse(result) {
  if (!result.stdout.trim()) return null;
  return JSON.parse(result.stdout);
}

test('blocks a prompt that contains a fake API key and does not echo it', () => {
  const output = evaluate({
    hook_event_name: 'UserPromptSubmit',
    prompt: `Use this key ${FAKE_OPENAI} to call the API`,
  }, defaults()).output;
  assert.equal(output.decision, 'block');
  assert.match(output.reason, /OpenAI API key/);
  assert.equal(JSON.stringify(output).includes(FAKE_OPENAI), false);
  assert.match(output.systemMessage, /Safety & Quality Guard stopped this prompt/);
});

test('leaves a normal prompt alone', () => {
  const output = evaluate({
    hook_event_name: 'UserPromptSubmit',
    prompt: 'Add a test for the total function.',
  }, defaults()).output;
  assert.equal(output, null);
});

test('redact mode still stops a prompt and returns a redacted preview', () => {
  const config = withConfig({ secrets: { action: 'redact' } });
  const output = evaluate({
    hook_event_name: 'UserPromptSubmit',
    prompt: `prefix ${FAKE_OPENAI} suffix`,
  }, config).output;
  assert.equal(output.decision, 'block');
  assert.match(output.reason, /\[REDACTED:openai-key\]/);
  assert.match(output.reason, /cannot rewrite a submitted prompt/);
  assert.equal(output.reason.includes(FAKE_OPENAI), false);
});

test('blocks git push --force before the tool runs', () => {
  const output = evaluate({
    hook_event_name: 'PreToolUse',
    tool_name: 'Bash',
    tool_input: { command: 'git push --force origin main' },
    cwd: '/work/app',
  }, defaults(), { projectRoot: '/work/app' }).output;
  assert.equal(output.hookSpecificOutput.permissionDecision, 'deny');
  assert.match(output.hookSpecificOutput.permissionDecisionReason, /git push --force/);
  assert.equal(output.hookSpecificOutput.updatedInput, undefined);
});

test('redact mode rewrites tool input and asks before it runs', () => {
  const config = withConfig({ secrets: { action: 'redact', redactDecision: 'ask' } });
  const output = evaluate({
    hook_event_name: 'PreToolUse',
    tool_name: 'Write',
    tool_input: { file_path: 'src/client.js', content: `const key = "${FAKE_OPENAI}";\n` },
    cwd: '/work/app',
  }, config, { projectRoot: '/work/app' }).output;
  assert.equal(output.hookSpecificOutput.permissionDecision, 'ask');
  assert.equal(output.hookSpecificOutput.updatedInput.content.includes(FAKE_OPENAI), false);
  assert.match(output.hookSpecificOutput.updatedInput.content, /\[REDACTED:openai-key\]/);
  assert.equal(JSON.stringify(output).includes(FAKE_OPENAI), false);
});

test('warns on .env, id_rsa, and wallet seed files without blocking', () => {
  for (const filePath of ['.env', 'secrets/id_rsa', 'keys/seed.txt', 'wallet.dat']) {
    const output = evaluate({
      hook_event_name: 'PreToolUse',
      tool_name: 'Read',
      tool_input: { file_path: filePath },
      cwd: '/work/app',
    }, defaults(), { projectRoot: '/work/app' }).output;
    assert.equal(output.hookSpecificOutput.permissionDecision, undefined);
    assert.match(output.systemMessage, /sensitive|touches/i);
  }
  const example = evaluate({
    hook_event_name: 'PreToolUse',
    tool_name: 'Read',
    tool_input: { file_path: '.env.example' },
    cwd: '/work/app',
  }, defaults(), { projectRoot: '/work/app' }).output;
  assert.equal(example, null);
});

test('a secret and a force push together deny the call', () => {
  const output = evaluate({
    hook_event_name: 'PreToolUse',
    tool_name: 'Bash',
    tool_input: { command: `curl -H "Authorization: Bearer abcdefghijklmnopqrstuvwxyz" && git push --force` },
    cwd: '/work/app',
  }, defaults(), { projectRoot: '/work/app' }).output;
  assert.equal(output.hookSpecificOutput.permissionDecision, 'deny');
  assert.equal(JSON.stringify(output).includes('abcdefghijklmnopqrstuvwxyz'), false);
});

test('guard.js reads hook JSON on stdin the way Claude Code sends it', () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'sg-guard-'));
  const previousHome = process.env.HOME;
  const previousConfig = process.env.SAFETY_GUARD_CONFIG;
  const previousProject = process.env.CLAUDE_PROJECT_DIR;
  process.env.HOME = home;
  process.env.SAFETY_GUARD_CONFIG = DEFAULTS;
  process.env.CLAUDE_PROJECT_DIR = home;
  const blocked = run(JSON.stringify({
    hook_event_name: 'UserPromptSubmit',
    prompt: `Ship with ${FAKE_OPENAI}`,
    cwd: home,
    session_id: 'demo',
  }));
  assert.equal(blocked.exitCode, 0);
  const body = parse(blocked);
  assert.equal(body.decision, 'block');
  assert.equal(blocked.stdout.includes(FAKE_OPENAI), false);

  const clean = run(JSON.stringify({
    hook_event_name: 'UserPromptSubmit',
    prompt: 'Rename the helper.',
    cwd: home,
  }));
  assert.equal(clean.stdout.trim(), '');

  const empty = run('   ');
  assert.equal(empty.stdout, '');
  assert.equal(empty.exitCode, 0);

  const broken = run('{');
  assert.equal(broken.exitCode, 0);
  assert.match(parse(broken).systemMessage, /could not parse/);
  process.env.HOME = previousHome;
  if (previousConfig === undefined) delete process.env.SAFETY_GUARD_CONFIG;
  else process.env.SAFETY_GUARD_CONFIG = previousConfig;
  if (previousProject === undefined) delete process.env.CLAUDE_PROJECT_DIR;
  else process.env.CLAUDE_PROJECT_DIR = previousProject;
});

test('spawned guard blocks force push using the documented stdin payload', () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'sg-spawn-'));
  const result = spawnSync(process.execPath, [path.join(ROOT, 'plugin', 'scripts', 'guard.js')], {
    input: JSON.stringify({
      hook_event_name: 'PreToolUse',
      tool_name: 'Bash',
      tool_input: { command: 'git push --force' },
      cwd: home,
    }),
    encoding: 'utf8',
    env: {
      ...process.env,
      HOME: home,
      SAFETY_GUARD_CONFIG: DEFAULTS,
      CLAUDE_PROJECT_DIR: home,
    },
  });
  assert.equal(result.status, 0);
  const body = JSON.parse(result.stdout);
  assert.equal(body.hookSpecificOutput.hookEventName, 'PreToolUse');
  assert.equal(body.hookSpecificOutput.permissionDecision, 'deny');
});
