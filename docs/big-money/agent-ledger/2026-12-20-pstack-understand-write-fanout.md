# 2026-12-20 — Port pstack understanding, writing and fan-out skills (ai/pstack-understand-write-fanout)

- **Task:** third PR of the pstack port stack, on top of
  `ai/pstack-verify-and-review`. Agent files only.
- **Added skills (typed only):** `how` (the fuller poteto/how version, with
  explorer, explainer and critic prompts), `why`, `teach`, `recall`,
  `ketchup`, `ketchup-video`, `unslop`, `technical-writing`, `bro`,
  `sharpen`, `reframe`, `in-your-own-words`, `figure-it-out`, `architect`,
  `swarm`, `correct`, `no-prose`, `automate-me`, `typescript-best-practices`,
  `plan` (from brainmaxxing), and two rewritten for Big Money: `deep-help`
  (a router over every ported skill, with pstack's recipes and prompting
  references) and `setup-models` (writes a personal model rule, never a repo
  file).
- **Adapted:** model slugs and Cursor rule files point to
  `.agents/harness.md`; transcript paths go through the harness table;
  `automate-me` and `plan` use `write-skill`, `plans/` and
  `.agents/templates/plan.md`; `recall` also reads the ledger and brain.
- **Overlap kept on purpose:** `correct` sweeps history for mistake classes
  and hands single rules to `teach-rule`; `plan` drafts and `/plan-review`
  checks; `test-first` stays the TDD skill, so pstack's `tdd` is not ported.
- **Left out:** pstack's `make-bot-ui` (Grok bot pages) and the Cursor-only
  benny automation pack.
