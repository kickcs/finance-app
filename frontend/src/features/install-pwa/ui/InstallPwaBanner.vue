<script setup lang="ts">
import { UIcon } from '@/shared/ui/icon';
import { usePwaInstall } from '../model/usePwaInstall';

defineEmits<{
  install: [];
}>();

const { showBanner, dismissBanner } = usePwaInstall();
</script>

<template>
  <div
    v-if="showBanner"
    data-testid="install-pwa-banner"
    class="flex items-center h-11 pl-3 pr-1 rounded-xl border border-border-light dark:border-border-dark"
  >
    <button
      type="button"
      data-testid="install-pwa-card"
      class="flex-1 min-w-0 h-full flex items-center gap-2.5 text-left rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
      @click="$emit('install')"
    >
      <UIcon name="download" size="sm" class="shrink-0 text-primary" />
      <span
        class="flex-1 min-w-0 truncate text-body-sm text-text-primary-light dark:text-text-primary-dark"
      >
        {{ $t('features.installPwa.bannerTitle') }}
      </span>
      <span class="shrink-0 text-body-sm font-semibold text-primary">
        {{ $t('features.installPwa.installButton') }}
      </span>
    </button>
    <button
      type="button"
      data-testid="dismiss-btn"
      aria-label="Скрыть баннер установки"
      class="shrink-0 ml-1 p-2 rounded-lg text-text-tertiary-light dark:text-text-tertiary-dark hover:bg-surface-light dark:hover:bg-surface-dark transition-colors"
      @click="dismissBanner"
    >
      <UIcon name="close" size="xs" />
    </button>
  </div>
</template>
