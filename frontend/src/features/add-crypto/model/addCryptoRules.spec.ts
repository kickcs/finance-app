import { describe, it, expect } from 'vitest';
import type { AccountWithBalances } from '@/entities/account';
import type { ImportedTransaction } from '@/entities/imported-transaction';
import {
  checkOpening,
  checkTransfer,
  defaultSourceCurrency,
  fiatUsdPrice,
  findLinkCandidates,
  spendableBalance,
  usdEstimateLine,
  type TransferCheckInput,
} from './addCryptoRules';

const usdt = { code: 'CG:TETHER', symbol: 'USDT' };

const nbsp = (s: string) => s.replace(/[\u00a0\u202f]/g, ' ');

function transfer(overrides: Partial<TransferCheckInput> = {}) {
  return checkTransfer({
    sent: 1_300_000,
    sentCurrency: 'UZS',
    sentUsdPrice: 0.0001,
    received: 100,
    coin: usdt,
    coinUsdPrice: 1,
    sourceName: 'Хамкор',
    spendable: 2_000_000,
    linked: false,
    sameAccount: false,
    ...overrides,
  });
}

describe('checkTransfer', () => {
  it('курс в разрезе и можно сохранить', () => {
    const { seam, canSubmit } = transfer();
    expect(canSubmit).toBe(true);
    expect(seam.state).toBe('rate');
    expect(nbsp(seam.main)).toContain('13 000');
    expect(seam.deviation?.short).toBe('+30%');
  });

  it('пока сумм нет — подсказка, а не ошибка', () => {
    expect(transfer({ received: 0 })).toMatchObject({
      seam: { state: 'idle', main: 'Впишите, сколько ушло и пришло' },
      canSubmit: false,
    });
    expect(transfer({ coin: null }).seam.main).toBe('Выберите криптовалюту');
  });

  it('больше триллиона не записать', () => {
    expect(transfer({ received: 1e12 + 1 })).toMatchObject({
      seam: { state: 'error', main: 'Больше 1 трлн не записать' },
      canSubmit: false,
    });
  });

  it('нельзя списать больше остатка, но связанное уведомление проверку снимает', () => {
    const over = transfer({ sent: 2_500_000 });
    expect(over.canSubmit).toBe(false);
    expect(over.seam.state).toBe('error');
    expect(nbsp(over.seam.main)).toBe('На «Хамкор» только 2 000 000 UZS');

    expect(transfer({ sent: 2_500_000, linked: true }).canSubmit).toBe(true);
    expect(transfer({ sent: 2_500_000, spendable: null }).canSubmit).toBe(true);
    expect(transfer({ spendable: 0 }).seam.main).toBe('На «Хамкор» нет UZS');
  });

  it('та же монета с двух сторон: разница — комиссия сети, пришло больше — ошибка', () => {
    const coinToCoin = { sentCurrency: 'CG:TETHER', sentUsdPrice: 1, spendable: 200 };
    const fee = transfer({ ...coinToCoin, sent: 100, received: 99.5 }).seam;
    expect(fee).toMatchObject({ deviation: null, state: 'rate' });
    expect(nbsp(fee.main)).toBe('Комиссия сети 0,5 USDT');
    expect(transfer({ ...coinToCoin, sent: 100, received: 100 }).seam.main).toBe(
      'Без комиссии сети',
    );
    expect(transfer({ ...coinToCoin, sent: 100, received: 101 })).toMatchObject({
      seam: { state: 'error', main: 'Пришло больше, чем ушло' },
      canSubmit: false,
    });
  });

  it('тот же счёт и та же криптовалюта — не перевод', () => {
    expect(
      transfer({ sentCurrency: 'CG:TETHER', sent: 10, received: 10, sameAccount: true }),
    ).toMatchObject({ seam: { state: 'error', main: 'Тот же счёт и та же криптовалюта' } });
    // Конвертация внутри счёта в другую криптовалюту — можно.
    expect(transfer({ sameAccount: true }).canSubmit).toBe(true);
  });
});

describe('checkOpening', () => {
  const btc = { code: 'CG:BITCOIN', symbol: 'BTC' };

  it('уплаченное необязательно: без него оценка по сегодняшнему курсу', () => {
    expect(checkOpening({ paidUsd: 0, received: 0.5, coin: btc, coinUsdPrice: 100_000 })).toEqual({
      seam: { main: 'Без суммы оценим по сегодняшнему курсу', deviation: null, state: 'idle' },
      canSubmit: true,
    });
  });

  it('с уплаченным — средняя цена в разрезе', () => {
    const { seam, canSubmit } = checkOpening({
      paidUsd: 30_000,
      received: 0.5,
      coin: btc,
      coinUsdPrice: 100_000,
    });
    expect(canSubmit).toBe(true);
    expect(seam.main).toContain('$60,000.00');
    expect(seam.deviation?.text).toBe('средняя цена');
  });

  it('без количества или монеты не сохранить', () => {
    expect(checkOpening({ paidUsd: 100, received: 0, coin: btc, coinUsdPrice: 1 }).canSubmit).toBe(
      false,
    );
    expect(checkOpening({ paidUsd: 0, received: 1, coin: null, coinUsdPrice: null })).toMatchObject(
      { seam: { main: 'Выберите криптовалюту' }, canSubmit: false },
    );
  });
});

