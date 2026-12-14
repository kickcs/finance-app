import { describe, it, expect } from 'vitest';
import { nextTick, ref } from 'vue';
import { CATEGORY_IDS } from '@/shared/config/categoryIds';
import { INCOME_CATEGORIES, EXPENSE_CATEGORIES, type Category } from '@/entities/category';
import { useSettleForm } from './useSettleForm';

function setup(direction: 'given' | 'taken' = 'given', byWork = false) {
  const total = ref(1000);
  const work = ref(byWork);
  const excessCategories = direction === 'given' ? INCOME_CATEGORIES : EXPENSE_CATEGORIES;
  return { ...useSettleForm({ total, direction, excessCategories, byWork: work }), total, work };
}

describe('useSettleForm', () => {
  it('переплата — сумма больше остатка, ровная сумма ею не считается', () => {
    const f = setup();
    f.paymentAmount.value = 1000;
    expect(f.isOverpayment.value).toBe(false);
    f.paymentAmount.value = 1500;
    expect(f.isOverpayment.value).toBe(true);
  });

  it('отработку больше остатка подрезает до остатка', async () => {
    const f = setup('given', true);
    f.paymentAmount.value = 1500;
    await nextTick();
    expect(f.paymentAmount.value).toBe(1000);
  });

  it('деньги сверх остатка не трогает — они уйдут переплатой', async () => {
    const f = setup();
    f.paymentAmount.value = 1500;
    await nextTick();
    expect(f.paymentAmount.value).toBe(1500);
  });

  it('категория переплаты идёт по направлению долга', () => {
    expect(setup('given').excessCategoryId.value).toBe(CATEGORY_IDS.GIFTS_INCOME);
    expect(setup('taken').excessCategoryId.value).toBe(CATEGORY_IDS.GIFTS);
  });

  // Встроенного `gifts_income` у реального пользователя нет — дефолт ищется в его списке.
  it('дефолт переплаты — категория пользователя, даже если она пришла позже', () => {
    const categories = ref<Category[]>([]);
    const f = useSettleForm({
      total: 1000,
      direction: 'given',
      excessCategories: categories,
      byWork: false,
    });
    categories.value = [
      { id: 'u-salary', name: 'Зарплата', icon: 'payments', color: '#000', type: 'income' },
      { id: 'u-gifts', name: 'Подарки', icon: 'redeem', color: '#000', type: 'income' },
    ];
    expect(f.excessCategoryId.value).toBe('u-gifts');
  });

  it('заполняется черновиком и сбрасывается без него', () => {
    const f = setup('given', true);
    f.fill({
      account_id: 'acc-1',
      payment_amount: 300,
      work_note: 'Ремонт',
      work_category_id: 'c-1',
    });
    expect([f.paymentAmount.value, f.workNote.value, f.workCategoryId.value]).toEqual([
      300,
      'Ремонт',
      'c-1',
    ]);
    f.fill();
    expect([f.paymentAmount.value, f.workNote.value, f.workCategoryId.value]).toEqual([
      0,
      '',
      null,
    ]);
  });
});
