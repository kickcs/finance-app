import { describe, it, expect } from 'vitest';
import type { AccountWithBalances } from '@/entities/account';
import { placeNote, suggestsCryptoPurchase } from './cryptoPurchase';

const expense = {
  importType: 'expense' as const,
  reviewType: 'expense' as const,
  merchant: 'TEZ P2P CHIQIM',
  description: 'TEZ P2P CHIQIM',
};

describe('suggestsCryptoPurchase', () => {
  it('P2P в мерчанте расхода — подсказываем, регистр не важен', () => {
    expect(suggestsCryptoPurchase(expense)).toBe(true);
    expect(suggestsCryptoPurchase({ ...expense, merchant: 'zoomrad p2p uz2hu' })).toBe(true);
  });

  it('P2P только в комментарии — тоже подсказываем', () => {
    expect(
      suggestsCryptoPurchase({ ...expense, merchant: null, description: 'перевод p2p продавцу' }),
    ).toBe(true);
  });

  it('без P2P — нет', () => {
    expect(
      suggestsCryptoPurchase({ ...expense, merchant: 'KORZINKA', description: 'KORZINKA' }),
    ).toBe(false);
    expect(suggestsCryptoPurchase({ ...expense, merchant: null, description: '' })).toBe(false);
  });

  it('поступление не бывает покупкой крипты, даже если его отметили расходом', () => {
    expect(suggestsCryptoPurchase({ ...expense, importType: 'income' })).toBe(false);
  });

  it('пользователь уже выбрал доход или перевод — не подсказываем', () => {
    expect(suggestsCryptoPurchase({ ...expense, reviewType: 'income' })).toBe(false);
    expect(suggestsCryptoPurchase({ ...expense, reviewType: 'transfer' })).toBe(false);
  });
});

describe('placeNote', () => {
  it('новое место: счёт появится сам', () => {
    expect(placeNote({ kind: 'new', name: 'Binance', color: '#F0B90B' })).toBe(
      'Счёт «Binance» появится сам, в портфеле его будет видно сразу.',
    );
  });

  it('существующий счёт: монета ляжет на него', () => {
    const account = { id: 'acc-9', name: 'Bybit' } as AccountWithBalances;
    expect(placeNote({ kind: 'existing', account })).toBe(
      'Криптовалюта ляжет на ваш счёт «Bybit».',
    );
  });

  it('место не определено — строки нет', () => {
    expect(placeNote(null)).toBeNull();
  });
});
