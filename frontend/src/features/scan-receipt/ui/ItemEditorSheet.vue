<script setup lang="ts">
import { computed, nextTick, reactive, ref, useTemplateRef, watch } from 'vue';
import { UButton } from '@/shared/ui';
import { UOverlay } from '@/shared/ui/overlay';
import { useHaptics } from '@/shared/lib/haptics';
import { cn } from '@/shared/lib/utils';
import { calcLineTotal } from '../model/calcLineTotal';
import { itemProblem, plainAmount, type ItemProblem } from '../model/receiptText';
import type { ReceiptItem } from '../model/types';
import { canSplitItem, isBlankItem } from '../model/useItemsStep';
import FormField from './fields/FormField.vue';
import NumberField from './fields/NumberField.vue';
import QuantityStepper from './fields/QuantityStepper.vue';
import { CHIP, CHIP_OFF, FIELD, MUTED } from './styles';

const props = defineProps<{
  open: boolean;
  item: ReceiptItem | null;
  currency: string;
  /** Позиция не пустила дальше: сразу сказать, чего в ней не хватает. */
  showProblem: boolean;
}>();

const emit = defineEmits<{
  'update:open': [value: boolean];
  save: [updates: Partial<ReceiptItem>];
  split: [];
  delete: [];
}>();

const { trigger } = useHaptics();

const nameInput = useTemplateRef<HTMLInputElement>('nameInput');
const priceField = useTemplateRef('priceField');

// Черновик: крестик закрывает шторку без сохранения
const draft = reactive({ name: '', qty: 1, unitPrice: 0, lineTotal: 0 });
/** Итог из чека живёт, пока пользователь не поправил количество или цену. */
const amountsTouched = ref(false);
/** Только что добавлена: вписанное сохраняем сразу, свайп и «Назад» его не потеряют. */
const isNew = ref(false);

const problem = computed(() => (props.showProblem ? itemProblem(draft) : null));
const errorFor = (field: ItemProblem['field']) =>
  problem.value?.field === field ? problem.value.text : undefined;
const canSave = computed(() => draft.qty > 0);
const canSplit = computed(() => canSplitItem(draft) && draft.unitPrice > 0);

watch(
  () => props.open,
  async (open) => {
    if (!open || !props.item) return;
    const { name, qty, unitPrice } = props.item;
    Object.assign(draft, { name, qty, unitPrice, lineTotal: calcLineTotal(props.item) });
    amountsTouched.value = false;
    isNew.value = isBlankItem(props.item);
    if (name.trim()) return;
    await nextTick();
    nameInput.value?.focus();
  },
  { immediate: true },
);

const roundCents = (value: number) => Math.round(value * 100) / 100;

function setParts(parts: Partial<Pick<ReceiptItem, 'qty' | 'unitPrice'>>) {
  Object.assign(draft, parts);
  draft.lineTotal = roundCents(draft.qty * draft.unitPrice);
  amountsTouched.value = true;
}

function setTotal(total: number) {
  draft.lineTotal = total;
  if (draft.qty > 0) draft.unitPrice = roundCents(total / draft.qty);
  amountsTouched.value = true;
}

function saveDraft() {
  const { name, qty, unitPrice } = draft;
  emit('save', { name: name.trim(), ...(amountsTouched.value && { qty, unitPrice }) });
}

watch(draft, () => {
  if (isNew.value && canSave.value) saveDraft();
});

function handleDone() {
  if (!canSave.value) return;
  trigger('selection');
  saveDraft();
  emit('update:open', false);
}

function handleSplit() {
  saveDraft();
  emit('split');
}

function handleDelete() {
  emit('delete');
  emit('update:open', false);
}
</script>

<template>
  <UOverlay
    :model-value="open"
    title="Позиция"
    desktop="dialog"
    @update:model-value="emit('update:open', $event)"
  >
    <div class="space-y-3">
      <FormField label="Название" :error="errorFor('name')">
        <input
          ref="nameInput"
          v-model="draft.name"
          type="text"
          placeholder="Что купили?"
          autocomplete="off"
          enterkeyhint="next"
          :aria-invalid="!!errorFor('name') || undefined"
          :class="FIELD"
          @keydown.enter.prevent="priceField?.focus()"
        />
      </FormField>
      <div class="flex gap-2.5">
        <FormField group label="Количество" class="w-36 shrink-0">
          <QuantityStepper
            :model-value="draft.qty"
            label="Количество"
            less-label="Меньше"
            more-label="Больше"
            @update:model-value="setParts({ qty: $event })"
          />
        </FormField>
        <FormField label="Цена за единицу" class="flex-1" :error="errorFor('price')">
          <NumberField
            ref="priceField"
            :model-value="draft.unitPrice"
            enterkeyhint="done"
            :aria-invalid="!!errorFor('price') || undefined"
            :class="FIELD"
            @update:model-value="setParts({ unitPrice: $event })"
            @keydown.enter.prevent="handleDone"
          />
        </FormField>
      </div>
      <FormField label="Итог строки">
        <NumberField
          :model-value="draft.lineTotal"
          enterkeyhint="done"
          :class="FIELD"
          @update:model-value="setTotal"
          @keydown.enter.prevent="handleDone"
        />
      </FormField>
      <p v-if="draft.qty !== 1" :class="cn('text-body-sm', MUTED)">
        Если поправить итог, цена за единицу пересчитается.
      </p>
      <div class="flex gap-2 pt-0.5">
        <button
          v-if="canSplit"
          type="button"
          :class="cn(CHIP, CHIP_OFF, 'flex-1')"
          @click="handleSplit"
        >
          Разделить
        </button>
        <button
          type="button"
          :class="cn(CHIP, CHIP_OFF, 'flex-1 text-danger dark:text-danger')"
          @click="handleDelete"
        >
          Удалить
        </button>
      </div>
    </div>

    <template #footer>
      <UButton size="xl" full-width :disabled="!canSave" @click="handleDone">
        Готово, {{ plainAmount(draft.lineTotal, currency) }}
      </UButton>
    </template>
  </UOverlay>
</template>
