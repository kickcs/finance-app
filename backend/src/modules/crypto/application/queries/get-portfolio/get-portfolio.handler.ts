import { IQueryHandler, QueryBus, QueryHandler } from '@nestjs/cqrs';
import { Inject } from '@nestjs/common';
import { GetPortfolioQuery } from './get-portfolio.query';
import {
  type PortfolioAccountShare,
  type PortfolioPositionResponse,
  type PortfolioResponse,
} from './portfolio.response';
import { isFiatCurrencyCode } from '../../../../../shared/domain/value-objects';
import {
  CRYPTO_CURRENCY_REPOSITORY,
  ICryptoCurrencyRepository,
} from '../../../domain/repositories/crypto-currency.repository.interface';
import { type CryptoCurrency } from '../../../domain/crypto-currency';
import { catalogIdFromCryptoKey } from '../../../domain/crypto-key';
import { isUsdStablecoin } from '../../../domain/stablecoins';
import {
  type Movement,
  QUANTITY_EPSILON,
  foldCostBasis,
  netQuantity,
} from '../../../domain/cost-basis';
import {
  EXCHANGE_RATE_CACHE,
  IExchangeRateCache,
} from '../../../../exchange/application/services/exchange-rate-cache.service';
import { UsdValuationService } from '../../services/usd-valuation.service';
import { USD, toCryptoCurrencyResponse } from '../../services/crypto-currency.response';
import { GetAccountsQuery } from '../../../../accounting/application/queries/get-accounts/get-accounts.query';
import {
  type CryptoLedgerEntry,
  GetCryptoLedgerQuery,
} from '../../../../accounting/application/queries/get-crypto-ledger/get-crypto-ledger.query';
import { GetProfileQuery } from '../../../../identity/application/queries/get-profile/get-profile.query';

interface AccountWithBalances {
  id: string;
  name: string;
  balances: Array<{ currency: string; balance: number }>;
}

interface Holding {
  quantity: number;
  accounts: PortfolioAccountShare[];
}

const USD_FACTOR = 1e8;

function round(value: number): number {
  return Math.round(value * USD_FACTOR) / USD_FACTOR;
}

function roundOrNull(value: number | null): number | null {
  return value === null ? null : round(value);
}

/** Движения криптовалют в операции; фиатные стороны отсеиваются позже. */
function movementsOf(entry: CryptoLedgerEntry, usd: number | null): Array<[string, Movement]> {
  if (entry.isInformational) return [];
  const { currency, amount } = entry;
  switch (entry.type) {
    case 'income':
      return [[currency, { kind: 'in', quantity: amount, usd }]];
    case 'expense':
      return [[currency, { kind: 'out', quantity: amount, usd }]];
    case 'adjustment':
      // Корректировка вниз — недостача без выручки, как комиссия сети.
      return entry.isDebtRelated
        ? [[currency, { kind: 'lost', quantity: amount }]]
        : [[currency, { kind: 'in', quantity: amount, usd }]];
    case 'transfer': {
      const toCurrency = entry.toCurrency ?? currency;
      const toAmount = entry.toAmount ?? amount;
      // Между своими счетами в той же валюте теряется только комиссия сети.
      if (toCurrency === currency) {
        return [[currency, { kind: 'lost', quantity: round(amount - toAmount) }]];
      }
      return [
        [currency, { kind: 'out', quantity: amount, usd }],
        [toCurrency, { kind: 'in', quantity: toAmount, usd }],
      ];
    }
    default:
      return [];
  }
}

/** Валюта на счёте без справочной записи: показываем по id каталога. */
function fallbackCurrency(catalogId: string): CryptoCurrency {
  return {
    catalogId,
    symbol: catalogId,
    name: catalogId,
    imageUrl: null,
    isStablecoin: isUsdStablecoin(catalogId),
    usdChange24h: null,
  };
}

/**
 * Портфель считается из истории операций при каждом запросе (ADR 0003): средняя цена общая по
 * всем счетам, включая скрытые, а количество берётся из балансов счетов.
 */
@QueryHandler(GetPortfolioQuery)
export class GetPortfolioHandler implements IQueryHandler<GetPortfolioQuery> {
  constructor(
    private readonly queryBus: QueryBus,
    @Inject(CRYPTO_CURRENCY_REPOSITORY)
    private readonly directory: ICryptoCurrencyRepository,
    @Inject(EXCHANGE_RATE_CACHE)
    private readonly rates: IExchangeRateCache,
    private readonly usdValuation: UsdValuationService,
  ) {}

  async execute({ userId }: GetPortfolioQuery): Promise<PortfolioResponse> {
    const [accounts, ledger, profile, known] = await Promise.all([
      this.queryBus.execute<GetAccountsQuery, AccountWithBalances[]>(new GetAccountsQuery(userId)),
      this.queryBus.execute<GetCryptoLedgerQuery, CryptoLedgerEntry[]>(
        new GetCryptoLedgerQuery(userId),
      ),
      this.queryBus.execute<GetProfileQuery, { currency: string }>(new GetProfileQuery(userId)),
      this.directory.findAll(),
    ]);

    const holdings = this.holdingsOf(accounts);
    const movements = this.movementsByCurrency(ledger);
    const directory = new Map(known.map((c) => [c.catalogId, c]));

    const positions: PortfolioPositionResponse[] = [];
    for (const code of new Set([...holdings.keys(), ...movements.keys()])) {
      const catalogId = catalogIdFromCryptoKey(code);
      if (!catalogId) continue;
      const position = this.positionOf(
        directory.get(catalogId) ?? fallbackCurrency(catalogId),
        holdings.get(code) ?? { quantity: 0, accounts: [] },
        movements.get(code) ?? [],
      );
      const isOpen = Math.abs(position.quantity) > QUANTITY_EPSILON;
      if (isOpen || (position.realizedUsdProfit ?? 0) !== 0) positions.push(position);
    }

    return this.summarize(positions, profile.currency);
  }

