<script setup lang="ts">
import { ref, watch, computed } from 'vue';
import { UModal, UInput, UButton, UTabs, UIcon } from '@/shared/ui';
import { CategoryChips, useCategories } from '@/entities/category';
import { AccountSelector } from '@/entities/account';
import type { AccountWithBalances } from '@/entities/account';
import {
  formatCurrency,
  getCurrencyLabel,
  inputDecimalsFor,
  toPlainNumberString,
} from '@/shared/lib/format/currency';
import type { Transaction } from '@/shared/api/database.types';
import {
  isDebtRecordOutsideSettlement,
  paymentGroupIds,
  paymentTotal,
  type TransactionUpdates,
} from '@/entities/transaction';
import { useCurrentUser } from '@/shared/lib/hooks/useCurrentUser';
import { SplitParticipantList, useSplitTransactionEdit } from '@/features/split-expense';
import { DEFAULT_CURRENCY } from '@/shared/config/currency';
import { CATEGORY_IDS } from '@/shared/config/categoryIds';
import {
  PaymentPartsEditor,
  buildSecondPartPayload,
  validateSecondPart,
  type SecondPart,
} from '@/features/payment-group';

const props = defineProps<{
  modelValue: boolean;
  transaction: Transaction | null;
  accounts: AccountWithBalances[];
  currency: string;
  isUpdating?: boolean;
  error?: string | null;
  onSave: (updates: TransactionUpdates) => Promise<boolean>;
}>();

const emit = defineEmits<{
  'update:modelValue': [value: boolean];
  saved: [];
  cancel: [];
  delete: [];
}>();

// Get user for categories
const { userId } = useCurrentUser();
const { getCategoriesByType } = useCategories(userId);

// Check if transaction is a transfer or adjustment
const isTransfer = computed(() => props.transaction?.type === 'transfer');
const isAdjustment = computed(() => props.transaction?.type === 'adjustment');
// Начальная позиция — тоже корректировка, но пользователь знает её под своим именем.
const isOpeningPosition = computed(
  () => props.transaction?.category_id === CATEGORY_IDS.OPENING_POSITION,
);

// Запись расчёта по долгу: сумму и тип сервер сверяет с остатком долга, поэтому их не правят отсюда.
const isSettlementRecord = computed(() => !!props.transaction?.settlement_id);

// Прощение, зачёт и отметка отработки денег не двигали: правке они не подлежат, их можно только
// смотреть и удалить вместе с расчётом.
const isSettlementMarker = computed(
  () => isSettlementRecord.value && props.transaction?.is_informational === true,
);

// Долговая запись вне расчёта (например, выдача): управлять ею можно только из «Долгов».
const isDebtRelated = computed(
  () => !!props.transaction && isDebtRecordOutsideSettlement(props.transaction),
);

// Вторая часть — только у обычных расходов и доходов: не у ног долга (debt_id), не у информационных
// и не у записей расчёта (она меняла бы их сумму).
const canHaveSecondPart = computed(
  () =>
    !!props.transaction &&
    !props.transaction.debt_id &&
    !props.transaction.is_informational &&
    !isSettlementRecord.value,
);

type EditType = 'expense' | 'income' | 'transfer';

const type = ref<EditType>('expense');
const amount = ref(0);
const accountId = ref('');
const categoryId = ref('');
const description = ref('');
const date = ref('');
/** Вторая часть оплаты; при ней `amount` — итог операции, а не сумма этой строки. */
const secondPart = ref<SecondPart | null>(null);

// Sync form state with transaction prop
watch(
  () => props.transaction,
  (t) => {
    if (t) {
      const sibling = t.payment_sibling;
      type.value = t.type as EditType;
      amount.value = paymentTotal(t);
      secondPart.value = sibling ? { accountId: sibling.account_id, amount: sibling.amount } : null;
      accountId.value = t.account_id;
      // Категория перевода служебная: расходом или доходом его делают с новой.
      categoryId.value = t.type === 'transfer' ? '' : t.category_id;
      description.value = t.description || '';
      date.value = t.date ? t.date.split('T')[0] : '';
      dateBeforeEdit.value = date.value;
      amountBeforeEdit.value = amount.value;
    }
  },
  { immediate: true },
);

