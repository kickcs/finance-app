<script setup lang="ts">
import { computed, nextTick, watch } from 'vue';
import { UOverlay } from '@/shared/ui/overlay';
import { UButton } from '@/shared/ui/button';
import { useCurrentUser } from '@/shared/lib/hooks/useCurrentUser';
import type { AccountWithBalances } from '@/entities/account';
import CryptoCoinChip from '@/entities/crypto/ui/CryptoCoinChip.vue';
import TransferTicket from '@/entities/crypto/ui/ticket/TransferTicket.vue';
import TicketAmount from '@/entities/crypto/ui/ticket/TicketAmount.vue';
import RateSeam from '@/entities/crypto/ui/ticket/RateSeam.vue';
import { TICKET_LEG_LABEL } from '@/entities/crypto/ui/ticket/ticketBackdrop';
import { useExchangeForm } from '../model/useExchangeForm';
import QuickShareButtons from './QuickShareButtons.vue';

/** Обмен монет внутри места: билет «отдал → получил» на одном счёте. */
const props = defineProps<{
  modelValue: boolean;
  account: AccountWithBalances;
}>();

const emit = defineEmits<{ 'update:modelValue': [value: boolean] }>();

const open = computed({
  get: () => props.modelValue,
  set: (value: boolean) => emit('update:modelValue', value),
});

const { userId } = useCurrentUser();
const form = useExchangeForm(userId, () => props.account);
const {
  sent,
  received,
  isSubmitting,
  gaveCode,
  gaveCoin,
  gaveOptions,
  gaveDetails,
  availableLine,
  gotCoin,
  gotSuggestions,
  seam,
  canSubmit,
  usdEstimate,
} = form;

/** Поле количества до выбора монеты всё равно принимает 8 знаков, как у любой монеты. */
const ANY_COIN = 'CG:';

watch(
  open,
  (isOpen) => {
    if (isOpen) form.reset();
    else nextTick(() => form.reset());
  },
  { immediate: true },
);

async function handleSubmit() {
  if (await form.submit()) open.value = false;
}
</script>

<template>
  <UOverlay v-model="open" title="Обмен" fill>
    <template #action>
      <UButton
        type="button"
        variant="primary"
        size="sm"
        :loading="isSubmitting"
        :disabled="!canSubmit"
        data-testid="exchange-submit"
        @click="handleSubmit"
      >
        Обменять
      </UButton>
    </template>

    <TransferTicket backdrop="sheet">
      <template #top>
        <div :class="TICKET_LEG_LABEL">
          Отдал
          <span
            class="ml-auto whitespace-nowrap tabular-nums text-text-tertiary-light dark:text-text-tertiary-dark"
            data-testid="exchange-available"
          >
            {{ availableLine }}
          </span>
        </div>
        <div data-testid="exchange-sent">
          <TicketAmount v-model:amount="sent" :currency="gaveCode ?? ANY_COIN" label="Отдал">
            <template #suffix>
              <CryptoCoinChip
                :model-value="gaveCoin"
                :suggestions="gaveOptions"
                :details="gaveDetails"
                list-only
                sheet-title="Что отдали"
                @update:model-value="form.selectGave"
              />
            </template>
          </TicketAmount>
        </div>
        <QuickShareButtons :disabled="!gaveCode" @pick="form.applyShare" />
      </template>

      <template #seam>
        <RateSeam v-bind="seam" />
      </template>

      <template #bottom>
        <div :class="TICKET_LEG_LABEL">Получил</div>
        <div data-testid="exchange-received">
          <TicketAmount
            v-model:amount="received"
            :currency="gotCoin?.code ?? ANY_COIN"
            label="Получил"
          >
            <template #suffix>
              <CryptoCoinChip
                :model-value="gotCoin"
                :suggestions="gotSuggestions"
                :exclude="gaveCode"
                sheet-title="Что получили"
                @update:model-value="form.selectGot"
              />
            </template>
          </TicketAmount>
        </div>
        <p
          class="mt-0.5 min-h-4 text-xs text-text-tertiary-light dark:text-text-tertiary-dark"
          data-testid="exchange-estimate"
        >
          {{ usdEstimate }}
        </p>
      </template>
    </TransferTicket>
  </UOverlay>
</template>
