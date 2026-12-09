#!/usr/bin/env node
'use strict';

// /done runner. Executes the configured test command, prints the diffstat,
// and exits non-zero when tests fail or the diff contains secrets or
// sensitive files. Local git and the test command only. No network.

const { spawnSync } = require('child_process');
const fs = require('fs');
const path = require('path');
const { loadConfig } = require('./lib/config');
const { describeFindings, redactText, scanText } = require('./lib/secrets');
const { isSensitiveBasename } = require('./lib/paths');

function parseArgs(argv) {
  let cwd = process.cwd();
  for (let i = 2; i < argv.length; i += 1) {
    if (argv[i] === '--cwd' && argv[i + 1]) {
      cwd = path.resolve(argv[i + 1]);
      i += 1;
    }
  }
  return { cwd };
}

function git(cwd, args) {
  return spawnSync('git', ['-C', cwd, ...args], {
    encoding: 'utf8',
    maxBuffer: 10 * 1024 * 1024,
  });
}

function addedLines(diff) {
  return diff.split('\n').filter((line) => line.startsWith('+') && !line.startsWith('+++')).map((line) => line.slice(1)).join('\n');
}

function changedFiles(nameStatus) {
  const files = [];
  for (const line of nameStatus.split('\n')) {
    if (!line.trim()) continue;
    const parts = line.split('\t');
    const status = parts[0];
    if (status.startsWith('D')) continue;
    files.push(parts[parts.length - 1]);
  }
  return files;
}

function box(label, body) {
  const text = body && body.trim() ? body.trimEnd() : '(none)';
  return `${label}\n${text}`;
}

function toolEnv() {
  const env = { ...process.env };
  for (const key of Object.keys(env)) {
    if (key.startsWith('NODE_TEST') || key === 'NODE_CHANNEL_FD') delete env[key];
  }
  return env;
}

function loadQuality() {
  const file = path.join(__dirname, '..', 'modules', 'quality', 'index.js');
  if (!fs.existsSync(file)) return null;
  return require(file);
}

function mark(ok) {
  return ok ? 'x' : ' ';
}

