---
slug: w11-model-layer
status: approved
created: 2026-12-15
---

# W11: One layer for running AI models

## Purpose

The app should be able to ask an AI model for help with categorizing, cleaning
up merchant names and spotting subscriptions, without each feature building its
own client, prompt handling, limits and privacy rules. Today there is one model
client, in the CLI, limited to a local model and to categorization. When this
is finished, a feature names a task and gets back a checked answer or "no
answer"; the owner chooses in one place which provider runs it and what it may
see. Everything keeps working with no model at all.

## Requirements

- From the owner (2026-12-15): use Gemini, to get free model calls.
- From the owner: "a universal model running layer so we can use it for
  categorization and other use cases throughout the app". An engineering
  design track: design first.
- From the owner: "Gemini can be either", free or paid.
- Standing (ROADMAP W3): rules and review work with the model stopped;
  malformed output is rejected; suggestions never override the owner's choice;
  cloud inference needs an explicit choice; models get no credentials and
  cannot start a financial action.

## What exists

- `packages/cli/src/categorization/model.ts` (`createLocalModel`): an
  OpenAI-compatible client that accepts loopback addresses only, with strict
  output checks, a size cap and a timeout.
- `packages/loot-core/src/shared/categorization/`: the review engine, shared by
  the CLI and the Review screen. It already stores a suggestion's source,
  model and prompt version. The app never asks a model.
- `packages/sync-server/src/`: per-profile sealed secrets (`profile_secrets`)
  and background jobs with retries (`src/jobs/`).

## Facts about Gemini (Google's pages, read 2026-12-15)

- **Free tier:** Google uses prompts and answers to improve its products, and
  human reviewers may read them. Its terms say not to submit sensitive,
  confidential or personal information to it.
- **Paid tier:** prompts and answers are not used to improve products. They
  are logged for a limited time to detect abuse. The tier follows the Google
  Cloud project: with active billing, the paid terms apply.
- **Limits** are per project, not per key, and the daily one resets at midnight
  Pacific. The free numbers for text models are not published; they show in AI
  Studio. The layer must learn them from refusals, not hardcode them.
- **Price:** `gemini-3.1-flash-lite` is listed at $0.25 per million input
  tokens and $1.50 per million output tokens, and has a free tier.
- **Estimate, not measured:** 300 new transactions a month, sent 20 at a time
  with the category list (about 3,000 tokens in and 1,000 out per call), is 15
  calls and about $0.03 a month at that price.
- Terms, models and prices change. Check them again when building.

## Decisions

1. **Where do model calls run?**
   Decision: in a new server module, `packages/sync-server/src/inference/`,
   with a loot-core handler for the app.
   Trade-off: the server sees the fields a task sends, even when the budget
   itself is end-to-end encrypted. In return the key never reaches a browser,
   limits are shared by all devices, and background jobs can use it.

2. **What does a feature call?**
   Decision: a named task, never a prompt or a model:
   `runTask('categorize', input)`. Each task is one definition holding its
   id and version, input type, prompt, output check, size limits and data
   class. The server owns the prompts, so the route is not an open proxy.
   Trade-off: a new use case needs a code change. That is intended: it is
   where its privacy and checks get reviewed.

3. **What comes back?**
   Decision: `{ status: 'ok', value, provenance }` or
   `{ status: 'none', reason }`, with the reason one of `off`, `not-allowed`,
   `rate-limited`, `unavailable`, `invalid-output`, `abstained`. Provenance is
   provider, model, task and version. Every caller must handle `none`.

4. **Which providers?**
   Decision: two small adapters over `fetch`: Gemini's own API (it supports a
   response schema), and OpenAI-compatible, which covers Ollama and similar
   local servers. No SDKs. An adapter only translates; limits, checks and
   logging sit above it.
   Trade-off: no streaming or tool use. No planned task needs them.

5. **What may each provider see?**
   Decision: each task declares a data class, and each provider has a highest
   class it may receive:

   | Class       | Contains                                        | Gemini free   | Gemini paid   | Local |
   | ----------- | ----------------------------------------------- | ------------- | ------------- | ----- |
   | `none`      | No data from the owner (the connection test)    | yes           | yes           | yes   |
   | `merchant`  | Business name, money in or out, category names  | owner decides | yes           | yes   |
   | `financial` | Amounts, dates, balances, anything about people | never         | owner decides | yes   |

   Account names, notes, email text, IDs and credentials are never sent in any
   class. Transfers and person-to-person payments are skipped in `merchant`,
   because the "merchant" is a person's name. The check runs on the server
   before the adapter; callers cannot bypass it.
   Trade-off: the app cannot tell from a key whether a project is paid, so the
   owner says which it is, and it counts as free until they do.

6. **Free or paid Gemini?**
   Decision: both work, and the owner can switch in Settings without a code
   change. The key counts as free until the owner says its project is paid. On
   the free tier, a `merchant` task stays off until the owner turns it on after
   reading, in one plain sentence, that Google may use what is sent to improve
   its products and that people may read it. `financial` is never sent there.
   Recommendation shown beside the choice: paid, which costs cents at this
   volume, because a list of where someone shops is personal information.
   Trade-off: a wrong "paid" answer is not caught; the app cannot check it.

7. **Limits and failures?**
   Decision: one queue per provider in the server, with batching, a daily call
   cap the owner can change, backoff on 429 and 5xx, and a pause until the
   quota resets when the daily limit is hit. Answers are cached by task
   version, model and a keyed digest of the input, so a repeated merchant
   costs nothing. No automatic fallback from local to cloud: that would widen
   who sees the data without asking.

8. **What is recorded?**
   Decision: per profile: time, task, model, item count, token counts, status.
   Never the prompt or the answer. Settings shows this month's calls and
   exactly which fields each task sends.

