<script setup lang="ts">
import { computed } from 'vue';
import { useIsDesktop } from '@/shared/lib/platform';
import { cn } from '@/shared/lib/utils';
import { personName } from '../../model/personName';
import type { ReceiptWizard } from '../../model/useReceiptWizard';
import SmoothHeight from '../SmoothHeight.vue';
import { CHIP, CHIP_OFF, FOCUS_RING, MUTED, WARNING } from '../styles';

/** Сколько позиций отмечено и что сделать с остатком. */
const props = defineProps<{ wizard: ReceiptWizard }>();

/** Фильтр списка «Без участника». */
const unassignedOnly = defineModel<boolean>('unassignedOnly', { required: true });

const { items, participants, unassignedCount, hasMe } = props.wizard;
const isDesktop = useIsDesktop();

const assignedCount = computed(() => items.value.length - unassignedCount.value);
const progress = computed(() =>
  items.value.length > 0 ? assignedCount.value / items.value.length : 0,
);
const everyone = computed(() =>
  participants.value.length > 1 ? 'Всем' : personName(participants.value[0]),
);
/** Для одного «Вы» вторая кнопка повторила бы «Мне». */
const showEveryone = computed(() => participants.value.length > 1 || !hasMe.value);
</script>

<template>
  <div>
    <div
      role="progressbar"
      aria-label="Отмечено позиций"
      :aria-valuenow="assignedCount"
      aria-valuemin="0"
      :aria-valuemax="items.length"
      class="h-[3px] overflow-hidden bg-border-light dark:bg-border-dark"
    >
      <i
        :class="cn('progress-fill block h-full', unassignedCount > 0 ? 'bg-primary' : 'bg-success')"
        :style="{ transform: `scaleX(${progress})` }"
      />
    </div>
    <SmoothHeight>
      <div
        v-if="unassignedCount > 0"
        :class="cn('flex items-center gap-2 pt-2.5', isDesktop ? 'px-5' : 'px-4')"
      >
        <button
          type="button"
          :aria-pressed="unassignedOnly"
          :class="
            cn(
              'min-h-11 min-w-0 flex-1 rounded-md text-left text-sm font-semibold leading-tight',
              WARNING,
              FOCUS_RING,
            )
          "
          @click="unassignedOnly = !unassignedOnly"
        >
          Без участника: {{ unassignedCount }}
          <small :class="cn('block text-body-sm font-normal', MUTED)">
            {{ unassignedOnly ? 'Показать все' : 'Показать' }}
          </small>
        </button>
        <button
          v-if="hasMe"
          type="button"
          aria-label="Остальное мне"
          :class="cn(CHIP, CHIP_OFF)"
          @click="wizard.assignRestToMe"
        >
          Мне
        </button>
        <button
          v-if="showEveryone"
          type="button"
          :aria-label="`Остальное: ${everyone}`"
          :class="cn(CHIP, CHIP_OFF)"
          @click="wizard.assignRestToEveryone"
        >
          {{ everyone }}
        </button>
      </div>
    </SmoothHeight>
  </div>
</template>

<style scoped>
.progress-fill {
  transform-origin: 0 0;
  transition:
    transform 220ms ease-out,
    background-color 220ms ease-out;
}
@media (prefers-reduced-motion: reduce) {
  .progress-fill {
    transition: none;
  }
}
</style>
