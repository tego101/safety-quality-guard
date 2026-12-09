## Safety & Quality Guard

This project uses the Safety & Quality Guard Claude Code plugin. The plugin uses official command hooks and skills only. It does not call the network, proxy requests, or bypass Claude Code permission modes, rate limits, or account limits.

- Do not put API keys, tokens, private keys, or `.env` contents in the chat or in files that will be committed.
- Do not run `git push --force`, `rm -rf` outside this project, send email, sign PDFs or contracts, or publish a package unless the user has confirmed that exact command.
- Set `preset` in `guard.config.json` to `solo`, `team`, or `strict`.
- Before handing work off, run `/safety-quality-guard:done`. It runs the configured test command, prints the diffstat, and fails if secrets, TODO/FIXME, `console.log`, `debugger`, or a weakened test show up in the diff.
