---
packages:
  "@inth/react-native": patch
---

### Swift: the IAB TCF second layer, and a TC String for every decision

Under an IAB TCF policy, Customize on the stock SwiftUI screens showed the policy's category switches. It now shows the TCF second layer: the purposes under the vendor list's stacks, each with a consent switch and, where a partner claims legitimate interest, an objection switch; the special features to opt in to; the special purposes and features; and the partners, with a page per IAB partner, Google's ad tech providers and custom partners. The partner count on the first layer opens the partner list.

Accept all, Reject all and Save under that policy now write the TC String and the Google Additional Consent string and send them with the decision. Before, the stock screens recorded the decision without either string.
