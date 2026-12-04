<script setup lang="ts">
import { computed, nextTick, ref, useId, watch } from 'vue';
import { UOverlay } from '@/shared/ui/overlay';
import { UButton } from '@/shared/ui/button';
import { UTabs } from '@/shared/ui/tabs';
import { DatePickerField } from '@/shared/ui/date-picker';
import { useCurrentUser } from '@/shared/lib/hooks/useCurrentUser';
import { getCurrencySymbol } from '@/shared/lib/format/currency';
import { formatCompactDate } from '@/shared/lib/format/date';
import type { CryptoCatalogCoin, CryptoCurrency } from '@/entities/crypto';
import CryptoCoinChip from '@/entities/crypto/ui/CryptoCoinChip.vue';
import TransferTicket from '@/entities/crypto/ui/ticket/TransferTicket.vue';
import TicketAmount from '@/entities/crypto/ui/ticket/TicketAmount.vue';
import RateSeam from '@/entities/crypto/ui/ticket/RateSeam.vue';
import { useAddCryptoForm, type AddCryptoMode } from '../model/useAddCryptoForm';
import type { PlaceChoice } from '../model/places';
import PlaceChip from './PlaceChip.vue';
import SourceAccountChip from './SourceAccountChip.vue';
import ImportLinkPlate from './ImportLinkPlate.vue';

/**
 * «Добавить крипту»: билет «ушло → пришло» на место хранения. Перевод со счёта или «Уже было» —
 * начальная позиция. Место можно передать заранее: тап по бирже в пустом портфеле.
 */
const props = withDefaults(
  defineProps<{
    modelValue: boolean;
    /** Место, с которым открыть шторку. */
    place?: PlaceChoice | null;
    /** «У меня уже есть счёт для крипты»: местом встаёт один из существующих счетов. */
    existingAccount?: boolean;
    /** Монеты, которые выбирают без поиска: позиции портфеля. */
    suggestedCurrencies?: CryptoCurrency[];
  }>(),
  { place: null, existingAccount: false, suggestedCurrencies: () => [] },
);

const emit = defineEmits<{ 'update:modelValue': [value: boolean] }>();

const open = computed({
  get: () => props.modelValue,
  set: (value: boolean) => emit('update:modelValue', value),
});

const { user, userId } = useCurrentUser();
const baseCurrency = computed(() => user?.value?.currency ?? 'UZS');

const form = useAddCryptoForm(userId, {
  baseCurrency,
  defaultAccountId: () => user?.value?.defaultAccountId,
});
const {
  mode,
  sourceAccountId,
  sourceCurrency,
  sent,
  paidUsd,
  // Не `place`: так называется проп с местом, которым шторку открыли.
  place: selectedPlace,
  otherName,
  coin,
  received,
  date,
  linkedImport,
  linkedDate,
  isSubmitting,
  accounts,
  currencies,
  linkCandidates,
  seam,
  canSubmit,
  usdEstimate,
} = form;

const MODES: { id: AddCryptoMode; label: string }[] = [
  { id: 'transfer', label: 'Перевод со счёта' },
  { id: 'opening', label: 'Уже было' },
];

const isTransfer = computed(() => mode.value === 'transfer');

// Позиции портфеля первыми, затем остальной справочник.
const coinSuggestions = computed<CryptoCatalogCoin[]>(() => {
  const seen = new Set<string>();
  return [...props.suggestedCurrencies, ...currencies.value].filter((c) => {
    if (seen.has(c.code)) return false;
    seen.add(c.code);
    return true;
  });
});

/** Поле количества до выбора монеты всё равно принимает 8 знаков, как у любой монеты. */
const ANY_COIN = 'CG:';

// Календарь портируется внутрь шторки: из портала на body тап читается как клик снаружи.
const overlayRef = ref<{ contentEl?: HTMLElement | null } | null>(null);
const datePortalTarget = computed<HTMLElement | null>(() => overlayRef.value?.contentEl ?? null);

const nameInputId = useId();

watch(
  open,
  (isOpen) => {
    if (isOpen) form.reset({ place: props.place, existingAccount: props.existingAccount });
    else nextTick(() => form.reset());
  },
  { immediate: true },
);

async function handleSubmit() {
  if (await form.submit()) open.value = false;
}

const LEG_LABEL =
  'flex min-h-7 items-center gap-1.5 text-xs text-text-secondary-light dark:text-text-secondary-dark';
