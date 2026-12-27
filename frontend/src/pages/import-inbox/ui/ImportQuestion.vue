<script setup lang="ts">
import { computed, ref, useId } from 'vue';
import { UButton } from '@/shared/ui/button';
import { UInput } from '@/shared/ui/input';
import { getCurrencySymbol } from '@/shared/lib/format/currency';
import { cn } from '@/shared/lib/utils';
import { thresholdAmount } from '../model/cafeSplit';
import {
  debtsCountLabel,
  repaymentDifferenceLabel,
  type RepaymentGroup,
} from '../model/debtRepayment';
import type { ImportDraft } from '../model/importDraft';
import { amountLabel } from '../model/importLabels';
import type { QuestionKind } from '../model/triage';
import { injectImportReview } from '../model/useImportReview';
import ActionChip from './ActionChip.vue';

/** Один вопрос об операции и ответы кнопками. */
const props = defineProps<{ draft: ImportDraft; kind: QuestionKind }>();
const emit = defineEmits<{ repay: [group: RepaymentGroup] }>();

const review = injectImportReview();
const { open: openSheet } = review.sheets;

/** Больше вариантов на 360px не помещается в две строки. */
const MAX_CHOICES = 4;

const questionId = useId();
const disabled = computed(() => props.draft.isLocked);
const isIncome = computed(() => props.draft.type === 'income');

// Проведённый платёж убирает долг из кэша раньше, чем строка сложится, — вопрос меняться не должен.
const match = computed<RepaymentGroup | null>(
  (previous) => review.repaymentMatchOf(props.draft) ?? previous ?? null,
);
const isOwedToMe = computed(() => match.value?.debtType === 'given');
const difference = computed(() => (match.value ? repaymentDifferenceLabel(match.value) : null));

const accounts = computed(() =>
  props.kind === 'cash' ? review.cashAccountsFor(props.draft) : review.accountsFor(props.draft),
);

const question = computed<{ lead: string; rest?: string }>(() => {
  switch (props.kind) {
    case 'amount':
      return {
        lead: 'Сколько?',
        rest: props.draft.needsManualAmount
          ? 'Банк не прислал сумму.'
          : 'Банк отменил всю сумму. Если платежа не было, отклоните операцию.',
      };
    case 'account':
      if (accounts.value.length === 0) {
        return {
          lead: isIncome.value ? 'На какой счёт?' : 'С какого счёта?',
          rest: `Ни на одном нет валюты ${props.draft.formData.currency}.`,
        };
      }
      return { lead: isIncome.value ? 'На какой счёт?' : 'С какого счёта?' };
    case 'cash':
      return { lead: 'Куда положили наличные?' };
    case 'debt':
      return { lead: debtStatement(), rest: 'Это возврат?' };
    case 'p2p':
      return { lead: 'Куда ушли деньги?' };
    case 'cafe':
      return { lead: 'Платили за других?' };
    default:
      return { lead: 'Что это было?' };
  }
});

function debtStatement(): string {
  if (!match.value) return '';
  const { personName, totalRemaining, currency, debts } = match.value;
  const amount = amountLabel(totalRemaining, currency, review.baseCurrency.value);
  const count = debts.length > 1 ? ` (${debtsCountLabel(debts.length)})` : '';
  return `${personName} ${isOwedToMe.value ? 'должен вам' : 'ждёт от вас'} ${amount}${count}.`;
}

const amount = ref<number | ''>('');
function saveAmount() {
  if (typeof amount.value === 'number' && amount.value > 0) props.draft.setAmount(amount.value);
}

const thresholdLabel = computed(() =>
  review.cafeThreshold.value === null
    ? null
    : `Спрашивать от ${thresholdAmount(review.cafeThreshold.value, review.baseCurrency.value)}`,
);

/** Перевод и покупку крипты заполняют на полном экране. */
function continueAs(type: 'transfer' | 'crypto') {
  props.draft.pickType(type);
  review.openFull(props.draft);
}
</script>

