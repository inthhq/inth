#!/usr/bin/env bash
# Run CookieBench's fixtures against the SDK packages in this checkout.
#
#   pnpm cookiebench matrix run --local --only nextjs --arms inth --out artifacts/sdk-change
#   pnpm cookiebench run --config <config> --scenario load
#
# CookieBench lives in its own repository. This uses the clone beside this
# checkout (../cookiebench), or COOKIEBENCH_DIR, and clones it if missing; it
# never pulls, so pull there for newer fixtures. It builds and packs this checkout's SDK packages into that clone, so its
# fixtures install them instead of the npm releases, then passes the
# arguments to the cookiebench CLI there. Run `pnpm sdk npm` in the clone to
# go back to the npm releases. COOKIEBENCH_NO_BUILD=1 packs the packages as
# they are built now.
set -euo pipefail

root=$(cd "$(dirname "$0")/.." && pwd)
bench=${COOKIEBENCH_DIR:-$(dirname "$root")/cookiebench}

if [ ! -e "$bench/.git" ]; then
  git clone https://github.com/inthhq/cookiebench.git "$bench"
fi

cd "$bench"
[ -d node_modules ] || pnpm install --frozen-lockfile
pnpm sdk pack "$root" ${COOKIEBENCH_NO_BUILD:+--no-build}
if [ "$#" -gt 0 ]; then
  pnpm cookiebench "$@"
fi
