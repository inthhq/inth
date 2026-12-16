---
description: Find the Rust guides and examples that match the version of inth in your Cargo project.
---

# Find the installed Inth Rust docs

Use the guides beside the `Cargo.toml` that your service resolves for `inth`.

From the service directory, run these commands. The metadata command uses `jq` to print each installed version and its manifest path.

```sh
cargo tree -i inth
cargo metadata --format-version 1 | jq -r '.packages[] | select(.name == "inth") | [.version, .manifest_path] | @tsv'
cargo doc -p inth --no-deps
```

- [Run the worker offline](README.md) to verify one delivery and a skipped job after withdrawal.
- [Integrate Inth with a coding agent](SKILL.md) using the service's existing Tokio runtime and queue.
- [Link a signed-in device](docs/identity.md) with a trusted subject ID or a fresh identity token.
- [Handle errors](docs/errors.md) to distinguish a refusal from an unavailable service.
- [Port a Node integration](docs/node.md) to explicit scopes and typed Rust decisions.
- [Inspect the worker](examples/offline/worker.rs) and [session response](examples/offline/session.rs) before adapting them.
- [List the Markdown guides](llms.txt) for this crate.

In a writable copy of the crate, run `cargo test --locked` for the examples and tests. To check the shared HTTP cases, set `INTH_SERVER_CASES` to the absolute path of `cases.json` or use the adjacent `../server-protocol/cases.json` in a source checkout.

```sh
cargo test --locked --test http shared_cases -- --ignored --nocapture
```
