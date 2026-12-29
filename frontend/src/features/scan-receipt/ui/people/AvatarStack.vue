<script setup lang="ts">
import { computed } from 'vue';
import { InitialAvatar } from '@/shared/ui';
import type { Participant } from '../../model/types';

const props = defineProps<{ people: Participant[] }>();

const MAX_AVATARS = 3;

/** «+1» занимает столько же места, сколько аватар, поэтому счётчик появляется с двух. */
const shown = computed(() =>
  props.people.slice(0, props.people.length > MAX_AVATARS ? MAX_AVATARS - 1 : MAX_AVATARS),
);
const hiddenCount = computed(() => props.people.length - shown.value.length);
</script>

<template>
  <span class="flex shrink-0" aria-hidden="true" data-testid="row-people">
    <InitialAvatar
      v-for="person in shown"
      :key="person.id"
      :name="person.name"
      :color="person.color"
      size="xs"
      class="avatar-in -ml-1 ring-2 ring-background-light first:ml-0 dark:ring-background-dark"
    />
    <span
      v-if="hiddenCount > 0"
      class="-ml-1 flex h-5 min-w-5 items-center justify-center rounded-full bg-surface-light px-1 text-caption-sm font-bold text-text-primary-light ring-2 ring-background-light dark:bg-surface-dark dark:text-text-primary-dark dark:ring-background-dark"
    >
      +{{ hiddenCount }}
    </span>
    <span
      v-if="people.length === 0"
      class="size-5 rounded-full border-[1.5px] border-dashed border-warning-text dark:border-warning-text-dark"
    />
  </span>
</template>

<style scoped>
.avatar-in {
  animation: avatar-in 240ms cubic-bezier(0.34, 1.56, 0.64, 1);
}
@keyframes avatar-in {
  from {
    opacity: 0;
    transform: scale(0.4);
  }
}
@media (prefers-reduced-motion: reduce) {
  .avatar-in {
    animation: none;
  }
}
</style>
