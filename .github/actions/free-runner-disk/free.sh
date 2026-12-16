#!/usr/bin/env bash
set -euo pipefail

# The SDK needs about 7 GiB during restore. After installation the AVD's
# userdata partition needs 7.4 GB. Check each separately and leave headroom
# for APKs and recordings. NDK builds still need all the space we can free.
tools=(
  /usr/share/dotnet
  /opt/ghc
  /usr/local/.ghcup
  /opt/hostedtoolcache/CodeQL
  /usr/local/share/boost
  /usr/share/swift
  /usr/local/share/powershell
  /usr/local/julia*
  /usr/local/share/chromium
)

check_emulator_space() {
  local available
  available="$(df -k --output=avail / | tail -n 1)"
  if (( available >= 10 * 1024 * 1024 )); then
    echo "Ready with $(( available / 1024 )) MiB free."
    exit 0
  fi
}

df -h /
if [[ "${1:-}" == emulator ]]; then
  check_emulator_space
  for tool in "${tools[@]}"; do
    sudo rm -rf "$tool"
    check_emulator_space
  done
else
  sudo rm -rf "${tools[@]}"
fi
if command -v docker > /dev/null; then
  docker image prune --all --force > /dev/null
fi
df -h /
