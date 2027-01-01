<script setup lang="ts">
import { computed } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { useQueryClient } from '@tanstack/vue-query';
import { ROUTE_NAMES } from '@/shared/config/routeNames';
import { UButton, UIcon } from '@/shared/ui';
import { AppHeader } from '@/widgets/header';
import { findCachedDebt, useDebts, type Debt } from '@/entities/debt';
import { goBackOr } from '@/app/router';
import { useCurrentUser } from '@/shared/lib/hooks/useCurrentUser';
import { useDebtDetail } from '../model/useDebtDetail';
import DebtDetailBody from './DebtDetailBody.vue';
import DebtDetailOverlays from './DebtDetailOverlays.vue';

const router = useRouter();
const route = useRoute();
const { userId } = useCurrentUser();

const debtId = computed(() => route.params.id as string);
const queryClient = useQueryClient();
const { debts, isLoading, isFetching } = useDebts(userId);

/**
 * Пока полный список едет, долг берём из уже показанных списков (главная, лента долгов):
 * иначе первый заход снимался со спиннером, и сумме в переходе не во что было перетечь.
 */
const debt = computed<Debt | null>(() => {
  const loaded = debts.value.find((d) => d.id === debtId.value);
  if (loaded) return loaded;
  if (!isFetching.value || !userId.value) return null;
  return findCachedDebt(queryClient, userId.value, debtId.value);
});

/**
 * «Долг не найден» — ответ, а не пауза. Список долгов лежит в кэше и обновляется
 * фоном, поэтому только что созданный долг в нём сначала отсутствует: без этой
 * проверки экран открывался пустой заглушкой и через мгновение подменял её.
 */
const isResolving = computed(() => !debt.value && (isLoading.value || isFetching.value));

const { title, openEdit, openActions } = useDebtDetail({
  debt,
  isLoading: isResolving,
  // Удалённый долг смотреть нечего (оплаченный остаётся — с «Отменить» в тосте).
  // Фильтр списка приезжает в адресе и уходит обратно тем же путём.
  onGone: () => router.replace({ name: ROUTE_NAMES.DEBTS_LIST, query: route.query }),
});

// Долг можно открыть напрямую (уведомление, ссылка) — тогда истории нет.
function goBack() {
  goBackOr({ name: ROUTE_NAMES.DEBTS_LIST });
}
</script>

<template>
  <div
    class="h-full flex flex-col overflow-hidden bg-background-light dark:bg-background-dark relative"
  >
    <AppHeader :title="title" show-back blur @back="goBack">
      <template v-if="debt" #actions>
        <UButton
          v-if="!debt.is_closed"
          variant="ghost"
          size="sm"
          class="!p-2"
          aria-label="Редактировать"
          @click="openEdit"
        >
          <UIcon name="edit" size="sm" />
        </UButton>
        <UButton
          variant="ghost"
          size="sm"
          class="!p-2"
          aria-label="Ещё"
          data-testid="debt-more-btn"
          @click="openActions"
        >
          <UIcon name="more_horiz" size="sm" />
        </UButton>
      </template>
    </AppHeader>

    <main class="flex-1 overflow-y-auto">
      <div class="px-5 pt-4 pb-28">
        <DebtDetailBody />
      </div>
    </main>

    <DebtDetailOverlays />
  </div>
</template>
