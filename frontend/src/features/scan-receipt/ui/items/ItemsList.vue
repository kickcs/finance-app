<script setup lang="ts">
import { computed } from 'vue';
import { UIcon } from '@/shared/ui';
import { cn } from '@/shared/lib/utils';
import { calcChargeAmount } from '../../model/calcLineTotal';
import { countItems } from '../../model/receiptText';
import type { ReceiptWizard } from '../../model/useReceiptWizard';
import SheetMeta from '../SheetMeta.vue';
import { LINE, LINK } from '../styles';
import ChargeRow from './ChargeRow.vue';
import ItemRow from './ItemRow.vue';
import ItemsEmpty from './ItemsEmpty.vue';
import RemovedRow from './RemovedRow.vue';

/** «Позиции»: строки чека и сборы, здесь их правят. */
const props = defineProps<{
  wizard: ReceiptWizard;
  invalidItemId: string | null;
  /** Чек только что распознан: строки приходят по очереди. */
  cascade: boolean;
}>();

const emit = defineEmits<{
  edit: [id: string];
  split: [id: string];
  delete: [id: string];
  restore: [id: string];
  add: [];
  addCharge: [];
}>();

const { items, sheetRows, charges, autoChargeId, subtotal, currency, storeName, formData } =
  props.wizard;

const isEmpty = computed(() => items.value.length === 0);

/** Выключенный сбор в итог не входит, но строка показывает, сколько он дал бы. */
const chargeRows = computed(() =>
  charges.value.map((charge) => ({
    charge,
    amount: calcChargeAmount(subtotal.value, { ...charge, enabled: true }, currency.value),
  })),
);
</script>

<template>
  <div>
    <SheetMeta v-if="sheetRows.length > 0" :store-name="storeName" :date="formData.date">
      {{ countItems(items.length) }}
    </SheetMeta>

    <TransitionGroup tag="ol" name="rows" :class="cn('relative', cascade && 'cascade')">
      <li
        v-for="(row, index) in sheetRows"
        :key="row.id"
        :data-row-id="row.id"
        :class="cn(index > 0 && 'border-t', LINE)"
        :style="cascade ? { '--row': Math.min(index, 14) } : undefined"
      >
        <ItemRow
          v-if="row.kind === 'item'"
          :item="row.item"
          :currency="currency"
          :is-invalid="invalidItemId === row.id"
          @edit="emit('edit', row.id)"
          @split="emit('split', row.id)"
          @delete="emit('delete', row.id)"
        />
        <RemovedRow v-else :name="row.item.name" @restore="emit('restore', row.id)" />
      </li>
    </TransitionGroup>

    <ItemsEmpty
      v-if="isEmpty"
      :manual-mode="wizard.manualMode.value"
      @add="emit('add')"
      @retake="wizard.retakePhoto"
    />
    <template v-else>
      <TransitionGroup
        tag="ul"
        name="rows"
        aria-label="Сборы и чаевые"
        :class="cn('relative border-t empty:hidden', LINE)"
      >
        <li v-for="{ charge, amount } in chargeRows" :key="charge.id">
          <ChargeRow
            :charge="charge"
            :amount="amount"
            :currency="currency"
            :auto="charge.id === autoChargeId"
            @toggle="wizard.toggleCharge(charge.id)"
            @update-percent="wizard.updateChargePercent(charge.id, $event)"
            @update-amount="wizard.updateChargeAmount(charge.id, $event)"
            @remove="wizard.removeCharge(charge.id)"
          />
        </li>
      </TransitionGroup>
      <div :class="cn('flex gap-6 border-t', LINE)">
        <button
          type="button"
          aria-label="Добавить позицию"
          :class="cn(LINK, 'flex min-h-[2.875rem] items-center gap-1.5')"
          @click="emit('add')"
        >
          <UIcon name="add" size="sm" />
          Позиция
        </button>
        <button
          type="button"
          aria-label="Добавить сбор"
          :class="cn(LINK, 'flex min-h-[2.875rem] items-center gap-1.5')"
          @click="emit('addCharge')"
        >
          <UIcon name="add" size="sm" />
          Сбор
        </button>
      </div>
    </template>
  </div>
</template>

<style scoped src="../rowMotion.css"></style>

<style scoped>
.cascade > li {
  animation: cascade-in 300ms calc(200ms + var(--row) * 30ms) var(--ease-out-quint, ease-out)
    backwards;
}
@keyframes cascade-in {
  from {
    opacity: 0;
    transform: translateY(14px);
  }
}
@media (prefers-reduced-motion: reduce) {
  .cascade > li {
    animation: none;
  }
}
</style>
