import { computed } from 'vue';
import { useQuickActionLongPress } from '@/features/configure-quick-action';
import { DEFAULT_QUICK_ACTION_CATEGORY } from '@/entities/quick-action';
import { useDashboardContext } from './dashboardContext';

/** Слоты быстрых действий с категорией и жестами: общее у плиток десктопа и кругов телефона. */
export function useQuickActionTiles() {
  const ctx = useDashboardContext();

  const resolvedSlots = computed(() =>
    ctx.quickActionSlots.value.map((action) => ({
      action,
      cat: action
        ? (ctx.categoryMap.value.get(action.categoryId) ?? DEFAULT_QUICK_ACTION_CATEGORY)
        : DEFAULT_QUICK_ACTION_CATEGORY,
    })),
  );

  // Ряд одинаковых пустых «+» читается как сломанная сетка: без настроенных
  // действий секция сворачивается в одну кнопку настройки.
  const hasConfiguredActions = computed(() => ctx.quickActionSlots.value.some(Boolean));

  const { onTouchStart, onClick, stopLongPress } = useQuickActionLongPress({
    onLongPress: ctx.handleQuickActionLongPress,
    onClick: ctx.handleQuickActionClick,
  });

  return {
    resolvedSlots,
    hasConfiguredActions,
    onTouchStart,
    onClick,
    stopLongPress,
  };
}
