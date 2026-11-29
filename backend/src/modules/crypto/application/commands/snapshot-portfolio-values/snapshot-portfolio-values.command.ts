/** Снимок стоимости портфеля каждого пользователя с криптовалютой на момент `at`. */
export class SnapshotPortfolioValuesCommand {
  constructor(public readonly at: Date) {}
}
