#!/usr/bin/env node
'use strict';

// Git pre-commit hook. Scans the staged diff with the same secret patterns
// as the Claude Code hooks. Local git only. No network.

const { spawnSync } = require('child_process');
const fs = require('fs');
const path = require('path');
const { loadConfig } = require('../../scripts/lib/config');
const { describeFindings, scanText } = require('../../scripts/lib/secrets');
const { isSensitiveBasename } = require('../../scripts/lib/paths');

function git(cwd, args) {
  return spawnSync('git', ['-C', cwd, ...args], {
    encoding: 'utf8',
    maxBuffer: 10 * 1024 * 1024,
  });
}

function addedLines(diff) {
  return diff.split('\n').filter((line) => line.startsWith('+') && !line.startsWith('+++')).map((line) => line.slice(1)).join('\n');
}

function stagedFiles(nameStatus) {
  const files = [];
  for (const line of nameStatus.split('\n')) {
    if (!line.trim()) continue;
    const parts = line.split('\t');
    if (parts[0].startsWith('D')) continue;
    files.push(parts[parts.length - 1]);
  }
  return files;
}

function runPreCommit(cwd) {
  const rootResult = git(cwd, ['rev-parse', '--show-toplevel']);
  if (rootResult.status !== 0) {
    return { exitCode: 1, text: 'Safety & Quality Guard pre-commit: this directory is not a git repository.\n' };
  }
  const root = rootResult.stdout.trim();
  const { config } = loadConfig({ cwd: root, projectDir: root });
  const diff = git(root, ['diff', '--cached', '--diff-filter=ACMR']);
  const names = git(root, ['diff', '--cached', '--name-status', '--diff-filter=ACMR']);
  if (diff.error || names.error) {
    return { exitCode: 1, text: 'Safety & Quality Guard pre-commit: the staged diff was too large to scan.\n' };
  }
  const findings = scanText(addedLines(diff.stdout || ''), config);
  const sensitive = stagedFiles(names.stdout || '').filter((file) => (
    isSensitiveBasename(path.basename(file), config.sensitivePaths.extraNames)
  ));
  if (!findings.length && !sensitive.length) return { exitCode: 0, text: '' };

  const lines = ['Safety & Quality Guard pre-commit blocked this commit.'];
  if (findings.length) lines.push(`Secrets: ${describeFindings(findings)}`);
  if (sensitive.length) lines.push(`Sensitive files: ${sensitive.join(', ')}`);
  lines.push('Nothing was uploaded. Remove the secret, or add an allow entry in guard.config.json.');
  const text = `${lines.join('\n')}\n`;

  try {
    const auditPath = path.join(__dirname, '..', 'audit', 'index.js');
    if (fs.existsSync(auditPath)) {
      const audit = require(auditPath);
      const records = [];
      if (findings.length) records.push({ outcome: 'blocked', rule: 'secrets', summary: describeFindings(findings) });
      if (sensitive.length) {
        records.push({ outcome: 'blocked', rule: 'sensitivePaths', summary: `sensitive file ${sensitive.join(', ')}` });
      }
      audit.append(root, config, { hook_event_name: 'pre-commit' }, records);
    }
  } catch (_err) {
    // The commit block still stands if the local log cannot be written.
  }
  return { exitCode: 1, text };
}

function main() {
  const cwd = process.argv.includes('--cwd')
    ? path.resolve(process.argv[process.argv.indexOf('--cwd') + 1])
    : process.cwd();
  const result = runPreCommit(cwd);
  if (result.text) process.stdout.write(result.text);
  process.exit(result.exitCode);
}

if (require.main === module) main();

module.exports = { runPreCommit };
