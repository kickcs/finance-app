<script setup lang="ts">
import { computed, ref, useTemplateRef, watch } from 'vue';
import {
  isPastedInput,
  sanitizeCurrencyInput,
  toPlainNumberString,
} from '@/shared/lib/format/currency';
import { decimalText } from '../../model/receiptText';

/** Поле числа: разряды отделены пробелами, каретка остаётся у той же цифры. */
const props = defineProps<{ modelValue: number; maxDecimals?: number; max?: number }>();
const emit = defineEmits<{ 'update:modelValue': [value: number] }>();

const input = useTemplateRef<HTMLInputElement>('input');

function toRaw(value: number) {
  return value ? toPlainNumberString(value) : '';
}

const raw = ref(toRaw(props.modelValue));
watch(
  () => props.modelValue,
  (value) => {
    if ((parseFloat(raw.value) || 0) !== value) raw.value = toRaw(value);
  },
);

const text = computed(() => decimalText(raw.value));

const isSignificant = (char: string) => char !== ' ';

function caretAfter(count: number) {
  let left = count;
  let position = 0;
  while (left > 0 && position < text.value.length) {
    if (isSignificant(text.value[position])) left -= 1;
    position += 1;
  }
  return position;
}

function onInput(event: Event) {
  const el = event.target as HTMLInputElement;
  const caret = el.selectionStart ?? el.value.length;
  const before = [...el.value.slice(0, caret)].filter(isSignificant).length;
  raw.value = sanitizeCurrencyInput(el.value, props.maxDecimals, { pasted: isPastedInput(event) });
  if (props.max !== undefined && parseFloat(raw.value) > props.max) raw.value = toRaw(props.max);
  // Отброшенный символ Vue не сотрёт: значение для него не изменилось
  if (el.value !== text.value) {
    el.value = text.value;
    const position = caretAfter(before);
    el.setSelectionRange(position, position);
  }
  emit('update:modelValue', parseFloat(raw.value) || 0);
}

defineExpose({
  focus: () => input.value?.focus(),
  select: () => input.value?.select(),
});
</script>

<template>
  <input
    ref="input"
    type="text"
    inputmode="decimal"
    autocomplete="off"
    placeholder="0"
    :value="text"
    @input="onInput"
  />
</template>
