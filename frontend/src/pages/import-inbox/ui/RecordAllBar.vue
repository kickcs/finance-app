<script setup lang="ts">
import { computed } from 'vue';
import { UButton } from '@/shared/ui/button';
import { pluralize } from '@/shared/lib/format/pluralize';
import type { BatchProgress } from '../model/importDraftStore';

/** Кнопка «Записать N готовых»: плавает над списком и уезжает, когда записывать нечего. */
const props = defineProps<{ count: number; batch: BatchProgress | null }>();
const emit = defineEmits<{ record: [] }>();

const label = computed(() =>
  props.batch
    ? `Записываем ${props.batch.current} из ${props.batch.total}`
    : `Записать ${props.count} ${pluralize(props.count, 'готовую', 'готовые', 'готовых')}`,
);
</script>

<template>
  <Transition name="bar">
    <div
      v-if="batch || count > 0"
      class="pointer-events-none absolute inset-x-0 bottom-0 z-20 bg-linear-to-t from-background-light from-60% to-transparent pt-6 dark:from-background-dark pb-[calc(0.875rem+var(--safe-area-inset-bottom))]"
    >
      <div class="mx-auto max-w-xl px-4">
        <UButton
          variant="primary"
          size="xl"
          full-width
          class="pointer-events-auto shadow-lg"
          :loading="!!batch"
          data-testid="record-all"
          @click="emit('record')"
        >
          {{ label }}
        </UButton>
      </div>
    </div>
  </Transition>
</template>

<style scoped>
.bar-enter-active,
.bar-leave-active {
  transition:
    transform 450ms var(--ease-out-quint),
    opacity 300ms linear;
}
.bar-enter-from,
.bar-leave-to {
  transform: translateY(90px);
  opacity: 0;
}
@media (prefers-reduced-motion: reduce) {
  .bar-enter-active,
  .bar-leave-active {
    transition: none;
  }
}
</style>