<template>
  <div role="group" :aria-labelledby="questionId" class="space-y-2" :data-question="kind">
    <p
      :id="questionId"
      class="text-body-sm leading-snug text-text-secondary-light dark:text-text-secondary-dark"
    >
      <b class="font-semibold text-text-primary-light dark:text-text-primary-dark">
        {{ question.lead }}
      </b>
      {{ question.rest }}
      <span
        v-if="kind === 'debt' && difference"
        :class="
          cn(
            'block',
            isOwedToMe
              ? 'text-debt-given-text dark:text-debt-given'
              : 'text-debt-received-text dark:text-debt-received',
          )
        "
      >
        {{ difference }}
      </span>
    </p>

    <form v-if="kind === 'amount'" class="flex items-center gap-2" @submit.prevent="saveAmount">
      <UInput
        v-model="amount"
        variant="currency"
        size="sm"
        placeholder="0"
        :suffix="getCurrencySymbol(draft.formData.currency)"
        :disabled="disabled"
        :aria-labelledby="questionId"
      />
      <UButton type="submit" variant="primary" size="lg" :disabled="disabled || !amount">
        Готово
      </UButton>
    </form>

    <div v-else class="flex flex-wrap gap-2">
      <template v-if="kind === 'account'">
        <ActionChip
          v-for="account in accounts.slice(0, MAX_CHOICES)"
          :key="account.id"
          :label="account.name"
          :disabled="disabled"
          @click="draft.selectAccount(account)"
        />
        <ActionChip
          v-if="accounts.length > MAX_CHOICES"
          label="Все"
          :disabled="disabled"
          @click="openSheet('account', draft)"
        />
        <ActionChip
          v-if="accounts.length === 0"
          label="Открыть полностью"
          :disabled="disabled"
          @click="review.openFull(draft)"
        />
      </template>

      <template v-else-if="kind === 'cash'">
        <ActionChip
          v-for="account in accounts.slice(0, MAX_CHOICES)"
          :key="account.id"
          :label="account.name"
          :disabled="disabled"
          @click="draft.selectCashAccount(account)"
        />
        <ActionChip
          v-if="accounts.length > MAX_CHOICES"
          label="Другой счёт"
          :disabled="disabled"
          @click="review.openFull(draft)"
        />
        <ActionChip label="Это расход" :disabled="disabled" @click="draft.pickType('expense')" />
      </template>

      <template v-else-if="kind === 'debt'">
        <ActionChip
          tone="primary"
          :label="isOwedToMe ? 'Да, вернул долг' : 'Да, возвращаю долг'"
          :disabled="disabled"
          @click="match && emit('repay', match)"
        />
        <ActionChip
          :label="isOwedToMe ? 'Нет, это доход' : 'Нет, это расход'"
          :disabled="disabled"
          @click="draft.answer('notRepayment')"
        />
      </template>

      <template v-else-if="kind === 'p2p'">
        <ActionChip label="На свой счёт" :disabled="disabled" @click="continueAs('transfer')" />
        <ActionChip label="Купил криптовалюту" :disabled="disabled" @click="continueAs('crypto')" />
        <ActionChip label="Дал в долг" :disabled="disabled" @click="openSheet('debt', draft)" />
        <ActionChip label="Расход" :disabled="disabled" @click="draft.answer('plainExpense')" />
      </template>

      <template v-else-if="kind === 'cafe'">
        <ActionChip
          tone="primary"
          label="Только за себя"
          :disabled="disabled"
          @click="draft.answer('onlyMe')"
        />
        <ActionChip label="Разделить" :disabled="disabled" @click="openSheet('split', draft)" />
        <ActionChip label="По чеку" :disabled="disabled" @click="review.scanReceipt(draft)" />
      </template>

      <template v-else>
        <ActionChip
          v-for="category in review.frequentCategoriesFor(draft, MAX_CHOICES)"
          :key="category.id"
          :icon="category.icon"
          :label="category.name"
          :disabled="disabled"
          @click="draft.updateField('categoryId', category.id)"
        />
        <ActionChip label="Все" :disabled="disabled" @click="openSheet('category', draft)" />
      </template>
    </div>

    <button
      v-if="kind === 'cafe' && thresholdLabel"
      type="button"
      class="-my-1 flex min-h-11 items-center rounded-lg text-xs text-text-tertiary-light underline decoration-dotted underline-offset-4 outline-none dark:text-text-tertiary-dark focus-visible:ring-2 focus-visible:ring-primary"
      @click="openSheet('threshold')"
    >
      {{ thresholdLabel }}
    </button>
  </div>
</template>
