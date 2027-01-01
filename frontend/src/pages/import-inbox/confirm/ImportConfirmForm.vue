<script setup lang="ts">
import { computed, onBeforeUnmount, ref } from 'vue';
import { importRecordKey } from '@/entities/imported-transaction';
import { UButton, UIcon, useToast } from '@/shared/ui';
import { HeroAmount, TransferPanel, usePanelState } from '@/features/add-transaction';
import { balanceChanges, forecastBalance } from '@/entities/transaction';
import { PaymentPartsEditor, secondPartCandidates } from '@/features/payment-group';
import { cryptoRecordToast } from '@/features/add-crypto/model/useCryptoRecordSubmit';
import PlaceNameField from '@/features/add-crypto/ui/PlaceNameField.vue';
import { cn } from '@/shared/lib/utils';
import { vSharedElement } from '@/shared/lib/view-transition';
import type { RepaymentGroup } from '../model/debtRepayment';
import type { ImportDraft } from '../model/importDraft';
import { amountLabel, importMomentLabel, importTitle } from '../model/importLabels';
import { REVIEW_TYPE_LABELS } from '../model/reviewRows';
import type { QuestionKind } from '../model/triage';
import { useImportCryptoPurchase } from '../model/useImportCryptoPurchase';
import { injectImportReview } from '../model/useImportReview';
import ActionChip from '../ui/ActionChip.vue';
import DraftActions from '../ui/DraftActions.vue';
import DraftFields from '../ui/DraftFields.vue';
import ImportQuestion from '../ui/ImportQuestion.vue';
import ImportSheets from '../ui/ImportSheets.vue';
import CryptoPurchaseTicket from './CryptoPurchaseTicket.vue';
import DebtRepaymentSheet from './DebtRepaymentSheet.vue';
import TypeSheet from './TypeSheet.vue';
import type { useImportQueue } from './useImportQueue';

const props = defineProps<{
  draft: ImportDraft;
  advanceAfter: ReturnType<typeof useImportQueue>['advanceAfter'];
}>();

const review = injectImportReview();
const { accounts, baseCurrency, userId } = review;
const { toast } = useToast();

const rows = computed(() => props.draft.rows);

// --- Шапка: тип, время, сумма, откуда пришло ----------------------------------
const typeSheetOpen = ref(false);

const occurredAt = computed(() => {
  const { occurred_at } = props.draft.item;
  return occurred_at ? importMomentLabel(occurred_at) : '';
});
/** «ZOOMRAD P2P UZ2HU, *1951» */
const sourceLine = computed(() =>
  [importTitle(props.draft.item), props.draft.item.card_mask].filter(Boolean).join(', '),
);

const { selectedAccount, availableCurrencies, isMultiCurrency, currencySymbol } = usePanelState(
  {
    get formData() {
      return props.draft.formData;
    },
    get accounts() {
      return accounts.value;
    },
  },
  (_event, value) => props.draft.replaceForm(value),
);

/** Записанная операция уже вычтена из остатка — второй раз её не считаем. */
const forecast = computed(() => {
  const { formData, type, isLocked } = props.draft;
  if (!selectedAccount.value || formData.secondPart) return null;
  const changes = isLocked ? [] : balanceChanges({ ...formData, type });
  return forecastBalance(selectedAccount.value, formData.currency, changes);
});

// --- Оплата с двух счетов: долгом и переводом такая операция не бывает ----------
const showSecondPart = computed(() => {
  const { formData, hasDebtAssign } = props.draft;
  if (!rows.value.account || !formData.accountId || hasDebtAssign) return false;
  return (
    !!formData.secondPart ||
    secondPartCandidates(accounts.value, formData.accountId, formData.currency).length > 0
  );
});

// --- Вопрос: счёт, категория и сумма здесь и так на виду ------------------------
const ASKED_HERE = new Set<QuestionKind>(['debt', 'p2p', 'cafe']);
const question = computed<QuestionKind | null>((previous) => {
  if (props.draft.status !== 'idle') return previous ?? null;
  if (rows.value.transferPanel || rows.value.cryptoTicket) return null;
  return review.questionsOf(props.draft).find((kind) => ASKED_HERE.has(kind)) ?? null;
});

// --- Возврат долга, выбранный руками ----------------------------------------------
const repaymentSheetOpen = ref(false);
const repaymentGroups = computed(() => review.repaymentGroupsFor(props.draft));
const canPickRepayment = computed(
  () =>
    repaymentGroups.value.length > 0 &&
    question.value !== 'debt' &&
    !props.draft.formData.secondPart,
);

function repay(group: RepaymentGroup) {
  repaymentSheetOpen.value = false;
  props.advanceAfter(props.draft, async () => (await review.repay(props.draft, group)) === 'done');
}

