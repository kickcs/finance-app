<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { UButton, UInput, UCheckMark, useToast } from '@/shared/ui';
import { UOverlay } from '@/shared/ui/overlay';
import { DEFAULT_WIDGET_ORDER } from '@/shared/config/dashboard';
import { getCurrencySymbol } from '@/shared/lib/format/currency';
import { cafeThresholdPresets, thresholdAmount } from '../model/cafeSplit';
import { injectImportReview } from '../model/useImportReview';

/** С какой суммы спрашивать «Платили за других?». Выбор сохраняется сразу. */
const props = defineProps<{ open: boolean }>();
const emit = defineEmits<{ 'update:open': [value: boolean] }>();

const review = injectImportReview();
const { toast } = useToast();

const current = computed(() => review.cafeThreshold.value);
const presets = computed(() => cafeThresholdPresets(review.baseCurrency.value));
const options = computed(() => [
  ...presets.value.map((value) => ({
    value: value as number | null,
    label: `От ${thresholdAmount(value, review.baseCurrency.value)}`,
  })),
  { value: null, label: 'Не спрашивать' },
]);

const customAmount = ref<number | ''>('');
const isCustom = computed(
  () => current.value !== null && !options.value.some(({ value }) => value === current.value),
);

watch(
  () => props.open,
  (open) => {
    if (open) customAmount.value = isCustom.value ? current.value! : '';
  },
  { immediate: true },
);

async function save(threshold: number | null) {
  emit('update:open', false);
  if (threshold === current.value) return;
  try {
    await review.updateDashboardSettings({
      ...(review.dashboardSettings.value ?? {
        widget_order: DEFAULT_WIDGET_ORDER,
        hidden_widgets: [],
        hidden_account_ids: [],
      }),
      cafe_split_threshold: threshold,
    });
  } catch (e) {
    console.error('Failed to save cafe threshold:', e);
    toast({ title: 'Не удалось сохранить', description: 'Попробуйте ещё раз', variant: 'error' });
  }
}

function saveCustom() {
  if (typeof customAmount.value === 'number' && customAmount.value > 0) save(customAmount.value);
}
</script>

<template>
  <UOverlay
    :model-value="open"
    title="Когда спрашивать про кафе"
    fill
    @update:model-value="emit('update:open', $event)"
  >
    <p class="text-sm leading-snug text-text-secondary-light dark:text-text-secondary-dark">
      Если в кафе или ресторане потрачено не меньше этой суммы, спросим, платили ли вы за других.
    </p>

    <div role="radiogroup" aria-label="Сумма" class="-mx-2 mt-3">
      <button
        v-for="option in options"
        :key="option.label"
        type="button"
        role="radio"
        :aria-checked="option.value === current"
        class="flex min-h-12 w-full items-center gap-3 rounded-xl px-2 text-left text-sm font-medium text-text-primary-light outline-none transition-colors active:bg-surface-light dark:text-text-primary-dark dark:active:bg-surface-dark focus-visible:ring-2 focus-visible:ring-primary"
        @click="save(option.value)"
      >
        <span class="flex-1">{{ option.label }}</span>
        <UCheckMark :checked="option.value === current" />
      </button>
    </div>

    <form class="mt-3 flex items-end gap-2" @submit.prevent="saveCustom">
      <UInput
        v-model="customAmount"
        label="Своя сумма"
        variant="currency"
        size="sm"
        placeholder="0"
        :suffix="getCurrencySymbol(review.baseCurrency.value)"
      />
      <UButton type="submit" variant="primary" size="lg" :disabled="!customAmount">Готово</UButton>
    </form>
  </UOverlay>
</template>
