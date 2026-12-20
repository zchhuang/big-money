#!/bin/sh
# Agent hook (SessionStart). Prints the brain vault index so a new session knows
# which principles and lessons exist. Ported from poteto/brainmaxxing (MIT).

. "$(dirname "$0")/common.sh"
ROOT=$(resolve_repo_root)
INDEX="$ROOT/brain/index.md"
[ -f "$INDEX" ] || exit 0
echo "Brain vault index (brain/). Read the notes that bear on your task before acting:"
echo
cat "$INDEX"