// --- Покупка криптовалюты ------------------------------------------------------
/** Сумма покупки из уведомления — и валюта его: сменить можно только счёт. */
const cryptoCurrency = computed(() =>
  props.draft.needsManualAmount ? props.draft.formData.currency : props.draft.item.currency,
);
const purchase = useImportCryptoPurchase({
  userId,
  baseCurrency,
  accounts,
  // Счёт списания общий с обычной формой: это одно и то же списание по карте.
  source: () => ({
    accountId: props.draft.formData.accountId,
    currency: cryptoCurrency.value,
  }),
  sent: computed({
    get: () =>
      props.draft.needsManualAmount ? props.draft.formData.amount : props.draft.bankAmount,
    set: (value) => props.draft.updateField('amount', value),
  }),
  ticket: props.draft.cryptoTicket,
  active: () => props.draft.isCrypto,
  recordKey: importRecordKey(props.draft.item.id),
  confirmImported: review.confirmPurchase(props.draft),
});
const { place, otherName } = purchase;

const CRYPTO_PURCHASE_TEXTS = {
  done: 'Покупка записана',
  recorded: 'Покупка записана',
  retry: 'Записать',
  failed: 'Не удалось записать покупку криптовалюты',
};

async function submitPurchase(): Promise<boolean> {
  const { draft } = props;
  const { outcome, result } = await review.recordPurchase(draft, () =>
    purchase.submit(draft.item, {
      userId: userId.value!,
      description: draft.formData.description,
    }),
  );
  if (result) {
    if (result.status === 'failed') {
      console.error('Failed to record crypto purchase:', result.error);
    }
    if (result.status !== 'done' || result.isAsWanted) {
      toast(cryptoRecordToast(result, CRYPTO_PURCHASE_TEXTS));
    }
  } else if (outcome === 'done') {
    toast({ title: CRYPTO_PURCHASE_TEXTS.done, variant: 'success' });
  } else if (outcome === 'unconfirmed') {
    toast(cryptoRecordToast({ status: 'unlinked', error: null }, CRYPTO_PURCHASE_TEXTS));
  }
  return outcome === 'done';
}

// --- Запись и отклонение ----------------------------------------------------------
const isSaving = computed(() => props.draft.status === 'saving');
const canSubmit = computed(() => {
  if (props.draft.isRecorded) return true;
  return props.draft.isCrypto ? purchase.canSubmit.value : props.draft.canRecord;
});

function submit() {
  const { draft } = props;
  props.advanceAfter(draft, async () =>
    draft.isCrypto ? submitPurchase() : (await review.record(draft)) === 'done',
  );
}

function dismiss() {
  props.advanceAfter(props.draft, () => review.dismiss(props.draft));
}

props.draft.enterFullScreen();
onBeforeUnmount(() => props.draft.leaveFullScreen());
</script>

