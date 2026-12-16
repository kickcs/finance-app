import { createRouter, createWebHistory } from 'vue-router';
import type { RouteLocationRaw } from 'vue-router';
import { createScrollBehavior } from './scrollBehavior';
import { waitForAuth } from '@/shared/api/composables/useAuth';
import type { User } from '@/shared/api/composables/useAuth';
import { clearTokens } from '@/shared/api/http';
import { queryClient } from '@/shared/api/queryClient';
import { STORAGE_KEYS } from '@/shared/config/storageKeys';
import { platformPage } from '@/shared/lib/platform/platformPage';
import { getPrefetchTargets } from './prefetchTargets';
import {
  PREFETCH_MAP_ELEMENT_ID,
  unpackPrefetchMap,
  type PackedPrefetchMap,
  type PrefetchMap,
} from './prefetchModules';
import { ROUTE_NAMES } from './routeNames';
import { installPageTransitions, requestBackTransition } from './viewTransition';

export {
  transitionName,
  isSlideOrMorph,
  isPageTransitioning,
  usePageTransitionDone,
  finishCssSlide,
  type PageTransition,
} from './viewTransition';

declare module 'vue-router' {
  interface RouteMeta {
    /** Маршрут рисуется десктопной оболочкой как модалка поверх фонового
     *  маршрута (`DesktopLayout`/`AppShell`). На мобиле игнорируется — там
     *  такие маршруты остаются полноэкранными, как раньше. */
    desktopOverlay?: boolean;
  }
}

/**
 * Экономия трафика: на сохранении данных или медленной сети префетч отключаем.
 * Тянуть полтора десятка чанков впрок там, где сама открытая страница грузится
 * тяжело, — прямой вред.
 */
const shouldPrefetch = (): boolean => {
  const connection = (
    navigator as Navigator & {
      connection?: { saveData?: boolean; effectiveType?: string };
    }
  ).connection;
  if (!connection) return true;
  if (connection.saveData) return false;
  return !/(^|-)2g$/.test(connection.effectiveType ?? '');
};

/** Ждём `load`, чтобы префетч не отбирал канал у первой отрисовки. */
const afterLoad = (run: () => void): void => {
  if (document.readyState === 'complete') {
    run();
    return;
  }
  window.addEventListener('load', run, { once: true });
};

