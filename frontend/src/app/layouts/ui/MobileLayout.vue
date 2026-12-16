<script setup lang="ts">
import { computed } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import BottomNav from '@/widgets/bottom-nav/ui/BottomNav.vue';
import LiquidGlassBottomNav from '@/widgets/bottom-nav/ui/LiquidGlassBottomNav.vue';
import { isPageTransitioning, transitionName } from '@/app/router';
import { ROUTE_NAMES } from '@/app/router/routeNames';
import { isBottomNavSuppressed, useNavbarStyle } from '@/shared/lib/composables';
import { useFeatureHints } from '@/features/feature-hints';
import AppShell from './AppShell.vue';
import { useCryptoTickers } from '../model/useCryptoTickers';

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
  ROUTE_NAMES.DEBT_PERSON,
];

const hideBottomNav = computed(
  () => FULLSCREEN_FLOWS.includes(route.name as string) || isBottomNavSuppressed.value,
);

/** Стекло уезжает вниз вместе со слайдом или морфом страницы; в остальное время — мгновенно. */
const slideNav = computed(
  () =>
    isPageTransitioning.value &&
    (transitionName.value.startsWith('slide') || transitionName.value === 'shared'),
);

function handleAddTransaction() {
  router.push({ name: ROUTE_NAMES.NEW_TRANSACTION });
}
</script>

<template>
  <AppShell>
    <template #nav-bottom>
      <!-- На полноэкранный сценарий стекло уезжает вниз, а не пропадает. Классическая
           навигация стоит в потоке: её уезд растянул бы страницу посреди слайда. -->
      <Transition name="nav-slide" :css="slideNav">
        <LiquidGlassBottomNav
          v-if="!hideBottomNav && navbarStyle === 'liquid-glass'"
          data-testid="bottom-nav"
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
          :show-add-dot="showAddDot"
          @add-click="handleAddTransaction"
          @add-dot-dismiss="dismissDot('add-button')"
        />
      </div>
    </template>
  </AppShell>
</template>
