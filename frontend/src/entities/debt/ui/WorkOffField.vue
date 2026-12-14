<script setup lang="ts">
import { computed } from 'vue';
import { UInput, ToggleRow } from '@/shared/ui';
import { CategoryChips, type Category } from '@/entities/category';
import { useHaptics } from '@/shared/lib/haptics';

/**
 * Поля отработки: что сделано и учитывать ли работу в аналитике.
 *
 * Категория необязательна и решает, попадёт ли отработка в аналитику: без неё
 * остаётся одна информационная отметка, с ней сервер пишет пару «трата по
 * категории + возврат долга» — по балансу ноль, а в отчёте сумма переезжает из
 * «Невозвращённых долгов» в выбранную категорию.
 */
const props = defineProps<{
  direction: 'given' | 'taken';
  /** Категории пользователя для работы: расходные для given, доходные для taken. */
  categories: Category[];
}>();

const note = defineModel<string>('note', { required: true });
const categoryId = defineModel<string | null>('categoryId', { required: true });

const { trigger } = useHaptics();

const notePlaceholder = computed(() =>
  props.direction === 'given'
    ? 'Чем отработал, например: ремонт машины'
    : 'Чем отработали, например: две смены в кафе',
);

// Работу человека вы «покупаете» — это трата; свою работу вы продаёте — доход.
const countsAsExpense = computed(() => props.direction === 'given');

const accountingTitle = computed(() =>
  countsAsExpense.value ? 'Учесть работу тратой' : 'Учесть работу доходом',
);

const accountingHint = computed(() =>
  countsAsExpense.value
    ? 'Сумма попадёт в аналитику выбранной категорией вместо «Невозвращённых долгов»'
    : 'Сумма попадёт в аналитику доходом по выбранной категории',
);

const defaultCategoryId = computed(() => props.categories[0]?.id ?? null);

const countInAnalytics = computed({
  get: () => categoryId.value !== null,
  set: (next: boolean) => {
    trigger('selection');
    categoryId.value = next ? defaultCategoryId.value : null;
  },
});
</script>

<template>
  <div data-testid="work-off-field" class="space-y-2">
    <!-- Заметка необязательна: без неё в истории останется просто «Отработка
         долга: Имя», с ней — что именно было сделано -->
    <UInput
      v-model="note"
      size="sm"
      :placeholder="notePlaceholder"
      aria-label="Чем отработал"
      data-testid="work-off-note"
    />

    <!-- Выключено по умолчанию: отработка — прежде всего отметка «долг закрыт»,
         и навязывать ей категорию до того, как о ней спросили, не нужно -->
    <ToggleRow
      v-model="countInAnalytics"
      data-testid="work-off-accounting"
      :title="accountingTitle"
      :description="accountingHint"
    />

    <CategoryChips
      v-if="categoryId !== null"
      :categories="categories"
      :selected-id="categoryId"
      :rows="1"
      searchable
      label="Категория работы"
      @select="categoryId = $event"
    />
  </div>
</template>
