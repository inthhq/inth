---
packages:
  "group:sdk": minor
---

### Consent tools for AI agents over WebMCP, on by default

- In a browser with WebMCP (`document.modelContext`), an agent can read and answer the consent prompt with three tools: `consent_snapshot`, `consent_act` and `consent_query`. They are on by default on every provider (React, Next.js, TanStack Start, Vue, Nuxt, Svelte, Angular, Astro), on `inth.init()` and on the script tag.
- Turn them off with `webMCP: false`, or `data-webmcp="false"` on the script tag. That registers nothing and loads none of their code.
- They load ahead of the consent engine: stand-in tools register at once, and the engine stays deferred until their first call. A browser without WebMCP loads none of their code. The script tag loads `inth.agent.js` from beside itself, with the tag's nonce, only in a browser with WebMCP. Set `data-agent-src` to load it from elsewhere. A second `inth.agent.js` tag added by hand still works and registers nothing twice.
- An agent can refuse, withdraw, object and opt out, on opt-in banners and on opt-out rights such as "Do Not Sell or Share". Those choices are recorded as the agent's (actor `agent`, source `agent-tool`).
- An agent cannot switch anything on. The tools open the settings with the choice staged and return a question for the agent to ask the person (`askPerson`). The person's Save records the choice as prepared by the agent (`preparedBy: "agent"`).
- An agent never lifts an opt-out or a right Global Privacy Control holds.
