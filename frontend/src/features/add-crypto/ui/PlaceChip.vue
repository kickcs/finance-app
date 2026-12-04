<script setup lang="ts">
import { computed, ref } from 'vue';
import { UIcon } from '@/shared/ui/icon';
import { cn } from '@/shared/lib/utils';
import type { AccountWithBalances } from '@/entities/account';
import { useTicketRaisedClass } from '@/entities/crypto/ui/ticket/ticketBackdrop';
import { describePlace, type PlaceChoice } from '../model/places';
import PlaceMonogram from './PlaceMonogram.vue';
import PlaceSheet from './PlaceSheet.vue';

/**
 * Место в «билете»: кружок бренда (или точка счёта), имя и пометка «новый» — счёт появится при
 * сохранении — или «ваш». По тапу — шторка выбора места.
 */
const props = defineProps<{
  modelValue: PlaceChoice | null;
  accounts: AccountWithBalances[];
  /** Название «Другого места»: имя в чипе следует за вводом. */
  otherName?: string;
  sheetTitle?: string;
  disabled?: boolean;
}>();

const emit = defineEmits<{ 'update:modelValue': [place: PlaceChoice] }>();

defineOptions({ inheritAttrs: false });

const open = ref(false);
const raised = useTicketRaisedClass();

const view = computed(() =>
  props.modelValue ? describePlace(props.modelValue, props.accounts, props.otherName) : null,
);
</script>

<template>
  <!-- Статичные классы вне cn(): tailwind-merge счёл бы text-body-sm цветом и выбросил. -->
  <button
    v-bind="$attrs"
    type="button"
    :disabled="disabled || !view"
    :aria-label="view ? `Место ${view.name}, сменить` : 'Выбрать место'"
    aria-haspopup="dialog"
    class="inline-flex min-w-0 max-w-full items-center gap-1.5 rounded-full py-1 pr-2 text-body-sm font-semibold text-text-primary-light transition-opacity disabled:opacity-60 dark:text-text-primary-dark"
    :class="cn(view?.monogram ? 'pl-1' : 'pl-2.5', raised)"
    data-testid="place-chip"
    @click="open = true"
  >
    <template v-if="view">
      <PlaceMonogram
        v-if="view.monogram"
        :monogram="view.monogram"
        :color="view.color"
        :text-color="view.textColor"
      />
      <span
        v-else
        aria-hidden="true"
        class="size-2.5 shrink-0 rounded-full"
        :style="{ backgroundColor: view.color ?? undefined }"
      />
      <span class="min-w-0 truncate">{{ view.name }}</span>
      <span
        class="shrink-0 rounded-full px-1.5 text-caption font-semibold leading-4"
        :class="
          view.isNew
            ? 'bg-primary-light text-primary'
            : 'bg-neutral-light text-text-secondary-light dark:text-text-secondary-dark'
        "
        data-testid="place-chip-badge"
      >
        {{ view.isNew ? 'новый' : 'ваш' }}
      </span>
    </template>
    <span v-else class="text-text-tertiary-light dark:text-text-tertiary-dark">Место</span>
    <UIcon
      name="expand_more"
      size="xs"
      class="shrink-0 text-text-tertiary-light dark:text-text-tertiary-dark"
    />
  </button>

  <PlaceSheet
    v-model:open="open"
    :selected="modelValue"
    :accounts="accounts"
    :title="sheetTitle"
    @select="emit('update:modelValue', $event)"
  />
</template>
