<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue';
import { UOverlay } from '@/shared/ui/overlay';
import { UButton } from '@/shared/ui/button';
import { UTabs } from '@/shared/ui/tabs';
import { DatePickerField } from '@/shared/ui/date-picker';
import { useCurrentUser } from '@/shared/lib/hooks/useCurrentUser';
import { cn } from '@/shared/lib/utils';
import { getCurrencySymbol } from '@/shared/lib/format/currency';
import { formatCompactDate } from '@/shared/lib/format/date';
import type { CryptoCatalogCoin, CryptoCurrency } from '@/entities/crypto';
import TransferTicket from '@/entities/crypto/ui/ticket/TransferTicket.vue';
import TicketAmount from '@/entities/crypto/ui/ticket/TicketAmount.vue';
import RateSeam from '@/entities/crypto/ui/ticket/RateSeam.vue';
import { TICKET_LEG_LABEL } from '@/entities/crypto/ui/ticket/ticketBackdrop';
import { useAddCryptoForm, type AddCryptoMode } from '../model/useAddCryptoForm';
import type { PlaceChoice } from '../model/places';
import CryptoReceivedLeg from './CryptoReceivedLeg.vue';
import SourceAccountChip from './SourceAccountChip.vue';
import ImportLinkPlate from './ImportLinkPlate.vue';
import PlaceNameField from './PlaceNameField.vue';

/**
 * «Добавить криптовалюту»: билет «ушло → пришло» на место хранения. Перевод со счёта или «Уже
 * было» — начальная позиция. Место можно передать заранее: тап по бирже в пустом портфеле.
 */
const props = withDefaults(
  defineProps<{
    modelValue: boolean;
    /** Место, с которым открыть шторку. */
    place?: PlaceChoice | null;
    /** «У меня уже есть счёт для криптовалюты»: местом встаёт один из существующих счетов. */
    existingAccount?: boolean;
    /** Выбираются без поиска: позиции портфеля. */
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
  locked,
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

// Календарь портируется внутрь шторки: из портала на body тап читается как клик снаружи.
const overlayRef = ref<{ contentEl?: HTMLElement | null } | null>(null);
const datePortalTarget = computed<HTMLElement | null>(() => overlayRef.value?.contentEl ?? null);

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

const ROW =
  'flex min-h-11 items-center justify-between gap-2 rounded-2xl bg-background-light px-3.5 dark:bg-background-dark';
const ROW_LABEL =
  'shrink-0 whitespace-nowrap text-body-sm text-text-secondary-light dark:text-text-secondary-dark';
</script>

<template>
  <UOverlay ref="overlayRef" v-model="open" title="Криптовалюта" fill>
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
        :disabled="locked"
        data-testid="add-crypto-mode"
        @update:model-value="mode = $event as AddCryptoMode"
      />

      <TransferTicket backdrop="sheet">
        <template #top>
          <div v-if="isTransfer" :class="TICKET_LEG_LABEL">
            Ушло с
            <SourceAccountChip
              :accounts="accounts"
              :account-id="sourceAccountId"
              :currency="sourceCurrency"
              :disabled="locked"
              @select="form.selectSource"
            />
          </div>
          <div v-else :class="TICKET_LEG_LABEL">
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
              :readonly="!!linkedImport || locked"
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
            :disabled="locked"
            @link="form.link"
            @unlink="form.unlink"
          />
        </template>

        <template #seam>
          <RateSeam v-bind="seam" />
        </template>

        <template #bottom>
          <CryptoReceivedLeg
            v-model:place="selectedPlace"
            v-model:coin="coin"
            v-model:received="received"
            :label="isTransfer ? 'Пришло на' : 'Лежит на'"
            :accounts="accounts"
            :other-name="otherName"
            :suggestions="coinSuggestions"
            :estimate="usdEstimate"
            :disabled="locked"
          />
        </template>
      </TransferTicket>

      <PlaceNameField
        v-if="selectedPlace?.kind === 'other'"
        v-model="otherName"
        :disabled="locked"
        :class="cn(ROW, 'text-body-sm font-semibold')"
      />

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