// Split expense editing — only load for non-protected, non-transfer transactions
const {
  hasSplit,
  hasPendingChanges: hasPendingSplitChanges,
  participants: splitParticipants,
  myShare: splitMyShare,
  updateParticipantAmount,
  updateParticipantName,
  addParticipant,
  removeParticipant,
  handleTransactionAmountChange,
  saveChanges: saveSplitChanges,
  reload: reloadSplitDebts,
} = useSplitTransactionEdit(
  // Долги раздельного счёта могут указывать на любую из двух частей оплаты.
  () =>
    props.transaction &&
    !isDebtRelated.value &&
    !isSettlementRecord.value &&
    !isTransfer.value &&
    !isAdjustment.value
      ? paymentGroupIds(props.transaction)
      : [],
  userId,
  () => amount.value,
  () => accountId.value,
  () => props.transaction?.currency ?? DEFAULT_CURRENCY,
);

// Reload split debts on reopen for the same transaction
// (the composable's internal watcher only fires when transactionId changes)
watch(
  () => [props.modelValue, props.transaction?.id ?? null] as const,
  ([open, txId], [wasOpen, prevTxId]) => {
    if (open && !wasOpen && txId && txId === prevTxId) {
      reloadSplitDebts();
    }
  },
);

const showAmountStrategyDialog = ref(false);
const showSplitDeleteConfirm = ref(false);
const isConfirming = ref(false);
const amountBeforeEdit = ref(0);
const dateBeforeEdit = ref('');

function handleAmountInput(value: string | number) {
  amount.value = Number(value) || 0;
}

function checkAmountChange() {
  if (hasSplit.value && amount.value !== amountBeforeEdit.value) {
    showAmountStrategyDialog.value = true;
  }
}

function handleAmountStrategyDismiss(open: boolean) {
  showAmountStrategyDialog.value = open;
  // Revert amount when user dismisses without choosing a strategy
  if (!open) amount.value = amountBeforeEdit.value;
}

function handleAmountStrategy(strategy: 'redistribute' | 'keep') {
  handleTransactionAmountChange(amount.value, strategy);
  amountBeforeEdit.value = amount.value;
  showAmountStrategyDialog.value = false;
}

const openSplitDebtsCount = computed(
  () => splitParticipants.value.filter((p) => !p.isClosed && !p.isNew).length,
);

function handleDelete() {
  if (hasSplit.value && openSplitDebtsCount.value > 0) {
    showSplitDeleteConfirm.value = true;
  } else {
    emit('delete');
  }
}

function confirmSplitDelete() {
  showSplitDeleteConfirm.value = false;
  emit('delete');
}

const tabItems = computed(() => [
  ...(isTransfer.value ? [{ id: 'transfer', label: 'Перевод' }] : []),
  { id: 'expense', label: 'Расход' },
  { id: 'income', label: 'Доход' },
]);

// Вкладка «Перевод» есть только у перевода: на ней правятся комментарий и дата.
const isTransferView = computed(() => type.value === 'transfer');

const transferRoute = computed(() => {
  const t = props.transaction;
  const name = (id: string | null | undefined) =>
    props.accounts.find((a) => a.id === id)?.name ?? 'Счёт';
  return t ? `${name(t.account_id)} → ${name(t.to_account_id)}` : '';
});

// Filter accounts that have a balance in the transaction's currency
const compatibleAccounts = computed(() => {
  const txCurrency = props.transaction?.currency;
  if (!txCurrency) return props.accounts;
  return props.accounts.filter((a) => a.balances.some((b) => b.currency === txCurrency));
});

const categories = computed(() => getCategoriesByType(type.value));

function handleTypeChange(newType: string) {
  type.value = newType as EditType;
  if (type.value === 'transfer') return;
  // Reset category if switching types
  const availableCategories = getCategoriesByType(type.value);
  if (!availableCategories.find((c: { id: string }) => c.id === categoryId.value)) {
    categoryId.value = '';
  }
}

function close() {
  emit('update:modelValue', false);
  emit('cancel');
}