function runDone(options) {
  const cwd = path.resolve(options.cwd || process.cwd());
  const { config } = loadConfig({ cwd, projectDir: process.env.CLAUDE_PROJECT_DIR || cwd });
  const testCommand = process.env.SAFETY_GUARD_TEST_COMMAND || config.done.testCommand;
  const timeout = Number(config.done.timeoutMs) || 300000;
  const lines = [];
  lines.push('Safety & Quality Guard — /done');
  lines.push('');
  lines.push(`Project: ${cwd}`);
  lines.push(`Test command: ${testCommand}`);

  const tests = spawnSync(testCommand, {
    cwd,
    shell: '/bin/sh',
    encoding: 'utf8',
    timeout,
    env: toolEnv(),
    maxBuffer: 10 * 1024 * 1024,
  });
  const testOutput = `${tests.stdout || ''}${tests.stderr || ''}`.trim();
  const redactedTest = redactText(testOutput, config);
  const testPassed = tests.status === 0 && !tests.error;
  lines.push(`Test result: ${testPassed ? 'PASS' : 'FAIL'} (exit ${tests.status == null ? 'none' : tests.status})`);
  if (tests.error) lines.push(`Test error: ${tests.error.message}`);
  lines.push('');
  lines.push(box('Test output', redactedTest.text || '(no output)'));
  if (redactedTest.findings.length) {
    lines.push(`Secrets in test output were redacted: ${describeFindings(redactedTest.findings)}`);
  }
  lines.push('');

  const inside = git(cwd, ['rev-parse', '--is-inside-work-tree']);
  const isRepo = inside.status === 0 && inside.stdout.trim() === 'true';
  let secretFindings = [];
  let sensitive = [];
  let gitProblem = null;
  let qualityFindings = [];
  let diffText = '';
  const quality = loadQuality();
  const qualityConfig = config.done.quality;

  if (!isRepo) {
    gitProblem = 'Not a git repository, so the diff was not scanned.';
    lines.push(box('Diffstat', gitProblem));
  } else {
    const head = git(cwd, ['rev-parse', '--verify', 'HEAD']);
    const hasHead = head.status === 0;
    const stat = git(cwd, hasHead ? ['diff', '--stat', 'HEAD'] : ['diff', '--stat']);
    const diff = git(cwd, hasHead ? ['diff', 'HEAD'] : ['diff']);
    const cached = hasHead ? { stdout: '', error: null } : git(cwd, ['diff', '--cached']);
    const names = git(cwd, hasHead ? ['diff', '--name-status', 'HEAD'] : ['diff', '--name-status', '--cached']);
    const untracked = git(cwd, ['ls-files', '--others', '--exclude-standard']);
    if (stat.error || diff.error || cached.error) {
      gitProblem = 'git diff was too large to scan.';
    }
    const untrackedFiles = (untracked.stdout || '').split('\n').map((file) => file.trim()).filter(Boolean);
    const statText = [
      (stat.stdout || '').trim() || '(no changes against HEAD)',
      (cached.stdout || '').trim() ? `Staged:\n${cached.stdout.trim()}` : '',
      untrackedFiles.length ? `Untracked:\n${untrackedFiles.join('\n')}` : '',
    ].filter(Boolean).join('\n');
    lines.push(box('Diffstat', statText));
    lines.push('');

    const chunks = [addedLines(diff.stdout || ''), addedLines(cached.stdout || '')];
    for (const file of untrackedFiles) {
      const full = path.join(cwd, file);
      try {
        const info = fs.statSync(full);
        if (!info.isFile() || info.size > 512 * 1024) {
          chunks.push(`\n# skipped ${file} (missing or larger than 512KB)`);
          continue;
        }
        chunks.push(fs.readFileSync(full, 'utf8'));
      } catch (_err) {
        chunks.push(`\n# skipped ${file}`);
      }
    }
    diffText = `${diff.stdout || ''}\n${cached.stdout || ''}`;
    secretFindings = scanText(chunks.join('\n'), config);
    if (quality && qualityConfig && typeof qualityConfig === 'object') {
      const untrackedPayload = [];
      for (const file of untrackedFiles) {
        const full = path.join(cwd, file);
        try {
          const info = fs.statSync(full);
          if (!info.isFile() || info.size > 512 * 1024) continue;
          untrackedPayload.push({ file, text: fs.readFileSync(full, 'utf8') });
        } catch (_err) {
          // Missing untracked paths are already noted by the secret scan.
        }
      }
      qualityFindings = quality.scan({ diff: diffText, untracked: untrackedPayload, quality: qualityConfig });
    }
    const fromDiff = changedFiles(names.stdout || '');
    sensitive = [...fromDiff, ...untrackedFiles].filter((file) => (
      isSensitiveBasename(path.basename(file), config.sensitivePaths.extraNames)
    ));
    if (secretFindings.length) {
      lines.push(`Secrets in diff: ${describeFindings(secretFindings)}`);
    } else {
      lines.push('Secrets in diff: none');
    }
    if (sensitive.length) lines.push(`Sensitive paths in diff: ${sensitive.join(', ')}`);
    else lines.push('Sensitive paths in diff: none');
    if (gitProblem) lines.push(gitProblem);
    if (qualityFindings.length) {
      lines.push('Quality');
      for (const finding of qualityFindings) {
        lines.push(`  ${finding.file}: ${finding.summary}`);
      }
    } else if (quality && qualityConfig && typeof qualityConfig === 'object') {
      lines.push('Quality: no TODO, console.log, debugger, or weakened tests in the diff');
    }
  }

  const secretsFail = config.done.failOnSecrets && (
    secretFindings.length > 0
    || redactedTest.findings.length > 0
    || (config.done.requireGit && !!gitProblem)
  );
  const pathsFail = config.done.failOnSensitivePaths && sensitive.length > 0;
  const todoFail = qualityFindings.some((finding) => finding.kind === 'todo');
  const consoleFail = qualityFindings.some((finding) => finding.kind === 'consoleLog' || finding.kind === 'debugger');
  const weakenedFail = qualityFindings.some((finding) => finding.kind === 'weakenedTests');
  const qualityFail = todoFail || consoleFail || weakenedFail;
  const failed = !testPassed || secretsFail || pathsFail || qualityFail;

  lines.push('');
  lines.push('Checklist');
  lines.push(`  [${testPassed ? 'x' : ' '}] Tests passed`);
  if (!config.done.failOnSecrets) lines.push('  [-] Secret scan disabled in guard.config.json');
  else if (!isRepo && config.done.requireGit) lines.push('  [ ] Diff scanned for secrets (not a git repository)');
  else lines.push(`  [${secretFindings.length || redactedTest.findings.length || gitProblem ? ' ' : 'x'}] No secrets in the diff or test output`);
  if (config.done.failOnSensitivePaths) {
    lines.push(`  [${mark(!sensitive.length)}] No sensitive files in the diff (.env, private keys, wallet seeds)`);
  }
  if (quality && qualityConfig && typeof qualityConfig === 'object') {
    lines.push(`  [${mark(!todoFail)}] No TODO or FIXME added`);
    lines.push(`  [${mark(!consoleFail)}] No console.log or debugger added`);
    lines.push(`  [${mark(!weakenedFail)}] Tests were not weakened to pass`);
  } else if (!quality) {
    lines.push('  [-] Quality gate not installed (bundle module)');
  }
  for (const item of config.done.manualChecklist) lines.push(`  [ ] ${item}`);
  lines.push('');
  lines.push(`Result: ${failed ? 'FAIL' : 'PASS'}`);
  return { exitCode: failed ? 1 : 0, text: `${lines.join('\n')}\n` };
}

function main() {
  const args = parseArgs(process.argv);
  const result = runDone(args);
  process.stdout.write(result.text);
  process.exit(result.exitCode);
}

if (require.main === module) main();

module.exports = { runDone };
