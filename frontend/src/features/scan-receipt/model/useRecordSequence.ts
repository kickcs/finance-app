import { ref, watch, type Ref } from 'vue';
import { useTimeoutFn } from '@vueuse/core';

/** Столько печать «Записано» держится поверх чека. */
const STAMP_MS = 800;

export type RecordPhase = 'idle' | 'stamped' | 'done';

/** Фазы ведёт таймер, а не события анимации: свёрнутая вкладка не оставит экран посередине. */
export function useRecordSequence(isSuccess: Ref<boolean>) {
  const phase = ref<RecordPhase>('idle');
  const { start: finishStamp } = useTimeoutFn(() => (phase.value = 'done'), STAMP_MS, {
    immediate: false,
  });

  watch(isSuccess, (success) => {
    if (!success) return;
    phase.value = 'stamped';
    finishStamp();
  });

  return phase;
}
