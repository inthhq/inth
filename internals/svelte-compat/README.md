# Svelte compatibility checks

SvelteKit fixtures that pin the Svelte, SvelteKit, and TypeScript compiler edges `@inth/svelte` supports. `@inth/svelte` ships `.svelte` source, so the app's own Svelte compiler builds it, and a rune or syntax newer than the peer range fails at the user's build, not ours.

| Workspace | Svelte | SvelteKit | Compiler | What it checks |
| --- | --- | --- | --- | --- |
| `svelte-5-20` | 5.20.0 | 2.63.0 | TypeScript 6.0.3 | Oldest supported Svelte and SvelteKit floor (`$props.id()`, added in Svelte 5.20), built and smoke-tested in a browser |
| `kit-3-5-tsrs` | ^5.57.1 | 3.5.0 | `tsrs` (catalog) | Runs `examples/sveltekit` through `svelte-kit sync` with `typescript` blocked so Kit resolves only `tsrs`, then type-checks `+layout.server.ts`'s `loadConsent as load` against the generated `LayoutServerLoad` and `LayoutServerData` |

Each runnable app (`svelte-5-20`) is a starter smoke target in `internals/fixtures/acceptance/src/starter-targets.ts`, so CI builds it for production whenever `@inth/svelte` or its dependencies change, then checks the server-rendered banner, Accept across a reload, and the preference dialog:

```bash
STARTER_TARGET=svelte-5-20 bun run --cwd internals/fixtures/acceptance test:starters
```

Raising the `svelte` peer range in `packages/sdk/svelte/package.json` means raising the pin here, and the other way round. Adopting an API such as `createContext` (5.40) or its `has` accessor (5.57) moves the floor for every user, so weigh it against the share of installs still below it.
