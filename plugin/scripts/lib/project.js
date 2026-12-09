'use strict';

const { spawnSync } = require('child_process');
const path = require('path');

function resolveProjectRoot(cwd) {
  const start = cwd || process.env.CLAUDE_PROJECT_DIR || process.cwd();
  const result = spawnSync('git', ['-C', start, 'rev-parse', '--show-toplevel'], {
    encoding: 'utf8',
  });
  if (result.status === 0 && result.stdout && result.stdout.trim()) {
    return result.stdout.trim();
  }
  if (process.env.CLAUDE_PROJECT_DIR) return path.resolve(process.env.CLAUDE_PROJECT_DIR);
  return path.resolve(start);
}

module.exports = { resolveProjectRoot };
