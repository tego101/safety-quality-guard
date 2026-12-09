'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

function jsFiles(dir, acc) {
  const found = acc || [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) jsFiles(full, found);
    else if (entry.name.endsWith('.js')) found.push(full);
  }
  return found;
}

test('plugin scripts do not call the network', () => {
  const root = path.join(__dirname, '..', 'plugin');
  const dirs = ['scripts', 'modules'].map((name) => path.join(root, name)).filter((dir) => fs.existsSync(dir));
  const files = dirs.flatMap((dir) => jsFiles(dir));
  const banned = [
    /require\(['"]https?['"]\)/,
    /require\(['"]net['"]\)/,
    /require\(['"]dns['"]\)/,
    /require\(['"]tls['"]\)/,
    /\bfetch\s*\(/,
    /\bXMLHttpRequest\b/,
    /\bhttps?\.request\s*\(/,
    /\bhttps?\.get\s*\(/,
    /spawn(?:Sync)?\(\s*['"](?:curl|wget)['"]/,
    /exec(?:File|Sync)?\(\s*['"](?:curl|wget)['"]/,
  ];
  const hits = [];
  for (const file of files) {
    const text = fs.readFileSync(file, 'utf8');
    for (const pattern of banned) {
      if (pattern.test(text)) hits.push(`${path.relative(root, file)} matched ${pattern}`);
    }
  }
  assert.deepEqual(hits, []);
});
