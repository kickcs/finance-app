import { catalogIdFromCryptoKey } from './crypto-key';

/**
 * Долларовые стейблкоины по id каталога. Список зашит, а не берётся из категории каталога:
 * туда попадают и стейблкоины к евро и золоту (ADR 0004).
 */
const USD_STABLECOIN_IDS: ReadonlySet<string> = new Set([
  'tether',
  'usd-coin',
  'dai',
  'first-digital-usd',
  'true-usd',
  'paypal-usd',
  'ethena-usde',
  'usds',
  'binance-usd',
  'paxos-standard',
  'gemini-dollar',
  'frax',
  'liquity-usd',
  'usdd',
  'ripple-usd',
]);

export function isUsdStablecoin(catalogId: string): boolean {
  return USD_STABLECOIN_IDS.has(catalogId);
}

/** Валюта операции — долларовый стейблкоин: ключ из id каталога, id в зашитом списке. */
export function isUsdStablecoinCode(currency: string): boolean {
  const catalogId = catalogIdFromCryptoKey(currency);
  return catalogId !== null && isUsdStablecoin(catalogId);
}
