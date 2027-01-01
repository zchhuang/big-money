#!/usr/bin/env python3
"""Tests for agent_files.py. Run: python3 scripts/test_agent_files.py"""

from __future__ import annotations

import json
import os
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

import agent_files  # noqa: E402 - the path insert above must run first

AGENTS = '# Project\n\n## Commands\n\n- `make test`\n\n## Definition of done\n\n- Tests pass.\n'
SKILL = '---\nname: ship-it\ndescription: Ships the thing. Use when asked to ship.\n---\n\n# Ship it\n\nDo the steps.\n'
GUIDELINE = (
    '---\ndescription: Test rules.\npaths:\n  - "tests/**"\n  - "src/**/*.py"\n'
    'applies_to: When writing or changing tests.\n---\n# Testing\n\n- When X, do Y.\n'
)


def write(path: Path, text: str) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(text)


class RepoCase(unittest.TestCase):
    def setUp(self) -> None:
        self._tmp = tempfile.TemporaryDirectory()
        self.root = Path(self._tmp.name).resolve()
        write(self.root / 'AGENTS.md', AGENTS)
        write(self.root / '.agents/skills/ship-it/SKILL.md', SKILL)
        write(self.root / '.agents/guidelines/testing.md', GUIDELINE)
        write(self.root / 'src/app.py', '')

    def tearDown(self) -> None:
        self._tmp.cleanup()

    def errors(self) -> list[str]:
        return agent_files.run_check(root=self.root)

    def assert_one_error(self, fragment: str) -> None:
        errors = self.errors()
        self.assertEqual(len(errors), 1, errors)
        self.assertIn(fragment, errors[0])


