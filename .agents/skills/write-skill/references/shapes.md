# Skill shapes

Section skeletons for the seven common shapes. Start from the closest one and delete what you do not need.

Contents: [Recipe](#recipe) · [Checklist review](#checklist-review) · [Investigation](#investigation) · [Connector](#connector) · [Symptom fix](#symptom-fix) · [Human-gated runbook](#human-gated-runbook) · [Router](#router)

## Recipe

"Add a new X." The most common shape, and the one that rots fastest when it lists files by hand.

1. **Model in two lines:** which file owns what, and which check fails when a piece is missing.
2. **Inputs** table: input, example, where the valid values live.
3. **Prerequisites and stop conditions.** A missing dependency is the user's to supply: "never create or invent one".
4. **Steps.** Run the generator script, or "copy the closest existing X" with a map from case to example. Symbols, not line numbers.
5. **Verify:** the commands; "exactly these files changed"; the test that enforces registration.
6. **What not to do:** the tempting shortcut, by name.
7. **Exit criteria,** including manual follow-ups outside the repository.

Description boundary: "Not for changing an existing X; use Y."

## Checklist review

A reviewer for one kind of change (migrations, flags, access rules).

1. **Scope,** neighbouring skills, and when to skip.
2. **Rules:** read-only; cite `path:line`; no hedging; an empty report is valid.
3. **The claim under test,** taken from the PR text and the diff. If there is none, emit a fixed sentence and stop.
4. **Classify every hunk** into a closed set of states that includes "not applicable but safe" and "unknown".
5. **Patterns:** each one a named shape of a past failure, with a "do not flag when" line beside it.
6. **Verdict computed from the states,** not judged afresh.
7. **Output:** required changes, risk notes, optional improvements; what was examined; what was not.
8. **False-positive gate** ("would the author change the code, or answer 'intentional'?") and a never-drop list.

Review the entity, not the file: after the diff, check the other paths to the same thing and the unchanged code it depends on.

## Investigation

For a class of incident or failure.

1. **Triggers** in the description: what you observe. And what the skill is not for.
2. **Minimum frame** before searching: what, where, since when. If incomplete, ask.
3. **Three vocabularies with ids:** symptoms (what you see), mechanisms (how it spreads, each with its confirming signal), root causes.
4. **A map** from symptom to mechanism to cause, and the order to check causes that look alike.
5. **Evidence ladder:** cheapest source first.
6. **Hypothesis loop:** one at a time, the smallest test that could refute it; after three failures, change the vantage point.
7. **How each instrument lies:** a zero that means "not reporting", a filter that hides rows. Run a control that must be non-zero before trusting a zero.
8. **When not to act,** and what only a person may do.
9. **Report:** the cause, the evidence, what was ruled out, and any proposed change marked as needing approval.

## Connector

Access to an external system through a small script.

1. **Description:** "Read-only access to S. Use when ... Local only."
2. **Auth:** `status`, `login`, `logout`. A person signs in. The token stays in the system keychain, is never printed, and is passed by reference.
3. **Enforcement in the credential, not the prompt:** a read-only scope or role. A statement filter is a second layer only, and it must parse statements, not search for keywords.
4. **Commands:** `explore` before `query`; a default row cap; structured output.
5. **Writes,** if any: dry run by default, an explicit flag to send, the payload shown first. Dangerous targets are opt-in and verified before anything is created. Local-only tools refuse to run elsewhere.
6. **Errors** table: message, meaning, next action.
7. `references/`: only what is specific to your data.

## Symptom fix

One known problem, one fix.

1. **Description carries the literal error text** or the situation that causes it.
2. Symptom; cause in two lines; one idempotent command; what to do afterwards.
3. "Not this skill": the similar-looking problem, and where to go for it.

For a full environment setup: one wrapper command, its flags, each known failure with its next action, and a completion report (done; skipped and why; manual steps left; next command).

## Human-gated runbook

A procedure where some steps belong to a person.

1. **Hard rules:** the exact commands and tools never to run; never guess an identifier.
2. **Inputs,** including `dry_run` and who authorized the run. Approval for a dry run never authorizes a live run.
3. **Step table:** owner (`AGENT`, `HUMAN`, `VERIFY`), action, "already complete when". This makes the run resumable and safe to repeat.
4. **Statuses:** pass, fail, already complete, unverified (with reason). Unverified is never pass.
5. **Stop sentence,** fixed: `STOPPED at <step>: expected <x>, saw <y>. Resume once <action>.`
6. **Final evidence table.** For claims that matter, a check by an agent that was not told the expected value.

## Router

One entry point for a family of skills.

1. **Description:** "Entry point for D. Load this first, then the child it names", the task vocabulary, and where the neighbouring domain lives.
2. **What the parent owns,** so the children do not restate it.
3. **Routing table:** task, signals, child path. Load the minimum set.
4. **Composition notes** and a few worked examples.
5. **No match:** say so and stop. Do not improvise a route.

Only the parent is discoverable; children sit at `<child>/SKILL.md` inside its folder.
