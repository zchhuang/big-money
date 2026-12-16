#!/bin/sh
# What launchd runs to keep the owner's server up. BIG_MONEY_HOME holds
# server.env, data/ and current (a link to the release in use).
set -eu
: "${BIG_MONEY_HOME:?}"
cd -P "$BIG_MONEY_HOME/current"

# A new Node version (a Homebrew upgrade) cannot load the old native modules.
if ! (cd packages/sync-server && node -e "new (require('better-sqlite3'))(':memory:').close(); require('bcrypt')") 2>/dev/null; then
  echo "Rebuilding native modules for Node $(node -v)"
  node .yarn/releases/yarn-*.cjs rebuild better-sqlite3 bcrypt
fi

# Keep the Mac awake while the server runs; caffeinate ends when it does.
if command -v caffeinate >/dev/null 2>&1; then
  caffeinate -is -w $$ &
fi
export NODE_ENV=production
exec node --env-file="$BIG_MONEY_HOME/server.env" packages/sync-server/build/app.js
