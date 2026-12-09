'use strict';

const { describeFindings, redactText, redactValue, scanText, scanValue } = require('./secrets');
const { inspectCommand, strongestLevel } = require('./actions');
const { findSensitivePaths, unique } = require('./paths');

const BRAND = 'Safety & Quality Guard';

function preview(text, limit) {
  const clean = text.length > limit ? `${text.slice(0, limit)}…` : text;
  return clean;
}

function sensitiveLevel(config) {
  const value = config.sensitivePaths && config.sensitivePaths.action;
  if (value === 'block' || value === 'ask' || value === 'allow' || value === 'warn') return value;
  return 'warn';
}

function evaluate(input, config, options = {}) {
  const warnings = options.warnings ? options.warnings.slice() : [];
  const event = input && input.hook_event_name;
  if (event === 'UserPromptSubmit') return finish(evaluatePrompt(input, config, warnings), warnings);
  if (event === 'PreToolUse') return finish(evaluateTool(input, config, options, warnings), warnings);
  return finish({ output: null }, warnings);
}

function finish(result, warnings) {
  const records = result.records || [];
  if (!warnings.length) return { output: result.output || null, records };
  const note = warnings.join(' ');
  if (!result.output) {
    return { output: { systemMessage: `${BRAND}: ${note}` }, records };
  }
  const output = { ...result.output };
  output.systemMessage = output.systemMessage ? `${output.systemMessage} ${note}` : `${BRAND}: ${note}`;
  return { output, records };
}

function evaluatePrompt(input, config, warnings) {
  if (!config.secrets.scanPrompts) return { output: null };
  const prompt = typeof input.prompt === 'string'
    ? input.prompt
    : (typeof input.user_prompt === 'string' ? input.user_prompt : '');
  const findings = scanText(prompt, config, warnings);
  if (!findings.length) return { output: null };
  const kinds = describeFindings(findings);
  const redacted = redactText(prompt, config, warnings).text;
  // UserPromptSubmit cannot replace the prompt. Redact mode still stops it and
  // returns a preview with the secret removed so the user can resubmit that text.
  const reason = config.secrets.action === 'redact'
    ? `${BRAND} stopped this prompt because it contains ${kinds}. Claude Code cannot rewrite a submitted prompt, so the secret was removed from this preview only. Resubmit the preview:\n${preview(redacted, 1200)}`
    : `${BRAND} stopped this prompt because it contains ${kinds}. Remove the secret and submit again. Nothing was sent onward.`;
  return {
    output: {
      decision: 'block',
      reason,
      systemMessage: `${BRAND} stopped this prompt: ${kinds}.`,
    },
    records: [{ outcome: 'blocked', rule: 'secrets', summary: kinds }],
  };
}

