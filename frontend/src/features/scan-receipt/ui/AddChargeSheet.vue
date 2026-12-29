<script setup lang="ts">
import { computed, nextTick, ref, useTemplateRef, watch } from 'vue';
import { UButton } from '@/shared/ui';
import { UOverlay } from '@/shared/ui/overlay';
import { getCurrencyLabel } from '@/shared/lib/format/currency';
import { useHaptics } from '@/shared/lib/haptics';
import { cn } from '@/shared/lib/utils';
import { calcChargeAmount } from '../model/calcLineTotal';
import { AMOUNT_CHARGE_PRESETS, CHARGE_PRESETS, MAX_CHARGE_PERCENT } from '../model/constants';
import { plainAmount } from '../model/receiptText';
import type { ReceiptCharge } from '../model/types';
import type { NewChargeInput } from '../model/useItemsStep';
import FormField from './fields/FormField.vue';
import NumberField from './fields/NumberField.vue';
import { ACCENT, CHIP, CHIP_OFF, FIELD, FOCUS_RING, MUTED, SURFACE } from './styles';

const props = defineProps<{
  open: boolean;
  charges: ReceiptCharge[];
  subtotal: number;
  currency: string;
}>();

const emit = defineEmits<{ 'update:open': [value: boolean]; add: [charge: NewChargeInput] }>();

const { trigger } = useHaptics();

type ChargeType = ReceiptCharge['type'];

const label = ref('');
const type = ref<ChargeType>('percent');
const value = ref(0);

const valueField = useTemplateRef('valueField');

const usedLabels = computed(() => new Set(props.charges.map((charge) => charge.label)));
const percentPresets = computed(() =>
  CHARGE_PRESETS.filter((preset) => !usedLabels.value.has(preset.label)),
);
const amountPresets = computed(() =>
  AMOUNT_CHARGE_PRESETS.filter((preset) => !usedLabels.value.has(preset)),
);

const types = computed(() => [
  { type: 'percent' as const, label: '%', description: 'Процент' },
  { type: 'amount' as const, label: getCurrencyLabel(props.currency), description: 'Сумма' },
]);

const isPercent = computed(() => type.value === 'percent');
const isValid = computed(() => label.value.trim().length > 0 && value.value > 0);

const newCharge = computed<NewChargeInput>(() => {
  const name = label.value.trim();
  return isPercent.value
    ? { label: name, type: 'percent', percent: value.value }
    : { label: name, type: 'amount', amount: value.value };
});

const addLabel = computed(() => {
  const amount = calcChargeAmount(
    props.subtotal,
    { ...newCharge.value, id: '', enabled: true },
    props.currency,
  );
  return amount > 0 ? `Добавить, +${plainAmount(amount, props.currency)}` : 'Добавить';
});

watch(
  () => props.open,
  (open) => {
    if (!open) return;
    label.value = '';
    type.value = 'percent';
    value.value = 0;
  },
);

function add(charge: NewChargeInput) {
  emit('add', charge);
  emit('update:open', false);
}

/** У чаевых и доставки нет обычного размера: подставляем имя, сумму вводит пользователь. */
async function pickAmountPreset(preset: string) {
  trigger('selection');
  label.value = preset;
  type.value = 'amount';
  value.value = 0;
  await nextTick();
  valueField.value?.focus();
}

function setType(next: ChargeType) {
  if (type.value === next) return;
  trigger('selection');
  type.value = next;
  if (isPercent.value) value.value = Math.min(value.value, MAX_CHARGE_PERCENT);
}

function handleAdd() {
  if (isValid.value) add(newCharge.value);
}
</script>

<template>
  <UOverlay
    :model-value="open"
    title="Добавить сбор"
    desktop="dialog"
    @update:model-value="emit('update:open', $event)"
  >
    <div class="space-y-3">
      <div v-if="percentPresets.length + amountPresets.length > 0" class="flex flex-wrap gap-2">
        <button
          v-for="preset in percentPresets"
          :key="preset.label"
          type="button"
          :class="cn(CHIP, CHIP_OFF)"
          @click="add({ label: preset.label, type: 'percent', percent: preset.defaultPercent })"
        >
          {{ preset.label }}
          <b :class="cn('font-semibold tabular-nums', ACCENT)">{{ preset.defaultPercent }}%</b>
        </button>
        <button
          v-for="preset in amountPresets"
          :key="preset"
          type="button"
          :class="cn(CHIP, CHIP_OFF)"
          @click="pickAmountPreset(preset)"
        >
          {{ preset }}
        </button>
      </div>
      <FormField label="Свой сбор">
        <input
          v-model="label"
          type="text"
          placeholder="Название, например «Музыка»"
          autocomplete="off"
          enterkeyhint="next"
          :class="FIELD"
          @keydown.enter.prevent="valueField?.focus()"
        />
      </FormField>
      <div class="flex gap-2.5">
        <div
          role="group"
          aria-label="Тип сбора"
          :class="cn('flex shrink-0 rounded-xl p-0.5', SURFACE)"
        >
          <button
            v-for="option in types"
            :key="option.type"
            type="button"
            :aria-pressed="type === option.type"
            :aria-label="option.description"
            :class="
              cn(
                'min-h-11 min-w-13 rounded-lg px-2 text-sm font-semibold transition-colors duration-150',
                FOCUS_RING,
                type === option.type ? 'bg-primary text-white' : MUTED,
              )
            "
            @click="setType(option.type)"
          >
            {{ option.label }}
          </button>
        </div>
        <NumberField
          ref="valueField"
          v-model="value"
          :max="isPercent ? MAX_CHARGE_PERCENT : undefined"
          :placeholder="isPercent ? '10' : '5 000'"
          :aria-label="isPercent ? 'Процент сбора' : 'Сумма сбора'"
          enterkeyhint="done"
          :class="FIELD"
          @keydown.enter.prevent="handleAdd"
        />
      </div>
    </div>

    <template #footer>
      <UButton size="xl" full-width :disabled="!isValid" @click="handleAdd">{{ addLabel }}</UButton>
    </template>
  </UOverlay>
</template>
