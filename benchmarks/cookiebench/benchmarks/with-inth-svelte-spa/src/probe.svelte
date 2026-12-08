<script lang="ts">
  import {
    initializeBridge,
    installPageInteraction,
    updateBridge,
  } from "@cookiebench/fixture-support";
  import { getConsentStore, getSnapshot } from "@inth/svelte";
  import { onMount } from "svelte";

  const workloadMap: Record<string, string> = {
    analytics: "measurement",
    marketing: "marketing",
  };
  function pick<T>(record: Readonly<Record<string, T>>): Record<string, T> {
    const out: Record<string, T> = {};
    for (const [category, value] of Object.entries(record)) {
      const mapped = workloadMap[category];
      if (mapped) {
        out[mapped] = value;
      }
    }
    return out;
  }

  const consent = getConsentStore();
  const snapshot = $derived(getSnapshot());

  onMount(() => {
    installPageInteraction();
    initializeBridge();
  });

  $effect(() => {
    updateBridge({
      effectivePermissions: pick(snapshot.effectivePermissions),
      explicitChoice: snapshot.explicitChoice && {
        categories: pick(snapshot.explicitChoice.categories),
      },
      resolution: snapshot.resolution,
    });
  });
</script>

<div>
  <button
    id="reopen-preferences"
    type="button"
    onclick={() => consent.setActiveUI("dialog")}
  >
    Privacy preferences
  </button>
  <button
    id="withdraw-consent"
    type="button"
    onclick={() => {
      void consent.saveConsents("necessary");
    }}
  >
    Withdraw optional consent
  </button>
</div>
