import { computed, ref, watch, type Ref } from 'vue';
import { ALL_PARTICIPANTS_ID } from './constants';
import type { SheetMode } from './sheetModes';
import type { Participant } from './types';

/** Чьи строки выделены на листе: кисть в «Кто», раскрытые люди в «Оплате», фильтр «Без участника». */
export function useSheetFocus(options: {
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

  /** По порядку раскрытия: на листе подсвечен последний. */
  const expandedIds = ref<string[]>([]);

  const unassignedOnly = ref(false);
  watch([mode, unassignedCount], () => {
    if (mode.value !== 'people' || unassignedCount.value === 0) unassignedOnly.value = false;
  });

  function selectPerson(id: string) {
    if (mode.value === 'people') pickedBrushId.value = id;
    else if (expandedIds.value.includes(id)) {
      expandedIds.value = expandedIds.value.filter((expanded) => expanded !== id);
    } else expandedIds.value = [...expandedIds.value, id];
  }

  /** Плашки, отмеченные как выбранные. */
  const activeIds = computed(() => {
    if (mode.value === 'payment') return expandedIds.value;
    return brushId.value ? [brushId.value] : [];
  });

  const focusId = computed(() => {
    if (mode.value === 'items') return null;
    return activeIds.value.at(-1) ?? null;
  });

  return { brushId, expandedIds, unassignedOnly, activeIds, focusId, selectPerson };
}
