<script setup lang="ts">
import { UIcon } from '@/shared/ui';
import { cn } from '@/shared/lib/utils';
import { FOCUS_RING_ON_DARK } from '../styles';

/** Снятые кадры. Удалить можно только выбранный: промах по соседнему его не сотрёт. */
defineProps<{ previewUrls: string[]; activeIndex: number; canAddMore: boolean }>();

const emit = defineEmits<{
  select: [index: number];
  remove: [index: number];
  openCamera: [];
  openGallery: [];
}>();

const TILE = `h-16.5 w-13.5 rounded-xl bg-surface-dark ${FOCUS_RING_ON_DARK}`;
const ADD_BUTTON = `flex items-center justify-center text-text-secondary-dark transition-transform active:scale-[0.97] motion-reduce:transition-none ${TILE}`;
</script>

<template>
  <div class="mb-3 flex gap-2.5">
    <div v-for="(url, index) in previewUrls" :key="url" class="relative">
      <button
        type="button"
        data-frame
        :aria-label="`Кадр ${index + 1}`"
        :aria-pressed="index === activeIndex"
        :class="
          cn(
            'relative block overflow-hidden',
            TILE,
            index === activeIndex && 'ring-2 ring-primary-hover',
          )
        "
        @click="emit('select', index)"
      >
        <img :src="url" alt="" class="size-full object-cover" />
      </button>
      <button
        v-if="index === activeIndex"
        type="button"
        :aria-label="`Удалить кадр ${index + 1}`"
        class="group absolute -right-4 -top-3.5 z-10 flex size-11 items-center justify-center focus-visible:outline-none"
        @click="emit('remove', index)"
      >
        <span
          class="flex size-6 items-center justify-center rounded-full bg-white text-background-dark group-focus-visible:ring-2 group-focus-visible:ring-primary-hover"
        >
          <UIcon name="close" size="xs" />
        </span>
      </button>
    </div>

    <template v-if="canAddMore">
      <button
        type="button"
        aria-label="Снять ещё кадр"
        :class="ADD_BUTTON"
        @click="emit('openCamera')"
      >
        <UIcon name="photo_camera" size="sm" />
      </button>
      <button
        type="button"
        aria-label="Добавить кадр из галереи"
        :class="ADD_BUTTON"
        @click="emit('openGallery')"
      >
        <UIcon name="photo_library" size="sm" />
      </button>
    </template>
  </div>
</template>
