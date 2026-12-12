---
packages:
  "group:inth": patch
---

### Set a project's Inth policy and legal links from the CLI

New `inth consent` commands edit Inth policies, which every new project uses: `policies-list`, `policy-document-get`, `preset-apply`, `policy-upsert`, `policy-remove`, `policies-batch`, `policy-document-update` and `policies-publish`. For example, `inth consent preset-apply --project <id> --preset europe_iab --yes` sets an IAB TCF policy. Writes publish at once unless you pass `--publish false`, and a change that loosens protections needs `--dry-run` first and then `--confirm-digest`.

`inth consent config-update` now sets the banner's legal links with `--privacy-policy-url`, `--cookie-policy-url`, `--terms-url` and `--notice-at-collection-url`. Setting a link requires a hosted API that accepts `legalLinks` for your project. An empty value clears a link. `inth consent config-get` shows them.

`consent policies-set` and `consent translations-set` are for legacy c15t projects. When the API refuses them because a project uses Inth policies, the CLI now prints the reason and the commands to use instead.
