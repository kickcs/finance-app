/** Стоимость портфеля в USD на конец календарного дня пользователя. */
export interface PortfolioValuePoint {
  /** `YYYY-MM-DD` в часовом поясе пользователя. */
  date: string;
  usdValue: number;
}

export interface IPortfolioHistoryRepository {
  /** Одна точка на день: повторный снимок за тот же день её перезаписывает. */
  save(userId: string, point: PortfolioValuePoint): Promise<void>;
  /** Ряд по дням, от старых к новым. */
  findByUser(userId: string): Promise<PortfolioValuePoint[]>;
}

export const PORTFOLIO_HISTORY_REPOSITORY = Symbol('PORTFOLIO_HISTORY_REPOSITORY');
