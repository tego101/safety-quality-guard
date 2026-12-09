'use strict';

// Local pattern scan. No network. Each pattern is rebuilt per call so a
// global regex never keeps lastIndex across inputs.

const PATTERNS = [
  {
    id: 'private-key',
    description: 'Private key block',
    priority: 1,
    source: '-----BEGIN (?:[A-Z0-9]+ )?PRIVATE KEY-----(?:[\\s\\S]*?-----END (?:[A-Z0-9]+ )?PRIVATE KEY-----)?',
  },
  {
    id: 'aws-access-key',
    description: 'AWS access key id',
    priority: 2,
    source: '\\b(?:AKIA|ASIA)[0-9A-Z]{16}\\b',
  },
  {
    id: 'aws-secret-key',
    description: 'AWS secret access key',
    priority: 2,
    source: '(?:aws_secret_access_key|AWS_SECRET_ACCESS_KEY)\\s*[=:]\\s*[\'"]?([A-Za-z0-9/+=]{40})',
    valueGroup: 1,
  },
  {
    id: 'github-token',
    description: 'GitHub token',
    priority: 3,
    source: '\\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{20,}\\b|\\bgithub_pat_[A-Za-z0-9_]{20,}\\b',
  },
  {
    id: 'gitlab-token',
    description: 'GitLab personal access token',
    priority: 3,
    source: '\\bglpat-[A-Za-z0-9_-]{20,}',
  },
  {
    id: 'slack-token',
    description: 'Slack token',
    priority: 3,
    source: '\\bxox[baprs]-[A-Za-z0-9-]{10,}',
  },
  {
    id: 'slack-webhook',
    description: 'Slack webhook URL',
    priority: 3,
    source: 'https://hooks\\.slack\\.com/services/T[A-Z0-9]+/B[A-Z0-9]+/[A-Za-z0-9]+',
  },
  {
    id: 'google-api-key',
    description: 'Google API key',
    priority: 3,
    source: '\\bAIza[0-9A-Za-z_-]{35}\\b',
  },
  {
    id: 'anthropic-key',
    description: 'Anthropic API key',
    priority: 3,
    source: '\\bsk-ant-(?:api\\d+-)?[A-Za-z0-9_-]{20,}',
  },
  {
    id: 'openai-key',
    description: 'OpenAI API key',
    priority: 3,
    source: '\\bsk-(?!ant-)(?:proj-|svcacct-|admin-)?[A-Za-z0-9_-]{20,}',
  },
  {
    id: 'stripe-key',
    description: 'Stripe secret or webhook key',
    priority: 3,
    source: '\\b(?:sk|rk)_(?:live|test)_[0-9a-zA-Z]{16,}\\b|\\bwhsec_[0-9a-zA-Z]{16,}\\b',
  },
  {
    id: 'npm-token',
    description: 'npm access token',
    priority: 3,
    source: '\\bnpm_[A-Za-z0-9]{36}\\b',
  },
  {
    id: 'pypi-token',
    description: 'PyPI token',
    priority: 3,
    source: '\\bpypi-AgEIcHlwaS5vcmc[A-Za-z0-9_-]{20,}',
  },
  {
    id: 'sendgrid-key',
    description: 'SendGrid API key',
    priority: 3,
    source: '\\bSG\\.[A-Za-z0-9_-]{16,}\\.[A-Za-z0-9_-]{16,}\\b',
  },
  {
    id: 'huggingface-token',
    description: 'Hugging Face token',
    priority: 3,
    source: '\\bhf_[A-Za-z0-9]{30,}\\b',
  },
  {
    id: 'groq-key',
    description: 'Groq API key',
    priority: 3,
    source: '\\bgsk_[A-Za-z0-9]{20,}\\b',
  },
  {
    id: 'xai-key',
    description: 'xAI API key',
    priority: 3,
    source: '\\bxai-[A-Za-z0-9]{20,}',
  },
  {
    id: 'digitalocean-token',
    description: 'DigitalOcean token',
    priority: 3,
    source: '\\bdop_v1_[a-f0-9]{32,}\\b',
  },
  {
    id: 'shopify-token',
    description: 'Shopify access token',
    priority: 3,
    source: '\\bshpat_[a-fA-F0-9]{32}\\b',
  },
  {
    id: 'jwt',
    description: 'JSON Web Token',
    priority: 4,
    source: '\\beyJ[A-Za-z0-9_-]{10,}\\.[A-Za-z0-9_-]{10,}\\.[A-Za-z0-9_-]{8,}',
  },
  {
    id: 'bearer-token',
    description: 'Bearer token',
    priority: 5,
    source: '\\bBearer\\s+[A-Za-z0-9\\-._~+/]{20,}={0,2}',
  },
];

