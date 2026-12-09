'use strict';

const fs = require('fs');
const path = require('path');
const { PRESETS } = require('./presets');

const DEFAULTS_PATH = path.join(__dirname, '..', '..', 'config', 'guard.config.json');
const PRESET_NAMES = Object.keys(PRESETS);

function isPlainObject(value) {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

function merge(base, over) {
  if (over === undefined) return base;
  if (Array.isArray(over)) return over.slice();
  if (isPlainObject(base) && isPlainObject(over)) {
    const out = { ...base };
    for (const key of Object.keys(over)) out[key] = merge(base[key], over[key]);
    return out;
  }
  return over;
}

function readJson(file, warnings) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (err) {
    if (warnings) warnings.push(`Could not read ${file}: ${err.message}`);
    return null;
  }
}

function findProjectFile(start) {
  if (!start) return null;
  let dir = path.resolve(start);
  for (let i = 0; i < 25; i += 1) {
    const file = path.join(dir, 'guard.config.json');
    if (fs.existsSync(file)) return file;
    const parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  return null;
}

function clonePreset(name) {
  return JSON.parse(JSON.stringify(PRESETS[name]));
}

function normalize(config, warnings) {
  const levels = new Set(['block', 'ask', 'allow']);
  config.actions = config.actions || {};
  for (const [key, value] of Object.entries(config.actions)) {
    if (!levels.has(value)) {
      warnings.push(`actions.${key} is "${value}"; using "block".`);
      config.actions[key] = 'block';
    }
  }
  config.secrets = config.secrets || {};
  if (config.secrets.action !== 'block' && config.secrets.action !== 'redact') {
    warnings.push(`secrets.action is "${config.secrets.action}"; using "block".`);
    config.secrets.action = 'block';
  }
  if (config.secrets.redactDecision !== 'ask' && config.secrets.redactDecision !== 'allow') {
    warnings.push(`secrets.redactDecision is "${config.secrets.redactDecision}"; using "ask".`);
    config.secrets.redactDecision = 'ask';
  }
  config.sensitivePaths = config.sensitivePaths || {};
  if (!levels.has(config.sensitivePaths.action) && config.sensitivePaths.action !== 'warn') {
    warnings.push(`sensitivePaths.action is "${config.sensitivePaths.action}"; using "warn".`);
    config.sensitivePaths.action = 'warn';
  }
  if (!Array.isArray(config.secrets.allow)) config.secrets.allow = [];
  if (!Array.isArray(config.secrets.extraPatterns)) config.secrets.extraPatterns = [];
  if (!Array.isArray(config.sensitivePaths.extraNames)) config.sensitivePaths.extraNames = [];
  config.done = config.done || {};
  if (typeof config.done.testCommand !== 'string' || !config.done.testCommand.trim()) {
    config.done.testCommand = 'npm test';
  }
  if (!Array.isArray(config.done.manualChecklist)) config.done.manualChecklist = [];
  config.audit = config.audit || { enabled: true, path: '.safety-guard/audit.jsonl' };
  if (typeof config.audit.path !== 'string' || !config.audit.path.trim()) {
    config.audit.path = '.safety-guard/audit.jsonl';
  }
  return config;
}

function loadConfig(options = {}) {
  const warnings = [];
  const home = options.home || process.env.HOME || process.env.USERPROFILE;
  const ordered = [];
  if (home) ordered.push(path.join(home, '.claude', 'guard.config.json'));
  const starts = [];
  if (options.projectDir) starts.push(options.projectDir);
  if (options.cwd) starts.push(options.cwd);
  const seen = new Set();
  for (const start of starts) {
    const file = findProjectFile(start);
    if (file && !seen.has(file)) {
      seen.add(file);
      ordered.push(file);
    }
  }
  if (process.env.SAFETY_GUARD_CONFIG) ordered.push(process.env.SAFETY_GUARD_CONFIG);
  if (options.file) ordered.push(options.file);

  let overlay = {};
  for (const file of ordered) {
    if (!file || !fs.existsSync(file)) continue;
    const parsed = readJson(file, warnings);
    if (parsed && isPlainObject(parsed)) overlay = merge(overlay, parsed);
  }

  let presetName = overlay.preset || 'solo';
  if (!PRESETS[presetName]) {
    warnings.push(`preset "${presetName}" is unknown; using "solo".`);
    presetName = 'solo';
  }
  const config = normalize(merge(clonePreset(presetName), overlay), warnings);
  config.preset = presetName;
  return { config, warnings, presets: PRESET_NAMES };
}

module.exports = {
  DEFAULTS_PATH,
  PRESET_NAMES,
  loadConfig,
  merge,
  findProjectFile,
};