const ROW =
  'flex min-h-11 items-center justify-between gap-2 rounded-2xl bg-background-light px-3.5 dark:bg-background-dark';
const ROW_LABEL =
  'shrink-0 whitespace-nowrap text-body-sm text-text-secondary-light dark:text-text-secondary-dark';
</script>

<template>
  <UOverlay ref="overlayRef" v-model="open" title="Добавить крипту" fill>
    <template #action>
      <UButton
        type="button"
        variant="primary"
        size="sm"
        :loading="isSubmitting"
        :disabled="!canSubmit"
        data-testid="add-crypto-submit"
        @click="handleSubmit"
      >
        Добавить
      </UButton>
    </template>

    <div class="space-y-2.5" data-testid="add-crypto-form">
      <UTabs
        :model-value="mode"
        :items="MODES"
        data-testid="add-crypto-mode"
        @update:model-value="mode = $event as AddCryptoMode"
      />

      <TransferTicket backdrop="sheet">
        <template #top>
          <div v-if="isTransfer" :class="LEG_LABEL">
            Ушло с
            <SourceAccountChip
              :accounts="accounts"
              :account-id="sourceAccountId"
              :currency="sourceCurrency"
              @select="form.selectSource"
            />
          </div>
          <div v-else :class="LEG_LABEL">
            Заплатил когда-то
            <span class="ml-auto text-text-tertiary-light dark:text-text-tertiary-dark">
              необязательно
            </span>
          </div>

          <div v-if="isTransfer" data-testid="add-crypto-sent">
            <TicketAmount
              v-model:amount="sent"
              :currency="sourceCurrency"
              :unit="getCurrencySymbol(sourceCurrency)"
              label="Списано"
              :readonly="!!linkedImport"
            />
          </div>
          <div v-else data-testid="add-crypto-paid">
            <TicketAmount
              v-model:amount="paidUsd"
              currency="USD"
              unit="$"
              label="Заплатил, долларов"
            />
          </div>

          <ImportLinkPlate
            v-if="isTransfer"
            :linked="linkedImport"
            :candidates="linkCandidates"
            @link="form.link"
            @unlink="form.unlink"
          />
        </template>

        <template #seam>
          <RateSeam v-bind="seam" />
        </template>

        <template #bottom>
          <div :class="LEG_LABEL">
            {{ isTransfer ? 'Пришло на' : 'Лежит на' }}
            <PlaceChip v-model="selectedPlace" :accounts="accounts" :other-name="otherName" />
          </div>
          <div data-testid="add-crypto-received">
            <TicketAmount
              v-model:amount="received"
              :currency="coin?.code ?? ANY_COIN"
              label="Количество"
            >
              <template #suffix>
                <CryptoCoinChip v-model="coin" :suggestions="coinSuggestions" />
              </template>
            </TicketAmount>
          </div>
          <p
            class="mt-0.5 min-h-4 text-xs text-text-tertiary-light dark:text-text-tertiary-dark"
            data-testid="add-crypto-estimate"
          >
            {{ usdEstimate }}
          </p>
        </template>
      </TransferTicket>

      <div v-if="selectedPlace?.kind === 'other'" :class="ROW">
        <label :for="nameInputId" :class="ROW_LABEL">Название места</label>
        <input
          :id="nameInputId"
          v-model="otherName"
          type="text"
          autocomplete="off"
          maxlength="40"
          placeholder="Например, Ledger"
          class="min-w-0 flex-1 bg-transparent text-right text-body-sm font-semibold text-text-primary-light outline-none placeholder:font-medium placeholder:text-text-tertiary-light dark:text-text-primary-dark dark:placeholder:text-text-tertiary-dark"
          data-testid="add-crypto-place-name"
        />
      </div>

      <div :class="ROW">
        <span :class="ROW_LABEL">{{ isTransfer ? 'Дата' : 'Дата покупки' }}</span>
        <!-- Связано с уведомлением — дата его, а не выбранная. -->
        <span
          v-if="isTransfer && linkedDate"
          class="text-body-sm font-semibold text-text-primary-light dark:text-text-primary-dark"
          data-testid="add-crypto-linked-date"
        >
          {{ formatCompactDate(linkedDate) }}
        </span>
        <DatePickerField
          v-else
          :model-value="date"
          variant="flush"
          :aria-label="isTransfer ? 'Дата' : 'Дата покупки'"
          :portal-to="datePortalTarget"
          @update:model-value="(value: string | null) => value && (date = value)"
        />
      </div>
    </div>
  </UOverlay>
</template>
