<script setup lang="ts">
import { nextTick, ref, useTemplateRef, watch } from 'vue';
import { UIcon } from '@/shared/ui';
import { useSlidingIndicator } from '@/shared/lib/hooks/useSlidingIndicator';
import { useIsDesktop } from '@/shared/lib/platform';
import { cn } from '@/shared/lib/utils';
import {
  SHEET_MODE_ORDER,
  SHEET_MODES,
  STEP,
  type ReceiptStep,
  type SheetMode,
} from '../model/sheetModes';
import { FOCUS_RING, INK, LINE, MUTED, SURFACE } from './styles';

const props = defineProps<{ mode: SheetMode; locked: boolean }>();
const emit = defineEmits<{ back: []; go: [step: ReceiptStep] }>();

const isDesktop = useIsDesktop();

const nav = useTemplateRef<HTMLElement>('nav');
const { setChipRef, indicatorStyle } = useSlidingIndicator(
  nav,
  () => props.mode,
  (container, active) => ({
    transform: `translateX(${active.left - container.left}px)`,
    width: `${active.width}px`,
  }),
);

// Первый замер ставит подложку на место, едет она только между вкладками
const canSlide = ref(false);
watch(indicatorStyle, () => nextTick(() => (canSlide.value = true)), { once: true });
</script>

<template>
  <header
    :class="
      cn(
        'relative z-10 flex shrink-0 items-center gap-1 pt-[var(--safe-area-inset-top)]',
        isDesktop ? ['col-span-2 border-b px-2.5', LINE] : 'px-1.5',
      )
    "
  >
    <button
      type="button"
      aria-label="Назад"
      :class="
        cn(
          'flex w-11 items-center justify-center rounded-xl',
          isDesktop ? 'h-14' : 'h-13',
          INK,
          FOCUS_RING,
        )
      "
      @click="emit('back')"
    >
      <UIcon name="arrow_back" size="sm" />
    </button>
    <nav ref="nav" aria-label="Шаги чека" class="relative flex" :inert="locked">
      <span
        :class="
          cn(
            'absolute left-0 top-1/2 -mt-[1.0625rem] h-8.5 rounded-lg',
            SURFACE,
            canSlide && 'indicator-slide',
          )
        "
        :style="indicatorStyle"
        aria-hidden="true"
      />
      <button
        v-for="tab in SHEET_MODE_ORDER"
        :key="tab"
        :ref="(el) => setChipRef(tab, el as HTMLElement | null)"
        type="button"
        :aria-current="tab === mode ? 'step' : undefined"
        :class="
          cn(
            'relative min-h-11 rounded-lg px-3 transition-colors duration-200',
            FOCUS_RING,
            tab === mode ? ['font-semibold', INK] : ['font-medium', MUTED],
          )
        "
        @click="emit('go', STEP[tab])"
      >
        {{ SHEET_MODES[tab].label }}
      </button>
    </nav>
  </header>
</template>

<style scoped>
.indicator-slide {
  transition:
    transform 300ms var(--ease-out-quint, ease-out),
    width 300ms var(--ease-out-quint, ease-out);
}
@media (prefers-reduced-motion: reduce) {
  .indicator-slide {
    transition: none;
  }
}
</style>
