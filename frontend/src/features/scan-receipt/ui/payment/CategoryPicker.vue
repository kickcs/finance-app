<script setup lang="ts">
import { computed, ref } from 'vue';
import { UIcon } from '@/shared/ui';
import type { Category } from '@/entities/category';
import { getFrequentCategories } from '@/entities/category/model/useFrequentCategories';
import { useHaptics } from '@/shared/lib/haptics';
import { cn } from '@/shared/lib/utils';
import type { ReceiptWizard } from '../../model/useReceiptWizard';
import { ACCENT, CHIP_OFF, CHIP_ON, FOCUS_RING, PRESS } from '../styles';

const props = defineProps<{ wizard: ReceiptWizard; categories: Category[] }>();
const emit = defineEmits<{ picked: [] }>();

const { formData } = props.wizard;
const { trigger } = useHaptics();

/** Пять категорий и «Ещё N» — два полных ряда. */
const SHORT_COUNT = 5;

const showAll = ref(false);
const canShorten = computed(() => props.categories.length > SHORT_COUNT + 1);

const visible = computed(() => {
  if (!canShorten.value || showAll.value) return props.categories;
  const frequent = getFrequentCategories(props.categories, undefined, SHORT_COUNT);
  const selected = props.categories.find((c) => c.id === formData.value.categoryId);
  if (!selected || frequent.includes(selected)) return frequent;
  return [...frequent.slice(0, SHORT_COUNT - 1), selected];
});

const TILE = `flex min-h-14.5 min-w-0 flex-col items-center justify-center gap-0.5 rounded-xl px-1 text-body-sm font-medium ${PRESS} ${FOCUS_RING}`;

function pick(id: string) {
  trigger('selection');
  formData.value.categoryId = id;
  showAll.value = false;
  emit('picked');
}
</script>

<template>
  <div class="grid grid-cols-3 gap-2" role="group" aria-label="Категория">
    <button
      v-for="category in visible"
      :key="category.id"
      type="button"
      :aria-pressed="category.id === formData.categoryId"
      :class="cn(TILE, category.id === formData.categoryId ? CHIP_ON : CHIP_OFF)"
      @click="pick(category.id)"
    >
      <UIcon
        :name="category.icon"
        size="sm"
        :style="category.id === formData.categoryId ? undefined : { color: category.color }"
      />
      <span class="max-w-full truncate">{{ category.name }}</span>
    </button>
    <button
      v-if="canShorten"
      type="button"
      :aria-expanded="showAll"
      :class="cn(TILE, 'font-semibold', ACCENT, showAll && 'col-span-full min-h-11')"
      @click="showAll = !showAll"
    >
      {{ showAll ? 'Скрыть' : `Ещё ${categories.length - visible.length}` }}
    </button>
  </div>
</template>
