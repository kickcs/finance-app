<script setup lang="ts">
import { computed } from 'vue';
import { useAccounts } from '@/entities/account';
import type { Divergence } from '@/entities/imported-transaction';
import { formatCurrency } from '@/shared/lib/format/currency';
import { formatDate } from '@/shared/lib/format/date';
import { useCurrentUser } from '@/shared/lib/hooks/useCurrentUser';
import { UButton, UIcon } from '@/shared/ui';
import { useReconcileCard } from '../model/useReconcileCard';

const props = defineProps<{
  /** Только этот счёт; без него — все, и каждый подписан. */
  accountId?: string;
}>();

const { userId } = useCurrentUser();
const { accounts } = useAccounts(userId);
const { divergences, isBusy, align, hide, addOperation } = useReconcileCard(userId);

const shown = computed(() =>
  divergences.value.filter((item) => !props.accountId || item.account_id === props.accountId),
);

function title(item: Divergence): string {
  const name = accounts.value.find(({ id }) => id === item.account_id)?.name;
  return props.accountId || !name ? 'Не сходится с банком' : `${name} не сходится с банком`;
}

function summary({ difference, currency }: Divergence): string {
  const side = difference < 0 ? 'меньше' : 'больше';
  return `В банке на ${formatCurrency(Math.abs(difference), currency)} ${side}, чем в приложении`;
}

const moment = (iso: string) =>
  `${formatDate(new Date(iso))}, ${formatDate(new Date(iso), { format: 'time' })}`;

function details(item: Divergence): { label: string; value: string }[] {
  const diverged = [moment(item.diverged_at), item.diverged_merchant].filter(Boolean).join(' · ');
  return [
    { label: 'В банке', value: formatCurrency(item.bank_balance, item.currency) },
    { label: 'В приложении', value: formatCurrency(item.app_balance, item.currency) },
    ...(item.last_matched_at
      ? [
          { label: 'Сходилось', value: moment(item.last_matched_at) },
          { label: 'Разошлось', value: diverged },
        ]
      : [{ label: 'Не сходится с', value: diverged }]),
  ];
}
</script>

<template>
  <div v-if="shown.length > 0" class="space-y-3">
    <section
      v-for="item in shown"
      :key="item.card_mask"
      data-testid="divergence"
      :aria-label="title(item)"
      class="rounded-2xl border border-warning/20 bg-warning-light p-4"
    >
      <div class="flex items-start gap-3">
        <UIcon
          name="balance"
          size="sm"
          class="mt-0.5 shrink-0 text-warning-text dark:text-warning-text-dark"
        />
        <div class="min-w-0 flex-1">
          <h2
            class="text-sm font-semibold break-words text-text-primary-light dark:text-text-primary-dark"
          >
            {{ title(item) }}
          </h2>
          <p class="mt-0.5 text-sm text-text-secondary-light dark:text-text-secondary-dark">
            {{ summary(item) }}
          </p>
        </div>
        <button
          type="button"
          aria-label="Скрыть, пока разница не изменится"
          class="relative -mt-1 -mr-1 flex size-8 shrink-0 items-center justify-center rounded-full text-text-tertiary-light outline-none after:absolute after:-inset-1.5 focus-visible:ring-2 focus-visible:ring-primary disabled:opacity-50 dark:text-text-tertiary-dark"
          :disabled="isBusy"
          @click="hide(item)"
        >
          <UIcon name="close" size="sm" />
        </button>
      </div>

      <dl class="mt-3 space-y-1 text-xs">
        <div
          v-for="{ label, value } in details(item)"
          :key="label"
          class="flex justify-between gap-3"
        >
          <dt class="shrink-0 text-text-secondary-light dark:text-text-secondary-dark">
            {{ label }}
          </dt>
          <dd
            class="min-w-0 truncate text-right font-medium tabular-nums text-text-primary-light dark:text-text-primary-dark"
          >
            {{ value }}
          </dd>
        </div>
      </dl>
      <p
        v-if="item.pending_count > 0"
        class="mt-1 text-xs text-text-secondary-light dark:text-text-secondary-dark"
      >
        Учли неподтверждённые операции: {{ item.pending_count }}
      </p>

      <div class="mt-3 flex flex-wrap gap-2">
        <UButton
          variant="secondary"
          class="grow whitespace-nowrap !px-3"
          :disabled="isBusy"
          @click="addOperation(item)"
        >
          Добавить операцию
        </UButton>
        <UButton variant="secondary" class="grow !px-3" :disabled="isBusy" @click="align(item)">
          Выровнять
        </UButton>
      </div>
    </section>
  </div>
</template>
