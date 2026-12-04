import type { AccountWithBalances } from '@/entities/account';
import { isFiatCurrencyCode } from '@/shared/lib/format/currency';

export type CryptoPlaceKind = 'exchange' | 'wallet';

/** Биржа или кошелёк из каталога: счёт для него создаётся сам при первом сохранении. */
export interface CryptoPlace {
  id: string;
  name: string;
  kind: CryptoPlaceKind;
  /** Буквы на кружке вместо логотипа: логотипы бирж не тянем из сети. */
  monogram: string;
  /** Фирменный цвет: фон кружка и цвет созданного счёта. */
  color: string;
  textColor: string;
}

export const CRYPTO_PLACES = [
  {
    id: 'binance',
    name: 'Binance',
    kind: 'exchange',
    monogram: 'B',
    color: '#F0B90B',
    textColor: '#1E2026',
  },
  {
    id: 'bybit',
    name: 'Bybit',
    kind: 'exchange',
    monogram: 'By',
    color: '#17181E',
    textColor: '#F7A600',
  },
  {
    id: 'okx',
    name: 'OKX',
    kind: 'exchange',
    monogram: 'OK',
    color: '#0D0D14',
    textColor: '#FFFFFF',
  },
  {
    id: 'telegram-wallet',
    name: 'Кошелёк Telegram',
    kind: 'wallet',
    monogram: 'W',
    color: '#2AABEE',
    textColor: '#FFFFFF',
  },
  {
    id: 'trust-wallet',
    name: 'Trust Wallet',
    kind: 'wallet',
    monogram: 'T',
    color: '#3375BB',
    textColor: '#FFFFFF',
  },
] as const satisfies readonly CryptoPlace[];

export type CryptoPlaceId = (typeof CRYPTO_PLACES)[number]['id'];

export const PLACE_KIND_LABEL: Readonly<Record<CryptoPlaceKind, string>> = {
  exchange: 'биржа',
  wallet: 'кошелёк',
};

/** «Другое место»: название вводят руками, кружок — в цветах интерфейса, а не бренда. */
export const OTHER_PLACE = { name: 'Другое место', monogram: '+' } as const;

/** Счёт места — обычный счёт с иконкой кошелька. */
export const PLACE_ACCOUNT_ICON = 'account_balance_wallet';
/** Цвет счёта для «Другого места»: бренда нет, нейтральный из палитры счетов. */
export const OTHER_PLACE_COLOR = '#64748b';

/** Что выбрано местом: биржа из каталога, уже существующий счёт или своё название. */
export type PlaceChoice =
  | { kind: 'catalog'; placeId: CryptoPlaceId }
  | { kind: 'account'; accountId: string }
  | { kind: 'other' };

export function getCryptoPlace(id: string): CryptoPlace | undefined {
  return CRYPTO_PLACES.find((place) => place.id === id);
}

function normalizeName(name: string): string {
  return name.trim().toLocaleLowerCase('ru-RU');
}

/** Счёт с тем же именем без учёта регистра: «binance» — тот же Binance, дубль не нужен. */
export function findAccountByName<T extends Pick<AccountWithBalances, 'name'>>(
  accounts: readonly T[],
  name: string,
): T | undefined {
  const key = normalizeName(name);
  if (!key) return undefined;
  return accounts.find((account) => normalizeName(account.name) === key);
}

/** Место каталога, чьё имя носит счёт: у такого счёта кружок бренда вместо точки. */
export function catalogPlaceOfAccount(name: string): CryptoPlace | undefined {
  const key = normalizeName(name);
  return CRYPTO_PLACES.find((place) => normalizeName(place.name) === key);
}

export function samePlace(a: PlaceChoice | null, b: PlaceChoice | null): boolean {
  if (!a || !b || a.kind !== b.kind) return false;
  if (a.kind === 'catalog') return a.placeId === (b as typeof a).placeId;
  if (a.kind === 'account') return a.accountId === (b as typeof a).accountId;
  return true;
}

