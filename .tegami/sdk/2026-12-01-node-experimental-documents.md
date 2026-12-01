---
packages:
  npm:@inth/node:
    type: patch
---

### Mark the documents API experimental

`inth.documents` is now `inth.experimental_documents`, and `hashDocument` is now `experimental_hashDocument`. Both may change in any release until Inth Documents ships, when the `experimental_` prefix goes. `users` and `consents` are unchanged.
