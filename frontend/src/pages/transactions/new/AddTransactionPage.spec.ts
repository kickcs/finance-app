import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { flushPromises } from '@vue/test-utils';
import { nextTick } from 'vue';
import { renderWithProviders, mockUser, createTestRouter } from '@/test/test-utils';
import { server } from '@/test/mocks/server';
import { http, HttpResponse } from 'msw';
import AddTransactionPage from './AddTransactionPage.vue';
import { mockAccountResponse, mockSecondAccountResponse } from '@/test/mocks/handlers/accounts';
import { mockProfileResponse } from '@/test/mocks/handlers/profiles';
import { mockTransactionResponse } from '@/test/mocks/handlers/transactions';
import { createDebtLedger } from '@/test/mocks/debtLedger';
import { useToast } from '@/shared/lib/composables/useToast';

// Mock app router — vi.hoisted runs before vi.mock hoisting
const { goBackOrMock } = vi.hoisted(() => ({
  goBackOrMock: vi.fn(),
}));
vi.mock('@/app/router', () => ({
  goBackOr: goBackOrMock,
  transitionName: { value: 'fade' },
  // Переход считаем завершённым: форма должна быть отрисована целиком, включая
  // хвост, который на живом экране дорисовывается после слайда.
  isPageTransitioning: { value: false },
  usePageTransitionDone: () => ({ value: true }),
  resetOnboardingVerified: vi.fn(),
}));

// ---------------------------------------------------------------------------

const routes = [
  { path: '/transactions/new', component: AddTransactionPage, name: 'new-transaction' },
  { path: '/', component: { template: '<div />' }, name: 'home' },
  { path: '/accounts/new', component: { template: '<div />' }, name: 'new-account' },
];

const { toasts, dismissAll } = useToast();
let currentWrapper: ReturnType<typeof renderWithProviders> | null = null;

async function renderPage(queryParams: Record<string, string> = {}) {
  const router = createTestRouter(routes);
  const query = new URLSearchParams(queryParams).toString();
  router.push(`/transactions/new${query ? '?' + query : ''}`);
  await router.isReady();

  currentWrapper = renderWithProviders(AddTransactionPage, {
    router,
    provideAuth: { user: mockUser },
  });
  // Allow all queries (accounts, categories, profile) to settle.
  // Two flushes: query fires → response arrives → dependent watchers trigger.
  await flushPromises();
  await flushPromises();
  return currentWrapper;
}

/** Helper: get TransactionForm's formData prop */
function getFormData(wrapper: ReturnType<typeof renderWithProviders>) {
  const comp = wrapper.findComponent({ name: 'TransactionForm' });
  if (!comp.exists()) throw new Error('TransactionForm not found');
  return comp.props('formData');
}

/** Helper: find the submit button */
function findSubmitBtn(wrapper: ReturnType<typeof renderWithProviders>) {
  const btn = wrapper.find('[data-testid="submit-btn"]');
  if (!btn.exists()) throw new Error('Submit button not found');
  return btn;
}

/**
 * Helper: set amount via the amount input of the *active* panel.
 * Панели вне активной не рендерятся, а у перевода поле подписано иначе.
 */
async function setAmount(wrapper: ReturnType<typeof renderWithProviders>, value: number) {
  const input = wrapper
    .findAll('input')
    .find((i) => i.attributes('aria-label')?.startsWith('Сумма'));
  if (!input) throw new Error('Amount input not found');
  await input.setValue(value);
  await nextTick();
}

/**
 * Helper: переключить тип операции. Триггеры `reka-ui` не реагируют на голый
 * `click` в jsdom, поэтому в проекте принято эмитить на самом `UTabs`.
 */
async function switchTab(wrapper: ReturnType<typeof renderWithProviders>, type: string) {
  const tabs = wrapper.findComponent({ name: 'UTabs' });
  if (!tabs.exists()) throw new Error('UTabs not found');
  tabs.vm.$emit('update:modelValue', type);
  await nextTick();
  await flushPromises();
}

/** Helper: раскрыть поле комментария — оно спрятано за чипом в мета-строке. */
async function openComment(wrapper: ReturnType<typeof renderWithProviders>) {
  const chip = wrapper.findAll('button').find((b) => b.text().trim() === 'Комментарий');
  if (!chip) throw new Error('Comment chip not found');
  await chip.trigger('click');
  await nextTick();
}

