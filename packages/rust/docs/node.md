---
description: Map @inth/node consent checks, identity tokens and device links to the Rust client.
---

# Compare the Node and Rust server SDKs

Use this reference to port the three stable server operations in `@inth/node` 1.0.11 to `inth` for Rust.

## Match the server calls

| Node | Rust | What you get |
| --- | --- | --- |
| `inth.consents.check({ externalId, property })` | `client.check_consent(&account, Scope::property(property)?).await?` | A [consent check](../README.md) for the original site or app. |
| `inth.consents.check({ externalId })` | `client.check_consent(&account, Scope::all_properties()).await?` | A check across every property in the project. |
| `inth.users.identify({ externalId, subjectId })` | `client.identify(&subject, Identity::new(&account)).await?` | A [direct link](identity.md#link-a-trusted-subject-from-your-server) with the canonical device UUID in `link.subject_id`. |
| `inth.users.createIdentityToken({ externalId })` | `client.create_identity_token(Identity::new(&account)).await?` | A [token for the device](identity.md#issue-a-token-for-the-device) and its expiry in `token.expires_at`. |

Construct `account` with `ExternalId::new(session_account_id)?` and `subject` with `SubjectId::new(trusted_subject_id)?`. For either identity call, pass `Identity::new(&account).with_provider("workos")?` to match `identityProvider: "workos"`.

## Read the current answer

| Node result | Rust result |
| --- | --- |
| `data.categories.analytics === true` | `consent.category(Category::Analytics) == Choice::Granted` |
| `data.categories.analytics === false` | `consent.category(Category::Analytics) == Choice::Denied` |
| `data.categories.analytics === undefined` | `consent.category(Category::Analytics) == Choice::Unspecified` |
| `data.categories.product_insights` | `consent.category(Category::Custom("product_insights"))` |
| `data.optOut` | `consent.opt_out` holds the effective project-wide opt-outs. |
| `data.sync` | `consent.sync` holds the cross-device snapshot. |
| `error` | `Err(error)` carries the [failure](errors.md) separately from any decision. |

Use `Category::Analytics`, `Category::Experience`, `Category::Functionality` or `Category::Marketing` for built-in categories. Inth resolves expiry and the latest answer across devices. A missing key means no current answer. A null category value fails the check.

A category grant alone doesn't establish permission for a specific vendor, a sale of data or an email subscription. Read the decision for the action you're taking.

## Adjust the client settings

| Setting | `@inth/node` 1.0.11 | Rust |
| --- | --- | --- |
| Credentials | `new Inth()` reads the environment and lets options override individual values. | `Client::from_env()` reads `INTH_PROJECT_URL` and `INTH_SECRET_KEY`. Use `Client::new` to pass both explicitly. |
| Timeout | 10 seconds per attempt by default. | 10 seconds for the whole call, including backoff and body reads. |
| Retries | Set `maxRetries` on the client or per call. | Use `Client::builder(url, key).max_retries(0).build()?` to let the queue own retries. The default is two retries. |
| Cancellation | Pass an `AbortSignal`. | Drop the pending future or wrap the call in `tokio::time::timeout`. The server may still complete a request it received. |
| HTTP tests | Supply a custom `fetch` when constructing the client. | Point the client at a [loopback server](../examples/offline/project.rs). |
| Error details | `error.details` can contain field and form errors. | Inspect `kind()`, `status()`, `api_code()`, `request_id()` and `retry_after()`. Rust omits raw response text and field errors. |

## Check what stays in Node

The Rust preview has no equivalent for `inth.experimental_documents` or `experimental_hashDocument`. Keep publishing, hashing, reading and accepting legal documents in Node if your service uses those experimental APIs.

The Rust crate runs on Tokio. Keep the web or mobile SDK on the device to collect choices and redeem identity tokens.
