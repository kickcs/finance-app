<script setup lang="ts">
import { computed } from 'vue';
import type { ImportDraft } from '../model/importDraft';
import { reviewRows } from '../model/reviewRows';
import { injectImportReview } from '../model/useImportReview';
import ActionChip from './ActionChip.vue';

/** «Чек», «Разделить», «В долг» — общие для строки инбокса и полного экрана. */
const props = defineProps<{ draft: ImportDraft }>();

const review = injectImportReview();
const { open: openSheet } = review.sheets;

const rows = computed(() => reviewRows(props.draft.reviewType, props.draft.hasDebtAssign));

const splitLabel = computed(() => {
  const { participants, isIncluded } = props.draft.split.splitData;
  return props.draft.hasSplit
    ? `Разделено на ${participants.length + (isIncluded ? 1 : 0)}`
    : 'Разделить';
});
// Операция записана, а долги участников нет: повтор ждёт исправленного разделения.
const canEditSplit = computed(() => {
  const { record, status, hasSplit } = props.draft;
  if (status !== 'idle') return false;
  return !record || (record.kind === 'transaction' && hasSplit && !record.splitDebtsCreated);
});

const debtLabel = computed(() => {
  if (!props.draft.hasDebtAssign) return 'В долг';
  const { personName, fee } = props.draft.debtAssign;
  return `Долг: ${personName}${fee > 0 ? ' и комиссия' : ''}`;
});
</script>

<template>
  <slot name="before" />

  <ActionChip
    icon="document_scanner"
    label="Чек"
    :disabled="draft.isLocked"
    @click="review.scanReceipt(draft)"
  />

  <ActionChip
    v-if="rows.split"
    icon="group"
    :label="splitLabel"
    :active="draft.hasSplit"
    :disabled="!canEditSplit"
    reset-label="Сбросить разделение"
    @click="openSheet('split', draft)"
    @reset="draft.split.setEnabled(false)"
  />

  <ActionChip
    v-if="draft.debtDirection && !draft.hasSplit && !draft.formData.secondPart"
    icon="volunteer_activism"
    :label="debtLabel"
    :active="draft.hasDebtAssign"
    :disabled="draft.isLocked"
    reset-label="Сбросить пометку долга"
    @click="openSheet('debt', draft)"
    @reset="draft.resetDebtAssign()"
  />

  <slot name="after" />
</template>