class Check(RepoCase):
    def test_run_check__passes_on_a_well_formed_repo(self) -> None:
        self.assertEqual(self.errors(), [])

    def test_check_skills__name_must_equal_folder(self) -> None:
        write(self.root / '.agents/skills/ship-it/SKILL.md', SKILL.replace('name: ship-it', 'name: shipit'))
        self.assert_one_error('must equal the folder name')

    def test_check_skills__folder_name_is_lowercase_words_and_hyphens(self) -> None:
        write(self.root / '.agents/skills/Ship_It/SKILL.md', SKILL.replace('name: ship-it', 'name: Ship_It'))
        self.assert_one_error('lowercase words joined by hyphens')

    def test_check_skills__description_is_required(self) -> None:
        write(self.root / '.agents/skills/ship-it/SKILL.md', SKILL.replace('description: Ships the thing. Use when asked to ship.\n', ''))
        self.assert_one_error('`description` is missing')

    def test_check_skills__description_must_say_when(self) -> None:
        write(self.root / '.agents/skills/ship-it/SKILL.md', SKILL.replace(' Use when asked to ship.', ''))
        self.assert_one_error('must say when to use')

    def test_check_skills__block_scalar_description_is_read(self) -> None:
        text = '---\nname: ship-it\ndescription: |\n  Ships the thing.\n  Use when asked to ship.\n---\n\nBody.\n'
        write(self.root / '.agents/skills/ship-it/SKILL.md', text)
        self.assertEqual(self.errors(), [])

    def test_check_skills__description_length_is_capped(self) -> None:
        long = 'Use when ' + 'x' * agent_files.DESCRIPTION_CHARS
        write(self.root / '.agents/skills/ship-it/SKILL.md', SKILL.replace('Ships the thing. Use when asked to ship.', long))
        self.assert_one_error('characters, limit')

    def test_check_skills__bundled_file_must_be_mentioned(self) -> None:
        write(self.root / '.agents/skills/ship-it/references/detail.md', 'detail')
        self.assert_one_error('never mentioned')
        write(self.root / '.agents/skills/ship-it/SKILL.md', SKILL + '\nFor rollbacks read [detail](references/detail.md).\n')
        self.assertEqual(self.errors(), [])

    def test_check_skills__link_target_must_exist(self) -> None:
        write(self.root / '.agents/skills/ship-it/SKILL.md', SKILL + '\nSee [gone](references/gone.md) and [web](https://example.com).\n')
        self.assert_one_error('`references/gone.md` does not exist')

    def test_check_skills__template_folders_are_skipped(self) -> None:
        write(self.root / '.agents/skills/_templates/recipe/SKILL.md', 'no frontmatter at all')
        self.assertEqual(self.errors(), [])

    def test_skill_folders__a_folder_git_ignores_is_left_out_of_check_and_sync(self) -> None:
        subprocess.run(['git', 'init', '-q'], cwd=self.root, check=True)
        write(self.root / '.gitignore', '**/skills/vendored/\n')
        write(self.root / '.agents/skills/vendored/scripts/tool.js', '')
        write(self.root / '.claude/skills/vendored/SKILL.md', SKILL)
        self.assertEqual(self.errors(), [])
        changes = agent_files.run_sync(root=self.root, harnesses=['claude'], check=False)
        self.assertEqual([c for c in changes if 'vendored' in c], [])
        self.assertFalse((self.root / '.claude/skills/vendored').is_symlink())
        self.assertTrue((self.root / '.claude/skills/ship-it').is_symlink())

    def test_skill_folders__a_tracked_or_unignored_folder_is_still_checked(self) -> None:
        subprocess.run(['git', 'init', '-q'], cwd=self.root, check=True)
        write(self.root / '.gitignore', '**/skills/vendored/\n')
        write(self.root / '.agents/skills/broken/notes.txt', '')
        self.assert_one_error('no SKILL.md')

    def test_check_guidelines__needs_paths_or_always(self) -> None:
        text = '---\ndescription: Rules.\napplies_to: Always.\n---\n# Rules\n\n- Rule.\n'
        write(self.root / '.agents/guidelines/general.md', text)
        self.assert_one_error('needs `paths:`')
        write(self.root / '.agents/guidelines/general.md', text.replace('applies_to', 'always: true\napplies_to'))
        self.assertEqual(self.errors(), [])

    def test_check_agents_md__requires_the_sections_skills_read(self) -> None:
        write(self.root / 'AGENTS.md', '# Project\n\n## Commands\n\n- `make test`\n')
        self.assert_one_error('"Definition of done"')

    def test_check_sizes__over_limit_needs_a_ceiling_and_ceilings_hold(self) -> None:
        big = SKILL + 'line\n' * agent_files.SKILL_LINES
        write(self.root / '.agents/skills/ship-it/SKILL.md', big)
        self.assert_one_error('Split it')
        lines = agent_files.line_count(big)
        write(self.root / agent_files.BASELINE, json.dumps({'size_ceilings': {'.agents/skills/ship-it/SKILL.md': lines}}))
        self.assertEqual(self.errors(), [])
        write(self.root / '.agents/skills/ship-it/SKILL.md', big + 'one more\n')
        self.assert_one_error('Ceilings only go down')

    def test_check_sizes__agents_md_and_guidelines_are_limited(self) -> None:
        write(self.root / 'AGENTS.md', AGENTS + 'line\n' * agent_files.AGENTS_LINES)
        self.assert_one_error('AGENTS.md')
        write(self.root / 'AGENTS.md', AGENTS)
        write(self.root / '.agents/guidelines/testing.md', GUIDELINE + '- Rule.\n' * agent_files.GUIDELINE_LINES)
        self.assert_one_error('.agents/guidelines/testing.md')

    def test_check_sizes__a_file_at_its_limit_passes(self) -> None:
        body = '# Module\n' + 'line\n' * (agent_files.CONTEXT_LINES - 1)
        write(self.root / 'src/CONTEXT.md', body)
        self.assertEqual(agent_files.line_count(body), agent_files.CONTEXT_LINES)
        self.assertEqual(self.errors(), [])

    def test_check_guidelines__needs_applies_to_description_and_a_body(self) -> None:
        for missing, fragment in (('applies_to: When writing or changing tests.\n', '`applies_to:`'), ('description: Test rules.\n', '`description`')):
            with self.subTest(missing=missing):
                write(self.root / '.agents/guidelines/testing.md', GUIDELINE.replace(missing, ''))
                self.assert_one_error(fragment)
        write(self.root / '.agents/guidelines/testing.md', GUIDELINE.split('# Testing')[0])
        self.assert_one_error('body is empty')

    def test_check_stale_paths__covers_review_files_and_nested_agents_md(self) -> None:
        write(self.root / '.agents/review/rules.md', '# Rules\n\nSee `src/app.py` and `src/removed.py`.\n')
        self.assert_one_error('.agents/review/rules.md: names `src/removed.py`')
        write(self.root / '.agents/review/rules.md', '# Rules\n')
        write(self.root / 'src/AGENTS.md', '# Module rules\n\nEntry: `src/gone/main.py`.\n')
        self.assert_one_error('src/AGENTS.md: names `src/gone/main.py`')

    def test_check_skills__empty_body_and_missing_file(self) -> None:
        write(self.root / '.agents/skills/ship-it/SKILL.md', SKILL.split('# Ship it')[0])
        self.assert_one_error('body is empty')
        (self.root / '.agents/skills/ship-it/SKILL.md').unlink()
        self.assert_one_error('no SKILL.md')

    def test_check__ignores_other_claude_checkouts(self) -> None:
        write(self.root / '.claude/worktrees/another-task/AGENTS.md', 'See `src/removed.py`')
        self.assertEqual(self.errors(), [])

    def test_check_sizes__context_files_are_limited(self) -> None:
        write(self.root / 'src/CONTEXT.md', '# Module\n' + 'line\n' * agent_files.CONTEXT_LINES)
        self.assert_one_error('src/CONTEXT.md')

    def test_check_stale_paths__flags_a_missing_file_under_an_existing_folder(self) -> None:
        write(self.root / 'src/CONTEXT.md', '# Module\n\nEntry point: `src/app.py`. Old one: `src/legacy/main.py:42`.\n')
        self.assert_one_error('names `src/legacy/main.py`')

    def test_check_stale_paths__ignores_examples_fences_and_the_ignore_list(self) -> None:
        text = (
            '# Module\n\nPattern: `a/b/c.py` and `pkg/<name>/index.ts` and `src/**/*.py`.\n\n'
            '```\nsee `src/not-real.py`\n```\n\nPlanned: `src/planned.py`.\n'
        )
        write(self.root / 'src/CONTEXT.md', text)
        self.assert_one_error('names `src/planned.py`')
        write(self.root / agent_files.BASELINE, json.dumps({'stale_path_ignore': ['src/planned.py']}))
        self.assertEqual(self.errors(), [])

    def test_check_stale_paths__accepts_a_path_written_relative_to_a_sub_folder(self) -> None:
        write(self.root / 'src/api/tools/read.py', '')
        write(self.root / 'src/tools/other.py', '')
        write(self.root / 'src/api/devtools/write.py', 'a different folder whose name merely ends in "tools"')
        write(self.root / 'src/CONTEXT.md', '# Module\n\nThe reader is `tools/read.py`. The writer was `tools/write.py`.\n')
        self.assert_one_error('names `tools/write.py`')

    def test_check_stale_paths__checks_folders_and_skips_names_that_are_not_files(self) -> None:
        write(self.root / 'ci/pipeline.yml', '')
        text = '# Module\n\nCI job `ci/required-jobs`, rule `src/exhaustive-deps`, `src/.../deep.py`, folders `src/` and `src/handlers/`.\n'
        write(self.root / 'src/CONTEXT.md', text)
        self.assert_one_error('names `src/handlers/`')

    def test_check_stale_paths__resolves_relative_to_the_document_too(self) -> None:
        write(self.root / 'src/docs/data-model.md', 'x')
        write(self.root / 'src/CONTEXT.md', '# Module\n\nSee `docs/data-model.md` and `docs/missing.md`.\n')
        self.assert_one_error('names `docs/missing.md`')