<template>
  <main class="flex-1 overflow-y-auto overscroll-contain">
    <div class="mx-auto max-w-xl space-y-3 px-4 pt-4 pb-4">
      <!-- У покупки криптовалюты сумма в билете. -->
      <section
        v-shared-element="{ id: `import-${draft.item.id}`, part: 'card' }"
        :class="
          cn(
            rows.cryptoTicket
              ? 'px-1'
              : 'rounded-2xl border border-border-light bg-card-light px-3.5 pt-2.5 pb-3 dark:border-border-dark dark:bg-card-dark',
          )
        "
      >
        <div class="flex items-center justify-between gap-2">
          <button
            type="button"
            class="relative flex h-8 items-center gap-1 rounded-lg bg-surface-light px-2.5 text-sm font-medium text-text-primary-light outline-none transition-transform after:absolute after:-inset-1.5 active:scale-95 disabled:opacity-60 dark:bg-surface-dark dark:text-text-primary-dark focus-visible:ring-2 focus-visible:ring-primary"
            :disabled="draft.isLocked"
            data-testid="type-button"
            @click="typeSheetOpen = true"
          >
            {{ REVIEW_TYPE_LABELS[draft.reviewType] }}
            <UIcon
              name="expand_more"
              size="xs"
              class="text-text-tertiary-light dark:text-text-tertiary-dark"
            />
          </button>
          <span
            v-if="occurredAt"
            class="shrink-0 text-xs text-text-tertiary-light dark:text-text-tertiary-dark"
          >
            {{ occurredAt }}
          </span>
        </div>

        <template v-if="!rows.cryptoTicket">
          <HeroAmount
            v-if="!rows.transferPanel"
            class="mt-2 inert:opacity-60"
            :inert="draft.isLocked"
            :amount="draft.formData.amount"
            :currency="draft.formData.currency"
            :currency-symbol="currencySymbol"
            :available-currencies="availableCurrencies"
            :is-multi-currency="isMultiCurrency"
            :forecast="forecast"
            :autofocus="draft.needsManualAmount"
            @update:amount="draft.setAmount($event)"
            @update:currency="draft.updateField('currency', $event)"
          />

          <p
            class="mt-1 text-center text-xs leading-snug text-text-tertiary-light dark:text-text-tertiary-dark"
          >
            {{ sourceLine }}
          </p>
          <p
            v-if="draft.isCashTransfer"
            class="mt-1 text-center text-sm font-medium tabular-nums text-text-primary-light dark:text-text-primary-dark"
            data-testid="cash-amounts"
          >
            Списано {{ amountLabel(draft.cashTotal, draft.formData.currency, baseCurrency) }}, на
            руки
            {{ amountLabel(draft.formData.amount, draft.formData.currency, baseCurrency) }}
          </p>

          <div
            v-if="draft.needsManualAmount"
            class="mt-2.5 flex items-start gap-2 rounded-xl bg-info-light px-3 py-2"
          >
            <UIcon name="info" size="xs" class="mt-0.5 shrink-0 text-info" />
            <p class="text-xs leading-snug text-info">Сумма не распознана — укажите её вручную.</p>
          </div>
        </template>
      </section>

      <ImportQuestion
        v-if="question"
        :draft="draft"
        :kind="question"
        class="rounded-2xl border border-border-light bg-card-light p-3.5 dark:border-border-dark dark:bg-card-dark"
        @repay="repay"
      />

      <CryptoPurchaseTicket
        v-if="rows.cryptoTicket"
        :draft="draft"
        :purchase="purchase"
        :currency="cryptoCurrency"
        :source-line="sourceLine"
      />

      <TransferPanel
        v-if="rows.transferPanel"
        class="inert:opacity-60"
        :inert="draft.isLocked"
        :form-data="draft.formData"
        :accounts="accounts"
        :user-currency="baseCurrency"
        :manual-target="draft.isCashTransfer"
        @update:form-data="draft.replaceForm($event)"
      />

      <section
        class="divide-y divide-border-light overflow-hidden rounded-2xl border border-border-light bg-card-light dark:divide-border-dark dark:border-border-dark dark:bg-card-dark"
      >
        <DraftFields :draft="draft">
          <template #after-account>
            <div
              v-if="showSecondPart"
              class="px-3.5 py-2.5 inert:opacity-60"
              :inert="draft.isLocked"
            >
              <PaymentPartsEditor
                :model-value="draft.formData.secondPart"
                :accounts="accounts"
                :primary-account-id="draft.formData.accountId"
                :currency="draft.formData.currency"
                :total="draft.formData.amount"
                :anchor="draft.secondPartAnchor"
                :primary-fixed="draft.bankAmount"
                :sign="draft.type === 'income' ? 'plus' : 'minus'"
                @update:model-value="draft.updateField('secondPart', $event)"
                @update:total="draft.updateField('amount', $event)"
              />
            </div>
          </template>
          <template #after-category>
            <PlaceNameField
              v-if="rows.cryptoTicket && place?.kind === 'other'"
              v-model="otherName"
              icon="account_balance_wallet"
              :disabled="draft.isLocked"
              class="w-full gap-3 px-3.5 py-3 text-sm font-medium"
            />
          </template>
        </DraftFields>
      </section>

      <div v-if="!rows.cryptoTicket" class="flex flex-wrap gap-2">
        <DraftActions :draft="draft">
          <template #before>
            <ActionChip
              v-if="canPickRepayment"
              icon="handshake"
              label="Возврат долга"
              :disabled="draft.isLocked"
              @click="repaymentSheetOpen = true"
            />
          </template>
        </DraftActions>
      </div>
    </div>
  </main>

  <div
    class="shrink-0 border-t border-border-light bg-background-light pt-3 pb-[calc(0.875rem+var(--safe-area-inset-bottom))] dark:border-border-dark dark:bg-background-dark"
  >
    <div class="mx-auto max-w-xl px-4">
      <p
        v-if="draft.error"
        role="alert"
        data-testid="validation-error"
        class="mb-2 text-xs text-danger"
      >
        {{ draft.error }}
      </p>
      <div class="flex gap-2">
        <UButton
          variant="ghost"
          size="xl"
          class="shrink-0 text-danger"
          :disabled="draft.status !== 'idle'"
          @click="review.sheets.open('dismiss', draft)"
        >
          Отклонить
        </UButton>
        <UButton
          variant="primary"
          size="xl"
          class="flex-1"
          data-testid="submit-btn"
          :loading="isSaving"
          :disabled="!canSubmit"
          @click="submit"
        >
          Записать
        </UButton>
      </div>
    </div>
  </div>

  <DebtRepaymentSheet
    v-model:open="repaymentSheetOpen"
    :groups="repaymentGroups"
    :amount="draft.bankAmount"
    :currency="draft.item.currency"
    @select="repay"
  />

  <!-- Покупкой криптовалюты бывает только списание. -->
  <TypeSheet
    v-model:open="typeSheetOpen"
    :model-value="draft.reviewType"
    :with-crypto="draft.item.type === 'expense'"
    @update:model-value="draft.pickType($event)"
  />

  <ImportSheets any-currency @dismiss="dismiss" />
</template>
