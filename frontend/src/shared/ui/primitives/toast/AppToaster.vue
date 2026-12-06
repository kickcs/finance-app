<script setup lang="ts">
// Провайдер и тостер одним ленивым чанком: App.vue монтирует их после первого
// кадра, чтобы reka-тосты и карта иконок не ехали в стартовый бандл.
import ToastProvider from './ToastProvider.vue';
import Toaster from './Toaster.vue';
</script>

<template>
  <ToastProvider>
    <Toaster />
  </ToastProvider>
</template>
