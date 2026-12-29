<script setup lang="ts">
import { computed, watch } from 'vue';
import { UIcon } from '@/shared/ui';
import type { AccountWithBalances } from '@/entities/account';
import type { Category } from '@/entities/category';
import { fitSecondPart, secondPartCandidates } from '@/features/payment-group';
import { useHaptics } from '@/shared/lib/haptics';
import { useIsDesktop } from '@/shared/lib/platform';
import { cn } from '@/shared/lib/utils';
import { secondPartProblem, type PaymentField } from '../../model/missingPayment';
import { otherPayers } from '../../model/personName';
import type { ReceiptWizard } from '../../model/useReceiptWizard';
import SmoothHeight from '../SmoothHeight.vue';
import { ACCENT, FOCUS_RING, INK, MUTED, WARNING } from '../styles';
import PaymentPicker from './PaymentPicker.vue';

/** Кто платил и куда записать: на телефоне ячейки, на компьютере всё раскрыто. */
const props = defineProps<{
  wizard: ReceiptWizard;
  accounts: AccountWithBalances[];
  categories: Category[];
  payerLocked: boolean;
}>();

/** Раскрытая ячейка: телефон показывает её содержимое над рядом ячеек. */
const openField = defineModel<PaymentField | null>('openField', { required: true });

const { formData, payer, participants, totalAmount } = props.wizard;
const isDesktop = useIsDesktop();
const { trigger } = useHaptics();

// Второй счёт перестал подходить: его выбрали первым или платить с двух больше не с чего
const secondCandidates = computed(() =>
  secondPartCandidates(props.accounts, formData.value.accountId, formData.value.currency),
);
watch(
  secondCandidates,
  (candidates) => {
    const { secondPart } = formData.value;
    if (!secondPart || props.accounts.length === 0) return;
    formData.value.secondPart = fitSecondPart(secondPart, candidates);
  },
  { immediate: true },
);

const accountValue = computed(() => {
  const { accountId, secondPart } = formData.value;
  if (accountId && secondPart && !secondPartProblem(formData.value, totalAmount.value)) {
    return '2 счёта';
  }
  return props.accounts.find((account) => account.id === accountId)?.name;
});
const categoryValue = computed(
  () => props.categories.find((category) => category.id === formData.value.categoryId)?.name,
);

interface Cell {
  key: Exclude<PaymentField, 'extra'>;
  label: string;
  title: string;
  /** `undefined` — ещё не выбрано. */
  value: string | undefined;
}

const cells = computed(() => {
  const list: Cell[] = [];
  if (props.payerLocked || otherPayers(participants.value).length > 0) {
    list.push({
      key: 'payer',
      label: 'Платил',
      title: 'Кто платил',
      value: payer.value?.name ?? 'Я',
    });
  }
  list.push({ key: 'account', label: 'Счёт', title: 'Счёт', value: accountValue.value });
  // «Платил не я» записывает долг, а не трату: категории у него нет
  if (!payer.value) {
    list.push({
      key: 'category',
      label: 'Категория',
      title: 'Категория',
      value: categoryValue.value,
    });
  }
  return list;
});

const pickerProps = computed(() => ({
  wizard: props.wizard,
  accounts: props.accounts,
  categories: props.categories,
  payerLocked: props.payerLocked,
}));

function toggle(field: PaymentField) {
  trigger('selection');
  openField.value = openField.value === field ? null : field;
}

const CELL = `flex min-h-[3.625rem] min-w-0 rounded-lg px-2.5 ${FOCUS_RING}`;
</script>

<template>
  <div v-if="isDesktop" class="space-y-3.5">
    <section v-for="cell in cells" :key="cell.key" :data-field="cell.key">
      <h2 :class="cn('mb-2 text-body-sm font-medium', MUTED)">{{ cell.title }}</h2>
      <PaymentPicker :field="cell.key" v-bind="pickerProps" />
    </section>
    <PaymentPicker field="extra" v-bind="pickerProps" />
  </div>

  <div v-else class="flex min-h-0 flex-col">
    <!-- Поля по бокам: прокрутка иначе срезает рамку фокуса -->
    <SmoothHeight
      id="receipt-payment-panel"
      class="no-scrollbar -mx-1 overflow-y-auto overscroll-contain px-1"
    >
      <div v-if="openField" :key="openField" class="swap pb-3 pt-1">
        <PaymentPicker :field="openField" v-bind="pickerProps" @picked="openField = null" />
      </div>
    </SmoothHeight>
    <div
      class="-mx-2.5 grid shrink-0"
      :style="{ gridTemplateColumns: `repeat(${cells.length}, minmax(0, 1fr)) 2.75rem` }"
    >
      <button
        v-for="cell in cells"
        :key="cell.key"
        type="button"
        :data-field="cell.key"
        :aria-expanded="openField === cell.key"
        aria-controls="receipt-payment-panel"
        :class="cn(CELL, 'flex-col justify-center text-left')"
        @click="toggle(cell.key)"
      >
        <small :class="cn('flex items-center gap-1 text-body-sm leading-tight', MUTED)">
          {{ cell.label }}
          <UIcon
            v-if="cell.key === 'payer' && payerLocked"
            name="lock"
            size="xs"
            class="!text-xs"
          />
        </small>
        <span
          :key="cell.value"
          :class="
            cn(
              'swap max-w-full truncate font-semibold transition-colors duration-150',
              openField === cell.key ? ACCENT : cell.value ? INK : WARNING,
            )
          "
        >
          {{ cell.value ?? 'Выбрать' }}
        </span>
      </button>
      <button
        type="button"
        aria-label="Дата, заметка и долги"
        :aria-expanded="openField === 'extra'"
        aria-controls="receipt-payment-panel"
        :class="
          cn(
            CELL,
            'items-center justify-center px-0 transition-colors duration-150',
            openField === 'extra' ? ACCENT : MUTED,
          )
        "
        @click="toggle('extra')"
      >
        <UIcon name="more_horiz" size="sm" />
      </button>
    </div>
  </div>
</template>

<style scoped src="../swapMotion.css"></style>
