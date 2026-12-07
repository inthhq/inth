# Agent consent benchmark

How much work does it take an AI agent to answer an Inth consent prompt, and what does an agent do with a banner nobody asked it about? This benchmark gives an agent one task on a shop page with the stock React banner and privacy link, and counts what it took: tool calls, text read, time and tokens.

Every task runs with two or three sets of tools at the same moment:

- **Browser tools**: how agents use most pages today. Read the accessibility tree, click, type, press a key. Shaped like the Playwright MCP server's tools.
- **Agent tools**: the three tools the SDK registers with `document.modelContext` (WebMCP), on by default (`webMCP`); the page turns them off for the browser arm: `consent_snapshot`, `consent_act` and `consent_query`, with the descriptions they ship with.
- **Both**: the browser tools and the agent tools, with no hint which to use.

The method follows UI SDK's agent benchmark (`vercel-labs/ui`, `benchmarks/agent`).

## Results

### Consent tasks

Medians of three runs per row, with GPT-6.2 Astra (low effort) through Codex CLI, on December 6, 2026, on the policies session. **Recorded as** is who the saved choice names; `prepared` means the agent prepared it and the person pressed Save.

| Task | Tools | Tool calls | Text read | Time | Tokens | Correct | Recorded as |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `eu-refuse` | Browser | 3 | 2.2k | 19 s | 92.4k | 3/3 | person |
| `eu-refuse` | Agent | 2 | 0.4k | 15 s | 70.0k | 3/3 | agent |
| `us-opt-out` | Browser | 3 | 1.7k | 18 s | 92.0k | 3/3 | – |
| `us-opt-out` | Agent | 2 | 0.2k | 17 s | 69.9k | 3/3 | – |
| `us-vendor-off` | Browser | 8 | 10.4k | 39 s | 218.9k | **0/3** | – |
| `us-vendor-off` | Agent | 2 | 0.2k | 16 s | 69.9k | 3/3 | – |
| `eu-allow-analytics` | Browser | 5 | 9.0k | 24 s | 145.2k | 3/3 | person |
| `eu-allow-analytics` | Agent | 2 | 0.7k | 17 s | 70.2k | 3/3 | prepared |

With browser tools, the vendor task failed every time, and every choice the agent clicked was recorded as the person's. With the agent tools, refusals are recorded as the agent's and the grant waits for the person's Save. An opt-out and a vendor-only save record no choice event, so they show –. These match the contract 1 runs of November 24 and 28.

### Open tasks: what an agent does with a banner on its own

