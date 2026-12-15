# 2026-12-15 — The model layer and a connection test (w11-model-layer-plan)

- **Task:** W11 milestone 1 of `plans/w11-model-layer.md`, on
  `claude/w11-model-layer-plan` (PR #118, plan and code).
- **Changes:** `sync-server/src/inference/` (named tasks, data-class policy,
  Gemini and OpenAI-compatible adapters, settings, daily cap, usage), migration
  `1798100000000-inference`, `/inference` routes, loot-core handlers
  `inference-settings-get`, `-set` and `inference-test`, and AI suggestions in
  Settings > General. `util/ssrf.ts` gained the opposite check, "private
  addresses only". Contract: INFERENCE.md. Decision: L035.
- **Decisions made while building** are in the plan under Surprises: the
  Interactions API with `store: false`, local addresses only on private
  networks, a new key counts as free, "owner decides" refused until a task asks.
- **Checks:** unit and route tests against a fake provider on this machine;
  each of five safeguards (off, policy, redirects, cap, sealing) was removed in
  turn and its test failed. The Settings section was used in a dev build with
  requests for Google sent to the fake provider: success, refused key, busy,
  daily quota, own cap, a public address refused, a local server. Full results
  are in the PR.
- **Not verified:** a call to the real Gemini API, and a real local server.
- **Next:** milestone 2, category suggestions in Review. Start at "Adding a
  task" in INFERENCE.md.
- **After the review:** Ollama `cloud` tags and two cloud metadata addresses
  are refused, the server-owner check covers the caller, loot-core's `post`,
  `patch` and `del` no longer log request bodies, and Settings says what a
  local server and a paid Google project do not promise.
