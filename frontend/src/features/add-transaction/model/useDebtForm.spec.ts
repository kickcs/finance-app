import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { defineComponent, h } from 'vue';
import { flushPromises } from '@vue/test-utils';
import { renderWithProviders } from '@/test/test-utils';
import { server } from '@/test/mocks/server';
import { useDebtForm } from './useDebtForm';
import { operationDay } from '@/shared/lib/date';
import { createDebtLedger } from '@/test/mocks/debtLedger';

// ── Mocks ──────────────────────────────────────────────────────────────────

const { toastMock } = vi.hoisted(() => ({ toastMock: vi.fn() }));

vi.mock('@/shared/ui', async (importOriginal) => {
  const orig = await importOriginal<Record<string, unknown>>();
  return { ...orig, useToast: () => ({ toast: toastMock }) };
});
vi.mock('@/shared/lib/composables/useToast', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useToast: () => ({ toast: toastMock }),
}));

vi.mock('@/shared/api/invalidation', () => ({
  invalidateDebtRelated: vi.fn().mockResolvedValue(undefined),
}));

import { invalidateDebtRelated } from '@/shared/api/invalidation';

// ── Helpers ────────────────────────────────────────────────────────────────

const USER_ID = 'test-user-1';

let currentWrapper: ReturnType<typeof renderWithProviders> | null = null;

function mountComposable() {
  let result!: ReturnType<typeof useDebtForm>;
  const Stub = defineComponent({
    setup() {
      result = useDebtForm();
      return () => h('div');
    },
  });
  currentWrapper = renderWithProviders(Stub);
  return result;
}

function fillValidForm(
  c: ReturnType<typeof useDebtForm>,
  overrides: { debt_type?: 'given' | 'taken'; skip_transaction?: boolean } = {},
) {
  c.updateField('person_name', 'Алексей');
  c.updateField('amount', 50000);
  c.updateField('account_id', 'acc-1');
  c.updateField('currency', 'UZS');
  if (overrides.debt_type !== undefined) c.updateField('debt_type', overrides.debt_type);
  if (overrides.skip_transaction !== undefined)
    c.updateField('skip_transaction', overrides.skip_transaction);
}

// ── Tests ──────────────────────────────────────────────────────────────────

