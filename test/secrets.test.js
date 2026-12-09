'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { describeFindings, isPlaceholder, redactText, scanText } = require('../plugin/scripts/lib/secrets');
const { FAKE_OPENAI, defaults, withConfig } = require('./helpers');

function ids(text, config) {
  return scanText(text, config || defaults()).map((finding) => finding.id);
}

test('detects major provider keys, bearer tokens, private keys, and env dumps', () => {
  const config = defaults();
  assert.deepEqual(ids(`key ${FAKE_OPENAI}`, config), ['openai-key']);
  assert.deepEqual(ids(`key sk-ant-api03-${'a'.repeat(24)}`, config), ['anthropic-key']);
  assert.deepEqual(ids('AKIA1234567890ABCDEF', config), ['aws-access-key']);
  assert.ok(ids('aws_secret_access_key=abcdefghijklmnopqrstuvwxyz0123456789ABCD', config).includes('aws-secret-key'));
  assert.deepEqual(ids(`ghp_${'a'.repeat(36)}`, config), ['github-token']);
  assert.deepEqual(ids(`github_pat_${'a'.repeat(22)}`, config), ['github-token']);
  assert.deepEqual(ids(`glpat-${'a'.repeat(24)}`, config), ['gitlab-token']);
  assert.deepEqual(ids(`xoxb-${'1'.repeat(12)}-${'a'.repeat(24)}`, config), ['slack-token']);
  assert.deepEqual(ids(`https://hooks.slack.${'com'}/services/T${'0'.repeat(8)}/B${'0'.repeat(8)}/${'X'.repeat(24)}`, config), ['slack-webhook']);
  assert.deepEqual(ids(`AIza${'A'.repeat(35)}`, config), ['google-api-key']);
  assert.deepEqual(ids(`sk_live_${'a'.repeat(24)}`, config), ['stripe-key']);
  assert.deepEqual(ids(`npm_${'a'.repeat(36)}`, config), ['npm-token']);
  assert.deepEqual(ids(`hf_${'a'.repeat(34)}`, config), ['huggingface-token']);
  assert.deepEqual(ids(`gsk_${'a'.repeat(32)}`, config), ['groq-key']);
  assert.deepEqual(ids(`xai-${'a'.repeat(32)}`, config), ['xai-key']);
  assert.deepEqual(ids('Bearer abcdefghijklmnopqrstuvwxyz', config), ['bearer-token']);
  const jwt = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIiwibmFtZSI6IkpvaG4gRG9lIiwiaWF0IjoxNTE2MjM5MDIyfQ.SflKxwRJSMeKKF2QT4fwpMeJf36POk6yJV_adQssw5c';
  assert.deepEqual(ids(jwt, config), ['jwt']);
  const pem = [
    '-----BEGIN OPENSSH PRIVATE KEY-----',
    'AAAA',
    '-----END OPENSSH PRIVATE KEY-----',
  ].join('\n');
  assert.deepEqual(ids(pem, config), ['private-key']);
  assert.deepEqual(ids('OPENAI_API_KEY=notaproviderkey12345', config), ['env-assignment']);
});

test('ignores the published AWS example keys and placeholder env values', () => {
  const config = defaults();
  assert.deepEqual(ids('AKIAIOSFODNN7EXAMPLE', config), []);
  assert.deepEqual(ids('aws_secret_access_key=wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY', config), []);
  assert.deepEqual(ids('OPENAI_API_KEY=your-api-key', config), []);
  assert.deepEqual(ids('PASSWORD=changeme', config), []);
  assert.deepEqual(ids('LOG_LEVEL=debug', config), []);
  assert.equal(isPlaceholder('your-token'), true);
  assert.equal(isPlaceholder('notaproviderkey12345'), false);
});

test('does not flag ordinary project text or a short sk- prefix', () => {
  const config = defaults();
  assert.deepEqual(ids('Run npm test, then describe the diff in the pull request.', config), []);
  assert.deepEqual(ids('sk-proj-tooshort', config), []);
});

test('redacts the secret and keeps the finding description', () => {
  const config = defaults();
  const result = redactText(`please use ${FAKE_OPENAI} today`, config);
  assert.equal(result.text.includes(FAKE_OPENAI), false);
  assert.match(result.text, /\[REDACTED:openai-key\]/);
  assert.match(describeFindings(result.findings), /OpenAI API key/);
});

test('prefers the provider id when an env line holds a provider key', () => {
  const config = defaults();
  assert.deepEqual(ids(`OPENAI_API_KEY=${FAKE_OPENAI}`, config), ['openai-key']);
});

test('honors extra patterns and exact allow entries', () => {
  const custom = withConfig({
    secrets: {
      extraPatterns: [{ id: 'demo-token', description: 'Demo token', regex: 'DEMO-[A-Z0-9]{8}' }],
      allow: [FAKE_OPENAI],
    },
  });
  assert.deepEqual(ids(`token DEMO-ABCD1234 and ${FAKE_OPENAI}`, custom), ['demo-token']);
});

test('a bad extra pattern is skipped instead of throwing', () => {
  const warnings = [];
  const config = withConfig({
    secrets: { extraPatterns: [{ id: 'bad', regex: '(' }] },
  });
  assert.deepEqual(scanText('hello', config, warnings), []);
  assert.equal(warnings.length, 1);
});