async function confirm() {
  if (isConfirming.value) return;

  // Ensure pending amount change is resolved before saving
  if (hasSplit.value && amount.value !== amountBeforeEdit.value) {
    showAmountStrategyDialog.value = true;
    return;
  }

  isConfirming.value = true;
  try {
    const updates: TransactionUpdates = {
      // Перевод на своей вкладке: деньги не двигаются.
      ...(!isTransferView.value && {
        type: type.value,
        // Первая часть = итог − вторая; убранная пара уходит явным null.
        ...(!isSettlementRecord.value && {
          ...buildSecondPartPayload(amount.value, secondPart.value, props.transaction?.currency),
          ...(!secondPart.value && props.transaction?.payment_sibling && { second_part: null }),
        }),
        account_id: accountId.value,
        category_id: categoryId.value,
      }),
      description: description.value || null,
      // Only send date if user changed it — sending date-only string
      // to a timestamptz column resets the time component to UTC midnight
      ...(date.value !== dateBeforeEdit.value && { date: date.value }),
    };

    const txSuccess = await props.onSave(updates);
    if (!txSuccess) return;

    // Split save is best-effort: transaction is already saved above,
    // so always close the modal regardless of split outcome.
    if (hasSplit.value || hasPendingSplitChanges.value) {
      await saveSplitChanges();
    }

    emit('saved');
  } finally {
    isConfirming.value = false;
  }
}

const isFormValid = computed(() => {
  if (isTransferView.value) return true;
  const baseValid = !!accountId.value && !!categoryId.value && amount.value > 0;
  if (!baseValid) return false;
  if (hasSplit.value && splitMyShare.value < 0) return false;
  if (
    secondPart.value &&
    validateSecondPart({
      total: amount.value,
      primaryAccountId: accountId.value,
      secondPart: secondPart.value,
    })
  ) {
    return false;
  }
  return true;
});
</script>

