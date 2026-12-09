'use strict';

const ASSERTION = /\b(?:assert\b|expect\s*\(|should\.)/;
const SKIP = /\b(?:it|test|describe)\.skip\b|\b(?:xit|xtest|xdescribe)\s*\(|\bpytest\.skip\b|\bunittest\.skip\b/;
const TODO = /\b(?:TODO|FIXME)\b/;
const CONSOLE = /\bconsole\.(?:log|debug|dir|info)\s*\(/;
const DEBUGGER = /(^|[^.\w])debugger\b/;

function isTestFile(file) {
  const name = String(file || '').replace(/\\/g, '/');
  return (
    /(^|\/)(test|tests|__tests__|spec)\//.test(name)
    || /\.(?:test|spec)\.[cm]?[jt]sx?$/.test(name)
    || /(^|\/)test_.+\.py$/.test(name)
    || /_test\.py$/.test(name)
    || /_test\.go$/.test(name)
  );
}

function parseDiff(diff) {
  const files = [];
  let current = null;
  let hunk = null;
  for (const line of String(diff || '').split('\n')) {
    if (line.startsWith('diff --git ')) {
      current = { file: '', added: [], removed: [], hunks: [] };
      hunk = null;
      files.push(current);
      continue;
    }
    if (!current) continue;
    if (line.startsWith('+++ ')) {
      const name = line.slice(4).trim().replace(/^b\//, '');
      current.file = name === '/dev/null' ? '' : name;
      continue;
    }
    if (line.startsWith('@@')) {
      hunk = { added: [], removed: [] };
      current.hunks.push(hunk);
      continue;
    }
    if (!current.file || !hunk) continue;
    if (line.startsWith('+') && !line.startsWith('+++')) {
      const text = line.slice(1);
      current.added.push(text);
      hunk.added.push(text);
    } else if (line.startsWith('-') && !line.startsWith('---')) {
      const text = line.slice(1);
      current.removed.push(text);
      hunk.removed.push(text);
    }
  }
  return files.filter((file) => file.file);
}

function lineFindings(file, lines, quality) {
  const found = [];
  lines.forEach((text, index) => {
    if (quality.todo !== false && TODO.test(text)) {
      found.push({ kind: 'todo', file, line: index + 1, summary: 'Added line contains TODO or FIXME' });
    }
    if (quality.consoleLog !== false && CONSOLE.test(text)) {
      found.push({ kind: 'consoleLog', file, line: index + 1, summary: 'Added line contains console.log' });
    }
    if (quality.debugger !== false && DEBUGGER.test(text)) {
      found.push({ kind: 'debugger', file, line: index + 1, summary: 'Added line contains debugger' });
    }
  });
  return found;
}

function weakened(file, added, removed, hunks) {
  if (!isTestFile(file)) return [];
  const found = [];
  const skips = added.filter((line) => SKIP.test(line));
  if (skips.length) {
    found.push({
      kind: 'weakenedTests',
      file,
      summary: `Test file adds ${skips.length} skipped test`,
    });
  }
  const removedAssertions = removed.filter((line) => ASSERTION.test(line)).length;
  const addedAssertions = added.filter((line) => ASSERTION.test(line)).length;
  if (removedAssertions > addedAssertions) {
    found.push({
      kind: 'weakenedTests',
      file,
      summary: `Test file removes ${removedAssertions - addedAssertions} assertion`,
    });
  }
  for (const hunk of hunks || []) {
    const gone = hunk.removed.filter((line) => ASSERTION.test(line)).map((line) => line.trim());
    const came = hunk.added.filter((line) => ASSERTION.test(line)).map((line) => line.trim());
    if (!gone.length || !came.length) continue;
    const changed = gone.some((line) => !came.includes(line)) && came.some((line) => !gone.includes(line));
    if (changed) {
      found.push({
        kind: 'weakenedTests',
        file,
        summary: 'Test file replaces an assertion in the same hunk',
      });
      break;
    }
  }
  return found;
}

function scan(options) {
  const quality = options.quality || {};
  const findings = [];
  for (const file of parseDiff(options.diff)) {
    findings.push(...lineFindings(file.file, file.added, quality));
    if (quality.weakenedTests !== false) {
      findings.push(...weakened(file.file, file.added, file.removed, file.hunks));
    }
  }
  for (const file of options.untracked || []) {
    const lines = String(file.text || '').split('\n');
    findings.push(...lineFindings(file.file, lines, quality));
    if (quality.weakenedTests !== false && isTestFile(file.file)) {
      const skips = lines.filter((line) => SKIP.test(line));
      if (skips.length) {
        findings.push({
          kind: 'weakenedTests',
          file: file.file,
          summary: `Untracked test file adds ${skips.length} skipped test`,
        });
      }
    }
  }
  return findings;
}

module.exports = {
  scan,
  parseDiff,
  isTestFile,
};
