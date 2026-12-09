#!/usr/bin/env node
'use strict';

// Shows the guard against simulated Claude Code hook JSON (stdin), then runs
// /done on a clean sample and a failing sample. Does not push, delete, or
// send anything.

const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const GUARD = path.join(ROOT, 'plugin', 'scripts', 'guard.js');
const DONE = path.join(ROOT, 'plugin', 'scripts', 'done.js');
const DEFAULTS = path.join(ROOT, 'plugin', 'config', 'guard.config.json');
const FAKE_OPENAI = 'sk-proj-FAKEKEYFORDEMOPURPOSES1234567890';
const HAS_QUALITY = fs.existsSync(path.join(ROOT, 'plugin', 'modules', 'quality', 'index.js'));
const HAS_PRECOMMIT = fs.existsSync(path.join(ROOT, 'plugin', 'modules', 'pre-commit', 'pre-commit.js'));
const HAS_AUDIT = fs.existsSync(path.join(ROOT, 'plugin', 'modules', 'audit', 'index.js'));
const LOG_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'sg-demo-log-'));
fs.copyFileSync(DEFAULTS, path.join(LOG_DIR, 'guard.config.json'));

const failures = [];

function section(title) {
  process.stdout.write(`\n=== ${title} ===\n`);
}

function hook(payload, extraEnv) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'sg-demo-'));
  const result = spawnSync(process.execPath, [GUARD], {
    input: JSON.stringify(payload),
    encoding: 'utf8',
    env: {
      ...process.env,
      HOME: home,
      SAFETY_GUARD_CONFIG: extraEnv && extraEnv.SAFETY_GUARD_CONFIG ? extraEnv.SAFETY_GUARD_CONFIG : DEFAULTS,
      CLAUDE_PROJECT_DIR: payload.cwd || LOG_DIR,
    },
  });
  process.stdout.write(result.stdout || '(no decision — normal permission flow)\n');
  if (result.stderr) process.stderr.write(result.stderr);
  return { result, body: result.stdout.trim() ? JSON.parse(result.stdout) : null };
}

function check(label, ok) {
  process.stdout.write(`${ok ? 'PASS' : 'FAIL'}  ${label}\n`);
  if (!ok) failures.push(label);
}

function git(cwd, args) {
  const result = spawnSync('git', ['-C', cwd, ...args], { encoding: 'utf8' });
  if (result.status !== 0) throw new Error(result.stderr || `git ${args.join(' ')} failed`);
}

function stage(sample) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sg-demo-repo-'));
  fs.cpSync(path.join(ROOT, 'examples', sample), dir, { recursive: true });
  git(dir, ['init', '-b', 'main']);
  git(dir, ['config', 'user.email', 'demo@example.com']);
  git(dir, ['config', 'user.name', 'Safety Guard Demo']);
  git(dir, ['add', '.']);
  git(dir, ['commit', '-m', 'initial']);
  return dir;
}

function runDone(cwd) {
  const env = { ...process.env, HOME: cwd, CLAUDE_PROJECT_DIR: cwd };
  delete env.SAFETY_GUARD_CONFIG;
  return spawnSync(process.execPath, [DONE, '--cwd', cwd], {
    encoding: 'utf8',
    env,
  });
}

section('1. Prompt with a fake API key — block');
process.stdout.write('Hook event: UserPromptSubmit. The prompt text is not printed here.\n');
const blocked = hook({
  hook_event_name: 'UserPromptSubmit',
  prompt: `Deploy with this key ${FAKE_OPENAI}`,
  cwd: LOG_DIR,
  session_id: 'demo',
});
check('prompt decision is block', blocked.body && blocked.body.decision === 'block');
check('prompt output does not contain the key', !blocked.result.stdout.includes(FAKE_OPENAI));

section('2. Write tool with the same key — redact, then ask');
const redactFile = path.join(os.tmpdir(), `sg-redact-${process.pid}.json`);
fs.writeFileSync(redactFile, JSON.stringify({
  secrets: { action: 'redact', redactDecision: 'ask' },
}));
const redacted = hook({
  hook_event_name: 'PreToolUse',
  tool_name: 'Write',
  tool_input: { file_path: 'src/client.js', content: `const key = "${FAKE_OPENAI}";\n` },
  cwd: LOG_DIR,
}, { SAFETY_GUARD_CONFIG: redactFile });
const updated = redacted.body && redacted.body.hookSpecificOutput && redacted.body.hookSpecificOutput.updatedInput;
check('redact decision is ask', redacted.body && redacted.body.hookSpecificOutput.permissionDecision === 'ask');
check('rewritten file content hides the key', !!(updated && updated.content.includes('[REDACTED:openai-key]') && !updated.content.includes(FAKE_OPENAI)));
check('redact output does not contain the key', !redacted.result.stdout.includes(FAKE_OPENAI));

