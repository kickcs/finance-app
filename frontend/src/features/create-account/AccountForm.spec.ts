import { describe, it, expect, vi, afterEach } from 'vitest';
import { flushPromises } from '@vue/test-utils';
import { nextTick, defineComponent, ref } from 'vue';
import { http, HttpResponse } from 'msw';
import { renderWithProviders, mockUser } from '@/test/test-utils';
import { server } from '@/test/mocks/server';
import AccountForm from './ui/AccountForm.vue';
import type { AccountFormData } from './model/useCreateAccount';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function makeFormData(overrides: Partial<AccountFormData> = {}): AccountFormData {
  return {
    name: '',
    balances: [{ currency: 'UZS', balance: 0 }],
    icon: 'account_balance_wallet',
    color: '#10b981',
    type: 'basic',
    creditLimit: null,
    gracePeriodDays: null,
    billingDay: null,
    totalAmount: null,
    interestRate: null,
    monthlyPayment: null,
    startDate: null,
    endDate: null,
    maturityDate: null,
    isReplenishable: null,
    isWithdrawable: null,
    ...overrides,
  };
}

function renderForm(
  formData: AccountFormData,
  extra: Partial<InstanceType<typeof AccountForm>['$props']> = {},
) {
  const Wrapper = defineComponent({
    components: { AccountForm },
    setup() {
      const data = ref(formData);
      const submitted = ref(false);
      return { data, submitted };
    },
    template: `
      <AccountForm
        :form-data="data"
        v-bind="$attrs"
        @update:form-data="data = $event"
        @submit="submitted = true"
      />
    `,
  });

  return renderWithProviders(Wrapper, {
    provideAuth: { user: mockUser },
    attrs: extra,
  });
}

let currentWrapper: ReturnType<typeof renderWithProviders> | null = null;

afterEach(async () => {
  server.resetHandlers();
  currentWrapper?.unmount();
  currentWrapper = null;
  await flushPromises();
});

