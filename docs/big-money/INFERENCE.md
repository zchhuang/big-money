# The model layer (W11)

One place in the sync server that asks AI models for help:
`packages/sync-server/src/inference/`. A feature names a task and gets a
checked answer or "no answer". Plan: `plans/w11-model-layer.md`. Decision:
[ARCHITECTURE_LEDGER L035](ARCHITECTURE_LEDGER.md).

**Built (milestone 1):** the layer, Gemini and OpenAI-compatible adapters,
Settings > General > AI suggestions, and a connection test. **Not built:** any
task that uses the owner's data. Categories come in milestone 2.

## What a caller gets

`createInference(db, vaultKey, profileId).tasks.runTask('connection-test', null)`
resolves to one of:

- `{ status: 'ok', value, provenance: { provider, model, task, version } }`
- `{ status: 'none', reason, problem }`

| `reason`         | When                                                           |
| ---------------- | -------------------------------------------------------------- |
| `off`            | AI is off for the profile (the default)                        |
| `not-allowed`    | The provider may not see this task's data class                |
| `rate-limited`   | The profile's daily cap, or the provider's 429                 |
| `unavailable`    | No key or address, a refused key, 5xx, a timeout, a redirect   |
| `invalid-output` | Not JSON, another shape, cut short, over 256 KB, not an answer |

`problem` narrows the reason for Settings (`key-refused`, `provider-quota`, ...).
It is always one of our own codes (`models.ts`), never the provider's text.
Every caller handles `none`: nothing in the app may depend on a model.

## What may leave the server

With AI off, nothing. Otherwise each task declares a data class, checked in
`service.ts` against `policy.ts` before any adapter runs. The caller passes a
task and its input, never a provider, a class or a prompt, so it has no way
around the check. Adapters are not exported.

| Class       | Contains                                     | Gemini free | Gemini paid | Local |
| ----------- | -------------------------------------------- | ----------- | ----------- | ----- |
| `none`      | Nothing from the owner                       | yes         | yes         | yes   |
| `merchant`  | Business names, money in or out, categories  | not yet     | yes         | yes   |
| `financial` | Amounts, dates, balances, anything on people | never       | not yet     | yes   |

"Not yet" is the plan's "owner decides". No task carries such data, so nothing
asks, and it is refused. The first task that does brings the question with it.

A Gemini key counts as free until the owner says its project is paid. Saving
another key makes it free again, since it can be another project. The app
cannot check the answer.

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
model, item count, tokens and outcome; never the prompt or the answer.

Timeouts: 30 seconds for Gemini, 60 for a local model, which may have to load.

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

## Checks

```bash
yarn workspace @actual-app/sync-server test src/inference
```

The tests run against a fake provider on this machine. No test, and nothing in
CI, calls Google. A real Gemini call and a real local server (Ollama, LM
Studio) are unverified. Structured output from a local server uses
`response_format: json_schema`, which Ollama's compatibility page does not
spell out.
