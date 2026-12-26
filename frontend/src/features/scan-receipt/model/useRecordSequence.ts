import { ref, watch, type Ref } from 'vue';
import { useTimeoutFn } from '@vueuse/core';

/** Печать легла и держится на листе, затем лист уезжает вверх. */
const STAMP_MS = 900;
export const SHEET_LEAVE_MS = 620;

export type RecordPhase = 'idle' | 'stamped' | 'leaving' | 'done';

/** Фазы ведёт таймер, а не события анимации: свёрнутая вкладка не оставит экран посередине. */
export function useRecordSequence(isSuccess: Ref<boolean>, reducedMotion: () => boolean) {
  const phase = ref<RecordPhase>('idle');

  const { start: finishLeaving } = useTimeoutFn(() => (phase.value = 'done'), SHEET_LEAVE_MS, {
    immediate: false,
  });
  const { start: finishStamp } = useTimeoutFn(
    () => {
      if (reducedMotion()) {
        phase.value = 'done';
        return;
      }
      phase.value = 'leaving';
      finishLeaving();
    },
    STAMP_MS,
    { immediate: false },
  );

  watch(isSuccess, (success) => {
    if (!success) return;
    phase.value = 'stamped';
    finishStamp();
  });

  return phase;
}