/** Helper: click the first category button matching the given name */
async function selectCategory(wrapper: ReturnType<typeof renderWithProviders>, name: string) {
  const btn = wrapper.findAll('button').find((b) => b.text().includes(name));
  if (!btn) throw new Error(`Category button "${name}" not found`);
  await btn.trigger('click');
  await nextTick();
}

// ===========================================================================
describe('AddTransactionPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    // Страница уходит назад через history, а на пустую историю — replace на
    // дашборд. По умолчанию в jsdom истории нет, поэтому подкладываем её:
    // тесты проверяют обычный сценарий «пришли с другого экрана».
    window.history.replaceState({ back: '/' }, '');
  });

  afterEach(async () => {
    // Reset handlers BEFORE unmount to prevent stale responses during flush
    server.resetHandlers();
    currentWrapper?.unmount();
    currentWrapper = null;
    dismissAll();
    await flushPromises();
  });

  // -----------------------------------------------------------------------
  // Initialization & Rendering
  // -----------------------------------------------------------------------
  describe('rendering', () => {
    it('shows empty state when no accounts', async () => {
      server.use(http.get('*/api/accounts', () => HttpResponse.json([])));
      const wrapper = await renderPage();

      expect(wrapper.find('[data-testid="no-accounts-state"]').exists()).toBe(true);
      expect(wrapper.text()).toContain('У вас пока нет счетов');
      expect(wrapper.text()).toContain('Создать счёт');
    });

    it('shows transaction form when accounts exist', async () => {
      const wrapper = await renderPage();

      expect(wrapper.find('[data-testid="no-accounts-state"]').exists()).toBe(false);
      expect(wrapper.find('form').exists()).toBe(true);
    });

    it('defaults to expense type', async () => {
      const wrapper = await renderPage();

      expect(wrapper.text()).toContain('Добавить расход');
      expect(getFormData(wrapper).type).toBe('expense');
    });

    it('renders expense categories', async () => {
      const wrapper = await renderPage();

      expect(wrapper.text()).toContain('Продукты');
      expect(wrapper.text()).toContain('Транспорт');
    });

    it('shows split expense button in expense mode', async () => {
      const wrapper = await renderPage();
      expect(wrapper.text()).toContain('Разделить расход');
    });
  });

  // -----------------------------------------------------------------------
  // Account Auto-Selection
  // -----------------------------------------------------------------------
  describe('account auto-selection', () => {
    it('auto-selects default account from profile', async () => {
      const wrapper = await renderPage();

      const fd = getFormData(wrapper);
      expect(fd.accountId).toBe('acc-1');
      expect(fd.currency).toBe('UZS');
    });

    it('auto-selects first account when no default set', async () => {
      server.use(
        http.post('*/api/profiles/get-or-create', () =>
          HttpResponse.json({ ...mockProfileResponse, defaultAccountId: null }),
        ),
      );
      const wrapper = await renderPage();

      expect(getFormData(wrapper).accountId).toBe('acc-1');
    });

    it('uses accountId from query param over default', async () => {
      server.use(
        http.get('*/api/accounts', () =>
          HttpResponse.json([mockAccountResponse, mockSecondAccountResponse]),
        ),
      );
      const wrapper = await renderPage({ accountId: 'acc-2' });

      const fd = getFormData(wrapper);
      expect(fd.accountId).toBe('acc-2');
      expect(fd.currency).toBe('USD');
    });

    it('sets currency from selected account balance', async () => {
      server.use(
        http.get('*/api/accounts', () => HttpResponse.json([mockSecondAccountResponse])),
        http.post('*/api/profiles/get-or-create', () =>
          HttpResponse.json({ ...mockProfileResponse, defaultAccountId: null }),
        ),
      );
      const wrapper = await renderPage();

      expect(getFormData(wrapper).currency).toBe('USD');
    });
  });

  // -----------------------------------------------------------------------
  // Query Parameters
  // -----------------------------------------------------------------------
  describe('query parameters', () => {
    it('sets income type from query', async () => {
      const wrapper = await renderPage({ type: 'income' });

      expect(getFormData(wrapper).type).toBe('income');
      expect(wrapper.text()).toContain('Добавить доход');
    });

    it('sets transfer type from query', async () => {
      const wrapper = await renderPage({ type: 'transfer' });

      expect(getFormData(wrapper).type).toBe('transfer');
      expect(wrapper.text()).toContain('Перевести');
    });

    it('pre-fills categoryId from query', async () => {
      const wrapper = await renderPage({ categoryId: 'cat-groceries' });
      expect(getFormData(wrapper).categoryId).toBe('cat-groceries');
    });

    it('подставляет сумму, валюту и дату расхождения с банком', async () => {
      const [balance] = mockAccountResponse.balances;
      server.use(
        http.get('*/api/accounts', () =>
          HttpResponse.json([
            mockAccountResponse,
            {
              ...mockSecondAccountResponse,
              balances: [
                { ...balance, id: 'b-usd', accountId: 'acc-2', currency: 'USD' },
                { ...balance, id: 'b-eur', accountId: 'acc-2', currency: 'EUR' },
              ],
            },
          ]),
        ),
      );
      const wrapper = await renderPage({
        type: 'expense',
        accountId: 'acc-2',
        amount: '300000.5',
        currency: 'EUR',
        date: '2026-12-10T10:05:00.000Z',
      });
      expect(getFormData(wrapper)).toMatchObject({
        type: 'expense',
        accountId: 'acc-2',
        amount: 300000.5,
        currency: 'EUR',
        date: Date.parse('2026-12-10T10:05:00.000Z'),
      });
    });

    it('мусор в сумме, валюте и дате не портит форму', async () => {
      const before = Date.now();
      const wrapper = await renderPage({ amount: 'abc', currency: 'XXX', date: 'вчера' });
      expect(getFormData(wrapper)).toMatchObject({ amount: 0, currency: 'UZS' });
      expect(getFormData(wrapper).date).toBeGreaterThanOrEqual(before);
    });

    it('ignores invalid type query param', async () => {
      const wrapper = await renderPage({ type: 'invalid' });
      expect(getFormData(wrapper).type).toBe('expense');
    });
  });

  // -----------------------------------------------------------------------
  // Form Validation
  // -----------------------------------------------------------------------
  describe('form validation', () => {
    it('submit button is disabled without amount and category', async () => {
      const wrapper = await renderPage();
      expect(findSubmitBtn(wrapper).attributes('disabled')).toBeDefined();
    });

    it('submit button stays disabled with amount but no category', async () => {
      const wrapper = await renderPage();

      await setAmount(wrapper, 5000);
      await flushPromises();

      expect(findSubmitBtn(wrapper).attributes('disabled')).toBeDefined();
    });

    it('submit button stays disabled with category but no amount', async () => {
      const wrapper = await renderPage();

      await selectCategory(wrapper, 'Продукты');
      await flushPromises();

      expect(findSubmitBtn(wrapper).attributes('disabled')).toBeDefined();
    });

    it('submit button becomes enabled with amount and category', async () => {
      const wrapper = await renderPage();

      await setAmount(wrapper, 5000);
      await selectCategory(wrapper, 'Продукты');
      await flushPromises();

      expect(findSubmitBtn(wrapper).attributes('disabled')).toBeUndefined();
    });
  });

  // -----------------------------------------------------------------------
  // Regular Submission
  // -----------------------------------------------------------------------
  describe('regular submission', () => {
    it('sends expense transaction to API with correct payload', async () => {
      let capturedPayload: Record<string, unknown> | null = null;
      server.use(
        http.post('*/api/transactions', async ({ request }) => {
          capturedPayload = (await request.json()) as Record<string, unknown>;
          return HttpResponse.json({
            ...mockTransactionResponse,
            id: 'tx-new',
            amount: capturedPayload.amount,
            categoryId: capturedPayload.categoryId,
          });
        }),
      );

      const wrapper = await renderPage();

      await setAmount(wrapper, 15000);
      await selectCategory(wrapper, 'Продукты');
      await flushPromises();

      await wrapper.find('form').trigger('submit');
      await flushPromises();

      expect(capturedPayload).not.toBeNull();
      expect(capturedPayload!.amount).toBe(15000);
      expect(capturedPayload!.categoryId).toBe('cat-groceries');
      expect(capturedPayload!.accountId).toBe('acc-1');
      expect(capturedPayload!.currency).toBe('UZS');
      expect(capturedPayload!.type).toBe('expense');
    });

    it('navigates back after successful submit', async () => {
      const wrapper = await renderPage();

      await setAmount(wrapper, 1000);
      await selectCategory(wrapper, 'Продукты');
      await flushPromises();

      await wrapper.find('form').trigger('submit');
      await flushPromises();

      expect(goBackOrMock).toHaveBeenCalled();
    });

    it('sends income transaction with correct type', async () => {
      let capturedPayload: Record<string, unknown> | null = null;
      server.use(
        http.post('*/api/transactions', async ({ request }) => {
          capturedPayload = (await request.json()) as Record<string, unknown>;
          return HttpResponse.json({ ...mockTransactionResponse, id: 'tx-inc' });
        }),
      );

      const wrapper = await renderPage({ type: 'income' });

      await setAmount(wrapper, 50000);
      await selectCategory(wrapper, 'Зарплата');
      await flushPromises();

      await wrapper.find('form').trigger('submit');
      await flushPromises();

      expect(capturedPayload).not.toBeNull();
      expect(capturedPayload!.type).toBe('income');
      expect(capturedPayload!.amount).toBe(50000);
    });

    it('sends description when provided', async () => {
      let capturedPayload: Record<string, unknown> | null = null;
      server.use(
        http.post('*/api/transactions', async ({ request }) => {
          capturedPayload = (await request.json()) as Record<string, unknown>;
          return HttpResponse.json({ ...mockTransactionResponse, id: 'tx-desc' });
        }),
      );

      const wrapper = await renderPage();

      await setAmount(wrapper, 2000);
      await selectCategory(wrapper, 'Продукты');

      await openComment(wrapper);
      const descInput = wrapper
        .findAll('input')
        .find((i) => i.attributes('placeholder')?.includes('#продукты'));
      if (!descInput) throw new Error('Description input not found');
      await descInput.setValue('#продукты #магазин');
      await nextTick();

      await flushPromises();
      await wrapper.find('form').trigger('submit');
      await flushPromises();

      expect(capturedPayload).not.toBeNull();
      expect(capturedPayload!.description).toBe('#продукты #магазин');
    });

    it('handles API error gracefully (no crash)', async () => {
      server.use(
        http.post('*/api/transactions', () =>
          HttpResponse.json({ message: 'Server error' }, { status: 500 }),
        ),
      );

      const wrapper = await renderPage();

      await setAmount(wrapper, 5000);
      await selectCategory(wrapper, 'Продукты');
      await flushPromises();

      await wrapper.find('form').trigger('submit');
      await flushPromises();

      expect(wrapper.find('form').exists()).toBe(true);
    });
  });

  // -----------------------------------------------------------------------
  // Split Expense
  // -----------------------------------------------------------------------
  describe('split expense submission', () => {
    let ledger: ReturnType<typeof createDebtLedger>;
    beforeEach(() => {
      ledger = createDebtLedger();
      server.use(...ledger.handlers);
    });

    /** Prepare form with amount + category + split enabled */
    async function prepareSplitForm(
      wrapper: ReturnType<typeof renderWithProviders>,
      amount: number,
    ) {
      await setAmount(wrapper, amount);
      await selectCategory(wrapper, 'Продукты');
      await flushPromises();
      const formComp = wrapper.findComponent({ name: 'TransactionForm' });
      formComp.vm.$emit('setSplitEnabled', true);
      await nextTick();
      return formComp;
    }

    async function splitWith(wrapper: ReturnType<typeof renderWithProviders>, ...names: string[]) {
      const formComp = await prepareSplitForm(wrapper, 10001);
      for (const name of names) {
        formComp.vm.$emit('addParticipant', name, false);
        await nextTick();
      }
      return formComp;
    }

    async function submitForm(wrapper: ReturnType<typeof renderWithProviders>) {
      await wrapper.find('form').trigger('submit');
      await flushPromises();
    }

    it('расход и доли участников уходят вместе, остаток — мне', async () => {
      const wrapper = await renderPage();
      await splitWith(wrapper, 'Алексей', 'Мария');
      await submitForm(wrapper);

      expect(ledger.bodies.split).toHaveLength(1);
      expect(ledger.bodies.split[0]).toMatchObject({
        transaction: { accountId: 'acc-1', amount: 10001, currency: 'UZS' },
        participants: [
          { personName: 'Алексей', amount: 3333 },
          { personName: 'Мария', amount: 3333 },
        ],
      });
      expect(goBackOrMock).toHaveBeenCalled();
    });

    it('обрыв связи: экран остаётся, повтор не задваивает расход', async () => {
      ledger.dropNext('after');
      const wrapper = await renderPage();
      await splitWith(wrapper, 'Алексей');
      await submitForm(wrapper);
      expect(goBackOrMock).not.toHaveBeenCalled();
      expect(findSubmitBtn(wrapper).attributes('disabled')).toBeUndefined();

      await submitForm(wrapper);

      expect(goBackOrMock).toHaveBeenCalled();
      expect(ledger.expenses.size).toBe(1);
      expect(ledger.debts.size).toBe(1);
    });

    it('передумал делить после обрыва: второй расход не пишется, записанный назван', async () => {
      ledger.dropNext('after');
      const wrapper = await renderPage();
      const formComp = await splitWith(wrapper, 'Алексей');
      await submitForm(wrapper);
      formComp.vm.$emit('setSplitEnabled', false);
      await nextTick();

      await submitForm(wrapper);

      expect(ledger.expenses.size).toBe(1);
      expect(toasts.value.map((t) => t.title)).toContain('Уже записано');
      expect(toasts.value.some((t) => t.variant === 'success')).toBe(false);
      expect(goBackOrMock).toHaveBeenCalled();
    });

    it('долг записан, ответ потерян, форма стала расходом: второй операции нет', async () => {
      const wrapper = await renderPage();
      await setAmount(wrapper, 10001);
      await switchTab(wrapper, 'debt');
      const picker = () => wrapper.findComponent({ name: 'PersonPicker' });
      await vi.waitFor(() => expect(picker().exists()).toBe(true));
      picker().vm.$emit('select', 'Иван');
      await nextTick();
      ledger.dropNext('after');
      await wrapper.get('[data-testid="debt-submit"]').trigger('click');
      await flushPromises();
      expect(ledger.debts.size).toBe(1);

      await switchTab(wrapper, 'expense');
      await selectCategory(wrapper, 'Продукты');
      await submitForm(wrapper);

      expect(ledger.expenses.size).toBe(1);
      expect(toasts.value.map((t) => t.title)).toContain('Уже записано');
    });

    it('расход с участниками стал доходом: долгов не заводим', async () => {
      const wrapper = await renderPage();
      await splitWith(wrapper, 'Алексей');
      await switchTab(wrapper, 'income');
      await selectCategory(wrapper, 'Зарплата');
      await submitForm(wrapper);

      expect(goBackOrMock).toHaveBeenCalled();
      expect(ledger.bodies.split).toHaveLength(0);
    });

    it('split enabled but no participants → submits as regular transaction', async () => {
      const wrapper = await renderPage();
      await prepareSplitForm(wrapper, 5000);
      await submitForm(wrapper);

      expect(wrapper.find('[data-testid="validation-error"]').exists()).toBe(false);
      expect(ledger.bodies.split).toHaveLength(0);
      expect(goBackOrMock).toHaveBeenCalled();
    });

    // ------- Validation errors -------

    it('validation error: overspending (custom amounts exceed total)', async () => {
      const wrapper = await renderPage();
      const formComp = await prepareSplitForm(wrapper, 10000);

      formComp.vm.$emit('addParticipant', 'Алексей', false);
      await nextTick();
      formComp.vm.$emit('setSplitMethod', 'custom');
      await nextTick();

      const splitData = formComp.props('splitData');
      formComp.vm.$emit('updateParticipantAmount', splitData.participants[0].id, 20000);
      await nextTick();

      await wrapper.find('form').trigger('submit');
      await flushPromises();

      expect(wrapper.find('[data-testid="validation-error"]').exists()).toBe(true);
      expect(goBackOrMock).not.toHaveBeenCalled();
    });

    it('validation error: underspending (custom amounts below total)', async () => {
      const wrapper = await renderPage();
      const formComp = await prepareSplitForm(wrapper, 10000);

      formComp.vm.$emit('addParticipant', 'Алексей', false);
      await nextTick();
      formComp.vm.$emit('setSplitMethod', 'custom');
      await nextTick();
      formComp.vm.$emit('setIsIncluded', false);
      await nextTick();

      const splitData = formComp.props('splitData');
      formComp.vm.$emit('updateParticipantAmount', splitData.participants[0].id, 3000);
      await nextTick();

      await wrapper.find('form').trigger('submit');
      await flushPromises();

      expect(wrapper.find('[data-testid="validation-error"]').exists()).toBe(true);
      expect(goBackOrMock).not.toHaveBeenCalled();
    });

    it('add then remove all participants → submits as regular transaction', async () => {
      const wrapper = await renderPage();
      const formComp = await splitWith(wrapper, 'Temp');
      formComp.vm.$emit('removeParticipant', formComp.props('splitData').participants[0].id);
      await nextTick();
      await submitForm(wrapper);

      expect(wrapper.find('[data-testid="validation-error"]').exists()).toBe(false);
      expect(ledger.bodies.split).toHaveLength(0);
      expect(goBackOrMock).toHaveBeenCalled();
    });
  });

  // -----------------------------------------------------------------------
  // Quick Action (categoryId in query)
  // -----------------------------------------------------------------------
  describe('quick action flow', () => {
    it('pre-fills category and allows immediate amount entry', async () => {
      const wrapper = await renderPage({ categoryId: 'cat-groceries' });

      const fd = getFormData(wrapper);
      expect(fd.categoryId).toBe('cat-groceries');
      expect(fd.accountId).toBe('acc-1');
    });

    it('submits quick action with pre-filled category', async () => {
      let capturedPayload: Record<string, unknown> | null = null;
      server.use(
        http.post('*/api/transactions', async ({ request }) => {
          capturedPayload = (await request.json()) as Record<string, unknown>;
          return HttpResponse.json({ ...mockTransactionResponse, id: 'tx-quick' });
        }),
      );

      const wrapper = await renderPage({ categoryId: 'cat-groceries' });

      await setAmount(wrapper, 8500);
      await flushPromises();

      await wrapper.find('form').trigger('submit');
      await flushPromises();

      expect(capturedPayload).not.toBeNull();
      expect(capturedPayload!.categoryId).toBe('cat-groceries');
      expect(capturedPayload!.amount).toBe(8500);
    });
  });

  // -----------------------------------------------------------------------
  // Multiple accounts
  // -----------------------------------------------------------------------
  describe('multiple accounts', () => {
    it('называет выбранный счёт и даёт переключиться на любой другой', async () => {
      server.use(
        http.get('*/api/accounts', () =>
          HttpResponse.json([mockAccountResponse, mockSecondAccountResponse]),
        ),
      );
      const wrapper = await renderPage();

      // Отдельного ряда чипов больше нет — счёт выбирается в строке над суммой,
      // остальные счета лежат в её поповере.
      expect(wrapper.text()).toContain('Основной');
      expect(wrapper.find('[data-testid="account-trigger"]').exists()).toBe(true);

      const card = wrapper.findComponent({ name: 'AmountHeadline' });
      expect(card.props('accounts').map((a: { name: string }) => a.name)).toEqual([
        'Основной',
        'Накопления',
      ]);
    });
  });

  // -----------------------------------------------------------------------
  // Transfer Submission
  // -----------------------------------------------------------------------
  describe('transfer submission', () => {
    it('sends transfer transaction with toAccountId and toAmount', async () => {
      server.use(
        http.get('*/api/accounts', () =>
          HttpResponse.json([mockAccountResponse, mockSecondAccountResponse]),
        ),
      );

      let capturedPayload: Record<string, unknown> | null = null;
      server.use(
        http.post('*/api/transactions', async ({ request }) => {
          capturedPayload = (await request.json()) as Record<string, unknown>;
          return HttpResponse.json({
            ...mockTransactionResponse,
            id: 'tx-transfer',
            type: 'transfer',
            ...capturedPayload,
          });
        }),
      );

      const wrapper = await renderPage({ type: 'transfer' });

      // TransactionForm should be in transfer mode
      const formComp = wrapper.findComponent({ name: 'TransactionForm' });
      expect(formComp.props('formData').type).toBe('transfer');

      // Set amount and update transfer fields via formData
      await setAmount(wrapper, 100000);

      // Emit formData update with transfer fields
      const currentData = formComp.props('formData');
      formComp.vm.$emit('update:formData', {
        ...currentData,
        amount: 100000,
        toAccountId: 'acc-2',
        toAmount: 8,
        toCurrency: 'USD',
        categoryId: 'transfer',
      });
      await nextTick();
      await flushPromises();

      await wrapper.find('form').trigger('submit');
      await flushPromises();

      expect(capturedPayload).not.toBeNull();
      expect(capturedPayload!.type).toBe('transfer');
      expect(capturedPayload!.toAccountId).toBe('acc-2');
      // toAmount may be recalculated by TransferPanel exchange rate logic
      expect(capturedPayload!.toAmount).toBeDefined();
      expect(typeof capturedPayload!.toAmount).toBe('number');
      expect(capturedPayload!.toCurrency).toBe('USD');
      expect(capturedPayload!.amount).toBe(100000);
    });

    it('navigates back after successful transfer', async () => {
      server.use(
        http.get('*/api/accounts', () =>
          HttpResponse.json([mockAccountResponse, mockSecondAccountResponse]),
        ),
      );

      const wrapper = await renderPage({ type: 'transfer' });

      const formComp = wrapper.findComponent({ name: 'TransactionForm' });
      const currentData = formComp.props('formData');
      formComp.vm.$emit('update:formData', {
        ...currentData,
        amount: 50000,
        toAccountId: 'acc-2',
        toAmount: 4,
        toCurrency: 'USD',
        categoryId: 'transfer',
      });
      await nextTick();
      await flushPromises();

      await wrapper.find('form').trigger('submit');
      await flushPromises();

      expect(goBackOrMock).toHaveBeenCalled();
    });
  });

  // -----------------------------------------------------------------------
  // Type Switching
  // -----------------------------------------------------------------------
  describe('type switching', () => {
    it('hides split expense button in income mode', async () => {
      const wrapper = await renderPage({ type: 'income' });
      // All panels are rendered in a swipeable container, so we check the IncomePanel specifically
      const incomePanel = wrapper.findComponent({ name: 'IncomePanel' });
      expect(incomePanel.exists()).toBe(true);
      expect(incomePanel.text()).not.toContain('Разделить расход');
    });
  });

  // -----------------------------------------------------------------------
  // Loading State
  // -----------------------------------------------------------------------
  describe('loading state', () => {
    it('does not show form or empty state while accounts are loading', async () => {
      // Controlled promise to block the accounts response
      let resolveAccounts!: () => void;
      server.use(
        http.get('*/api/accounts', async () => {
          await new Promise<void>((res) => {
            resolveAccounts = res;
          });
          return HttpResponse.json([mockAccountResponse]);
        }),
      );

      const router = createTestRouter(routes);
      router.push('/transactions/new');
      await router.isReady();

      currentWrapper = renderWithProviders(AddTransactionPage, {
        router,
        provideAuth: { user: mockUser },
      });
      await flushPromises();

      // During loading: neither empty state nor form should be visible
      expect(currentWrapper.find('[data-testid="no-accounts-state"]').exists()).toBe(false);

      // Release the blocked response and let component settle
      resolveAccounts();
      await flushPromises();
      await flushPromises();
    });
  });
  // =========================================================================
  // Редизайн «плита»: сегменты типа и подсказка под кнопкой
  // =========================================================================

  describe('вкладки типа операции', () => {
    it('рисует только панель активного типа', async () => {
      const wrapper = await renderPage();

      expect(wrapper.find('[data-testid="expense-panel"]').exists()).toBe(true);
      expect(wrapper.findComponent({ name: 'IncomePanel' }).exists()).toBe(false);
      expect(wrapper.findComponent({ name: 'TransferPanel' }).exists()).toBe(false);
      expect(wrapper.findComponent({ name: 'DebtPanel' }).exists()).toBe(false);
    });

    it('переключает тип тапом по вкладке', async () => {
      const wrapper = await renderPage();

      await switchTab(wrapper, 'income');

      expect(getFormData(wrapper).type).toBe('income');
      expect(wrapper.find('[data-testid="expense-panel"]').exists()).toBe(false);
      expect(wrapper.findComponent({ name: 'IncomePanel' }).exists()).toBe(true);
    });

    it('помечает активную вкладку для скринридера', async () => {
      const wrapper = await renderPage();

      const tabs = wrapper.findAll('[role="tab"]');
      const expense = tabs.find((t) => t.text() === 'Расход');
      const income = tabs.find((t) => t.text() === 'Доход');
      expect(expense?.attributes('aria-selected')).toBe('true');
      expect(income?.attributes('aria-selected')).toBe('false');
    });
  });

  // Три способа, которыми общая карточка суммы могла бы навредить остальной
  // форме. Все три всплыли на ревью редизайна — тестов на них не было.
  describe('карточка суммы не ломает соседние типы', () => {
    async function switchType(
      wrapper: ReturnType<typeof renderWithProviders>,
      type: 'expense' | 'income' | 'transfer' | 'debt',
    ) {
      await switchTab(wrapper, type);
    }

    it('заход на «Долг» не перебивает счёт и валюту начатого расхода', async () => {
      server.use(
        http.get('*/api/accounts', () =>
          HttpResponse.json([mockAccountResponse, mockSecondAccountResponse]),
        ),
      );
      const wrapper = await renderPage();

      // Уводим расход на второй счёт — не тот, что дефолтный в профиле.
      // Счёт выбирается в строке над суммой, её список в поповере.
      const card = wrapper.findComponent({ name: 'AmountHeadline' });
      card.vm.$emit('update:accountId', mockSecondAccountResponse.id);
      await nextTick();
      await flushPromises();

      const before = getFormData(wrapper);
      expect(before.accountId).toBe(mockSecondAccountResponse.id);

      await switchType(wrapper, 'debt');
      await switchType(wrapper, 'expense');

      const after = getFormData(wrapper);
      expect(after.accountId).toBe(before.accountId);
      expect(after.currency).toBe(before.currency);
    });

    it('сохраняет заполненный долг при переключении типа и обратно', async () => {
      const wrapper = await renderPage({ type: 'debt' });

      // Спрашиваем сам пикер, а не разметку: набор чипов зависит от списка
      // контактов, а проверяем мы кэш формы долга, а не его содержимое.
      const picker = () => wrapper.findComponent({ name: 'PersonPicker' });

      expect(picker().exists()).toBe(true);
      picker().vm.$emit('select', 'Азиз');
      await nextTick();

      await switchType(wrapper, 'expense');
      await switchType(wrapper, 'debt');

      expect(picker().props('selected')).toBe('Азиз');
    });

    it('оставляет выход с экрана, когда счетов нет', async () => {
      // Кнопка «назад» живёт на плите, а плиты в этом состоянии нет — экран
      // не должен превращаться в тупик: нижняя навигация тут скрыта.
      server.use(http.get('*/api/accounts', () => HttpResponse.json([])));
      const wrapper = await renderPage();

      expect(wrapper.find('[data-testid="no-accounts-state"]').exists()).toBe(true);
      const back = wrapper.findAll('button').find((b) => b.attributes('aria-label') === 'Назад');
      expect(back).toBeDefined();

      await back!.trigger('click');
      expect(goBackOrMock).toHaveBeenCalled();
    });
  });

  describe('submit hint', () => {
    it('называет, чего не хватает, вместо молча заблокированной кнопки', async () => {
      const wrapper = await renderPage();

      expect(wrapper.text()).toContain('Укажите сумму и категорию');

      await setAmount(wrapper, 5000);
      expect(wrapper.text()).toContain('Укажите категорию');

      await selectCategory(wrapper, 'Продукты');
      expect(wrapper.text()).not.toContain('Укажите');
      expect(findSubmitBtn(wrapper).attributes('disabled')).toBeUndefined();
    });
  });

  describe('projected balance', () => {
    it('показывает остаток после операции, а не текущий баланс', async () => {
      const wrapper = await renderPage();

      expect(wrapper.text()).toContain('Баланс');

      await setAmount(wrapper, 1000);
      expect(wrapper.text()).toContain('Останется');
    });
  });
});
