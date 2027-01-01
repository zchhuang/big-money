"""Translate Codex apply_patch headers to the shared single-file hook contract."""

import json
from pathlib import Path
import re
import subprocess
import sys

HOOKS = Path(__file__).resolve().parent
ROOT = HOOKS.parents[1]
HEADER = re.compile(r'^\*\*\* (Add File|Update File|Delete File|Move to): (.+)$', re.M)


def run_hook(script, path, content=''):
    payload = {'tool_input': {'file_path': str(path), 'content': content}}
    result = subprocess.run([HOOKS / script], input=json.dumps(payload), text=True, cwd=ROOT)
    return result.returncode


def main(payload):
    patch = payload['tool_input']['command']
    headers = list(HEADER.finditer(patch))
    before = payload['hook_event_name'] == 'PreToolUse'
    status = 0
    reindex = False
    for index, header in enumerate(headers):
        action, name = header.groups()
        path = (Path(payload['cwd']) / name.strip()).resolve()
        if not path.is_relative_to(ROOT):
            continue
        if before:
            if action in ('Add File', 'Move to') and path.suffix in ('.ts', '.tsx', '.mts', '.cts'):
                end = headers[index + 1].start() if index + 1 < len(headers) else len(patch)
                lines = patch[header.end():end].splitlines()
                added = '\n'.join(line[1:] for line in lines if line.startswith('+'))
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
