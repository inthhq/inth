export interface GeneratedTurboTask {
  description?: string;
  dependsOn?: string[];
  inputs: string[];
  outputs: string[];
  tags: string[];
  env?: string[];
  passThroughEnv?: string[];
}

export interface ManagedRootTaskSpec {
  /** Root task key in turbo.json (e.g. `//#ci:cli-native`) */
  name: string;
  /** Script body written to root package.json `scripts[scriptName]` */
  script: string;
  /** Turbo task definition written to root turbo.json `tasks[name]` */
  turbo: GeneratedTurboTask;
}

const RUNNER_INPUTS = [
  "tools/ci/vercel-ci/**",
  "!tools/ci/vercel-ci/AGENTS.md",
  "!tools/ci/vercel-ci/ci.test.ts",
  "!tools/ci/vercel-ci/sync.ts",
] as const;

const VERCEL_CACHE_ENV = [
  "CI",
  "VERCEL_ARTIFACTS_OWNER",
  "VERCEL_ARTIFACTS_TOKEN",
] as const;

export const ALL_SDK_BUILD_DEPENDS = [
  "@inth/angular#build",
  "@inth/astro#build",
  "@inth/integrations#build",
  "@inth/nextjs#build",
  "@inth/node#build",
  "@inth/nuxt#build",
  "@inth/react#build",
  "@inth/sdk#build",
  "@inth/sdk-browser#build",
  "@inth/sdk-core#build",
  "@inth/sdk-dev-tools#build",
  "@inth/sdk-iab#build",
  "@inth/sdk-schema#build",
  "@inth/sdk-translations#build",
  "@inth/sdk-ui#build",
  "@inth/solid#build",
  "@inth/svelte#build",
  "@inth/tanstack-start#build",
  "@inth/vue#build",
] as const;

const STORYBOOK_BUILD_DEPENDS = [
  "@inth/storybook-angular#build",
  "@inth/storybook-astro#build",
  "@inth/storybook-react#build",
  "@inth/storybook-solid#build",
  "@inth/storybook-svelte#build",
  "@inth/storybook-vue#build",
] as const;

const PLAYWRIGHT_DEPS = "//#ci:playwright-deps";

const COMMON_BROWSER_SCRIPTS = [
  "internals/next-compat/shared/src/suite/static-server.ts",
  "scripts/ci-browser.ts",
  "scripts/browser-process.ts",
  "scripts/install-browsers.ts",
  "scripts/workspaces.ts",
  "tools/ci/plan.ts",
  "tools/ci/browser-groups.ts",
  ...RUNNER_INPUTS,
  "package.json",
  "pnpm-lock.yaml",
  "turbo.json",
  "!**/.turbo/**",
] as const;

const COMMON_SDK_TEST_SCRIPTS = [
  "internals/conformance/**",
  "internals/fixtures/platform-default-project/**",
  "internals/typescript-config/**",
  "internals/vitest-config/**",
  "scripts/install-browsers.ts",
  "scripts/browser-process.ts",
  "scripts/workspaces.ts",
  "tools/ci/plan.ts",
  "tools/ci/browser-groups.ts",
  ...RUNNER_INPUTS,
  "package.json",
  "pnpm-lock.yaml",
  "pnpm-workspace.yaml",
  "turbo.json",
  "!**/node_modules/**",
  "!**/.turbo/**",
  "!**/dist/**",
  "!**/dist-types/**",
  "!**/coverage/**",
] as const;

/**
 * Explicit mapping of every testable `packages/sdk/*` workspace to its
 * parallel Vercel CI test group (`ci:sdk-tests:*`). Enforced by `pnpm ci:check`
 * so adding a new SDK package can never be silently omitted from CI.
 */
export const SDK_TEST_GROUPS = {
  core: ["packages/sdk/core"],
  frameworks: [
    "packages/sdk/angular",
    "packages/sdk/astro",
    "packages/sdk/nuxt",
    "packages/sdk/solid",
    "packages/sdk/svelte",
    "packages/sdk/vue",
  ],
  packages: [
    "packages/sdk/browser",
    "packages/sdk/dev-tools",
    "packages/sdk/iab",
    "packages/sdk/integrations",
    "packages/sdk/node",
    "packages/sdk/schema",
    "packages/sdk/sdk",
    "packages/sdk/translations",
    "packages/sdk/ui",
  ],
  react: [
    "packages/sdk/nextjs",
    "packages/sdk/react",
    "packages/sdk/tanstack-start",
  ],
} as const;

