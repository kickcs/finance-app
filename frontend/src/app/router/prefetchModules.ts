/**
 * Имена целей префетча и их исходные модули. Общий источник для роутера и
 * сборщика: по этим путям плагин находит итоговые чанки в бандле.
 */
export const PREFETCH_MODULE_PATHS = {
  'history/HistoryPage': 'src/pages/history/HistoryPage.vue',
  'analytics/AnalyticsPage': 'src/pages/analytics/AnalyticsPage.vue',
  'profile/ProfilePage': 'src/pages/profile/ProfilePage.vue',
  'transactions/AddTransactionPage': 'src/pages/transactions/new/AddTransactionPage.vue',
  'transactions/desktop/AddTransactionDesktopPage':
    'src/pages/transactions/new/desktop/AddTransactionDesktopPage.vue',
  'accounts/AccountsPage': 'src/pages/accounts/AccountsPage.vue',
  'accounts/desktop/AccountsDesktopPage': 'src/pages/accounts/desktop/AccountsDesktopPage.vue',
  'accounts/AccountDetailPage': 'src/pages/accounts/AccountDetailPage.vue',
  'debts/DebtsListPage': 'src/pages/debts/list/DebtsListPage.vue',
  'debts/DebtDetailPage': 'src/pages/debts/detail/DebtDetailPage.vue',
  'debts/DebtPersonPage': 'src/pages/debts/person/DebtPersonPage.vue',
  'changelog/ChangelogPage': 'src/pages/changelog/ChangelogPage.vue',
  'settings/CurrencySettingsPage': 'src/pages/settings/currency/CurrencySettingsPage.vue',
  'settings/CategoriesPage': 'src/pages/settings/categories/CategoriesPage.vue',
  'settings/ImportPage': 'src/pages/settings/import/ImportPage.vue',
} as const;

export type PrefetchTargetName = keyof typeof PREFETCH_MODULE_PATHS;

export const PREFETCH_MAP_ELEMENT_ID = 'prefetch-map';

export interface PrefetchAssets {
  scripts: string[];
  styles: string[];
}

export type PrefetchMap = Record<string, PrefetchAssets>;

/** Карта в index.html: общие чанки страниц перечислены один раз, цели ссылаются на них индексами. */
export interface PackedPrefetchMap {
  files: string[];
  targets: Record<string, number[]>;
}

export function packPrefetchMap(map: PrefetchMap): PackedPrefetchMap {
  const files: string[] = [];
  const index = new Map<string, number>();
  const targets: Record<string, number[]> = {};
  for (const [module, assets] of Object.entries(map)) {
    targets[module] = [...assets.scripts, ...assets.styles].map((file) => {
      let i = index.get(file);
      if (i === undefined) {
        i = files.push(file) - 1;
        index.set(file, i);
      }
      return i;
    });
  }
  return { files, targets };
}

export function unpackPrefetchMap(packed: PackedPrefetchMap): PrefetchMap {
  const map: PrefetchMap = {};
  for (const [module, ids] of Object.entries(packed.targets)) {
    const list = ids.map((i) => packed.files[i]).filter(Boolean);
    map[module] = {
      scripts: list.filter((file) => !file.endsWith('.css')),
      styles: list.filter((file) => file.endsWith('.css')),
    };
  }
  return map;
}