const ENV_ASSIGNMENT = /(?:^|\n)\s*(?:export\s+)?([A-Z][A-Z0-9_]{2,})\s*=\s*([^\n]*)/g;
const SENSITIVE_ENV_KEY = /SECRET|TOKEN|PASSWORD|PASSWD|API_KEY|PRIVATE_KEY|ACCESS_KEY|CLIENT_SECRET|WEBHOOK/;

function compileExtra(extra, warnings) {
  const compiled = [];
  for (const entry of extra || []) {
    if (!entry || typeof entry.regex !== 'string' || typeof entry.id !== 'string') {
      if (warnings) warnings.push('Skipped an extra secret pattern that is missing id or regex.');
      continue;
    }
    try {
      // Validate once. Scan rebuilds it so lastIndex cannot leak.
      // eslint-disable-next-line no-new
      new RegExp(entry.regex, 'g');
      compiled.push({
        id: entry.id,
        description: entry.description || entry.id,
        priority: 3,
        source: entry.regex,
      });
    } catch (err) {
      if (warnings) warnings.push(`Skipped extra pattern ${entry.id}: ${err.message}`);
    }
  }
  return compiled;
}

function isAllowed(raw, allow) {
  const list = allow || [];
  for (const entry of list) {
    if (typeof entry !== 'string' || entry.length === 0) continue;
    if (entry === raw) return true;
    if (entry.length > 2 && entry.startsWith('/')) {
      const last = entry.lastIndexOf('/');
      if (last > 0) {
        try {
          const re = new RegExp(entry.slice(1, last), entry.slice(last + 1));
          if (re.test(raw)) return true;
        } catch (_err) {
          // A bad allow entry is ignored. It must not hide secrets.
        }
      }
    }
  }
  return false;
}

function isPlaceholder(value) {
  const v = String(value || '').trim();
  if (v.length < 8) return true;
  if (/^(?:change ?me|password|secret|token|placeholder|example|todo|undefined|null|true|false|xxx+|your[-_a-z0-9]*|replace-?me|dummy|sample|test|none|n\/a)$/i.test(v)) {
    return true;
  }
  if (/^your[-_]/i.test(v)) return true;
  if (v.includes('${') || v.includes('{{') || v.includes('<') || v.includes('process.env')) return true;
  if (/^(?:x+|\*+|-+|\.+)$/i.test(v)) return true;
  return false;
}

function pushMatch(findings, pattern, text, match) {
  let raw = match[0];
  let start = match.index;
  let end = start + raw.length;
  if (pattern.valueGroup) {
    const group = match[pattern.valueGroup];
    if (typeof group !== 'string' || group.length === 0) return;
    const local = match[0].lastIndexOf(group);
    if (local < 0) return;
    raw = group;
    start = match.index + local;
    end = start + group.length;
  }
  findings.push({
    id: pattern.id,
    description: pattern.description,
    priority: pattern.priority,
    start,
    end,
    raw,
    textSample: text,
  });
}

