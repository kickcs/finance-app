<script setup lang="ts">
import { cn } from '@/shared/lib/utils';
import { CRYPTO_PLACES, OTHER_PLACE, PLACE_KIND_LABEL, type PlaceChoice } from '../model/places';
import PlaceMonogram from './PlaceMonogram.vue';

/** Сетка бирж и кошельков: тап — шторка «Добавить криптовалюту» с этим местом. */
const emit = defineEmits<{ select: [place: PlaceChoice] }>();

const TILE =
  'flex flex-col items-center gap-1.5 rounded-2xl px-1 pb-3 pt-3.5 text-center transition-transform duration-150 active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50';
</script>

<template>
  <div role="group" aria-label="Место хранения" class="grid grid-cols-3 gap-2">
    <button
      v-for="place in CRYPTO_PLACES"
      :key="place.id"
      type="button"
      :class="cn(TILE, 'bg-card-light shadow-sm dark:bg-card-dark')"
      :data-testid="`place-tile-${place.id}`"
      @click="emit('select', { kind: 'catalog', placeId: place.id })"
    >
      <PlaceMonogram
        :monogram="place.monogram"
        :color="place.color"
        :text-color="place.textColor"
        :size="40"
      />
      <span
        class="text-body-sm font-semibold leading-tight text-text-primary-light dark:text-text-primary-dark"
      >
        {{ place.name }}
      </span>
      <span class="-mt-1 text-caption text-text-tertiary-light dark:text-text-tertiary-dark">
        {{ PLACE_KIND_LABEL[place.kind] }}
      </span>
    </button>

    <button
      type="button"
      :class="
        cn(
          TILE,
          'border-[1.5px] border-dashed border-text-tertiary-light/40 dark:border-text-tertiary-dark/40',
        )
      "
      data-testid="place-tile-other"
      @click="emit('select', { kind: 'other' })"
    >
      <PlaceMonogram :monogram="OTHER_PLACE.monogram" :size="40" />
      <span
        class="text-body-sm font-semibold leading-tight text-text-primary-light dark:text-text-primary-dark"
      >
        {{ OTHER_PLACE.name }}
      </span>
    </button>
  </div>
</template>
