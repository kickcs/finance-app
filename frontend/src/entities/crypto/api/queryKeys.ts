// Справочник и курсы общие для всех пользователей, поэтому ключи без userId.
export const cryptoQueryKeys = {
  all: ['crypto'] as const,
  currencies: () => [...cryptoQueryKeys.all, 'currencies'] as const,
  search: (query: string) => [...cryptoQueryKeys.all, 'search', query] as const,
};