// Prefetch page components in two tiers: primary nav pages first, secondary pages later.
const prefetchPages = () => {
  if (!shouldPrefetch()) return;

  // Состав ярусов зависит от платформы: мобильные и десктопные варианты
  // разделённых страниц лежат в разных чанках, и качать чужой — впустую
  // потраченный канал.
  const targets = getPrefetchTargets();
  const names = [...targets.primary, ...targets.secondary];
  if (!names.length) return;

  // Греем сеть и route-chunks, не исполняя модули страниц: их компоненты и
  // скомпилированный код иначе оседают в куче главной. modulepreload всё равно
  // компилирует модули и держит их в памяти, поэтому тянем файлы через fetch.
  const warmed = new Set<string>();
  let prefetchMap: PrefetchMap | null | undefined;
  const loadPrefetchMap = (): PrefetchMap | null => {
    if (!import.meta.env.PROD) return null;
    if (prefetchMap !== undefined) return prefetchMap;
    const element = document.getElementById(PREFETCH_MAP_ELEMENT_ID);
    if (!element?.textContent) {
      prefetchMap = null;
      return prefetchMap;
    }
    try {
      prefetchMap = unpackPrefetchMap(JSON.parse(element.textContent) as PackedPrefetchMap);
      // Текст карты больше не нужен — не держим его в DOM до конца сессии.
      element.remove();
    } catch {
      prefetchMap = null;
    }
    return prefetchMap;
  };

  const loadedPaths = () => {
    const paths = new Set<string>();
    for (const entry of performance.getEntriesByType('resource')) {
      try {
        paths.add(new URL(entry.name).pathname);
      } catch {
        // Невалидный URL ресурса не мешает остальным
      }
    }
    for (const link of document.querySelectorAll<HTMLLinkElement>('link[rel="modulepreload"]')) {
      if (link.href) paths.add(new URL(link.href).pathname);
    }
    return paths;
  };

  const prefetchTier = (tier: string[], evaluate = false) => {
    if (!tier.length) return;

    const map = evaluate ? null : loadPrefetchMap();
    if (!map) {
      // В dev карты сборки нет — оставляем прежний импорт.
      tier.forEach((name) => {
        void Promise.resolve(targets.load(name)).catch(() => {});
      });
      return;
    }

    const loaded = loadedPaths();
    const base = import.meta.env.BASE_URL;
    for (const name of tier) {
      const modulePath = targets.modulePath?.(name);
      const files = modulePath ? map[modulePath] : undefined;
      if (!files) {
        void Promise.resolve(targets.load(name)).catch(() => {});
        continue;
      }
      for (const file of [...files.scripts, ...files.styles]) {
        const url = `${base}${file}`;
        if (loaded.has(new URL(url, location.href).pathname) || warmed.has(url)) continue;
        warmed.add(url);
        // Тело вычитываем: иначе браузер может не докэшировать ответ.
        void fetch(url)
          .then((response) => {
            // 404 — оболочка пережила деплой; fetch не бросает, поэтому зовём то же
            // восстановление, что сработало бы на упавший import().
            if (response.status === 404) {
              window.dispatchEvent(new Event('vite:preloadError', { cancelable: true }));
            }
            return response.text();
          })
          .catch(() => {});
      }
    }
  };

  // Оба яруса ждут `load` и простоя главного потока. Раньше первый ярус
  // вызывался через requestIdleCallback сразу после готовности роутера, а у
  // второго `timeout` задавал лишь крайний срок, не задержку, — в итоге около
  // полутора десятков чанков со своим CSS уезжали в сеть, пока первый экран
  // ещё дорисовывался.
  const idle = (run: () => void, delay: number) =>
    afterLoad(() => {
      window.setTimeout(() => {
        if (typeof requestIdleCallback !== 'undefined') {
          requestIdleCallback(run, { timeout: 4000 });
        } else {
          run();
        }
      }, delay);
    });

  // Вкладки и «Новая транзакция» — почти наверняка следующий экран: модуль исполняем
  // заранее, иначе его компиляция ложится в кадр перехода. Второй ярус только греем в кэше.
  idle(() => prefetchTier(targets.primary, true), 1500);
  idle(() => prefetchTier(targets.secondary), 5000);
};

