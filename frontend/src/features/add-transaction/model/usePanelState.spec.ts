import { describe, it, expect } from 'vitest';
import { usePanelState } from './usePanelState';
import type { TransactionFormData, TransactionType } from './useTransactionForm';
import type { AccountWithBalances } from '@/entities/account';

// ---------------------------------------------------------------------------
// usePanelState — pure unit tests
// ---------------------------------------------------------------------------

const ACCOUNT: AccountWithBalances = {
  id: 'acc-1',
  user_id: 'user-1',
  name: 'HamkorBank',
  type: 'bank',
  color: '#4F46E5',
  icon: 'account_balance',
  is_archived: false,
  created_at: '2025-01-01T00:00:00.000Z',
  balances: [{ currency: 'UZS', balance: 1_466_615 }],
} as unknown as AccountWithBalances;

describe('валюта долга', () => {
  const EXCHANGE = {
    ...ACCOUNT,
    id: 'acc-exchange',
    balances: [
      { currency: 'CG:BITCOIN', balance: 0.5 },
      { currency: 'USD', balance: 100 },
    ],
  } as unknown as AccountWithBalances;

  function debtState(currency: string, type: TransactionType = 'debt') {
    const emitted: TransactionFormData[] = [];
    const formData = {
      accountId: EXCHANGE.id,
      categoryId: null,
      amount: 0,
      currency,
      description: '',
      date: Date.now(),
      toAccountId: null,
      toAmount: null,
      toCurrency: null,
      feeAmount: 0,
      feeType: 'fixed',
      secondPart: null,
      type,
    } as unknown as TransactionFormData;
    const panel = usePanelState({ formData, accounts: [EXCHANGE] }, (_e, value) =>
      emitted.push(value),
    );
    return { panel, emitted };
  }

  it('криптовалюту в выбор валюты долга не предлагает', () => {
    expect(debtState('USD').panel.availableCurrencies.value).toEqual(['USD']);
  });

  it('криптовалюта, выбранная до переключения на долг, меняется на фиат счёта', () => {
    expect(debtState('CG:BITCOIN').emitted.at(-1)?.currency).toBe('USD');
  });

  it('для расхода криптовалюта счёта остаётся в выборе', () => {
    const { panel, emitted } = debtState('CG:BITCOIN', 'expense');

    expect(panel.availableCurrencies.value).toEqual(['CG:BITCOIN', 'USD']);
    expect(emitted).toEqual([]);
  });
});
