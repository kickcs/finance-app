<script setup lang="ts">
import { computed } from 'vue';
import { UButton, UIcon } from '@/shared/ui';
import { formatCurrency } from '@/shared/lib/format/currency';
import { formatDate } from '@/shared/lib/format/date';
import { pluralize } from '@/shared/lib/format/pluralize';
import { calcChargeAmount } from '../../model/calcLineTotal';
import type { SheetRowEntry } from '../../model/useRemovedItems';
import type { Participant, ReceiptCharge, SheetMode } from '../../model/types';
import ChargeRow from './ChargeRow.vue';
import RemovedRow from './RemovedRow.vue';
import SheetRow from './SheetRow.vue';

const props = defineProps<{
  mode: SheetMode;
  rows: SheetRowEntry[];
  /** Фильтр «Без участника»: строки с людьми скрыты. */
  unassignedOnly: boolean;
  participants: Participant[];
  charges: ReceiptCharge[];
  autoChargeId: string | null;
  subtotal: number;
  chargesAmount: number;
  totalAmount: number;
  currency: string;
  storeName: string | null;
  date: number;
  manualMode: boolean;
  invalidItemId: string | null;
  focusId: string | null;
}>();

const emit = defineEmits<{
  editItem: [id: string];
  deleteItem: [id: string];
  restoreItem: [id: string];
  splitItem: [id: string];
  toggleItem: [id: string];
  toggleItemForAll: [id: string];
  addItem: [];
  retake: [];
  openAddCharge: [];
  toggleCharge: [id: string];
  updateChargePercent: [id: string, percent: number];
  updateChargeAmount: [id: string, amount: number];
  removeCharge: [id: string];
}>();

const itemCount = computed(() => props.rows.filter((row) => row.kind === 'item').length);

const numberById = computed(() => {
  const items = props.rows.filter((row) => row.kind === 'item');
  return new Map(items.map((row, index) => [row.id, index]));
});

const visibleRows = computed(() =>
  props.unassignedOnly
    ? props.rows.filter(
        (row) => row.kind === 'item' && row.item.assignedParticipantIds.length === 0,
      )
    : props.rows,
);

// Выключенный сбор в сумму не входит, и показывать его вне правки незачем
const visibleCharges = computed(() =>
  props.mode === 'items' ? props.charges : props.charges.filter((charge) => charge.enabled),
);

const PRINT_ACTION =
  'flex h-12 items-center justify-center gap-1.5 text-body-sm font-semibold text-primary transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary active:bg-surface-light dark:text-primary-hover dark:active:bg-surface-dark';
</script>

