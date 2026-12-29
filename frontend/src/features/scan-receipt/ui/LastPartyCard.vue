<script setup lang="ts">
import { computed } from 'vue';
import { UIcon } from '@/shared/ui';
import { cn } from '@/shared/lib/utils';
import { personName } from '../model/personName';
import type { LastParty } from '../model/useLastParty';
import { FOCUS_RING, INK, MUTED, PRESS, SURFACE } from './styles';

const props = defineProps<{ party: LastParty }>();
const emit = defineEmits<{ restore: [] }>();

const MAX_NAMES = 3;

const names = computed(() => {
  const all = props.party.members.map(personName);
  const rest = all.length - MAX_NAMES;
  const shown = all.slice(0, MAX_NAMES).join(', ');
  return rest > 0 ? `${shown} и ещё ${rest}` : shown;
});
</script>

<template>
  <button
    type="button"
    data-testid="last-party"
    :class="
      cn(
        'flex min-h-14 w-full items-center gap-3 rounded-xl px-3.5 py-1.5 text-left font-medium',
        SURFACE,
        INK,
        PRESS,
        FOCUS_RING,
      )
    "
    @click="emit('restore')"
  >
    <UIcon name="history" size="sm" class="shrink-0" />
    <span class="min-w-0">
      Как в прошлый раз
      <small :class="cn('block text-body-sm font-normal', MUTED)">{{ names }}</small>
    </span>
  </button>
</template>
