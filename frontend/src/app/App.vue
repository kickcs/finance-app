<script lang="ts">
import { lazyComponent } from '@/shared/lib/lazyComponent';

// Lazy-loaded modals (rarely shown, loaded on demand)
const ChangelogModal = lazyComponent(() => import('@/features/changelog/ui/ChangelogModal.vue'));
const PremiumUpgradeModal = lazyComponent(
  () => import('@/features/upgrade-to-premium/ui/PremiumUpgradeModal.vue'),
);
// Баннер виден только в демо-режиме — с ним UButton и иконки
const DemoBanner = lazyComponent(() => import('@/features/demo-mode/ui/DemoBanner.vue'));
// Тосты монтируются после первого кадра: показанные раньше ждут в сторе useToast
const AppToaster = lazyComponent(() => import('@/shared/ui/primitives/toast/AppToaster.vue'));
</script>

<script setup lang="ts">
import { ref, computed, watch, onMounted, provide } from 'vue';
import { RouterView, useRouter } from 'vue-router';
import { useEventListener } from '@vueuse/core';
// Импорты по подпутям, а не из barrel'ов: barrel тянет за собой UI фичи
// (ThemeToggle, DemoSetupScreen) с UButton и картой иконок в стартовый бандл
import { useTheme } from '@/features/toggle-theme/model/useTheme';
import { initPrimaryColor } from '@/features/select-primary-color';
import { useLocale } from '@/shared/i18n/useLocale';
import type { AppLocale } from '@/shared/i18n';
import { initializeAuth, useAuth } from '@/shared/api/composables/useAuth';
import { useProfile } from '@/shared/api/composables/useProfile';
import { useRefreshOnResume } from '@/shared/api/composables/useRefreshOnResume';
import { useCategories } from '@/entities/category/api/useCategories';
import { useDemoMode } from '@/features/demo-mode/model/useDemoMode';
import { useChangelogSeen } from '@/features/changelog/model/useChangelogSeen';
import { NavigationProgress } from '@/shared/ui/navigation-progress';
import { usePwaUpdate } from '@/shared/lib/composables/usePwaUpdate';
import { usePremiumFeature } from '@/shared/lib/composables/usePremiumFeature';
import { useSubscription } from '@/entities/subscription/api/useSubscription';

// Initialize theme synchronously on script setup (before mount)
const { initTheme } = useTheme();
initTheme();

// Initialize primary color synchronously (before mount, like theme)
initPrimaryColor();

// Apply persisted/detected locale to the i18n instance before first render
const { initLocale, adoptFromProfile } = useLocale();
initLocale();

// Initialize PWA updates watcher
usePwaUpdate();

const router = useRouter();

// Auth state
const { user, isAuthenticated } = useAuth();
const isAppReady = ref(false);

// Правки из Telegram Mini App подтягиваются, когда пользователь возвращается в приложение
useRefreshOnResume(isAuthenticated);

if ('serviceWorker' in navigator) {
  useEventListener(navigator.serviceWorker, 'message', (event: MessageEvent) => {
    if (event.data?.type === 'NAVIGATE' && typeof event.data.url === 'string') {
      router.push(event.data.url);
    }
  });
}

// Categories - get getCategoryById for global use
const userId = computed(() => user.value?.id ?? null);
const { getCategoryById } = useCategories(userId);

// Premium subscription (global singleton)
const { isPremium, subscription } = useSubscription(userId);
const { showUpgradeModal, upgradeFeatureName, init: initPremium } = usePremiumFeature();
initPremium({ isPremium, subscription });

// Get user profile for demo mode
const { profile } = useProfile(userId);

// Profile wins on conflict: once the authenticated profile loads, adopt its
// language into the local locale state.
watch(
  () => profile.value?.language,
  (lang) => adoptFromProfile(lang as AppLocale | undefined),
  { immediate: true },
);

// Demo mode
const { isDemo, formattedRemaining } = useDemoMode(profile);

// Changelog modal
const { hasUnseenChanges, markAsSeen } = useChangelogSeen();
const showChangelogModal = ref(false);

// Initialize auth on app mount
onMounted(async () => {
  await initializeAuth();

  // Show changelog modal if there are unseen changes
  if (isAuthenticated.value && hasUnseenChanges.value) {
    showChangelogModal.value = true;
  }

  // Роутер уже установлен в main.ts. `import('@/app/router')` здесь тянул отдельный
  // чанк вне precache: первый запуск после обновления без сети висел на заставке.
  try {
    await router.isReady();
  } catch {
    // Стартовая навигация может упасть — например, офлайн, когда чанк
    // страницы не пережил вытеснение из рантайм-кэша. Заставку снимаем
    // всё равно: `isReady()` отклоняется ровно один раз, и без этого
    // приложение осталось бы на вечном загрузочном экране — том самом,
    // ради которого писался handleStaleChunks. Пустая оболочка, из
    // которой можно уйти в другой раздел, честнее застывшего лоадера.
  } finally {
    isAppReady.value = true;

    // Add class to body to trigger CSS transition for skeleton hiding
    document.body.classList.add('app-ready');
  }
});

// Provide auth state to all components
provide('user', user);
provide('getCategoryById', getCategoryById);
provide('isDemo', isDemo);
</script>

<template>
  <div
    :class="[
      'bg-background-light dark:bg-background-dark text-text-primary-light dark:text-text-primary-dark antialiased relative',
      isDemo ? 'h-dvh flex flex-col overflow-hidden' : 'min-h-screen overflow-x-hidden',
    ]"
  >
    <!-- Navigation progress bar -->
    <NavigationProgress />

    <!-- Loading state while auth/router initializes -->
    <div v-if="!isAppReady" class="min-h-screen opacity-0"></div>

    <!-- Demo Banner - shown globally when in demo mode -->
    <DemoBanner v-if="isDemo" :formatted-remaining="formattedRemaining" />

    <!-- App content. Переходы между страницами — View Transitions из роутера
         (router/viewTransition.ts): страница вне оболочки снимается вместе со всем экраном. -->
    <RouterView v-slot="{ Component, route }">
      <component :is="Component" :key="route.matched[0]?.path ?? route.path" />
    </RouterView>
  </div>

  <!-- Changelog modal -->
  <ChangelogModal
    v-if="showChangelogModal"
    v-model="showChangelogModal"
    @update:model-value="(v: boolean) => !v && markAsSeen()"
  />

  <!-- Premium upgrade modal (global) -->
  <PremiumUpgradeModal
    v-if="showUpgradeModal"
    v-model="showUpgradeModal"
    :feature-name="upgradeFeatureName"
  />

  <!-- Toast notifications -->
  <AppToaster v-if="isAppReady" />
</template>
