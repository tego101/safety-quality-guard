'use strict';

const path = require('path');

// A small POSIX-ish splitter. It does not run a shell. Unresolved $VARS stay
// literal so the action guard can fail closed on rm paths that still contain them.

function splitCompound(command) {
  const parts = [];
  let cur = '';
  let quote = null;
  for (let i = 0; i < command.length; i += 1) {
    const ch = command[i];
    if (quote) {
      cur += ch;
      if (ch === '\\' && quote === '"' && i + 1 < command.length) {
        cur += command[i + 1];
        i += 1;
        continue;
      }
      if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      cur += ch;
      continue;
    }
    if (ch === '\\' && i + 1 < command.length) {
      cur += command[i + 1];
      i += 1;
      continue;
    }
    if (ch === '\n' || ch === ';') {
      parts.push(cur);
      cur = '';
      continue;
    }
    if ((ch === '&' && command[i + 1] === '&') || (ch === '|' && command[i + 1] === '|')) {
      parts.push(cur);
      cur = '';
      i += 1;
      continue;
    }
    if (ch === '|') {
      parts.push(cur);
      cur = '';
      continue;
    }
    cur += ch;
  }
  parts.push(cur);
  return parts.map((part) => part.trim()).filter(Boolean);
}

function extractSubstitutions(segment) {
  const nested = [];
  for (let i = 0; i < segment.length; i += 1) {
    if (segment[i] === '`') {
      const end = segment.indexOf('`', i + 1);
      if (end > i) {
        nested.push(segment.slice(i + 1, end));
        i = end;
      }
      continue;
    }
    if (segment[i] === '$' && segment[i + 1] === '(') {
      let depth = 1;
      let j = i + 2;
      for (; j < segment.length && depth > 0; j += 1) {
        if (segment[j] === '(') depth += 1;
        else if (segment[j] === ')') depth -= 1;
      }
      nested.push(segment.slice(i + 2, j - 1));
      i = j - 1;
    }
  }
  return nested;
}

function tokenize(segment) {
  const tokens = [];
  let cur = '';
  let quote = null;
  for (let i = 0; i < segment.length; i += 1) {
    const ch = segment[i];
    if (quote) {
      if (ch === quote) {
        quote = null;
        continue;
      }
      if (quote === '"' && ch === '\\' && i + 1 < segment.length) {
        cur += segment[i + 1];
        i += 1;
        continue;
      }
      cur += ch;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      continue;
    }
    if (ch === '\\' && i + 1 < segment.length) {
      cur += segment[i + 1];
      i += 1;
      continue;
    }
    if (/\s/.test(ch)) {
      if (cur) tokens.push(cur);
      cur = '';
      continue;
    }
    cur += ch;
  }
  if (cur) tokens.push(cur);
  return tokens;
}

function basename(token) {
  if (!token) return '';
  return path.posix.basename(token);
}

function normalizeArgv(argv) {
  let args = argv.slice();
  const wrappers = new Set(['command', 'nohup', 'nice', 'time']);
  let guard = 0;
  while (args.length && guard < 8) {
    guard += 1;
    const base = basename(args[0]);
    if (base === 'sudo') {
      let i = 1;
      while (i < args.length) {
        const token = args[i];
        if (token === '--') {
          i += 1;
          break;
        }
        if (token === '-u' || token === '-g' || token === '--user' || token === '--group') {
          i += 2;
          continue;
        }
        if (token.startsWith('-')) {
          i += 1;
          continue;
        }
        break;
      }
      args = args.slice(i);
      continue;
    }
    if (base === 'stdbuf') {
      let i = 1;
      while (i < args.length && args[i].startsWith('-')) {
        if (args[i] === '-i' || args[i] === '-o' || args[i] === '-e') i += 2;
        else i += 1;
      }
      args = args.slice(i);
      continue;
    }
    if (wrappers.has(base)) {
      args = args.slice(1);
      continue;
    }
    if (base === 'env') {
      args = args.slice(1);
      while (args.length && (args[0].startsWith('-') || /^[A-Za-z_][A-Za-z0-9_]*=/.test(args[0]))) {
        if (args[0] === '-u' || args[0] === '--unset' || args[0] === '-S') {
          args = args.slice(2);
          continue;
        }
        args = args.slice(1);
      }
      continue;
    }
    break;
  }
  while (args.length && /^[A-Za-z_][A-Za-z0-9_]*=/.test(args[0])) args = args.slice(1);
  return args;
}

function shellDashC(argv) {
  if (!argv.length) return null;
  const base = basename(argv[0]);
  if (!['bash', 'sh', 'zsh', 'dash', 'ksh', 'busybox'].includes(base)) return null;
  for (let i = 1; i < argv.length; i += 1) {
    const token = argv[i];
    if (token === '-c' || token === '--command') return argv[i + 1] || '';
    if (token.startsWith('-') && !token.startsWith('--') && token.includes('c')) {
      const attached = token.slice(token.indexOf('c') + 1);
      if (attached) return attached;
      return argv[i + 1] || '';
    }
    if (!token.startsWith('-')) break;
  }
  return null;
}

module.exports = {
  splitCompound,
  extractSubstitutions,
  tokenize,
  basename,
  normalizeArgv,
  shellDashC,
};
