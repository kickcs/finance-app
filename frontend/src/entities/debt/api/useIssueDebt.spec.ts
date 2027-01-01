import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { defineComponent, h, ref } from 'vue';
import { flushPromises } from '@vue/test-utils';
import type { QueryClient } from '@tanstack/vue-query';
import { createTestQueryClient, renderWithProviders, mockUser } from '@/test/test-utils';
import { server } from '@/test/mocks/server';
import type { RecordKey } from '@/shared/api/recordOnce';
import { createDebtLedger } from '@/test/mocks/debtLedger';
import { accountQueryKeys } from '@/entities/account';
import { useToast } from '@/shared/lib/composables/useToast';
import { useIssueDebt } from './useIssueDebt';

const DATE = '2026-12-10T09:30:00.000Z';

type DebtToIssue = Parameters<ReturnType<typeof useIssueDebt>['issueDebt']>[1];
const given: DebtToIssue = {
  debt_type: 'given',
  person_name: 'Иван',
  amount: 300_000,
  currency: 'UZS',
  account_id: 'acc-1',
  date: DATE,
  moves_money: true,
};

const key: RecordKey = ref(null);
let queryClient: QueryClient;
let ledger: ReturnType<typeof createDebtLedger>;
let wrapper: ReturnType<typeof renderWithProviders>;
let issueDebt: ReturnType<typeof useIssueDebt>['issueDebt'];

const { toasts, dismissAll } = useToast();
const issue = (debt: Partial<DebtToIssue> = {}) =>
  issueDebt(mockUser.id, { ...given, ...debt }, key);

beforeEach(() => {
  key.value = null;
  queryClient = createTestQueryClient();
  queryClient.setDefaultOptions({ queries: { retry: false, gcTime: 60_000 } });
  ledger = createDebtLedger();
  server.use(...ledger.handlers);
  const Stub = defineComponent({
    setup() {
      ({ issueDebt } = useIssueDebt());
      return () => h('div');
    },
  });
  wrapper = renderWithProviders(Stub, { provideAuth: { user: mockUser }, queryClient });
});

afterEach(async () => {
  wrapper.unmount();
  dismissAll();
  await flushPromises();
});

describe('useIssueDebt', () => {
  it('операция, Долг и комиссия уходят одним запросом, дата у них одна', async () => {
    const {
      debts: [debt],
      transaction,
    } = await issue({ fee: 5_000, description: 'на ремонт' });

    expect(ledger.bodies.issue).toHaveLength(1);
    expect(debt).toMatchObject({ total_amount: 300_000, fee_amount: 5_000, created_at: DATE });
    expect(transaction).toMatchObject({ id: debt.transaction_id, amount: 300_000, date: DATE });
  });

  it('без движения денег операции и комиссии нет', async () => {
    const {
      debts: [debt],
      transaction,
    } = await issue({ moves_money: false, fee: 5_000 });

    expect(transaction).toBeNull();
    expect(debt).toMatchObject({ transaction_id: null, fee_amount: 0 });
  });

  it('у взятого долга комиссии нет', async () => {
    const {
      debts: [debt],
    } = await issue({ debt_type: 'taken', fee: 5_000 });

    expect(debt).toMatchObject({ debt_type: 'taken', fee_amount: 0 });
  });

  it('ответ потерян — повтор возвращает записанный долг, а не заводит второй', async () => {
    ledger.dropNext('after');
    await expect(issue()).rejects.toThrow();

    const {
      debts: [debt],
    } = await issue();

    expect([...ledger.debts.keys()]).toEqual([debt.id]);
    expect(ledger.expenses.size).toBe(1);
    expect(toasts.value).toHaveLength(0);
  });

  it.each<[string, Partial<DebtToIssue>]>([
    ['сумма', { amount: 250_000 }],
    ['человек', { person_name: 'Пётр' }],
    ['движение денег', { moves_money: false }],
    ['срок', { next_payment_date: '2027-01-10' }],
  ])('повтор, а форму исправили (%s): записано прежнее, и об этом сказано', async (_, change) => {
    ledger.dropNext('after');
    await expect(issue()).rejects.toThrow();

    const { debts, isAsWanted } = await issue(change);

    expect(isAsWanted).toBe(false);
    expect(debts).toMatchObject([{ person_name: 'Иван', total_amount: 300_000 }]);
    expect(ledger.debts.size).toBe(1);
    expect(toasts.value).toMatchObject([{ variant: 'warning', title: 'Уже записано' }]);
    expect(toasts.value[0].description).toMatch(/^Вам должны 300\s000.*Иван/);
  });

  it('ответ потерян: остатки и долги запрашиваются заново', async () => {
    queryClient.setQueryData(accountQueryKeys.list(mockUser.id), []);
    ledger.dropNext('after');

    await expect(issue()).rejects.toThrow();

    expect(queryClient.getQueryState(accountQueryKeys.list(mockUser.id))?.isInvalidated).toBe(true);
  });

  it('запрос не дошёл — повтор пишет то, что в форме сейчас', async () => {
    ledger.dropNext('before');
    await expect(issue()).rejects.toThrow();

    const {
      debts: [debt],
    } = await issue({ amount: 250_000 });

    expect(debt.total_amount).toBe(250_000);
    expect(toasts.value).toHaveLength(0);
  });

  it('следующий долг получает свой id', async () => {
    await issue();
    await issue();

    expect(ledger.debts.size).toBe(2);
  });
});
