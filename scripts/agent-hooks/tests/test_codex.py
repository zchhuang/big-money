"""Exercise the project hook commands on Codex payloads in a scratch checkout."""

import json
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
        subprocess.run(['git', 'init', '-q'], cwd=self.root, check=True)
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
                                        capture_output=True, text=True)
                self.assertIn(result.returncode, (0, 2), result.stderr)
                if result.returncode == 2:
                    self.assertTrue(result.stderr)
                    return result
                results.append(result)
        self.assertTrue(results, f'no hook matched {event} {name}')
        return results[-1]

    def test_guard_checks_each_addition_without_blocking_existing_files(self):
        patch = '*** Begin Patch\n*** Update File: app.ts\n@@\n+// @ts-strict-ignore\n*** Add File: some file.tsx\n+// @ts-strict-ignore\n*** End Patch'
        self.assertEqual(self.invoke('PreToolUse', 'apply_patch', command=patch).returncode, 2)
        self.assertEqual(self.invoke('PreToolUse', 'apply_patch', command=patch.replace('tsx', 'md')).returncode, 0)

    def test_start_and_patch_follow_notes_moved_out_of_brain(self):
        note = self.root / 'brain/test.md'
        note.write_text('# Test')
        patch = f'*** Begin Patch\n*** Update File: app.ts\n@@\n+ok\n*** Add File: {note}\n+# Test\n*** End Patch'
        self.invoke('PostToolUse', 'apply_patch', command=patch)
        self.assertIn('[[test]]', self.invoke('SessionStart').stdout)
        note.rename(self.root / 'test.md')
        self.invoke('PostToolUse', 'apply_patch', command='*** Begin Patch\n*** Update File: brain/test.md\n*** Move to: test.md\n@@\n-foo\n+bar\n*** End Patch')
        self.assertNotIn('[[test]]', self.invoke('SessionStart').stdout)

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
        check('add_comment_to_issue', 2, comment='unmarked')
        check('add_review_to_pr', 2, review='🤖 Review', file_comments=[{'body': 'unmarked'}])
        check('add_review_to_pr', 0, review='🤖 Review', file_comments=[{'body': '🤖 OK'}])
        check('update_pull_request', 0, title='[AI] Rename')
        check('create_pull_request', 2, body='')


if __name__ == '__main__':
    unittest.main()
