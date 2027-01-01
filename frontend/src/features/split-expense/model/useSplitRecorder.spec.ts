import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { defineComponent, h, ref } from 'vue';
import { flushPromises } from '@vue/test-utils';
import { http, HttpResponse } from 'msw';
import type { QueryClient } from '@tanstack/vue-query';
import { createTestQueryClient, mockUser, renderWithProviders } from '@/test/test-utils';
import { createDebtLedger } from '@/test/mocks/debtLedger';
import { server } from '@/test/mocks/server';
import type { RecordKey } from '@/shared/api/recordOnce';
import { accountQueryKeys } from '@/entities/account';
import { transactionQueryKeys } from '@/entities/transaction';
import { useToast } from '@/shared/lib/composables/useToast';
import type { Transaction } from '@/shared/api/database.types';
import { useSplitRecorder, type ExpenseToSplit } from './useSplitRecorder';

const DATE = '2026-12-10T09:30:00.000Z';
const dinner: ExpenseToSplit = {
  accountId: 'acc-1',
  categoryId: 'cafe',
  amount: 90_000,
  currency: 'UZS',
  description: 'Ужин',
  date: Date.parse(DATE),
  secondPart: null,
};
const people = [
  { person_name: 'Анна', amount: 30_000 },
  { person_name: 'Коля', amount: 30_000 },
];

const { toasts, dismissAll } = useToast();
const key: RecordKey = ref(null);
let ledger: ReturnType<typeof createDebtLedger>;
let queryClient: QueryClient;
let wrapper: ReturnType<typeof renderWithProviders>;
let recordSplit: ReturnType<typeof useSplitRecorder>['recordSplit'];

const record = (expense: Partial<ExpenseToSplit> = {}, shares = people, quiet = true) =>
  recordSplit(mockUser.id, { ...dinner, ...expense }, shares, { key, quiet });
const recent = () =>
  queryClient.getQueryData<Transaction[]>(transactionQueryKeys.recent(mockUser.id, 10));

beforeEach(() => {
  key.value = null;
  dismissAll();
  ledger = createDebtLedger();
  server.use(...ledger.handlers);
  queryClient = createTestQueryClient();
  queryClient.setDefaultOptions({ queries: { retry: false, gcTime: 60_000 } });
  const Stub = defineComponent({
    setup() {
      ({ recordSplit } = useSplitRecorder());
      return () => h('div');
    },
  });
  wrapper = renderWithProviders(Stub, { provideAuth: { user: mockUser }, queryClient });
});

afterEach(async () => {
  wrapper.unmount();
  dismissAll();
  vi.restoreAllMocks();
  await flushPromises();
});

