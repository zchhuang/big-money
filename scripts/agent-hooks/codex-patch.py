"""Translate Codex apply_patch headers to the shared single-file hook contract."""

import json
import os
from pathlib import Path
import re
import subprocess
import sys
import unicodedata

HOOKS = Path(__file__).resolve().parent
ROOT = HOOKS.parents[1]
HEADER = re.compile(r'\*\*\* (Add File|Update File|Delete File|Move to): (.+)')
MARKER = '@ts-strict-ignore'
DASHES = str.maketrans({dash: '-' for dash in '‐‑‒–—―−'})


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
            identity = stat.st_dev, stat.st_ino
        else:
            # New files have no inode yet. Require portable, unambiguous names.
            identity = unicodedata.normalize('NFD', str(path).casefold())
        if spellings.setdefault(identity, path) != path:
            print('Use one spelling for each file in the patch.', file=sys.stderr)
            return 2
        if action == 'Delete File':
            origins.pop(path, None)
            continue
        if action == 'Add File':
            original, added, removed, variants = None, 0, 0, 0
        elif action == 'Move to':
            original, added, removed, variants = origins.pop(source, (source, 0, 0, 0))
        else:
            original, added, removed, variants = origins.get(path, (path, 0, 0, 0))
        for line in lines:
            if line.startswith('+'):
                count = line.count(MARKER)
                added += count
                variants += line.translate(DASHES).count(MARKER) - count
            elif line.startswith('-'):
                removed += line.count(MARKER)
        origins[path] = original, added, removed, variants
        if path.suffix.lower() not in ('.ts', '.tsx', '.mts', '.cts'):
            continue
        if original:
            if not original.is_relative_to(ROOT) or not original.is_file():
                print('Cannot verify the TypeScript source. Use an exact path in this checkout or supply the new file contents.', file=sys.stderr)
                return 2
            if path == original:
                continue
            text = original.read_text(errors='replace')
            count = text.count(MARKER)
            added += count
            variants += text.translate(DASHES).count(MARKER) - count
        # apply_patch can match an ASCII deletion against a Unicode dash.
        # Only credit removals that must have consumed a literal marker.
        if added > max(0, removed - variants) and run_hook('no-strict-ignore-new-file.sh', path, MARKER):
            return 2
    return 0


def main(payload):
    files = patch_files(payload)
    if payload['hook_event_name'] == 'PreToolUse':
        return check_new_files(files)
    status = 0
    reindex = False
    brain = ROOT / 'brain'
    for action, path, _ in files:
        if not path.is_relative_to(ROOT):
            continue
        directory = path.relative_to(ROOT).parts[:1]
        first = ROOT.joinpath(*directory)
        reindex |= brain.is_dir() and first.is_dir() and first.samefile(brain)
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
