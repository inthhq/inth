---
packages:
  "group:inth": patch
---

### Get setup instructions for a Go server

Run `inth init prompt --dry-run --json` in a Go module to get an offline setup prompt for the installed SDK. In a mixed workspace, pass `--framework go` to select the service. The prompt covers account linking and checks consent before a queued event leaves the worker.
