# Changelog

## 1.0.0

- Secret guard on `UserPromptSubmit` and `PreToolUse` for common API keys, bearer tokens, private keys, and `.env`-style assignments. Default action is block. Redact mode rewrites tool input and asks before the tool runs. Prompts are stopped in both modes, because Claude Code cannot replace prompt text.
- Warnings when a tool call touches `.env`, private key files, or wallet seed filenames. `.env.example` is ignored.
- Action guard for `git push --force`, `git push --force-with-lease`, `rm -rf` inside and outside the project, email commands, PDF and contract signing, package publish, container push, and git commands that discard local work. Each rule is `block`, `ask`, or `allow`.
- One config file, `guard.config.json`, with `solo`, `team`, and `strict` presets. Later keys in the file override the preset.
- Bundle modules, loaded only when present: a local JSONL audit log with `guard report`, a `/done` quality gate for TODO, `console.log`, `debugger`, and tests edited to pass, and a git pre-commit hook that uses the same secret scanner.
- `/safety-quality-guard:done` skill. Runs the configured test command, prints the diffstat, fails when secrets or sensitive files are in the diff, and prints a checklist.
- Drop-in `plugin/snippets/CLAUDE.md`.
- Project install, user install, and a local marketplace manifest.
