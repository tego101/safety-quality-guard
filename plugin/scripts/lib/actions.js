'use strict';

const { basename, extractSubstitutions, normalizeArgv, shellDashC, splitCompound, tokenize } = require('./shell');
const { pathIsOutside } = require('./paths');

const VALUE_FLAGS = new Set([
  '--filter', '-F', '--prefix', '--userconfig', '--cache', '--cwd', '--dir', '-C',
  '--config', '--repository', '-r', '--manifest-path', '--registry',
]);

function positionals(argv) {
  const values = [];
  for (let i = 1; i < argv.length; i += 1) {
    const token = argv[i];
    if (token === '--') {
      values.push(...argv.slice(i + 1));
      break;
    }
    if (token.startsWith('-')) {
      if (VALUE_FLAGS.has(token) && i + 1 < argv.length && !argv[i + 1].startsWith('-')) i += 1;
      continue;
    }
    values.push(token);
  }
  return values;
}

function parseGit(argv) {
  if (basename(argv[0]) !== 'git') return null;
  let i = 1;
  while (i < argv.length) {
    const token = argv[i];
    if (['-C', '-c', '--git-dir', '--work-tree', '--namespace'].includes(token)) {
      i += 2;
      continue;
    }
    if (token.startsWith('-')) {
      i += 1;
      continue;
    }
    break;
  }
  if (!argv[i]) return null;
  return { sub: argv[i], args: argv.slice(i + 1) };
}

function classifyPush(args) {
  let force = false;
  let lease = false;
  let plus = false;
  for (const token of args) {
    if (token === '--force-with-lease' || token.startsWith('--force-with-lease=')) {
      lease = true;
      continue;
    }
    if (token === '--force-if-includes' || token.startsWith('--force-if-includes=')) continue;
    if (token === '--force' || token.startsWith('--force=')) {
      force = true;
      continue;
    }
    if (token.startsWith('--')) continue;
    if (token.startsWith('-') && token !== '-') {
      if (token.slice(1).includes('f')) force = true;
      continue;
    }
    if (token.startsWith('+') && token.length > 1) plus = true;
  }
  if (force || plus) return 'gitPushForce';
  if (lease) return 'gitPushForceWithLease';
  return null;
}

function shortHas(args, letter) {
  return args.some((token) => token.startsWith('-') && !token.startsWith('--') && token.slice(1).includes(letter));
}

function classifyGitDiscard(git) {
  const { sub, args } = git;
  if (sub === 'checkout' || sub === 'switch') {
    if (args.includes('--force') || args.includes('-f') || args.includes('--discard-changes') || shortHas(args, 'f')) {
      return true;
    }
    if (args.includes('--') || args.includes('.')) return true;
    return false;
  }
  if (sub === 'restore') {
    if (args.includes('--help') || args.includes('-h')) return false;
    return true;
  }
  if (sub === 'reset') return args.includes('--hard');
  if (sub === 'clean') return args.includes('--force') || shortHas(args, 'f');
  return false;
}

function classifyRm(argv, cwd, projectRoot) {
  if (basename(argv[0]) !== 'rm') return null;
  let recursive = false;
  let force = false;
  const targets = [];
  for (let i = 1; i < argv.length; i += 1) {
    const token = argv[i];
    if (token === '--') {
      targets.push(...argv.slice(i + 1));
      break;
    }
    if (token === '--recursive') {
      recursive = true;
      continue;
    }
    if (token === '--force') {
      force = true;
      continue;
    }
    if (token.startsWith('--')) continue;
    if (token.startsWith('-') && token.length > 1) {
      const cluster = token.slice(1);
      if (/[rR]/.test(cluster)) recursive = true;
      if (cluster.includes('f')) force = true;
      continue;
    }
    targets.push(token);
  }
  if (!recursive || !force) return null;
  const outside = targets.length === 0 || targets.some((target) => pathIsOutside(target, cwd, projectRoot));
  return outside ? 'rmRfOutsideProject' : 'rmRfInsideProject';
}