export const router = createRouter({
  history: createWebHistory(import.meta.env.BASE_URL),
  scrollBehavior: createScrollBehavior(),
  routes: [
    // Main App Layout - wrap all internal pages
    {
      path: '/',
      component: platformPage(
        () => import('@/app/layouts/ui/MobileLayout.vue'),
        () => import('@/app/layouts/ui/DesktopLayout.vue'),
      ),
      meta: { requiresAuth: true, requiresOnboarding: true },
      children: [
        {
          path: '',
          name: ROUTE_NAMES.DASHBOARD,
          component: platformPage(
            () => import('@/pages/dashboard/DashboardPage.vue'),
            () => import('@/pages/dashboard/desktop/DashboardDesktopPage.vue'),
          ),
        },
        {
          path: 'history',
          name: ROUTE_NAMES.HISTORY,
          component: () => import('@/pages/history/HistoryPage.vue'),
          meta: { toastPosition: 'top' },
        },
        {
          path: 'analytics',
          name: ROUTE_NAMES.ANALYTICS,
          component: () => import('@/pages/analytics/AnalyticsPage.vue'),
        },
        {
          path: 'accounts',
          name: ROUTE_NAMES.ACCOUNTS,
          component: platformPage(
            () => import('@/pages/accounts/AccountsPage.vue'),
            () => import('@/pages/accounts/desktop/AccountsDesktopPage.vue'),
          ),
        },
        {
          path: 'portfolio',
          name: ROUTE_NAMES.PORTFOLIO,
          component: platformPage(
            () => import('@/pages/portfolio/PortfolioPage.vue'),
            () => import('@/pages/portfolio/desktop/PortfolioDesktopPage.vue'),
          ),
        },
        {
          path: 'portfolio/:id',
          name: ROUTE_NAMES.PORTFOLIO_CURRENCY,
          component: platformPage(
            () => import('@/pages/portfolio/currency/PortfolioCurrencyPage.vue'),
            () => import('@/pages/portfolio/currency/desktop/PortfolioCurrencyDesktopPage.vue'),
          ),
        },
        {
          path: 'accounts/new',
          name: ROUTE_NAMES.NEW_ACCOUNT,
          component: () => import('@/pages/onboarding/first-account/FirstAccountPage.vue'),
        },
        {
          path: 'accounts/:id',
          name: ROUTE_NAMES.ACCOUNT_DETAIL,
          component: () => import('@/pages/accounts/AccountDetailPage.vue'),
        },
        {
          path: 'transactions/new',
          name: ROUTE_NAMES.NEW_TRANSACTION,
          meta: { desktopOverlay: true },
          component: platformPage(
            () => import('@/pages/transactions/new/AddTransactionPage.vue'),
            () => import('@/pages/transactions/new/desktop/AddTransactionDesktopPage.vue'),
          ),
        },
        {
          path: 'subscriptions',
          name: ROUTE_NAMES.SUBSCRIPTIONS_LIST,
          component: () => import('@/pages/subscriptions/SubscriptionsPage.vue'),
        },
        {
          path: 'subscriptions/new',
          name: ROUTE_NAMES.NEW_SUBSCRIPTION,
          component: () => import('@/pages/subscription-detail/SubscriptionDetailPage.vue'),
        },
        {
          path: 'subscriptions/:id',
          name: ROUTE_NAMES.SUBSCRIPTION_DETAIL,
          component: () => import('@/pages/subscription-detail/SubscriptionDetailPage.vue'),
        },
        {
          path: 'debts',
          name: ROUTE_NAMES.DEBTS_LIST,
          component: () => import('@/pages/debts/list/DebtsListPage.vue'),
        },
        {
          // Раньше `debts/:id`, иначе «person» прочитался бы как id долга.
          path: 'debts/person/:person',
          name: ROUTE_NAMES.DEBT_PERSON,
          component: () => import('@/pages/debts/person/DebtPersonPage.vue'),
        },
        {
          path: 'debts/:id',
          name: ROUTE_NAMES.DEBT_DETAIL,
          component: () => import('@/pages/debts/detail/DebtDetailPage.vue'),
        },
        {
          path: 'profile',
          name: ROUTE_NAMES.PROFILE,
          component: () => import('@/pages/profile/ProfilePage.vue'),
        },
        {
          path: 'changelog',
          name: ROUTE_NAMES.CHANGELOG,
          component: () => import('@/pages/changelog/ChangelogPage.vue'),
        },
        {
          path: 'settings/currency',
          name: ROUTE_NAMES.SETTINGS_CURRENCY,
          component: () => import('@/pages/settings/currency/CurrencySettingsPage.vue'),
        },
        {
          path: 'settings/language',
          name: ROUTE_NAMES.SETTINGS_LANGUAGE,
          component: () => import('@/pages/settings/language/SettingsLanguagePage.vue'),
        },
        {
          path: 'settings/import',
          name: ROUTE_NAMES.SETTINGS_IMPORT,
          component: () => import('@/pages/settings/import/ImportPage.vue'),
        },
        {
          path: 'settings/categories',
          name: ROUTE_NAMES.SETTINGS_CATEGORIES,
          component: () => import('@/pages/settings/categories/CategoriesPage.vue'),
        },
        {
          path: 'people',
          name: ROUTE_NAMES.PEOPLE_LIST,
          component: () => import('@/pages/people/PeopleListPage.vue'),
        },
        {
          path: 'settings/quick-actions',
          name: ROUTE_NAMES.SETTINGS_QUICK_ACTIONS,
          component: () => import('@/pages/settings/quick-actions/QuickActionsSettingsPage.vue'),
        },
        {
          path: 'settings/color',
          name: ROUTE_NAMES.SETTINGS_COLOR,
          component: () => import('@/pages/settings/color/PrimaryColorPage.vue'),
        },
        {
          path: 'scan-receipt',
          name: ROUTE_NAMES.SCAN_RECEIPT,
          component: () => import('@/pages/scan-receipt/ScanReceiptPage.vue'),
          meta: { requiresAuth: true, toastPosition: 'top' },
        },
        {
          path: 'import-inbox',
          name: ROUTE_NAMES.IMPORT_INBOX,
          component: () => import('@/pages/import-inbox/ImportInboxPage.vue'),
          meta: { toastPosition: 'top' },
        },
        {
          path: 'import-inbox/:id',
          name: ROUTE_NAMES.IMPORT_CONFIRM,
          component: () => import('@/pages/import-inbox/confirm/ImportConfirmPage.vue'),
          meta: { toastPosition: 'top' },
        },
        {
          path: 'dashboard/settings',
          name: ROUTE_NAMES.DASHBOARD_SETTINGS,
          component: () => import('@/pages/dashboard-settings/DashboardSettingsPage.vue'),
        },
      ],
    },
    // Welcome onboarding (pre-auth)
    {
      path: '/welcome',
      name: ROUTE_NAMES.WELCOME,
      component: () => import('@/pages/onboarding/welcome/WelcomePage.vue'),
      meta: { guestOnly: true },
    },
    // Auth routes
    {
      path: '/auth/login',
      name: ROUTE_NAMES.LOGIN,
      component: () => import('@/pages/auth/LoginPage.vue'),
      meta: { guestOnly: true },
    },
    {
      path: '/auth/callback',
      name: ROUTE_NAMES.AUTH_CALLBACK,
      component: () => import('@/pages/auth/AuthCallbackPage.vue'),
    },
    // Onboarding - only first account creation (currency is selected per-account now)
    {
      path: '/onboarding/first-account',
      name: ROUTE_NAMES.FIRST_ACCOUNT,
      component: () => import('@/pages/onboarding/first-account/FirstAccountPage.vue'),
      meta: { requiresAuth: true },
    },
    // Legacy redirect for old currency selection route
    {
      path: '/onboarding/currency',
      redirect: '/onboarding/first-account',
    },
    // Публичная страница чека — доступна без авторизации (ссылки /r/<token>)
    {
      path: '/shared/:token',
      name: ROUTE_NAMES.SHARED_RECEIPT,
      component: () => import('@/pages/shared-receipt/SharedReceiptPage.vue'),
    },
    // Публичная сверка по долгам — доступна без авторизации (ссылки /d/<token>)
    {
      path: '/shared-debts/:token',
      name: ROUTE_NAMES.SHARED_DEBTS,
      component: () => import('@/pages/shared-debts/SharedDebtsPage.vue'),
    },
    // Вход из Telegram Mini App — публичный, авторизуется сам по initData
    {
      path: '/tma',
      name: ROUTE_NAMES.TMA_ENTRY,
      component: () => import('@/pages/tma/TmaEntryPage.vue'),
    },
    // Catch-all redirect
    {
      path: '/:pathMatch(.*)*',
      redirect: '/',
    },
  ],
});

