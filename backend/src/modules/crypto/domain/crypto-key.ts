/**
 * Ключ криптовалюты в полях валюты (ADR 0004). Префикс с двоеточием не даёт ключу совпасть с
 * трёхбуквенным кодом фиата (у каталога есть id `dai`), а id каталога всегда в нижнем регистре,
 * поэтому верхний регистр, к которому приводит `Currency`, обратим.
 */
const CRYPTO_KEY_PREFIX = 'CG:';

/** Формат id каталога: по нему же отсекается всё, что не может быть ключом. */
export const CATALOG_ID_PATTERN = /^[a-z0-9][a-z0-9._-]{0,89}$/;

export function cryptoKeyFromCatalogId(catalogId: string): string {
  return `${CRYPTO_KEY_PREFIX}${catalogId.toUpperCase()}`;
}

export function catalogIdFromCryptoKey(code: string): string | null {
  const normalized = code.trim().toUpperCase();
  if (!normalized.startsWith(CRYPTO_KEY_PREFIX)) return null;
  const catalogId = normalized.slice(CRYPTO_KEY_PREFIX.length).toLowerCase();
  return CATALOG_ID_PATTERN.test(catalogId) ? catalogId : null;
}
