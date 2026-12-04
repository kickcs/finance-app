<script setup lang="ts">
import { computed } from 'vue';
import { RouterLink } from 'vue-router';
import { UIcon } from '@/shared/ui/icon';
import { ROUTE_NAMES } from '@/shared/config/routeNames';
import { pluralize } from '@/shared/lib/format/pluralize';
import { useCurrentUser } from '@/shared/lib/hooks/useCurrentUser';
import { useImportedTransactions } from '@/entities/imported-transaction/api/useImportedTransactions';
// По пути к файлам, а не через barrel фичи: он потянул бы ленивую шторку в чанк страницы.
import PlaceGrid from '@/features/add-crypto/ui/PlaceGrid.vue';
import type { PlaceChoice } from '@/features/add-crypto/model/places';

/** Пустой портфель: выбрать место хранения или разобрать списание из подтверждения. */
const emit = defineEmits<{ place: [place: PlaceChoice]; existingAccount: [] }>();

const { userId } = useCurrentUser();
const { items } = useImportedTransactions(userId);

const pendingExpenses = computed(
  () => items.value.filter((i) => i.status === 'pending' && i.type === 'expense').length,
);

const inboxHint = computed(() => {
  const n = pendingExpenses.value;
  if (n === 1) return 'Списание с карты ждёт подтверждения. Если это покупка крипты, отметьте там.';
  return `${n} ${pluralize(n, 'списание', 'списания', 'списаний')} ждут подтверждения. Если среди них есть покупка крипты, отметьте там.`;
});
</script>

<template>
  <section class="flex flex-col" data-testid="portfolio-empty">
    <h2
      class="text-h3 font-bold tracking-tight text-text-primary-light dark:text-text-primary-dark"
    >
      Где лежит ваша криптовалюта?
    </h2>
    <p class="mb-4 mt-1.5 text-body-sm text-text-secondary-light dark:text-text-secondary-dark">
      Нажмите на биржу или кошелёк. Счёт для него появится сам.
    </p>

    <PlaceGrid @select="emit('place', $event)" />

    <button
      type="button"
      class="mt-3 self-center rounded-lg px-2 py-1.5 text-body-sm font-semibold text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50"
      data-testid="portfolio-empty-existing"
      @click="emit('existingAccount')"
    >
      У меня уже есть счёт для крипты
    </button>

    <RouterLink
      v-if="pendingExpenses > 0"
      :to="{ name: ROUTE_NAMES.IMPORT_INBOX }"
      class="mt-6 flex w-full items-center gap-3 rounded-2xl bg-card-light p-3 shadow-sm transition-colors hover:bg-surface-light/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50 dark:bg-card-dark dark:hover:bg-surface-dark/60"
      data-testid="portfolio-empty-inbox"
    >
      <span
        aria-hidden="true"
        class="relative grid size-9 shrink-0 place-items-center rounded-xl bg-primary-light text-primary"
      >
        <UIcon name="inbox" size="sm" />
        <span
          class="absolute -right-1.5 -top-1.5 grid h-4 min-w-4 place-items-center rounded-full bg-primary px-1 text-caption-sm font-bold text-white ring-2 ring-card-light dark:ring-card-dark"
          data-testid="portfolio-empty-inbox-count"
        >
          {{ pendingExpenses }}
        </span>
      </span>
      <span class="min-w-0 flex-1">
        <span
          class="block text-body-sm font-semibold text-text-primary-light dark:text-text-primary-dark"
        >
          Покупали с карты?
        </span>
        <span
          class="mt-0.5 block text-xs leading-snug text-text-secondary-light dark:text-text-secondary-dark"
        >
          {{ inboxHint }}
        </span>
      </span>
      <UIcon
        name="chevron_right"
        size="sm"
        class="shrink-0 text-text-tertiary-light dark:text-text-tertiary-dark"
      />
    </RouterLink>
  </section>
</template>
