'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const { loadConfig } = require('../plugin/scripts/lib/config');

const FAKE_OPENAI = 'sk-proj-FAKEKEYFORDEMOPURPOSES1234567890';
const ROOT = path.join(__dirname, '..');
const DEFAULTS = path.join(ROOT, 'plugin', 'config', 'guard.config.json');

function defaults() {
  const previousHome = process.env.HOME;
  const previousConfig = process.env.SAFETY_GUARD_CONFIG;
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'sg-home-'));
  process.env.HOME = home;
  process.env.SAFETY_GUARD_CONFIG = DEFAULTS;
  try {
    return loadConfig({ cwd: home }).config;
  } finally {
    process.env.HOME = previousHome;
    if (previousConfig === undefined) delete process.env.SAFETY_GUARD_CONFIG;
    else process.env.SAFETY_GUARD_CONFIG = previousConfig;
  }
}

function withConfig(overrides) {
  const config = defaults();
  return merge(config, overrides);
}

function merge(base, over) {
  if (over === undefined) return base;
  if (Array.isArray(over)) return over.slice();
  if (over && typeof over === 'object') {
    const out = { ...base };
    for (const key of Object.keys(over)) out[key] = merge(base ? base[key] : undefined, over[key]);
    return out;
  }
  return over;
}

module.exports = {
  FAKE_OPENAI,
  ROOT,
  DEFAULTS,
  defaults,
  withConfig,
};
