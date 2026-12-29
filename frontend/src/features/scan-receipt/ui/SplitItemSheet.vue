<script setup lang="ts">
import { computed, ref, shallowRef, watch } from 'vue';
import { UButton } from '@/shared/ui';
import { UOverlay } from '@/shared/ui/overlay';
import { pluralize } from '@/shared/lib/format/pluralize';
import { cn } from '@/shared/lib/utils';
import { calcLineTotal, calcSplitAmounts } from '../model/calcLineTotal';
import { decimalText, itemName, plainAmount, quantityText } from '../model/receiptText';
import type { ReceiptItem } from '../model/types';
import { canExplodeItem } from '../model/useItemsStep';
import FormField from './fields/FormField.vue';
import QuantityStepper from './fields/QuantityStepper.vue';
import { FOCUS_RING, INK, MUTED, PRESS, SURFACE, WARNING } from './styles';

const props = defineProps<{ open: boolean; item: ReceiptItem | null; currency: string }>();

const emit = defineEmits<{
  'update:open': [value: boolean];
  confirm: [firstQty: number];
  explode: [];
}>();

/** Снимок: после деления позиции уже нет, а шторка ещё закрывается. */
const shown = shallowRef<ReceiptItem | null>(null);
const firstQty = ref(0);

const roundQty = (value: number) => Number(value.toFixed(3));

watch(
  () => props.open,
  (open) => {
    const { item } = props;
    if (!open || !item) return;
    shown.value = item;
    const half = Number.isInteger(item.qty) ? Math.floor(item.qty / 2) : item.qty / 2;
    firstQty.value = roundQty(half || item.qty / 2);
  },
);

const secondQty = computed(() => roundQty((shown.value?.qty ?? 0) - firstQty.value));
const isValid = computed(() => firstQty.value > 0 && secondQty.value > 0);
const canExplode = computed(() => !!shown.value && canExplodeItem(shown.value));

const summary = computed(() => {
  const item = shown.value;
  if (!item) return '';
  const total = plainAmount(calcLineTotal(item), props.currency);
  return `${itemName(item)}, ${quantityText(item) ?? total}`;
});

const explodeCaption = computed(() => {
  const item = shown.value;
  if (!item) return '';
  const lines = `${item.qty} ${pluralize(item.qty, 'строка', 'строки', 'строк')}`;
  return `${lines} по ${plainAmount(calcLineTotal(item) / item.qty, props.currency)}`;
});

const confirmLabel = computed(() => {
  if (!shown.value || !isValid.value) return 'Разделить';
  const [first, second] = calcSplitAmounts(shown.value, firstQty.value, props.currency);
  return `Разделить: ${plainAmount(first, props.currency)} и ${plainAmount(second, props.currency)}`;
});

function handleExplode() {
  emit('explode');
  emit('update:open', false);
}

function handleConfirm() {
  emit('confirm', firstQty.value);
  emit('update:open', false);
}
</script>

<template>
  <UOverlay
    :model-value="open"
    title="Разделить позицию"
    desktop="dialog"
    @update:model-value="emit('update:open', $event)"
  >
    <div v-if="shown" class="space-y-3">
      <p :class="cn('break-words', MUTED)">{{ summary }}</p>
      <button
        v-if="canExplode"
        type="button"
        :class="
          cn(
            'min-h-14 w-full rounded-xl px-3.5 py-1.5 text-left font-medium',
            SURFACE,
            INK,
            PRESS,
            FOCUS_RING,
          )
        "
        @click="handleExplode"
      >
        По 1 шт. на строку
        <small :class="cn('block text-body-sm font-normal', MUTED)">{{ explodeCaption }}</small>
      </button>
      <FormField
        group
        :label="canExplode ? 'Или на две строки, в первой' : 'На две строки, в первой'"
      >
        <QuantityStepper
          v-model="firstQty"
          label="Количество в первой строке"
          less-label="Меньше в первой строке"
          more-label="Больше в первой строке"
          :max="shown.qty"
        />
      </FormField>
      <p v-if="isValid" :class="cn('text-body-sm', MUTED)">
        Во второй останется {{ decimalText(secondQty) }}. Если блюдо ели вместе, не делите его, а
        отметьте всех, кто ел, в «Кто».
      </p>
      <p v-else :class="cn('text-body-sm', WARNING)">
        {{
          firstQty > 0 ? `Введите меньше ${decimalText(shown.qty)}.` : 'Введите, сколько в первой.'
        }}
      </p>
    </div>

    <template #footer>
      <UButton size="xl" full-width :disabled="!isValid" @click="handleConfirm">
        {{ confirmLabel }}
      </UButton>
    </template>
  </UOverlay>
</template>