  private holdingsOf(accounts: AccountWithBalances[]): Map<string, Holding> {
    const holdings = new Map<string, Holding>();
    for (const account of accounts) {
      for (const { currency, balance } of account.balances) {
        if (isFiatCurrencyCode(currency)) continue;
        const holding = holdings.get(currency) ?? { quantity: 0, accounts: [] };
        holding.quantity = round(holding.quantity + balance);
        if (balance !== 0) {
          holding.accounts.push({
            accountId: account.id,
            accountName: account.name,
            quantity: balance,
          });
        }
        holdings.set(currency, holding);
      }
    }
    for (const holding of holdings.values()) {
      holding.accounts.sort((a, b) => b.quantity - a.quantity);
    }
    return holdings;
  }

  /** Операция без снимка оценивается по курсу на день ввода — как в аналитике, текущим курсом. */
  private movementsByCurrency(ledger: CryptoLedgerEntry[]): Map<string, Movement[]> {
    const byCurrency = new Map<string, Movement[]>();
    for (const entry of ledger) {
      const sides = [{ amount: entry.amount, currency: entry.currency }];
      if (entry.toAmount !== null && entry.toCurrency !== null) {
        sides.push({ amount: entry.toAmount, currency: entry.toCurrency });
      }
      const usd = entry.usdValue ?? this.usdValuation.snapshot(sides);
      for (const [currency, movement] of movementsOf(entry, usd)) {
        if (isFiatCurrencyCode(currency)) continue;
        const list = byCurrency.get(currency) ?? [];
        list.push(movement);
        byCurrency.set(currency, list);
      }
    }
    return byCurrency;
  }

  private positionOf(
    currency: CryptoCurrency,
    holding: Holding,
    movements: Movement[],
  ): PortfolioPositionResponse {
    const base = toCryptoCurrencyResponse(currency, this.rates);
    const price = base.usdRate;
    const quantity = holding.quantity;
    const usdValue = price === null ? null : quantity * price;
    const noProfit = {
      averageUsdPrice: null,
      usdCost: null,
      unrealizedUsdProfit: null,
      unrealizedProfitPercent: null,
      realizedUsdProfit: null,
    };
    const common = {
      ...base,
      quantity,
      accounts: holding.accounts,
      usdValue: roundOrNull(usdValue),
      share: null,
    };
    if (currency.isStablecoin) return { ...common, ...noProfit };

    // Остаток, которого история не объясняет (баланс задан при создании счёта), — как начальная
    // позиция без суммы до всех операций.
    const unexplained = round(quantity - netQuantity(movements));
    const opening: Movement[] =
      unexplained > QUANTITY_EPSILON
        ? [{ kind: 'in', quantity: unexplained, usd: price === null ? null : unexplained * price }]
        : [];
    const basis = foldCostBasis([...opening, ...movements]);

    const averageUsdPrice =
      basis.cost !== null && basis.quantity > QUANTITY_EPSILON ? basis.cost / basis.quantity : null;
    const usdCost =
      averageUsdPrice !== null ? averageUsdPrice * quantity : quantity === 0 ? 0 : null;
    const unrealized = usdValue !== null && usdCost !== null ? usdValue - usdCost : null;
    return {
      ...common,
      averageUsdPrice: roundOrNull(averageUsdPrice),
      usdCost: roundOrNull(usdCost),
      unrealizedUsdProfit: roundOrNull(unrealized),
      unrealizedProfitPercent:
        unrealized !== null && usdCost !== null && usdCost > 0
          ? round((unrealized / usdCost) * 100)
          : null,
      realizedUsdProfit: roundOrNull(basis.realized),
    };
  }

  private summarize(positions: PortfolioPositionResponse[], currency: string): PortfolioResponse {
    let totalUsdValue = 0;
    let unrealized = 0;
    let cost = 0;
    let realized = 0;
    let isIncomplete = false;
    let rateUpdatedAt: Date | null = null;

    for (const position of positions) {
      if (position.usdValue === null) {
        if (Math.abs(position.quantity) > QUANTITY_EPSILON) isIncomplete = true;
      } else {
        totalUsdValue += position.usdValue;
        const updatedAt = position.rateUpdatedAt;
        if (updatedAt && (!rateUpdatedAt || updatedAt < rateUpdatedAt)) rateUpdatedAt = updatedAt;
      }
      if (position.unrealizedUsdProfit !== null && position.usdCost !== null) {
        unrealized += position.unrealizedUsdProfit;
        cost += position.usdCost;
      }
      realized += position.realizedUsdProfit ?? 0;
    }

    totalUsdValue = round(totalUsdValue);
    for (const position of positions) {
      position.share =
        position.usdValue !== null && totalUsdValue > 0
          ? round(position.usdValue / totalUsdValue)
          : null;
    }
    positions.sort(
      (a, b) =>
        (b.usdValue ?? -Infinity) - (a.usdValue ?? -Infinity) || a.symbol.localeCompare(b.symbol),
    );

    const usdToBase = currency === USD ? 1 : (this.rates.resolve(USD, currency)?.rate ?? null);
    return {
      currency,
      totalUsdValue,
      totalValue: usdToBase === null ? null : round(totalUsdValue * usdToBase),
      unrealizedUsdProfit: round(unrealized),
      unrealizedProfitPercent: cost > 0 ? round((unrealized / cost) * 100) : null,
      realizedUsdProfit: round(realized),
      isIncomplete,
      rateUpdatedAt,
      positions,
    };
  }
}
