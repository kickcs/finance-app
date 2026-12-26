<script setup lang="ts">
import { UIcon } from '@/shared/ui';
import { cn } from '@/shared/lib/utils';

defineProps<{
  previewUrls: string[];
  activeIndex: number;
  /** Идёт распознавание: кадры можно листать, но не менять. */
  locked: boolean;
  canAddMore: boolean;
}>();

const emit = defineEmits<{
  select: [index: number];
  remove: [index: number];
  openCamera: [];
  openGallery: [];
}>();

const ADD_BUTTON =
  'flex h-16 w-16 shrink-0 items-center justify-center rounded-xl border border-dashed border-text-tertiary-dark text-text-secondary-dark transition-transform active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white';
</script>

<template>
  <!-- Удаление — только у выбранного кадра: промах по соседнему его не сотрёт -->
  <div class="no-scrollbar mb-3 flex items-end gap-1 overflow-x-auto">
    <div v-for="(url, index) in previewUrls" :key="url" class="relative shrink-0 pr-3 pt-3">
      <button
        type="button"
        :aria-label="`Кадр ${index + 1}`"
        :aria-pressed="index === activeIndex"
        :class="
          cn(
            'block h-16 w-16 overflow-hidden rounded-xl border-2 transition-opacity focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white',
            index === activeIndex ? 'border-primary-hover' : 'border-transparent opacity-60',
          )
        "
        @click="emit('select', index)"
      >
        <img :src="url" alt="" class="h-full w-full object-cover" />
      </button>
      <button
        v-if="!locked && index === activeIndex"
        type="button"
        :aria-label="`Удалить кадр ${index + 1}`"
        class="group absolute right-0 top-0 flex h-11 w-11 items-start justify-end focus-visible:outline-none"
        @click="emit('remove', index)"
      >
        <span
          class="flex h-6 w-6 items-center justify-center rounded-full bg-surface-dark text-white ring-2 ring-background-dark group-focus-visible:ring-white"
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
        :class="cn(ADD_BUTTON, 'ml-1')"
        @click="emit('openGallery')"
      >
        <UIcon name="photo_library" size="sm" />
      </button>
    </template>
  </div>
</template>