class Sync(RepoCase):
    def sync(self, check: bool = False, harnesses: tuple[str, ...] = ('claude',)) -> list[str]:
        return agent_files.run_sync(root=self.root, harnesses=list(harnesses), check=check)

    def test_run_sync__links_skills_and_renders_scoped_rules(self) -> None:
        self.assertEqual(len(self.sync()), 2)
        link = self.root / '.claude/skills/ship-it'
        self.assertTrue(link.is_symlink())
        self.assertEqual(os.readlink(link), '../../.agents/skills/ship-it')
        self.assertTrue((link / 'SKILL.md').is_file())
        rule = (self.root / '.claude/rules/testing.md').read_text()
        self.assertTrue(rule.startswith("---\npaths:\n  - 'tests/**'\n  - 'src/**/*.py'\n---\n"))
        self.assertIn('Generated from .agents/guidelines/testing.md', rule)
        self.assertIn('- When X, do Y.', rule)
        self.assertNotIn('applies_to', rule)

    def test_run_sync__second_run_changes_nothing(self) -> None:
        self.sync()
        self.assertEqual(self.sync(), [])
        self.assertEqual(self.sync(check=True), [])

    def test_run_sync__check_on_a_fresh_repo_creates_nothing(self) -> None:
        self.assertEqual(len(self.sync(check=True)), 2)
        self.assertFalse((self.root / '.claude').exists())

    def test_run_sync__check_reports_drift_without_writing(self) -> None:
        self.sync()
        write(self.root / '.agents/guidelines/testing.md', GUIDELINE + '- New rule.\n')
        changes = self.sync(check=True)
        self.assertEqual(len(changes), 1)
        self.assertNotIn('New rule', (self.root / '.claude/rules/testing.md').read_text())

    def test_run_sync__removes_outputs_whose_source_is_gone(self) -> None:
        self.sync()
        hand_written = self.root / '.claude/rules/mine.md'
        write(hand_written, '# My own rule\n')
        (self.root / '.agents/guidelines/testing.md').unlink()
        (self.root / '.agents/skills/ship-it/SKILL.md').unlink()
        (self.root / '.agents/skills/ship-it').rmdir()
        self.assertEqual(len(self.sync()), 2)
        self.assertFalse((self.root / '.claude/skills/ship-it').is_symlink())
        self.assertFalse((self.root / '.claude/rules/testing.md').exists())
        self.assertTrue(hand_written.is_file())

    def test_run_sync__does_not_overwrite_a_real_directory(self) -> None:
        write(self.root / '.claude/skills/ship-it/SKILL.md', 'someone else wrote this')
        changes = self.sync()
        self.assertTrue(any(agent_files.CONFLICT in change for change in changes))
        self.assertEqual((self.root / '.claude/skills/ship-it/SKILL.md').read_text(), 'someone else wrote this')
        self.assertEqual(agent_files.main(['sync', '--harness', 'claude', '--root', str(self.root)]), 1)

    def test_run_sync__leaves_a_link_that_points_somewhere_else(self) -> None:
        write(self.root / 'vendor/ship-it/SKILL.md', 'a different skill with the same name')
        (self.root / '.claude/skills').mkdir(parents=True)
        (self.root / '.claude/skills/ship-it').symlink_to('../../vendor/ship-it')
        changes = self.sync()
        self.assertTrue(any(agent_files.CONFLICT in change and 'skills/ship-it' in change for change in changes))
        self.assertEqual(os.readlink(self.root / '.claude/skills/ship-it'), '../../vendor/ship-it')

    def test_run_sync__repoints_its_own_stale_link(self) -> None:
        (self.root / '.claude/skills').mkdir(parents=True)
        (self.root / '.claude/skills/ship-it').symlink_to('../.././.agents/skills/ship-it')
        self.sync()
        self.assertEqual(os.readlink(self.root / '.claude/skills/ship-it'), '../../.agents/skills/ship-it')

    def test_run_sync__does_not_overwrite_a_hand_written_rule(self) -> None:
        write(self.root / '.claude/rules/testing.md', '# My own testing rule\n')
        changes = self.sync()
        self.assertTrue(any(agent_files.CONFLICT in change and 'rules/testing.md' in change for change in changes))
        self.assertEqual((self.root / '.claude/rules/testing.md').read_text(), '# My own testing rule\n')
        self.assertEqual(len(self.sync(check=True)), 1)

    def test_run_sync__rewrites_a_rule_it_generated_earlier(self) -> None:
        self.sync()
        write(self.root / '.agents/guidelines/testing.md', GUIDELINE + '- New rule.\n')
        self.sync()
        self.assertIn('New rule', (self.root / '.claude/rules/testing.md').read_text())

    def test_run_sync__always_rule_has_no_path_scope(self) -> None:
        write(self.root / '.agents/guidelines/testing.md', GUIDELINE.replace('applies_to', 'always: true\napplies_to'))
        self.sync()
        self.assertTrue((self.root / '.claude/rules/testing.md').read_text().startswith(agent_files.GENERATED_MARK))

    def test_run_sync__cursor_and_codex_outputs(self) -> None:
        self.sync(harnesses=('codex', 'cursor'))
        self.assertFalse((self.root / '.codex/skills').exists())
        self.assertFalse((self.root / '.codex/rules').exists())
        rule = (self.root / '.cursor/rules/testing.mdc').read_text()
        self.assertTrue(rule.startswith('---\ndescription: Test rules.\nglobs:\n  - tests/**\n  - src/**/*.py\nalwaysApply: false\n---\n'))

    def test_codex_sync__mirrors_explicit_invocation_without_copying_skills(self) -> None:
        skill = self.root / '.agents/skills/ship-it'
        policy = skill / 'agents/openai.yaml'
        self.assertEqual(self.sync(harnesses=('codex',)), [])
        write(skill / 'SKILL.md', SKILL.replace('name:', 'disable-model-invocation: true\nname:'))
        self.assertEqual(len(self.sync(check=True, harnesses=('codex',))), 1)
        self.assertFalse(policy.exists())
        self.sync(harnesses=('codex',))
        self.assertIn('policy:\n  allow_implicit_invocation: false', policy.read_text())
        self.assertEqual(self.sync(check=True, harnesses=('codex',)), [])
        write(skill / 'SKILL.md', SKILL)
        self.sync(harnesses=('codex',))
        self.assertFalse(policy.exists())

    def test_codex_sync__commented_and_invalid_flags_preserve_explicit_policy(self) -> None:
        skill = self.root / '.agents/skills/ship-it'
        policy = skill / 'agents/openai.yaml'
        def set_flag(value: str) -> None:
            write(skill / 'SKILL.md', SKILL.replace('name:', f'disable-model-invocation: {value}\nname:'))

        set_flag('true')
        self.sync(harnesses=('codex',))
        before = policy.read_text()
        set_flag('true # user initiated only')
        self.assertEqual(self.sync(harnesses=('codex',)), [])
        set_flag('true\n  # still explicit')
        self.assertEqual(self.sync(harnesses=('codex',)), [])
        for value in ('maybe', '', 'true#typo', 'false\n  (automatic)', 'true\n\n  # detail\n  continuation'):
            with self.subTest(value=value):
                set_flag(value)
                self.assertIn(agent_files.CONFLICT, self.sync(harnesses=('codex',))[0])
                self.assertEqual(policy.read_text(), before)
        set_flag('false # automatic')
        self.sync(harnesses=('codex',))
        self.assertFalse(policy.exists())

    def test_codex_sync__unsupported_yaml_cannot_remove_a_generated_policy(self) -> None:
        skill = self.root / '.agents/skills/ship-it'
        policy = skill / 'agents/openai.yaml'
        for field in ('summary: >-\n      \n  text\n  disable-model-invocation: true',
                      'summary: review disable-model-invocation: true',
                      'summary: [unfinished', 'summary: {invalid', 'summary: *absent',
                      'metadata:\n  category: operations disable-model-invocation: true',
                      'metadata:\n  - category: maintenance\n  disable-model-invocation: true',
                      'metadata:\n  disable-model-invocation: true\n  - category: maintenance',
                      'summary: >-\n    text\n  # end\n    disable-model-invocation: true',
                      'summary: >-\n    text\n# end\n    disable-model-invocation: true',
                      'metadata:\n  category: operations\n disable-model-invocation: true',
                      'metadata:\n  category: operations\n    disable-model-invocation: true',
                      'summary: >-\n    text\n  disable-model-invocation: true',
                      'summary: test # note\u0085disable-model-invocation: true',
                      'summary: test # note\u2028disable-model-invocation: true',
                      '  disable-model-invocation: true', r'"disable-model-\u0069nvocation": true', 'disable-model-invocation: false\u00a0# note',
                      'disable-model-invocation: false\u00a0', '<<: {disable-model-invocation: true}'):
            with self.subTest(field=field):
                write(policy, agent_files.CODEX_EXPLICIT)
                write(skill / 'SKILL.md', SKILL.replace('\n---', f'\n{field}\n---', 1))
                self.assertTrue(any(agent_files.CONFLICT in change for change in self.sync(harnesses=('codex',))))
                self.assertEqual(policy.read_text(), agent_files.CODEX_EXPLICIT)

    def test_codex_sync__leaves_folded_description_prose_alone(self) -> None:
        skill = self.root / '.agents/skills/ship-it'
        write(skill / 'SKILL.md', SKILL.replace('description: Ships the thing. Use when asked to ship.',
            'description: >-\n  Use for requests like: "ship this" or "open a PR".\ndisable-model-invocation: true'))
        self.sync(harnesses=('codex',))
        self.assertTrue((skill / 'agents/openai.yaml').is_file())

    def test_codex_sync__ignores_nested_flags_and_description_examples(self) -> None:
        skill = self.root / '.agents/skills/ship-it'
        for field in ('metadata:', 'description: |-\n  Use when shipping.'):
            with self.subTest(field=field):
                text = SKILL if field == 'metadata:' else SKILL.replace('description: Ships the thing. Use when asked to ship.\n', '')
                write(skill / 'SKILL.md', text.replace('name:', f'{field}\n  disable-model-invocation: true\nname:'))
                self.assertEqual(self.sync(harnesses=('codex',), check=True), [])

    def test_codex_sync__protects_policy_with_quoted_spaced_or_duplicate_keys(self) -> None:
        skill = self.root / '.agents/skills/ship-it'
        policy = skill / 'agents/openai.yaml'
        for key in ('"disable-model-invocation"', 'disable-model-invocation ', "'disable-model-invocation'"):
            with self.subTest(key=key):
                write(skill / 'SKILL.md', SKILL.replace('name:', f'{key}: true\nname:'))
                self.sync(harnesses=('codex',))
                self.assertTrue(policy.is_file())
        write(skill / 'SKILL.md', SKILL.replace('name:', 'disable-model-invocation: true\ndisable-model-invocation: false\nname:'))
        self.assertIn(agent_files.CONFLICT, self.sync(harnesses=('codex',))[0])
        self.assertTrue(policy.is_file())

    def test_codex_sync__retires_only_the_old_generated_skill_links(self) -> None:
        links = self.root / '.codex/skills'
        links.mkdir(parents=True)
        for name in ('ship-it', 'gone'):
            (links / name).symlink_to(f'../../.agents/skills/{name}')
        (links / 'personal').symlink_to('../../.agents/skills/ship-it')
        write(links / 'local/SKILL.md', SKILL)
        self.assertEqual(len(self.sync(check=True, harnesses=('codex',))), 2)
        self.assertTrue((links / 'gone').is_symlink())
        self.sync(harnesses=('codex',))
        self.assertEqual(sorted(p.name for p in links.iterdir()), ['local', 'personal'])
        self.assertEqual(self.sync(check=True, harnesses=('codex',)), [])

    def test_codex_sync__rejects_symlinks_above_the_skill(self) -> None:
        with tempfile.TemporaryDirectory() as other:
            base = self.root / '.agents/skills'
            outside = Path(other) / 'skills'
            base.rename(outside)
            base.symlink_to(outside)
            skill = outside / 'ship-it'
            write(skill / 'SKILL.md', SKILL.replace('name:', 'disable-model-invocation: true\nname:'))
            self.assertIn(agent_files.CONFLICT, self.sync(harnesses=('codex',))[0])
            self.assertFalse((skill / 'agents/openai.yaml').exists())

    def test_codex_sync__checks_only_direct_policy_fields(self) -> None:
        skill = self.root / '.agents/skills/ship-it'
        policy = skill / 'agents/openai.yaml'
        write(skill / 'SKILL.md', SKILL.replace('name:', 'disable-model-invocation: true\nname:'))
        write(policy, 'policy:\n  allow_implicit_invocation: false # manual\n')
        self.assertEqual(self.sync(harnesses=('codex',)), [])
        write(policy, 'policy:\n  other:\n    allow_implicit_invocation: false\n')
        self.assertIn(agent_files.CONFLICT, self.sync(harnesses=('codex',))[0])

    def test_codex_sync__refuses_ambiguous_custom_policy(self) -> None:
        skill = self.root / '.agents/skills/ship-it'
        policy = skill / 'agents/openai.yaml'
        write(skill / 'SKILL.md', SKILL.replace('name:', 'disable-model-invocation: true\nname:'))
        for duplicate in ('  allow_implicit_invocation : true', '  "allow_implicit_invocation": true', 'policy : {}'):
            with self.subTest(duplicate=duplicate):
                custom = f'policy:\n  allow_implicit_invocation: false\n{duplicate}\n'
                write(policy, custom)
                self.assertIn(agent_files.CONFLICT, self.sync(harnesses=('codex',))[0])
                self.assertEqual(policy.read_text(), custom)

    def test_codex_sync__rejects_scalar_instead_of_boolean_mapping(self) -> None:
        skill = self.root / '.agents/skills/ship-it'
        policy = skill / 'agents/openai.yaml'
        write(skill / 'SKILL.md', SKILL.replace('name:', 'disable-model-invocation: true\nname:'))
        for value in ('false', ' fAlSe', ' "false"', ' false\u00a0# manual', ' false\n    (manual only)',
                      ' false\n    products: [codex]', ' false\n  products: codex'):
            with self.subTest(value=value):
                custom = f'policy:\n  allow_implicit_invocation:{value}\n'
                write(policy, custom)
                self.assertIn(agent_files.CONFLICT, self.sync(harnesses=('codex',))[0])
                self.assertEqual(policy.read_text(), custom)

    def test_codex_sync__detects_unexpected_disabled_custom_policies(self) -> None:
        policy = self.root / '.agents/skills/ship-it/agents/openai.yaml'
        for custom in ('---\n  policy:\n    allow_implicit_invocation: false\n...\n',
                       '  policy:\n    allow_implicit_invocation: false\n',
                       '{"policy": {"allow_implicit_invocation": false}}',
                       'policy:\n  {allow_implicit_invocation: false}\n'):
            with self.subTest(custom=custom):
                write(policy, custom)
                self.assertTrue(any(agent_files.CONFLICT in change for change in self.sync(harnesses=('codex',))))
                self.assertEqual(policy.read_text(), custom)

    def test_codex_sync__invalid_metadata_cannot_hide_a_broken_policy(self) -> None:
        skill = self.root / '.agents/skills/ship-it'
        policy = skill / 'agents/openai.yaml'
        write(skill / 'SKILL.md', SKILL.replace('name:', 'disable-model-invocation: true\nname:'))
        for prefix in ('\t# note\n', '\t\n', 'interface:\n  display_name: "C:\\windows"\n',
                       'interface:\n  display_name: "Test \\u000z"\n', 'interface:\n  display_name: "bad\x00name"\n'):
            with self.subTest(prefix=prefix):
                custom = prefix + 'policy:\n  allow_implicit_invocation: false\n'
                write(policy, custom)
                self.assertTrue(any(agent_files.CONFLICT in change for change in self.sync(harnesses=('codex',))))
                self.assertEqual(policy.read_text(), custom)

    def test_codex_sync__leaves_custom_metadata_intact(self) -> None:
        skill = self.root / '.agents/skills/ship-it'
        policy = skill / 'agents/openai.yaml'
        write(skill / 'SKILL.md', SKILL.replace('name:', 'disable-model-invocation: true\nname:'))
        custom = 'interface:\n  display_name: "Ship"\n  short_description: "Help with allow_implicit_invocation"\n'
        write(policy, custom)
        self.assertIn(agent_files.CONFLICT, self.sync(harnesses=('codex',))[0])
        self.assertEqual(policy.read_text(), custom)
        example = 'interface:\n  short_description: "Example\npolicy:\n  allow_implicit_invocation: false # end"\n'
        for value in (example, example.replace(': "Example', ':\n    "Example'),
                      example.replace(': "Example', ': &value "Example'),
                      example.replace('interface:\n  ', 'interface: {').rstrip() + '}'):
            with self.subTest(value=value):
                write(policy, value)
                self.assertTrue(any(agent_files.CONFLICT in change for change in self.sync(harnesses=('codex',))))
                self.assertEqual(policy.read_text(), value)
        write(policy, custom + 'policy:\n  allow_implicit_invocation: false\n')
        self.assertEqual(self.sync(harnesses=('codex',)), [])

    def test_default_harnesses__adds_those_already_present(self) -> None:
        self.assertEqual(agent_files.default_harnesses(root=self.root), ['claude'])
        (self.root / '.codex').mkdir()
        self.assertEqual(agent_files.default_harnesses(root=self.root), ['claude', 'codex'])


