<script setup lang="ts">
import { nextTick, ref } from 'vue';
import { UInput } from '@/shared/ui/input';

/**
 * Поиск в шторке-списке: она открыта по содержимому и встаёт на всю высоту
 * (`<UOverlay :fill="expanded">`), только когда нужна клавиатура.
 */
defineProps<{ placeholder: string }>();

defineOptions({ inheritAttrs: false });

const query = defineModel<string>({ required: true });
const expanded = defineModel<boolean>('expanded', { required: true });

const inputRef = ref<InstanceType<typeof UInput> | null>(null);

// Сначала высота, потом фокус: iOS прокручивает к тому месту, где поле стояло
// в момент фокуса. Поэтому первое касание принимает кнопка поверх поля.
async function focus() {
  expanded.value = true;
  await nextTick();
  inputRef.value?.focus();
}

defineExpose({ focus });
</script>

<template>
  <!-- Липнет к верху, чтобы не уезжать при прокрутке длинного списка -->
  <div class="sticky -top-4 z-10 -mx-5 -mt-4 bg-card-light px-5 pb-3 pt-4 dark:bg-card-dark">
    <div class="relative">
      <UInput
        ref="inputRef"
        v-model="query"
        variant="search"
        :placeholder="placeholder"
        :inert="!expanded || undefined"
        v-bind="$attrs"
      />
      <button
        v-if="!expanded"
        type="button"
        :aria-label="placeholder"
        data-testid="sheet-search-start"
        class="absolute inset-0 rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-primary"
        @click="focus"
      />
    </div>
  </div>
</template>
