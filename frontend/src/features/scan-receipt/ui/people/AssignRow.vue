<script setup lang="ts">
import { computed } from 'vue';
import { cn } from '@/shared/lib/utils';
import { personName } from '../../model/personName';
import { splitEvenly } from '@/features/split-expense/model/shares';
import { decimalText, itemName, plainAmount } from '../../model/receiptText';
import type { Participant, ReceiptItem } from '../../model/types';
import { INK, MUTED, ROW_COVER, SURFACE, WARNING } from '../styles';
import TickMark from '../TickMark.vue';
import AvatarStack from './AvatarStack.vue';

const props = defineProps<{
  item: ReceiptItem;
  /** Кому отмечена позиция. */
  people: Participant[];
  /** Сумма строки вместе с её долей сборов. */
  total: number;
  currency: string;
  /** Отмечена ли она тому, кто выбран слева. */
  marked: boolean;
  markColor: string | undefined;
  canAssignAll: boolean;
  isForAll: boolean;
}>();

const emit = defineEmits<{ mark: []; toggleAll: [] }>();

const name = computed(() => itemName(props.item));
const names = computed(() => props.people.map(personName).join(', ') || 'Никто');
const totalText = computed(() => plainAmount(props.total, props.currency));
const perPerson = computed(() =>
  plainAmount(
    splitEvenly(props.total, props.people.length, props.currency)[0] ?? 0,
    props.currency,
  ),
);
</script>

<template>
  <div class="relative min-h-15">
    <button
      type="button"
      data-testid="sheet-row-action"
      :aria-label="`${name}: ${names}`"
      :aria-pressed="marked"
      :class="ROW_COVER"
      @click="emit('mark')"
    />
    <div class="pointer-events-none relative flex min-h-10 items-center gap-1.5">
      <span :class="cn('min-w-0 flex-1 break-words pt-1 text-sm leading-tight', INK)">
        {{ name }}
        <span v-if="item.qty !== 1" :class="cn('whitespace-nowrap', MUTED)">
          ×&nbsp;{{ decimalText(item.qty) }}
        </span>
      </span>
      <button
        v-if="canAssignAll"
        type="button"
        :aria-label="`${isForAll ? 'Снять со всех' : 'Отметить всем'}: ${name}`"
        :aria-pressed="isForAll"
        class="group pointer-events-auto -my-0.5 flex size-11 shrink-0 items-center justify-center focus-visible:outline-none"
        @click="emit('toggleAll')"
      >
        <span
          :class="
            cn(
              'rounded-lg px-2 pb-0.5 text-xs font-medium leading-5 transition-colors duration-150 group-focus-visible:ring-2 group-focus-visible:ring-primary',
              isForAll ? 'bg-primary text-white' : [SURFACE, MUTED],
            )
          "
        >
          все
        </span>
      </button>
      <TickMark :on="marked" :color="markColor" />
    </div>
    <p
      :class="
        cn(
          'pointer-events-none relative flex items-center gap-2 whitespace-nowrap pb-2 text-body-sm tabular-nums',
          people.length > 0 ? MUTED : WARNING,
        )
      "
    >
      <AvatarStack :people="people" />
      <span v-if="people.length > 1" class="min-w-0 truncate">
        <b :class="cn('font-semibold', INK)">по {{ perPerson }}</b>
        из {{ totalText }}
      </span>
      <b v-else-if="people.length === 1" :class="cn('font-semibold', INK)">{{ totalText }}</b>
      <span v-else>никто, {{ totalText }}</span>
    </p>
  </div>
</template>