// In-memory flag to skip repeated onboarding checks after first success
let onboardingVerified = false;

// Reset onboarding verification flag (call on logout/user switch)
export function resetOnboardingVerified() {
  onboardingVerified = false;
}

// Synchronous onboarding check using verified user data with localStorage as optimistic cache
function checkOnboardingStatusFast(user?: User | null): boolean {
  if (onboardingVerified) return true;

  // Prefer verified server data when available
  if (user?.hasCompletedOnboarding) {
    onboardingVerified = true;
    return true;
  }

  // Fall back to localStorage only as optimistic UX cache (server will re-verify)
  // Do NOT set onboardingVerified here — localStorage can be stale
  return localStorage.getItem(STORAGE_KEYS.ONBOARDING_COMPLETE) === 'true';
}

function hasSeenOnboarding(): boolean {
  return localStorage.getItem(STORAGE_KEYS.HAS_SEEN_ONBOARDING) === 'true';
}

// Synchronous demo expiry check using verified user data only
function checkDemoExpiryFast(user: User): boolean {
  if (!user.isDemo) return false;

  const expiresAt = user.demoExpiresAt;
  if (!expiresAt) return false;

  return new Date(expiresAt) < new Date();
}

// Navigation guard for auth and onboarding
router.beforeEach(async (to, from, next) => {
  // Wait for auth to initialize (optimistic — returns instantly if JWT is valid)
  const user = await waitForAuth();
  const isAuthenticated = !!user;

  // Check if demo account has expired (sync — uses JWT + localStorage)
  if (isAuthenticated && user) {
    if (checkDemoExpiryFast(user)) {
      clearTokens();
      localStorage.removeItem(STORAGE_KEYS.ONBOARDING_COMPLETE);
      localStorage.removeItem(STORAGE_KEYS.SELECTED_CURRENCY);
      localStorage.removeItem(STORAGE_KEYS.DEMO_EXPIRES_AT);
      onboardingVerified = false;
      queryClient.clear();
      next({ name: ROUTE_NAMES.LOGIN });
      return;
    }
  }

  // Route requires authentication
  if (to.meta.requiresAuth && !isAuthenticated) {
    next({ name: hasSeenOnboarding() ? ROUTE_NAMES.LOGIN : ROUTE_NAMES.WELCOME });
    return;
  }

  // Redirect to welcome onboarding before login on first visit
  if (to.name === ROUTE_NAMES.LOGIN && !isAuthenticated && !hasSeenOnboarding()) {
    next({ name: ROUTE_NAMES.WELCOME });
    return;
  }

  // Route is for guests only (login page)
  if (to.meta.guestOnly && isAuthenticated) {
    if (!checkOnboardingStatusFast(user)) {
      next({ name: ROUTE_NAMES.FIRST_ACCOUNT });
    } else {
      next({ name: ROUTE_NAMES.DASHBOARD });
    }
    return;
  }

  // Route requires completed onboarding
  if (to.meta.requiresOnboarding && isAuthenticated) {
    if (!checkOnboardingStatusFast(user)) {
      next({ name: ROUTE_NAMES.FIRST_ACCOUNT });
      return;
    }
  }

  // If onboarding is complete and trying to access onboarding pages
  if (isAuthenticated && to.path.startsWith('/onboarding')) {
    if (checkOnboardingStatusFast(user)) {
      next({ name: ROUTE_NAMES.DASHBOARD });
      return;
    }
  }

  // Prefetch dashboard data while page chunk downloads
  if (to.name === ROUTE_NAMES.DASHBOARD && isAuthenticated && user) {
    import('./dashboardPrefetch').then(({ prefetchDashboardData }) => {
      prefetchDashboardData(user.id);
    });
  }

  next();
});

