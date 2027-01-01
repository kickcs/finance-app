<script setup lang="ts">
import { computed, ref } from 'vue';
import type { DateValue } from '@internationalized/date';
import { UIcon, UToggle } from '@/shared/ui';
import { Calendar } from '@/shared/ui/primitives/calendar';
import { Popover, PopoverContent, PopoverTrigger } from '@/shared/ui/primitives/popover';
import { operationDay, operationMoment } from '@/shared/lib/date';
import { dateValueToISO, isoToCalendarDate } from '@/shared/lib/date/calendar';
import { formatDate } from '@/shared/lib/format/date';
import { useIsDesktop } from '@/shared/lib/platform';
import { cn } from '@/shared/lib/utils';
import { countPeople } from '../../model/receiptText';
import type { ReceiptWizard } from '../../model/useReceiptWizard';
import { FOCUS_RING, INK, MUTED } from '../styles';

/** Дата, заметка и долги: заполнены сами, правят их редко. */
const props = defineProps<{ wizard: ReceiptWizard }>();

const { formData, payer, debtors } = props.wizard;
const isDesktop = useIsDesktop();

const calendarOpen = ref(false);
const calendarValue = computed(() => isoToCalendarDate(operationDay(formData.value.date)));

function pickDate(value: DateValue | undefined) {
  if (!value) return;
  formData.value.date = Date.parse(operationMoment(dateValueToISO(value), formData.value.date));
  calendarOpen.value = false;
}

const canCreateDebts = computed(() => !payer.value && debtors.value.length > 0);

const ROW = `flex min-h-11 items-center gap-3 text-sm ${MUTED}`;
// На телефоне 16px: от меньшего Safari приближает страницу при фокусе
const valueClass = computed(() =>
  cn('rounded-md font-medium', isDesktop.value ? 'text-sm' : 'text-base', INK, FOCUS_RING),
);
</script>

<template>
  <div>
    <div :class="ROW">
      <span class="flex-1">Дата</span>
      <Popover v-model:open="calendarOpen">
        <PopoverTrigger as-child>
          <button
            type="button"
            :aria-label="`Дата: ${formatDate(formData.date)}`"
            :class="cn(valueClass, 'flex min-h-11 items-center gap-2')"
          >
            <UIcon name="calendar_today" size="xs" :class="MUTED" />
            {{ formatDate(formData.date) }}
          </button>
        </PopoverTrigger>
        <PopoverContent align="end" side="top" :side-offset="8" class="w-auto p-0">
          <Calendar :model-value="calendarValue" locale="ru-RU" @update:model-value="pickDate" />
        </PopoverContent>
      </Popover>
    </div>
    <label :class="ROW">
      Заметка
      <input
        v-model="formData.description"
        type="text"
        placeholder="#ужин"
        autocomplete="off"
        :class="
          cn(
            valueClass,
            'h-11 min-w-0 flex-1 bg-transparent text-right outline-none placeholder:font-normal placeholder:text-text-tertiary-light dark:placeholder:text-text-tertiary-dark',
          )
        "
      />
    </label>
    <div v-if="canCreateDebts" :class="ROW">
      <span class="flex-1">Записать долги, {{ countPeople(debtors.length) }}</span>
      <UToggle
        v-model="formData.createDebts"
        aria-label="Записать долги"
        class="h-11 items-center"
      />
    </div>
  </div>
</template>