function scanPatterns(text, patterns) {
  const findings = [];
  for (const pattern of patterns) {
    const re = new RegExp(pattern.source, 'g');
    let match;
    while ((match = re.exec(text)) !== null) {
      pushMatch(findings, pattern, text, match);
      if (match[0].length === 0) re.lastIndex += 1;
    }
  }
  return findings;
}

function scanEnvAssignments(text) {
  const findings = [];
  const re = new RegExp(ENV_ASSIGNMENT.source, 'g');
  let match;
  while ((match = re.exec(text)) !== null) {
    const key = match[1];
    if (!SENSITIVE_ENV_KEY.test(key)) continue;
    const rawValue = match[2];
    let value = rawValue.trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    if (isPlaceholder(value)) continue;
    const local = match[0].indexOf(rawValue);
    const start = match.index + (local < 0 ? match[0].length - rawValue.length : local);
    findings.push({
      id: 'env-assignment',
      description: `Sensitive environment assignment (${key})`,
      priority: 6,
      start,
      end: start + rawValue.length,
      raw: rawValue.trim(),
    });
  }
  return findings;
}

function rangesOverlap(a, b) {
  return a.start < b.end && b.start < a.end;
}

function dedupe(findings) {
  const sorted = [...findings].sort((a, b) => a.priority - b.priority || a.start - b.start);
  const kept = [];
  for (const finding of sorted) {
    if (kept.some((existing) => rangesOverlap(existing, finding))) continue;
    kept.push(finding);
  }
  kept.sort((a, b) => a.start - b.start);
  return kept;
}

function scanText(text, config, warnings) {
  if (typeof text !== 'string' || text.length === 0) return [];
  const capped = text.length > 2_000_000 ? text.slice(0, 2_000_000) : text;
  if (text.length > 2_000_000 && warnings) {
    warnings.push('A string longer than 2MB was only scanned in its first 2MB.');
  }
  const extra = compileExtra(config && config.secrets && config.secrets.extraPatterns, warnings);
  const allow = (config && config.secrets && config.secrets.allow) || [];
  const found = scanPatterns(capped, PATTERNS.concat(extra)).concat(scanEnvAssignments(capped));
  const visible = found.filter((finding) => !isAllowed(finding.raw, allow));
  return dedupe(visible);
}

function applyRedactions(text, findings) {
  let out = '';
  let cursor = 0;
  for (const finding of findings) {
    if (finding.start < cursor) continue;
    out += text.slice(cursor, finding.start);
    out += `[REDACTED:${finding.id}]`;
    cursor = finding.end;
  }
  out += text.slice(cursor);
  return out;
}

function redactText(text, config, warnings) {
  const findings = scanText(text, config, warnings);
  return { text: applyRedactions(text, findings), findings };
}

function describeFindings(findings) {
  const counts = new Map();
  for (const finding of findings) {
    counts.set(finding.description, (counts.get(finding.description) || 0) + 1);
  }
  return [...counts.entries()].map(([description, count]) => (
    count > 1 ? `${description} (${count})` : description
  )).join(', ');
}

function scanValue(value, config, warnings, findings) {
  const acc = findings || [];
  if (typeof value === 'string') {
    acc.push(...scanText(value, config, warnings));
    return acc;
  }
  if (Array.isArray(value)) {
    for (const item of value) scanValue(item, config, warnings, acc);
    return acc;
  }
  if (value && typeof value === 'object') {
    for (const item of Object.values(value)) scanValue(item, config, warnings, acc);
  }
  return acc;
}

function redactValue(value, config, warnings) {
  if (typeof value === 'string') return redactText(value, config, warnings).text;
  if (Array.isArray(value)) return value.map((item) => redactValue(item, config, warnings));
  if (value && typeof value === 'object') {
    const out = {};
    for (const [key, item] of Object.entries(value)) out[key] = redactValue(item, config, warnings);
    return out;
  }
  return value;
}

module.exports = {
  PATTERNS,
  scanText,
  redactText,
  applyRedactions,
  describeFindings,
  scanValue,
  redactValue,
  isPlaceholder,
};
