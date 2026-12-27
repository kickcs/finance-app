<script setup lang="ts">
import { computed, useId } from 'vue';
import { UIcon } from '@/shared/ui/icon';
import { IconBadge } from '@/shared/ui/icon-badge';
import { USpinner } from '@/shared/ui/spinner';
import { cn } from '@/shared/lib/utils';
import { transferFee } from '@/features/add-transaction/model/transferFee';
import type { RepaymentGroup } from '../model/debtRepayment';
import type { ImportDraft } from '../model/importDraft';
import { amountLabel, importTimeLabel, importTitle } from '../model/importLabels';
import type { QuestionKind } from '../model/triage';
import { injectImportReview } from '../model/useImportReview';
import ActionChip from './ActionChip.vue';
import DraftActions from './DraftActions.vue';
import DraftFields from './DraftFields.vue';
import ImportQuestion from './ImportQuestion.vue';
import './unfold.css';

const props = defineProps<{
  draft: ImportDraft;
  /** Незакрытый вопрос; без него операцию можно записать прямо из строки. */
  question: QuestionKind | null;
  expanded: boolean;
  /** Почему операция не записалась. */
  failure: string;
}>();

const emit = defineEmits<{
  toggle: [];
  record: [];
  repay: [group: RepaymentGroup];
}>();

const review = injectImportReview();
const detailsId = useId();

const title = computed(() => importTitle(props.draft.item));
const category = computed(() => review.categoryOf(props.draft));
const isIncome = computed(() => props.draft.type === 'income');

const DEBT_BADGES = {
  given: { icon: 'handshake', bgClass: 'bg-debt-given-light', iconClass: 'text-debt-given' },
  taken: { icon: 'handshake', bgClass: 'bg-debt-received-light', iconClass: 'text-debt-received' },
};

const badge = computed(() => {
  if (props.question === 'debt') return DEBT_BADGES[isIncome.value ? 'given' : 'taken'];
  if (props.draft.hasDebtAssign) return DEBT_BADGES[props.draft.debtDirection ?? 'given'];
  if (props.draft.isCashTransfer) {
    return { icon: 'payments', bgClass: 'bg-info-light', iconClass: 'text-info' };
  }
  if (category.value) return { icon: category.value.icon, color: category.value.color };
  return isIncome.value
    ? { icon: 'arrow_downward', bgClass: 'bg-success-light', iconClass: 'text-success' }
    : { icon: 'arrow_upward', bgClass: 'bg-danger-light', iconClass: 'text-danger' };
});

const fee = computed(() => {
  const { formData } = props.draft;
  const value = transferFee(formData);
  return value > 0 ? amountLabel(value, formData.currency, review.baseCurrency.value) : null;
});

/** Готовая строка говорит, куда запишется операция; вопрос — откуда она пришла. */
const subtitle = computed(() => {
  const { item, hasDebtAssign, debtAssign, hasSplit, splitCount } = props.draft;
  const time = importTimeLabel(item);
  if (props.question) return [item.card_mask, time].filter(Boolean).join(', ');
  if (props.draft.isCashTransfer) {
    const account = review.cashAccountOf(props.draft);
    return [account && `На «${account.name}»`, fee.value && `комиссия ${fee.value}`, time]
      .filter(Boolean)
      .join(', ');
  }
  if (hasDebtAssign) return `Долг: ${debtAssign.personName}, ${time}`;
  return [category.value?.name, hasSplit && `разделено на ${splitCount}`, time]
    .filter(Boolean)
    .join(', ');
});

const amount = computed(() => {
  const { formData, isCashTransfer, cashTotal } = props.draft;
  if (formData.amount <= 0) return 'Нет суммы';
  // Деньги не потрачены, поэтому без минуса; сумма — как в сообщении банка.
  if (isCashTransfer) return amountLabel(cashTotal, formData.currency, review.baseCurrency.value);
  return amountLabel(
    isIncome.value ? formData.amount : -formData.amount,
    formData.currency,
    review.baseCurrency.value,
    { showSign: true },
  );
});

