---
packages:
  "group:sdk": minor
---

### Add TrustedForm Certify for lead forms

Use `trustedForm()` from `@inth/integrations/trusted-form` or configure TrustedForm Certify in the Dashboard. Inth waits for permission and the target form before loading the recorder. Field masking is on by default. Custom submit handlers can check for the certificate with `getTrustedFormCertificate()` or wait for it with `onTrustedFormCertificate()`.
