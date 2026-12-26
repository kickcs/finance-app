<script setup lang="ts">
import { computed } from 'vue';
import type { AccountWithBalances } from '@/entities/account';
import type { Category } from '@/entities/category';
import { formatCurrency } from '@/shared/lib/format/currency';
import { pluralize } from '@/shared/lib/format/pluralize';
import type { Participant, ParticipantSummary, ScanReceiptFormData } from '../../model/types';
import CreateDebtsToggle from './CreateDebtsToggle.vue';
import DockNotice from './DockNotice.vue';
import PayerSelector from './PayerSelector.vue';
import PersonDetails from './PersonDetails.vue';
import TransactionFormSection from './TransactionFormSection.vue';

const props = defineProps<{
  summaries: ParticipantSummary[];
  participants: Participant[];
  /** Человек, чьи позиции раскрыты под плашками. */
  expandedId: string | null;
  payerLocked: boolean;
  myShareTotal: number;
  unassignedCount: number;
  currency: string;
  accounts: AccountWithBalances[];
  categories: Category[];
  totalAmount: number;
  /** Сумма операции из импорта — с ней сверяется итог чека. */
  expectedAmount: number | null;
}>();

const formData = defineModel<ScanReceiptFormData>('formData', { required: true });
const payerId = defineModel<string | null>('payerId', { required: true });

const expanded = computed(() => props.summaries.find((p) => p.id === props.expandedId) ?? null);

const otherPayer = computed(
  () => props.participants.find((p) => p.id === payerId.value && !p.isMe) ?? null,
);

// Расхождение больше 1% — предупреждаем, но записать не мешаем
const amountMismatch = computed(() => {
  const expected = props.expectedAmount;
  if (!expected || expected <= 0) return false;
  return Math.abs(props.totalAmount - expected) / expected > 0.01;
});

// Как при записи: должен и тот, кто сам ничего не брал, но платит за другого
const debtCount = computed(
  () => props.summaries.filter((p) => !p.isMe && p.total > 0 && !p.paidById).length,
);
</script>

<template>
  <div class="space-y-4">
    <div class="details" :class="expanded && 'details-open'">
      <div class="min-h-0 overflow-hidden">
        <PersonDetails
          v-if="expanded"
          class="mb-4"
          :person="expanded"
          :summaries="summaries"
          :currency="currency"
        />
      </div>
    </div>

    <DockNotice v-if="amountMismatch">
      Сумма чека ({{ formatCurrency(totalAmount, currency) }}) отличается от суммы операции ({{
        formatCurrency(expectedAmount!, currency)
      }})
    </DockNotice>

    <DockNotice v-if="unassignedCount > 0">
      {{ unassignedCount }}
      {{ pluralize(unassignedCount, 'позиция', 'позиции', 'позиций') }} без участника: в суммы людей
      не {{ unassignedCount === 1 ? 'войдёт' : 'войдут' }}
    </DockNotice>

    <PayerSelector v-model:payer-id="payerId" :participants="participants" :locked="payerLocked" />

    <TransactionFormSection
      v-model:form-data="formData"
      :accounts="accounts"
      :categories="categories"
      :hide-category="!!otherPayer"
      :total="totalAmount"
    />

    <CreateDebtsToggle
      v-if="!otherPayer"
      :model-value="formData.createDebts"
      :debt-count="debtCount"
      @update:model-value="formData = { ...formData, createDebts: $event }"
    />

    <!-- «Платил не я»: вместо транзакции — долг плательщику -->
    <section v-else class="space-y-3">
      <p
        class="flex items-baseline justify-between gap-3 rounded-xl bg-surface-light px-3.5 py-3 text-sm font-semibold text-text-primary-light dark:bg-surface-dark dark:text-text-primary-dark"
        data-testid="taken-debt"
      >
        <span class="min-w-0">Ваш долг: {{ otherPayer.name }}</span>
        <span class="shrink-0 font-mono tabular-nums">
          {{ formatCurrency(myShareTotal, currency) }}
        </span>
      </p>
      <DockNotice v-if="myShareTotal <= 0">
        Ваша доля пуста. Отметьте свои позиции в режиме «Кто».
      </DockNotice>
    </section>
  </div>
</template>

<style scoped>
.details {
  display: grid;
  grid-template-rows: 0fr;
  margin-bottom: 0;
  transition: grid-template-rows 220ms var(--ease-out-quint, ease-out);
}
.details-open {
  grid-template-rows: 1fr;
}
@media (prefers-reduced-motion: reduce) {
  .details {
    transition: none;
  }
}
</style>
