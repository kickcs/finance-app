import { describe, it, expect, afterEach, vi } from 'vitest';
import { defineComponent, h, nextTick, onMounted, onUnmounted, ref } from 'vue';
import { useRoute } from 'vue-router';
import { flushPromises } from '@vue/test-utils';
import { renderWithProviders, createTestRouter, mockUser } from '@/test/test-utils';
import { setIsDesktopForTests } from '@/shared/lib/platform';

vi.mock('@/app/layouts/model/useLayoutData', () => ({
  useLayoutData: () => ({
    userName: { value: 'Тест' },
    greeting: { value: 'Добрый день' },
    totalBalance: { value: 1000 },
    currency: { value: 'UZS' },
    isHidden: { value: false },
    toggleHidden: vi.fn(),
    isLoading: { value: false },
  }),
}));

const Stub = defineComponent({ setup: () => () => h('div', 'страница') });

function mountLayout(component: unknown) {
  const router = createTestRouter([{ path: '/', component: Stub }]);
  return renderWithProviders(component as never, { router, provideAuth: { user: mockUser } });
}

afterEach(() => setIsDesktopForTests(null));

describe('оболочки приложения', () => {
  it('мобильная оболочка показывает нижнюю навигацию и не монтирует сайдбар', async () => {
    setIsDesktopForTests(false);
    const { default: MobileLayout } = await import('./MobileLayout.vue');
    const wrapper = mountLayout(MobileLayout);
    await flushPromises();
    // LiquidGlassBottomNav грузится через defineAsyncComponent реальным
    // динамическим import — микротасков flushPromises() не хватает, чтобы
    // дождаться его разрешения, нужно дождаться именно динамические импорты.
    await vi.dynamicImportSettled();
    await flushPromises();

    expect(wrapper.find('[data-testid="bottom-nav"]').exists()).toBe(true);
    expect(wrapper.find('aside[aria-label="Навигационная панель"]').exists()).toBe(false);
  });

  it('страница со своей панелью действий прячет нижнюю навигацию, пока панель на экране', async () => {
    setIsDesktopForTests(false);
    const { useSuppressBottomNav } = await import('@/shared/lib/composables');
    const panelShown = ref(false);
    const Page = defineComponent({
      setup() {
        useSuppressBottomNav(panelShown);
        return () => h('div', 'страница');
      },
    });
    const router = createTestRouter([{ path: '/', component: Page }]);
    const { default: MobileLayout } = await import('./MobileLayout.vue');
    const wrapper = renderWithProviders(MobileLayout as never, {
      router,
      provideAuth: { user: mockUser },
    });
    await flushPromises();
    await vi.dynamicImportSettled();
    await flushPromises();
    expect(wrapper.find('[data-testid="bottom-nav"]').exists()).toBe(true);

    panelShown.value = true;
    await flushPromises();
    expect(wrapper.find('[data-testid="bottom-nav"]').exists()).toBe(false);

    wrapper.unmount();
    const { isBottomNavSuppressed } = await import('@/shared/lib/composables');
    expect(isBottomNavSuppressed.value).toBe(false);
  });

  it('десктопная оболочка показывает сайдбар и не монтирует нижнюю навигацию', async () => {
    setIsDesktopForTests(true);
    const { default: DesktopLayout } = await import('./DesktopLayout.vue');
    const wrapper = mountLayout(DesktopLayout);
    await flushPromises();

    expect(wrapper.find('aside[aria-label="Навигационная панель"]').exists()).toBe(true);
    expect(wrapper.find('[data-testid="bottom-nav"]').exists()).toBe(false);
  });

  it('на десктопе разделы сменяются кроссфейдом, а не слайдом', async () => {
    setIsDesktopForTests(true);
    document.startViewTransition = ((update: () => Promise<void>) => {
      const updateCallbackDone = Promise.resolve().then(update);
      return {
        updateCallbackDone,
        ready: updateCallbackDone,
        finished: updateCallbackDone,
        skipTransition: () => {},
      };
    }) as unknown as Document['startViewTransition'];
    const { transitionName, router: appRouter } = await import('@/app/router');
    // Первая навигация приложения идёт без перехода — уходить ещё не с чего.
    await appRouter.push('/shared/a');
    await appRouter.push('/shared-debts/b');
    Reflect.deleteProperty(document, 'startViewTransition');

    expect(transitionName.value).toBe('fade');
  });

  it('слайд играет CSS-переход: уходящая страница остаётся на экране со своим маршрутом', async () => {
    setIsDesktopForTests(false);
    const { default: MobileLayout } = await import('./MobileLayout.vue');
    const { transitionName } = await import('@/app/router');
    const DebtStub = defineComponent({
      setup() {
        const pageRoute = useRoute();
        return () =>
          h('div', { 'data-testid': 'debt' }, `долг ${pageRoute.params.id ?? 'не найден'}`);
      },
    });
    const router = createTestRouter([
      { path: '/', component: Stub },
      { path: '/debts/:id', component: DebtStub },
    ]);
    await router.push('/debts/42');
    const wrapper = renderWithProviders(MobileLayout, {
      router,
      provideAuth: { user: mockUser },
      global: { stubs: { transition: false } },
    });
    await flushPromises();

    transitionName.value = 'slide-back';
    try {
      await router.push('/');
      await nextTick();
      await nextTick();
      const pages = wrapper.findAll('.vt-page');
      expect(pages.map((page) => page.classes('slide-back-leave-active'))).toEqual([true, false]);
      // Vue гасит эффекты уходящей страницы сразу, DOM живёт до конца слайда — новый id она не видит.
      expect(pages[0].text()).toBe('долг 42');
    } finally {
      transitionName.value = 'none';
    }
  });

  it('на маршруте-оверлее десктопная оболочка держит фоновую страницу под модалкой', async () => {
    setIsDesktopForTests(true);
    const { default: DesktopLayout } = await import('./DesktopLayout.vue');

    const router = createTestRouter([
      { path: '/', component: { template: '<div data-testid="dashboard-stub">дашборд</div>' } },
      {
        path: '/transactions/new',
        meta: { desktopOverlay: true },
        component: { template: '<div data-testid="overlay-stub">оверлей</div>' },
      },
    ]);

    const wrapper = renderWithProviders(DesktopLayout, {
      router,
      provideAuth: { user: mockUser },
    });
    await flushPromises();

    await router.push('/transactions/new');
    await flushPromises();

    expect(wrapper.find('[data-testid="dashboard-stub"]').exists()).toBe(true);
    expect(wrapper.find('[data-testid="overlay-stub"]').exists()).toBe(true);
  });

  it('мобильная оболочка игнорирует desktopOverlay — маршрут остаётся полноэкранным', async () => {
    setIsDesktopForTests(false);
    const { default: MobileLayout } = await import('./MobileLayout.vue');

    const router = createTestRouter([
      { path: '/', component: { template: '<div data-testid="dashboard-stub">дашборд</div>' } },
      {
        path: '/transactions/new',
        meta: { desktopOverlay: true },
        component: { template: '<div data-testid="overlay-stub">оверлей</div>' },
      },
    ]);

    const wrapper = renderWithProviders(MobileLayout, {
      router,
      provideAuth: { user: mockUser },
    });
    await flushPromises();
    await vi.dynamicImportSettled();
    await flushPromises();

    await router.push('/transactions/new');
    await flushPromises();

    expect(wrapper.find('[data-testid="overlay-stub"]').exists()).toBe(true);
    expect(wrapper.find('[data-testid="dashboard-stub"]').exists()).toBe(false);
  });

  it('фон под оверлеем продолжает видеть собственный маршрут (query не теряется)', async () => {
    setIsDesktopForTests(true);
    const { default: DesktopLayout } = await import('./DesktopLayout.vue');

    // Имитирует AccountsDesktopPage: выбор счёта живёт в `route.query.id`.
    const AccountsStub = defineComponent({
      setup() {
        const bgRoute = useRoute();
        return () => h('div', { 'data-testid': 'bg-query' }, String(bgRoute.query.id ?? ''));
      },
    });

    const router = createTestRouter([
      { path: '/', component: { template: '<div />' } },
      { path: '/accounts', component: AccountsStub },
      {
        path: '/transactions/new',
        meta: { desktopOverlay: true },
        component: { template: '<div data-testid="overlay-stub">оверлей</div>' },
      },
    ]);

    const wrapper = renderWithProviders(DesktopLayout, {
      router,
      provideAuth: { user: mockUser },
    });

    await router.push('/accounts?id=acc-1');
    await flushPromises();
    expect(wrapper.find('[data-testid="bg-query"]').text()).toBe('acc-1');

    await router.push('/transactions/new');
    await flushPromises();

    // Фон остаётся на /accounts?id=acc-1 — useRoute() внутри него не должен
    // схлопнуться в роут оверлея.
    expect(wrapper.find('[data-testid="bg-query"]').text()).toBe('acc-1');
    expect(wrapper.find('[data-testid="overlay-stub"]').exists()).toBe(true);
  });

  it('фон не размонтируется при открытии и закрытии модального маршрута', async () => {
    setIsDesktopForTests(true);
    const { default: DesktopLayout } = await import('./DesktopLayout.vue');

    const mounts: string[] = [];
    const unmounts: string[] = [];
    const DashboardStub = defineComponent({
      setup() {
        onMounted(() => mounts.push('bg'));
        onUnmounted(() => unmounts.push('bg'));
        return () => h('div', 'дашборд');
      },
    });

    const router = createTestRouter([
      { path: '/', component: DashboardStub },
      {
        path: '/transactions/new',
        meta: { desktopOverlay: true },
        component: { template: '<div data-testid="overlay-stub">оверлей</div>' },
      },
    ]);

    renderWithProviders(DesktopLayout, { router, provideAuth: { user: mockUser } });
    await flushPromises();
    expect(mounts).toEqual(['bg']);

    await router.push('/transactions/new');
    await flushPromises();
    await router.push('/');
    await flushPromises();

    expect(mounts).toEqual(['bg']);
    expect(unmounts).toEqual([]);
  });

  it('навигация на фоне, меняющая только query, не перемонтирует страницу', async () => {
    // Регресс: `:key` фона был навешен на `backgroundPath` (fullPath, с
    // query) — router.replace({ query }) (так `AccountsDesktopPage` и
    // useDebtsPage пишут выбор в URL) менял `fullPath` и поэтому
    // размонтировал и заново монтировал страницу под ним.
    setIsDesktopForTests(true);
    const { default: DesktopLayout } = await import('./DesktopLayout.vue');

    const mounts: string[] = [];
    const DebtsStub = defineComponent({
      setup() {
        onMounted(() => mounts.push('debts'));
        return () => h('div', 'долги');
      },
    });

    const router = createTestRouter([
      { path: '/', component: { template: '<div />' } },
      { path: '/debts', component: DebtsStub },
    ]);

    await router.push('/debts');
    renderWithProviders(DesktopLayout, { router, provideAuth: { user: mockUser } });
    await flushPromises();
    expect(mounts).toEqual(['debts']);

    await router.replace('/debts?person=Alice');
    await flushPromises();

    expect(mounts).toEqual(['debts']);
  });
});
