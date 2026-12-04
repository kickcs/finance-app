<script setup lang="ts">
import { computed, ref } from 'vue';
import { UIcon } from '@/shared/ui/icon';
import { UOverlay } from '@/shared/ui/overlay';
import { cn } from '@/shared/lib/utils';
import type { ImportedTransaction } from '@/entities/imported-transaction';
import { formatCurrency } from '@/shared/lib/format/currency';
import { formatDate } from '@/shared/lib/format/date';
import { pluralize } from '@/shared/lib/format/pluralize';
import { importMoment } from '../model/addCryptoRules';

/**
 * Плашка связки с уведомлением из подтверждения: без неё списание висело бы в инбоксе и
 * задвоилось бы. Похожих несколько — выбор по дате и времени.
 */
const props = defineProps<{
  linked: ImportedTransaction | null;
  candidates: ImportedTransaction[];
  /** Перевод уже записан: связку не меняем, повтор только закроет уведомление. */
  disabled?: boolean;
}>();

const emit = defineEmits<{ link: [item: ImportedTransaction]; unlink: [] }>();

const pickerOpen = ref(false);

const dayOf = (item: ImportedTransaction) => formatDate(importMoment(item), { format: 'short' });
const timeOf = (item: ImportedTransaction) => formatDate(importMoment(item), { format: 'time' });

const text = computed(() => {
  if (props.linked) return `Уведомление от ${dayOf(props.linked)} закроется вместе с переводом`;
  const [first] = props.candidates;
  if (props.candidates.length === 1) return `Это списание от ${dayOf(first)} из подтверждения?`;
  const n = props.candidates.length;
  return `В подтверждении ${n} ${pluralize(n, 'похожее списание', 'похожих списания', 'похожих списаний')}`;
});

function onAction() {
  if (props.linked) emit('unlink');
  else if (props.candidates.length === 1) emit('link', props.candidates[0]);
  else pickerOpen.value = true;
}

function pick(item: ImportedTransaction) {
  emit('link', item);
  pickerOpen.value = false;
}
</script>

<template>
  <div
    v-if="linked || candidates.length"
    role="status"
    :class="
      cn(
        'mt-2 flex items-center gap-2 rounded-xl py-1.5 pl-2.5 pr-1.5 text-xs leading-snug text-text-primary-light dark:text-text-primary-dark',
        linked ? 'bg-success-light' : 'bg-primary-light',
      )
    "
    data-testid="import-link"
    :data-linked="linked ? 'true' : 'false'"
  >
    <UIcon
      :name="linked ? 'check' : 'link'"
      size="xs"
      :class="cn('shrink-0', linked ? 'text-success' : 'text-primary')"
    />
    <span class="min-w-0 flex-1">{{ text }}</span>
    <button
      type="button"
      :class="
        cn(
          'shrink-0 rounded-lg px-2 py-1 text-xs font-semibold transition-colors disabled:opacity-60',
          linked
            ? 'font-medium text-text-secondary-light dark:text-text-secondary-dark'
            : 'text-primary',
        )
      "
      :disabled="disabled"
      data-testid="import-link-action"
      @click="onAction"
    >
      {{ linked ? 'Отвязать' : candidates.length > 1 ? 'Выбрать' : 'Связать' }}
    </button>
  </div>

  <UOverlay v-model="pickerOpen" title="Какое это списание" desktop="dialog">
    <button
      v-for="item in candidates"
      :key="item.id"
      type="button"
      class="flex w-full items-center gap-3 rounded-xl px-2 py-2.5 text-left transition-colors hover:bg-surface-light dark:hover:bg-surface-dark"
      :data-testid="`import-candidate-${item.id}`"
      @click="pick(item)"
    >
      <span class="min-w-0 flex-1">
        <span
          class="block truncate text-sm font-medium text-text-primary-light dark:text-text-primary-dark"
        >
          {{ item.merchant ?? 'Списание' }}
        </span>
        <span class="block text-xs text-text-tertiary-light dark:text-text-tertiary-dark">
          {{ dayOf(item) }}, {{ timeOf(item) }}
          <template v-if="item.card_mask">· {{ item.card_mask }}</template>
        </span>
      </span>
      <span
        class="shrink-0 text-sm font-semibold tabular-nums text-text-primary-light dark:text-text-primary-dark"
      >
        {{ formatCurrency(Math.abs(item.amount ?? 0), item.currency) }}
      </span>
    </button>
  </UOverlay>
</template>
