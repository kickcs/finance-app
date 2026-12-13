import { computed, ref } from 'vue';
import type { useBudget } from '@/entities/budget';
import { useFinancialPeriod } from '@/shared/lib/hooks/useFinancialPeriod';
import { useToast } from '@/shared/lib/composables/useToast';

type BudgetHandle = Pick<
  ReturnType<typeof useBudget>,
  'budget' | 'setDefault' | 'setOverride' | 'removeOverride'
>;

/**
 * Открытие шторки бюджета и её сохранение/сброс. Запросы и инвалидацию даёт
 * `useBudget` вызывающей страницы — сюда приходит он сам, чтобы не заводить второй.
 */
export function useBudgetSheet(handle: BudgetHandle) {
  const { toast } = useToast();
  // Переопределения хранятся по ФИНАНСОВОМУ месяцу — тому же, что бэкенд резолвит
  // для GET /budgets/current; календарный месяц записал бы их не в тот период.
  const { currentPeriod } = useFinancialPeriod();

  const isOpen = ref(false);
  const isOverride = computed(() => handle.budget.value?.budget?.isDefault === false);

  function open() {
    isOpen.value = true;
  }

  // Шторка закрывается сразу: лимит уже лёг в кэш оптимистично, а сброс
  // к дефолту досчитывает сервер — ждать его с открытой шторкой незачем.
  async function save(amount: number) {
    isOpen.value = false;
    try {
      if (isOverride.value) {
        const { year, month } = currentPeriod.value;
        await handle.setOverride(year, month, amount);
      } else {
        await handle.setDefault(amount);
      }
    } catch {
      toast({ title: 'Не удалось сохранить бюджет', variant: 'error' });
    }
  }

  async function reset() {
    isOpen.value = false;
    try {
      const { year, month } = currentPeriod.value;
      await handle.removeOverride(year, month);
    } catch {
      toast({ title: 'Не удалось сбросить бюджет', variant: 'error' });
    }
  }

  return { isOpen, isOverride, open, save, reset };
}
