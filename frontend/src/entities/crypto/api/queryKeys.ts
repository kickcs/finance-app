// Справочник и курсы общие для всех пользователей, поэтому ключи без userId; портфель — свой у каждого.
export const cryptoQueryKeys = {
  all: ['crypto'] as const,
  currencies: () => [...cryptoQueryKeys.all, 'currencies'] as const,
  search: (query: string) => [...cryptoQueryKeys.all, 'search', query] as const,
  portfolioPrefix: () => [...cryptoQueryKeys.all, 'portfolio'] as const,
  portfolio: (userId: string) => [...cryptoQueryKeys.portfolioPrefix(), userId] as const,
  // Вне portfolioPrefix: снимки пишутся раз в день, операции их не меняют.
  portfolioHistory: (userId: string) =>
    [...cryptoQueryKeys.all, 'portfolio-history', userId] as const,
};