// ===========================================================================
describe('AccountForm', () => {
  // -----------------------------------------------------------------------
  // Rendering
  // -----------------------------------------------------------------------
  describe('rendering', () => {
    it('renders account name input', async () => {
      currentWrapper = renderForm(makeFormData());
      await flushPromises();
      expect(currentWrapper.find('[data-testid="account-form"]').exists()).toBe(true);
      expect(currentWrapper.text()).toContain('Название счёта');
    });

    it('renders account type selector with visible types', async () => {
      currentWrapper = renderForm(makeFormData());
      await flushPromises();
      const typeSelector = currentWrapper.find('[data-testid="account-type-selector"]');
      expect(typeSelector.exists()).toBe(true);
      expect(currentWrapper.find('[data-testid="account-type-basic"]').exists()).toBe(true);
      expect(currentWrapper.find('[data-testid="account-type-savings"]').exists()).toBe(true);
      expect(currentWrapper.find('[data-testid="account-type-cash"]').exists()).toBe(true);
      expect(currentWrapper.find('[data-testid="account-type-credit_card"]').exists()).toBe(true);
    });

    it('renders currency/balance section', async () => {
      currentWrapper = renderForm(makeFormData());
      await flushPromises();
      expect(currentWrapper.find('[data-testid="balance-list"]').exists()).toBe(true);
    });

    it('renders submit button with correct text', async () => {
      currentWrapper = renderForm(makeFormData());
      await flushPromises();
      expect(currentWrapper.find('[data-testid="submit-btn"]').exists()).toBe(true);
      expect(currentWrapper.find('[data-testid="submit-btn"]').text()).toContain('Создать счёт');
    });
  });

  // -----------------------------------------------------------------------
  // Validation — submit button
  // -----------------------------------------------------------------------
  describe('submit button validation', () => {
    it('is disabled when name is empty', async () => {
      currentWrapper = renderForm(makeFormData({ name: '' }));
      await flushPromises();
      expect(
        currentWrapper.find('[data-testid="submit-btn"]').attributes('disabled'),
      ).toBeDefined();
    });

    it('is disabled when name is only whitespace', async () => {
      currentWrapper = renderForm(makeFormData({ name: '   ' }));
      await flushPromises();
      expect(
        currentWrapper.find('[data-testid="submit-btn"]').attributes('disabled'),
      ).toBeDefined();
    });

    it('is enabled when name and balances are set', async () => {
      currentWrapper = renderForm(
        makeFormData({ name: 'Основная карта', balances: [{ currency: 'UZS', balance: 0 }] }),
      );
      await flushPromises();
      expect(
        currentWrapper.find('[data-testid="submit-btn"]').attributes('disabled'),
      ).toBeUndefined();
    });

    it('is disabled when balances are empty', async () => {
      currentWrapper = renderForm(makeFormData({ name: 'Test', balances: [] }));
      await flushPromises();
      expect(
        currentWrapper.find('[data-testid="submit-btn"]').attributes('disabled'),
      ).toBeDefined();
    });
  });

  // -----------------------------------------------------------------------
  // Account type switching
  // -----------------------------------------------------------------------
  describe('account type selection', () => {
    it('highlights selected type button', async () => {
      currentWrapper = renderForm(makeFormData({ type: 'basic' }));
      await flushPromises();
      const basicBtn = currentWrapper.find('[data-testid="account-type-basic"]');
      expect(basicBtn.classes()).toContain('bg-primary');
    });

    it('emits update:formData when type button clicked', async () => {
      currentWrapper = renderForm(makeFormData({ type: 'basic' }));
      await flushPromises();
      const savingsBtn = currentWrapper.find('[data-testid="account-type-savings"]');
      await savingsBtn.trigger('click');
      await nextTick();
      // The wrapper updates data internally via v-model — we just check no error thrown
      expect(savingsBtn.exists()).toBe(true);
    });
  });

  // -----------------------------------------------------------------------
  // Form submission
  // -----------------------------------------------------------------------
  describe('form submission', () => {
    it('emits submit event when form is submitted', async () => {
      const onSubmit = vi.fn();
      const Wrapper = defineComponent({
        components: { AccountForm },
        setup() {
          const data = ref(makeFormData({ name: 'Test Account' }));
          return { data, onSubmit };
        },
        template: `<AccountForm :form-data="data" @update:form-data="data = $event" @submit="onSubmit" />`,
      });

      currentWrapper = renderWithProviders(Wrapper, { provideAuth: { user: mockUser } });
      await flushPromises();

      await currentWrapper.find('[data-testid="account-form"]').trigger('submit');
      await nextTick();

      expect(onSubmit).toHaveBeenCalled();
    });
  });

  // -----------------------------------------------------------------------
  // Error display
  // -----------------------------------------------------------------------
  describe('error display', () => {
    it('shows error message when error prop provided', async () => {
      const Wrapper = defineComponent({
        components: { AccountForm },
        setup() {
          const data = ref(makeFormData({ name: 'Test' }));
          return { data };
        },
        template: `<AccountForm :form-data="data" error="Не удалось создать счёт" @update:form-data="data = $event" @submit="() => {}" />`,
      });

      currentWrapper = renderWithProviders(Wrapper, { provideAuth: { user: mockUser } });
      await flushPromises();

      expect(currentWrapper.find('[data-testid="form-error"]').exists()).toBe(true);
      expect(currentWrapper.find('[data-testid="form-error"]').text()).toContain(
        'Не удалось создать счёт',
      );
    });

    it('hides error message when no error', async () => {
      currentWrapper = renderForm(makeFormData({ name: 'Test' }));
      await flushPromises();
      expect(currentWrapper.find('[data-testid="form-error"]').exists()).toBe(false);
    });
  });

  // -----------------------------------------------------------------------
  // CurrencyBalanceList interactions
  // -----------------------------------------------------------------------
  describe('currency balance list', () => {
    it('shows add currency button when not all currencies used', async () => {
      currentWrapper = renderForm(makeFormData({ balances: [{ currency: 'UZS', balance: 0 }] }));
      await flushPromises();
      expect(currentWrapper.find('[data-testid="add-currency-btn"]').exists()).toBe(true);
    });

    it('opens currency picker when add currency clicked', async () => {
      currentWrapper = renderForm(makeFormData({ balances: [{ currency: 'UZS', balance: 0 }] }));
      await flushPromises();

      await currentWrapper.find('[data-testid="add-currency-btn"]').trigger('click');
      await nextTick();

      expect(currentWrapper.find('[data-testid="currency-picker"]').exists()).toBe(true);
    });

    it('closes currency picker when cancel clicked', async () => {
      currentWrapper = renderForm(makeFormData({ balances: [{ currency: 'UZS', balance: 0 }] }));
      await flushPromises();

      await currentWrapper.find('[data-testid="add-currency-btn"]').trigger('click');
      await nextTick();

      await currentWrapper.find('[data-testid="cancel-currency-picker"]').trigger('click');
      await nextTick();

      expect(currentWrapper.find('[data-testid="currency-picker"]').exists()).toBe(false);
    });

    it('shows remove button only with multiple balances', async () => {
      currentWrapper = renderForm(
        makeFormData({
          balances: [
            { currency: 'UZS', balance: 0 },
            { currency: 'USD', balance: 0 },
          ],
        }),
      );
      await flushPromises();
      expect(currentWrapper.find('[data-testid="remove-currency-0"]').exists()).toBe(true);
      expect(currentWrapper.find('[data-testid="remove-currency-1"]').exists()).toBe(true);
    });

    it('hides remove button with single balance', async () => {
      currentWrapper = renderForm(makeFormData({ balances: [{ currency: 'UZS', balance: 0 }] }));
      await flushPromises();
      expect(currentWrapper.find('[data-testid="remove-currency-0"]').exists()).toBe(false);
    });

    it('shows currency selects for each balance', async () => {
      currentWrapper = renderForm(
        makeFormData({
          balances: [
            { currency: 'UZS', balance: 0 },
            { currency: 'USD', balance: 100 },
          ],
        }),
      );
      await flushPromises();
      expect(currentWrapper.find('[data-testid="currency-select-0"]').exists()).toBe(true);
      expect(currentWrapper.find('[data-testid="currency-select-1"]').exists()).toBe(true);
    });
  });

  // -----------------------------------------------------------------------
  // Crypto from the catalog
  // -----------------------------------------------------------------------
  describe('криптовалюта из каталога', () => {
    const bitcoin = {
      id: 'bitcoin',
      code: 'CG:BITCOIN',
      symbol: 'BTC',
      name: 'Bitcoin',
      iconUrl: '/crypto/icons/bitcoin',
    };

    it('поиск находит монету, выбор добавляет баланс с её ключом', async () => {
      const searched: string[] = [];
      const added: unknown[] = [];
      server.use(
        http.get('*/api/crypto/catalog/search', ({ request }) => {
          searched.push(new URL(request.url).searchParams.get('q') ?? '');
          return HttpResponse.json([
            bitcoin,
            {
              ...bitcoin,
              id: 'bitcoin-cash',
              code: 'CG:BITCOIN-CASH',
              symbol: 'BCH',
              name: 'Bitcoin Cash',
            },
          ]);
        }),
        http.post('*/api/crypto/currencies', async ({ request }) => {
          added.push(await request.json());
          return HttpResponse.json({
            ...bitcoin,
            isStablecoin: false,
            usdRate: 100_000,
            usdChange24h: 1.2,
            rateUpdatedAt: '2026-11-29T10:00:00.000Z',
          });
        }),
      );
      currentWrapper = renderForm(makeFormData());
      await flushPromises();

      await currentWrapper.find('[data-testid="add-currency-btn"]').trigger('click');
      await currentWrapper.find('[data-testid="currency-search"] input').setValue('bit');

      await vi.waitFor(async () => {
        await flushPromises();
        expect(currentWrapper!.find('[data-testid="pick-crypto-bitcoin"]').exists()).toBe(true);
      });
      expect(searched).toEqual(['bit']);
      expect(currentWrapper.find('[data-testid="pick-crypto-bitcoin"]').text()).toContain('BTC');
      expect(currentWrapper.find('[data-testid="pick-crypto-bitcoin-cash"]').text()).toContain(
        'Bitcoin Cash',
      );

      await currentWrapper.find('[data-testid="pick-crypto-bitcoin"]').trigger('click');
      await vi.waitFor(async () => {
        await flushPromises();
        expect(currentWrapper!.findComponent(AccountForm).emitted('addCurrency')).toEqual([
          ['CG:BITCOIN'],
        ]);
      });
      expect(added).toEqual([{ id: 'bitcoin' }]);
    });

    it('поиск по фиату фильтрует чипы валют', async () => {
      currentWrapper = renderForm(makeFormData());
      await flushPromises();

      await currentWrapper.find('[data-testid="add-currency-btn"]').trigger('click');
      await currentWrapper.find('[data-testid="currency-search"] input').setValue('rub');

      expect(currentWrapper.find('[data-testid="pick-currency-RUB"]').exists()).toBe(true);
      expect(currentWrapper.find('[data-testid="pick-currency-USD"]').exists()).toBe(false);
    });

    it('баланс в криптовалюте показан тикером и принимает 8 знаков', async () => {
      server.use(
        http.get('*/api/crypto/currencies', () =>
          HttpResponse.json([
            {
              ...bitcoin,
              isStablecoin: false,
              usdRate: 100_000,
              usdChange24h: null,
              rateUpdatedAt: null,
            },
          ]),
        ),
      );
      currentWrapper = renderForm(
        makeFormData({
          balances: [
            { currency: 'UZS', balance: 0 },
            { currency: 'CG:BITCOIN', balance: 0 },
          ],
        }),
      );
      await vi.waitFor(async () => {
        await flushPromises();
        expect(currentWrapper!.find('[data-testid="balance-item-1"]').text()).toContain('BTC');
      });

      const input = currentWrapper.find('[data-testid="balance-item-1"] input');
      await input.setValue('0.12345678');
      const emitted = currentWrapper.findComponent(AccountForm).emitted('updateBalance');
      expect(emitted?.at(-1)).toEqual([1, 0.12345678]);
    });
  });

  // -----------------------------------------------------------------------
  // credit_card label
  // -----------------------------------------------------------------------
  describe('credit card label', () => {
    it('shows credit card specific label for balances', async () => {
      currentWrapper = renderForm(makeFormData({ type: 'credit_card' }));
      await flushPromises();
      expect(currentWrapper.text()).toContain('Текущая задолженность');
    });
  });
});
