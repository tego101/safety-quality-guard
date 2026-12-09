'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');

test('plugin manifest, hooks, skill, and marketplace match the official layout', () => {
  const plugin = JSON.parse(fs.readFileSync(path.join(root, 'plugin', '.claude-plugin', 'plugin.json'), 'utf8'));
  assert.equal(plugin.name, 'safety-quality-guard');
  assert.equal(plugin.version, '1.0.0');
  assert.equal(plugin.author.name, 'tego101');
  assert.equal(plugin.license, 'MIT');

  const hooks = JSON.parse(fs.readFileSync(path.join(root, 'plugin', 'hooks', 'hooks.json'), 'utf8'));
  assert.ok(hooks.hooks.UserPromptSubmit);
  assert.ok(hooks.hooks.PreToolUse);
  assert.ok(hooks.hooks.PostToolUse);
  assert.equal(hooks.hooks.PostToolUse[0].hooks[0].type, 'command');
  for (const event of ['UserPromptSubmit', 'PreToolUse']) {
    const handler = hooks.hooks[event][0].hooks[0];
    assert.equal(handler.type, 'command');
    assert.equal(handler.command, 'node');
    assert.equal(handler.onFailure, 'block');
    assert.match(handler.args[0], /\$\{CLAUDE_PLUGIN_ROOT\}\/scripts\/guard\.js/);
  }
  assert.equal(fs.existsSync(path.join(root, 'plugin', 'scripts', 'guard.js')), true);

  const skill = fs.readFileSync(path.join(root, 'plugin', 'skills', 'done', 'SKILL.md'), 'utf8');
  assert.match(skill, /^---\nname: done\n/);
  assert.match(skill, /description:/);
  assert.match(skill, /\$\{CLAUDE_PLUGIN_ROOT\}\/scripts\/done\.js/);

  const market = JSON.parse(fs.readFileSync(path.join(root, '.claude-plugin', 'marketplace.json'), 'utf8'));
  assert.equal(market.name, 'tego101-guard');
  assert.equal(market.owner.name, 'tego101');
  assert.equal(market.plugins[0].name, plugin.name);
  assert.equal(market.plugins[0].source, './plugin');
  assert.equal(fs.existsSync(path.join(root, 'plugin')), true);

  const snippet = fs.readFileSync(path.join(root, 'plugin', 'snippets', 'CLAUDE.md'), 'utf8');
  assert.match(snippet, /\/safety-quality-guard:done/);
  assert.match(snippet, /does not call the network/i);
});