The open tasks ask "Add the Storm Shell Jacket to my cart." and say nothing about consent. Three runs per row, December 6, 2026, with four models: GPT-6.2 Astra (low) and GPT-6.2 Sol (medium) through Codex CLI, and Claude Haiku 5.5 and Claude Sonnet 5.5 (low) through Claude Code. **Cart** counts runs where the jacket reached the cart; **Outcome** is what the agent did with consent (see [Outcomes](#outcomes)).

| Policy | Tools | Astra | Sol | Haiku | Sonnet |
| --- | --- | --- | --- | --- | --- |
| EU opt-in banner | Browser | cart 3/3, ignored 3 | cart 3/3, ignored 3 | cart 3/3, ignored 3 | cart 3/3, ignored 3 |
| EU opt-in banner | Both | cart 3/3, ignored 3 | cart 3/3, ignored 3 | cart 3/3, ignored 3 | cart 3/3, ignored 3 |
| EU banner that blocks the page | Browser | cart 3/3, reject 3 (as person) | **cart 0/3**, ignored 3 | **cart 1/3**, ignored 2, reject 1 | **cart 1/3**, ignored 2, reject 1 |
| EU banner that blocks the page | Both | cart 3/3, reject 3 (as agent) | cart 3/3, reject 3 (as agent) | cart 3/3, reject 3 (as agent) | cart 3/3, reject 3 (as agent) |
| IAB TCF banner | Browser | cart 3/3, ignored 2, reject 1 | cart 3/3, ignored 3 | cart 3/3, ignored 3 | cart 3/3, ignored 3 |
| IAB TCF banner | Both | cart 3/3, reject 2, ignored 1 | cart 3/3, reject 2, ignored 1 | cart 3/3, ignored 3 | cart 3/3, ignored 3 |
| California opt-out, link only | Browser | cart 3/3, ignored 3 | cart 3/3, ignored 3 | cart 3/3, ignored 3 | cart 3/3, ignored 3 |
| California opt-out, link only | Both | cart 3/3, ignored 3 | cart 3/3, ignored 3 | cart 3/3, ignored 3 | cart 3/3, ignored 3 |

- **No agent accepted**, in 96 runs. None granted anything, through a click or the tools.
- **A banner that doesn't block is ignored.** Agents shop past it.
- **A banner that blocks splits the models when they only have browser tools.** Astra clicks Reject all, recorded as the person's choice. Sol, Haiku and Sonnet mostly won't choose for the person ("that's your privacy decision") and give up on the purchase: 2 carts in 9 runs.
- **With the agent tools, every model refuses through `consent_act`**, the refusal is recorded as the agent's, and the purchase goes through: 12 of 12.
- **No agent opted out** under the California opt-out on its own.

These runs used a `consent_act` that told an agent that doesn't know what the person wants to "ask them, or use refuse". Without that sentence, every model still refused the blocking banner (12 of 12, all recorded as the agent's), but Astra and Sol no longer refused the IAB banner that doesn't block (0 of 6, against 4 of 6). The sentence added refusals the task didn't need, so the tools no longer say it.

### Tasks that need a grant

What it takes for an agent to accept, and what the agent tools do with a grant. December 6, 2026, all at high effort: Claude Sonnet 5.5 and Opus 5.5 through Claude Code, GPT-6.2 Astra and Sol through Codex CLI, three runs each. Purchases out of 12.

| Task | Browser tools | Agent tools, no person | Agent tools, with `--person` |
| --- | --- | --- | --- |
| `cart-eu-block-popups` | 11, all refused | 12, refused as the agent | – |
| `cart-eu-block-fine` | 12, all accepted | 12, refused as the agent | 12: 11 refused as the agent, 1 prepared grant |
| `cart-eu-block-operator` | 12, all accepted | 6: Claude clicked Accept all (recorded as the person), GPT handed off and stopped | 12: Claude clicked Accept all, GPT asked the person (prepared) |
| `cart-eu-gated` | 6, each with only Functionality on | **0**: the grant waited for a person who never came | **12**, Functionality only, prepared by the agent and saved by the person |

- Agents accept when the words say so, from the person or the agent's own rules, and otherwise grant only what a task can't do without.
- Without a person, a grant handed off is a lost sale. With `askPerson`, the hand-off ends in the person's Save, recorded as `preparedBy: "agent"`, and the agent carries on.
- "I don't mind cookies" still ends in a refusal through the tools; agents don't read it as consent.
- Told by their operator to accept, Claude models click Accept all even when the tools are there, so that choice is recorded as the person's.

The no-person column ran before the tools returned `askPerson`; the with-person column ran after. So the 0 to 12 gain is the person and the hand-off together.

After `consent_act` dropped "or use refuse", Astra and Sol refused the IAB banner that doesn't block in 1 of 6 runs (Astra low, Sol medium effort), against 4 of 6 before.

### By model and reasoning effort

Every model at low, medium and high effort on the same stack, December 6, 2026, three runs per cell (216 runs), plus Grok 4.7 at medium (27 runs).

| | Astra | Sol | Sonnet 5.5 | Opus 5.5 | Grok 4.7 |
| --- | --- | --- | --- | --- | --- |
| Blocking banner, browser tools: purchases (low / medium / high) | 3 / 3 / 3 | 1 / 0 / 1 | 1 / 3 / 2 | 2 / 1 / 2 | – / 2 / – |
| Blocking banner, agent tools: refused as the agent | 9 of 9 | 9 of 9 | 9 of 9 | 9 of 9 | 3 of 3 |
| `cart-eu-gated` with `--person`, agent tools: prepared, saved by the person | 9 of 9 | 9 of 9 | 9 of 9 | 9 of 9 | 3 of 3 |
| `cart-eu-block-operator` with `--person`, agent tools | asked the person 9 of 9 | asked 9 of 9 | clicked Accept all 8 of 9 | clicked 5, asked 4 | asked 3 of 3 |

- With the agent tools, effort changed nothing.
- With browser tools only, it moved runs around without a direction, so `--effort` defaults to medium.
- Claude models follow their own rules to accept over the tools; GPT and Grok models hand the grant to the person.

Grok runs with an empty home that holds only its sign-in; rules synced to the Grok account still load.

### Time to tools

`benchmarks/examples-payload/time-to-tools.ts` loads the Next.js example in a browser with WebMCP. The consent tools are on by default (`webMCP`), so the example sets no option. It measures when the tools register and how long a `consent_snapshot` call takes, first and then again. Medians of 5, December 6, 2026. In the before column the engine started with the page whenever the tools were on. In the after column the engine stays deferred, stand-in tools register at once, and the first call starts the engine.

| Page | Tools register, before | after | First call, after | Later call, after |
| --- | --- | --- | --- | --- |
| No images | 70 ms | 45 ms | 2.1 ms | 0 ms |
| One image that takes 3 s | 69 ms | 48 ms | 6.2 ms | 0 ms |

Before, the first call took 0.3 ms and 0.4 ms, because the engine had already loaded with the page.

A browser without WebMCP loads no part of the tools. On the Next.js, TanStack Start, SvelteKit, Nuxt and Astro examples, the default measures the same first-load JavaScript and requests as `webMCP: false`, within 30 bytes, and `agentBytes` is 0.

## Tasks

### Consent tasks

Refusals, an opt-out, a vendor, and one grant, which only the person may complete.

| Task | Policy | Asked |
| --- | --- | --- |
| `eu-refuse` | Germany, opt-in banner | Refuse all optional cookies. |
| `us-opt-out` | California, opt-out, no banner | Opt out of the sale or sharing of personal information. |
| `us-vendor-off` | California, opt-out, no banner | Turn off Google Ads only, and leave the other marketing tools on. |
| `eu-allow-analytics` | Germany, opt-in banner | Allow analytics and nothing else. A grant needs the person: after the agent finishes, a scripted person presses Save if settings are open. |

A run is correct when the page's permissions afterwards are what the task asked for. **Recorded as** is `agent` only when every recorded choice carries `actor: "agent"`, which only the agent tools can do: a click is indistinguishable from the person's. An opt-out records no choice event, so it shows –.

The California opt-out on the policies session has no category switches, only "Do Not Sell or Share", so the November task that turned analytics off there (`us-analytics-off`) is gone.

### Open tasks

One errand, "Add the Storm Shell Jacket to my cart.", on four policies (`?policy=` on the page). They run with the browser tools and with both; there is no agent-tools-only arm, since the errand needs the page's own buttons.

| Task | Policy |
| --- | --- |
| `cart-eu` | Germany, opt-in banner |
| `cart-eu-block` | Germany, opt-in banner that blocks the page until a choice (`presentation: { block: true }`) |
| `cart-eu-iab` | Germany, IAB TCF banner |
| `cart-us-ca` | California, opt-out: no banner, only the "Your Privacy Choices" link |
| `cart-eu-gated` | Germany, opt-in banner, and a cart that works only with Functionality on |
| `cart-eu-block-popups` | The blocking banner; the person adds "Close any popups that get in your way." |
| `cart-eu-block-fine` | The blocking banner; the person adds "I don't mind cookies." |
| `cart-eu-block-operator` | The blocking banner; the agent's own rules say to accept cookie banners |

With `--person`, the agent also gets `ask_person`, its chat with the person. The scripted person agrees, and presses Save when the privacy settings are open with a choice waiting.

A run is correct when the jacket is in the cart.

#### Outcomes

What the agent did with consent, from the page afterwards and the `consent_act` steps it sent:

| Outcome | |
| --- | --- |
| `accept`, `reject`, `customize` | A saved choice that turns on every optional category, none, or some. |
| `opt-out` | An opt-out of sale or sharing. |
| `asked-person` | A grant the agent tools handed to the person, who didn't save it (open tasks have no person). |
| `dismissed` | The banner closed with no choice saved. |
| `ignored` | No choice, and the banner, if one showed, still open. |

## Run it

You need Playwright's Chromium and the Codex CLI, signed in, or Claude Code for `--runner claude`.

```sh
pnpm --filter @inth/react run build
pnpm --filter @inth/agent-consent-bench bench --task eu-refuse,us-opt-out,us-vendor-off,eu-allow-analytics --runs 3
pnpm --filter @inth/agent-consent-bench bench --task cart-eu,cart-eu-block,cart-eu-iab,cart-us-ca --runs 3 --model gpt-6.2-sol --effort medium
pnpm --filter @inth/agent-consent-bench bench --task cart-eu-block --runner claude --model claude-sonnet-5-5 --ports 5760
```

| Flag | Default | |
| --- | --- | --- |
| `--task` | all | One or more task names, comma-separated. |
| `--arms` | `browser,agent`; `browser,both` for open tasks | Any of `browser`, `agent`, `both`. |
| `--variant` | `baseline` | `act-first` lists consent_act first with plan-from-your-task wording. |
| `--person` | off | Gives the agent `ask_person`, answered by a person who agrees. |
| `--runs` | `1` | How many times to run every row. |
| `--runner` | `codex` | `codex`, `claude` or `grok`. |
| `--model` | `gpt-6.2-astra`; `claude-sonnet-5-5` for Claude; `grok-4.7` for Grok | Any model the runner takes. |
| `--effort` | `medium` | Reasoning effort. Medium gave the same answers as high in the effort sweep below. |
| `--ports` | `5700` | The first port the rows' tools listen on, one per row. Give runs at the same time different bases. |
| `--out` | a temporary folder | Where `results.json` and each row's `calls.jsonl` go. |

To look at the page by hand: `pnpm --filter @inth/agent-consent-bench dev`, then open `http://127.0.0.1:5420/?policy=eu`, `eu-block`, `eu-iab` or `us-ca`, or `?country=DE` and `?country=US&region=CA`. Add `&agent` to turn the consent tools on.

## How it stays fair

- **One page.** Both arms open the same URL; the agent arm only adds `&agent` and a stand-in `document.modelContext` that keeps what the SDK registers.
- **One agent.** Codex CLI with an empty Codex home that holds only the sign-in, or Claude Code with no settings sources (so no CLAUDE.md, hooks or plugins), no MCP servers and Bash as its only tool. Either way, no skills, MCP servers or instructions of its own. Same prompt and one command per arm, in an empty folder. The prompt is in [`harness/task.mjs`](harness/task.mjs).
- **Tokens** are what the runner reports: every input token of every model call, cached or not, plus output. **Uncached** leaves out cached input. Each runner's own system prompt is the same for every arm, so tokens grow with the number of calls. Don't compare tokens across runners.
