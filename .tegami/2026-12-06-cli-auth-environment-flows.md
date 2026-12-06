---
packages:
  "group:inth": minor
---

### Environment-aware CLI auth flows and bounded agent sign-in

`inth` now adapts its sign-in behavior and auth errors to the environment where it runs:

- **CI (`CI` set):** `inth login` refuses to start a sign-in, and signed-out messages ask for `INTH_TOKEN` without suggesting `inth login`.
- **Detected coding agent shells (Cursor, Claude Code, Codex, and other known agents):** `inth login` starts browser sign-in without a TTY, instructs the agent to keep the command running and share the approval URL, reminds users never to paste API keys into chat, and caps the wait at 90 seconds so the command exits cleanly signed out with next steps before the harness kills it.
- **Non-interactive shells (no TTY, no detected agent):** `inth login` exits immediately with next steps instead of waiting on a browser.
- **SSH, cloud sandboxes, and headless Linux without a display:** guidance leads with setting `INTH_TOKEN` (as a sandbox secret in cloud sandboxes) and skips launching a browser on the remote host.
