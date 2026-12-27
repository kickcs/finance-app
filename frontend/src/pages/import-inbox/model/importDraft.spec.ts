import { afterEach, describe, expect, it } from 'vitest';
import { effectScope, type EffectScope } from 'vue';
import type { AccountWithBalances } from '@/entities/account';
import type { ImportedTransaction } from '@/entities/imported-transaction';
import { mockCategoryResponses } from '@/test/mocks/handlers/categories';
import { createImportDraft, type DraftReferences } from './importDraft';

const account = (id: string, currency: string) =>
  ({ id, name: id, balances: [{ currency, balance: 1_000 }] }) as unknown as AccountWithBalances;
const hamkor = account('hamkor', 'UZS');
const uzcard = account('uzcard', 'UZS');
const visa = account('visa', 'USD');

const references = {
  accounts: [hamkor, uzcard, visa],
  expenseCategories: mockCategoryResponses,
  incomeCategories: [],
} as unknown as DraftReferences;

const item = (overrides: Partial<ImportedTransaction> = {}) =>
  ({
    id: 'imp-1',
    type: 'expense',
    amount: -100_000,
    currency: 'UZS',
    merchant: 'ZOOMRAD P2P',
    occurred_at: '2026-12-03T18:35:00.000Z',
    suggested_account_id: 'hamkor',
    suggested_category_id: 'cat-groceries',
    is_cash_withdrawal: false,
    suggested_to_account_id: null,
    ...overrides,
  }) as ImportedTransaction;

let scope: EffectScope | null = null;
function createDraft(overrides: Partial<ImportedTransaction> = {}) {
  scope = effectScope(true);
  const draft = scope.run(() => createImportDraft(item(overrides)))!;
  draft.sync(item(overrides), references);
  return draft;
}
afterEach(() => scope?.stop());

const plain = {
  type: 'expense',
  accountId: 'hamkor',
  currency: 'UZS',
  categoryId: 'cat-groceries',
};

describe('createImportDraft: уход с полного экрана', () => {
  it('незаконченный перевод не оставляет в расходе чужих счёта и валюты', () => {
    const draft = createDraft();
    draft.pickType('transfer');
    draft.enterFullScreen();
    draft.replaceForm({
      ...draft.formData,
      accountId: 'visa',
      currency: 'USD',
      toAccountId: 'hamkor',
      toCurrency: 'UZS',
      description: 'на отпуск',
    });
    draft.leaveFullScreen();

    expect(draft.formData).toMatchObject({
      ...plain,
      amount: 100_000,
      toAccountId: null,
      description: 'на отпуск',
    });
  });

  it('пока заполняли перевод, банк уменьшил сумму — расход возвращается с новой', () => {
    const draft = createDraft();
    draft.enterFullScreen();
    draft.pickType('transfer');
    draft.sync(item({ amount: -80_000 }), references);
    draft.leaveFullScreen();
    expect(draft.formData).toMatchObject({ ...plain, amount: 80_000 });
  });

  it('счёт в другой валюте выбирают только на полном экране', () => {
    const draft = createDraft();
    draft.enterFullScreen();
    draft.selectAccount(visa);
    draft.setAmount(8);
    expect(draft.formData.currency).toBe('USD');
    draft.leaveFullScreen();
    expect(draft.formData).toMatchObject({ ...plain, amount: 100_000 });
  });

  it('вторая часть оплаты: незаполненная снимается, готовая остаётся', () => {
    const draft = createDraft();
    draft.enterFullScreen();
    draft.updateField('secondPart', { accountId: 'uzcard', amount: 0 });
    draft.leaveFullScreen();
    expect(draft.formData.secondPart).toBeNull();
    expect(draft.formData.amount).toBe(100_000);

    draft.enterFullScreen();
    draft.updateField('secondPart', { accountId: 'uzcard', amount: 20_000 });
    draft.updateField('amount', 120_000);
    draft.leaveFullScreen();
    expect(draft.formData.secondPart).toEqual({ accountId: 'uzcard', amount: 20_000 });
    expect(draft.validate()).toBeNull();
  });

  it('ушли посреди записи: перевод сбрасывается, только если она сорвалась', () => {
    const draft = createDraft();
    draft.enterFullScreen();
    draft.pickType('transfer');
    draft.status = 'saving';
    draft.leaveFullScreen();
    expect(draft.type).toBe('transfer');
    draft.status = 'idle';
    expect(draft.formData).toMatchObject(plain);
  });

  it('записанный перевод остаётся переводом: его осталось закрыть', () => {
    const draft = createDraft();
    draft.enterFullScreen();
    draft.pickType('transfer');
    draft.record = { kind: 'transaction', transactionId: 'tx-1', accountId: 'hamkor' };
    draft.leaveFullScreen();
    expect(draft.type).toBe('transfer');
  });
});

