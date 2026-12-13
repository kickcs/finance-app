<script setup lang="ts">
import { UIcon, BrandIcon, hasBrandIcon } from '@/shared/ui/icon';

/**
 * Значок подписки: бренд, если он есть в наборе, иначе обычная иконка, на подложке
 * цвета подписки. Размер и скругление плитки задаёт место через class.
 */
withDefaults(
  defineProps<{
    icon: string;
    color: string;
    /** Размер самого значка. */
    size?: 'xs' | 'sm' | 'md';
    /** Hex-альфа подложки. */
    tint?: string;
    /** Без подложки — голый значок, как в ячейке календаря. */
    bare?: boolean;
  }>(),
  { size: 'sm', tint: '1F', bare: false },
);
</script>

<template>
  <div
    class="flex items-center justify-center shrink-0"
    :style="{ color, backgroundColor: bare ? undefined : `${color}${tint}` }"
  >
    <BrandIcon v-if="hasBrandIcon(icon)" :name="icon" :size="size" />
    <UIcon v-else :name="icon" :size="size" />
  </div>
</template>
