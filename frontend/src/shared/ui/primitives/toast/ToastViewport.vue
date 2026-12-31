<script setup lang="ts">
import { ToastViewport } from 'reka-ui';
</script>

<template>
  <!-- `vt-toasts`: тост остаётся поверх страницы и во время перехода между страницами. -->
  <ToastViewport
    label="Уведомления ({hotkey})"
    class="vt-toasts pointer-events-none fixed inset-x-0 top-0 z-[100] flex flex-col items-center px-3 pt-[calc(var(--safe-area-inset-top)+8px)] outline-none"
  >
    <slot />
  </ToastViewport>
</template>