describe('createImportDraft: снятие наличных', () => {
  const withdrawal = {
    amount: -60_600,
    merchant: 'HAMKORBANK ATB OLMAZ',
    suggested_category_id: null,
    is_cash_withdrawal: true,
    suggested_to_account_id: 'uzcard',
  };
  const cash = {
    type: 'transfer',
    accountId: 'hamkor',
    toAccountId: 'uzcard',
    amount: 60_000,
    toAmount: 60_000,
    toCurrency: 'UZS',
    feeAmount: 600,
  };

  it('сразу перевод на счёт прошлого снятия, комиссия отдельно', () => {
    const draft = createDraft(withdrawal);
    expect(draft.formData).toMatchObject(cash);
    expect(draft.validate()).toBeNull();
  });

  it('правка комиссии не меняет списанного', () => {
    const draft = createDraft(withdrawal);
    draft.enterFullScreen();
    draft.replaceForm({ ...draft.formData, feeAmount: 0 });
    expect(draft.formData).toMatchObject({ amount: 60_600, toAmount: 60_600, feeAmount: 0 });
    draft.replaceForm({ ...draft.formData, feeType: 'percent', feeAmount: 1 });
    expect(draft.formData).toMatchObject({ amount: 60_000, toAmount: 60_000 });
  });

  it('расходом записывается всё списание, обратно — снова переводом', () => {
    const draft = createDraft(withdrawal);
    draft.pickType('expense');
    expect(draft.formData).toMatchObject({ type: 'expense', amount: 60_600, feeAmount: 0 });
    draft.pickType('transfer');
    expect(draft.formData).toMatchObject(cash);
  });

  it('уход с полного экрана: выбранный счёт остаётся, чужая валюта — нет', () => {
    const draft = createDraft({ ...withdrawal, suggested_to_account_id: null });
    draft.enterFullScreen();
    draft.replaceForm({ ...draft.formData, toAccountId: 'visa', toCurrency: 'USD', toAmount: 5 });
    draft.leaveFullScreen();
    expect(draft.formData).toMatchObject({ ...cash, toAccountId: null, toCurrency: null });

    draft.enterFullScreen();
    draft.replaceForm({ ...draft.formData, toAccountId: 'uzcard', toCurrency: 'UZS' });
    draft.leaveFullScreen();
    expect(draft.formData).toMatchObject(cash);
  });

  it('исправленная комиссия переживает частичную отмену', () => {
    const draft = createDraft(withdrawal);
    draft.replaceForm({ ...draft.formData, feeAmount: 0 });
    draft.sync(item({ ...withdrawal, amount: -40_400 }), references);
    expect(draft.formData).toMatchObject({ amount: 40_400, feeAmount: 0 });
  });

  it('банк отменил часть — комиссия и сумма считаются заново', () => {
    const draft = createDraft(withdrawal);
    draft.sync(item({ ...withdrawal, amount: -40_400 }), references);
    expect(draft.formData).toMatchObject({ amount: 40_000, toAmount: 40_000, feeAmount: 400 });
  });
});