<template>
  <article aria-label="Чек" class="receipt-paper relative bg-card-light dark:bg-card-dark">
    <header
      class="border-b border-dashed border-border-light px-4 pb-3 pt-4 text-center dark:border-border-dark"
    >
      <h2
        class="truncate text-body font-semibold text-text-primary-light dark:text-text-primary-dark"
      >
        {{ storeName || 'Чек' }}
      </h2>
      <p
        class="text-caption tabular-nums text-text-secondary-light dark:text-text-secondary-dark"
        data-testid="sheet-meta"
      >
        {{ formatDate(date) }}, {{ itemCount }}
        {{ pluralize(itemCount, 'позиция', 'позиции', 'позиций') }}
      </p>
    </header>

    <!-- Пустой результат -->
    <div v-if="rows.length === 0" class="flex flex-col items-center gap-5 px-6 py-10 text-center">
      <div>
        <h3 class="text-body font-semibold text-text-primary-light dark:text-text-primary-dark">
          Позиции не найдены
        </h3>
        <p class="mt-1 text-body-sm text-text-secondary-light dark:text-text-secondary-dark">
          {{
            manualMode
              ? 'Добавьте первую позицию.'
              : 'Добавьте позиции вручную или переснимите чек.'
          }}
        </p>
      </div>
      <div class="flex w-full flex-col gap-2">
        <UButton size="lg" full-width @click="emit('addItem')">
          <UIcon name="add" size="sm" />
          Добавить вручную
        </UButton>
        <UButton v-if="!manualMode" variant="ghost" size="lg" full-width @click="emit('retake')">
          Переснять чек
        </UButton>
      </div>
    </div>

    <template v-else>
      <TransitionGroup tag="div" name="sheet-rows" class="relative">
        <div
          v-for="row in visibleRows"
          :key="`${row.kind}:${row.id}`"
          :data-row-id="row.id"
          class="w-full"
        >
          <SheetRow
            v-if="row.kind === 'item'"
            :item="row.item"
            :index="numberById.get(row.id) ?? 0"
            :mode="mode"
            :currency="currency"
            :participants="participants"
            :charges="charges"
            :subtotal="subtotal"
            :is-invalid="invalidItemId === row.id"
            :focus-id="focusId"
            @edit="emit('editItem', row.id)"
            @delete="emit('deleteItem', row.id)"
            @split="emit('splitItem', row.id)"
            @toggle="emit('toggleItem', row.id)"
            @toggle-all="emit('toggleItemForAll', row.id)"
          />
          <RemovedRow v-else :name="row.item.name" @restore="emit('restoreItem', row.id)" />
        </div>
      </TransitionGroup>

      <div
        v-if="visibleCharges.length > 0"
        aria-label="Сборы и чаевые"
        role="group"
        class="border-b border-dashed border-border-light px-4 py-1 dark:border-border-dark"
      >
        <ChargeRow
          v-for="charge in visibleCharges"
          :key="charge.id"
          :charge="charge"
          :amount="calcChargeAmount(subtotal, charge)"
          :currency="currency"
          :auto="charge.id === autoChargeId"
          :readonly="mode !== 'items'"
          @toggle="emit('toggleCharge', charge.id)"
          @update-percent="emit('updateChargePercent', charge.id, $event)"
          @update-amount="emit('updateChargeAmount', charge.id, $event)"
          @remove="emit('removeCharge', charge.id)"
        />
      </div>

      <div
        v-if="mode === 'items'"
        class="grid grid-cols-2 divide-x divide-dashed divide-border-light border-b border-dashed border-border-light dark:divide-border-dark dark:border-border-dark"
      >
        <button
          type="button"
          aria-label="Добавить позицию вручную"
          :class="PRINT_ACTION"
          @click="emit('addItem')"
        >
          <UIcon name="add" size="sm" />
          Позиция
        </button>
        <button
          type="button"
          aria-label="Добавить сбор или чаевые"
          :class="PRINT_ACTION"
          @click="emit('openAddCharge')"
        >
          <UIcon name="add" size="sm" />
          Сбор
        </button>
      </div>

      <dl class="space-y-1 px-4 pb-5 pt-3 font-mono tabular-nums" data-testid="sheet-totals">
        <template v-if="chargesAmount > 0">
          <div
            class="flex items-baseline justify-between text-body-sm text-text-secondary-light dark:text-text-secondary-dark"
          >
            <dt class="font-sans">Подытог</dt>
            <dd>{{ formatCurrency(subtotal, currency, { showSymbol: false }) }}</dd>
          </div>
          <div
            class="flex items-baseline justify-between text-body-sm text-text-secondary-light dark:text-text-secondary-dark"
          >
            <dt class="font-sans">Сборы</dt>
            <dd>+{{ formatCurrency(chargesAmount, currency, { showSymbol: false }) }}</dd>
          </div>
        </template>
        <div
          class="flex items-baseline justify-between text-text-primary-light dark:text-text-primary-dark"
        >
          <dt class="font-sans text-sm font-semibold">Итого</dt>
          <dd class="text-body-lg font-bold">{{ formatCurrency(totalAmount, currency) }}</dd>
        </div>
      </dl>
    </template>
  </article>
</template>

<style scoped>
/* Маска только на полоске края: на всём листе она дорого стоит прокрутке длинного чека */
.receipt-paper::after {
  position: absolute;
  inset: 100% 0 auto;
  height: 6px;
  background: inherit;
  content: '';
  mask-image: radial-gradient(circle at 6px 6px, transparent 5px, black 5.5px);
  mask-size: 12px 6px;
}

.sheet-rows-enter-active {
  transition:
    opacity 220ms ease-out,
    transform 220ms var(--ease-out-quint, ease-out);
}
.sheet-rows-leave-active {
  position: absolute;
  transition: opacity 140ms ease-in;
}
.sheet-rows-enter-from {
  opacity: 0;
  transform: translateY(-6px);
}
.sheet-rows-leave-to {
  opacity: 0;
}
.sheet-rows-move {
  transition: transform 260ms var(--ease-out-quint, ease-out);
}

@media (prefers-reduced-motion: reduce) {
  .sheet-rows-enter-active,
  .sheet-rows-leave-active,
  .sheet-rows-move {
    transition: none;
  }
}
</style>
