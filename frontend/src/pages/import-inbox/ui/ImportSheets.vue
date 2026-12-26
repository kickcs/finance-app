<script lang="ts">
import { lazyComponent } from '@/shared/lib/lazyComponent';

// Лоадер создаём в module scope, чтобы он не захватывал setup компонента.
const SplitExpenseDrawer = lazyComponent(
  () => import('@/features/split-expense/ui/SplitExpenseDrawer.vue'),
);
</script>

<script setup lang="ts">
import { computed, watch } from 'vue';
import { ConfirmDeleteModal } from '@/shared/ui/confirm-delete-modal';
import { useLazyMount } from '@/shared/lib/hooks/useLazyMount';
import { AccountPickerSheet } from '@/entities/account';
import { CategoryPickerSheet } from '@/entities/category';
import { usePeople } from '@/entities/person';
import { useHashtags } from '@/entities/transaction';
import type { ImportDraft } from '../model/importDraft';
import { injectImportReview } from '../model/useImportReview';
import type { SheetKind } from '../model/useReviewSheets';
import CafeThresholdSheet from './CafeThresholdSheet.vue';
import CommentSheet from './CommentSheet.vue';
import DebtAssignSheet from './DebtAssignSheet.vue';

/** Шторки разбора: одни на экран, открываются для операции из `review.sheets.target`. */
const props = defineProps<{
  /** На полном экране валюта на виду, и счёт в другой валюте выбирают осознанно. */
  anyCurrency?: boolean;
}>();
const emit = defineEmits<{ dismiss: [draft: ImportDraft] }>();

const review = injectImportReview();
const { openKind, target, close } = review.sheets;

const { people, createPerson } = usePeople(review.userId);
const { hashtags } = useHashtags(review.userId);

const splitMounted = useLazyMount(() => openKind.value === 'split');
// Сама шторка включает разделение по смене `open`, а при первом открытии монтируется уже открытой.
watch(openKind, (kind) => {
  if (kind === 'split') target.value?.split.setEnabled(true);
});

const accounts = computed(() => {
  if (!target.value || props.anyCurrency) return review.accounts.value;
  return review.accountsFor(target.value);
});

/** Шторка закрывает только себя: пока она уезжает, могла открыться следующая. */
function setOpen(kind: SheetKind, open: boolean) {
  if (!open && openKind.value === kind) close();
}

function selectAccount(accountId: string) {
  const account = review.accounts.value.find((a) => a.id === accountId);
  if (account) target.value?.selectAccount(account);
}

function selectCategory(categoryId: string) {
  target.value?.updateField('categoryId', categoryId);
  close();
}

function dismiss() {
  close();
  if (target.value) emit('dismiss', target.value);
}
</script>

<template>
  <CafeThresholdSheet
    :open="openKind === 'threshold'"
    @update:open="setOpen('threshold', $event)"
  />

  <ConfirmDeleteModal
    :model-value="openKind === 'dismiss'"
    title="Отклонить импорт?"
    warning-text="Операция будет убрана из инбокса и не попадёт в историю."
    confirm-label="Отклонить"
    @update:model-value="setOpen('dismiss', $event)"
    @confirm="dismiss"
  />

  <template v-if="target">
    <AccountPickerSheet
      :open="openKind === 'account'"
      :accounts="accounts"
      :selected-id="target.formData.accountId"
      @update:open="setOpen('account', $event)"
      @select="selectAccount"
    />

    <CategoryPickerSheet
      :open="openKind === 'category'"
      :categories="review.categoriesFor(target)"
      :selected-id="target.formData.categoryId"
      @update:open="setOpen('category', $event)"
      @select="selectCategory"
    />

    <CommentSheet
      :open="openKind === 'comment'"
      :model-value="target.formData.description"
      :hashtags="hashtags"
      @update:open="setOpen('comment', $event)"
      @update:model-value="target.updateField('description', $event)"
    />

    <DebtAssignSheet
      :open="openKind === 'debt'"
      :state="target.debtAssign"
      :direction="target.debtDirection ?? 'given'"
      :total-amount="target.formData.amount"
      :currency="target.formData.currency"
      :people="people"
      :debts="review.debts.value"
      @update:open="setOpen('debt', $event)"
      @apply="target.applyDebtAssign($event)"
      @save-person="createPerson({ name: $event })"
    />

    <SplitExpenseDrawer
      v-if="splitMounted"
      :open="openKind === 'split'"
      :total-amount="target.formData.amount"
      :currency="target.formData.currency"
      :split-data="target.split.splitData"
      :validation-error="target.split.validationError"
      @update:open="setOpen('split', $event)"
      @add-participant="target.split.addParticipant"
      @remove-participant="target.split.removeParticipant"
      @update-participant-amount="target.split.updateParticipantAmount"
      @set-method="target.split.setMethod"
      @set-my-share="target.split.setMyShare"
      @set-is-included="target.split.setIsIncluded"
      @set-enabled="target.split.setEnabled"
    />
  </template>
</template>
