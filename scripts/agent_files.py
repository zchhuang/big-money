#!/usr/bin/env python3
"""Checks and syncs a repository's agent instruction files. Standard library only.

Source of truth (harness-neutral):
  AGENTS.md                      orientation, commands, definition of done
  .agents/guidelines/*.md        declarative rules, scoped by `paths:` globs
  .agents/skills/<name>/SKILL.md procedures
  **/CONTEXT.md                  per-module design notes

Commands:
  check     Validate the files above. Exit 1 on any error.
  sync      Generate skill links, Codex invocation policies and path-scoped rules.
            With --check, change nothing and exit 1 if anything is out of date.
  freeze    Record the current size of every over-limit file as its ceiling. For adoption:
            existing files are grandfathered, and a ceiling can never be raised afterwards.
  tighten   Lower ceilings that files have shrunk below; drop ceilings no longer needed.

Why sizes are limited: every line in these files is read on every relevant task. A file that
only grows stops being read carefully, by people and by models.
"""

from __future__ import annotations

import argparse
import json
import os
import re
import subprocess
import sys
from pathlib import Path
from textwrap import dedent

SKILLS_DIR = '.agents/skills'
GUIDELINES_DIR = '.agents/guidelines'
BASELINE = '.agents/check-baseline.json'
GENERATED_MARK = '<!-- Generated from '
CONFLICT = 'exists and was not created by this tool; left as it is'

SKILL_LINES = 500
DESCRIPTION_CHARS = 1024
GUIDELINE_LINES = 300
AGENTS_LINES = 200
CONTEXT_LINES = 100

SKIP_DIRS = {'.git', 'node_modules', '.venv', 'venv', 'dist', 'build', '.next', '__pycache__', 'target', 'vendor'}
REQUIRED_AGENTS_HEADINGS = ('Commands', 'Definition of done')
PATH_TOKEN = re.compile(r'[\w.@-]+(?:/[\w.@-]+)+/?')
FILE_LIKE = re.compile(r'(?:/|\.[A-Za-z0-9]{1,5})$')


# ---------------------------------------------------------------------------- parsing


def unquote(value: str) -> str:
    value = value.strip()
    if len(value) >= 2 and value[0] == value[-1] and value[0] in '\'"':
        return value[1:-1]
    return value


def parse_frontmatter(text: str) -> tuple[dict[str, str | list[str]], str]:
    """Parses the YAML subset these files use: scalars, block scalars and flat lists."""
    if not text.startswith('---\n'):
        return {}, text
    end = text.find('\n---', 3)
    if end == -1:
        return {}, text
    block, body = text[4:end], text[end + 4:].lstrip('\n')
    data: dict[str, str | list[str]] = {}
    key = ''
    for line in block.split('\n'):
        if line.strip() == '' or line.lstrip().startswith('#'):
            continue
        match = re.match(r'^([A-Za-z_][\w-]*):\s*(.*)$', line)
        if match is not None:
            key, value = match.group(1), match.group(2).strip()
            if value in ('', '|', '>', '|-', '>-', '|+', '>+'):
                data[key] = []
            elif value.startswith('[') and value.endswith(']'):
                data[key] = [unquote(item) for item in value[1:-1].split(',') if item.strip()]
            else:
                data[key] = unquote(value)
            continue
        if key == '':
            continue
        stripped = line.strip()
        current = data[key]
        if isinstance(current, list) and stripped.startswith('- '):
            current.append(unquote(stripped[2:]))
        elif isinstance(current, list) and not current:
            data[key] = stripped
        elif isinstance(current, str):
            data[key] = f'{current} {stripped}'
    return data, body


def as_text(value: str | list[str] | None) -> str:
    if value is None:
        return ''
    return ' '.join(value) if isinstance(value, list) else value


def as_list(value: str | list[str] | None) -> list[str]:
    if value is None or value == '':
        return []
    return value if isinstance(value, list) else [value]


def strip_fences(text: str) -> str:
    return re.sub(r'^(```|~~~).*?^\1[^\n]*$', '', text, flags=re.S | re.M)


def line_count(text: str) -> int:
    return len(text.splitlines())


# ---------------------------------------------------------------------------- repository


