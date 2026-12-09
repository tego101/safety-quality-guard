'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { inspectCommand } = require('../plugin/scripts/lib/actions');
const { defaults, withConfig } = require('./helpers');

const ROOT = '/work/app';

function rules(command, config) {
  return inspectCommand(command, {
    cwd: ROOT,
    projectRoot: ROOT,
    config: config || defaults(),
  }).map((finding) => `${finding.rule}:${finding.level}`);
}

test('blocks git push --force, short -f, and plus refspecs', () => {
  assert.deepEqual(rules('git push --force'), ['gitPushForce:block']);
  assert.deepEqual(rules('git push -uf origin main'), ['gitPushForce:block']);
  assert.deepEqual(rules('git push origin +main'), ['gitPushForce:block']);
  assert.deepEqual(rules('FOO=1 git push --force origin main'), ['gitPushForce:block']);
  assert.deepEqual(rules('npm test && git push --force'), ['gitPushForce:block']);
  assert.deepEqual(rules('bash -c "git push --force"'), ['gitPushForce:block']);
  assert.deepEqual(rules("bash -lc 'git push --force'"), ['gitPushForce:block']);
  assert.deepEqual(rules('sudo git push --force'), ['gitPushForce:block']);
});

test('asks for force-with-lease and ignores a normal push', () => {
  assert.deepEqual(rules('git push --force-with-lease origin main'), ['gitPushForceWithLease:ask']);
  assert.deepEqual(rules('git push origin main'), []);
  assert.deepEqual(rules('echo "git push --force"'), []);
});

test('blocks rm -rf outside the project and asks inside it', () => {
  assert.deepEqual(rules('rm -rf /tmp/out'), ['rmRfOutsideProject:block']);
  assert.deepEqual(rules('rm -fr /'), ['rmRfOutsideProject:block']);
  assert.deepEqual(rules('rm -rf ../'), ['rmRfOutsideProject:block']);
  assert.deepEqual(rules('rm -rf "$HOME/code"'), ['rmRfOutsideProject:block']);
  assert.deepEqual(rules('rm -rf'), ['rmRfOutsideProject:block']);
  assert.deepEqual(rules('rm -rf ./dist'), ['rmRfInsideProject:ask']);
  assert.deepEqual(rules('rm file.txt'), []);
  assert.deepEqual(rules('rm -r ./dist'), []);
});

test('asks before email, document signing, publish, and destructive checkout', () => {
  assert.deepEqual(rules('git send-email'), ['sendEmail:ask']);
  assert.deepEqual(rules('sendmail -t'), ['sendEmail:ask']);
  assert.deepEqual(rules('echo sendmail'), []);
  assert.deepEqual(rules('curl smtp://mail.example.com'), ['sendEmail:ask']);
  assert.deepEqual(rules('pyhanko sign contract.pdf out.pdf'), ['signDocuments:ask']);
  assert.deepEqual(rules('gpg --sign contract.pdf'), ['signDocuments:ask']);
  assert.deepEqual(rules('gpg --sign notes.txt'), []);
  assert.deepEqual(rules('npm publish'), ['publish:ask']);
  assert.deepEqual(rules('npm publish --dry-run'), []);
  assert.deepEqual(rules('pnpm --filter app publish'), ['publish:ask']);
  assert.deepEqual(rules('cargo publish'), ['publish:ask']);
  assert.deepEqual(rules('gh release create v1'), ['publish:ask']);
  assert.deepEqual(rules('docker push registry.example.com/app:1'), ['containerPush:ask']);
  assert.deepEqual(rules('git checkout main'), []);
  assert.deepEqual(rules('git checkout -b feature'), []);
  assert.deepEqual(rules('git checkout -- src/app.js'), ['gitDiscard:ask']);
  assert.deepEqual(rules('git reset --hard'), ['gitDiscard:ask']);
  assert.deepEqual(rules('git restore .'), ['gitDiscard:ask']);
  assert.deepEqual(rules('git clean -fd'), ['gitDiscard:ask']);
});

test('allow in config suppresses that rule', () => {
  const config = withConfig({ actions: { gitPushForce: 'allow' } });
  assert.deepEqual(rules('git push --force', config), []);
});
