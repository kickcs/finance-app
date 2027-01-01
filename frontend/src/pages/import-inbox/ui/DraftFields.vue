<script setup lang="ts">
import { computed, ref } from 'vue';
import type { DateValue } from '@internationalized/date';
import { Popover, PopoverContent, PopoverTrigger } from '@/shared/ui/primitives/popover';
import { Calendar } from '@/shared/ui/primitives/calendar';
import { operationDay, operationMoment } from '@/shared/lib/date';
import { dateValueToISO, isoToCalendarDate } from '@/shared/lib/date/calendar';
import { formatDate } from '@/shared/lib/format/date';
import type { ImportDraft } from '../model/importDraft';
import { injectImportReview } from '../model/useImportReview';
import ReviewFieldRow from './ReviewFieldRow.vue';

/** Счёт, категория, дата, комментарий — одинаково в строке инбокса и на полном экране. */
const props = defineProps<{ draft: ImportDraft; nested?: boolean }>();

const review = injectImportReview();
const { open: openSheet } = review.sheets;

const accountName = computed(() => {
  const names = [review.accountOf(props.draft)?.name];
  const second = props.draft.formData.secondPart?.accountId;
  if (second) names.push(review.accounts.value.find((a) => a.id === second)?.name);
  return names.filter(Boolean).join(' + ') || null;
});

/** Счета перевода в строке инбокса; на полном экране они в своей панели. */
const cashAccounts = computed(() => {
  if (!props.nested || !props.draft.isCashTransfer) return null;
  return [accountName.value ?? '…', review.cashAccountOf(props.draft)?.name ?? '…'].join(' → ');
});

const calendarOpen = ref(false);
const calendarValue = computed(() => isoToCalendarDate(operationDay(props.draft.formData.date)));

function selectDate(value: DateValue | undefined) {
  if (!value) return;
  const moment = operationMoment(dateValueToISO(value), props.draft.formData.date);
  props.draft.updateField('date', Date.parse(moment));
  calendarOpen.value = false;
}
</script>

<template>
  <ReviewFieldRow
    v-if="draft.rows.account"
    icon="account_balance_wallet"
    label="Счёт"
    :hint="nested ? draft.item.card_mask : undefined"
    :value="accountName"
    :nested="nested"
    :disabled="draft.isLocked"
    @click="openSheet('account', draft)"
  />
  <ReviewFieldRow
    v-if="cashAccounts"
    icon="account_balance_wallet"
    label="Счета"
    :value="cashAccounts"
    nested
    :disabled="draft.isLocked"
    @click="review.openFull(draft)"
  />
  <slot name="after-account" />

  <ReviewFieldRow
    v-if="draft.rows.category"
    icon="sell"
    label="Категория"
    :value="review.categoryOf(draft)?.name"
    :nested="nested"
    :disabled="draft.isLocked"
    @click="openSheet('category', draft)"
  />
  <slot name="after-category" />

  <Popover v-if="draft.rows.date" v-model:open="calendarOpen">
    <PopoverTrigger as-child>
      <ReviewFieldRow
        icon="calendar_today"
        label="Дата"
        :value="formatDate(draft.formData.date, { format: 'short' })"
        :nested="nested"
        :disabled="draft.isLocked"
      />
    </PopoverTrigger>
    <PopoverContent
      align="end"
      side="bottom"
      :side-offset="8"
      :collision-padding="16"
      class="w-auto p-0"
    >
      <Calendar :model-value="calendarValue" locale="ru-RU" @update:model-value="selectDate" />
    </PopoverContent>
  </Popover>

  <ReviewFieldRow
    icon="edit_note"
    label="Комментарий"
    :value="draft.formData.description"
    placeholder="Добавить"
    :nested="nested"
    :disabled="draft.isLocked"
    @click="openSheet('comment', draft)"
  />
</template>
