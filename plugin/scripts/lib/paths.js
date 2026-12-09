'use strict';

const fs = require('fs');
const path = require('path');

const SENSITIVE_BASENAMES = new Set([
  '.env',
  '.env.local',
  '.env.production',
  '.env.development',
  '.env.staging',
  '.env.prod',
  '.env.dev',
  'id_rsa',
  'id_dsa',
  'id_ecdsa',
  'id_ed25519',
  'wallet.dat',
  'wallet.json',
  'seed.txt',
  'mnemonic.txt',
  'keystore.json',
]);

function basenameOf(token) {
  const cleaned = String(token || '').replace(/^['"]+|['",);]+$/g, '');
  if (!cleaned) return '';
  const slash = Math.max(cleaned.lastIndexOf('/'), cleaned.lastIndexOf('\\'));
  return slash >= 0 ? cleaned.slice(slash + 1) : cleaned;
}

function isExampleName(base) {
  return (
    base === '.env.example'
    || base === '.env.sample'
    || base === '.env.template'
    || base.endsWith('.example')
    || base.endsWith('.sample')
    || base.endsWith('.template')
  );
}

function matchesExtra(base, extraNames) {
  for (const entry of extraNames || []) {
    if (typeof entry !== 'string' || !entry) continue;
    if (entry.startsWith('*.') && base.endsWith(entry.slice(1))) return true;
    if (base === entry) return true;
  }
  return false;
}

function isSensitiveBasename(base, extraNames) {
  if (!base || base.endsWith('.pub')) return false;
  if (isExampleName(base)) return false;
  if (base === '.env' || base.startsWith('.env.')) return true;
  if (SENSITIVE_BASENAMES.has(base)) return true;
  if (/\.(?:pem|p12|pfx|key)$/i.test(base)) return true;
  if (/\.seed$/i.test(base)) return true;
  if (/wallet[-_.]?seed|mnemonic/i.test(base) && !/\.(?:md|js|ts|tsx|py)$/i.test(base)) return true;
  return matchesExtra(base, extraNames);
}

function isSensitiveToken(token, extraNames) {
  return isSensitiveBasename(basenameOf(token), extraNames);
}

function findSensitivePaths(value, extraNames, acc) {
  const found = acc || [];
  if (typeof value === 'string') {
    if (isSensitiveToken(value, extraNames)) found.push(basenameOf(value));
    for (const token of value.split(/[\s'"`]+/)) {
      if (isSensitiveToken(token, extraNames)) found.push(basenameOf(token));
    }
    return found;
  }
  if (Array.isArray(value)) {
    for (const item of value) findSensitivePaths(item, extraNames, found);
    return found;
  }
  if (value && typeof value === 'object') {
    for (const item of Object.values(value)) findSensitivePaths(item, extraNames, found);
  }
  return found;
}

function unique(list) {
  return [...new Set(list.filter(Boolean))];
}

function isInside(abs, root) {
  const relative = path.relative(path.resolve(root), path.resolve(abs));
  return relative === '' || (!relative.startsWith('..') && !path.isAbsolute(relative));
}

function pathIsOutside(raw, cwd, projectRoot) {
  if (raw == null || raw === '') return true;
  if (raw === '/' || raw === '/*' || raw === '~' || raw === '~/' || raw === '$HOME' || raw === '${HOME}') {
    return true;
  }
  if (raw.includes('$') || raw.includes('`')) return true;
  let expanded = raw;
  if (expanded.startsWith('~/')) {
    const home = process.env.HOME || process.env.USERPROFILE || '';
    expanded = home ? path.join(home, expanded.slice(2)) : expanded;
  }
  let base = expanded;
  if (/[*?[\]]/.test(base)) {
    const idx = base.search(/[*?[\]]/);
    base = base.slice(0, idx);
    if (!base) base = '.';
    else if (!base.endsWith('/')) base = path.dirname(base);
  }
  const abs = path.resolve(cwd || projectRoot, base);
  let real = abs;
  try {
    real = fs.realpathSync(abs);
  } catch (_err) {
    real = abs;
  }
  const root = projectRoot || cwd || process.cwd();
  return !isInside(abs, root) || !isInside(real, root);
}

module.exports = {
  isSensitiveBasename,
  isSensitiveToken,
  findSensitivePaths,
  unique,
  isInside,
  pathIsOutside,
};
