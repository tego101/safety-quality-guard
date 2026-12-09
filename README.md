# Safety & Quality Guard

Safety & Quality Guard is a Claude Code plugin by tego101. It watches prompts and tool calls for secrets, and it asks or blocks a short list of dangerous commands. The `/safety-quality-guard:done` skill runs your tests, shows the diffstat, and fails if a secret landed in the diff.

The same repository also contains three bundle modules: a local audit log (`guard report`), a `/done` quality gate (TODO, `console.log`, `debugger`, and tests edited to pass), and a git pre-commit hook that uses the same secret scanner. They load only when their files are present, and this repository includes all three.

It is a companion to the Ship-Ready kit. Ship-Ready covers ship-check, pull-request review, test skills, and a format hook. This pack does not include those. The two kits do different jobs, and you can enable both.

Prefer a packaged download, or want to support it? $19 on Gumroad: https://pexora.gumroad.com/l/idlwj

The plugin uses official Claude Code command hooks and skills only. It does not call the network, proxy traffic, or bypass Claude Code permission modes, rate limits, or account limits. Pattern lists live in the plugin. Nothing is uploaded.

You need Node.js 18 or newer on `PATH`, plus git for `/done`. Claude Code runs the hooks with `node`. The hooks set `onFailure` to `block`, which needs Claude Code 2.1.295 or later. On older versions the hooks still run and still honor a deny or block decision; a missing `node` binary fails open until you upgrade or install Node. If Node is missing on 2.1.295+, every prompt and tool call is blocked until `node` is on `PATH`.

## What you get

- Secret scan on `UserPromptSubmit` and on every `PreToolUse`.
- Configurable block or extra confirm for force-push, `rm -rf`, email, PDF or contract signing, publish commands, container push, and git commands that discard local work.
- `/safety-quality-guard:done`.
- `plugin/snippets/CLAUDE.md` to paste into a project.
- One config file, `guard.config.json`, with presets `solo`, `team`, and `strict`.
- Bundle modules for the audit log, the `/done` quality gate, and the pre-commit hook.
- `plugin/config/guard.config.json` as the template to copy.

## Install

Unpack the zip, then use one of these. Install the plugin in one place. A second copy with the same name does not give you a second independent guard.

### One session, no install

```bash
claude --plugin-dir /path/to/safety-quality-guard/plugin
```

In that session the skill is `/safety-quality-guard:done`.

### Project

From the unpacked folder:

```bash
./install.sh --project /path/to/your-app
```

That copies the plugin to `/path/to/your-app/.claude/skills/safety-quality-guard`. Claude Code loads that folder for the repository. Commit it if teammates should get the same hooks.

### User

```bash
./install.sh --user
```

That copies the plugin to `~/.claude/skills/safety-quality-guard`. Claude Code loads it for your projects on this machine. In a skills-directory plugin the skill command is still prefixed: `/safety-quality-guard:done`.

### Marketplace

The unpacked folder is a local marketplace. `marketplace.json` is at `.claude-plugin/marketplace.json` and the plugin source is `./plugin`.

```bash
claude plugin marketplace add /path/to/safety-quality-guard
claude plugin install safety-quality-guard@tego101-guard
```

Inside a session the same steps are `/plugin marketplace add /path/to/safety-quality-guard` and `/plugin install safety-quality-guard@tego101-guard`.

Check the files before you install:

```bash
claude plugin validate /path/to/safety-quality-guard/plugin
claude plugin validate /path/to/safety-quality-guard
```

