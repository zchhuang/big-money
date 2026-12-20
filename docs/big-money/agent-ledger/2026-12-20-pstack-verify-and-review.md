# 2026-12-20 — Port pstack verification and review skills (ai/pstack-verify-and-review)

- **Task:** second PR of the pstack port stack, on top of
  `ai/pstack-brain-and-deep-mode`. Agent files only.
- **Added skills (typed only):** `interrogate` (findings survive only with a
  reproducing run), `blast-radius` (prove the one fact a change is safe
  because of), `arena` (parallel attempts, cross-vendor judge, graft),
  `create-verification-skill` and `maintain-verification-skill`,
  `create-formal-verification-skill` and `maintain-formal-verification-skill`,
  `benchmark-checklist`, `no-comments` with `.claude/agents/comment-sicko.md`,
  and `show-me-your-work` with its `log.sh`.
- **Adapted:** model slugs and Cursor rule files are replaced by the panel in
  `.agents/harness.md`; `create-verification-skill` gained an "In Big Money"
  section (5007 test server, `/dev/demo`, `playwright-cli`, features to map)
  and names the output `verify-big-money`; `.audit/` and `decisions.tsv` are
  ignored.
- **Left out:** pstack's `statechart` skill, which ships a TypeScript and Lean
  toolchain; the formal-verification skill names it as optional.
- **Not done:** `verify-big-money` itself is not generated yet. It needs a run
  of `/create-verification-skill` against a live test server.
