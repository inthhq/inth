<script lang="ts">
  import { controlledScript } from "@cookiebench/fixture-support";
  import { pageHTML } from "@cookiebench/fixture-support/page";
  import { ConsentBanner, InthProvider, hosted } from "@inth/svelte";
  import type { Script } from "@inth/svelte";

  import Probe from "./probe.svelte";

  const count = Number(
    new URL(window.location.href).searchParams.get("scripts") ?? 2
  );
  const scripts: Script[] = Array.from({ length: count }, (_, index) => {
    const purpose = index % 2 === 0 ? "analytics" : "marketing";
    const workloadCategory = index % 2 === 0 ? "measurement" : "marketing";
    return {
      category: purpose,
      id: `script-${index}`,
      purpose,
      src: controlledScript(`script-${index}`, workloadCategory),
    };
  });
</script>

<InthProvider
  consentCategories={["necessary", "analytics", "marketing"]}
  mode={hosted()}
  {scripts}
>
  <div>{@html pageHTML}</div>
  <Probe />
  <ConsentBanner />
</InthProvider>