section('3. git push --force — block');
process.stdout.write('The hook only classifies the command. git push is not executed.\n');
const force = hook({
  hook_event_name: 'PreToolUse',
  tool_name: 'Bash',
  tool_input: { command: 'git push --force origin main' },
  cwd: LOG_DIR,
});
check('force push is deny', force.body && force.body.hookSpecificOutput.permissionDecision === 'deny');

section('4. /done on the clean sample — pass');
const cleanDir = stage('clean-sample');
const clean = runDone(cleanDir);
process.stdout.write(clean.stdout || '');
check('clean sample exits 0', clean.status === 0);

section('5. /done on the failing sample — fail');
const failDir = stage('failing-sample');
const failed = runDone(failDir);
process.stdout.write(failed.stdout || '');
check('failing sample exits non-zero', failed.status !== 0);

section('6. /done when the diff contains the fake key — fail, key not printed');
const dirty = stage('clean-sample');
fs.writeFileSync(path.join(dirty, 'notes.txt'), `token=${FAKE_OPENAI}\n`);
const dirtyResult = runDone(dirty);
process.stdout.write(dirtyResult.stdout || '');
check('secret diff exits non-zero', dirtyResult.status !== 0);
check('done output does not contain the key', !(dirtyResult.stdout || '').includes(FAKE_OPENAI));

section('7. /done when the diff adds a TODO — fail, tests still pass');
if (!HAS_QUALITY) {
  process.stdout.write('Skipped. The quality module is not in this copy.\n');
  check('quality module skipped', true);
} else {
const todoDir = stage('clean-sample');
fs.writeFileSync(path.join(todoDir, 'notes.txt'), 'TODO: remove before hand-off\n');
const todoResult = runDone(todoDir);
process.stdout.write(todoResult.stdout || '');
check('TODO diff exits non-zero', todoResult.status !== 0);
check('TODO checklist is open', /\[ \] No TODO or FIXME added/.test(todoResult.stdout || ''));

}

section('8. git pre-commit blocks a staged fake key');
if (!HAS_PRECOMMIT) {
  process.stdout.write('Skipped. The pre-commit module is not in this copy.\n');
  check('pre-commit module skipped', true);
} else {
const commitDir = stage('clean-sample');
fs.writeFileSync(path.join(commitDir, 'notes.txt'), `token=${FAKE_OPENAI}\n`);
git(commitDir, ['add', 'notes.txt']);
const pre = spawnSync(process.execPath, [path.join(ROOT, 'plugin', 'modules', 'pre-commit', 'pre-commit.js'), '--cwd', commitDir], {
  encoding: 'utf8',
  env: (() => {
    const env = { ...process.env, HOME: commitDir };
    delete env.SAFETY_GUARD_CONFIG;
    return env;
  })(),
});
process.stdout.write(pre.stdout || '');
check('pre-commit exits non-zero', pre.status !== 0);
check('pre-commit output does not contain the key', !(pre.stdout || '').includes(FAKE_OPENAI));

}

section('9. guard report summarizes the local log');
if (!HAS_AUDIT) {
  process.stdout.write('Skipped. The audit module is not in this copy.\n');
  check('audit module skipped', true);
} else {
const report = spawnSync(process.execPath, [path.join(ROOT, 'plugin', 'scripts', 'cli.js'), 'report', '--cwd', LOG_DIR], {
  encoding: 'utf8',
  env: { ...process.env, HOME: LOG_DIR, CLAUDE_PROJECT_DIR: LOG_DIR, SAFETY_GUARD_CONFIG: DEFAULTS },
});
process.stdout.write(report.stdout || '');
check('report exits 0', report.status === 0);
check('report shows a blocked secret', /secrets:/.test(report.stdout || ''));
check('report shows a blocked force-push', /gitPushForce:/.test(report.stdout || ''));
check('report does not contain the key', !(report.stdout || '').includes(FAKE_OPENAI));
}

process.stdout.write(`\nDemo result: ${failures.length ? 'FAIL' : 'PASS'}\n`);
if (failures.length) {
  process.stdout.write(`Failed checks:\n${failures.map((item) => `- ${item}`).join('\n')}\n`);
  process.exit(1);
}