function isEmail(argv) {
  const base = basename(argv[0]);
  if (['sendmail', 'mail', 'mailx', 'mutt', 'neomutt', 'msmtp', 'ssmtp', 'swaks', 'heirloom-mailx'].includes(base)) {
    return true;
  }
  const git = parseGit(argv);
  if (git && git.sub === 'send-email') return true;
  if (base === 'curl' || base === 'wget') {
    return argv.some((token) => /^smtps?:\/\//i.test(token) || /^--url=smtps?:\/\//i.test(token));
  }
  return false;
}

function isSign(argv, raw) {
  const base = basename(argv[0]);
  if (base === 'pdfsig' || base === 'jsignpdf') return true;
  if (base === 'pyhanko') return argv.includes('sign');
  if (base === 'mutool') return argv[1] === 'sign';
  if (base === 'java' && /jsignpdf|portable-signer|endesive/i.test(raw)) return true;
  const document = /\.(?:pdf|docx?)\b|contract|agreement/i.test(raw);
  if (!document) return false;
  if (base === 'gpg' || base === 'gpg2') {
    return argv.some((token) => (
      token === '--sign'
      || token === '--clearsign'
      || token === '--detach-sign'
      || token === '-s'
      || (token.startsWith('-') && !token.startsWith('--') && token.slice(1).includes('s'))
    ));
  }
  if (base === 'openssl') {
    const mode = argv.includes('cms') || argv.includes('smime');
    const sign = argv.includes('-sign');
    return mode && sign;
  }
  return false;
}

function isPublish(argv) {
  if (argv.includes('--dry-run')) return false;
  const base = basename(argv[0]).toLowerCase();
  const args = positionals(argv);
  if (['npm', 'pnpm', 'bun'].includes(base) && args[0] === 'publish') return true;
  if (base === 'yarn' && (args[0] === 'publish' || (args[0] === 'npm' && args[1] === 'publish'))) return true;
  if (['cargo', 'poetry', 'uv', 'flit', 'hatch'].includes(base) && args[0] === 'publish') return true;
  if (base === 'twine' && args[0] === 'upload') return true;
  if (base === 'gem' && args[0] === 'push') return true;
  if (base === 'nuget' && args[0] === 'push') return true;
  if (base === 'dotnet' && args[0] === 'nuget' && args[1] === 'push') return true;
  if ((base === 'mvn' || base === 'mvnw') && args.some((token) => token === 'deploy' || token.startsWith('deploy:'))) {
    return true;
  }
  if ((base === 'gradle' || base === 'gradlew' || base.endsWith('gradlew'))
    && args.some((token) => token === 'publish' || token.startsWith('publish'))) {
    return true;
  }
  if (base === 'gh' && args[0] === 'release' && args[1] === 'create') return true;
  return false;
}

function isContainerPush(argv) {
  const base = basename(argv[0]).toLowerCase();
  if (base !== 'docker' && base !== 'podman') return false;
  return positionals(argv)[0] === 'push';
}

const RULE_SUMMARY = {
  gitPushForce: 'git push --force (or a + refspec) rewrites remote history',
  gitPushForceWithLease: 'git push --force-with-lease rewrites remote history if the lease matches',
  rmRfOutsideProject: 'rm -rf targets a path outside the project, or the path could not be proven to stay inside it',
  rmRfInsideProject: 'rm -rf targets a path inside the project',
  sendEmail: 'this command sends email',
  signDocuments: 'this command signs a PDF or contract',
  publish: 'this command publishes a package or GitHub release',
  containerPush: 'this command pushes a container image',
  gitDiscard: 'this git command can discard local work (checkout/restore/reset --hard/clean)',
};

function levelFor(config, rule) {
  const value = config && config.actions ? config.actions[rule] : undefined;
  if (value === 'block' || value === 'ask' || value === 'allow') return value;
  return 'block';
}

function inspectArgv(argv, raw, options, findings) {
  if (!argv.length) return;
  const git = parseGit(argv);
  if (git && git.sub === 'push') {
    const rule = classifyPush(git.args);
    if (rule) add(findings, options, rule);
  }
  if (git && classifyGitDiscard(git)) add(findings, options, 'gitDiscard');
  const rmRule = classifyRm(argv, options.cwd, options.projectRoot);
  if (rmRule) add(findings, options, rmRule);
  if (isEmail(argv)) add(findings, options, 'sendEmail');
  if (isSign(argv, raw)) add(findings, options, 'signDocuments');
  if (isPublish(argv)) add(findings, options, 'publish');
  if (isContainerPush(argv)) add(findings, options, 'containerPush');
}

function add(findings, options, rule) {
  const level = levelFor(options.config, rule);
  if (level === 'allow') return;
  if (findings.some((finding) => finding.rule === rule)) return;
  findings.push({ rule, level, summary: RULE_SUMMARY[rule] || rule });
}

function inspectCommand(command, options) {
  const findings = [];
  const seen = new Set();
  function visit(text, depth) {
    if (!text || depth > 6) return;
    const key = text.trim();
    if (!key || seen.has(key)) return;
    seen.add(key);
    for (const segment of splitCompound(text)) {
      for (const nested of extractSubstitutions(segment)) visit(nested, depth + 1);
      const argv = normalizeArgv(tokenize(segment));
      const script = shellDashC(argv);
      if (script != null) visit(script, depth + 1);
      if (argv.length && basename(argv[0]) === 'eval') visit(argv.slice(1).join(' '), depth + 1);
      inspectArgv(argv, segment, options, findings);
    }
  }
  visit(String(command || ''), 0);
  return findings;
}

function strongestLevel(findings) {
  if (findings.some((finding) => finding.level === 'block')) return 'block';
  if (findings.some((finding) => finding.level === 'ask')) return 'ask';
  return null;
}

module.exports = {
  inspectCommand,
  strongestLevel,
  classifyPush,
  classifyRm,
  parseGit,
  RULE_SUMMARY,
};