describe('useSplitRecorder', () => {
  it('расход и долги уходят одним запросом, дата у них одна', async () => {
    const { transaction, debts } = await record();

    expect(ledger.bodies.split).toHaveLength(1);
    expect(transaction).toMatchObject({ amount: 90_000, date: DATE, description: 'Ужин' });
    expect(debts).toMatchObject([
      { person_name: 'Анна', total_amount: 30_000, created_at: DATE },
      { person_name: 'Коля', total_amount: 30_000, created_at: DATE },
    ]);
    expect(debts[0].source_transaction_id).toBe(transaction!.id);
    expect(key.value).toBeNull();
  });

  it('два счёта: первая часть — сумма операции, вторая — отдельно', async () => {
    await record({ secondPart: { accountId: 'acc-2', amount: 40_000 } });

    expect(ledger.bodies.split[0].transaction).toMatchObject({
      accountId: 'acc-1',
      amount: 50_000,
      secondPart: { accountId: 'acc-2', amount: 40_000 },
    });
  });

  it('кто ничего не должен, долга не получает', async () => {
    await record({}, [people[0], { person_name: 'Коля', amount: 0 }]);

    expect(ledger.bodies.split[0].participants).toEqual([{ personName: 'Анна', amount: 30_000 }]);
  });

  it('записанный расход сразу виден в «последних»', async () => {
    queryClient.setQueryData(transactionQueryKeys.recent(mockUser.id, 10), []);

    const { transaction } = await record();

    expect(recent()?.map((t) => t.id)).toEqual([transaction!.id]);
  });

  it.each(['before', 'after'] as const)(
    'обрыв связи (%s): повтор не задваивает ни расход, ни долги',
    async (when) => {
      ledger.dropNext(when);
      await expect(record()).rejects.toThrow();

      const { transaction } = await record();

      expect([...ledger.expenses.keys()]).toEqual([transaction!.id]);
      expect(ledger.debts.size).toBe(2);
      expect(toasts.value).toHaveLength(0);
    },
  );

  it('форму поправили, а прошлая попытка дошла: второй расход не пишется, об этом сказано', async () => {
    ledger.dropNext('after');
    await expect(record()).rejects.toThrow();

    const { transaction } = await record({ amount: 120_000 });

    expect(transaction?.amount).toBe(90_000);
    expect(ledger.expenses.size).toBe(1);
    expect(toasts.value).toMatchObject([{ variant: 'warning', title: 'Уже записано' }]);
    expect(toasts.value[0].description).toMatch(/^Расход 90\s000.*вам должны: Анна, Коля/);
  });

  it('участников добавили после потерянного ответа: они дописаны к записанному расходу', async () => {
    ledger.dropNext('after');
    await expect(record({ amount: 80_000 }, [])).rejects.toThrow();

    const { transaction, debts } = await record();

    expect(ledger.expenses.size).toBe(1);
    expect(transaction).toMatchObject({ amount: 90_000 });
    expect(debts).toMatchObject([{ person_name: 'Анна' }, { person_name: 'Коля' }]);
    expect(ledger.debts.size).toBe(2);
    expect(toasts.value).toHaveLength(0);
  });

  it('участников дописали, но ответ снова потерян: повтор не задваивает и их', async () => {
    ledger.dropNext('after');
    await expect(record({}, [])).rejects.toThrow();
    ledger.dropNext('after', 'edit');
    await expect(record()).rejects.toThrow();

    await record();

    expect(ledger.expenses.size).toBe(1);
    expect(ledger.debts.size).toBe(2);
    expect(toasts.value).toHaveLength(0);
  });

  it('ответ потерян: остатки, операции и долги запрашиваются заново', async () => {
    queryClient.setQueryData(transactionQueryKeys.recent(mockUser.id, 10), []);
    queryClient.setQueryData(accountQueryKeys.list(mockUser.id), []);
    ledger.dropNext('after');

    await expect(record()).rejects.toThrow();

    const isStale = (queryKey: readonly unknown[]) =>
      queryClient.getQueryState(queryKey)?.isInvalidated;
    expect(isStale(transactionQueryKeys.recent(mockUser.id, 10))).toBe(true);
    expect(isStale(accountQueryKeys.list(mockUser.id))).toBe(true);
  });

  it('отказ сервера ничего не записал: следующая попытка — новая запись', async () => {
    await expect(record({ amount: 50_000 })).rejects.toThrow();
    expect(ledger.expenses.size).toBe(0);
    expect(key.value).toBeNull();

    await record();

    expect(ledger.debts.size).toBe(2);
  });

  describe('плашка', () => {
    it('«Отменить» убирает долги и расход', async () => {
      const deleted: string[] = [];
      server.use(
        http.delete('*/api/transactions/:id', ({ params }) => {
          deleted.push(params.id as string);
          return new HttpResponse(null, { status: 204 });
        }),
      );
      queryClient.setQueryData(transactionQueryKeys.recent(mockUser.id, 10), []);
      const { transaction } = await record({}, people, false);
      expect(toasts.value).toMatchObject([{ variant: 'success', action: { label: 'Отменить' } }]);

      await toasts.value[0].action!.onClick();

      expect(ledger.debts.size).toBe(0);
      expect(deleted).toEqual([transaction!.id]);
      expect(recent()).toEqual([]);
    });

    it('по долгу уже платили: отмена ничего не трогает и говорит об этом', async () => {
      vi.spyOn(console, 'error').mockImplementation(() => {});
      await record({}, people, false);
      ledger.refuseNext(409, 'У участника Анна уже есть платежи');

      expect(await toasts.value[0].action!.onClick()).toBe(false);

      expect(ledger.debts.size).toBe(2);
      expect(toasts.value.some((t) => t.title === 'Не удалось отменить')).toBe(true);
    });

    it('сбой: причина словами сервера', async () => {
      ledger.refuseNext(400, 'Недостаточно средств');
      await expect(record({}, people, false)).rejects.toThrow();

      expect(toasts.value).toMatchObject([{ variant: 'error', title: 'Не записали' }]);
      expect(toasts.value[0].description).toContain('Недостаточно средств');
    });
  });
});