const isDone = computed(() => props.draft.status === 'done');
const isSaving = computed(() => props.draft.status === 'saving');
</script>

<template>
  <div class="flex items-center">
    <button
      type="button"
      :aria-expanded="expanded"
      :aria-controls="detailsId"
      :class="
        cn(
          'flex min-w-0 flex-1 items-center gap-3 py-2.5 pl-3 text-left outline-none transition-colors active:bg-surface-light dark:active:bg-surface-dark focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary',
          question ? 'pr-3' : 'pr-1',
        )
      "
      @click="emit('toggle')"
    >
      <IconBadge v-bind="badge" size="md" />
      <span class="min-w-0 flex-1">
        <span
          class="block truncate text-sm font-semibold text-text-primary-light dark:text-text-primary-dark"
        >
          {{ title }}
        </span>
        <span
          class="mt-0.5 block truncate text-xs text-text-tertiary-light dark:text-text-tertiary-dark"
        >
          {{ subtitle }}
        </span>
      </span>
      <span
        :class="
          cn(
            'shrink-0 text-sm font-semibold tabular-nums',
            isIncome ? 'text-success' : 'text-text-primary-light dark:text-text-primary-dark',
            draft.formData.amount <= 0 &&
              'font-normal text-text-tertiary-light dark:text-text-tertiary-dark',
          )
        "
      >
        {{ amount }}
      </span>
    </button>

    <button
      v-if="!question"
      type="button"
      :aria-label="isDone ? `Записано: ${title}` : `Записать: ${title}, ${amount}`"
      :aria-busy="isSaving"
      :disabled="draft.status !== 'idle'"
      class="group flex size-11 shrink-0 items-center justify-center rounded-full outline-none mr-1.5"
      @click="emit('record')"
    >
      <span
        :class="
          cn(
            'flex size-8 items-center justify-center rounded-full transition-transform duration-200 group-active:scale-90 group-focus-visible:ring-2 group-focus-visible:ring-primary motion-reduce:transition-none',
            isDone
              ? 'record-done bg-success text-text-primary-dark'
              : 'inset-ring-[1.5px] inset-ring-border-light text-text-tertiary-light dark:inset-ring-border-dark dark:text-text-tertiary-dark',
          )
        "
      >
        <USpinner v-if="isSaving" size="sm" />
        <UIcon v-else name="check" size="sm" />
      </span>
    </button>
  </div>

  <div v-if="failure && draft.status === 'idle'" class="pb-3 pl-[3.75rem] pr-3 space-y-2">
    <p class="text-body-sm leading-snug text-danger">{{ failure }}</p>
    <ActionChip v-if="!question" icon="refresh" label="Повторить" @click="emit('record')" />
  </div>

  <ImportQuestion
    v-if="question"
    :draft="draft"
    :kind="question"
    class="pb-3 pl-[3.75rem] pr-3"
    @repay="emit('repay', $event)"
  />

  <Transition name="unfold">
    <div v-if="expanded" :id="detailsId" class="unfold">
      <div>
        <div
          class="divide-y divide-dashed divide-border-light border-t border-dashed border-border-light dark:divide-border-dark dark:border-border-dark"
        >
          <DraftFields :draft="draft" nested />
          <div class="flex flex-wrap gap-2 py-3 pl-[3.75rem] pr-3">
            <DraftActions :draft="draft">
              <template #after>
                <ActionChip
                  label="Подробнее"
                  :disabled="draft.status !== 'idle'"
                  @click="review.openFull(draft)"
                />
                <ActionChip
                  tone="danger"
                  label="Отклонить"
                  :disabled="draft.status !== 'idle'"
                  @click="review.sheets.open('dismiss', draft)"
                />
              </template>
            </DraftActions>
          </div>
        </div>
      </div>
    </div>
  </Transition>
</template>

<style scoped>
.record-done {
  animation: record-pop 300ms var(--ease-out-quint);
}
@keyframes record-pop {
  from {
    transform: scale(0.7);
  }
  50% {
    transform: scale(1.15);
  }
}
@media (prefers-reduced-motion: reduce) {
  .record-done {
    animation: none;
  }
}
</style>
