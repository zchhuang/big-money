---
name: deep-help
description: Help for the deep-mode workflow and the skills ported from Lauren Tan's pstack - finds out what you are trying to do, says which skill, playbook or principle fits, and hands back a prompt to type. Use when you are new to deep mode or unsure which skill fits. Typed only - "/deep-help".
disable-model-invocation: true
---

# Deep help

**Answer the user's actual question, then hand them one prompt they can type.** This file maps questions to the files that own the answers. Read the file you route to before you quote it, and trust it when it disagrees with this map.

## 1. Find out what they are doing

If the question names a task, route it. If it is vague, ask one question: what are you trying to get done right now? Don't quiz them on skill names.

## 2. Route

| They want to                       | Point to                                                                                                                          |
| ---------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| Do rigorous or long-running work   | `/deep-mode`, which picks a playbook from `deep-mode/playbooks/`                                                                  |
| Understand code                    | `/how` (what it does), `/why` (why it is that way), `/teach` (both, built up with diagrams), `/recall` (their own recent context) |
| Say what they mean before starting | `/in-your-own-words`, `/sharpen`, `/reframe`                                                                                      |
| Design before code                 | `/architect`, `design-first`, `/arena` for competing attempts, `deep-mode/playbooks/prototype.md`                                 |
| Fan work out                       | `/swarm` (slices or races, one report), `/arena` (attempts at one thing, best parts grafted)                                      |
| Break or review a change           | `/interrogate` (proof-backed), `/blast-radius`, `/review-diff`, `/strict-review`, `/security-pass`                                |
| Prove the app works                | `verify-done`, `/create-verification-skill` then `verify-big-money`, `/benchmark-checklist` for numbers                           |
| Clean a diff or prose              | `/tidy-diff`, `/no-comments`, `/unslop`, `/technical-writing`, `/bro` for plain words                                             |
| Keep a trail while unattended      | `/show-me-your-work`, `deep-mode/playbooks/autonomous-run.md`                                                                     |
| Catch up on a long chat            | `/ketchup`, or `/ketchup-video`                                                                                                   |
| Stop agents repeating a mistake    | `/teach-rule` for one rule, `/correct` for a sweep, `/no-prose` to cut instruction bloat                                          |
| Keep and tend lessons              | `brain`, `/reflect`, `/meditate`, `/ruminate`                                                                                     |
| Make agents work like them         | `/automate-me` (drafts a personal `-mode` skill), `/setup-models` (model per role)                                                |
| Run a backlog unattended           | the `noodle` skill and `todos.md`                                                                                                 |
| Something no playbook fits         | `/figure-it-out`                                                                                                                  |

Principles are notes in `brain/principles/`, indexed in `brain/principles.md`. Harness and model mapping is in `.agents/harness.md`.

## 3. Hand back a prompt

In Codex, write skill invocations as `$name`. Give one prompt, filled in with their real paths and a done check that can pass or fail. Pick from the recipes in [`references/recipes.md`](references/recipes.md). When the prompt is long or unattended, apply [`references/prompting.md`](references/prompting.md): a done predicate, the evidence wanted, and what to stop for.

**Reply:** one or two sentences answering the question, then the prompt in a code block.
