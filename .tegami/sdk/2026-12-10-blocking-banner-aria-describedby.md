---
packages:
  "group:sdk": patch
---

### Read the body text of a blocking banner when it opens

When a consent banner blocks the page until a choice, screen readers now read its body text after its title. Before, they announced only the title, such as "Your privacy choices, dialog", and stopped.

The banner's dialog now points `aria-describedby` at its description. This applies to every web adapter (React, Vue, Svelte, Angular, Solid, Astro and the script-tag SDK) and to the first-paint banner that `@inth/vue/vite` and `@inth/svelte/vite` build into `index.html`. A banner that does not block the page is unchanged, and a blocking banner with no body text gets no description.