describe('useDebtForm', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(async () => {
    server.resetHandlers();
    currentWrapper?.unmount();
    currentWrapper = null;
    await flushPromises();
  });

  // ── isValid ─────────────────────────────────────────────────────────────

  describe('isValid', () => {
    it('is false when person_name is empty', () => {
      const c = mountComposable();
      c.updateField('amount', 50000);
      c.updateField('account_id', 'acc-1');
      expect(c.isValid.value).toBe(false);
    });

    it('is false when amount is 0', () => {
      const c = mountComposable();
      c.updateField('person_name', 'Алексей');
      c.updateField('account_id', 'acc-1');
      c.updateField('amount', 0);
      expect(c.isValid.value).toBe(false);
    });

    it('is false when account_id is null', () => {
      const c = mountComposable();
      c.updateField('person_name', 'Алексей');
      c.updateField('amount', 50000);
      // account_id remains null
      expect(c.isValid.value).toBe(false);
    });

    it('is true when all required fields are filled', () => {
      const c = mountComposable();
      fillValidForm(c);
      expect(c.isValid.value).toBe(true);
    });
  });

  // ── createDebt ───────────────────────────────────────────────────────────

  describe('createDebt', () => {
    let ledger: ReturnType<typeof createDebtLedger>;
    beforeEach(() => {
      ledger = createDebtLedger();
      server.use(...ledger.handlers);
    });

    it('отдаёт поля формы на выдачу и сбрасывает форму', async () => {
      const c = mountComposable();
      fillValidForm(c, { debt_type: 'given' });
      c.updateField('fee', 5000);
      c.updateField('date', '2024-11-03');

      expect(await c.createDebt(USER_ID)).toBe(true);
      await flushPromises();

      const [body] = ledger.bodies.issue;
      expect(body).toMatchObject({
        debtType: 'given',
        personName: 'Алексей',
        amount: 50000,
        currency: 'UZS',
        accountId: 'acc-1',
        feeAmount: 5000,
      });
      expect(body.transactionId).toBeTruthy();
      expect(operationDay(body.date)).toBe('2024-11-03');
      expect(invalidateDebtRelated).toHaveBeenCalledWith(expect.anything(), USER_ID);
      expect(toastMock).toHaveBeenCalledWith(expect.objectContaining({ variant: 'success' }));
      expect(c.formData.value.person_name).toBe('');
    });

    it('«сегодня» не записывается будущим временем', async () => {
      const c = mountComposable();
      fillValidForm(c);

      await c.createDebt(USER_ID);

      expect(Date.parse(ledger.bodies.issue[0].date)).toBeLessThanOrEqual(Date.now());
    });

    it('«не списывать с баланса» — без операции', async () => {
      const c = mountComposable();
      fillValidForm(c, { skip_transaction: true });

      await c.createDebt(USER_ID);

      expect(ledger.bodies.issue[0].transactionId).toBeUndefined();
      expect(ledger.expenses.size).toBe(0);
    });

    it('пустая форма никуда не уходит', async () => {
      const c = mountComposable();

      expect(await c.createDebt(USER_ID)).toBe(false);
      expect(c.error.value).toBeTruthy();
      expect(ledger.bodies.issue).toHaveLength(0);
    });

    it('обрыв связи оставляет форму заполненной, повтор не заводит второй долг', async () => {
      ledger.dropNext('after');
      const c = mountComposable();
      fillValidForm(c);

      expect(await c.createDebt(USER_ID)).toBe(false);
      expect(c.isSubmitting.value).toBe(false);
      expect(c.formData.value.person_name).toBe('Алексей');
      expect(toastMock).toHaveBeenCalledWith(expect.objectContaining({ variant: 'error' }));

      expect(await c.createDebt(USER_ID)).toBe(true);
      expect(ledger.debts.size).toBe(1);
    });

    it('форму исправили, а прошлая попытка дошла: показан записанный долг, а не исправленный', async () => {
      ledger.dropNext('after');
      const c = mountComposable();
      fillValidForm(c);
      await c.createDebt(USER_ID);
      toastMock.mockClear();
      c.updateField('person_name', 'Пётр');
      c.updateField('amount', 20000);

      expect(await c.createDebt(USER_ID)).toBe(true);

      expect([...ledger.debts.values()]).toMatchObject([{ personName: 'Алексей' }]);
      expect(toastMock).toHaveBeenCalledTimes(1);
      const [toast] = toastMock.mock.calls[0];
      expect(toast).toMatchObject({ variant: 'warning', title: 'Уже записано' });
      expect(toast.description).toMatch(/50\s000.*Алексей/);
    });

    it('отказ сервера объясняет его же словами', async () => {
      ledger.refuseNext(400, 'Долг в криптовалюте завести нельзя');
      const c = mountComposable();
      fillValidForm(c);

      await c.createDebt(USER_ID);

      expect(c.error.value).toBe('Долг в криптовалюте завести нельзя');
    });
  });

  // ── updateField ──────────────────────────────────────────────────────────

  describe('updateField', () => {
    it('updates a specific field without touching others', () => {
      const c = mountComposable();
      c.updateField('person_name', 'Тест');
      c.updateField('amount', 12345);

      expect(c.formData.value.person_name).toBe('Тест');
      expect(c.formData.value.amount).toBe(12345);
      expect(c.formData.value.debt_type).toBe('taken'); // initial value unchanged
    });
  });

  // ── комиссия за перевод ──────────────────────────────────────────────────

  describe('комиссия за перевод', () => {
    it('обнуляет комиссию при переключении на «взял в долг»', () => {
      const c = mountComposable();
      c.updateField('debt_type', 'given');
      c.updateField('fee', 5000);

      c.updateField('debt_type', 'taken');

      expect(c.formData.value.fee).toBe(0);
    });

    it('обнуляет комиссию при включении «не списывать с баланса»', () => {
      const c = mountComposable();
      c.updateField('debt_type', 'given');
      c.updateField('fee', 5000);

      c.updateField('skip_transaction', true);

      expect(c.formData.value.fee).toBe(0);
    });
  });

  // ── resetForm ────────────────────────────────────────────────────────────

  describe('resetForm', () => {
    it('resets form to initial state and clears error', () => {
      const c = mountComposable();
      fillValidForm(c);
      c.error.value = 'Какая-то ошибка';

      c.resetForm();

      expect(c.formData.value.person_name).toBe('');
      expect(c.formData.value.amount).toBe(0);
      expect(c.formData.value.account_id).toBeNull();
      expect(c.formData.value.debt_type).toBe('taken');
      expect(c.error.value).toBeNull();
    });
  });
});
