<script setup lang="ts">
import { computed, ref } from 'vue';
import { UInput } from '@/shared/ui/input';
import { useCryptoCatalogSearch } from '@/entities/crypto/api/useCryptoCatalogSearch';
import { useAddCryptoCurrency } from '@/entities/crypto/api/useCryptoCurrencies';
import CryptoIcon from '@/entities/crypto/ui/CryptoIcon.vue';
import type { CryptoCatalogCoin } from '@/entities/crypto/model/types';

defineProps<{
  modelValue: CryptoCatalogCoin | null;
  /** Валюты, которые уже есть в портфеле: их выбирают без поиска. */
  suggestions: CryptoCatalogCoin[];
}>();

const emit = defineEmits<{ 'update:modelValue': [coin: CryptoCatalogCoin | null] }>();

const query = ref('');
const { results, isSearching, error } = useCryptoCatalogSearch(query);
const { mutateAsync: addCurrency, isPending: isAdding } = useAddCryptoCurrency();
const addFailed = ref(false);

const hasQuery = computed(() => query.value.trim().length >= 2);

function select(coin: CryptoCatalogCoin) {
  emit('update:modelValue', coin);
  query.value = '';
}

// Монета из каталога сначала встаёт в справочник: иначе у неё не будет курса.
async function pickFromCatalog(coin: CryptoCatalogCoin) {
  if (isAdding.value) return;
  addFailed.value = false;
  try {
    select(await addCurrency(coin.id));
  } catch {
    addFailed.value = true;
  }
}
</script>

<template>
  <div class="flex w-full flex-col gap-1.5">
    <span
      class="ml-0.5 text-xs font-medium text-text-secondary-light dark:text-text-secondary-dark"
    >
      Криптовалюта
    </span>

    <div
      v-if="modelValue"
      class="flex items-center gap-3 rounded-lg border border-border-light bg-card-light px-3 py-2.5 dark:border-border-dark dark:bg-card-dark"
      data-testid="opening-position-coin"
    >
      <CryptoIcon :src="modelValue.icon_url" :symbol="modelValue.symbol" />
      <span class="font-medium text-text-primary-light dark:text-text-primary-dark">
        {{ modelValue.symbol }}
      </span>
      <span
        class="min-w-0 flex-1 truncate text-sm text-text-tertiary-light dark:text-text-tertiary-dark"
      >
        {{ modelValue.name }}
      </span>
      <button
        type="button"
        class="shrink-0 text-sm font-medium text-primary"
        @click="emit('update:modelValue', null)"
      >
        Изменить
      </button>
    </div>

    <template v-else>
      <div v-if="suggestions.length" class="flex flex-wrap gap-2">
        <button
          v-for="coin in suggestions"
          :key="coin.id"
          type="button"
          :data-testid="`suggest-crypto-${coin.id}`"
          class="flex items-center gap-1.5 rounded-full bg-surface-light py-1 pl-1 pr-3 text-sm font-medium text-text-primary-light transition-colors hover:bg-primary/10 dark:bg-surface-dark dark:text-text-primary-dark"
          @click="select(coin)"
        >
          <CryptoIcon :src="coin.icon_url" :symbol="coin.symbol" :size="20" />
          {{ coin.symbol }}
        </button>
      </div>

      <UInput
        v-model="query"
        variant="search"
        placeholder="Найти в каталоге: BTC, Ethereum…"
        data-testid="opening-position-search"
      />

      <div v-if="hasQuery" class="space-y-1">
        <button
          v-for="coin in results"
          :key="coin.id"
          type="button"
          :data-testid="`pick-crypto-${coin.id}`"
          :disabled="isAdding"
          class="flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left text-sm transition-colors hover:bg-primary/10 disabled:opacity-60"
          @click="pickFromCatalog(coin)"
        >
          <CryptoIcon :src="coin.icon_url" :symbol="coin.symbol" />
          <span class="font-medium text-text-primary-light dark:text-text-primary-dark">
            {{ coin.symbol }}
          </span>
          <span class="min-w-0 truncate text-text-tertiary-light dark:text-text-tertiary-dark">
            {{ coin.name }}
          </span>
        </button>
        <p v-if="error || addFailed" class="px-1 text-xs text-danger">
          {{
            addFailed ? 'Не удалось выбрать криптовалюту' : 'Каталог криптовалют сейчас недоступен'
          }}
        </p>
        <p
          v-else-if="results.length === 0"
          class="px-1 text-xs text-text-tertiary-light dark:text-text-tertiary-dark"
        >
          {{ isSearching ? 'Ищем в каталоге…' : 'В каталоге ничего не нашлось' }}
        </p>
      </div>
    </template>
  </div>
</template>