/** Во что превратится выбор места при сохранении: в существующий счёт или в новый. */
export type PlaceTarget =
  | { kind: 'existing'; account: AccountWithBalances }
  | { kind: 'new'; name: string; color: string };

/** `null` — у «Другого места» ещё нет названия или выбранного счёта больше нет. */
export function resolvePlaceTarget(
  choice: PlaceChoice,
  accounts: readonly AccountWithBalances[],
  otherName = '',
): PlaceTarget | null {
  if (choice.kind === 'account') {
    const account = accounts.find((a) => a.id === choice.accountId);
    return account ? { kind: 'existing', account } : null;
  }
  const catalog = choice.kind === 'catalog' ? getCryptoPlace(choice.placeId) : undefined;
  const name = catalog?.name ?? otherName.trim();
  if (!name) return null;
  const existing = findAccountByName(accounts, name);
  if (existing) return { kind: 'existing', account: existing };
  return { kind: 'new', name, color: catalog?.color ?? OTHER_PLACE_COLOR };
}

/** Как место выглядит в чипе и списке. */
export interface PlaceView {
  name: string;
  /** `null` — у счёта без бренда вместо кружка с буквами цветная точка. */
  monogram: string | null;
  /** `null` — цвета интерфейса, а не бренда («Другое место»). */
  color: string | null;
  textColor: string | null;
  /** Счёт появится при сохранении. */
  isNew: boolean;
}

export function describePlace(
  choice: PlaceChoice,
  accounts: readonly AccountWithBalances[],
  otherName = '',
): PlaceView {
  if (choice.kind === 'catalog') {
    const place = getCryptoPlace(choice.placeId)!;
    return {
      name: place.name,
      monogram: place.monogram,
      color: place.color,
      textColor: place.textColor,
      isNew: !findAccountByName(accounts, place.name),
    };
  }
  if (choice.kind === 'account') {
    const account = accounts.find((a) => a.id === choice.accountId);
    const brand = account ? catalogPlaceOfAccount(account.name) : undefined;
    return {
      name: account?.name ?? 'Счёт',
      monogram: brand?.monogram ?? null,
      color: brand?.color ?? account?.color ?? null,
      textColor: brand?.textColor ?? null,
      isNew: false,
    };
  }
  const name = otherName.trim();
  return {
    name: name || OTHER_PLACE.name,
    monogram: OTHER_PLACE.monogram,
    color: null,
    textColor: null,
    isNew: !findAccountByName(accounts, name),
  };
}

/** Криптовалюта, которая на счёте есть: не фиат и остаток больше нуля. */
export function isHeldCrypto(balance: { currency: string; balance: number }): boolean {
  return !isFiatCurrencyCode(balance.currency) && balance.balance > 0;
}

export function hasCryptoBalance(account: Pick<AccountWithBalances, 'balances'>): boolean {
  return account.balances.some(isHeldCrypto);
}

/** Без выбранного места: счёт, где криптовалюта уже лежит, иначе Binance. */
export function defaultPlaceChoice(accounts: readonly AccountWithBalances[]): PlaceChoice {
  const withCrypto = accounts.find(hasCryptoBalance);
  return withCrypto
    ? { kind: 'account', accountId: withCrypto.id }
    : { kind: 'catalog', placeId: 'binance' };
}

/**
 * «У меня уже есть счёт для криптовалюты»: счёт с ней, иначе первый, с которого деньги не уходят.
 * `null` — счетов нет вовсе.
 */
export function defaultExistingPlace(
  accounts: readonly AccountWithBalances[],
  sourceAccountId: string | null,
): PlaceChoice | null {
  const account =
    accounts.find(hasCryptoBalance) ??
    accounts.find((a) => a.id !== sourceAccountId) ??
    accounts[0];
  return account ? { kind: 'account', accountId: account.id } : null;
}