def find_root(start: Path) -> Path:
    try:
        result = subprocess.run(
            ['git', 'rev-parse', '--show-toplevel'], cwd=start, capture_output=True, text=True, timeout=5, check=False,
        )
    except (OSError, subprocess.SubprocessError):
        return start
    return Path(result.stdout.strip()) if result.returncode == 0 and result.stdout.strip() else start


def walk(root: Path, name: str) -> list[Path]:
    found = []
    for folder, dirs, files in os.walk(root):
        dirs[:] = [d for d in dirs if d not in SKIP_DIRS]
        if Path(folder) == root / '.claude' and 'worktrees' in dirs:
            dirs.remove('worktrees')
        if name in files:
            found.append(Path(folder) / name)
    return sorted(found)


def repo_paths(root: Path) -> dict[str, list[str]]:
    """Maps a last path segment to every file and directory in the repository that ends with it."""
    try:
        result = subprocess.run(
            ['git', 'ls-files', '--cached', '--others', '--exclude-standard'],
            cwd=root, capture_output=True, text=True, timeout=60, check=False,
        )
        files = result.stdout.splitlines() if result.returncode == 0 else []
    except (OSError, subprocess.SubprocessError):
        files = []
    if not files:
        for folder, dirs, names in os.walk(root):
            dirs[:] = [d for d in dirs if d not in SKIP_DIRS]
            files += [(Path(folder) / name).relative_to(root).as_posix() for name in names]
    paths = set(files)
    for file in files:
        parts = file.split('/')
        paths.update('/'.join(parts[:i]) for i in range(1, len(parts)))
    index: dict[str, list[str]] = {}
    for path in paths:
        index.setdefault(path.rsplit('/', 1)[-1], []).append(path)
    return index


def git_ignored(root: Path, paths: list[Path]) -> set[Path]:
    """Returns the paths git ignores. Outside a git repository, or on any git error, nothing is ignored."""
    if not paths:
        return set()
    try:
        result = subprocess.run(
            ['git', 'check-ignore', '--', *(path.relative_to(root).as_posix() for path in paths)],
            cwd=root, capture_output=True, text=True, timeout=10, check=False,
        )
    except (OSError, subprocess.SubprocessError):
        return set()
    if result.returncode != 0:
        return set()
    return {root / line for line in result.stdout.splitlines() if line}


def skill_folders(root: Path) -> list[Path]:
    """Skill folders the repository owns. A folder git ignores is a locally installed payload, and is left out."""
    base = root / SKILLS_DIR
    if not base.is_dir():
        return []
    folders = sorted(p for p in base.iterdir() if p.is_dir() and not p.name.startswith(('_', '.')))
    ignored = git_ignored(root=root, paths=folders)
    return [folder for folder in folders if folder not in ignored]


def guideline_files(root: Path) -> list[Path]:
    base = root / GUIDELINES_DIR
    if not base.is_dir():
        return []
    return sorted(p for p in base.glob('*.md') if p.name not in ('README.md', 'TEMPLATE.md'))


def load_baseline(root: Path) -> dict:
    path = root / BASELINE
    data = json.loads(path.read_text()) if path.is_file() else {}
    data.setdefault('size_ceilings', {})
    data.setdefault('stale_path_ignore', [])
    return data


def save_baseline(root: Path, baseline: dict) -> None:
    path = root / BASELINE
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(baseline, indent=2, sort_keys=True) + '\n')


def sized_files(root: Path) -> list[tuple[str, int, int]]:
    """Returns (repo-relative path, line count, limit) for every file that has a size limit."""
    out: list[tuple[str, int, int]] = []

    def add(path: Path, limit: int) -> None:
        out.append((path.relative_to(root).as_posix(), line_count(path.read_text()), limit))

    for folder in skill_folders(root=root):
        if (folder / 'SKILL.md').is_file():
            add(path=folder / 'SKILL.md', limit=SKILL_LINES)
    for path in guideline_files(root=root):
        add(path=path, limit=GUIDELINE_LINES)
    for path in walk(root=root, name='AGENTS.md'):
        add(path=path, limit=AGENTS_LINES)
    for path in walk(root=root, name='CONTEXT.md'):
        add(path=path, limit=CONTEXT_LINES)
    return out


