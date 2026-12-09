'use strict';

const fs = require('fs');
const path = require('path');

function enabled(config) {
  return !config.audit || config.audit.enabled !== false;
}

function logFile(projectRoot, config) {
  const configured = (config.audit && config.audit.path) || '.safety-guard/audit.jsonl';
  return path.isAbsolute(configured) ? configured : path.join(projectRoot, configured);
}

function append(projectRoot, config, input, records) {
  if (!enabled(config) || !records || !records.length) return null;
  const file = logFile(projectRoot, config);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  for (const record of records) {
    const entry = {
      ts: new Date().toISOString(),
      outcome: record.outcome,
      rule: record.rule,
      summary: record.summary,
      tool: (input && (input.tool_name || input.hook_event_name)) || '',
      session: (input && input.session_id) || '',
    };
    fs.appendFileSync(file, `${JSON.stringify(entry)}\n`);
  }
  return file;
}

function readEntries(file) {
  if (!file || !fs.existsSync(file)) return [];
  const entries = [];
  for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
    if (!line.trim()) continue;
    try {
      entries.push(JSON.parse(line));
    } catch (_err) {
      entries.push({ outcome: 'unreadable', rule: 'log', summary: 'skipped a damaged line' });
    }
  }
  return entries;
}

function reportText(file) {
  const entries = readEntries(file);
  const byOutcome = {};
  const byRule = {};
  for (const entry of entries) {
    const outcome = entry.outcome || 'unknown';
    const rule = entry.rule || 'unknown';
    byOutcome[outcome] = (byOutcome[outcome] || 0) + 1;
    if (!byRule[rule]) byRule[rule] = {};
    byRule[rule][outcome] = (byRule[rule][outcome] || 0) + 1;
  }
  const lines = [];
  lines.push('Safety & Quality Guard — report');
  lines.push('');
  lines.push(`Log: ${file}`);
  lines.push(`Events: ${entries.length}`);
  if (!entries.length) {
    lines.push('No blocked, asked, or confirmed actions are recorded yet.');
    return `${lines.join('\n')}\n`;
  }
  lines.push('');
  lines.push('By outcome');
  for (const outcome of Object.keys(byOutcome).sort()) {
    lines.push(`  ${outcome}: ${byOutcome[outcome]}`);
  }
  lines.push('');
  lines.push('By rule');
  for (const rule of Object.keys(byRule).sort()) {
    const parts = Object.keys(byRule[rule]).sort().map((outcome) => `${byRule[rule][outcome]} ${outcome}`);
    lines.push(`  ${rule}: ${parts.join(', ')}`);
  }
  lines.push('');
  lines.push('Latest');
  const latest = entries.slice(-8);
  for (const entry of latest) {
    lines.push(`  ${entry.ts || ''}  ${entry.outcome || ''}  ${entry.rule || ''}  ${entry.summary || ''}`);
  }
  return `${lines.join('\n')}\n`;
}

module.exports = {
  enabled,
  logFile,
  append,
  readEntries,
  reportText,
};
