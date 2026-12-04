<script setup lang="ts">
import type { AccountWithBalances } from '@/entities/account';
import type { CryptoCatalogCoin } from '@/entities/crypto';
import CryptoCoinChip from '@/entities/crypto/ui/CryptoCoinChip.vue';
import TicketAmount from '@/entities/crypto/ui/ticket/TicketAmount.vue';
import { TICKET_LEG_LABEL } from '@/entities/crypto/ui/ticket/ticketBackdrop';
import type { PlaceChoice } from '../model/places';
import PlaceChip from './PlaceChip.vue';

/** Нижняя «нога» билета: на какое место пришла криптовалюта, сколько и какая, оценка в USD. */
defineProps<{
  /** «Пришло на», «Лежит на». */
  label: string;
  accounts: AccountWithBalances[];
  /** Название «Другого места»: имя в чипе следует за вводом. */
  otherName?: string;
  /** Выбираются без поиска. */
  suggestions: CryptoCatalogCoin[];
  /** «≈ $10,373 по сегодняшнему курсу»; `null` — оценить нечем. */
  estimate: string | null;
  /** Перевод уже записан: правки повтор не заберёт. */
  disabled?: boolean;
}>();

const place = defineModel<PlaceChoice | null>('place', { required: true });
const coin = defineModel<CryptoCatalogCoin | null>('coin', { required: true });
const received = defineModel<number>('received', { required: true });
</script>

<template>
  <div :class="TICKET_LEG_LABEL">
    {{ label }}
    <PlaceChip v-model="place" :accounts="accounts" :other-name="otherName" :disabled="disabled" />
  </div>
  <div data-testid="add-crypto-received">
    <TicketAmount
      v-model:amount="received"
      :currency="coin?.code"
      crypto
      label="Количество"
      :readonly="disabled"
    >
      <template #suffix>
        <CryptoCoinChip v-model="coin" :suggestions="suggestions" :disabled="disabled" />
      </template>
    </TicketAmount>
  </div>
  <p
    class="mt-0.5 min-h-4 text-xs text-text-tertiary-light dark:text-text-tertiary-dark"
    data-testid="add-crypto-estimate"
  >
    {{ estimate }}
  </p>
</template>