# ---------------------------------------------------------------------------- check


def check_sizes(root: Path, baseline: dict) -> list[str]:
    errors = []
    ceilings = baseline['size_ceilings']
    for rel, lines, limit in sized_files(root=root):
        if lines <= limit:
            continue
        ceiling = ceilings.get(rel)
        if ceiling is None:
            errors.append(f'{rel}: {lines} lines, limit {limit}. Split it: move detail into references/ or a docs/ topic file.')
        elif lines > ceiling:
            errors.append(f'{rel}: {lines} lines, over its recorded ceiling of {ceiling}. Ceilings only go down.')
    return errors


def check_skills(root: Path) -> list[str]:
    errors = []
    for folder in skill_folders(root=root):
        skill = folder / 'SKILL.md'
        rel = folder.relative_to(root).as_posix()
        if not skill.is_file():
            errors.append(f'{rel}: no SKILL.md')
            continue
        rel = f'{rel}/SKILL.md'
        meta, body = parse_frontmatter(text=skill.read_text())
        if not re.fullmatch(r'[a-z0-9]+(?:-[a-z0-9]+)*', folder.name):
            errors.append(f'{rel}: folder name must be lowercase words joined by hyphens')
        if as_text(meta.get('name')) != folder.name:
            errors.append(f'{rel}: frontmatter `name` must equal the folder name `{folder.name}`')
        trigger_text = f"{as_text(meta.get('description'))} {as_text(meta.get('when_to_use'))}".strip()
        if as_text(meta.get('description')) == '':
            errors.append(f'{rel}: frontmatter `description` is missing')
        elif len(trigger_text) > DESCRIPTION_CHARS:
            errors.append(f'{rel}: description is {len(trigger_text)} characters, limit {DESCRIPTION_CHARS}')
        elif not re.search(r'\b(?:use|triggers?)\b', trigger_text, flags=re.I):
            errors.append(f'{rel}: description must say when to use the skill ("Use when ...", "Triggers - ...")')
        if body.strip() == '':
            errors.append(f'{rel}: body is empty')
        for target in re.findall(r'\]\(([^)#\s]+)(?:#[^)]*)?\)', strip_fences(text=body)):
            if '://' not in target and not target.startswith(('mailto:', '<')) and not (folder / target).exists():
                errors.append(f'{rel}: link target `{target}` does not exist')
        for extra in sorted(folder.rglob('*')):
            parts = extra.relative_to(folder).parts
            if extra.is_file() and parts[0] in ('references', 'scripts') and extra.relative_to(folder).as_posix() not in body:
                errors.append(f'{rel}: `{extra.relative_to(folder).as_posix()}` is never mentioned, so nothing will open it')
    return errors


def check_guidelines(root: Path) -> list[str]:
    errors = []
    for path in guideline_files(root=root):
        rel = path.relative_to(root).as_posix()
        meta, body = parse_frontmatter(text=path.read_text())
        always = as_text(meta.get('always')).lower() == 'true'
        if as_text(meta.get('description')) == '':
            errors.append(f'{rel}: frontmatter `description` is missing')
        if not always and not as_list(meta.get('paths')):
            errors.append(f'{rel}: needs `paths:` (a list of globs) or `always: true`')
        if as_text(meta.get('applies_to')) == '':
            errors.append(f'{rel}: needs `applies_to:` (when a person or agent should read this)')
        if body.strip() == '':
            errors.append(f'{rel}: body is empty')
    return errors


def check_agents_md(root: Path) -> list[str]:
    path = root / 'AGENTS.md'
    if not path.is_file():
        return ['AGENTS.md: missing. Skills read the project commands and the definition of done from it.']
    text = strip_fences(text=path.read_text())
    return [
        f'AGENTS.md: needs a "{heading}" heading. Skills read that section.'
        for heading in REQUIRED_AGENTS_HEADINGS
        if not re.search(rf'^#+\s+{re.escape(heading)}\b', text, flags=re.I | re.M)
    ]


def project_docs(root: Path) -> list[Path]:
    """Files whose backticked paths must exist. Skills are left out: they hold illustrative examples."""
    docs = walk(root=root, name='AGENTS.md') + walk(root=root, name='CONTEXT.md') + guideline_files(root=root)
    review = root / '.agents/review'
    if review.is_dir():
        docs += sorted(review.glob('*.md'))
    return docs


