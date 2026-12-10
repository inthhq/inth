---
packages:
  "group:sdk": patch
---

### Open optional categories after a notice banner with settings-layer objections

Under opt-out policies with a first-layer notice and objection switches in settings (such as Canada outside Quebec and Asia-Pacific notice & opt-out), optional categories stayed blocked with `objection-route-undelivered` even after the visitor saw or acknowledged the notice. Seeing or acknowledging a first-layer notice that provides a Customize link to those settings-layer objection switches now delivers their objection routes so optional categories run until the visitor objects.
