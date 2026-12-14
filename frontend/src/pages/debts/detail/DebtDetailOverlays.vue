<script setup lang="ts">
import { DebtActionsSheet } from '@/entities/debt';
import { DeleteDebtModal } from '@/features/delete-debt';
import { ReopenDebtModal } from '@/features/reopen-debt';
import { SettleDebtsSheet } from '@/features/pay-debt';
import { EditDebtDrawer } from '@/features/edit-debt';
import { ShareDebtsDrawer } from '@/features/share-debts';
import { useDebtDetailContext } from '../model/useDebtDetail';

/**
 * Все шторки и модалки одного долга. Экран и десктопная панель подключают её
 * одинаково — состоянием и обработчиками заведует `useDebtDetail`.
 */
const {
  debt,
  accounts,
  currency,
  closingRecords,
  isActionsOpen,
  isEditOpen,
  isDeleteOpen,
  isReopenOpen,
  isShareOpen,
  sharePayload,
  isDeleting,
  isReopening,
  askDelete,
  askReopen,
  confirmDelete,
  confirmReopen,
  togglePrivate,
  openShare,
  title,
  settle,
} = useDebtDetailContext();
const {
  isSheetOpen,
  sheetMode,
  accountId,
  draft,
  debts: openDebts,
  forgive,
  openWork,
  submitPart,
} = settle;
</script>

<template>
  <DebtActionsSheet
    v-if="debt"
    v-model="isActionsOpen"
    :debt="debt"
    @share="openShare"
    @delete="askDelete"
    @reopen="askReopen"
    @forgive="forgive"
    @work="openWork"
    @toggle-private="togglePrivate"
  />

  <ReopenDebtModal
    v-model="isReopenOpen"
    :debt="debt"
    :closing-records="closingRecords"
    :accounts="accounts"
    :is-reopening="isReopening"
    @confirm="confirmReopen"
  />

  <DeleteDebtModal
    v-model="isDeleteOpen"
    :debt="debt"
    :currency="currency"
    :is-deleting="isDeleting"
    @confirm="confirmDelete"
  />

  <SettleDebtsSheet
    v-if="debt"
    v-model="isSheetOpen"
    :mode="sheetMode"
    :debts="openDebts"
    :person-name="title"
    :direction="debt.debt_type"
    :accounts="accounts"
    :account-id="accountId"
    :draft="draft"
    @confirm="submitPart"
  />

  <ShareDebtsDrawer v-model="isShareOpen" :payload="sharePayload" />

  <EditDebtDrawer v-model="isEditOpen" :debt="debt" />
</template>
