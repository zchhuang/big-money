# The model layer (W11)

One place in the sync server that asks AI models for help:
`packages/sync-server/src/inference/`. A feature names a task and gets a
checked answer or "no answer". Plan: `plans/w11-model-layer.md`. Decision:
[ARCHITECTURE_LEDGER L035](ARCHITECTURE_LEDGER.md).

**Built:** the layer, Gemini and OpenAI-compatible adapters, Settings >
General > AI suggestions and a connection test (milestone 1), and category
suggestions in Review (milestone 2, L036), and payee names (part of 3).
**Not built:** recurring payments (3), and the CLI on these tasks (4).

## What a caller gets

`createInference(db, vaultKey, profileId).tasks.runTask('connection-test', null)`
resolves to one of:

- `{ status: 'ok', value, provenance: { provider, model, task, version } }`
- `{ status: 'none', reason, problem }`

| `reason`         | When                                                            |
| ---------------- | --------------------------------------------------------------- |
| `off`            | AI is off for the profile (the default)                         |
| `not-allowed`    | The provider may not see this data class, or was not allowed to |
| `rate-limited`   | The profile's daily cap, the provider's 429, or a pause after   |
| `unavailable`    | No key or address, a refused key, 5xx, a timeout, a redirect    |
| `invalid-output` | Not JSON, another shape, cut short, over 256 KB, not an answer  |

`problem` narrows the reason for Settings (`key-refused`, `provider-quota`, ...).
It is always one of our own codes (`models.ts`), never the provider's text.
Every caller handles `none`: nothing in the app may depend on a model.

A task over many items is asked through `runItems`, which adds batches, the
answer cache and the pause. It returns one answer per item (`answer`,
`abstained` or `invalid`), nothing for items it did not get to, and `stopped`
with the reason when it ended early.

## What may leave the server

With AI off, nothing. Otherwise each task declares a data class, checked in
`service.ts` against `policy.ts` before any adapter runs. The caller passes a
task and its input, never a provider, a class or a prompt, so it has no way
around the check. Adapters are not exported.

| Class       | Contains                                          | Gemini free                            | Gemini paid    | Local          |
| ----------- | ------------------------------------------------- | -------------------------------------- | -------------- | -------------- |
| `none`      | Nothing from the owner                            | yes                                    | yes            | yes            |
| `merchant`  | Business names, money in or out, categories       | if allowed                             | yes            | yes            |
| `names`     | As `merchant`, but any name on a transaction      | if switched on, and `merchant` allowed | if switched on | if switched on |
| `financial` | Amounts, dates, balances, anything else on people | never                                  | not yet        | yes            |

**"If allowed"** is the owner's answer to a question in Settings, beside the
words that Google may use what is sent to improve its products and that people
may read it. Until then the reason is `not-allowed`, problem `consent-needed`.
The answer (`free_merchant_consent`) is for one key on one tier: a new or
removed key, another provider or another tier takes it back, and one request
cannot both change those and agree. "Not yet" has no task and no question, so
it is refused.

A Gemini key counts as free until the owner says its project is paid. Saving
another key makes it free again, since it can be another project. The app
cannot check the answer.

### What category suggestions send

Only this reaches the provider, besides the fixed prompt: the business name,
`in` or `out`, the names of the budget's visible categories, and the names from
our standard set that the budget does not have (`addable`, at most 50), which
the model may answer with when none of the owner's fits (L053).

- The app sends our own server transaction IDs and category names
  (`POST /inference/categorize`). The server looks the transactions up in its
  own bank records, and the name comes from there. A payee the owner typed, a
  CSV import or a manual row has no bank record and is never sent.
