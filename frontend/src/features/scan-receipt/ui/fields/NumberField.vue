<script setup lang="ts">
import { computed } from 'vue';
import { useAmountInput } from '@/shared/lib/hooks/useAmountInput';
import { decimalText } from '../../model/receiptText';

/** Поле числа: разряды отделены пробелами, каретка остаётся у той же цифры. */
const props = defineProps<{ modelValue: number; maxDecimals?: number; max?: number }>();
const emit = defineEmits<{ 'update:modelValue': [value: number] }>();

const clamp = (value: number) => Math.min(value, props.max ?? Infinity);

const { inputRef, rawValue, onInput } = useAmountInput({
  amount: () => props.modelValue,
  decimals: () => props.maxDecimals,
  onChange: (value) => emit('update:modelValue', clamp(value)),
});

const text = computed(() => decimalText(rawValue.value));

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

function handleInput(event: Event) {
  const el = event.target as HTMLInputElement;
  const caret = el.selectionStart ?? el.value.length;
  const before = [...el.value.slice(0, caret)].filter(isSignificant).length;
  onInput(event);
  const typed = parseFloat(rawValue.value);
  if (typed > clamp(typed)) rawValue.value = String(clamp(typed));
  if (el.value === text.value) return;
  // Хук оставил в поле число без разрядов; Vue перерисует его, но каретка уедет в конец
  el.value = text.value;
  const position = caretAfter(before);
  el.setSelectionRange(position, position);
}

defineExpose({
  focus: () => inputRef.value?.focus(),
  select: () => inputRef.value?.select(),
});
</script>

<template>
  <input
    ref="inputRef"
    type="text"
    inputmode="decimal"
    autocomplete="off"
    placeholder="0"
    :value="text"
    @input="handleInput"
  />
</template>
