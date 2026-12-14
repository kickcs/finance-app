<script setup lang="ts">
import { computed } from 'vue';
import { UButton, UCard } from '@/shared/ui';
import { formatDate } from '@/shared/lib/format/date';
import { pastVerb } from '@/shared/lib/format/personName';
import DebtPaymentTimeline from './DebtPaymentTimeline.vue';
import DebtHero from './DebtHero.vue';
import { getDebtDisplayName, isDebtOverdue } from '../model/types';
import type { Debt, Transaction } from '@/shared/api/database.types';
import type { AccountWithBalances } from '@/entities/account';

const props = defineProps<{
  debt: Debt;
  transactions: Transaction[];
  accounts: AccountWithBalances[];
  transactionsLoading: boolean;
  /** Расчёт уже летит — вторую оплату того же долга не начинаем. */
  isSettling?: boolean;
}>();

// Всё, кроме оплаты, живёт в шапке хоста (страница или панель) и её шторке действий
const emit = defineEmits<{ 'pay-all': []; 'pay-part': [] }>();

/** Глагол в роде человека: «Вернула всё», а за себя — «Отдал всё», как в «Записке». */
const payVerb = computed(() =>
  props.debt.debt_type === 'given' ? pastVerb(getDebtDisplayName(props.debt), 'Вернул') : 'Отдал',
);

const linkedAccount = computed(() => {
  if (!props.debt.account_id) return null;
  return props.accounts.find((a) => a.id === props.debt.account_id) ?? null;
});

const isOverdue = computed(() => isDebtOverdue(props.debt));

// Мета-карточку не рисуем вовсе, если обеих ячеек нет — иначе висела бы пустая рамка
const hasMeta = computed(() => !!props.debt.next_payment_date || !!linkedAccount.value);
</script>

<template>
  <div class="space-y-4">
    <DebtHero :debt="debt" />

    <!-- «Редактировать» и «Ещё» переехали в шапку страницы -->
    <div v-if="!debt.is_closed" class="grid grid-cols-2 gap-2">
      <UButton
        variant="primary"
        size="lg"
        full-width
        data-testid="pay-all-btn"
        :disabled="isSettling"
        @click="emit('pay-all')"
      >
        {{ payVerb }} всё
      </UButton>
      <UButton
        variant="secondary"
        size="lg"
        full-width
        data-testid="pay-part-btn"
        :disabled="isSettling"
        @click="emit('pay-part')"
      >
        {{ payVerb }} часть
      </UButton>
    </div>

    <div v-if="debt.description" class="px-1">
      <p class="text-caption text-text-tertiary-light dark:text-text-tertiary-dark mb-1">
        Комментарий
      </p>
      <p class="text-body-sm text-text-primary-light dark:text-text-primary-dark">
        {{ debt.description }}
      </p>
    </div>

    <!-- Мета-строка: только то, что не сказано герой/тайм-лайном (валюта — у каждой суммы, тип — эйбрау в герое, дата создания — первый узел тайм-лайна) -->
    <UCard v-if="hasMeta" variant="bordered" class="p-4">
      <div class="grid grid-cols-2 gap-4">
        <div v-if="debt.next_payment_date">
          <p
            class="text-caption-sm font-semibold uppercase tracking-wider text-text-tertiary-light dark:text-text-tertiary-dark mb-1"
          >
            Дата возврата
          </p>
          <p
            class="text-body-sm"
            :class="
              isOverdue ? 'text-danger' : 'text-text-primary-light dark:text-text-primary-dark'
            "
          >
            {{ formatDate(debt.next_payment_date, { format: 'short' }) }}
          </p>
        </div>

        <div v-if="linkedAccount">
          <p
            class="text-caption-sm font-semibold uppercase tracking-wider text-text-tertiary-light dark:text-text-tertiary-dark mb-1"
          >
            Счёт
          </p>
          <p
            class="flex items-center gap-2 text-body-sm text-text-primary-light dark:text-text-primary-dark"
          >
            <span
              class="h-2.5 w-2.5 shrink-0 rounded-full"
              :style="{ backgroundColor: linkedAccount.color }"
            />
            <span class="truncate">{{ linkedAccount.name }}</span>
          </p>
        </div>
      </div>
    </UCard>

    <DebtPaymentTimeline
      :debt="debt"
      :transactions="transactions"
      :is-loading="transactionsLoading"
    />
  </div>
</template>
