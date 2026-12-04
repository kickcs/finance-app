<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue';
import { UOverlay } from '@/shared/ui/overlay';
import { UInput } from '@/shared/ui/input';
import { UIcon } from '@/shared/ui/icon';
import { cn } from '@/shared/lib/utils';
import { useIsDesktop } from '@/shared/lib/platform/useIsDesktop';
import { MIN_CATALOG_QUERY, useCryptoCatalogSearch } from '../api/useCryptoCatalogSearch';
import { useAddCryptoCurrency } from '../api/useCryptoCurrencies';
import type { QuantityLabel } from '../model/amounts';
import type { CryptoCatalogCoin } from '../model/types';
import CryptoIcon from './CryptoIcon.vue';

/**
 * Выбор криптовалюты для `CryptoCoinChip`: сначала переданные, поиском — весь каталог. Выбранная
 * из каталога сначала встаёт в справочник, иначе у неё не будет курса.
 */
const props = defineProps<{
  open: boolean;
  selectedCode: string | null;
  suggestions: CryptoCatalogCoin[];
  title?: string;
  /** Только переданные, без поиска по каталогу: отдать можно лишь то, что есть. */
  listOnly?: boolean;
  /** Подпись справа по ключу валюты: остаток на счёте. */
  details?: Readonly<Record<string, QuantityLabel>>;
  /** Не выбирается и в каталоге: она уже на другой стороне конвертации. */
  exclude?: string | null;
}>();

const emit = defineEmits<{
  'update:open': [value: boolean];
  select: [coin: CryptoCatalogCoin];
}>();

const query = ref('');
const searchInputRef = ref<InstanceType<typeof UInput> | null>(null);
const isDesktop = useIsDesktop();

const { results, isSearching, error } = useCryptoCatalogSearch(query);
const { mutateAsync: addCurrency, isPending: isAdding } = useAddCryptoCurrency();
const addFailed = ref(false);

const normalized = computed(() => query.value.trim().toLowerCase());
const searchesCatalog = computed(() => normalized.value.length >= MIN_CATALOG_QUERY);

const localCoins = computed(() => {
  const q = normalized.value;
  const coins = props.suggestions.filter((coin) => coin.code !== props.exclude);
  if (!q) return coins;
  return coins.filter(
    (coin) => coin.symbol.toLowerCase().includes(q) || coin.name.toLowerCase().includes(q),
  );
});

const catalogCoins = computed(() => {
  if (!searchesCatalog.value) return [];
  const known = new Set(props.suggestions.map((coin) => coin.code));
  if (props.exclude) known.add(props.exclude);
  return results.value.filter((coin) => !known.has(coin.code));
});

// Автофокус только на компьютере: на телефоне клавиатура съела бы полшторки, а выбирают
// чаще из списка пальцем.
watch(
  () => props.open,
  async (open) => {
    if (!open) return;
    query.value = '';
    addFailed.value = false;
    await nextTick();
    if (props.open && isDesktop.value && !props.listOnly) searchInputRef.value?.focus();
  },
  { immediate: true },
);

function select(coin: CryptoCatalogCoin) {
  emit('select', coin);
  emit('update:open', false);
}

async function pickFromCatalog(coin: CryptoCatalogCoin) {
  if (isAdding.value) return;
  addFailed.value = false;
  try {
    select(await addCurrency(coin.id));
  } catch {
    addFailed.value = true;
  }
}

const ROW =
  'flex w-full items-center gap-3 rounded-xl px-2 py-2.5 text-left transition-colors hover:bg-surface-light disabled:opacity-60 dark:hover:bg-surface-dark';
const HINT = 'px-2 text-xs text-text-tertiary-light dark:text-text-tertiary-dark';
</script>

<template>
  <UOverlay
    :model-value="open"
    :title="title ?? 'Криптовалюта'"
    desktop="dialog"
    :fill="!listOnly"
    @update:model-value="emit('update:open', $event)"
  >
    <!-- Поиск не уезжает при прокрутке списка -->
    <div
      v-if="!listOnly"
      class="sticky -top-4 z-10 -mx-5 -mt-4 bg-card-light px-5 pb-3 pt-4 dark:bg-card-dark"
    >
      <UInput
        ref="searchInputRef"
        v-model="query"
        variant="search"
        placeholder="Тикер или название: BTC, Ethereum…"
        data-testid="coin-sheet-search"
      />
    </div>

    <button
      v-for="coin in localCoins"
      :key="coin.code"
      type="button"
      :class="ROW"
      :data-testid="`coin-sheet-suggestion-${coin.id}`"
      @click="select(coin)"
    >
      <CryptoIcon :src="coin.icon_url" :symbol="coin.symbol" :size="28" />
      <span class="text-sm font-semibold text-text-primary-light dark:text-text-primary-dark">
        {{ coin.symbol }}
      </span>
      <span
        class="min-w-0 flex-1 truncate text-sm text-text-tertiary-light dark:text-text-tertiary-dark"
      >
        {{ coin.name }}
      </span>
      <span
        v-if="details?.[coin.code]"
        class="shrink-0 text-xs tabular-nums text-text-tertiary-light dark:text-text-tertiary-dark"
        :title="details[coin.code].title"
      >
        {{ details[coin.code].text }}
      </span>
      <UIcon
        v-if="coin.code === selectedCode"
        name="check"
        size="sm"
        class="shrink-0 text-primary"
      />
    </button>

    <template v-if="searchesCatalog">
      <p v-if="localCoins.length && catalogCoins.length" :class="cn(HINT, 'pb-1 pt-3')">Каталог</p>
      <button
        v-for="coin in catalogCoins"
        :key="coin.code"
        type="button"
        :class="ROW"
        :disabled="isAdding"
        :data-testid="`coin-sheet-catalog-${coin.id}`"
        @click="pickFromCatalog(coin)"
      >
        <CryptoIcon :src="coin.icon_url" :symbol="coin.symbol" :size="28" />
        <span class="text-sm font-semibold text-text-primary-light dark:text-text-primary-dark">
          {{ coin.symbol }}
        </span>
        <span
          class="min-w-0 flex-1 truncate text-sm text-text-tertiary-light dark:text-text-tertiary-dark"
        >
          {{ coin.name }}
        </span>
      </button>

      <p v-if="error || addFailed" class="px-2 pt-2 text-xs text-danger">
        {{
          addFailed ? 'Не удалось выбрать криптовалюту' : 'Каталог криптовалют сейчас недоступен'
        }}
      </p>
      <p v-else-if="isSearching && !catalogCoins.length" :class="cn(HINT, 'pt-2')">
        Ищем в каталоге…
      </p>
      <p
        v-else-if="!localCoins.length && !catalogCoins.length"
        class="py-8 text-center text-sm text-text-tertiary-light dark:text-text-tertiary-dark"
      >
        В каталоге ничего не нашлось
      </p>
    </template>
    <p
      v-else-if="!localCoins.length"
      class="py-8 text-center text-sm text-text-tertiary-light dark:text-text-tertiary-dark"
    >
      Найдите криптовалюту по тикеру или названию
    </p>
    <p v-else-if="!listOnly" :class="cn(HINT, 'pt-3')">Остальные криптовалюты ищутся по названию</p>
  </UOverlay>
</template>
