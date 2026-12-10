import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  mkdir,
  mkdtemp,
  readdir,
  realpath,
  rm,
  writeFile,
} from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { z } from "zod";

const initPromptSchema = z.object({
  data: z.object({
    action: z.literal("prompt"),
    anonymous: z.literal(true),
    dryRun: z.literal(true),
    prompt: z.string(),
  }),
  ok: z.literal(true),
});

// `inth init prompt --dry-run --json` previews the setup prompt with no
// saved session and no writes in the app directory.
const accountlessEnv = async (parent: string): Promise<NodeJS.ProcessEnv> => {
  const home = path.join(parent, "mobile-home");
  const configHome = path.join(home, "config");
  const stateHome = path.join(home, "state");
  await mkdir(configHome, { recursive: true });
  await mkdir(stateHome, { recursive: true });
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    APPDATA: configHome,
    HOME: home,
    INTH_TELEMETRY_DISABLED: "1",
    USERPROFILE: home,
    XDG_CONFIG_HOME: configHome,
    XDG_STATE_HOME: stateHome,
  };
  delete env.INTH_TOKEN;
  delete env.INTH_DEV_API_ORIGIN;
  delete env.INTH_DEV_DASHBOARD_ORIGIN;
  return env;
};

export const verifyMobile = async (binary: string): Promise<void> => {
  const parent = await realpath(
    await mkdtemp(path.join(os.tmpdir(), "inth-mobile-init-"))
  );
  try {
    const env = await accountlessEnv(parent);

    const runInit = (
      cwd: string,
      extra: string[] = [],
      envOverrides: NodeJS.ProcessEnv = {}
    ) =>
      spawnSync(binary, ["init", "prompt", "--dry-run", "--json", ...extra], {
        cwd,
        encoding: "utf-8",
        env: { ...env, ...envOverrides },
        timeout: 30_000,
      });

    // 1. Expo app (nested subdirectory)
    const expo = path.join(parent, "expo");
    await mkdir(path.join(expo, "app", "screens"), { recursive: true });
    await writeFile(
      path.join(expo, "package.json"),
      JSON.stringify({
        dependencies: { expo: "58.0.0", react: "19.3.0" },
        name: "demo-expo",
      })
    );
    const expoRes = runInit(path.join(expo, "app", "screens"));
    assert.equal(expoRes.status, 0, expoRes.stdout + expoRes.stderr);
    const expoData = initPromptSchema.parse(JSON.parse(expoRes.stdout)).data;
    assert.match(expoData.prompt, /"framework": "expo"/u);
    assert.match(expoData.prompt, /@inth\/react-native\/expo-plugin/u);
    assert.deepEqual(await readdir(expo), ["app", "package.json"]);

    // 2. NitroUI app
    const nitro = path.join(parent, "nitro");
    await mkdir(nitro, { recursive: true });
    await writeFile(
      path.join(nitro, "package.json"),
      JSON.stringify({
        dependencies: { "nitro-ui-renderer": "0.2.0", react: "19.3.0" },
        name: "demo-nitro",
      })
    );
    const nitroRes = runInit(nitro);
    assert.equal(nitroRes.status, 0, nitroRes.stdout + nitroRes.stderr);
    const nitroData = initPromptSchema.parse(JSON.parse(nitroRes.stdout)).data;
    assert.match(nitroData.prompt, /"framework": "nitro-ui"/u);
    assert.match(nitroData.prompt, /@inth\/nitro-ui/u);

    // 3. Native Swift app
    const swift = path.join(parent, "swift-app");
    await mkdir(path.join(swift, "Demo.xcodeproj"), { recursive: true });
    const swiftRes = runInit(swift);
    assert.equal(swiftRes.status, 0, swiftRes.stdout + swiftRes.stderr);
    const swiftData = initPromptSchema.parse(JSON.parse(swiftRes.stdout)).data;
    assert.match(swiftData.prompt, /"framework": "swift"/u);
    assert.match(swiftData.prompt, /InthAppleConfiguration/u);

    // 4. Native Android app
    const android = path.join(parent, "android-app");
    await mkdir(android, { recursive: true });
    await writeFile(path.join(android, "settings.gradle.kts"), "");
    const androidRes = runInit(android);
    assert.equal(androidRes.status, 0, androidRes.stdout + androidRes.stderr);
    const androidData = initPromptSchema.parse(
      JSON.parse(androidRes.stdout)
    ).data;
    assert.match(androidData.prompt, /"framework": "android"/u);
    assert.match(androidData.prompt, /com\.inth:inth-android/u);
    assert.deepEqual(await readdir(android), ["settings.gradle.kts"]);

    // 5. Monorepo / unknown root: prompt covers both web and mobile targets
    const unknown = path.join(parent, "monorepo-root");
    await mkdir(unknown, { recursive: true });
    await writeFile(
      path.join(unknown, "package.json"),
      JSON.stringify({ name: "my-monorepo", private: true })
    );
    const unknownRes = runInit(unknown);
    assert.equal(unknownRes.status, 0, unknownRes.stdout + unknownRes.stderr);
    const unknownData = initPromptSchema.parse(
      JSON.parse(unknownRes.stdout)
    ).data;
    assert.match(unknownData.prompt, /docs\/sdk\/<framework>\/quickstart\.md/u);
    assert.match(
      unknownData.prompt,
      /docs\/frameworks\/swift\/quickstart\.md/u
    );
    assert.match(
      unknownData.prompt,
      /docs\/frameworks\/android\/quickstart\.md/u
    );
    assert.deepEqual(await readdir(unknown), ["package.json"]);

    // 6. Headless Linux: unreachable session bus still falls back to anonymous dry-run
    const headlessRes = runInit(path.join(expo, "app", "screens"), [], {
      DBUS_SESSION_BUS_ADDRESS: `unix:path=${path.join(parent, "missing-bus")}`,
      XDG_RUNTIME_DIR: path.join(parent, "mobile-home"),
    });
    assert.equal(
      headlessRes.status,
      0,
      headlessRes.stdout + headlessRes.stderr
    );
    const headlessData = initPromptSchema.parse(
      JSON.parse(headlessRes.stdout)
    ).data;
    assert.match(headlessData.prompt, /"framework": "expo"/u);
  } finally {
    await rm(parent, { force: true, recursive: true });
  }
};