def check_stale_paths(root: Path, baseline: dict) -> list[str]:
    """Flags a backticked file or folder path that exists nowhere in the repository.

    Built to stay quiet unless it is sure. A token is checked only when it looks like a file
    (has an extension) or a folder (ends with a slash), and only when its first segment exists,
    which leaves out examples such as `a/b/c.py` and names such as a lint rule or a CI job. It
    counts as present when it resolves from the repository root or from the document's folder,
    or when any path in the repository ends with it, since module documents often write paths
    relative to a sub-folder.
    """
    errors = []
    ignore = set(baseline['stale_path_ignore'])
    index = repo_paths(root=root)
    for doc in project_docs(root=root):
        rel = doc.relative_to(root).as_posix()
        seen: set[str] = set()
        for raw in re.findall(r'`([^`\n]+)`', strip_fences(text=doc.read_text())):
            token = re.sub(r':\d+(?:-\d+)?$', '', raw.strip())
            if token in seen or token in ignore or PATH_TOKEN.fullmatch(token) is None or FILE_LIKE.search(token) is None:
                continue
            if any(set(segment) == {'.'} for segment in token.split('/')):
                continue
            seen.add(token)
            first = token.split('/')[0]
            bases = [base for base in (root, doc.parent) if (base / first).exists()]
            if not bases or any((base / token).exists() for base in bases):
                continue
            bare = token.rstrip('/')
            if any(path == bare or path.endswith(f'/{bare}') for path in index.get(bare.rsplit('/', 1)[-1], [])):
                continue
            errors.append(f'{rel}: names `{token}`, which does not exist')
    return errors


def run_check(root: Path) -> list[str]:
    baseline = load_baseline(root=root)
    return [
        *check_agents_md(root=root),
        *check_skills(root=root),
        *check_guidelines(root=root),
        *check_sizes(root=root, baseline=baseline),
        *check_stale_paths(root=root, baseline=baseline),
    ]


# ---------------------------------------------------------------------------- sync


def render_rule(root: Path, guideline: Path, harness: str) -> str:
    meta, body = parse_frontmatter(text=guideline.read_text())
    always = as_text(meta.get('always')).lower() == 'true'
    paths = as_list(meta.get('paths'))
    source = guideline.relative_to(root).as_posix()
    note = f'{GENERATED_MARK}{source}. Edit that file, then run `python3 scripts/agent_files.py sync`. -->'
    if harness == 'cursor':
        head = [f"description: {as_text(meta.get('description'))}"]
        if paths and not always:
            head += ['globs:', *(f'  - {glob}' for glob in paths)]
        head.append(f'alwaysApply: {str(always).lower()}')
    else:
        head = [] if always or not paths else ['paths:', *(f"  - '{glob}'" for glob in paths)]
    front = ['---', *head, '---', ''] if head else []
    return '\n'.join([*front, note, '', body.rstrip(), ''])


def default_harnesses(root: Path) -> list[str]:
    return ['claude', *(name for name in ('codex', 'cursor') if (root / f'.{name}').is_dir())]


def is_own_link(root: Path, link: Path) -> bool:
    """Reports whether `link` is a symlink this tool made: one that points into the skills folder."""
    if not link.is_symlink():
        return False
    return (link.parent / os.readlink(link)).resolve().parent == (root / SKILLS_DIR).resolve()


CODEX_EXPLICIT = (
    '# Generated by scripts/agent_files.py from SKILL.md.\n'
    'policy:\n  allow_implicit_invocation: false\n'
)


QUOTED_SCALAR = r"""(?:'(?:''|[^'])*'|"(?:\\["\\]|[^"\\])*")"""


