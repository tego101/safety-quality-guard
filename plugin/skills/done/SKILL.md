---
name: done
description: Run the configured test command, show the git diffstat, fail if secrets or sensitive files are in the diff, and print the hand-off checklist. Use when the user runs the done check or says the work is ready to hand off.
when_to_use: The user types the done command, says "done", "hand off", or "run the safety checklist". This check does not review a pull request and it does not format code.
allowed-tools: Bash
---

Run the Safety & Quality Guard done script and show the user its full output.

```bash
node "${CLAUDE_PLUGIN_ROOT}/scripts/done.js"
```

Claude Code substitutes `${CLAUDE_PLUGIN_ROOT}` when it loads this skill.

Rules:

- Run that script. Do not replace it with a different test runner, formatter, or review pass.
- The script reads `guard.config.json` and runs `done.testCommand`.
- When the quality module is installed, a non-zero exit also means the diff added a TODO or FIXME, `console.log`, `debugger`, or a test edited to pass.
- If the script exits non-zero, the check failed. Quote the failed checklist lines and do not claim the work is ready.
- If the script exits 0, the automated checks passed. The manual checklist lines stay open for the user.
- Do not add secret values back into the chat. The script redacts them on purpose.
