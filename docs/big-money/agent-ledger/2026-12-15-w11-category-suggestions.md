# 2026-12-15 — AI category suggestions in Review (w11-category-suggestions)

- **Task:** W11 milestone 2 of `plans/w11-model-layer.md`, on
  `claude/w11-category-suggestions`.
- **Changes:** sync-server `inference/`: the `categorize` task, the rules for
  what may be sent (`merchants.ts`), one call at a time, batches, a sealed
  answer cache, the pause after a failure, consent for the free tier,
  `POST /inference/categorize`, and the `ai:evaluate` script with 127 invented
  transactions. Migration `1798200000000-inference-suggestions`. The shared
  review engine has a source `ai` and remembers dismissed categories. loot-core
  handler `categorization-ask-ai`. Review shows the suggestions and one line
  when AI has stopped; Settings says what is sent and asks.
- **Decisions:** L036. The migration turns AI off once for every profile.
  Turning AI off withdraws its suggestions. A row one of the owner's rules
  would categorize now is not sent; it offers the rule's category instead.
- **Checks:** in the PR. Unit, route and storage tests against a fake provider,
  with the main safeguards removed in turn to see their tests fail. Used in a
  dev build whose calls to Google went to a fake: consent, suggest, accept,
  dismiss, a sync while Google's quota was used up, the pause, AI off and on.
- **Not verified:** a real Gemini call, a real local model, real Plaid
  descriptions, and how often any model is right. The default model is still the
  plan's, not chosen from results.
- **Limits:** a dismissal holds on one device. Rows without a bank record, and
  shops paid through PayPal and similar, get no suggestion.
- **After the review:** categories in hidden groups are no longer sent. Google is
  sent only businesses with Plaid's entity ID, and check, ACH-from and bill-pay
  wording is left out everywhere. A round stops if the provider changes under
  it. Rows without an answer are asked about again after the model or categories
  change, a used suggestion does not come back, over 300 categories says so, and
  `ai:evaluate` asks for the key instead of reading it from the command.
- **After the recheck:** Accept and Dismiss send the category on screen, and the
  engine refuses when another suggestion replaced it. Rule suggestions that were
  turned down stay away too, rules are run afresh each round instead of cached,
  and a recognized business may say bill pay.
- **Next:** the owner runs `ai:evaluate` and picks the default model; then
  milestone 3.
