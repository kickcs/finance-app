import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { flushPromises } from '@vue/test-utils';
import { ref } from 'vue';
import type { RecordKey } from '@/shared/api/recordOnce';
import type { TransactionInsert } from '@/shared/api/database.types';
import { useToast } from '@/shared/lib/composables/useToast';
import { createDebtLedger } from '@/test/mocks/debtLedger';
import { server } from '@/test/mocks/server';
import { useRecordEntry } from './useRecordEntry';

const transfer: TransactionInsert = {
  user_id: 'test-user-1',
  account_id: 'acc-1',
  category_id: 'transfer',
  type: 'transfer',
  amount: 500_000,
  currency: 'UZS',
  date: '2026-12-30T10:00:00.000Z',
  to_account_id: 'acc-2',
  to_amount: 500_000,
  to_currency: 'UZS',
};

const { toasts, dismissAll } = useToast();
const toastText = () => toasts.value[0]?.description?.replace(/\s/g, ' ');

describe('useRecordEntry: комиссии перевода в ответе сервера нет', () => {
  let ledger: ReturnType<typeof createDebtLedger>;
  let key: RecordKey;

  beforeEach(() => {
    ledger = createDebtLedger();
    server.use(...ledger.handlers);
    key = ref(null);
  });
  afterEach(async () => {
    dismissAll();
    await flushPromises();
  });

  const record = (fee_amount?: number) =>
    useRecordEntry().recordOperation(key, { ...transfer, fee_amount });

  it('добавили комиссию после потерянного ответа: она могла не записаться', async () => {
    ledger.dropNext('after');
    await expect(record()).rejects.toThrow();

    await expect(record(5_000)).resolves.toMatchObject({ isAsWanted: false });

    expect(ledger.expenses.size).toBe(1);
    expect(toasts.value).toMatchObject([{ title: 'Уже записано', variant: 'warning' }]);
    expect(toastText()).toMatch(/^Перевод 500 000.*Комиссия.*проверьте в «Истории»/);
  });

  it('комиссия та же — обычный повтор', async () => {
    ledger.dropNext('after');
    await expect(record(5_000)).rejects.toThrow();

    await expect(record(5_000)).resolves.toMatchObject({ isAsWanted: true });

    expect(ledger.expenses.size).toBe(1);
    expect(toasts.value).toEqual([]);
  });
});
