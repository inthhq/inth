<script setup lang="ts">
import { pageHTML } from "@cookiebench/fixture-support/page";
import { InthProvider } from "@inth/vue";

import Probe from "./probe.vue";
</script>

<template>
  <InthProvider>
    <div v-html="pageHTML" />
    <Probe />
  </InthProvider>
</template>
