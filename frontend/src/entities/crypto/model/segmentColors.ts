/** Фирменные цвета популярных валют по id каталога: тикеры не уникальны (ADR 0004). */
const BRAND_COLORS: Readonly<Record<string, string>> = {
  bitcoin: '#F7931A',
  ethereum: '#627EEA',
  tether: '#26A17B',
  'usd-coin': '#2775CA',
  'the-open-network': '#0098EA',
  solana: '#9945FF',
  binancecoin: '#F3BA2F',
  tron: '#EB0029',
};

/**
 * Остальным — цвета категорий дизайн-системы. Индиго и фиолетовые оттенки исключены: рядом с ETH
 * и SOL они сливаются. Порядок — от самых далёких от фирменных к более близким.
 */
const PALETTE = [
  '#db2777', // cat-gifts
  '#0891b2', // cat-education
  '#64748b', // cat-other
  '#65a30d', // cat-sport
  '#ea580c', // cat-cafe
  '#0d9488', // cat-family
  '#d97706', // cat-travel
  '#9333ea', // cat-entertainment
];

/** Цвета сегментов в порядке валют; палитра идёт по кругу только для валют без фирменного цвета. */
export function assignSegmentColors(catalogIds: readonly string[]): Map<string, string> {
  const colors = new Map<string, string>();
  let next = 0;
  for (const id of catalogIds) {
    if (colors.has(id)) continue;
    colors.set(id, BRAND_COLORS[id] ?? PALETTE[next++ % PALETTE.length]);
  }
  return colors;
}
