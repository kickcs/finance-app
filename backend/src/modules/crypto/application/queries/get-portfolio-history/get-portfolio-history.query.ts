/** Стоимость портфеля в USD по дням, от старых к новым. */
export class GetPortfolioHistoryQuery {
  constructor(public readonly userId: string) {}
}
