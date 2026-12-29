import { computed, ref, watch, type Ref } from 'vue';
import { ALL_PARTICIPANTS_ID } from './constants';
import type { SheetMode } from './sheetModes';
import type { Participant } from './types';

/** Режим «Кто»: кому отмечают позиции (кисть) и фильтр «Без участника». */
export function useAssignBrush(options: {
  mode: Ref<SheetMode>;
  participants: Ref<Participant[]>;
  unassignedCount: Ref<number>;
}) {
  const { mode, participants, unassignedCount } = options;

  // Удалили выбранного или остался один — кисть переходит первому
  const pickedBrushId = ref<string | null>(null);
  const brushId = computed(() => {
    const isAll = pickedBrushId.value === ALL_PARTICIPANTS_ID && participants.value.length > 1;
    if (isAll || participants.value.some((p) => p.id === pickedBrushId.value)) {
      return pickedBrushId.value;
    }
    return participants.value[0]?.id ?? null;
  });

  const unassignedOnly = ref(false);
  watch([mode, unassignedCount], () => {
    if (mode.value !== 'people' || unassignedCount.value === 0) unassignedOnly.value = false;
  });

  function selectPerson(id: string) {
    pickedBrushId.value = id;
  }

  return { brushId, unassignedOnly, selectPerson };
}
