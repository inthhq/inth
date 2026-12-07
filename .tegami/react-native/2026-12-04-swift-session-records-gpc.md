---
packages:
  "@inth/react-native": patch
---

### iOS: GPC records an opt-out on the policy session

On iOS, a policy session with GPC on never recorded the opt-out the policy binds GPC to. The Swift core now does what the web and Kotlin cores do:

- Once the session is ready and holds the server's state, it queues one `signal.applied` act per right that GPC is bound to, before any other act. A binding the session already holds is not queued again.
- Gates for the bound activities close as soon as GPC is observed, before that act is sent.
- Every act built while GPC is on carries `observedSignals: ['gpc']`.
- Switching GPC on with `setOverrides` queues the act at once.
