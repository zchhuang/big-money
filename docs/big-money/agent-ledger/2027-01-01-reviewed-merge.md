# 2027-01-01 — Reviewed task merges (codex/claude-agent-port)

- Follow-up to `0c935033c`. Documented the lead agent's procedure for an
  authorized merge in the PR rules. The user controls authorization, and
  narrower requests take priority. A fresh independent reviewer challenges
  each changed head against the existing project prompt.
- The lead verifies findings, updates the PR, waits for checks and merges
  only the reviewed head. Stack and supervised workflows retain their gates.
  No changes to application code, storage, permissions or GitHub protections.
- Checked the existing prompt, review rules, package guide pointers, PR
  template and branch history. The PR records the checks and review for
  the published revision. Remote merge verification follows publication.
- PR #250's first independent review and CLI review found gaps at `c0986882e`.
  Reproduced them with scratch files. Sync now protects symlinked paths,
  handles inline comments and direct policy fields, rejects ambiguous flags
  and retires only matching legacy links. The patch guard checks new module
  and move destinations. Hook tests isolate the caller's environment.
  The checker and hook tests passed after these fixes, including a run with
  a different scratch Claude project configured.
- Both reviewers reproduced three additional cases at `8ae54fbac`. Codex
  hooks now use the current checkout even when launched from another Claude
  project. A two-directory test exercises this directly. Sync handles quoted
  or spaced flag keys and reports duplicates. Moves check for suppressions
  that survive outside edited lines as well as newly added ones.
- At `f4c679a6f` a fresh reviewer reproduced the cross-checkout issue in
  the manual fallback too. The revised command updated only the intended
  scratch vault. Sync now ignores nested metadata and description examples
  when looking for the root invocation flag.
- The CLI review also identified repeated edits within one patch, duplicate
  custom policy keys and the limits of repository sync for personal skills.
  The guard follows changes across the patch, sync reports ambiguous policies,
  and personal skill instructions cover local metadata. Both test suites
  passed with these regression cases.
- At `9ea3ad09e` the reviewers found more patch cases. Disposable runs of
  the installed patch tool confirmed that indented headers and filename
  spaces matter and later failures can leave earlier files on disk. The
  guard now checks each operation, preserves update context and refuses
  unverifiable inbound TypeScript moves. Personal mode lookup also checks
  the active Codex home.
- At `f8b09a905` disposable Mac fixtures showed that case variants could
  misidentify the checkout root or make a newly created file look existing.
  The adapter checks root identity and rejects unknown TypeScript sources.
  Custom metadata checks now count policy keys and ignore mentions in prose.
- At `23d2c8414` the reviewers found that a second spelling of an existing
  file could hide an earlier edit before a move. The guard now checks file
  identity and mixed-case TypeScript extensions. Sync reports conflicts for
  unsupported policy mappings and detects indented settings. The regression
  suites passed with these cases.
- At `42ddfbd06` Mac fixtures confirmed aliases for new intermediate files
  and the brain directory, plus fuzzy matches of Unicode dashes in patch
  deletions. The adapter now checks those cases and avoids crediting an
  ambiguous removal. Sync requires a YAML mapping with a boolean value.
  Tests reproduced each failure before the fixes and passed afterwards.
- At `6df46349a` both reviews identified unsupported continuations in
  custom policies. Sync now accepts only a single direct boolean in the
  policy block and preserves richer files for manual review. The personal
  mode guide uses the skill's own Git history or its modification time.
  Verified both lookups and the new metadata fixtures locally.
- At `5596176e6` reviewers reproduced two ambiguous YAML inputs and a
  symlink replacement that obscured an existing suppression. Sync checks
  for multiline source flags and handles document markers before indentation.
  The patch guard requires a separate patch for operations after removing a
  symlink. Confirmed the file outcome with the installed patch tool and
  reran the policy and hook suites with regression cases.
- At `e94d4ea4b` both reviews found ambiguous key spellings or whitespace
  that could hide the source flag. The standard-library checker now accepts
  simple root keys and YAML whitespace, distinguishes blocks from misplaced
  indentation and preserves policies on unsupported input. Checked the
  failing fixtures and all current repository skills.
- At `5ad492147` accepted the TypeScript dotfile, multiline quoted example
  and GitHub review dismissal findings. Confirmed them with TypeScript,
  Ruby YAML and connector fixtures. Declined the context replacement claim.
  The installed patch tool preserved the Unicode dashes in unchanged lines
  in the reported example and variants, so no literal suppression resulted.
- At `c14849fac` reviewers found that quoted examples could also start
  on a continuation line, in a flow collection or after an anchor.
  Custom metadata checks now require simple interface and policy blocks.
  Source checks skip prose inside folded and literal descriptions. Verified
  all reported examples, including valid quotes in a folded description.
- At `011f13acf` both reviewers found invalid metadata accepted by the
  checker. Added coverage for invalid escapes, indentation, control characters
  and unusual line breaks. Verified the installed client's actual prompt with
  `codex debug prompt-input`. It offered the expected 19 automatic repository
  skills and omitted all 43 explicit-only skills.
- The independent review cleared `26a7c0ed8`. The CLI review exposed
  inconsistent indentation under nested metadata and a Codex chat route
  that still depended on Claude manifests. Verified both and added nested
  indentation cases. The history guide now collects delegate replies and
  confines extraction to Claude transcripts. No private history was read.
- At `850a11d77` both reviews found malformed mixed collections. Sync
  now requires consistent indentation and collection type and respects a
  dedented comment ending a scalar. Confirmed the YAML failures with Ruby
  and verified policy preservation in four new cases.
- At `0bff18a21` the subagent cleared the revision and the CLI review
  identified a missing newline that joined a flag onto a plain description.
  Reproduced with the review-diff skill in memory. The checker now tests
  plain scalar syntax and flags unsupported collections before changing
  metadata. Added regression cases for both root and nested fields.
- At `c9f702793` confirmed the installed patch tool normalizes parent
  segments and strips embedded CR and tab from names. The guard and
  formatter now follow that behavior. Restored single-file Write and Edit
  checks and added a malformed leading blank line test for folded YAML.
  Left the upstream Impeccable launcher alone. Both relative paths were
  identical in the base, so start Codex at the repository root for those
  checks. Verified the fixes with disposable checkout tests.
- At `9e7da7710` the subagent found no issues. The CLI review identified
  a leading tab before a slash. Scratch runs confirmed that the patch tool
  anchors paths before stripping tabs and CR. Verified the revised guard
  and formatter against those paths and parent segments.
- At `8670cb2fa` the CLI review cleared the revision. The subagent identified
  four extra characters Python trims from file names. Confirmed all four
  against the installed patch tool and matched its Unicode whitespace set.
  Ordinary and nonbreaking spaces remained covered by the same fixture.
