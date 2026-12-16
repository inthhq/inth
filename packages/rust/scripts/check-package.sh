#!/usr/bin/env bash
# Run from a checkout after cargo fetch --locked. Pass --allow-dirty to test local edits.
set -euo pipefail

cd "$(dirname "$0")/.."
work=$(mktemp -d "${TMPDIR:-/tmp}/inth-consumer.XXXXXXXX")
trap 'rm -rf "$work"' EXIT
export CARGO_TARGET_DIR="$work/target"
export CARGO_NET_OFFLINE=true
unset INTH_PROJECT_URL INTH_SECRET_KEY

cargo package --locked "$@"
cd "$work"
archives=(target/package/inth-*.crate)
tar -xzf "${archives[0]}"
package=$(basename "${archives[0]}" .crate)

# Use the shipped files, with no lookup in the source tree.
for file in AGENTS.md SKILL.md README.md llms.txt docs/identity.md docs/errors.md docs/node.md LICENSE NOTICE; do
    test -s "$package/$file" || { echo "Missing $file in $package" >&2; exit 1; }
done
cargo test --manifest-path "$package/Cargo.toml" --locked --doc
mkdir consumer
cp -R "$package/examples/offline" consumer/src
cat > consumer/Cargo.toml <<TOML
[package]
name = "inth-consumer"
version = "0.0.0"
edition = "2024"
publish = false

[dependencies]
inth = { path = "../$package" }
axum = { version = "0.8", default-features = false, features = ["http1", "json", "query", "tokio"] }
serde_json = "1"
tokio = { version = "1", features = ["macros", "net", "rt", "sync"] }
TOML
cd consumer
cargo run
cargo test --locked
cargo tree --locked -i inth
