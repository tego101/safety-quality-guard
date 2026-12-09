#!/usr/bin/env node
'use strict';

// guard report | guard install-hook
// Local files only. No network.

const fs = require('fs');
const path = require('path');
const { loadConfig } = require('./lib/config');
const { resolveProjectRoot } = require('./lib/project');

function argValue(flag) {
  const index = process.argv.indexOf(flag);
  return index >= 0 ? process.argv[index + 1] : '';
}

function loadAudit() {
  const file = path.join(__dirname, '..', 'modules', 'audit', 'index.js');
  if (!fs.existsSync(file)) return null;
  return require(file);
}

function report() {
  const audit = loadAudit();
  if (!audit) {
    process.stderr.write('The audit module is not installed. It ships in the bundle add-on.\n');
    process.exit(1);
  }
  const cwd = argValue('--cwd') ? path.resolve(argValue('--cwd')) : process.cwd();
  const projectRoot = resolveProjectRoot(cwd);
  const { config } = loadConfig({ cwd, projectDir: projectRoot });
  const file = audit.logFile(projectRoot, config);
  process.stdout.write(audit.reportText(file));
}

function installHook() {
  const script = path.join(__dirname, '..', 'modules', 'pre-commit', 'pre-commit.js');
  if (!fs.existsSync(script)) {
    process.stderr.write('The pre-commit module is not installed. It ships in the bundle add-on.\n');
    process.exit(1);
  }
  const cwd = argValue('--cwd') ? path.resolve(argValue('--cwd')) : process.cwd();
  const { spawnSync } = require('child_process');
  const top = spawnSync('git', ['-C', cwd, 'rev-parse', '--show-toplevel'], { encoding: 'utf8' });
  if (top.status !== 0) {
    process.stderr.write('install-hook needs a git repository.\n');
    process.exit(1);
  }
  const root = top.stdout.trim();
  const hookDir = path.join(root, '.git', 'hooks');
  fs.mkdirSync(hookDir, { recursive: true });
  const hookPath = path.join(hookDir, 'pre-commit');
  const node = process.execPath;
  const block = [
    '# safety-quality-guard:start',
    `"${node}" "${script}" || exit $?`,
    '# safety-quality-guard:end',
  ].join('\n');
  let body = '';
  if (fs.existsSync(hookPath)) body = fs.readFileSync(hookPath, 'utf8');
  const start = body.indexOf('# safety-quality-guard:start');
  const end = body.indexOf('# safety-quality-guard:end');
  if (start >= 0 && end > start) {
    body = `${body.slice(0, start)}${block}${body.slice(end + '# safety-quality-guard:end'.length)}`;
  } else if (!body.trim()) {
    body = `#!/bin/sh\n${block}\n`;
  } else {
    const hasShebang = body.startsWith('#!');
    const newline = body.indexOf('\n');
    const shebang = hasShebang && newline >= 0 ? body.slice(0, newline + 1) : '#!/bin/sh\n';
    const rest = hasShebang && newline >= 0 ? body.slice(newline + 1) : body;
    body = `${shebang}${block}\n${rest}`;
  }
  fs.writeFileSync(hookPath, body.endsWith('\n') ? body : `${body}\n`);
  fs.chmodSync(hookPath, 0o755);
  process.stdout.write(`Installed the secret pre-commit hook at ${hookPath}\n`);
}

function help() {
  process.stdout.write([
    'Usage: guard report [--cwd dir]',
    '       guard install-hook [--cwd dir]',
    '',
    'report       Summarize the local audit log.',
    'install-hook Install the secret scanner as .git/hooks/pre-commit.',
    '',
  ].join('\n'));
}

const command = process.argv[2];
if (command === 'report') report();
else if (command === 'install-hook') installHook();
else {
  help();
  if (command && command !== 'help' && command !== '--help') process.exit(1);
}