def policy_lines(text: str) -> list[str] | None:
    """A quoted example spanning lines could look like a real policy. Fail closed."""
    if re.search(r'[\x00-\x08\x0b-\x1f\x7f-\x9f\u2028\u2029\ufffe\uffff]|^ *\t', text, re.MULTILINE):
        return None
    lines = []
    block_indent = None
    leading_spaces = 0
    for line in text.split('\n'):
        if not line.strip(' \t'):
            if block_indent == 0:
                leading_spaces = max(leading_spaces, len(line))
            continue
        if block_indent is not None:
            depth = len(line) - len(line.lstrip(' '))
            if block_indent == 0 and depth and depth < leading_spaces:
                return None
            if depth and depth >= block_indent:
                block_indent = block_indent or depth
                continue
            # A dedented comment also terminates the scalar.
            block_indent = None
        if line.lstrip(' ').startswith('#'):
            continue
        key, _, raw = line.partition(':')
        value = raw.strip(' \t')
        if value.startswith(("'", '"')):
            quoted = re.fullmatch(rf'({QUOTED_SCALAR})(?:[ \t]+#.*)?', value)
            if not quoted:
                return None
            line = key + ':' + raw[:len(raw) - len(raw.lstrip(' \t'))] + quoted[1]
        else:
            line = re.split(r'[ \t]+#', line, maxsplit=1)[0].rstrip(' \t')
        block = line.partition(':')[2].strip(' \t') in ('|', '>', '|-', '>-', '|+', '>+')
        leading_spaces = 0
        block_indent = 0 if block and not line.startswith(' ') else None
        lines.append(line)
    return lines


def policy_boolean(value: str) -> str | None:
    """A YAML mapping needs whitespace between the colon and the boolean."""
    match = re.fullmatch(r'[ \t]+(true|True|TRUE|false|False|FALSE)', value)
    return match[1].lower() if match else None


def policy_key(key: str) -> str | None:
    match = re.fullmatch(r"""(["']?)([A-Za-z_][A-Za-z0-9_-]*)\1""", key.strip(' '))
    return match[2] if match else None


def simple_value(raw: str) -> bool:
    """Accept plain or quoted scalars and flat lists of quoted paths."""
    value = raw.strip(' \t')
    if re.fullmatch(QUOTED_SCALAR, value):
        return True
    if value.startswith('['):
        return bool(re.fullmatch(rf'\[ *{QUOTED_SCALAR}(?: *, *{QUOTED_SCALAR})* *\]', value))
    return bool(re.match(r'[\w./]', value)) and not re.search(r':(?:[ \t]|$)', value)


def explicit_invocation(text: str) -> bool | None:
    """Accept only simple root keys. Unknown syntax must never retire a policy."""
    if not text.startswith('---\n'):
        return None
    end = re.search(r'^---[ \t]*$', text[4:], re.MULTILINE)
    if not end:
        return None
    lines = policy_lines(text[4:4 + end.start()])
    if not lines:
        return None
    explicit = False
    roots = set()
    child_shape = None
    for line in lines:
        if line.startswith(' '):
            # The supported nested forms are flat lists and flat mappings.
            depth = len(line) - len(line.lstrip(' '))
            is_list = line[depth:].startswith('- ')
            if child_shape is None or child_shape not in ((), (depth, is_list)):
                return None
            child_shape = (depth, is_list)
            if is_list:
                if not simple_value(line[depth + 2:]):
                    return None
            else:
                key, colon, value = line.partition(':')
                name = policy_key(key)
                if not colon or not name or name in children or not value.startswith((' ', '\t')) or not simple_value(value):
                    return None
                children.add(name)
            continue
        key, colon, value = line.partition(':')
        name = policy_key(key)
        if not colon or not name or name in roots or (value and not value.startswith((' ', '\t'))):
            return None
        roots.add(name)
        child_shape = None if value else ()
        children = set()
        if name != 'disable-model-invocation':
            if value.strip(' \t') not in ('', '|', '>', '|-', '>-', '|+', '>+') and not simple_value(value):
                return None
            continue
        flag = policy_boolean(value)
        if flag is None:
            return None
        explicit = flag == 'true'
    return explicit


