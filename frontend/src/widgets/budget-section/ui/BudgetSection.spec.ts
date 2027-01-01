import { describe, expect, it } from 'vitest';
import { mount } from '@vue/test-utils';
import { mockBudgetResponse } from '@/test/mocks/handlers/budgets';
import BudgetSection from './BudgetSection.vue';

function hasNote(isIncomplete?: boolean) {
  const wrapper = mount(BudgetSection, {
    props: { budget: { ...mockBudgetResponse, isIncomplete }, loading: false, hidden: false },
  });
  return wrapper.find('[data-testid="budget-incomplete"]').exists();
}

describe('BudgetSection', () => {
  it('предупреждает, что траты без курса не вошли в бюджет', () => {
    expect(hasNote(true)).toBe(true);
  });

  it.each([false, undefined])('не предупреждает, когда учтено всё (%s)', (isIncomplete) => {
    expect(hasNote(isIncomplete)).toBe(false);
  });
});
