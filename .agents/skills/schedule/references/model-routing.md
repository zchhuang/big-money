# Model Routing

Big Money runs Noodle on Claude by default (`.noodle.toml`). Codex rows apply only when the Codex CLI is installed and configured as an `[agents.codex]` provider. Role defaults match `.agents/harness.md`.

| Task type                                  | Provider | Model                    |
| ------------------------------------------ | -------- | ------------------------ |
| Tiny/small tasks (no deep thinking needed) | claude   | claude-sonnet-5-5        |
| Implementation, execution, coding          | claude   | claude-opus-5-5          |
| Judgment, strategy, planning, review       | claude   | claude-opus-5-5          |
| Second-opinion review of Claude's work     | codex    | the Codex model you have |

Use Sonnet for small, mechanical tasks (simple renames, one-line fixes, straightforward additions). Use Opus for anything requiring multi-step reasoning or cross-file coordination. Fable runs only when the operator names it for an item. A quality stage prefers a different provider or model from the one that executed.