// После guard'а авторизации: перенаправленная им навигация перехода не заказывает.
installPageTransitions(router);

/** Есть ли запись позади: `history.state.back` сам расставляет vue-router. */
const hasBackEntry = () => Boolean(window.history.state?.back);

/** Кнопка «назад» в приложении — с переходом, в отличие от системного жеста. */
export function navigateBack() {
  // Без записи позади router.back() ничего не сделает, и заказ достался бы чужому переходу.
  if (hasBackEntry()) requestBackTransition();
  router.back();
}

// Явный переход «назад» на конкретный роут (replace) — для экранов, куда
// могли попасть без истории (TMA открывает инбокс через replace).
export function navigateBackTo(to: RouteLocationRaw) {
  requestBackTransition();
  router.replace(to);
}

/**
 * Возврат с фолбэком: страницы, до которых можно дойти без истории (deep link,
 * push-уведомление, TMA-старт через `replace`), не могут просто звать
 * `router.back()` — он молча ничего не делает, и пользователь застревает.
 */
export function goBackOr(fallback: RouteLocationRaw) {
  if (hasBackEntry()) {
    navigateBack();
  } else {
    navigateBackTo(fallback);
  }
}

// Prefetch pages after router is ready
router.isReady().then(() => {
  prefetchPages();
});
