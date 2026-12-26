<script setup lang="ts">
import { computed } from 'vue';
import { UIcon } from '@/shared/ui/icon';
import { useIsDesktop } from '@/shared/lib/platform/useIsDesktop';
import { getCurrencySymbol } from '@/shared/lib/format/currency';
import TransferTicket from '@/entities/crypto/ui/ticket/TransferTicket.vue';
import TicketAmount from '@/entities/crypto/ui/ticket/TicketAmount.vue';
import RateSeam from '@/entities/crypto/ui/ticket/RateSeam.vue';
import { TICKET_LEG_LABEL } from '@/entities/crypto/ui/ticket/ticketBackdrop';
import SourceAccountChip from '@/features/add-crypto/ui/SourceAccountChip.vue';
import CryptoReceivedLeg from '@/features/add-crypto/ui/CryptoReceivedLeg.vue';
import type { ImportDraft } from '../model/importDraft';
import type { ImportCryptoPurchase } from '../model/useImportCryptoPurchase';
import { injectImportReview } from '../model/useImportReview';

/** Билет «ушло с карты → пришло на место» вместо хиро-суммы. */
const props = defineProps<{
  draft: ImportDraft;
  purchase: ImportCryptoPurchase;
  currency: string;
  sourceLine: string;
}>();

const { accounts } = injectImportReview();
// Вырезы билета закрашены фоном под ним; на десктопе билет лежит на карточке.
const isDesktop = useIsDesktop();

// Поля билета живут в черновике: пишем через сеттеры композабла, а не в пропс.
const { sent, place, coin, received, seam, note, otherName, usdEstimate, suggestions } =
  props.purchase;

const onlyCurrency = computed(() => (props.draft.needsManualAmount ? null : props.currency));

function selectSource(accountId: string, currency: string) {
  props.draft.updateField('accountId', accountId);
  props.draft.updateField('currency', currency);
}
</script>

<template>
  <div class="space-y-3">
    <TransferTicket :backdrop="isDesktop ? 'sheet' : 'page'">
      <template #top>
        <div :class="TICKET_LEG_LABEL">
          Ушло с
          <SourceAccountChip
            :accounts="accounts"
            :account-id="draft.formData.accountId"
            :currency="currency"
            :only-currency="onlyCurrency"
            :disabled="draft.isLocked"
            @select="selectSource"
          />
        </div>
        <div data-testid="crypto-sent">
          <TicketAmount
            v-model:amount="sent"
            :currency="currency"
            :unit="getCurrencySymbol(currency)"
            label="Списано"
            :readonly="!draft.needsManualAmount || draft.isLocked"
            :autofocus="draft.needsManualAmount"
          />
        </div>
        <p
          v-if="sourceLine"
          class="mt-0.5 text-xs leading-snug text-text-tertiary-light dark:text-text-tertiary-dark"
        >
          {{ sourceLine }}
        </p>
      </template>

      <template #seam>
        <RateSeam v-bind="seam" />
      </template>

      <template #bottom>
        <CryptoReceivedLeg
          v-model:place="place"
          v-model:coin="coin"
          v-model:received="received"
          label="Пришло на"
          :accounts="accounts"
          :other-name="otherName"
          :suggestions="suggestions"
          :estimate="usdEstimate"
          :disabled="draft.isLocked"
        />
      </template>
    </TransferTicket>

    <p
      v-if="note"
      class="flex items-start gap-1.5 px-1 text-xs leading-snug text-text-secondary-light dark:text-text-secondary-dark"
      data-testid="crypto-place-note"
    >
      <UIcon name="account_balance_wallet" size="xs" class="mt-0.5 shrink-0 text-primary" />
      {{ note }}
    </p>
  </div>
</template>