9. **Can a model change anything?**
   Decision: no. Output is checked against the task's schema and allowed
   values (an unknown category is rejected), shown as a suggestion, and applied
   only when the owner accepts. Merchant text is untrusted input; with no tools
   and a closed set of answers, the worst an injected instruction can do is
   cause a wrong suggestion.

## Module layout

| File                                       | Owns                                                   |
| ------------------------------------------ | ------------------------------------------------------ |
| `inference/models.ts`                      | Task, provider, result and data-class types            |
| `inference/tasks/<task>.ts`                | One task: input type, prompt, output check, data class |
| `inference/providers/gemini.ts`            | Gemini request and response translation                |
| `inference/providers/openai-compatible.ts` | The same for local servers                             |
| `inference/service.ts`                     | Routing, data-class check, limits, cache, retries      |
| `inference/repository.ts`                  | Settings, usage and cache rows, scoped to a profile    |
| `inference/router.ts`                      | Settings, connection test, and running an allowed task |

API keys go in `profile_secrets`. The local-server address is an owner-only
setting, since it makes the server call a URL.

## Milestones

### 1. The layer, with Gemini and a connection test

- Change: the module above; Settings gets "AI suggestions", off by default,
  with provider, key, free or paid, daily cap, what each task sends, and a
  "Test" button that sends no personal data.
- Acceptance: the owner adds a key and the test passes; with AI off, no request
  leaves the server; a disallowed data class never reaches an adapter; the key
  is never returned, logged or stored unsealed.
- Verification: `yarn workspace @actual-app/sync-server test inference`, with a
  fake provider server covering 429, timeouts, malformed and oversized answers.

### 2. Category suggestions in Review

- Change: the `categorize` task in batches. Order: the owner's rules, then past
  corrections, then the model. Suggestions say they came from AI.
- Acceptance: suggestions appear in Review after a sync; none is applied
  without an accept; a dismissed one does not return; person-to-person payments
  are never sent. A labelled set of invented transactions reports accuracy and
  how often the model abstains, per model, and the default is chosen from it.
- Verification: the sync-server and loot-core tests, the evaluation script, and
  a run on the demo budget.

### 3. Recurring payments and merchant names

- Change: `clean-merchant` (one name for a merchant's variants) and
  `classify-recurring` (subscription, bill, loan or income), feeding W4's later
  milestones. Detection stays arithmetic; the model only names and sorts.
- Acceptance: both work as suggestions, are evaluated the same way, and W4
  works without them.

### 4. The CLI uses the same tasks

- Change: `actual categorize` uses the shared task definition; its own prompt
  and parser go away. Its local-only mode stays.

## Out of scope

- Chat or "ask about my money". It needs `financial` data and its own plan.
- Models choosing trades, moving money or giving investment advice.
- Training or fine-tuning on the owner's data.

## Risks

- **Google changes its terms, models or free limits.** Model ids are settings,
  and a refused model shows as a problem in Settings, not as silence.
- **Plausible but wrong suggestions.** The evaluation set and the share of
  suggestions the owner accepts, shown per task, make it visible.
- **A personal name slips through as a merchant.** Unknown payee kinds are
  skipped, not sent.

## Progress

- [x] Milestone 1 (2026-12-15), except a call to the real Gemini API, which the
      owner makes with their own key
- [x] Milestone 2 (2026-12-15), except the accuracy of any real model, which the
      owner measures with `ai:evaluate`; the default model is not chosen from it yet
- [ ] Milestone 3
- [ ] Milestone 4

## Surprises

Found while building milestone 1 (2026-12-15):

- **Gemini's API changed.** Google recommends its Interactions API and calls
  `generateContent` legacy, so the adapter uses `/v1/interactions`.
- **That API stores calls by default**, a day on the free tier and 55 days on
  paid. Every request sends `store: false`. Google's 55-day log for detecting
  abuse is separate, and nothing says this turns it off.
- **`gemini-3.1-flash-lite` may shut down from 7 May 2027.** The replacement
  Google names is `gemini-3.5-flash-lite`. Choose the default again in
  milestone 2, with the evaluation.
- **"Local" needed a rule.** The table lets a local server see everything, but
  an OpenAI-compatible address could be a cloud service. Only addresses on the
  machine or a private network are accepted, checked again when connecting.
  Ollama can also forward a model to its own cloud: `cloud` tags are refused,
  and Settings says only which address a task goes to.
- **A new key goes back to free**, since it can belong to another project.
- **"Owner decides" cells are refused for now.** No task carries such data, so
  asking would be asking about nothing. The question comes with milestone 2.
- **`none` also carries a `problem`**, one of our own codes, so that Settings
  can tell a refused key from a timeout (decision 3 had only the reason).
- **Left for milestone 2, when something uses it:** the queue, batching, the
  answer cache, backoff and the pause after a daily limit, the `abstained`
  reason, and a route that runs other tasks.
- **Free tier in Europe:** Google's terms allow only paid services for apps
  offered to people in the EEA, Switzerland or the UK.

Found while building milestone 2 (2026-12-15):

- **The server looks the name up.** The app sends transaction IDs, so manual and
  imported rows, which have no bank record, get no suggestion.
- **The migration turns AI off once.** Milestone 1's switch was for a test.
- **Rules run at import**, so what reaches Review rarely matches one. A row that
  would match a rule made since is not sent.
- **A merchant name can be a person's.** Plaid fills it with the bank's text
  when it recognizes no business, so Google is sent only recognized ones.
- **A shop paid through PayPal is skipped**, since it looks like a person.
- **Dismissals stay on the device**, like the rest of Review's feedback (L014).
- **How many suggestions are accepted** is not shown anywhere.
