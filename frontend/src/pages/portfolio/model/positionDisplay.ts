import { formatPercentage, formatShare } from '@/shared/lib/format/currency';
import { formatUsd, formatUsdPrice, type PortfolioPosition } from '@/entities/crypto';

export interface PositionDisplay {
  share: string | null;
  value: string | null;
  price: string | null;
  /** Изменение цены за сутки — рынок, а не прибыль, поэтому без зелёного и красного. */
  change24h: string | null;
  averagePrice: string | null;
  /** Плашка прибыли; у стейблкоина её нет, вместо неё подпись. */
  profit: { usd: number; percent: number | null } | null;
}

/** Подписи строки валюты — общие для мобильной строки и десктопной таблицы. */
export function describePosition(position: PortfolioPosition): PositionDisplay {
  const change = position.usd_change_24h;
  return {
    share: position.share !== null ? formatShare(position.share * 100) : null,
    value: position.usd_value !== null ? formatUsd(position.usd_value) : null,
    price: position.usd_rate !== null ? formatUsdPrice(position.usd_rate) : null,
    change24h:
      change !== null
        ? `${change < 0 ? '▼' : '▲'}\u00a0${formatPercentage(Math.abs(change))}`
        : null,
    averagePrice:
      position.average_usd_price !== null ? formatUsdPrice(position.average_usd_price) : null,
    profit:
      !position.is_stablecoin && position.unrealized_usd_profit !== null
        ? { usd: position.unrealized_usd_profit, percent: position.unrealized_profit_percent }
        : null,
  };
}
