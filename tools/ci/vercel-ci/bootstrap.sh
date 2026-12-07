#!/usr/bin/env bash
# Vercel CI's install command (vercel.json). Installs the workspace, then puts
# Bun, which many SDK scripts use as their runtime, in node_modules/.bin. pnpm
# puts that directory on PATH for every package script, and only files inside
# the repository reach the tasks.
set -euo pipefail
cd "$(dirname "$0")/../../.."

version=1.3.11
sha256=8611ba935af886f05a6f38740a15160326c15e5d5d07adef966130b4493607ed
tmp="$(mktemp -d)"
trap 'rm -rf "${tmp}"' EXIT

# Overlap downloading Bun with workspace installation, and trust the committed
# lockfile so Vercel CI skips re-verifying minimumReleaseAge on ~3,900 entries
# during every container bootstrap.
(
	curl -fsSL --retry 3 --retry-delay 5 -o "${tmp}/bun.zip" \
		"https://github.com/oven-sh/bun/releases/download/bun-v${version}/bun-linux-x64.zip"
	echo "${sha256}  ${tmp}/bun.zip" | sha256sum -c --quiet
	# Amazon Linux has no unzip.
	python3 -m zipfile -e "${tmp}/bun.zip" "${tmp}"
) &
pid_bun=$!

pnpm install --frozen-lockfile --trust-lockfile &
pid_pnpm=$!

status=0
wait "${pid_pnpm}" || status=1
wait "${pid_bun}" || status=1
[[ "${status}" -eq 0 ]] || exit "${status}"

install -m 0755 "${tmp}/bun-linux-x64/bun" node_modules/.bin/bun
# bunx is bun under another name; the docs generator spawns it.
ln -sf bun node_modules/.bin/bunx
node_modules/.bin/bun --version