def custom_policy_matches(text: str, explicit: bool) -> bool:
    """Accept two simple block mappings. Richer hand-authored YAML needs manual review."""
    lines = policy_lines(text)
    if not lines:
        return False
    if lines[0] == '---':
        lines = lines[1:]
    if lines and lines[-1] == '...':
        lines = lines[:-1]
    sections = {}
    section = None
    for line in dedent('\n'.join(lines)).split('\n'):
        if not line.startswith(' '):
            if line not in ('interface:', 'policy:') or line in sections:
                return False
            section = line
            sections[section] = set()
            indent = None
            continue
        key, colon, value = line.partition(':')
        name = policy_key(key)
        depth = len(key) - len(key.lstrip(' '))
        if not section or not colon or not name or name in sections[section]:
            return False
        if indent is not None and indent != depth:
            return False
        indent = depth
        sections[section].add(name)
        if section == 'policy:':
            expected = 'false' if explicit else 'true'
            if name != 'allow_implicit_invocation' or policy_boolean(value) != expected:
                return False
        elif not re.fullmatch(rf'[ \t]+(?:{QUOTED_SCALAR}|[\w./][\w ./_-]*)', value):
            return False
    return all(sections.values()) and ('policy:' in sections or not explicit)


def sync_codex_policies(root: Path, skills: list[Path], check: bool) -> list[str]:
    """Codex discovers .agents/skills directly but uses separate invocation metadata."""
    changes = []
    for folder in skills:
        skill = folder / 'SKILL.md'
        path = folder / 'agents/openai.yaml'
        rel = path.relative_to(root).as_posix()
        if any(item.is_symlink() for item in (folder, skill, path.parent, path)):
            changes.append(f'{rel}: {CONFLICT}. Check the invocation policy manually')
            continue
        if not skill.is_file():
            continue
        explicit = explicit_invocation(skill.read_text())
        if explicit is None:
            changes.append(f'{skill.relative_to(root)}: {CONFLICT}. Check frontmatter and disable-model-invocation')
            continue
        existing = path.read_text() if path.is_file() else None
        if existing not in (None, CODEX_EXPLICIT):
            if not custom_policy_matches(existing, explicit):
                changes.append(f'{rel}: {CONFLICT}. Align policy.allow_implicit_invocation with SKILL.md')
            continue
        if explicit == (existing is not None):
            continue
        changes.append(f'{rel}: {"require explicit invocation" if explicit else "remove generated policy"}')
        if not check:
            if explicit:
                path.parent.mkdir(exist_ok=True)
                path.write_text(CODEX_EXPLICIT)
            else:
                path.unlink()
    return changes


def run_sync(root: Path, harnesses: list[str], check: bool) -> list[str]:
    """Applies (or, with `check`, only lists) the changes that bring harness folders up to date.

    It only ever replaces what it created: a skill link, an exact generated policy, or a marked rule.
    Anything else with the same name is reported and left alone.
    """
    changes: list[str] = []
    if (root / '.agents').is_symlink() or (root / SKILLS_DIR).is_symlink():
        return [f'{SKILLS_DIR}: {CONFLICT}. Refusing to sync through a symlink']
    skills = skill_folders(root=root)
    for harness in harnesses:
        links_dir = root / f'.{harness}' / 'skills'
        if harness == 'codex':
            changes.extend(sync_codex_policies(root, skills, check))
            # Retire only exact same-name relative links from the old generator.
            if links_dir.parent.is_symlink() or links_dir.is_symlink():
                changes.append(f'.codex/skills: {CONFLICT}. Check legacy links manually')
            elif links_dir.is_dir():
                for link in sorted(links_dir.iterdir()):
                    target = os.path.relpath(root / SKILLS_DIR / link.name, links_dir)
                    if link.is_symlink() and os.readlink(link) == target:
                        changes.append(f'.codex/skills/{link.name}: remove legacy skill link')
                        if not check:
                            link.unlink()
            continue
        wanted = {folder.name: os.path.relpath(folder, links_dir) for folder in skills}
        for name, target in wanted.items():
            link = links_dir / name
            rel = link.relative_to(root).as_posix()
            if link.is_symlink() and os.readlink(link) == target:
                continue
            if (link.is_symlink() or link.exists()) and not is_own_link(root=root, link=link):
                changes.append(f'{rel}: {CONFLICT}. Rename it, or move that skill into {SKILLS_DIR}/')
                continue
            changes.append(f'{rel}: link to {SKILLS_DIR}/{name}')
            if not check:
                links_dir.mkdir(parents=True, exist_ok=True)
                if link.is_symlink():
                    link.unlink()
                link.symlink_to(target)
        if links_dir.is_dir():
            for link in sorted(links_dir.iterdir()):
                if link.name not in wanted and is_own_link(root=root, link=link):
                    changes.append(f'{link.relative_to(root).as_posix()}: remove link to a deleted skill')
                    if not check:
                        link.unlink()

        rules_dir = root / f'.{harness}' / 'rules'
        suffix = '.mdc' if harness == 'cursor' else '.md'
        wanted_rules = {f'{path.stem}{suffix}': render_rule(root=root, guideline=path, harness=harness) for path in guideline_files(root=root)}
        for name, content in wanted_rules.items():
            out = rules_dir / name
            existing = out.read_text() if out.is_file() else None
            if existing == content:
                continue
            if existing is not None and GENERATED_MARK not in existing:
                changes.append(f'{out.relative_to(root).as_posix()}: {CONFLICT}. Rename it or delete it, then sync again')
                continue
            changes.append(f'{out.relative_to(root).as_posix()}: render from {GUIDELINES_DIR}/{Path(name).stem}.md')
            if not check:
                rules_dir.mkdir(parents=True, exist_ok=True)
                out.write_text(content)
        if rules_dir.is_dir():
            for out in sorted(rules_dir.glob(f'*{suffix}')):
                if out.name not in wanted_rules and GENERATED_MARK in out.read_text():
                    changes.append(f'{out.relative_to(root).as_posix()}: remove rule whose guideline was deleted')
                    if not check:
                        out.unlink()
    return changes