<template>
  <UModal
    :model-value="modelValue"
    :title="
      isTransferView
        ? 'Перевод'
        : isAdjustment
          ? isOpeningPosition
            ? 'Начальная позиция'
            : 'Коррекция баланса'
          : 'Редактировать'
    "
    @update:model-value="emit('update:modelValue', $event)"
  >
    <!-- Error Message -->
    <div v-if="error" class="mb-4 p-3 rounded-lg bg-danger/10 border border-danger/20">
      <div class="flex gap-2">
        <UIcon name="error" size="sm" class="text-danger shrink-0" />
        <p class="text-sm text-danger">{{ error }}</p>
      </div>
    </div>

    <!-- Debt-Related Mode: View Only (запись вне расчёта или информационная запись расчёта) -->
    <div v-if="(isDebtRelated || isSettlementMarker) && transaction" class="py-2">
      <div class="text-center mb-4">
        <div
          class="w-12 h-12 mx-auto mb-3 rounded-xl bg-warning-light flex items-center justify-center"
        >
          <UIcon name="account_balance_wallet" size="md" class="text-warning" />
        </div>
        <p class="text-sm text-text-primary-light dark:text-text-primary-dark font-medium mb-0.5">
          Транзакция связана с долгом
        </p>
        <p class="text-xs text-text-tertiary-light dark:text-text-tertiary-dark">
          Управляйте долгом в разделе "Долги"
        </p>
      </div>

      <!-- Transaction Details -->
      <div class="space-y-2 p-3 rounded-lg bg-surface-light dark:bg-surface-dark">
        <div class="flex justify-between items-center">
          <span class="text-xs text-text-secondary-light dark:text-text-secondary-dark">Сумма</span>
          <span class="text-sm font-medium text-text-primary-light dark:text-text-primary-dark">
            {{ formatCurrency(transaction.amount, transaction.currency) }}
          </span>
        </div>
        <div v-if="transaction.description" class="flex justify-between items-center">
          <span class="text-xs text-text-secondary-light dark:text-text-secondary-dark">
            Описание
          </span>
          <span class="text-xs text-text-primary-light dark:text-text-primary-dark">
            {{ transaction.description }}
          </span>
        </div>
      </div>

      <!-- Info -->
      <div class="mt-3 p-2.5 rounded-lg bg-warning-light border border-warning/20">
        <div class="flex gap-1.5">
          <UIcon name="info" size="xs" class="text-warning shrink-0 mt-0.5" />
          <p v-if="isSettlementMarker" class="text-xs text-warning">
            Сумма меняется на экране долга; удаление уберёт весь расчёт
          </p>
          <p v-else class="text-xs text-warning">
            Эту транзакцию нельзя редактировать или удалять напрямую. Перейдите в раздел "Долги" для
            управления.
          </p>
        </div>
      </div>
    </div>

    <!-- Adjustment Mode: Delete Only -->
    <div v-else-if="isAdjustment && transaction" class="py-2">
      <div class="text-center mb-4">
        <div
          class="w-12 h-12 mx-auto mb-3 rounded-xl bg-slate-100 dark:bg-slate-800/30 flex items-center justify-center"
        >
          <UIcon name="balance" size="md" class="text-slate-500" />
        </div>
        <p class="text-sm text-text-primary-light dark:text-text-primary-dark font-medium mb-0.5">
          {{ isOpeningPosition ? 'Это начальная позиция' : 'Это коррекция баланса' }}
        </p>
        <p class="text-xs text-text-tertiary-light dark:text-text-tertiary-dark">
          {{ isOpeningPosition ? 'Её можно только удалить' : 'Коррекции можно только удалить' }}
        </p>
      </div>

      <!-- Adjustment Details -->
      <div class="space-y-2 p-3 rounded-lg bg-surface-light dark:bg-surface-dark">
        <div class="flex justify-between items-center">
          <span class="text-xs text-text-secondary-light dark:text-text-secondary-dark">Сумма</span>
          <span class="text-sm font-medium text-text-primary-light dark:text-text-primary-dark">
            {{ transaction.is_debt_related ? '-' : '+'
            }}{{ formatCurrency(transaction.amount, transaction.currency) }}
          </span>
        </div>
        <div v-if="transaction.description" class="flex justify-between items-center">
          <span class="text-xs text-text-secondary-light dark:text-text-secondary-dark">
            Описание
          </span>
          <span class="text-xs text-text-primary-light dark:text-text-primary-dark">
            {{ transaction.description }}
          </span>
        </div>
      </div>

      <!-- Warning -->
      <div class="mt-3 p-2.5 rounded-lg bg-danger/10 border border-danger/20">
        <div class="flex gap-1.5">
          <UIcon name="warning" size="xs" class="text-danger shrink-0 mt-0.5" />
          <p class="text-xs text-danger">При удалении баланс счёта будет восстановлен</p>
        </div>
      </div>
    </div>

    <!-- Regular Edit Mode (expense/income; перевод — комментарий и дата либо смена типа) -->
    <div v-else-if="transaction" class="space-y-4">
      <!-- Type Tabs -->
      <UTabs
        :model-value="type"
        :items="tabItems"
        :disabled="isSettlementRecord"
        @update:model-value="handleTypeChange"
      />

      <div
        v-if="isTransferView"
        class="space-y-2 p-3 rounded-lg bg-surface-light dark:bg-surface-dark"
      >
        <div class="flex justify-between items-center gap-3">
          <span class="text-xs text-text-secondary-light dark:text-text-secondary-dark">Счета</span>
          <span
            class="truncate text-sm font-medium text-text-primary-light dark:text-text-primary-dark"
          >
            {{ transferRoute }}
          </span>
        </div>
        <div class="flex justify-between items-center">
          <span class="text-xs text-text-secondary-light dark:text-text-secondary-dark">
            Списание
          </span>
          <span class="text-sm font-medium text-text-primary-light dark:text-text-primary-dark">
            {{ formatCurrency(transaction.amount, transaction.currency) }}
          </span>
        </div>
        <div
          v-if="transaction.to_amount && transaction.to_currency"
          class="flex justify-between items-center"
        >
          <span class="text-xs text-text-secondary-light dark:text-text-secondary-dark">
            Зачисление
          </span>
          <span class="text-sm font-medium text-text-primary-light dark:text-text-primary-dark">
            {{ formatCurrency(transaction.to_amount, transaction.to_currency) }}
          </span>
        </div>
      </div>

      <template v-else>
        <!-- Account Selector -->
        <AccountSelector
          :accounts="compatibleAccounts"
          :selected-id="accountId"
          label="Счёт"
          @select="accountId = $event"
        />

        <!-- Amount -->
        <div class="space-y-2">
          <UInput
            :model-value="toPlainNumberString(amount)"
            :label="secondPart ? 'Сумма операции' : 'Сумма'"
            placeholder="0"
            variant="currency"
            type="number"
            :max-decimals="inputDecimalsFor(transaction!.currency)"
            :suffix="getCurrencyLabel(transaction!.currency)"
            :disabled="isSettlementRecord"
            @update:model-value="handleAmountInput($event)"
            @blur="checkAmountChange"
            @keydown.enter="checkAmountChange"
          />
          <p
            v-if="isSettlementRecord"
            class="text-xs text-text-tertiary-light dark:text-text-tertiary-dark"
          >
            Сумму платежа по долгу меняют отменой расчёта на экране долга
          </p>
          <PaymentPartsEditor
            v-if="canHaveSecondPart"
            v-model="secondPart"
            :accounts="compatibleAccounts"
            :primary-account-id="accountId"
            :currency="transaction!.currency"
            :total="amount"
          />
        </div>

        <!-- Category Chips -->
        <CategoryChips
          :categories="categories"
          :selected-id="categoryId"
          :rows="type === 'expense' ? 4 : 2"
          label="Категория"
          @select="categoryId = $event"
        />
      </template>

      <!-- Description & Date Row -->
      <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <UInput v-model="description" label="Комментарий" placeholder="Описание..." />
        <UInput v-model="date" label="Дата" type="date" />
      </div>

      <!-- Split Section -->
      <div v-if="hasSplit" class="border-t border-border-light dark:border-border-dark pt-4">
        <SplitParticipantList
          :participants="splitParticipants"
          :my-share="splitMyShare"
          :currency="transaction!.currency"
          editable
          @update-amount="updateParticipantAmount"
          @update-name="updateParticipantName"
          @remove="removeParticipant"
          @add="addParticipant"
        />
      </div>
    </div>

    <!-- Amount Change Strategy Dialog -->
    <UModal
      :model-value="showAmountStrategyDialog"
      title="Сумма изменена"
      @update:model-value="handleAmountStrategyDismiss"
    >
      <p class="text-sm text-text-secondary-light dark:text-text-secondary-dark mb-4">
        Вы изменили общую сумму транзакции. Как распределить изменение между участниками?
      </p>
      <template #actions>
        <div class="flex gap-2 w-full">
          <UButton variant="secondary" size="sm" full-width @click="handleAmountStrategy('keep')">
            Оставить доли
          </UButton>
          <UButton
            variant="primary"
            size="sm"
            full-width
            @click="handleAmountStrategy('redistribute')"
          >
            Перераспределить
          </UButton>
        </div>
      </template>
    </UModal>

    <!-- Split Delete Confirmation Dialog -->
    <UModal
      :model-value="showSplitDeleteConfirm"
      title="Удалить транзакцию?"
      @update:model-value="showSplitDeleteConfirm = $event"
    >
      <p class="text-sm text-text-secondary-light dark:text-text-secondary-dark mb-2">
        У этой транзакции есть {{ openSplitDebtsCount }} открытых долгов из раздельного счёта.
      </p>
      <p class="text-sm text-danger">
        При удалении транзакции связанные долги останутся. Управляйте ими в разделе "Долги".
      </p>
      <template #actions>
        <div class="flex gap-2 w-full">
          <UButton variant="secondary" size="sm" full-width @click="showSplitDeleteConfirm = false">
            Отмена
          </UButton>
          <UButton variant="danger" size="sm" full-width @click="confirmSplitDelete">
            Удалить
          </UButton>
        </div>
      </template>
    </UModal>

    <template #actions>
      <!-- Debt-Related Actions: Close Only -->
      <div v-if="isDebtRelated" class="flex gap-2 w-full">
        <UButton variant="secondary" size="sm" full-width @click="close">Закрыть</UButton>
      </div>

      <!-- Marker/Adjustment Actions: Close or Cancel + Delete (у маркера уйдёт весь расчёт) -->
      <div v-else-if="isSettlementMarker || isAdjustment" class="flex gap-2 w-full">
        <UButton variant="secondary" size="sm" full-width @click="close">
          {{ isSettlementMarker ? 'Закрыть' : 'Отмена' }}
        </UButton>
        <UButton
          variant="danger"
          size="sm"
          full-width
          :data-testid="isSettlementMarker ? 'delete-settlement-record-btn' : undefined"
          @click="handleDelete()"
        >
          <UIcon name="delete" size="xs" class="mr-1" />
          Удалить
        </UButton>
      </div>

      <!-- Regular Actions: Delete + Cancel + Save -->
      <div v-else class="flex gap-2 w-full">
        <UButton
          variant="ghost"
          size="sm"
          class="!text-danger shrink-0"
          aria-label="Удалить"
          @click="handleDelete()"
        >
          <UIcon name="delete" size="sm" />
        </UButton>
        <UButton variant="secondary" size="sm" full-width @click="close">Отмена</UButton>
        <UButton
          variant="primary"
          size="sm"
          full-width
          :loading="isUpdating || isConfirming"
          :disabled="!isFormValid"
          @click="confirm"
        >
          Сохранить
        </UButton>
      </div>
    </template>
  </UModal>
</template>