function evaluateTool(input, config, options, warnings) {
  const toolName = input.tool_name || '';
  const toolInput = input.tool_input && typeof input.tool_input === 'object' ? input.tool_input : {};
  const projectRoot = options.projectRoot || process.env.CLAUDE_PROJECT_DIR || input.cwd || process.cwd();
  const cwd = input.cwd || projectRoot;

  let actionFindings = [];
  if (toolName === 'Bash' && typeof toolInput.command === 'string') {
    actionFindings = inspectCommand(toolInput.command, {
      cwd,
      projectRoot,
      config,
    });
  }

  const secretFindings = config.secrets.scanToolInputs ? scanValue(toolInput, config, warnings) : [];
  const sensitive = unique(findSensitivePaths(toolInput, config.sensitivePaths && config.sensitivePaths.extraNames));
  const pathAction = sensitive.length && sensitiveLevel(config) !== 'allow' ? sensitiveLevel(config) : null;

  const secretBlock = secretFindings.length > 0 && config.secrets.action !== 'redact';
  const actionLevel = strongestLevel(actionFindings);
  const deny = secretBlock || actionLevel === 'block' || pathAction === 'block';
  const ask = !deny && (
    actionLevel === 'ask'
    || pathAction === 'ask'
    || (secretFindings.length > 0 && config.secrets.action === 'redact' && config.secrets.redactDecision !== 'allow')
  );
  const allowRedacted = !deny && !ask && secretFindings.length > 0 && config.secrets.action === 'redact';

  const parts = [];
  if (secretFindings.length) parts.push(`secret material (${describeFindings(secretFindings)})`);
  for (const finding of actionFindings) parts.push(`${finding.summary} [${finding.rule}=${finding.level}]`);
  if (sensitive.length && pathAction && pathAction !== 'allow') {
    parts.push(`sensitive file ${sensitive.join(', ')} [${pathAction}]`);
  }

  let redactedInput = null;
  if (secretFindings.length && config.secrets.action === 'redact') {
    redactedInput = redactValue(toolInput, config, warnings);
  }

  const records = toolRecords({
    secretFindings,
    actionFindings,
    sensitive,
    pathAction,
    deny,
    ask,
    allowRedacted,
  });

  if (!deny && !ask && !allowRedacted) {
    if (pathAction === 'warn') {
      return {
        output: {
          systemMessage: `${BRAND}: this call touches ${sensitive.join(', ')}. Confirm that is intentional before reading or writing it.`,
          hookSpecificOutput: {
            hookEventName: 'PreToolUse',
            additionalContext: `Safety & Quality Guard saw a sensitive path (${sensitive.join(', ')}). Do not print secret file contents back to the chat.`,
          },
        },
        records,
      };
    }
    return { output: null, records };
  }

  const summary = parts.join('; ');
  if (deny) {
    const reason = `${BRAND} blocked ${toolName || 'this tool call'}: ${summary}. Change the matching key in guard.config.json only when you intend to allow it.`;
    return {
      output: {
        systemMessage: `${BRAND} blocked ${toolName || 'a tool call'}: ${summary}.`,
        hookSpecificOutput: {
          hookEventName: 'PreToolUse',
          permissionDecision: 'deny',
          permissionDecisionReason: reason,
        },
      },
      records,
    };
  }

  if (ask) {
    const reason = `${BRAND} needs confirmation before ${toolName || 'this tool call'}: ${summary}.`;
    const hookSpecificOutput = {
      hookEventName: 'PreToolUse',
      permissionDecision: 'ask',
      permissionDecisionReason: reason,
    };
    if (redactedInput) hookSpecificOutput.updatedInput = redactedInput;
    return {
      output: {
        systemMessage: reason,
        hookSpecificOutput,
      },
      records,
    };
  }

  return {
    output: {
      systemMessage: `${BRAND} redacted ${describeFindings(secretFindings)} in ${toolName || 'the tool call'} before it runs.`,
      hookSpecificOutput: {
        hookEventName: 'PreToolUse',
        permissionDecision: 'allow',
        permissionDecisionReason: `${BRAND} replaced secret material with [REDACTED:…] markers.`,
        updatedInput: redactedInput,
      },
    },
    records,
  };
}

function toolRecords(state) {
  const records = [];
  if (state.secretFindings.length && (state.deny || state.ask || state.allowRedacted)) {
    const outcome = state.deny ? 'blocked' : (state.ask ? 'asked' : 'redacted');
    records.push({
      outcome,
      rule: 'secrets',
      summary: describeFindings(state.secretFindings),
    });
  }
  for (const finding of state.actionFindings) {
    const outcome = state.deny || finding.level === 'block' ? 'blocked' : 'asked';
    records.push({ outcome, rule: finding.rule, summary: finding.summary });
  }
  if (state.sensitive.length && state.pathAction && state.pathAction !== 'allow') {
    let outcome = 'warned';
    if (state.pathAction === 'block' || state.deny) outcome = 'blocked';
    else if (state.pathAction === 'ask') outcome = 'asked';
    records.push({
      outcome,
      rule: 'sensitivePaths',
      summary: `sensitive file ${state.sensitive.join(', ')}`,
    });
  }
  return records;
}

module.exports = {
  evaluate,
  BRAND,
};
