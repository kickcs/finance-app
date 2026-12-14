<script setup lang="ts">
import { computed, defineAsyncComponent } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import BottomNav from '@/widgets/bottom-nav/ui/BottomNav.vue';
import { isPageTransitioning, transitionName } from '@/app/router';
import { ROUTE_NAMES } from '@/app/router/routeNames';
import { isBottomNavSuppressed, useNavbarStyle } from '@/shared/lib/composables';
import { useFeatureHints } from '@/features/feature-hints';
import AppShell from './AppShell.vue';
import { useCryptoTickers } from '../model/useCryptoTickers';

const LiquidGlassBottomNav = defineAsyncComponent({
  loader: () => import('@/widgets/bottom-nav/ui/LibLiquidGlassBottomNav.vue'),
  errorComponent: BottomNav,
  timeout: 10000,
});

useCryptoTickers();

const { isDotDismissed, dismissDot } = useFeatureHints();
const showAddDot = computed(() => !isDotDismissed('add-button'));

const router = useRouter();
const route = useRoute();
const { style: navbarStyle } = useNavbarStyle();

/**
 * Сфокусированные полноэкранные сценарии прячут нижнюю навигацию: иначе она
 * висит поверх их собственных действий внизу экрана.
 */
const FULLSCREEN_FLOWS: string[] = [
  ROUTE_NAMES.SCAN_RECEIPT,
  ROUTE_NAMES.IMPORT_CONFIRM,
  ROUTE_NAMES.IMPORT_INBOX,
  ROUTE_NAMES.NEW_TRANSACTION,
];

const hideBottomNav = computed(
  () => FULLSCREEN_FLOWS.includes(route.name as string) || isBottomNavSuppressed.value,
);

/** Стекло уезжает вниз вместе со слайдом страницы; в остальное время (выделение в истории) — мгновенно. */
const slideNav = computed(
  () => isPageTransitioning.value && transitionName.value.startsWith('slide'),
);

function handleAddTransaction() {
  router.push({ name: ROUTE_NAMES.NEW_TRANSACTION });
}
</script>

<template>
  <AppShell>
    <template #nav-bottom>
      <!-- `vt-bottom-nav`: в морфе навигация — свой слой поверх страницы; на полноэкранный
           сценарий уезжает вниз, а не пропадает. Класс — на сам fixed-элемент. Классическая
           навигация стоит в потоке: её уезд растянул бы страницу посреди слайда. -->
      <Transition name="nav-slide" :css="slideNav">
        <LiquidGlassBottomNav
          v-if="!hideBottomNav && navbarStyle === 'liquid-glass'"
          data-testid="bottom-nav"
          class="vt-bottom-nav"
          :show-add-dot="showAddDot"
          @add-click="handleAddTransaction"
          @add-dot-dismiss="dismissDot('add-button')"
        />
      </Transition>
      <div
        v-if="!hideBottomNav && navbarStyle !== 'liquid-glass'"
        data-testid="bottom-nav"
        class="shrink-0 border-t border-border-light dark:border-border-dark relative z-40 bg-background-light dark:bg-background-dark"
      >
        <BottomNav
          class="vt-bottom-nav"
          :show-add-dot="showAddDot"
          @add-click="handleAddTransaction"
          @add-dot-dismiss="dismissDot('add-button')"
        />
      </div>
    </template>
  </AppShell>
</template>
