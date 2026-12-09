#!/usr/bin/env node
'use strict';

// Claude Code command hook. Reads the event JSON on stdin and prints one
// decision object on stdout. Local pattern checks only. No network.

const fs = require('fs');
const path = require('path');
const { loadConfig } = require('./lib/config');
const { evaluate } = require('./lib/evaluate');
const { inspectCommand } = require('./lib/actions');
const { findSensitivePaths, unique } = require('./lib/paths');
const { resolveProjectRoot } = require('./lib/project');

function loadAudit() {
  const file = path.join(__dirname, '..', 'modules', 'audit', 'index.js');
  if (!fs.existsSync(file)) return null;
  return require(file);
}

function confirmationRecords(input, config, projectRoot) {
  if (!input || input.hook_event_name !== 'PostToolUse') return [];
  const toolInput = input.tool_input && typeof input.tool_input === 'object' ? input.tool_input : {};
  const records = [];
  if (input.tool_name === 'Bash' && typeof toolInput.command === 'string') {
    const findings = inspectCommand(toolInput.command, {
      cwd: input.cwd || projectRoot,
      projectRoot,
      config,
    });
    for (const finding of findings) {
      records.push({ outcome: 'confirmed', rule: finding.rule, summary: finding.summary });
    }
  }
  const names = config.sensitivePaths && config.sensitivePaths.extraNames;
  const sensitive = unique(findSensitivePaths(toolInput, names));
  const level = config.sensitivePaths && config.sensitivePaths.action;
  if (sensitive.length && (level === 'ask' || level === 'block')) {
    records.push({
      outcome: 'confirmed',
      rule: 'sensitivePaths',
      summary: `sensitive file ${sensitive.join(', ')} ran after ${level}`,
    });
  }
  return records;
}

function writeAudit(projectRoot, config, input, records) {
  const audit = loadAudit();
  if (!audit || !records.length) return;
  try {
    audit.append(projectRoot, config, input, records);
  } catch (_err) {
    // A log failure must not hide the allow or deny decision.
  }
}

function run(raw) {
  const text = String(raw || '').trim();
  if (!text) return { exitCode: 0, stdout: '' };
  let input;
  try {
    input = JSON.parse(text);
  } catch (err) {
    const message = `Safety & Quality Guard could not parse hook input (${err.message}). This call was not blocked.`;
    return { exitCode: 0, stdout: `${JSON.stringify({ systemMessage: message })}\n` };
  }
  if (!input || typeof input !== 'object') return { exitCode: 0, stdout: '' };
  try {
    const projectRoot = resolveProjectRoot(input.cwd);
    const { config, warnings } = loadConfig({
      cwd: input.cwd,
      projectDir: process.env.CLAUDE_PROJECT_DIR || projectRoot,
    });
    const result = evaluate(input, config, { warnings, projectRoot });
    const records = (result.records || []).concat(confirmationRecords(input, config, projectRoot));
    writeAudit(projectRoot, config, input, records);
    if (!result.output) return { exitCode: 0, stdout: '' };
    return { exitCode: 0, stdout: `${JSON.stringify(result.output)}\n` };
  } catch (err) {
    const message = `Safety & Quality Guard hit an internal error (${err.message}). This call was not blocked.`;
    return { exitCode: 0, stdout: `${JSON.stringify({ systemMessage: message })}\n` };
  }
}

function main() {
  const chunks = [];
  process.stdin.on('data', (chunk) => chunks.push(chunk));
  process.stdin.on('end', () => {
    const result = run(Buffer.concat(chunks).toString('utf8'));
    if (result.stdout) process.stdout.write(result.stdout);
    process.exit(result.exitCode);
  });
}

if (require.main === module) main();

module.exports = { run };
