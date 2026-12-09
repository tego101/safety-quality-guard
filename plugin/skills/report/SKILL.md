---
name: report
description: Summarize the local Safety & Quality Guard audit log of blocked, asked, and confirmed actions. Use when the user asks for a guard report.
when_to_use: The user types the report command or asks what the guard blocked or confirmed.
allowed-tools: Bash
---

Run the local report and show the full output. It reads a JSONL file on disk. It does not call the network.

```bash
node "${CLAUDE_PLUGIN_ROOT}/scripts/cli.js" report
```

If the command says the audit module is not installed, tell the user the report ships with the bundle modules. Do not invent log entries.
