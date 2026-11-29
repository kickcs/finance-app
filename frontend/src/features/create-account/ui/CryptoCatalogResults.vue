<script setup lang="ts">
import { computed, ref } from 'vue';
import { useCryptoCatalogSearch } from '@/entities/crypto/api/useCryptoCatalogSearch';
import { useAddCryptoCurrency } from '@/entities/crypto/api/useCryptoCurrencies';
import CryptoIcon from '@/entities/crypto/ui/CryptoIcon.vue';
import type { CryptoCatalogCoin } from '@/entities/crypto/model/types';

const props = defineProps<{
  query: string;
  /** Ключи валют, уже стоящих на счёте. */
  usedCodes: string[];
}>();

const emit = defineEmits<{ pick: [code: string] }>();

const { results, isSearching, error } = useCryptoCatalogSearch(() => props.query);
const { mutateAsync: addCurrency, isPending: isAdding } = useAddCryptoCurrency();
const addFailed = ref(false);

const coins = computed(() => results.value.filter((c) => !props.usedCodes.includes(c.code)));
const hasQuery = computed(() => props.query.trim().length >= 2);

async function pick(coin: CryptoCatalogCoin) {
  if (isAdding.value) return;
  addFailed.value = false;
  try {
    const added = await addCurrency(coin.id);
    emit('pick', added.code);
  } catch {
    addFailed.value = true;
  }
}
</script>

<template>
  <div v-if="hasQuery" class="w-full space-y-1" data-testid="crypto-catalog-results">
    <button
      v-for="coin in coins"
      :key="coin.id"
      type="button"
      :data-testid="`pick-crypto-${coin.id}`"
      :disabled="isAdding"
      class="w-full flex items-center gap-3 px-3 py-2 rounded-lg bg-background-light dark:bg-background-dark hover:bg-primary/10 transition-colors text-sm text-left disabled:opacity-60"
      @click="pick(coin)"
    >
      <CryptoIcon :src="coin.icon_url" :symbol="coin.symbol" />
      <span class="font-medium">{{ coin.symbol }}</span>
      <span class="min-w-0 truncate text-text-tertiary-light dark:text-text-tertiary-dark">
        {{ coin.name }}
      </span>
    </button>
    <p v-if="error || addFailed" class="px-1 text-xs text-danger">
      {{
        addFailed
          ? $t('features.createAccount.cryptoAddError')
          : $t('features.createAccount.cryptoUnavailable')
      }}
    </p>
    <p
      v-else-if="isSearching && coins.length === 0"
      class="px-1 text-xs text-text-tertiary-light dark:text-text-tertiary-dark"
    >
      {{ $t('features.createAccount.cryptoSearching') }}
    </p>
    <p
      v-else-if="coins.length === 0"
      class="px-1 text-xs text-text-tertiary-light dark:text-text-tertiary-dark"
    >
      {{ $t('features.createAccount.cryptoNotFound') }}
    </p>
  </div>
</template>
