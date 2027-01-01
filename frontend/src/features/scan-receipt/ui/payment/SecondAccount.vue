<script setup lang="ts">
import { computed, nextTick, onMounted, useTemplateRef } from 'vue';
import { UIcon } from '@/shared/ui';
import type { AccountWithBalances } from '@/entities/account';
import { balanceChanges, forecastBalance } from '@/entities/transaction/lib/operationBalance';
import PaymentSplitBar from '@/entities/transaction/ui/PaymentSplitBar.vue';
import { partSegments, resolveParts, type SecondPart } from '@/features/payment-group';
import { useHaptics } from '@/shared/lib/haptics';
import { inputDecimalsFor } from '@/shared/lib/format/currency';
import { cn } from '@/shared/lib/utils';
import { plainAmount } from '../../model/receiptText';
import ChoiceChip from '../ChoiceChip.vue';
import NumberField from '../fields/NumberField.vue';
import { FIELD, FOCUS_RING, INK, LINE, MUTED, WARNING } from '../styles';

/** Вторая часть оплаты: свой счёт, своя сумма и сколько останется на обоих. */
const props = defineProps<{
  primary: AccountWithBalances;
  candidates: AccountWithBalances[];
  total: number;
  currency: string;
}>();

const secondPart = defineModel<SecondPart | null>({ required: true });

const { trigger } = useHaptics();
const field = useTemplateRef('field');

const money = (value: number) => plainAmount(value, props.currency);

const amount = computed(() => secondPart.value?.amount ?? 0);
const account = computed(() => props.candidates.find((a) => a.id === secondPart.value?.accountId));
const isTooMuch = computed(() => amount.value >= props.total);
const parts = computed(() =>
  resolveParts({
    anchor: 'total',
    total: props.total,
    secondAmount: isTooMuch.value ? 0 : amount.value,
    currency: props.currency,
  }),
);
const segments = computed(() => partSegments(props.primary, account.value, parts.value));

const changes = computed(() =>
  balanceChanges({
    type: 'expense',
    accountId: props.primary.id,
    amount: props.total,
    currency: props.currency,
    secondPart: isTooMuch.value ? null : secondPart.value,
  }),
);

function forecast(source: AccountWithBalances, spent: number) {
  const { label, amount: rest, isShort } = forecastBalance(source, props.currency, changes.value);
  return {
    id: source.id,
    name: source.name,
    spent: money(spent),
    isShort,
    rest: `${label.toLowerCase()} ${money(rest)}`,
  };
}

const forecasts = computed(() => {
  const { primaryAmount, secondAmount } = parts.value;
  const list = [forecast(props.primary, primaryAmount)];
  if (account.value && secondAmount > 0) list.push(forecast(account.value, secondAmount));
  return list;
});

async function focusAmount() {
  await nextTick();
  field.value?.focus();
}
// Единственный подходящий счёт подставлен сразу, остаётся вписать сумму
onMounted(() => {
  if (account.value && amount.value === 0) focusAmount();
});

function pick(id: string) {
  trigger('selection');
  secondPart.value = { accountId: id, amount: amount.value };
  focusAmount();
}

function setAmount(value: number) {
  secondPart.value = { accountId: secondPart.value?.accountId ?? null, amount: value };
}
</script>

<template>
  <section aria-label="Второй счёт" :class="cn('mt-3 border-t pb-1 pt-1', LINE)">
    <div :class="cn('flex items-center justify-between text-sm font-semibold', INK)">
      <h3>Второй счёт</h3>
      <button
        type="button"
        aria-label="Убрать второй счёт"
        :class="cn('-mr-3 flex size-11 items-center justify-center rounded-lg', MUTED, FOCUS_RING)"
        @click="secondPart = null"
      >
        <UIcon name="close" size="xs" />
      </button>
    </div>
    <div class="flex flex-wrap gap-2" role="group" aria-label="Счёт для второй части">
      <ChoiceChip
        v-for="candidate in candidates"
        :key="candidate.id"
        :selected="candidate.id === account?.id"
        :color="candidate.color"
        @click="pick(candidate.id)"
      >
        {{ candidate.name }}
      </ChoiceChip>
    </div>
    <template v-if="account">
      <label :class="cn('mt-2.5 flex items-center gap-3 text-sm', MUTED)">
        <span class="flex-1">Сколько с него</span>
        <NumberField
          ref="field"
          :model-value="amount"
          :max-decimals="inputDecimalsFor(currency)"
          :class="cn(FIELD, 'w-37 text-right font-semibold')"
          @update:model-value="setAmount"
        />
      </label>
      <PaymentSplitBar class="mb-2 mt-3" :segments="segments" />
      <p v-if="isTooMuch" role="alert" :class="cn('text-body-sm', WARNING)">
        Введите меньше {{ money(total) }}
      </p>
      <template v-else>
        <p v-for="part in forecasts" :key="part.id" :class="cn('text-body-sm tabular-nums', MUTED)">
          {{ part.name }}
          <b :class="cn('font-semibold', INK)">{{ part.spent }}</b>
          <span :class="cn(part.isShort && WARNING)">{{ `, ${part.rest}` }}</span>
        </p>
      </template>
    </template>
  </section>
</template>
