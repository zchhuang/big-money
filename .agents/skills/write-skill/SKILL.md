---
name: write-skill
description: Write or revise an agent skill so that it triggers when it should, stays small, and does not go stale. Use when creating a skill, when a skill misfired or was ignored, or when the same procedure has been explained to an agent for the third time. Typed only - "/write-skill".
disable-model-invocation: true
argument-hint: '<what the skill should do>'
---

# Write a skill

A skill has three parts, each read at a different moment. The description is in context all the time. The body loads when the skill triggers. Bundled files are opened only when the body says to. Write each part for its moment.

## First: is it a skill at all?

A skill is the right home only for a multi-step procedure that is repeated and that goes wrong without help. A rule, a fact about one module, or anything a tool can check belongs elsewhere: the table in step 2 of the `teach-rule` skill says where.

Write a skill after the procedure has been done by hand at least twice. Those runs are your concrete examples. A skill written from imagination describes work nobody has done.

## The description

It decides whether the skill is ever used.

**Formula:** what it does, verb first. Then "Use when" and the situations. Then phrases a user would actually type, or the literal error text. Then what it is not for, and which skill to use instead.

- A trigger, not a summary. Every "when to use" goes here. In the body it is too late: the body is read after the decision.
- Under 1,024 characters, with the main use in the first sentence.
- No vocabulary only the author knows.
- No instructions. A rule placed in a description is loaded into every session and dilutes the trigger.

## Model-invoked or typed only

Set `disable-model-invocation: true` when the skill changes something other people see, costs real time or money, is rarely needed, or would fire on everyday words. A typed-only skill costs no context until someone types its name.

Leave it model-invocable when it must fire at a moment the user will not think to ask for it: checking before saying "done", switching to structured debugging after a failed fix.

A typed-only skill does not need trigger phrases, because the model never reads its description. Say what it does and when a person should reach for it, and end with `Typed only - "/name"`.

## The body

- Open with the one rule that matters most, in bold.
- Numbered steps, imperative. A step that can fail says what to do when it fails.
- **Stop conditions.** When to stop, and when to ask. A procedure with no stop condition runs until it does damage.
- **Name the tempting wrong fix and forbid it:** "do not add an ignore to get the check to pass".
- Where agents talk themselves out of the procedure, add a table of excuses and answers.
- **Define the output:** the report's shape, a closed set of statuses, and "nothing found" as a valid result. Something that could not be checked is reported as not checked, never as passing.
- "Skip when", for the situations that look similar but should not use it.
- Match freedom to fragility: prose where many approaches work, an exact command or a script where one wrong step breaks things.
- Under 500 lines; aim for under 150. Leave out what the model already knows.

## Keeping it from going stale

Skills rot faster than code, because nothing fails when they are wrong.

- **Do not list what lives in code:** valid values, file lists, enum members. Point to where they live, or say "copy the closest existing one" and name a good example and one not to copy.
- **Cite a path and a symbol, never a line number.**
- No dates, counts, version numbers, people's names or ticket numbers in instructions.
- **If a script can do a step, write the script,** test it, and have the skill run it. The skill then holds only the inputs, the judgment, and the expected result ("exactly these files change").
- Say which source wins when the skill and the code disagree, and tell the agent to report the difference.
- Take project commands from `AGENTS.md`. Do not copy them into each skill.
- One home per rule. If a guideline states the rule, the skill points to it.

## Bundled files

- `references/`: detail needed only sometimes. The body says exactly when to open each file. A file that nothing points to is never read.
- `scripts/`: deterministic steps, tested by running them.
- One level deep. No README, changelog or notes file.

## Test it

1. `python3 scripts/agent_files.py check`, then `python3 scripts/agent_files.py sync --harness claude --harness codex` to link the skill and sync its invocation policy.
2. In a fresh session, try three requests that should trigger it and two that should not.
3. Use it on a real task and read the transcript. Find where the agent hesitated, improvised or skipped a step, and fix the skill at that spot.
4. When it misses in real use, fix it the same day, while you still know why.

## Shapes

Most skills are one of seven shapes: recipe, checklist review, investigation, connector, symptom fix, human-gated runbook, router. Read [the section skeletons](references/shapes.md) and start from the closest one.
