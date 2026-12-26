<script setup lang="ts">
import { IconBadge } from '@/shared/ui';
import { UOverlay } from '@/shared/ui/overlay';
import { formatCurrency } from '@/shared/lib/format/currency';
import { DEBT_DIRECTION_COLORS } from '@/entities/debt';
import {
  debtsCountLabel,
  repaymentDifferenceLabel,
  type RepaymentGroup,
} from '../model/debtRepayment';

defineProps<{
  open: boolean;
  groups: RepaymentGroup[];
  amount: number;
  currency: string;
}>();

const emit = defineEmits<{
  'update:open': [value: boolean];
  select: [group: RepaymentGroup];
}>();
</script>

<template>
  <UOverlay
    :model-value="open"
    title="Погашение долга"
    @update:model-value="emit('update:open', $event)"
  >
    <p class="mb-2 text-xs text-text-tertiary-light dark:text-text-tertiary-dark">
      Зачесть {{ formatCurrency(amount, currency) }} — выберите, чей долг погасить
    </p>
    <div class="-mx-2">
      <p
        v-if="groups.length === 0"
        class="py-8 text-center text-sm text-text-tertiary-light dark:text-text-tertiary-dark"
      >
        Нет подходящих открытых долгов
      </p>
      <button
        v-for="group in groups"
        :key="`${group.personName}_${group.debtType}`"
        type="button"
        class="w-full flex flex-col gap-0.5 px-2 py-2.5 rounded-xl hover:bg-surface-light dark:hover:bg-surface-dark transition-colors text-left outline-none focus-visible:ring-2 focus-visible:ring-primary"
        @click="emit('select', group)"
      >
        <div class="flex items-center gap-3">
          <IconBadge icon="handshake" :color="DEBT_DIRECTION_COLORS[group.debtType]" />
          <div class="flex-1 min-w-0">
            <p
              class="text-sm font-medium text-text-primary-light dark:text-text-primary-dark truncate"
            >
              {{ group.personName }}
            </p>
            <p class="text-xs text-text-tertiary-light dark:text-text-tertiary-dark">
              {{ group.debts.length > 1 ? debtsCountLabel(group.debts.length) : 'Остаток' }}
            </p>
          </div>
          <p
            class="text-sm font-semibold tabular-nums text-text-primary-light dark:text-text-primary-dark shrink-0"
          >
            {{ formatCurrency(group.totalRemaining, group.currency) }}
          </p>
        </div>
        <!-- Сумма сошлась не копейка в копейку: говорим, куда денется разница, цветом направления долга. -->
        <p
          v-if="repaymentDifferenceLabel(group)"
          class="pl-12 text-xs"
          :class="
            group.debtType === 'given'
              ? 'text-debt-given-text dark:text-debt-given'
              : 'text-debt-received-text dark:text-debt-received'
          "
        >
          {{ repaymentDifferenceLabel(group) }}
        </p>
      </button>
    </div>
  </UOverlay>
</template>
