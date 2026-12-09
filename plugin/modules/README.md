# Bundle modules

These three pieces are optional. The core plugin runs without them. `scripts/guard.js` and `scripts/done.js` load a module only when its file is present.

| Module | What it adds |
| --- | --- |
| `audit/` | Appends blocked, asked, warned, and confirmed actions to `.safety-guard/audit.jsonl`. `guard report` prints the summary. |
| `quality/` | `/done` also fails on added TODO/FIXME, `console.log`, `debugger`, and tests edited to pass. |
| `pre-commit/` | `guard install-hook` installs the same secret scanner as a git pre-commit hook. |

Turn the audit log off with `"audit": { "enabled": false }` in `guard.config.json`. Turn quality checks off with `"done": { "quality": false }`.