# ---------------------------------------------------------------------------- ceilings


def run_freeze(root: Path) -> list[str]:
    baseline = load_baseline(root=root)
    ceilings = baseline['size_ceilings']
    added = []
    for rel, lines, limit in sized_files(root=root):
        if lines > limit and rel not in ceilings:
            ceilings[rel] = lines
            added.append(f'{rel}: ceiling {lines} (limit {limit})')
    if added:
        save_baseline(root=root, baseline=baseline)
    return added


def run_tighten(root: Path) -> list[str]:
    baseline = load_baseline(root=root)
    ceilings = baseline['size_ceilings']
    sizes = {rel: (lines, limit) for rel, lines, limit in sized_files(root=root)}
    changed = []
    for rel in sorted(ceilings):
        lines, limit = sizes.get(rel, (0, 0))
        if rel not in sizes or lines <= limit:
            del ceilings[rel]
            changed.append(f'{rel}: ceiling removed')
        elif lines < ceilings[rel]:
            changed.append(f'{rel}: ceiling {ceilings[rel]} -> {lines}')
            ceilings[rel] = lines
    if changed:
        save_baseline(root=root, baseline=baseline)
    return changed


# ---------------------------------------------------------------------------- cli


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.split('\n')[0])
    parser.add_argument('command', choices=['check', 'sync', 'freeze', 'tighten'])
    parser.add_argument('--root', type=Path, default=None, help='repository root (default: the git toplevel of the current directory)')
    parser.add_argument('--check', action='store_true', help='with sync: report what is out of date and change nothing')
    parser.add_argument('--harness', action='append', choices=['claude', 'codex', 'cursor'], help='with sync: repeatable; default is claude plus any of .codex/.cursor that exist')
    args = parser.parse_args(argv)
    root = (args.root or find_root(start=Path.cwd())).resolve()

    if args.command == 'check':
        errors = run_check(root=root)
        for error in errors:
            print(error)
        print(f'agent files: {len(errors)} problem(s)' if errors else 'agent files: ok')
        return 1 if errors else 0
    if args.command == 'sync':
        changes = run_sync(root=root, harnesses=args.harness or default_harnesses(root=root), check=args.check)
        for change in changes:
            print(change)
        if args.check and changes:
            print('agent files: out of date. Run `python3 scripts/agent_files.py sync`.')
            return 1
        blocked = [change for change in changes if CONFLICT in change]
        print(f'agent files: {len(changes)} change(s)' if changes else 'agent files: in sync')
        return 1 if blocked else 0
    lines = run_freeze(root=root) if args.command == 'freeze' else run_tighten(root=root)
    for line in lines:
        print(line)
    print(f'{args.command}: {len(lines)} ceiling(s) changed')
    return 0


if __name__ == '__main__':
    sys.exit(main())
