<script setup lang="ts">
import { computed, ref } from 'vue';
import { UIcon } from '@/shared/ui/icon';
import { cn } from '@/shared/lib/utils';
import type { QuantityLabel } from '../model/amounts';
import type { CryptoCatalogCoin } from '../model/types';
import CryptoIcon from './CryptoIcon.vue';
import CryptoCoinSheet from './CryptoCoinSheet.vue';
import { useTicketRaisedClass } from './ticket/ticketBackdrop';

/** Компактный выбор криптовалюты для «билета»: иконка, тикер и шеврон; по тапу — шторка с поиском. */
const props = defineProps<{
  modelValue: CryptoCatalogCoin | null;
  /** Выбираются без поиска: уже лежащие на счетах или в справочнике. */
  suggestions: CryptoCatalogCoin[];
  sheetTitle?: string;
  disabled?: boolean;
  /** См. `CryptoCoinSheet`: без поиска по каталогу, подписи справа, запрещённая криптовалюта. */
  listOnly?: boolean;
  details?: Readonly<Record<string, QuantityLabel>>;
  exclude?: string | null;
}>();

const emit = defineEmits<{ 'update:modelValue': [coin: CryptoCatalogCoin] }>();

defineOptions({ inheritAttrs: false });

const open = ref(false);
const raised = useTicketRaisedClass();

const ariaLabel = computed(() =>
  props.modelValue ? `Криптовалюта ${props.modelValue.symbol}, сменить` : 'Выбрать криптовалюту',
);
</script>

<template>
  <button
    v-bind="$attrs"
    type="button"
    :disabled="disabled"
    :aria-label="ariaLabel"
    aria-haspopup="dialog"
    :class="
      cn(
        'inline-flex max-w-full items-center gap-1.5 rounded-full py-1 pr-2 text-body-sm font-semibold text-text-primary-light transition-opacity disabled:opacity-60 dark:text-text-primary-dark',
        modelValue ? 'pl-1' : 'pl-3',
        raised,
      )
    "
    data-testid="coin-chip"
    @click="open = true"
  >
    <CryptoIcon
      v-if="modelValue"
      :src="modelValue.icon_url"
      :symbol="modelValue.symbol"
      :size="20"
    />
    <span class="min-w-0 truncate">{{ modelValue?.symbol ?? 'Выбрать' }}</span>
    <UIcon
      name="expand_more"
      size="xs"
      class="shrink-0 text-text-tertiary-light dark:text-text-tertiary-dark"
    />
  </button>

  <CryptoCoinSheet
    v-model:open="open"
    :selected-code="modelValue?.code ?? null"
    :suggestions="suggestions"
    :title="sheetTitle"
    :list-only="listOnly"
    :details="details"
    :exclude="exclude"
    @select="emit('update:modelValue', $event)"
  />
</template>
