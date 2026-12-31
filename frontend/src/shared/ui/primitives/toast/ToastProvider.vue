<script setup lang="ts">
import { ToastProvider } from 'reka-ui';
</script>

<template>
  <!-- Срок держит стор: под видимым тостом ждут другие, а Reka считает только показанный. -->
  <ToastProvider :duration="Infinity" swipe-direction="up" :swipe-threshold="30">
    <slot />
  </ToastProvider>
</template>
