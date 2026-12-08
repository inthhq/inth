<script setup lang="ts">
import {
  controlledScript,
  initializeBridge,
  installPageInteraction,
  updateBridge,
} from "@cookiebench/fixture-support";
import {
  useConsentActiveUI,
  useConsentKernelContext,
  useConsentSave,
  useScriptLoader,
} from "@inth/vue";
import type { Script } from "@inth/vue";
import { onMounted, ref, watch } from "vue";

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

const context = useConsentKernelContext();
const activeUI = useConsentActiveUI();
const saveConsents = useConsentSave();
const scripts = ref<Script[]>([]);

useScriptLoader(scripts);

watch(
  () => context.snapshot.value,
  (snapshot) => {
    updateBridge({
      effectivePermissions: pick(snapshot.effectivePermissions),
      explicitChoice: snapshot.explicitChoice && {
        categories: pick(snapshot.explicitChoice.categories),
      },
      resolution: snapshot.resolution,
    });
  },
  { immediate: true }
);

onMounted(() => {
  installPageInteraction();
  initializeBridge();
  const count = Number(new URL(location.href).searchParams.get("scripts") ?? 2);
  scripts.value = Array.from({ length: count }, (_, index) => {
    const purpose = index % 2 === 0 ? "analytics" : "marketing";
    const workloadCategory = index % 2 === 0 ? "measurement" : "marketing";
    return {
      category: purpose,
      id: `script-${index}`,
      purpose,
      src: controlledScript(`script-${index}`, workloadCategory),
    };
  });
});

function reopenPreferences() {
  activeUI.value = "dialog";
}

function withdrawConsent() {
  void saveConsents("none");
}
</script>

<template>
  <div>
    <button id="reopen-preferences" type="button" @click="reopenPreferences">
      Privacy preferences
    </button>
    <button id="withdraw-consent" type="button" @click="withdrawConsent">
      Withdraw optional consent
    </button>
  </div>
</template>
