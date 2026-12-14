<script setup lang="ts">
import { UOverlay } from '@/shared/ui/overlay';
import { UIcon, UToggle } from '@/shared/ui';
import { useHaptics } from '@/shared/lib/haptics';
import { getDebtDisplayName, type Debt } from '../model/types';
import { FORGIVE_LABEL, workOffLabel } from '../lib/settleLabels';

/**
 * Действия долга одной шторкой вместо выпадающего меню.
 *
 * Меню было выпадашкой поверх контента, и его приходилось учить закрываться по
 * клику вне и по Escape — в двух местах по-разному (страница и десктопная
 * панель). Шторка всё это умеет сама, а заодно у закрытого долга те же два
 * действия больше не дублируются отдельной карточкой внизу страницы.
 */
defineProps<{
  modelValue: boolean;
  debt: Debt;
}>();

const emit = defineEmits<{
  'update:modelValue': [value: boolean];
  share: [];
  delete: [];
  reopen: [];
  forgive: [];
  work: [];
  'toggle-private': [value: boolean];
}>();

const { trigger } = useHaptics();

function handleShare() {
  trigger('selection');
  emit('update:modelValue', false);
  emit('share');
}

function handleTogglePrivate(value: boolean) {
  trigger('selection');
  emit('toggle-private', value);
}

function handleReopen() {
  trigger('selection');
  emit('update:modelValue', false);
  emit('reopen');
}

function handleForgive() {
  trigger('selection');
  emit('update:modelValue', false);
  emit('forgive');
}

function handleWork() {
  trigger('selection');
  emit('update:modelValue', false);
  emit('work');
}

function handleDelete() {
  trigger('selection');
  emit('update:modelValue', false);
  emit('delete');
}
</script>

<template>
  <UOverlay
    :model-value="modelValue"
    title="Действия"
    desktop="dialog"
    @update:model-value="emit('update:modelValue', $event)"
  >
    <div data-testid="debt-actions-sheet" class="space-y-1">
      <!-- Редкие способы закрыть долг: основные «всё/часть» стоят кнопками на экране -->
      <template v-if="!debt.is_closed">
        <button
          type="button"
          data-testid="forgive-debt-btn"
          class="flex w-full items-center gap-3 rounded-xl px-3 py-3 text-left transition-colors hover:bg-surface-light dark:hover:bg-surface-dark focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          @click="handleForgive"
        >
          <UIcon
            name="volunteer_activism"
            size="sm"
            class="text-text-tertiary-light dark:text-text-tertiary-dark"
          />
          <span class="min-w-0">
            <span class="block text-body-sm text-text-primary-light dark:text-text-primary-dark">
              {{ FORGIVE_LABEL }}
            </span>
            <span class="block text-caption text-text-tertiary-light dark:text-text-tertiary-dark">
              Долг закроется без денег
            </span>
          </span>
        </button>
        <button
          type="button"
          data-testid="work-debt-btn"
          class="flex w-full items-center gap-3 rounded-xl px-3 py-3 text-left transition-colors hover:bg-surface-light dark:hover:bg-surface-dark focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          @click="handleWork"
        >
          <UIcon
            name="handyman"
            size="sm"
            class="text-text-tertiary-light dark:text-text-tertiary-dark"
          />
          <span class="min-w-0">
            <span class="block text-body-sm text-text-primary-light dark:text-text-primary-dark">
              {{ workOffLabel(debt.debt_type, getDebtDisplayName(debt)) }}
            </span>
            <span class="block text-caption text-text-tertiary-light dark:text-text-tertiary-dark">
              Работа в счёт долга
            </span>
          </span>
        </button>
      </template>

      <!-- У закрытого делиться нечем, у приватного строка гаснет с причиной:
           переключатель приватности стоит следующей строкой, чинится на месте -->
      <button
        v-if="!debt.is_closed"
        type="button"
        data-testid="share-debt-btn"
        :disabled="debt.is_private"
        class="flex w-full items-center gap-3 rounded-xl px-3 py-3 text-left transition-colors hover:bg-surface-light dark:hover:bg-surface-dark focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:pointer-events-none disabled:opacity-50"
        @click="handleShare"
      >
        <UIcon
          name="share"
          size="sm"
          class="text-text-tertiary-light dark:text-text-tertiary-dark"
        />
        <span class="min-w-0">
          <span class="block text-body-sm text-text-primary-light dark:text-text-primary-dark">
            Поделиться долгом
          </span>
          <span class="block text-caption text-text-tertiary-light dark:text-text-tertiary-dark">
            {{ debt.is_private ? 'Сначала откройте сумму' : 'Картинка со сверкой для чата' }}
          </span>
        </span>
      </button>

      <!-- Не кнопка: строка целиком не кликается, потому что переключатель
           здесь и есть управление — тап мимо него не должен ничего менять -->
      <div class="flex items-center justify-between gap-4 rounded-xl px-3 py-3">
        <span class="flex items-center gap-3">
          <UIcon
            name="visibility_off"
            size="sm"
            class="text-text-tertiary-light dark:text-text-tertiary-dark"
          />
          <span class="text-body-sm text-text-primary-light dark:text-text-primary-dark">
            Скрыть сумму
          </span>
        </span>
        <UToggle :model-value="debt.is_private" @update:model-value="handleTogglePrivate" />
      </div>

      <!-- Закрытие правится только отсюда: транзакцию закрытия долг держит за
           собой, и в истории она не редактируется -->
      <button
        v-if="debt.is_closed"
        type="button"
        data-testid="reopen-debt-btn"
        class="flex w-full items-center gap-3 rounded-xl px-3 py-3 text-left transition-colors hover:bg-surface-light dark:hover:bg-surface-dark focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
        @click="handleReopen"
      >
        <UIcon
          name="undo"
          size="sm"
          class="text-text-tertiary-light dark:text-text-tertiary-dark"
        />
        <span class="min-w-0">
          <span class="block text-body-sm text-text-primary-light dark:text-text-primary-dark">
            Отменить закрытие
          </span>
          <span class="block text-caption text-text-tertiary-light dark:text-text-tertiary-dark">
            Долг снова станет активным
          </span>
        </span>
      </button>

      <button
        type="button"
        data-testid="delete-debt-btn"
        class="flex w-full items-center gap-3 rounded-xl px-3 py-3 text-left text-body-sm text-danger transition-colors hover:bg-surface-light dark:hover:bg-surface-dark focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-danger"
        @click="handleDelete"
      >
        <UIcon name="delete" size="sm" />
        Удалить долг
      </button>
    </div>
  </UOverlay>
</template>
