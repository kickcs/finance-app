<script setup lang="ts">
import { computed } from 'vue';
import { UOverlay } from '@/shared/ui/overlay';
import { UIcon } from '@/shared/ui/icon';
import { cn } from '@/shared/lib/utils';
import type { AccountWithBalances } from '@/entities/account';
import {
  CRYPTO_PLACES,
  OTHER_PLACE,
  PLACE_KIND_LABEL,
  catalogPlaceOfAccount,
  findAccountByName,
  samePlace,
  type PlaceChoice,
} from '../model/places';
import PlaceMonogram from './PlaceMonogram.vue';

/** Выбор места: биржи и кошельки каталога, свои счета и «Другое место» с названием. */
const props = withDefaults(
  defineProps<{
    open: boolean;
    selected: PlaceChoice | null;
    accounts: AccountWithBalances[];
    title?: string;
  }>(),
  { title: 'Где лежит криптовалюта' },
);

const emit = defineEmits<{
  'update:open': [value: boolean];
  select: [place: PlaceChoice];
}>();

// Счёт «Binance» — это уже строка Binance в каталоге, второй раз его не показываем.
const ownAccounts = computed(() =>
  props.accounts.filter((account) => !catalogPlaceOfAccount(account.name)),
);

function pick(place: PlaceChoice) {
  emit('select', place);
  emit('update:open', false);
}

const ROW =
  'flex w-full items-center gap-3 rounded-xl px-2 py-2.5 text-left transition-colors hover:bg-surface-light dark:hover:bg-surface-dark';
const NAME =
  'min-w-0 flex-1 truncate text-sm font-semibold text-text-primary-light dark:text-text-primary-dark';
const NOTE = 'shrink-0 text-xs text-text-tertiary-light dark:text-text-tertiary-dark';
const HINT = 'px-2 pb-1 pt-3 text-xs text-text-tertiary-light dark:text-text-tertiary-dark';
</script>

<template>
  <UOverlay
    :model-value="open"
    :title="title"
    desktop="dialog"
    @update:model-value="emit('update:open', $event)"
  >
    <p :class="cn(HINT, 'pt-0')">Биржи и кошельки</p>
    <button
      v-for="place in CRYPTO_PLACES"
      :key="place.id"
      type="button"
      :class="ROW"
      :data-testid="`place-option-${place.id}`"
      @click="pick({ kind: 'catalog', placeId: place.id })"
    >
      <PlaceMonogram
        :monogram="place.monogram"
        :color="place.color"
        :text-color="place.textColor"
        :size="28"
      />
      <span :class="NAME">{{ place.name }}</span>
      <span :class="NOTE">
        {{ findAccountByName(accounts, place.name) ? 'ваш счёт' : PLACE_KIND_LABEL[place.kind] }}
      </span>
      <UIcon
        v-if="samePlace(selected, { kind: 'catalog', placeId: place.id })"
        name="check"
        size="sm"
        class="shrink-0 text-primary"
      />
    </button>

    <template v-if="ownAccounts.length">
      <p :class="HINT">Ваши счета</p>
      <button
        v-for="account in ownAccounts"
        :key="account.id"
        type="button"
        :class="ROW"
        :data-testid="`place-option-account-${account.id}`"
        @click="pick({ kind: 'account', accountId: account.id })"
      >
        <span class="grid size-7 shrink-0 place-items-center" aria-hidden="true">
          <span class="size-3 rounded-full" :style="{ backgroundColor: account.color }" />
        </span>
        <span :class="NAME">{{ account.name }}</span>
        <UIcon
          v-if="samePlace(selected, { kind: 'account', accountId: account.id })"
          name="check"
          size="sm"
          class="shrink-0 text-primary"
        />
      </button>
    </template>

    <p :class="HINT">Нет в списке</p>
    <button
      type="button"
      :class="ROW"
      data-testid="place-option-other"
      @click="pick({ kind: 'other' })"
    >
      <PlaceMonogram :monogram="OTHER_PLACE.monogram" :size="28" />
      <span :class="NAME">{{ OTHER_PLACE.name }}</span>
      <span :class="NOTE">впишете название</span>
      <UIcon
        v-if="selected?.kind === 'other'"
        name="check"
        size="sm"
        class="shrink-0 text-primary"
      />
    </button>
  </UOverlay>
</template>
