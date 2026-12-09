'use strict';

const ALLOW = [
  'AKIAIOSFODNN7EXAMPLE',
  'wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY',
];

function secrets(overrides) {
  return {
    action: 'block',
    redactDecision: 'ask',
    scanPrompts: true,
    scanToolInputs: true,
    allow: ALLOW.slice(),
    extraPatterns: [],
    ...overrides,
  };
}

function done(overrides) {
  return {
    testCommand: 'npm test',
    timeoutMs: 300000,
    failOnSecrets: true,
    failOnSensitivePaths: true,
    requireGit: true,
    manualChecklist: ['Diff reviewed', 'Ready to hand off'],
    quality: {
      todo: true,
      consoleLog: true,
      debugger: true,
      weakenedTests: true,
    },
    ...overrides,
  };
}

function audit() {
  return { enabled: true, path: '.safety-guard/audit.jsonl' };
}

const PRESETS = {
  solo: {
    secrets: secrets(),
    sensitivePaths: { action: 'warn', extraNames: [] },
    actions: {
      gitPushForce: 'block',
      gitPushForceWithLease: 'ask',
      rmRfOutsideProject: 'block',
      rmRfInsideProject: 'ask',
      sendEmail: 'ask',
      signDocuments: 'ask',
      publish: 'ask',
      containerPush: 'ask',
      gitDiscard: 'ask',
    },
    done: done(),
    audit: audit(),
  },
  team: {
    secrets: secrets(),
    sensitivePaths: { action: 'ask', extraNames: [] },
    actions: {
      gitPushForce: 'block',
      gitPushForceWithLease: 'block',
      rmRfOutsideProject: 'block',
      rmRfInsideProject: 'block',
      sendEmail: 'block',
      signDocuments: 'block',
      publish: 'block',
      containerPush: 'block',
      gitDiscard: 'ask',
    },
    done: done(),
    audit: audit(),
  },
  strict: {
    secrets: secrets({ action: 'block' }),
    sensitivePaths: { action: 'block', extraNames: [] },
    actions: {
      gitPushForce: 'block',
      gitPushForceWithLease: 'block',
      rmRfOutsideProject: 'block',
      rmRfInsideProject: 'block',
      sendEmail: 'block',
      signDocuments: 'block',
      publish: 'block',
      containerPush: 'block',
      gitDiscard: 'block',
    },
    done: done(),
    audit: audit(),
  },
};

module.exports = { PRESETS };
