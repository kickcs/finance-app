<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue';
import { UOverlay } from '@/shared/ui/overlay';
import { UButton } from '@/shared/ui/button';
import { UIcon } from '@/shared/ui/icon';
import { cn } from '@/shared/lib/utils';
import { getCurrencyLabel } from '@/shared/lib/format/currency';
import { useCurrentUser } from '@/shared/lib/hooks/useCurrentUser';
import { useAccounts, type AccountWithBalances } from '@/entities/account';
import CryptoCoinChip from '@/entities/crypto/ui/CryptoCoinChip.vue';
import TransferTicket from '@/entities/crypto/ui/ticket/TransferTicket.vue';
import TicketAmount from '@/entities/crypto/ui/ticket/TicketAmount.vue';
import RateSeam from '@/entities/crypto/ui/ticket/RateSeam.vue';
import { TICKET_LEG_LABEL } from '@/entities/crypto/ui/ticket/ticketBackdrop';
import { useConversionForm } from '../model/useConversionForm';
import { useExchangePairs, type ExchangePair } from '../model/exchangePairs';
import { hasCryptoBalance } from '../model/places';
import QuickShareButtons from './QuickShareButtons.vue';

/**
 * Обмен внутри места: билет «отдал → получил» на одном счёте. Место можно сменить прямо здесь,
 * поэтому шторку открывают и без счёта — с экрана монеты или портфеля.
 */
const props = defineProps<{
  modelValue: boolean;
  /** Место, с которого открыли; без него — то, где больше всего `initialGave`. */
  account?: AccountWithBalances | null;
  /** Валюта «Отдал» при открытии: экран монеты начинает обмен с неё. */
  initialGave?: string | null;
}>();

const emit = defineEmits<{ 'update:modelValue': [value: boolean] }>();

const open = computed({
  get: () => props.modelValue,
  set: (value: boolean) => emit('update:modelValue', value),
});

const { userId } = useCurrentUser();
const { accounts } = useAccounts(userId);
const { pairs: recentPairs, remember } = useExchangePairs();

const places = computed(() => accounts.value.filter(hasCryptoBalance));
const pickedPlaceId = ref<string | null>(null);

function holdingOf(account: AccountWithBalances, code: string): number {
  return account.balances.find((b) => b.currency === code)?.balance ?? 0;
}

const place = computed<AccountWithBalances | null>(() => {
  const list = places.value;
  const picked = list.find((a) => a.id === pickedPlaceId.value);
  if (picked) return picked;
  if (props.account) return props.account;
  const code = props.initialGave;
  if (code) {
    const richest = [...list].sort((a, b) => holdingOf(b, code) - holdingOf(a, code))[0];
    if (richest && holdingOf(richest, code) > 0) return richest;
  }
  return list[0] ?? null;
});

const form = useConversionForm(userId, place, {
  initialGave: () => props.initialGave,
  recentPairs: recentPairs,
});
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
  pairs,
  seam,
  canSubmit,
  usdEstimate,
} = form;

watch(
  open,
  (isOpen) => {
    if (isOpen) {
      pickedPlaceId.value = null;
      form.reset();
    } else nextTick(() => form.reset());
  },
  { immediate: true },
);

function selectPlace(id: string) {
  if (id === place.value?.id) return;
  pickedPlaceId.value = id;
  form.reset();
}

function isActivePair(pair: ExchangePair) {
  return gaveCode.value === pair.gave && gotCoin.value?.code === pair.got;
}

async function handleSubmit() {
  // Пара читается до записи: после неё форма сбрасывается.
  const pair =
    gaveCode.value && gotCoin.value ? { gave: gaveCode.value, got: gotCoin.value.code } : null;
  if (!(await form.submit())) return;
  if (pair) remember(pair);
  open.value = false;
}

const CHIP =
  'inline-flex h-8 shrink-0 items-center gap-1 rounded-full px-3 text-xs font-semibold transition-colors active:opacity-80';
const CHIP_IDLE =
  'bg-background-light text-text-secondary-light dark:bg-background-dark dark:text-text-secondary-dark';
const CHIP_ACTIVE = 'bg-primary/15 text-primary';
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
        data-testid="conversion-submit"
        @click="handleSubmit"
      >
        Обменять
      </UButton>
    </template>

    <div
      v-if="places.length > 1"
      class="-mx-1 mb-2 flex gap-1.5 overflow-x-auto px-1 no-scrollbar"
      role="radiogroup"
      aria-label="Где обмен"
      data-testid="conversion-places"
    >
      <button
        v-for="p in places"
        :key="p.id"
        type="button"
        role="radio"
        :aria-checked="p.id === place?.id"
        :class="cn(CHIP, 'max-w-[60%]', p.id === place?.id ? CHIP_ACTIVE : CHIP_IDLE)"
        @click="selectPlace(p.id)"
      >
        <span class="truncate">{{ p.name }}</span>
      </button>
    </div>

    <div
      v-if="pairs.length"
      class="-mx-1 mb-3 flex gap-1.5 overflow-x-auto px-1 no-scrollbar"
      aria-label="Недавние обмены"
      data-testid="conversion-pairs"
    >
      <button
        v-for="pair in pairs"
        :key="`${pair.gave}>${pair.got}`"
        type="button"
        :aria-pressed="isActivePair(pair)"
        :class="cn(CHIP, isActivePair(pair) ? CHIP_ACTIVE : CHIP_IDLE)"
        @click="form.applyPair(pair)"
      >
        {{ getCurrencyLabel(pair.gave) }}
        <UIcon name="arrow_forward" size="xs" />
        {{ getCurrencyLabel(pair.got) }}
      </button>
    </div>

    <TransferTicket backdrop="sheet">
      <template #top>
        <div :class="TICKET_LEG_LABEL">
          Отдал
          <span
            class="ml-auto whitespace-nowrap tabular-nums text-text-tertiary-light dark:text-text-tertiary-dark"
            :title="availableLine?.title"
            data-testid="conversion-available"
          >
            {{ availableLine?.text }}
          </span>
        </div>
        <div data-testid="conversion-sent">
          <TicketAmount v-model:amount="sent" :currency="gaveCode" crypto label="Отдал">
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
        <div data-testid="conversion-received">
          <TicketAmount v-model:amount="received" :currency="gotCoin?.code" crypto label="Получил">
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
          data-testid="conversion-estimate"
        >
          {{ usdEstimate }}
        </p>
      </template>
    </TransferTicket>
  </UOverlay>
</template>
