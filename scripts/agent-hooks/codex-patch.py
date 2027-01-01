"""Translate Codex apply_patch headers to the shared single-file hook contract."""

import json
import os
from pathlib import Path
import re
import subprocess
import sys

HOOKS = Path(__file__).resolve().parent
ROOT = HOOKS.parents[1]
HEADER = re.compile(r'^\*\*\* (Add File|Update File|Delete File|Move to): (.+)$', re.M)


def run_hook(script, path, content=''):
    payload = {'tool_input': {'file_path': str(path), 'content': content}}
    env = dict(os.environ, CLAUDE_PROJECT_DIR=str(ROOT))
    result = subprocess.run([HOOKS / script], input=json.dumps(payload), text=True, cwd=ROOT, env=env)
    return result.returncode


def patch_files(payload):
    patch = payload['tool_input']['command']
    headers = list(HEADER.finditer(patch))
    for index, header in enumerate(headers):
        action, name = header.groups()
        path = (Path(payload['cwd']) / name.strip()).resolve()
        end = headers[index + 1].start() if index + 1 < len(headers) else len(patch)
        yield action, path, patch[header.end():end].splitlines()


def check_new_files(files):
    # Follow each destination back to its original file and count the net
    # change in suppressions across all hunks, including repeated updates.
    marker = '@ts-strict-ignore'
    origins = {}
    source = None
    for action, path, lines in files:
        if action == 'Update File':
            source = path
        if not path.is_relative_to(ROOT):
            continue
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

    for path, (original, delta) in origins.items():
        if path == original or path.suffix not in ('.ts', '.tsx', '.mts', '.cts'):
            continue
        if original and original.is_relative_to(ROOT) and original.is_file():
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