describe('spendableBalance', () => {
  const base = { id: 'a', name: 'A', type: 'basic', credit_limit: null };

  it('у обычного счёта — остаток в валюте', () => {
    const acc = { ...base, balances: [{ currency: 'UZS', balance: 500 }] };
    expect(spendableBalance(acc as unknown as AccountWithBalances, 'UZS')).toBe(500);
    expect(spendableBalance(acc as unknown as AccountWithBalances, 'USD')).toBe(0);
  });

  it('у кредитки — лимит плюс баланс, без лимита предела нет', () => {
    const cc = {
      ...base,
      type: 'credit_card',
      credit_limit: 1000,
      balances: [{ currency: 'UZS', balance: -300 }],
    };
    expect(spendableBalance(cc as unknown as AccountWithBalances, 'UZS')).toBe(700);
    expect(
      spendableBalance({ ...cc, credit_limit: null } as unknown as AccountWithBalances, 'UZS'),
    ).toBeNull();
  });
});

describe('fiatUsdPrice', () => {
  const rates = { USD: 0.0001, EUR: 0.00009 };

  it('считает цену единицы в долларах от курсов основной валюты', () => {
    expect(fiatUsdPrice('USD', 'UZS', null)).toBe(1);
    expect(fiatUsdPrice('UZS', 'UZS', rates)).toBe(0.0001);
    expect(fiatUsdPrice('EUR', 'UZS', rates)).toBeCloseTo(1.111, 3);
    expect(fiatUsdPrice('RUB', 'UZS', rates)).toBeNull();
    expect(fiatUsdPrice('UZS', 'UZS', null)).toBeNull();
  });
});

describe('findLinkCandidates', () => {
  function item(overrides: Partial<ImportedTransaction>): ImportedTransaction {
    return {
      id: 'imp',
      type: 'expense',
      amount: -1_300_000,
      currency: 'UZS',
      merchant: 'P2P',
      card_mask: '*0541',
      occurred_at: '2026-12-03T10:00:00',
      balance_after: null,
      status: 'pending',
      transaction_id: null,
      suggested_account_id: 'acc-1',
      suggested_category_id: null,
      is_cash_withdrawal: false,
      suggested_to_account_id: null,
      created_at: '2026-12-03T10:01:00',
      ...overrides,
    };
  }

  const query = { accountId: 'acc-1', currency: 'UZS', amount: 1_300_000, date: '2026-12-04' };

  it('та же сумма с точностью до единицы, тот же счёт и валюта, в пределах трёх дней', () => {
    const items = [
      item({ id: 'match' }),
      item({ id: 'off-by-half', amount: -1_300_000.5 }),
      item({ id: 'too-far', amount: -1_300_002 }),
      item({ id: 'other-account', suggested_account_id: 'acc-2' }),
      item({ id: 'other-currency', currency: 'USD' }),
      item({ id: 'income', type: 'income' }),
      item({ id: 'done', status: 'confirmed' }),
      item({ id: 'old', occurred_at: '2026-11-30T10:00:00' }),
      item({ id: 'edge', occurred_at: '2026-12-01T23:00:00' }),
    ];
    expect(findLinkCandidates(items, query).map((i) => i.id)).toEqual([
      'match',
      'off-by-half',
      'edge',
    ]);
  });

  it('свежие сверху; без даты списания берётся время уведомления', () => {
    const items = [
      item({ id: 'early', occurred_at: '2026-12-02T09:00:00' }),
      item({ id: 'no-date', occurred_at: null, created_at: '2026-12-04T08:00:00' }),
    ];
    expect(findLinkCandidates(items, query).map((i) => i.id)).toEqual(['no-date', 'early']);
  });

  it('без суммы искать нечего', () => {
    expect(findLinkCandidates([item({})], { ...query, amount: 0 })).toEqual([]);
  });
});

describe('usdEstimateLine', () => {
  it('крупно без центов, мелко с центами, совсем мелко — «меньше цента»', () => {
    expect(usdEstimateLine(0.1, 103_730)).toBe('≈ $10,373 по сегодняшнему курсу');
    expect(usdEstimateLine(12.5, 1)).toBe('≈ $12.50 по сегодняшнему курсу');
    expect(usdEstimateLine(1, 0.000001)).toBe('≈ меньше $0.01 по сегодняшнему курсу');
    expect(usdEstimateLine(30, 100_000)).toBe('≈ $3M по сегодняшнему курсу');
  });

  it('без количества или курса — ничего', () => {
    expect(usdEstimateLine(0, 1)).toBeNull();
    expect(usdEstimateLine(1, null)).toBeNull();
  });
});

describe('defaultSourceCurrency', () => {
  it('основная валюта, затем первый фиат, затем что есть', () => {
    const acc = (currencies: string[]) =>
      ({
        balances: currencies.map((currency) => ({ currency, balance: 0 })),
      }) as unknown as AccountWithBalances;
    expect(defaultSourceCurrency(acc(['USD', 'UZS']), 'UZS')).toBe('UZS');
    expect(defaultSourceCurrency(acc(['CG:TETHER', 'USD']), 'UZS')).toBe('USD');
    expect(defaultSourceCurrency(acc(['CG:TETHER']), 'UZS')).toBe('CG:TETHER');
    expect(defaultSourceCurrency(acc([]), 'UZS')).toBeNull();
  });
});
