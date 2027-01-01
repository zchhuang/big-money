# 2027-01-01 — Reviewed task merges (codex/claude-agent-port)

- Follow-up to `0c935033c`. Documented the lead agent's procedure for an
  authorized merge in the PR rules. The user controls authorization, and
  narrower requests take priority. A fresh independent reviewer challenges
  each changed head against the existing project prompt.
- The lead verifies findings, updates the PR, waits for checks and merges
  only the reviewed head. Stack and supervised workflows retain their gates.
  No changes to application code, storage, permissions or GitHub protections.
- Checked the existing prompt, review rules, package guide pointers, PR
  template and branch history. The PR records the checks and review for
  the published revision. Remote merge verification follows publication.