- **Google, on both tiers, is sent only businesses the source recognized**: the
  stored counterparty must have an `entityId` (Plaid's `merchant_entity_id`).
  Plaid can fill `merchant_name` with whatever the bank wrote, such as a
  person's name, and then there is no entity. A model on the owner's network
  may be asked without one. If the provider changes while a round is running,
  the round stops, so names chosen for a local model never go to Google.
- `merchants.ts` decides the rest, for every provider. The source must call the
  other side a merchant **and** say it is no transfer; unknown is left out. So
  are transfers between the owner's accounts, removed and zero rows, and
  anything whose source text names a payment app (Venmo, Zelle, PayPal, Cash
  App and similar), a transfer, a check, an ACH payment from someone, or bill
  pay. A recognized business may say bill pay itself ("ATT*BILL PAYMENT"); it is
  left out only if another name follows. A shop paid through PayPal is left out too, because it cannot be told
  from a person.
- **"Ask about every bank transaction"** (`send_all_names`, off by default,
  L041) lifts all of the above but this: transfers matched between the owner's
  accounts and removed and zero rows stay out, and only bank records are read.
  The task is then `categorize-names`, class `names`. It sends the stored
  counterparty, a person included, or else the bank's wording, which can name
  anyone. A new or removed key, another provider or tier turns it off, and so
  does taking back the free tier's permission.
- Email addresses, dates, amounts, card and other long numbers, and order codes
  are cut out of the name.

### What Suggest names sends

**Suggest names** and **Rename all** on the Payees page ask what to call payees
that still go by the bank's wording (`POST /inference/suggest-names`). Only the name
is sent, not even the direction of money. Which names may go follows the rules
above: task `suggest-names`, class `merchant`, for recognized businesses, and
`suggest-any-names`, class `names`, once every name may be sent.

- Both say what goes and to whom before anything does. Nothing is asked until
  the owner presses Ask AI or Rename all, never in the background. Tidying that
  happens unasked (L056) is done on the device and sends nothing.
- Suggest names shows a list first, to change or dismiss, and renames what the
  owner accepts. Rename all uses every name at once. One undo takes either back.
- Rename all does not ask about checks, transfers, accounts and payment apps:
  one name could put different people together, and nobody looks first.
- A payee that a rule sets was named by the owner and is neither asked about
  nor changed (`server/payees/suggest-names.ts` in `loot-core`). A dismissed one
  has the synced preference `dismissed-payee-name:<payee>` and is not asked
  about again.
- The model is told to answer null when it is not sure. Its answers are refused
  when they are long, hold a link or markup, or have no letter or digit.

## Settings and secrets

- One row per profile in `inference_settings`; `/inference/settings` reads and
  changes it for the request's own profile only.
- The Gemini key is sealed in `profile_secrets` (`inference_geminiKey`). The
  API says `hasGeminiKey`, never the key. It is sent to Google in the
  `x-goog-api-key` header. Without `PLAID_ENCRYPTION_KEY` the routes answer 503
  (`inference-no-key`), because a key could not be sealed.
- **A local server's address** is for the server owner only: the server calls
  it and reports what came back. It must be on the machine or a private network
  (a tailnet included), because "local" may see everything. A public IP is
  refused when saved; a name is checked when connecting, against every address
  it resolves to. So are the metadata addresses inside the private ranges,
  `100.100.100.200` and `fd00:ec2::254`. The check is on the person asking as
  well as the profile.
- **A local server can still pass a task on**, and the app cannot tell. Models
  Ollama runs in its own cloud (a `cloud` tag, such as `gpt-oss:120b-cloud`)
  are refused, but a copy under another name, or another server's own
  forwarding, is not seen. Settings promises only where the app sends a task.
- Redirects are never followed, for any provider.

## Limits and records

Each call takes a row in `inference_usage` before the request leaves, counted
and written in one transaction, so calls made at once cannot pass the daily cap
(default 100). Failed calls count. The day starts at midnight Pacific, when
Google's own limits reset. A row holds the time, task, version, provider,
model, item count, tokens and outcome; never the prompt or the answer. What each
round answered, skipped and why is in the server's log ([LOGS.md](LOGS.md)).

Timeouts: 30 seconds for Gemini, 60 for a local model, which may have to load.

- **One call at a time** per profile and provider (`queue.ts`), so two devices
  syncing at once share the cap, the pause and each other's cached answers. The
  queue is in memory: it holds for one server process, which is how it runs.
  The cap is in the database.
- **Batches** of 20 items. The same business and direction is asked once.
- **Cache** (`inference_answers`): answers and abstentions for 180 days, per
  profile, model, task version and set of categories. The key is a keyed digest
  and the answer is sealed, so the table names no business. An invalid answer
  is not kept.
- **Pause** (`inference_pauses`): after a busy or unreachable provider, 30
  seconds, doubling to an hour; after its daily quota, until midnight Pacific.
  No call is made meanwhile, from any device. A call that works ends it, the
  connection test included, and so does changing the provider, key, tier, model
  or address.

## Gemini

Read on Google's pages on 2026-12-15 (they moved to `aistudio.google.com/docs`):

- **Interactions API**, `POST /v1/interactions`. Google recommends it for new
  work and calls `generateContent` legacy. It is generally available in `v1`.
- **`store: false` on every request.** The default keeps each call for later
  retrieval: a day on the free tier, 55 days on paid. Google says separately
  that it keeps prompts and answers for 55 days to detect abuse; nothing on
  that page says `store` changes this.
- **Error codes** used: `authentication` (401), `payment_required` (402),
  `model_not_found` (404), `rate_limit_exceeded` and `quota_exceeded` (429).
- **Default model** `gemini-3.1-flash-lite`: stable, with a free tier. Google
  gives 7 May 2027 as its earliest shutdown and `gemini-3.5-flash-lite` as the
  replacement. The model is a setting.
- **Terms:** apps offered to people in the EEA, Switzerland or the UK may use
  only paid services.

Check these again when changing the adapter.

## Adding a task

1. `tasks/<task>.ts`: id, version, data class, prompt, output schema, check.
   The check accepts a closed set of answers; provider text is untrusted.
2. Add it to `TASKS` in `service.ts`. Raise `version` with any change to the
   prompt, schema or check.
3. Say in Settings what it sends, and add the route with the feature calling it.
4. If its class is one the owner decides on, add the question to Settings and
   its answer to `policy.ts`.

## Comparing models

`evaluation/transactions.ts` has 127 invented transactions with the category
each belongs in, many written the way banks write them, and some with no right
answer. The script asks each model named and reports right, wrong, abstained
and refused. Nothing of the owner's is read. It takes about seven calls a model
and does not count toward the app's cap.

It asks for a Gemini key and does not show it. Do not put the key in the
command, where the shell's history keeps it.

```bash
yarn workspace @actual-app/sync-server ai:evaluate gemini-3.1-flash-lite
yarn workspace @actual-app/sync-server ai:evaluate --local http://localhost:11434 MODEL
```

The script measures categories only, not names.

**No real model has been measured yet**, so the default was not chosen from
results. The set is small and one person's idea of where things belong: use it
to compare models, not to predict how often the app will be right.

## Checks

```bash
yarn workspace @actual-app/sync-server test src/inference
```

The tests run against a fake provider on this machine. No test, and nothing in
CI, calls Google. A real Gemini call and a real local server (Ollama, LM
Studio) are unverified. Structured output from a local server uses
`response_format: json_schema`, which Ollama's compatibility page does not
spell out.