Official references: [plugins](https://code.claude.com/docs/en/plugins/create), [marketplace](https://code.claude.com/docs/en/plugins/create-marketplace), [hooks](https://code.claude.com/docs/en/hooks).

## Configure

Copy the template into the project and edit it. The file name is `guard.config.json`.

```bash
cp plugin/config/guard.config.json /path/to/your-app/guard.config.json
```

The guard walks upward from the working directory and uses the nearest `guard.config.json`. `~/.claude/guard.config.json` applies on every project and is overridden by the project file. `SAFETY_GUARD_CONFIG` points at one file and overrides both, which is useful for a single run.

Set `"preset"` to `solo`, `team`, or `strict`. Keys you write in the same file replace that preset. An unknown preset falls back to `solo`.

| Preset | Behavior |
| --- | --- |
| `solo` | Blocks force-push and `rm -rf` outside the project. Asks before force-with-lease, `rm -rf` inside the project, email, signing, publish, container push, and git commands that discard local work. Warns on `.env` and key files. |
| `team` | Blocks force-push, force-with-lease, every `rm -rf`, email, signing, publish, and container push. Asks before a git command that discards local work, and before reading or writing a sensitive path. |
| `strict` | Blocks every action above, including sensitive paths and git commands that discard local work. |

The table below is the `solo` preset. Each action is `block`, `ask`, or `allow`. `ask` is the extra confirm: the hook returns `permissionDecision: "ask"`, and Claude Code shows the prompt with a `[plugin:safety-quality-guard]` label. An unrecognized value is treated as `block`.

| Key | Solo | What it matches |
| --- | --- | --- |
| `secrets.action` | `block` | `block` stops the prompt or tool. `redact` rewrites tool input, replacing secrets with `[REDACTED:…]`. |
| `secrets.redactDecision` | `ask` | With `redact`, `ask` shows the rewritten input. `allow` auto-approves that rewritten call. |
| `sensitivePaths.action` | `warn` | `.env` (not `.env.example`), `id_rsa`, `*.pem` / `*.key` / `*.p12`, `seed.txt`, `wallet.dat`, and similar names. |
| `actions.gitPushForce` | `block` | `git push --force`, short `-f`, and a `+` refspec. |
| `actions.gitPushForceWithLease` | `ask` | `git push --force-with-lease`. |
| `actions.rmRfOutsideProject` | `block` | `rm -rf` when a path is outside the project, or when the path cannot be proven to stay inside it (`$HOME`, globs that do not resolve). |
| `actions.rmRfInsideProject` | `ask` | `rm -rf` of a path inside the project. |
| `actions.sendEmail` | `ask` | `git send-email`, `sendmail`, `mail`, `mutt`, `msmtp`, and `curl` or `wget` aimed at `smtp://`. |
| `actions.signDocuments` | `ask` | `pdfsig`, `pyhanko sign`, `mutool sign`, `jsignpdf`, and `gpg` or `openssl` signing a PDF, Word file, or a path that says contract or agreement. |
| `actions.publish` | `ask` | `npm publish`, `pnpm publish`, `yarn publish`, `bun publish`, `cargo publish`, `poetry` / `uv` / `flit` / `hatch publish`, `twine upload`, `gem push`, `nuget push`, `mvn deploy`, `gradle publish`, `gh release create`. `--dry-run` is left alone. |
| `actions.containerPush` | `ask` | `docker push` and `podman push`. |
| `actions.gitDiscard` | `ask` | `git checkout --`, `git checkout .`, `git checkout -f`, `git restore`, `git reset --hard`, `git clean -f`, `git switch --discard-changes`. A normal `git checkout branch` is left alone. |

`secrets.allow` is a list of exact secret strings to ignore. The published AWS example key pair is already there. Wrap a regex in slashes (`"/^test-/"`) to ignore a family of fixtures. `secrets.extraPatterns` adds `{ "id", "description", "regex" }` entries. A regex that does not compile is skipped and reported. It does not turn the guard off.

`audit.enabled` defaults to true. The log path defaults to `.safety-guard/audit.jsonl` inside the project. Add that directory to `.gitignore`. The file is local JSONL. It records the rule and a short summary, not the secret text.

`done.quality` turns the bundle quality checks on or off. Set it to `false` to skip them. `done.testCommand` defaults to `npm test`. `done.manualChecklist` is printed unchecked and does not change the exit code. `done.failOnSecrets` and `done.failOnSensitivePaths` default to true. `done.requireGit` defaults to true, so `/done` fails when it cannot scan a diff.

Paste `plugin/snippets/CLAUDE.md` into the project `CLAUDE.md`.

## /done

Run `/safety-quality-guard:done` in a Claude Code session, or run the script yourself:

```bash
node plugin/scripts/done.js
```

The script runs `done.testCommand`, prints a diffstat, scans added diff lines and untracked files, and prints a checklist. Exit 0 means the automated lines passed. Exit 1 means tests failed, a secret was in the diff or test output, or a sensitive file was added. With the quality module installed, it also fails when the diff adds `TODO` or `FIXME`, `console.log` (also `console.debug`, `console.dir`, and `console.info`), a `debugger` statement, a skipped test, a net removal of assertions, or an assertion replaced in the same hunk. That last check flags a test edited so it passes, including a legitimate fix of an expected value. Set `done.quality.weakenedTests` to `false` when you want that edit to pass the gate. Manual lines stay `[ ]` either way. Secret values are replaced with `[REDACTED:…]` in the script output.

`/done` looks at the working tree compared with `HEAD`, plus untracked files. It does not scan git history. A child test command does not inherit `NODE_TEST_*`, so the script still sees a real exit code when Claude Code or another test runner launches it.

## Audit log

Blocked prompts, denied tools, extra confirms, warnings, redactions, and commands that actually ran after an ask or block rule are appended to the JSONL log. `PostToolUse` records a `confirmed` line when a guarded command ran, which is the extra confirm the user accepted.

```bash
./guard report
```

In a session the same summary is `/safety-quality-guard:report`. The report counts events by outcome and by rule. It does not print secret values.

## Pre-commit hook

The bundle installs the same secret scanner where git can run it, including commits made outside Claude Code:

```bash
./guard install-hook
```

That writes a marked block into `.git/hooks/pre-commit` and leaves any existing hook in place. The hook scans the staged diff for secret patterns and for sensitive filenames such as `.env` and `id_rsa`. It exits non-zero to stop the commit. It does not scan for TODO lines. That check stays on `/done`.

## Compared with a typical free hook pack

Free hook packs commonly scan commands for secret patterns and block `git push --force`. This pack does those two things as well. The rows below are the rest of the surface, stated as what is included here.

| | Typical free hook pack for secrets and force-push | Safety & Quality Guard |
| --- | --- | --- |
| Secret patterns on shell commands | Included | Included |
| Block `git push --force` | Included | Included, and the rule is `block`, `ask`, or `allow` |
| Scan the prompt and file-write input | Varies | Included |
| `rm -rf`, email, PDF or contract signing, publish | Varies by pack | Included in the same config file |
| `solo`, `team`, and `strict` presets | Not part of that basic guard | Included in `guard.config.json` |
| Local JSONL audit log and `guard report` | Not part of that basic guard | Bundle module |
| `/done` runs tests and shows the diffstat | Not part of that basic guard | Included |
| TODO, `console.log`, `debugger`, weakened tests | Not part of that basic guard | Bundle module |
| Same scanner as a git pre-commit hook | Not part of that basic guard | Bundle module |
| Network calls, proxy, or a bypass of Claude Code limits | Depends on the pack | Not included. Official command hooks and skills only |

## Try the demo

```bash
node examples/demo.js
```

The demo feeds hook JSON on stdin, the same shape Claude Code uses. It does not run `git push`. You should see:

1. A prompt that contains a fake OpenAI-shaped key is blocked, and the key is not printed.
2. The same key in a `Write` tool is rewritten to `[REDACTED:openai-key]`, then sent to an extra confirm.
3. `git push --force origin main` is denied.
4. `/done` passes on `examples/clean-sample`.
5. `/done` fails on `examples/failing-sample`.
6. `/done` fails when that fake key is sitting in an untracked file, and the key is not printed.
7. `/done` fails when the diff adds a TODO, even if the tests pass.
8. The pre-commit hook blocks a staged copy of that key.
9. `guard report` summarizes the blocked prompt and the blocked force-push.

Then:

```bash
npm test
```

## Limits

- Hooks only see the JSON Claude Code sends. A secret that never appears in a prompt or tool input is invisible. A command hidden in a variable (`FLAGS=--force; git push $FLAGS`) is not treated as a force push.
- `UserPromptSubmit` cannot replace the prompt. Redact mode still stops the prompt and shows a redacted preview to resubmit. Tool calls can be rewritten with `updatedInput`.
- `secrets.redactDecision: "allow"` auto-approves the rewritten tool call. The default is `ask`.
- `rm -rf` paths that still contain `$` or backticks are treated as outside the project.
- Regexes miss new token formats and can flag a fixture you have not allow-listed.
- `/done` does not review a pull request, format files, or replace your test suite. Point `done.testCommand` at the command you already trust. Replacing an assertion in a test hunk fails the quality gate until you turn `done.quality.weakenedTests` off.
- The audit log records that a guarded command ran. It cannot see a confirmation click that never reaches `PostToolUse`.
- The pre-commit hook sees the staged diff only. A secret that is not staged is outside that hook.
- This is not a substitute for Ship-Ready's ship-check, PR review, test skills, or format hook.
- There is no phone-home check and no license server.

## Layout

```text
plugin/.claude-plugin/plugin.json
plugin/hooks/hooks.json
plugin/skills/done/SKILL.md
plugin/skills/report/SKILL.md
plugin/scripts/guard.js
plugin/scripts/done.js
plugin/scripts/cli.js
plugin/config/guard.config.json
plugin/modules/audit
plugin/modules/quality
plugin/modules/pre-commit
plugin/snippets/CLAUDE.md
guard
.claude-plugin/marketplace.json
examples/clean-sample
examples/failing-sample
examples/demo.js
```