class Ceilings(RepoCase):
    def ceilings(self) -> dict:
        return agent_files.load_baseline(root=self.root)['size_ceilings']

    def test_run_freeze__records_over_limit_files_and_never_raises(self) -> None:
        rel = '.agents/skills/ship-it/SKILL.md'
        write(self.root / rel, SKILL + 'line\n' * 600)
        self.assertEqual(len(agent_files.run_freeze(root=self.root)), 1)
        first = self.ceilings()[rel]
        write(self.root / rel, SKILL + 'line\n' * 700)
        self.assertEqual(agent_files.run_freeze(root=self.root), [])
        self.assertEqual(self.ceilings()[rel], first)
        self.assertEqual(len(agent_files.run_check(root=self.root)), 1)

    def test_run_tighten__lowers_then_removes(self) -> None:
        rel = '.agents/skills/ship-it/SKILL.md'
        write(self.root / rel, SKILL + 'line\n' * 600)
        agent_files.run_freeze(root=self.root)
        write(self.root / rel, SKILL + 'line\n' * 550)
        agent_files.run_tighten(root=self.root)
        self.assertEqual(self.ceilings()[rel], agent_files.line_count(SKILL + 'line\n' * 550))
        write(self.root / rel, SKILL)
        agent_files.run_tighten(root=self.root)
        self.assertEqual(self.ceilings(), {})


class Cli(RepoCase):
    def test_main__exit_codes(self) -> None:
        root = ['--root', str(self.root)]
        self.assertEqual(agent_files.main(['check', *root]), 0)
        self.assertEqual(agent_files.main(['sync', '--check', '--harness', 'claude', *root]), 1)
        self.assertEqual(agent_files.main(['sync', '--harness', 'claude', *root]), 0)
        self.assertEqual(agent_files.main(['sync', '--check', '--harness', 'claude', *root]), 0)
        (self.root / 'AGENTS.md').unlink()
        self.assertEqual(agent_files.main(['check', *root]), 1)


if __name__ == '__main__':
    unittest.main(verbosity=1, buffer=True)
