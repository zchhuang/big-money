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


def main(payload):
    patch = payload['tool_input']['command']
    headers = list(HEADER.finditer(patch))
    before = payload['hook_event_name'] == 'PreToolUse'
    status = 0
    reindex = False
    source = None
    for index, header in enumerate(headers):
        action, name = header.groups()
        path = (Path(payload['cwd']) / name.strip()).resolve()
        if action == 'Update File':
            source = path if path.is_relative_to(ROOT) else None
        if not path.is_relative_to(ROOT):
            continue
        if before:
            if action in ('Add File', 'Move to') and path.suffix in ('.ts', '.tsx', '.mts', '.cts'):
                end = headers[index + 1].start() if index + 1 < len(headers) else len(patch)
                lines = patch[header.end():end].splitlines()
                added = '\n'.join(line[1:] for line in lines if line.startswith('+'))
                if action == 'Move to' and source and source.is_file():
                    # A move can retain a suppression outside every patch hunk.
                    marker = '@ts-strict-ignore'
                    removed = sum(line.count(marker) for line in lines if line.startswith('-'))
                    if source.read_bytes().count(marker.encode()) > removed:
                        added += marker
                if run_hook('no-strict-ignore-new-file.sh', path, added):
                    return 2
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