export type SdkTestGroup = keyof typeof SDK_TEST_GROUPS;

const REACT_NATIVE_COMPAT_CELLS = [
  "expo-55",
  "rn-84",
  "expo-56",
  "expo-57",
  "rn-87",
  "expo-58",
] as const;

const runnerCmd = (args: string): string =>
  `node tools/ci/vercel-ci/run.ts ${args}`;

const buildNumberedShards = (
  count: number,
  build: (shard: number, total: number) => ManagedRootTaskSpec
): ManagedRootTaskSpec[] =>
  Array.from({ length: count }, (_, index) => build(index + 1, count));

const PARITY_INPUTS = [
  "apps/parity-runner/**",
  "apps/storybook-*/**",
  "apps/storybook-*.ts",
  "internals/conformance/**",
  ...COMMON_BROWSER_SCRIPTS,
  "!**/node_modules/**",
  "!**/storybook-static/**",
  "!**/playwright-report/**",
  "!**/test-results/**",
];

const EXAMPLES_INPUTS = [
  "internals/fixtures/**",
  ...COMMON_BROWSER_SCRIPTS,
  "!**/node_modules/**",
  "!**/dist/**",
  "!**/.next/**",
  "!**/.nuxt/**",
  "!**/.output/**",
  "!**/.svelte-kit/**",
  "!**/.astro/**",
  "!**/artifacts/**",
];

const STARTERS_INPUTS = [
  "examples/**",
  "!examples/native/**",
  "internals/fixtures/acceptance/**",
  "internals/svelte-compat/**",
  "!internals/svelte-compat/kit-3-5-tsrs/**",
  "internals/angular-compat/**",
  ...COMMON_BROWSER_SCRIPTS,
  "!**/node_modules/**",
  "!**/dist/**",
  "!**/.next/**",
  "!**/.nuxt/**",
  "!**/.output/**",
  "!**/.svelte-kit/**",
  "!**/.astro/**",
  "!**/artifacts/**",
];

const COMPAT_INPUTS = [
  "internals/next-compat/**",
  ...COMMON_BROWSER_SCRIPTS,
  "!**/node_modules/**",
  "!**/dist/**",
  "!**/.next/**",
];

/**
 * Single source of truth for every managed Vercel CI root task in `inth`.
 * Run `pnpm ci:sync` after editing to update root `package.json` and
 * `turbo.json`, and `pnpm ci:check` to verify zero drift and hash hygiene.
 */
