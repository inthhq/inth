---
description: Check consent before a Rust worker sends an analytics event and skip queued events after withdrawal.
---

# Check consent in a Rust worker

Build a worker that sends an analytics event only if the user still allows it when the job runs.

## Set up with a coding agent

Give your agent this crate directory and the following prompt.

```text
1. Read AGENTS.md and SKILL.md in the inth crate this service uses.
   If it isn't installed, use the supplied crate directory as a path dependency.
2. Find the authenticated account ID, the job's original property and
   the analytics call. Stop and tell me if any of these are missing
   or the service doesn't use Tokio.
3. Reuse one client. Check consent immediately before sending. Send
   only for Choice::Granted. Keep errors separate from missing answers.
4. Test with local responses. Deliver one event, queue another, withdraw
   consent and confirm the second event never reaches the destination.
   Test a missing answer and a failed request too.
5. Report the files you changed, the checks you ran and the delivery
   counts. Don't print secrets, account IDs or identity tokens.
```

## Before you start

- Install Rust 1.89 or later with Cargo.
- Open the unpacked `inth` crate or `packages/rust` in a source checkout.

The offline example needs no Inth account, credentials or Node.js. To use your own service, you'll need Tokio and an Inth project.

## 1. Run the worker offline

Run these commands in the crate directory. Cargo downloads the dependencies once. The [example](examples/offline/main.rs) then starts a temporary HTTP server on your machine.

```sh
INTH_CRATE="$PWD"
cargo fetch --locked
cargo run --frozen --example offline
```

Look for these three lines.

```text
Granted. Sent the first event once.
Withdrawn before processing. Skipped the queued event.
No current answer, malformed reply or outage. Sent no further events.
```

The [worker](examples/offline/worker.rs) sends `view` for `account-7` on `shop.example.com`. While `checkout` waits in the queue, the [test server](examples/offline/project.rs) changes its answer to a refusal. The worker asks again and skips `checkout`.

## 2. Add Inth to your service

In your service's Cargo directory, use `cargo add inth` once the crate is published on crates.io. To test a local candidate, use the path you saved in step 1.

```sh
cargo add --path "$INTH_CRATE"
```

Set `INTH_PROJECT_URL` to the HTTPS project URL from your dashboard. Store `INTH_SECRET_KEY` in your server's secret store. Call `Client::from_env()?` once at startup and clone the client into workers to share its connection pool.

## 3. Check consent just before delivery

Queue the authenticated account ID and the original property with each job. At delivery, construct the account with `ExternalId::new(job.account_id)?`. Add this function to `src/worker.rs` and pass your analytics callback as `send`.

```rust
use inth::{Category, Choice, Client, Error, ExternalId, Scope};

pub async fn process(
    client: &Client,
    account: &ExternalId,
    property: &str,
    send: impl FnOnce(),
) -> Result<Choice, Error> {
    let scope = Scope::property(property)?;
    let consent = client.check_consent(account, scope).await?;
    let choice = consent.category(Category::Analytics);
    if choice == Choice::Granted {
        send();
    }
    Ok(choice)
}
```

Use a lowercase host or app ID such as `shop.example.com` or `com.example.shop`. Choose `Scope::all_properties()` only for a project-wide check. Account-wide opt-outs still apply to checks for a single property.

For a custom category, use its exact key, such as `Category::Custom("product_insights")`.

## 4. Verify the delivery count

Run these cases in order against a test destination. Start with an empty queue and count the events that reach it.

| Job | Answer at delivery | Result | Total delivered |
| --- | --- | --- | --- |
| Send `view` | Analytics allowed | `Ok(Choice::Granted)` | 1 |
| Queue `checkout`, then withdraw before delivery | Analytics refused | `Ok(Choice::Denied)` | 1 |
| Try an account without a current answer | Missing or expired | `Ok(Choice::Unspecified)` | 1 |
| Simulate an outage | Request failed | `Err(error)` | 1 |

## Next steps

- [Link a device at sign-in](docs/identity.md) so a withdrawal on another device reaches the worker.
- [Handle a failed call](docs/errors.md) and decide when to retry a job.
- [Compare the Node and Rust SDKs](docs/node.md) before moving an existing integration.
- [Find the installed guide](AGENTS.md) and build the matching API reference.
