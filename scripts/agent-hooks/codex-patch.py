"""Translate Codex apply_patch headers to the shared single-file hook contract."""

import json
import os
from pathlib import Path
import re
import subprocess
import sys

HOOKS = Path(__file__).resolve().parent
ROOT = HOOKS.parents[1]
HEADER = re.compile(r'\*\*\* (Add File|Update File|Delete File|Move to): (.+)')


def run_hook(script, path, content=''):
    payload = {'tool_input': {'file_path': str(path), 'content': content}}
    env = dict(os.environ, CLAUDE_PROJECT_DIR=str(ROOT))
    result = subprocess.run([HOOKS / script], input=json.dumps(payload), text=True, cwd=ROOT, env=env)
    return result.returncode


def checkout_path(cwd, name):
    path = (Path(cwd) / name).resolve()
    if not path.is_relative_to(ROOT):
        # A case-insensitive volume can resolve multiple spellings of the root.
        prefix = Path(*path.parts[:len(ROOT.parts)])
        if prefix.is_dir() and prefix.samefile(ROOT):
            return ROOT / path.relative_to(prefix)
    return path


def patch_files(payload):
    action = None
    lines = []
    for line in payload['tool_input']['command'].split('\n'):
        # In an update hunk, leading spaces denote context, even for text
        # that looks like a patch header. Outer headers accept indentation.
        candidate = line.rstrip() if action in ('Update File', 'Move to') else line.strip()
        match = HEADER.fullmatch(candidate)
        if not match:
            lines.append(line)
            continue
        if action:
            yield action, path, lines
        action, name = match.groups()
        path = checkout_path(payload['cwd'], name)
        lines = []
    if action:
        yield action, path, lines


def check_new_files(files):
    # Operations are applied sequentially. A failed later update can leave
    # earlier writes on disk, so check each destination as it is produced.
    marker = '@ts-strict-ignore'
    origins = {}
    spellings = {}
    source = None
    for action, path, lines in files:
        if action == 'Update File':
            source = path
        if not path.is_relative_to(ROOT):
            continue
        if path.is_file():
            stat = path.stat()
            first = spellings.setdefault((stat.st_dev, stat.st_ino), path)
            if first != path:
                print('Use one spelling for each existing file in the patch.', file=sys.stderr)
                return 2
        if action == 'Delete File':
            origins.pop(path, None)
            continue
        if action == 'Add File':
            original, delta = None, 0
        elif action == 'Move to':
            original, delta = origins.pop(source, (source, 0))
        else:
            original, delta = origins.get(path, (path, 0))
        for line in lines:
            if line.startswith('+'):
                delta += line.count(marker)
            elif line.startswith('-'):
                delta -= line.count(marker)
        origins[path] = original, delta
        if path.suffix.lower() not in ('.ts', '.tsx', '.mts', '.cts'):
            continue
        if original:
            if not original.is_relative_to(ROOT) or not original.is_file():
                print('Cannot verify the TypeScript source. Use an exact path in this checkout or supply the new file contents.', file=sys.stderr)
                return 2
            if path == original:
                continue
            delta += original.read_bytes().count(marker.encode())
        if delta > 0 and run_hook('no-strict-ignore-new-file.sh', path, marker):
            return 2
    return 0


def main(payload):
    files = patch_files(payload)
    if payload['hook_event_name'] == 'PreToolUse':
        return check_new_files(files)
    status = 0
    reindex = False
    for action, path, _ in files:
        if not path.is_relative_to(ROOT):
            continue
        reindex |= path.is_relative_to(ROOT / 'brain')
        if action == 'Delete File' or not path.is_file():
            continue
        if run_hook('format-edited-file.sh', path):
            status = 2
        if path.suffix == '.tsx' and run_hook('prefer-one-component.sh', path):
            status = 2

    if reindex and run_hook('auto-index-brain.sh', ROOT / 'brain/index.md'):
        status = 2
    return status


if __name__ == '__main__':
    sys.exit(main(json.load(sys.stdin)))