export const ROOT_CI_MANIFEST: readonly ManagedRootTaskSpec[] = [
  {
    name: "//#ci:check",
    script: "node tools/ci/vercel-ci/sync.ts --check",
    turbo: {
      description:
        "Verifies root package.json/turbo.json match tools/ci/vercel-ci/ci.config.ts and enforces Turbo hash-hygiene and SDK/browser coverage invariants",
      inputs: [
        "tools/ci/vercel-ci/**",
        "!tools/ci/vercel-ci/AGENTS.md",
        "!tools/ci/vercel-ci/ci.test.ts",
        "tools/ci/browser-groups.ts",
        "tools/ci/plan.ts",
        "scripts/workspaces.ts",
        "scripts/package.json",
        "package.json",
        "pnpm-workspace.yaml",
        "turbo.json",
        "packages/*/package.json",
        "packages/sdk/*/package.json",
        "packages/cli/vendor/c15t-mobile/package.json",
        "apps/*/package.json",
        "benchmarks/package.json",
        "benchmarks/**/package.json",
        "examples/*/package.json",
        "internals/**/package.json",
        "npm/*/package.json",
        "!**/node_modules/**",
      ],
      outputs: [],
      tags: ["ci"],
    },
  },
  {
    name: "//#ci:sdk-scripts",
    script: runnerCmd("sdk-scripts"),
    turbo: {
      inputs: [
        "scripts/**",
        "packages/sdk/**",
        "packages/go/examples/**",
        "packages/react-native/**",
        "packages/nitro-ui/**",
        "packages/android/**",
        "packages/swift/**",
        "packages/native-protocol/**",
        "packages/policies/**",
        "packages/cli/vendor/c15t-mobile/**",
        "packages/cli/src/native/mobile/**",
        "apps/**",
        "benchmarks/**",
        "examples/**",
        "internals/**",
        ...RUNNER_INPUTS,
        ".github/workflows/android-emulator.yml",
        "package.json",
        "pnpm-lock.yaml",
        "pnpm-workspace.yaml",
        "turbo.json",
        "!**/node_modules/**",
        "!**/.turbo/**",
        "!**/dist/**",
        "!**/dist-types/**",
        "!**/.next/**",
        "!**/.nuxt/**",
        "!**/.output/**",
        "!**/storybook-static/**",
        "!**/coverage/**",
        "!**/build/**",
        "!**/.build/**",
      ],
      outputs: [],
      tags: ["ci", "ci:cpus:4", "ci:os:ubuntu"],
    },
  },
  {
    name: "//#ci:cli-native",
    script: runnerCmd("cli-native"),
    turbo: {
      inputs: [
        "packages/cli/**",
        "!packages/cli/vendor/c15t-mobile/**",
        "!packages/cli/artifacts/**",
        "!packages/cli/build/**",
        "!packages/cli/dist/**",
        "!packages/cli/dist-bin/**",
        "npm/**",
        "!npm/*/bin/**",
        "docs/**",
        "patches/**",
        ".node-version",
        "package.json",
        "pnpm-lock.yaml",
        "pnpm-workspace.yaml",
        ...RUNNER_INPUTS,
        "!**/node_modules/**",
        "!**/.turbo/**",
      ],
      outputs: [],
      passThroughEnv: ["CI"],
      tags: ["ci", "ci:cpus:16"],
    },
  },
  {
    name: PLAYWRIGHT_DEPS,
    script: runnerCmd("playwright-deps"),
    turbo: {
      // The frozen lockfile covers every workspace's Playwright resolution.
      inputs: [
        "scripts/ci-browser-deps.ts",
        "scripts/install-browsers.ts",
        "scripts/browser-process.ts",
        "scripts/workspaces.ts",
        "scripts/package.json",
        "package.json",
        "pnpm-lock.yaml",
        "pnpm-workspace.yaml",
        ...RUNNER_INPUTS,
        "!**/node_modules/**",
      ],
      outputs: [
        "build/ci-playwright-deps/*.deb",
        "build/ci-playwright-deps/sha256",
      ],
      tags: ["ci", "ci:cpus:1", "ci:os:ubuntu"],
    },
  },
  // Run @inth/sdk-core (269 pure jsdom/node test files, zero Chromium) on a
  // dedicated 8-CPU container with --maxWorkers=8 so the full aggregate 65%
  // coverage threshold is enforced once without per-shard threshold drift.
  {
    name: "//#ci:sdk-tests:core",
    script: runnerCmd("sdk-core-test"),
    turbo: {
      dependsOn: [
        "@inth/policies#build",
        "@inth/sdk-core#build",
        "@inth/sdk-schema#build",
        "@inth/sdk-translations#build",
      ],
      inputs: [
        "packages/sdk/core/**",
        "packages/sdk/sdk/package.json",
        "packages/policies/**",
        "packages/sdk/schema/**",
        "packages/sdk/translations/**",
        "packages/native-protocol/**",
        "packages/react-native/scripts/**",
        ...COMMON_SDK_TEST_SCRIPTS,
      ],
      outputs: [],
      passThroughEnv: [...VERCEL_CACHE_ENV],
      tags: ["ci", "ci:cpus:8"],
    },
  },
  {
    name: "//#ci:sdk-tests:react",
    script: runnerCmd("sdk-tests react"),
    turbo: {
      dependsOn: [
        PLAYWRIGHT_DEPS,
        "@inth/integrations#build",
        "@inth/nextjs#build",
        "@inth/policies#build",
        "@inth/react#build",
        "@inth/sdk#build",
        "@inth/sdk-browser#build",
        "@inth/sdk-core#build",
        "@inth/sdk-dev-tools#build",
        "@inth/sdk-iab#build",
        "@inth/sdk-schema#build",
        "@inth/sdk-translations#build",
        "@inth/sdk-ui#build",
        "@inth/tanstack-start#build",
      ],
      inputs: [
        "packages/sdk/react/**",
        "packages/sdk/nextjs/**",
        "packages/sdk/tanstack-start/**",
        "packages/sdk/core/**",
        "packages/sdk/ui/**",
        "packages/sdk/iab/**",
        "packages/sdk/schema/**",
        "packages/sdk/translations/**",
        "packages/sdk/integrations/**",
        "packages/sdk/browser/**",
        "packages/sdk/sdk/**",
        "packages/policies/**",
        "examples/nextjs/package.json",
        ...COMMON_SDK_TEST_SCRIPTS,
      ],
      outputs: [],
      passThroughEnv: [...VERCEL_CACHE_ENV],
      tags: ["ci", "ci:cpus:8", "ci:os:ubuntu"],
    },
  },
  {
    name: "//#ci:sdk-tests:frameworks",
    script: runnerCmd("sdk-tests frameworks"),
    turbo: {
      dependsOn: [
        PLAYWRIGHT_DEPS,
        "@inth/angular#build",
        "@inth/astro#build",
        "@inth/integrations#build",
        "@inth/nuxt#build",
        "@inth/policies#build",
        "@inth/react#build",
        "@inth/sdk#build",
        "@inth/sdk-browser#build",
        "@inth/sdk-core#build",
        "@inth/sdk-dev-tools#build",
        "@inth/sdk-iab#build",
        "@inth/sdk-schema#build",
        "@inth/sdk-translations#build",
        "@inth/sdk-ui#build",
        "@inth/solid#build",
        "@inth/svelte#build",
        "@inth/vue#build",
      ],
      inputs: [
        "packages/sdk/angular/**",
        "packages/sdk/astro/**",
        "packages/sdk/nuxt/**",
        "packages/sdk/solid/**",
        "packages/sdk/svelte/**",
        "packages/sdk/vue/**",
        "packages/sdk/core/**",
        "packages/sdk/ui/**",
        "packages/sdk/iab/**",
        "packages/sdk/schema/**",
        "packages/sdk/translations/**",
        "packages/sdk/integrations/**",
        "packages/sdk/browser/**",
        "packages/sdk/sdk/**",
        "packages/policies/**",
        "internals/doc-snippets/sveltekit/**",
        "!internals/doc-snippets/sveltekit/.svelte-kit/**",
        ...COMMON_SDK_TEST_SCRIPTS,
      ],
      outputs: [],
      passThroughEnv: [...VERCEL_CACHE_ENV],
      tags: ["ci", "ci:cpus:8", "ci:os:ubuntu"],
    },
  },
  {
    name: "//#ci:sdk-tests:packages",
    script: runnerCmd("sdk-tests packages"),
    turbo: {
      dependsOn: [
        PLAYWRIGHT_DEPS,
        "@inth/integrations#build",
        "@inth/node#build",
        "@inth/policies#build",
        "@inth/sdk#build",
        "@inth/sdk-browser#build",
        "@inth/sdk-core#build",
        "@inth/sdk-dev-tools#build",
        "@inth/sdk-iab#build",
        "@inth/sdk-schema#build",
        "@inth/sdk-translations#build",
        "@inth/sdk-ui#build",
      ],
      inputs: [
        "packages/sdk/browser/**",
        "packages/sdk/dev-tools/**",
        "packages/sdk/iab/**",
        "packages/sdk/integrations/**",
        "packages/server-protocol/cases.json",
        "packages/sdk/node/**",
        "packages/sdk/schema/**",
        "packages/sdk/sdk/**",
        "packages/sdk/translations/**",
        "packages/sdk/ui/**",
        "packages/sdk/core/**",
        "packages/policies/**",
        "packages/native-protocol/**",
        "packages/sdk/docs/customization/tokens.mdx",
        "packages/sdk/docs/shared/reference/remote-integrations.mdx",
        "internals/doc-snippets/javascript/**",
        ...COMMON_SDK_TEST_SCRIPTS,
      ],
      outputs: [],
      passThroughEnv: [...VERCEL_CACHE_ENV],
      tags: ["ci", "ci:cpus:8", "ci:os:ubuntu"],
    },
  },
  {
    name: "//#ci:sdk-workspace-tests",
    script: runnerCmd("sdk-workspace-tests"),
    turbo: {
      dependsOn: [
        PLAYWRIGHT_DEPS,
        ...ALL_SDK_BUILD_DEPENDS,
        "@inth/nitro-ui#build",
        "@inth/policies#build",
      ],
      inputs: [
        "packages/sdk/**",
        "packages/policies/**",
        "packages/nitro-ui/**",
        "apps/parity-runner/**",
        "apps/shadcn-registry/**",
        "!apps/shadcn-registry/test-results/**",
        "benchmarks/**",
        "!benchmarks/reports/**",
        "examples/showcase-analytics/**",
        "examples/showcase-experiment/**",
        "examples/showcase-iab/**",
        "examples/showcase-multilingual/**",
        "internals/consent-observers/**",
        "internals/next-compat/shared/**",
        "scripts/benchmark-plan.ts",
        ...COMMON_SDK_TEST_SCRIPTS,
        "!**/.next/**",
        "!**/.nuxt/**",
        "!**/.output/**",
        "!**/.svelte-kit/**",
        "!**/.astro/**",
        "!**/out/**",
        "!**/build/**",
      ],
      outputs: [],
      passThroughEnv: [...VERCEL_CACHE_ENV],
      tags: ["ci", "ci:cpus:8", "ci:os:ubuntu"],
    },
  },
  // Browser acceptance examples: 6 shards (3–4 targets each across 19 targets)
  ...buildNumberedShards(6, (shard, total) => ({
    name: `//#ci:browser:examples-${shard}`,
    script: runnerCmd(`browser examples ${shard}/${total}`),
    turbo: {
      dependsOn: [PLAYWRIGHT_DEPS, ...ALL_SDK_BUILD_DEPENDS],
      inputs: [...EXAMPLES_INPUTS],
      outputs: [],
      passThroughEnv: [...VERCEL_CACHE_ENV],
      tags: ["ci", "ci:cpus:4", "ci:os:ubuntu"],
    },
  })),
  // Browser starter smoke tests: 2 shards
  ...buildNumberedShards(2, (shard, total) => ({
    name: `//#ci:browser:starters-${shard}`,
    script: runnerCmd(`browser starters ${shard}/${total}`),
    turbo: {
      dependsOn: [PLAYWRIGHT_DEPS, ...ALL_SDK_BUILD_DEPENDS],
      inputs: [...STARTERS_INPUTS],
      outputs: [],
      passThroughEnv: [...VERCEL_CACHE_ENV],
      tags: ["ci", "ci:cpus:4", "ci:os:ubuntu"],
    },
  })),
  // Next.js compatibility cells: 2 shards (3 Next.js apps each)
  ...buildNumberedShards(2, (shard, total) => ({
    name: `//#ci:browser:compat-${shard}`,
    script: runnerCmd(`browser compat ${shard}/${total}`),
    turbo: {
      dependsOn: [PLAYWRIGHT_DEPS, ...ALL_SDK_BUILD_DEPENDS],
      inputs: [...COMPAT_INPUTS],
      outputs: [],
      passThroughEnv: [...VERCEL_CACHE_ENV],
      tags: ["ci", "ci:cpus:4", "ci:os:ubuntu"],
    },
  })),
  {
    name: "//#ci:browser:parity:rest",
    script: runnerCmd("browser parity rest"),
    turbo: {
      dependsOn: [PLAYWRIGHT_DEPS, ...STORYBOOK_BUILD_DEPENDS],
      inputs: [...PARITY_INPUTS],
      outputs: [],
      passThroughEnv: [...VERCEL_CACHE_ENV, "PARITY_WORKERS"],
      tags: ["ci", "ci:cpus:4", "ci:os:ubuntu"],
    },
  },
  ...buildNumberedShards(8, (shard, total) => ({
    name: `//#ci:browser:parity:stories-${shard}`,
    script: runnerCmd(`browser parity stories ${shard}/${total}`),
    turbo: {
      dependsOn: [PLAYWRIGHT_DEPS, ...STORYBOOK_BUILD_DEPENDS],
      inputs: [...PARITY_INPUTS],
      outputs: [],
      passThroughEnv: [...VERCEL_CACHE_ENV, "PARITY_WORKERS"],
      tags: ["ci", "ci:cpus:4", "ci:os:ubuntu"],
    },
  })),
  {
    name: "//#ci:browser:journeys",
    script: runnerCmd("browser journeys"),
    turbo: {
      dependsOn: [PLAYWRIGHT_DEPS, ...ALL_SDK_BUILD_DEPENDS],
      inputs: [
        "benchmarks/nextjs-browser-bench/**",
        "benchmarks/nuxt-browser-bench/**",
        "benchmarks/sveltekit-browser-bench/**",
        "internals/fixtures/acceptance/**",
        ...COMMON_BROWSER_SCRIPTS,
        "!**/node_modules/**",
        "!**/dist/**",
        "!**/.next/**",
        "!**/.nuxt/**",
        "!**/.output/**",
        "!**/.svelte-kit/**",
      ],
      outputs: [],
      passThroughEnv: [...VERCEL_CACHE_ENV],
      tags: ["ci", "ci:cpus:4", "ci:os:ubuntu"],
    },
  },
  {
    name: "//#ci:browser:styles",
    script: runnerCmd("browser styles"),
    turbo: {
      dependsOn: [
        PLAYWRIGHT_DEPS,
        "@inth/css-layer-preview#build",
        "@inth/tw3-css-test#build",
        "@inth/tw4-css-test#build",
        "@inth/no-tw-css-test#build",
        "@inth/tailwind-matrix-v3#build",
        "@inth/tailwind-matrix-v4#build",
      ],
      inputs: [
        "benchmarks/css-layer-preview/**",
        "benchmarks/tw3-test/**",
        "benchmarks/tw4-test/**",
        "benchmarks/no-tw-test/**",
        "benchmarks/tailwind-matrix/**",
        "scripts/verify-css-layer.mjs",
        "scripts/verify-tailwind-matrix.ts",
        ...COMMON_BROWSER_SCRIPTS,
        "!**/node_modules/**",
        "!**/dist/**",
        "!**/.next/**",
        "!**/.nuxt/**",
        "!**/.output/**",
        "!**/.svelte-kit/**",
        "!**/.astro/**",
        "!**/out/**",
        "!**/build/**",
      ],
      outputs: [],
      passThroughEnv: [...VERCEL_CACHE_ENV],
      tags: ["ci", "ci:cpus:4", "ci:os:ubuntu"],
    },
  },
  {
    name: "//#ci:react-native",
    script: runnerCmd("react-native"),
    turbo: {
      dependsOn: ["@inth/react-native#build"],
      inputs: [
        "packages/react-native/**",
        "benchmarks/mobile/**",
        "internals/doc-snippets/expo/**",
        "internals/fixtures/expo-dev/**",
        "internals/fixtures/platform-default-project/**",
        "internals/fixtures/react-native-bare/**",
        "packages/native-protocol/**",
        "packages/cli/vendor/c15t-mobile/src/mobile/gvl-fields.ts",
        "packages/swift/Sources/InthCore/**",
        "packages/swift/Sources/InthConsentUI/consent-theme.swift",
        "packages/android/inth-core/src/main/kotlin/com/inth/core/**",
        "packages/android/inth-android/src/main/kotlin/com/inth/android/InthAndroid.kt",
        "packages/android/inth-consent-ui/src/main/kotlin/com/inth/consentui/consent-theme.kt",
        "packages/sdk/core/src/session/__tests__/**",
        "packages/sdk/iab/src/__tests__/fixtures/**",
        "scripts/react-native-autolink.ts",
        ...RUNNER_INPUTS,
        "package.json",
        "pnpm-lock.yaml",
        "pnpm-workspace.yaml",
        "turbo.json",
        "!**/node_modules/**",
        "!**/.turbo/**",
        "!**/dist/**",
        "!**/dist-types/**",
        "!**/coverage/**",
      ],
      outputs: [],
      passThroughEnv: [...VERCEL_CACHE_ENV],
      tags: ["ci", "ci:cpus:4"],
    },
  },
  ...REACT_NATIVE_COMPAT_CELLS.map((cell) => ({
    name: `//#ci:react-native-compat:${cell}`,
    script: runnerCmd(`react-native-compat ${cell}`),
    turbo: {
      dependsOn: ["@inth/react-native#build"],
      inputs: [
        "packages/react-native/**",
        "scripts/mobile-compatibility.ts",
        "scripts/mobile-compatibility.json",
        ...RUNNER_INPUTS,
        "package.json",
        "pnpm-lock.yaml",
        "turbo.json",
        "!**/node_modules/**",
        "!**/.turbo/**",
        "!**/dist/**",
        "!**/dist-types/**",
        "!**/coverage/**",
      ],
      outputs: [],
      passThroughEnv: [...VERCEL_CACHE_ENV],
      tags: ["ci"],
    },
  })),
  {
    name: "//#ci:android",
    script: runnerCmd("android"),
    turbo: {
      inputs: [
        "packages/android/**",
        "packages/native-protocol/**",
        "packages/react-native/android/**",
        "packages/react-native/package.json",
        "packages/react-native/src/specs/**",
        "examples/native/**",
        "packages/policies/vectors/**",
        "packages/policies/src/gate.ts",
        "packages/policies/src/period.ts",
        "packages/policies/src/internal/calendar.ts",
        ...RUNNER_INPUTS,
        "!**/node_modules/**",
        "!**/.turbo/**",
        "!**/build/**",
      ],
      outputs: [],
      passThroughEnv: ["CI"],
      tags: ["ci", "ci:cpus:8", "ci:os:ubuntu"],
    },
  },
];
