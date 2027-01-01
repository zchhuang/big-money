"""Exercise the project hook commands on Codex payloads in a scratch checkout."""

import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[3]
HOOKS = json.loads((ROOT / '.codex/hooks.json').read_text())['hooks']


class CodexHooks(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory(prefix='codex checkout ')
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name).resolve()
        self.env = os.environ.copy()
        for key in ('CLAUDE_PROJECT_DIR', 'GIT_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE'):
            self.env.pop(key, None)
        subprocess.run(['git', 'init', '-q'], cwd=self.root, check=True, env=self.env)
        shutil.copytree(ROOT / 'scripts/agent-hooks', self.root / 'scripts/agent-hooks')
        (self.root / 'brain').mkdir()
        (self.root / 'brain/index.md').write_text('# Brain\n')

    def invoke(self, event, name='', **args):
        payload = dict(hook_event_name=event, tool_name=name, tool_input=args, cwd=str(self.root))
        results = []
        for group in HOOKS.get(event, []):
            if not re.search(group.get('matcher', ''), name):
                continue
            for hook in group['hooks']:
                result = subprocess.run(['sh', '-c', hook['command']], cwd=self.root, input=json.dumps(payload),
                                        capture_output=True, text=True, env=self.env)
                self.assertIn(result.returncode, (0, 2), result.stderr)
                if result.returncode == 2:
                    self.assertTrue(result.stderr)
                    return result
                results.append(result)
        self.assertTrue(results, f'no hook matched {event} {name}')
        return results[-1]

    def test_guard_checks_each_addition_without_blocking_existing_files(self):
        (self.root / 'app.ts').touch()
        patch = '*** Begin Patch\n*** Update File: app.ts\n@@\n+// @ts-strict-ignore\n*** Add File: some file.tsx\n+// @ts-strict-ignore\n*** End Patch'
        self.assertEqual(self.invoke('PreToolUse', 'apply_patch', command=patch).returncode, 2)
        self.assertEqual(self.invoke('PreToolUse', 'apply_patch', command=patch.replace('tsx', 'md')).returncode, 0)

    def test_new_typescript_destination_checks_added_but_not_removed_suppressions(self):
        source = self.root / 'notes.md'
        source.write_text('old\n')
        patch = '*** Begin Patch\n*** Update File: notes.md\n*** Move to: test.ts\n@@\n-old\n+// @ts-strict-ignore\n*** End Patch'
        self.assertEqual(self.invoke('PreToolUse', 'apply_patch', command=patch).returncode, 2)
        source.write_text('// @ts-strict-ignore\n')
        clean = patch.replace('-old\n+// @ts-strict-ignore', '-// @ts-strict-ignore\n+export const value = 1')
        self.assertEqual(self.invoke('PreToolUse', 'apply_patch', command=clean).returncode, 0)

    def test_new_typescript_destination_cannot_keep_an_existing_suppression(self):
        (self.root / 'old.txt').write_text('// @ts-strict-ignore\nfirst\nsecond\n')
        for context in (' // @ts-strict-ignore\n first\n', ' first\n'):
            with self.subTest(context=context):
                patch = f'*** Begin Patch\n*** Update File: old.txt\n*** Move to: new.ts\n@@\n{context}-second\n+third\n*** End Patch'
                self.assertEqual(self.invoke('PreToolUse', 'apply_patch', command=patch).returncode, 2)

    def test_fuzzy_deletion_cannot_cancel_a_literal_marker(self):
        variant = '// @ts–strict–ignore'
        marker = '// @ts-strict-ignore'
        source = self.root / 'old.md'
        for prior, initial, ending in (
            ('', variant, f'+{marker}'),
            ('', f'{marker}\n{variant}', '+ok\n*** End of File'),
            (f'*** Add File: old.md\n+{variant}\n', None, f'+{marker}'),
        ):
            with self.subTest(initial=initial):
                if initial is None:
                    source.unlink()
                else:
                    source.write_text(initial + '\n')
                patch = (f'*** Begin Patch\n{prior}*** Update File: old.md\n*** Move to: new.ts\n'
                         f'@@\n-{marker}\n{ending}\n*** End Patch')
                self.assertEqual(self.invoke('PreToolUse', 'apply_patch', command=patch).returncode, 2)

    def test_guard_follows_new_files_through_the_entire_patch(self):
        patches = [
            '*** Add File: new.txt\n+ok\n*** Update File: NEW.txt\n@@\n ok\n+// @ts-strict-ignore\n*** Update File: new.txt\n*** Move to: new.ts\n@@\n-ok\n+updated',
            '*** Add File: new.txt\n+ok\n*** Add File: NEW.txt\n+ok\n+// @ts-strict-ignore\n*** Update File: new.txt\n*** Move to: new.ts\n@@\n-ok\n+updated',
            '*** Add File: new.ts\n+ok\n*** Update File: new.ts\n@@\n ok\n+// @ts-strict-ignore',
            '*** Add File: new.txt\n+// @ts-strict-ignore\n*** Update File: new.txt\n*** Move to: new.ts\n@@\n // @ts-strict-ignore\n+ok',
        ]
        for body in patches:
            with self.subTest(body=body):
                patch = f'*** Begin Patch\n{body}\n*** End Patch'
                self.assertEqual(self.invoke('PreToolUse', 'apply_patch', command=patch).returncode, 2)

    def test_indented_headers_and_leading_filename_spaces(self):
        (self.root / 'a.ts').touch()
        for header in ('  *** Add File: new.ts', '*** Add File:  a.ts', '*** Add File: ok.md\n+ok\n  *** Add File: new.ts'):
            with self.subTest(header=header):
                patch = f'*** Begin Patch\n{header}\n+// @ts-strict-ignore\n*** End Patch'
                self.assertEqual(self.invoke('PreToolUse', 'apply_patch', command=patch).returncode, 2)
        patch = '*** Begin Patch\n*** Update File: example.md\n@@\n *** Add File: new.ts\n+// @ts-strict-ignore\n*** End Patch'
        self.assertEqual(self.invoke('PreToolUse', 'apply_patch', command=patch).returncode, 0)

    def test_untracked_alias_cannot_be_grandfathered_as_an_existing_file(self):
        for body in (
            '*** Add File: new.ts\n+ok\n*** Update File: New.ts\n@@\n ok\n+// @ts-strict-ignore',
            '*** Add File: x.txt\n+// @ts-strict-ignore\n+ok\n*** Update File: X.txt\n*** Move to: final.ts\n@@\n-ok\n+updated',
        ):
            with self.subTest(body=body):
                patch = f'*** Begin Patch\n{body}\n*** End Patch'
                self.assertEqual(self.invoke('PreToolUse', 'apply_patch', command=patch).returncode, 2)

    def test_case_aliases_cannot_hide_suppressions_in_updates_or_moves(self):
        original = self.root / 'old.md'
        original.write_text('before\n')
        alias = self.root / 'OLD.md'
        if not alias.exists():
            os.link(original, alias)
        for body in (
            '*** Add File: new.ts\n+ok\n*** Update File: new.TS\n@@\n ok\n+// @ts-strict-ignore',
            '*** Add File: new.TsX\n+// @ts-strict-ignore',
            '*** Update File: old.md\n@@\n-before\n+// @ts-strict-ignore\n*** Update File: OLD.md\n*** Move to: new.ts\n@@\n // @ts-strict-ignore\n+ok',
        ):
            with self.subTest(body=body):
                patch = f'*** Begin Patch\n{body}\n*** End Patch'
                self.assertEqual(self.invoke('PreToolUse', 'apply_patch', command=patch).returncode, 2)

    def test_replacing_a_symlink_cannot_clear_its_target_before_a_move(self):
        original = self.root / 'old.md'
        original.write_text('// @ts-strict-ignore\nold\n')
        (self.root / 'link.md').symlink_to(original)
        patch = ('*** Begin Patch\n*** Delete File: link.md\n*** Add File: link.md\n+new documentation\n'
                 '*** Update File: old.md\n*** Move to: new.ts\n@@\n-old\n+export const value = 1\n*** End Patch')
        self.assertEqual(self.invoke('PreToolUse', 'apply_patch', command=patch).returncode, 2)
        single = '*** Begin Patch\n*** Delete File: link.md\n*** End Patch'
        self.assertEqual(self.invoke('PreToolUse', 'apply_patch', command=single).returncode, 0)

    def test_absolute_checkout_paths_follow_filesystem_identity(self):
        alias = self.root.with_name(self.root.name.swapcase())
        if not alias.exists():
            alias.symlink_to(self.root)
            self.addCleanup(alias.unlink)
        self.assertTrue(self.root.samefile(alias))
        patch = f'*** Begin Patch\n*** Add File: {alias}/new.ts\n+// @ts-strict-ignore\n*** End Patch'
        self.assertEqual(self.invoke('PreToolUse', 'apply_patch', command=patch).returncode, 2)

    def test_later_operations_cannot_cancel_a_violation_if_they_fail(self):
        patch = ('*** Begin Patch\n*** Add File: a.ts\n+// @ts-strict-ignore\n'
                 '*** Update File: a.ts\n@@\n-// @ts-strict-ignore\n-absent\n+ok\n*** End Patch')
        self.assertEqual(self.invoke('PreToolUse', 'apply_patch', command=patch).returncode, 2)

    def test_external_move_to_typescript_is_unverifiable(self):
        with tempfile.TemporaryDirectory() as other:
            source = Path(other) / 'old.txt'
            source.write_text('// @ts-strict-ignore\nold\n')
            patch = f'*** Begin Patch\n*** Update File: {source}\n*** Move to: new.ts\n@@\n-old\n+ok\n*** End Patch'
            self.assertEqual(self.invoke('PreToolUse', 'apply_patch', command=patch).returncode, 2)

    def test_strictness_applies_to_typescript_modules(self):
        for name in ('module.mts', 'module.cts', 'src/.ts', 'src/.tsx', 'src/.mts', 'src/.cts'):
            with self.subTest(name=name):
                patch = f'*** Begin Patch\n*** Add File: {name}\n+// @ts-strict-ignore\n*** End Patch'
                self.assertEqual(self.invoke('PreToolUse', 'apply_patch', command=patch).returncode, 2)

    def test_start_and_patch_follow_notes_moved_out_of_brain(self):
        note = self.root / 'brain/test.md'
        note.write_text('# Test')
        patch = f'*** Begin Patch\n*** Update File: app.ts\n@@\n+ok\n*** Add File: {note}\n+# Test\n*** End Patch'
        self.invoke('PostToolUse', 'apply_patch', command=patch)
        self.assertIn('[[test]]', self.invoke('SessionStart').stdout)
        note.rename(self.root / 'test.md')
        self.invoke('PostToolUse', 'apply_patch', command='*** Begin Patch\n*** Update File: brain/test.md\n*** Move to: test.md\n@@\n-foo\n+bar\n*** End Patch')
        self.assertNotIn('[[test]]', self.invoke('SessionStart').stdout)

    def test_vault_case_alias_reindexes_on_add_and_delete(self):
        alias = self.root / 'Brain'
        if not alias.exists():
            alias.symlink_to(self.root / 'brain')
        note = alias / 'test.md'
        note.write_text('Note')
        self.invoke('PostToolUse', 'apply_patch', command='*** Begin Patch\n*** Add File: Brain/test.md\n+Note\n*** End Patch')
        self.assertIn('[[test]]', self.invoke('SessionStart').stdout)
        note.unlink()
        self.invoke('PostToolUse', 'apply_patch', command='*** Begin Patch\n*** Delete File: Brain/test.md\n*** End Patch')
        self.assertNotIn('[[test]]', self.invoke('SessionStart').stdout)

    def test_codex_ignores_inherited_claude_checkout(self):
        with tempfile.TemporaryDirectory() as other:
            self.env['CLAUDE_PROJECT_DIR'] = other
            foreign = Path(other) / 'brain/index.md'
            foreign.parent.mkdir()
            foreign.write_text('Other project')
            (self.root / 'brain/new.md').write_text('Note')
            patch = '*** Begin Patch\n*** Add File: brain/new.md\n+Note\n*** End Patch'
            self.invoke('PostToolUse', 'apply_patch', command=patch)
            self.assertEqual(foreign.read_text(), 'Other project')
            self.assertIn('[[new]]', self.invoke('SessionStart').stdout)

    def test_normalized_patch_paths_match_the_file_that_is_actually_written(self):
        (self.root / 'other/target').mkdir(parents=True)
        (self.root / 'link').symlink_to('other/target')
        (self.root / 'other/new.ts').touch()
        binary = self.root / 'node_modules/.bin/oxfmt'
        binary.parent.mkdir(parents=True)
        binary.write_text('#!/bin/sh\nprintf "%s" "$2" > formatted\n')
        binary.chmod(0o755)
        for name in ('link/../new.ts', 'new.t\ts', 'new.t\rs', '\t/new.ts', '\r/new.ts', '\t/../new.ts'):
            with self.subTest(name=name):
                patch = f'*** Begin Patch\n*** Add File: {name}\n+// @ts-strict-ignore\n*** End Patch'
                self.assertEqual(self.invoke('PreToolUse', 'apply_patch', command=patch).returncode, 2)
                actual = self.root / 'new.ts'
                actual.touch()
                self.invoke('PostToolUse', 'apply_patch', command=patch)
                self.assertEqual((self.root / 'formatted').read_text(), str(actual))
                actual.unlink()
                (self.root / 'formatted').unlink()

    def test_header_trimming_keeps_filename_controls_used_by_the_patch_tool(self):
        (self.root / 'file.md').write_text('ok\n')
        for suffix in ('\x1c', '\x1d', '\x1e', '\x1f', '\u00a0', ' '):
            with self.subTest(suffix=suffix):
                (self.root / f'file.md{suffix}').write_text('// @ts-strict-ignore\nok\n')
                patch = (f'*** Begin Patch\n*** Update File: file.md{suffix}\n*** Move to: new.ts\n'
                         '@@\n-ok\n+export const value = 1\n*** End Patch')
                expected = 0 if suffix in ('\u00a0', ' ') else 2
                self.assertEqual(self.invoke('PreToolUse', 'apply_patch', command=patch).returncode, expected)

    def test_single_file_writes_and_edits_use_shared_guards(self):
        target = self.root / 'new.ts'
        self.assertEqual(self.invoke('PreToolUse', 'Write', file_path=str(target), content='// @ts-strict-ignore').returncode, 2)
        target = self.root / 'brain/new.md'
        target.touch()
        self.invoke('PostToolUse', 'Edit', file_path=str(target))
        self.assertIn('[[new]]', self.invoke('SessionStart').stdout)

    def test_formatter_sees_only_changed_files_inside_checkout(self):
        binary = self.root / 'node_modules/.bin/oxfmt'
        binary.parent.mkdir(parents=True)
        binary.write_text('#!/bin/sh\nprintf "%s\\n" "$2" >> formatted\n')
        binary.chmod(0o755)
        target = self.root / 'name with spaces.md'
        target.touch()
        with tempfile.TemporaryDirectory() as other:
            outside = Path(other) / 'external.md'
            outside.touch()
            (self.root / 'link.md').symlink_to(outside)
            patch = f'*** Begin Patch\n*** Update File: old.md\n*** Move to: {target.name}\n@@\n+ok\n*** Update File: link.md\n@@\n+ok\n*** End Patch'
            self.invoke('PostToolUse', 'apply_patch', command=patch)
            self.assertEqual((self.root / 'formatted').read_text().splitlines(), [str(target)])

    def test_existing_github_mcp_checks_titles_and_bodies(self):
        for field in ('title', 'body'):
            with self.subTest(field=field):
                result = self.invoke('PreToolUse', 'mcp__github__issue_write', method='update', **{field: 'unmarked'})
                self.assertEqual(result.returncode, 2)
        result = self.invoke('PreToolUse', 'mcp__github__issue_write', method='update', body='  🤖 OK')
        self.assertEqual(result.returncode, 0)

    def test_connector_issue_comments_reviews_and_pr_updates(self):
        def check(tool, expected, **args):
            self.assertEqual(self.invoke('PreToolUse', 'mcp__codex_apps__github_' + tool, **args).returncode, expected)
        check('create_issue', 2, title='🤖 Example')
        check('dismiss_pull_request_review', 2, message='unmarked')
        check('dismiss_pull_request_review', 0, message='🤖 Resolved')
        check('add_comment_to_issue', 2, comment='unmarked')
        check('add_review_to_pr', 2, review='🤖 Review', file_comments=[{'body': 'unmarked'}])
        check('add_review_to_pr', 0, review='🤖 Review', file_comments=[{'body': '🤖 OK'}])
        check('update_pull_request', 0, title='[AI] Rename')
        check('create_pull_request', 2, body='')


if __name__ == '__main__':
    unittest.main()
