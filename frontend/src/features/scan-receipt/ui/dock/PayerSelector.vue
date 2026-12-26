<script setup lang="ts">
import { computed } from 'vue';
import { cn } from '@/shared/lib/utils';
import { useHaptics } from '@/shared/lib/haptics';
import type { Participant } from '../../model/types';

const props = defineProps<{
  participants: Participant[];
  payerId: string | null;
  /** Telegram-import: платил всегда «Я», выбор заблокирован */
  locked?: boolean;
}>();

const emit = defineEmits<{
  'update:payerId': [value: string | null];
}>();

const { trigger } = useHaptics();

// Кандидаты: не «Я» и платящие сами за себя
const candidates = computed(() => props.participants.filter((p) => !p.isMe && !p.paidById));

function select(id: string | null) {
  if (props.locked || id === props.payerId) return;
  trigger('selection');
  emit('update:payerId', id);
}

function chipClass(selected: boolean) {
  return cn(
    'h-11 min-w-11 rounded-full px-4 text-sm font-semibold transition-transform active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary',
    selected
      ? 'text-white'
      : 'bg-surface-light text-text-primary-light dark:bg-surface-dark dark:text-text-primary-dark',
    props.locked && 'opacity-60',
  );
}
</script>

<template>
  <section v-if="candidates.length > 0" aria-label="Кто платил">
    <h3
      class="mb-2 text-body-sm font-medium text-text-secondary-light dark:text-text-secondary-dark"
    >
      Кто платил
    </h3>

    <div class="flex flex-wrap gap-2" role="radiogroup" aria-label="Плательщик по чеку">
      <button
        type="button"
        role="radio"
        :aria-checked="payerId === null"
        :disabled="locked"
        :class="chipClass(payerId === null)"
        :style="payerId === null ? { backgroundColor: 'var(--color-primary)' } : undefined"
        @click="select(null)"
      >
        Я
      </button>
      <button
        v-for="p in candidates"
        :key="p.id"
        type="button"
        role="radio"
        :aria-checked="payerId === p.id"
        :disabled="locked"
        :class="chipClass(payerId === p.id)"
        :style="payerId === p.id ? { backgroundColor: p.color } : undefined"
        @click="select(p.id)"
      >
        {{ p.name }}
      </button>
    </div>

    <p
      v-if="locked || payerId !== null"
      class="mt-2 text-body-sm text-text-secondary-light dark:text-text-secondary-dark"
    >
      <template v-if="locked">Чек привязан к операции по вашему счёту, значит платили вы.</template>
      <template v-else>Трата не запишется. Вместо неё появится ваш долг плательщику.</template>
    </p>
  </section>
</template>
