import { describe, it, expect } from 'vitest';
import type { AccountWithBalances } from '@/entities/account';
import {
  CRYPTO_PLACES,
  OTHER_PLACE_COLOR,
  defaultExistingPlace,
  defaultPlaceChoice,
  describePlace,
  findAccountByName,
  resolvePlaceTarget,
  samePlace,
} from './places';

function account(
  id: string,
  name: string,
  balances: { currency: string; balance: number }[] = [{ currency: 'UZS', balance: 0 }],
): AccountWithBalances {
  return { id, name, color: '#10b981', type: 'basic', balances } as unknown as AccountWithBalances;
}

const card = account('acc-1', 'Хамкор карта', [{ currency: 'UZS', balance: 2_000_000 }]);
const binance = account('acc-2', '  binance ', [{ currency: 'CG:TETHER', balance: 12 }]);

describe('каталог мест', () => {
  it('у каждого места уникальный id и есть буквы для кружка', () => {
    const ids = CRYPTO_PLACES.map((p) => p.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const place of CRYPTO_PLACES) expect(place.monogram.length).toBeGreaterThan(0);
  });
});

describe('resolvePlaceTarget', () => {
  it('биржа из каталога берёт счёт с тем же именем без учёта регистра и пробелов', () => {
    const target = resolvePlaceTarget({ kind: 'catalog', placeId: 'binance' }, [card, binance]);
    expect(target).toEqual({ kind: 'existing', account: binance });
  });

  it('биржа без счёта станет новым счётом с её именем и цветом', () => {
    expect(resolvePlaceTarget({ kind: 'catalog', placeId: 'bybit' }, [card])).toEqual({
      kind: 'new',
      name: 'Bybit',
      color: '#17181E',
    });
  });

  it('«Другое место» без названия не годится, с названием — новый счёт в нейтральном цвете', () => {
    expect(resolvePlaceTarget({ kind: 'other' }, [card], '   ')).toBeNull();
    expect(resolvePlaceTarget({ kind: 'other' }, [card], ' Ledger ')).toEqual({
      kind: 'new',
      name: 'Ledger',
      color: OTHER_PLACE_COLOR,
    });
  });

  it('«Другое место» с именем существующего счёта — этот счёт, а не дубль', () => {
    expect(resolvePlaceTarget({ kind: 'other' }, [card, binance], 'BINANCE')).toEqual({
      kind: 'existing',
      account: binance,
    });
  });

  it('выбранный счёт, которого больше нет, — не цель', () => {
    expect(resolvePlaceTarget({ kind: 'account', accountId: 'gone' }, [card])).toBeNull();
  });
});

describe('describePlace', () => {
  it('биржа помечена новой, пока для неё нет счёта', () => {
    expect(describePlace({ kind: 'catalog', placeId: 'okx' }, [card]).isNew).toBe(true);
    expect(describePlace({ kind: 'catalog', placeId: 'binance' }, [binance]).isNew).toBe(false);
  });

  it('у счёта с именем биржи — её кружок, у обычного счёта — его цвет без букв', () => {
    const branded = describePlace({ kind: 'account', accountId: 'acc-2' }, [binance]);
    expect(branded).toMatchObject({ monogram: 'B', color: '#F0B90B', isNew: false });
    const plain = describePlace({ kind: 'account', accountId: 'acc-1' }, [card]);
    expect(plain).toMatchObject({ name: 'Хамкор карта', monogram: null, color: '#10b981' });
  });

  it('«Другое место» без названия подписано по умолчанию', () => {
    expect(describePlace({ kind: 'other' }, [card]).name).toBe('Другое место');
    expect(describePlace({ kind: 'other' }, [card], 'Ledger').name).toBe('Ledger');
  });
});

describe('места по умолчанию', () => {
  it('счёт, где крипта уже лежит, важнее Binance', () => {
    expect(defaultPlaceChoice([card])).toEqual({ kind: 'catalog', placeId: 'binance' });
    expect(defaultPlaceChoice([card, binance])).toEqual({ kind: 'account', accountId: 'acc-2' });
  });

  it('«У меня уже есть счёт» не предлагает счёт, с которого уходят деньги', () => {
    const other = account('acc-3', 'Наличные');
    expect(defaultExistingPlace([card, other], 'acc-1')).toEqual({
      kind: 'account',
      accountId: 'acc-3',
    });
    expect(defaultExistingPlace([card, other, binance], 'acc-1')).toEqual({
      kind: 'account',
      accountId: 'acc-2',
    });
    expect(defaultExistingPlace([], null)).toBeNull();
  });
});

describe('мелочи', () => {
  it('пустое имя ни с чем не совпадает', () => {
    expect(findAccountByName([account('x', '')], '  ')).toBeUndefined();
  });

  it('samePlace сравнивает по сути выбора', () => {
    expect(samePlace({ kind: 'other' }, { kind: 'other' })).toBe(true);
    expect(
      samePlace({ kind: 'catalog', placeId: 'okx' }, { kind: 'catalog', placeId: 'bybit' }),
    ).toBe(false);
    expect(samePlace(null, { kind: 'other' })).toBe(false);
  });
});
