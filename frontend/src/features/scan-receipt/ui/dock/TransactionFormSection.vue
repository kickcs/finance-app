<script setup lang="ts">
import { ref, computed } from 'vue';
import { UIcon } from '@/shared/ui';
import { formatDate } from '@/shared/lib/format/date';
import { AccountSelector } from '@/entities/account';
import { CategoryChips, type Category } from '@/entities/category';
import { Popover, PopoverTrigger, PopoverContent } from '@/shared/ui/primitives/popover';
import { Calendar } from '@/shared/ui/primitives/calendar';
import { CalendarDate, type DateValue } from '@internationalized/date';
import type { ScanReceiptFormData } from '../../model/types';
import type { AccountWithBalances } from '@/entities/account';
import { PaymentPartsEditor } from '@/features/payment-group';

const props = defineProps<{
  formData: ScanReceiptFormData;
  accounts: AccountWithBalances[];
  categories: Category[];
  /** «Платил не я»: категория не нужна — создаётся долг, а не транзакция */
  hideCategory?: boolean;
  /** Итог чека — его делит оплата с двух счетов. */
  total: number;
}>();

const emit = defineEmits<{
  'update:formData': [value: ScanReceiptFormData];
}>();

const calendarOpen = ref(false);

const calendarValue = computed(() => {
  const d = new Date(props.formData.date);
  return new CalendarDate(d.getFullYear(), d.getMonth() + 1, d.getDate());
});

const displayDate = computed(() => formatDate(props.formData.date));

function onDateSelect(value: DateValue | undefined) {
  if (!value) return;
  const date = new Date(value.year, value.month - 1, value.day);
  emit('update:formData', {
    ...props.formData,
    date: date.getTime(),
  });
  calendarOpen.value = false;
}
</script>

<template>
  <section
    aria-label="Параметры транзакции"
    class="divide-y divide-border-light border-y border-border-light dark:divide-border-dark dark:border-border-dark"
  >
    <!-- Account -->
    <div class="py-3">
      <AccountSelector
        :accounts="accounts"
        :selected-id="formData.accountId"
        :label="hideCategory ? 'Счёт' : 'Списать со счёта'"
        @select="$emit('update:formData', { ...formData, accountId: $event })"
      />
      <!-- «Платил не я» создаёт долг, а не расход — делить нечего -->
      <PaymentPartsEditor
        v-if="!hideCategory"
        class="mt-2"
        :model-value="formData.secondPart"
        :accounts="accounts"
        :primary-account-id="formData.accountId"
        :currency="formData.currency"
        :total="total"
        sign="minus"
        @update:model-value="$emit('update:formData', { ...formData, secondPart: $event })"
      />
    </div>

    <!-- Category -->
    <div v-if="!hideCategory" class="py-3">
      <CategoryChips
        :categories="categories"
        :selected-id="formData.categoryId"
        label="Категория"
        @select="$emit('update:formData', { ...formData, categoryId: $event })"
      />
    </div>

    <!-- Date & Description -->
    <div class="grid grid-cols-[auto_minmax(0,1fr)] gap-4 py-1.5">
      <Popover v-model:open="calendarOpen">
        <PopoverTrigger as-child>
          <button
            type="button"
            :aria-label="`Дата: ${displayDate}`"
            class="flex h-11 items-center gap-2 rounded-lg text-sm font-medium text-text-primary-light focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary dark:text-text-primary-dark"
          >
            <UIcon
              name="calendar_today"
              size="xs"
              class="text-text-secondary-light dark:text-text-secondary-dark"
            />
            {{ displayDate }}
          </button>
        </PopoverTrigger>
        <PopoverContent align="start" side="top" :side-offset="8" class="w-auto p-0">
          <Calendar
            :model-value="calendarValue"
            locale="ru-RU"
            @update:model-value="onDateSelect"
          />
        </PopoverContent>
      </Popover>
      <input
        :value="formData.description"
        type="text"
        aria-label="Заметка"
        placeholder="Заметка, #ужин"
        class="h-11 w-full min-w-0 rounded-lg bg-transparent text-sm font-medium text-text-primary-light outline-none placeholder:text-text-tertiary-light focus-visible:ring-2 focus-visible:ring-primary dark:text-text-primary-dark dark:placeholder:text-text-tertiary-dark"
        @input="
          $emit('update:formData', {
            ...formData,
            description: ($event.target as HTMLInputElement).value,
          })
        "
      />
    </div>
  </section>
</template>
