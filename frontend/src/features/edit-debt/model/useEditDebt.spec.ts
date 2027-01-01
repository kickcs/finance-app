import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { defineComponent, h, ref, nextTick } from 'vue';
import { flushPromises } from '@vue/test-utils';
import { renderWithProviders, mockUser } from '@/test/test-utils';
import { server } from '@/test/mocks/server';
import { http, HttpResponse } from 'msw';
import { useEditDebt } from './useEditDebt';
import { operationDay } from '@/shared/lib/date';
import type { Debt } from '@/shared/api/database.types';
import { mockGivenDebtResponse } from '@/test/mocks/handlers/debts';
import { mockTransactionResponse } from '@/test/mocks/handlers/transactions';

// ── Mocks ──────────────────────────────────────────────────────────────────

const { toastMock, hapticMock } = vi.hoisted(() => ({
  toastMock: vi.fn(),
  hapticMock: vi.fn(),
}));

vi.mock('@/shared/ui', async (importOriginal) => {
  const orig = (await importOriginal()) as Record<string, unknown>;
  return { ...orig, useToast: () => ({ toast: toastMock }) };
});

vi.mock('@/shared/lib/haptics', () => ({
  useHaptics: () => ({ trigger: hapticMock }),
}));

vi.mock('@/shared/api/invalidation', () => ({
  invalidateDebtRelated: vi.fn().mockResolvedValue(undefined),
  invalidateTransactionRelated: vi.fn().mockResolvedValue(undefined),
  invalidateAccountRelated: vi.fn().mockResolvedValue(undefined),
}));

import { invalidateDebtRelated } from '@/shared/api/invalidation';

// ── Helpers ────────────────────────────────────────────────────────────────

let currentWrapper: ReturnType<typeof renderWithProviders> | null = null;

function makeDebt(overrides: Partial<Debt> = {}): Debt {
  return {
    id: 'debt-1',
    user_id: mockUser.id,
    name: 'Долг от Алексей',
    total_amount: 50000,
    remaining_amount: 30000,
    monthly_payment: null,
    next_payment_date: null,
    created_at: '2025-01-15T12:00:00.000Z',
    debt_type: 'given',
    person_name: 'Алексей',
    account_id: 'acc-1',
    transaction_id: 'tx-debt-1',
    close_transaction_id: null,
    is_closed: false,
    currency: 'UZS',
    source_transaction_id: null,
    description: 'Тестовый долг',
    closed_at: null,
    forgiven_amount: 0,
    is_private: false,
    fee_amount: 0,
    fee_transaction_id: null,
    ...overrides,
  };
}

function mountComposable(debt: Debt | null = makeDebt()) {
  const debtRef = ref<Debt | null>(debt);
  let result!: ReturnType<typeof useEditDebt>;

  const Stub = defineComponent({
    setup() {
      result = useEditDebt(() => debtRef.value, mockUser.id);
      return () => h('div');
    },
  });

  currentWrapper = renderWithProviders(Stub, { provideAuth: { user: mockUser } });
  return { result, debtRef };
}

type Body = Record<string, unknown>;

/** Сервер правки: что и в каком порядке до него дошло. Операцию он двигает сам. */
function serveEdits({ splitError }: { splitError?: string } = {}) {
  const debts: Body[] = [];
  const splits: Body[] = [];
  const transactions: Body[] = [];
  server.use(
    http.patch('*/api/debts/split/:id', async ({ request, params }) => {
      splits.push({ id: params.id, ...((await request.json()) as Body) });
      return splitError
        ? HttpResponse.json({ message: splitError }, { status: 400 })
        : HttpResponse.json({ transaction: mockTransactionResponse, debts: [] });
    }),
    http.patch('*/api/debts/:id', async ({ request }) => {
      debts.push((await request.json()) as Body);
      return HttpResponse.json(mockGivenDebtResponse);
    }),
    http.patch('*/api/transactions/:id', async ({ request }) => {
      transactions.push((await request.json()) as Body);
      return HttpResponse.json(mockTransactionResponse);
    }),
  );
  return { debts, splits, transactions };
}

// ── Tests ──────────────────────────────────────────────────────────────────

describe('useEditDebt', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(async () => {
    server.resetHandlers();
    currentWrapper?.unmount();
    currentWrapper = null;
    await flushPromises();
  });

  // ── Initialization ────────────────────────────────────────────────────

  describe('initialization', () => {
    it('initializes form from debt data', () => {
      const { result } = mountComposable(makeDebt({ person_name: 'Олег', total_amount: 100000 }));
      expect(result.formData.value.person_name).toBe('Олег');
      expect(result.formData.value.amount).toBe(100000);
    });

    it('initializes created_at as a local calendar date', () => {
      const debt = makeDebt();
      const { result } = mountComposable(debt);
      expect(result.formData.value.date).toBe(operationDay(new Date(debt.created_at)));
    });

    it('handles null debt', () => {
      const { result } = mountComposable(null);
      expect(result.formData.value.person_name).toBe('');
      expect(result.formData.value.amount).toBe(0);
    });

    it('starts clean (not dirty)', () => {
      const { result } = mountComposable();
      expect(result.isDirty.value).toBe(false);
    });

    it('re-initializes when debt changes', async () => {
      const { result, debtRef } = mountComposable(makeDebt({ person_name: 'Олег' }));
      expect(result.formData.value.person_name).toBe('Олег');

      debtRef.value = makeDebt({ person_name: 'Анвар' });
      await nextTick();

      expect(result.formData.value.person_name).toBe('Анвар');
      expect(result.isDirty.value).toBe(false);
    });
  });

  // ── Validation ────────────────────────────────────────────────────────

  describe('validation', () => {
    it('is valid with non-empty name and positive amount', () => {
      const { result } = mountComposable();
      expect(result.isValid.value).toBe(true);
    });

    it('is invalid with empty name', () => {
      const { result } = mountComposable(makeDebt({ person_name: '' }));
      expect(result.isValid.value).toBe(false);
    });

    it('is invalid with whitespace-only name', () => {
      const { result } = mountComposable(makeDebt({ person_name: '   ' }));
      expect(result.isValid.value).toBe(false);
    });

    it('is invalid with zero amount', () => {
      const { result } = mountComposable(makeDebt({ total_amount: 0 }));
      expect(result.isValid.value).toBe(false);
    });
  });

  // ── Dirty tracking ────────────────────────────────────────────────────

  describe('dirty tracking', () => {
    it('becomes clean when reverted to original', () => {
      const debt = makeDebt({ person_name: 'Олег' });
      const { result } = mountComposable(debt);

      result.updateField('person_name', 'Другое');
      expect(result.isDirty.value).toBe(true);

      result.updateField('person_name', 'Олег');
      expect(result.isDirty.value).toBe(false);
    });

    it('reset restores original values', () => {
      const { result } = mountComposable(makeDebt({ person_name: 'Олег' }));
      result.updateField('person_name', 'Изменённое');
      result.updateField('amount', 999);

      result.reset();

      expect(result.formData.value.person_name).toBe('Олег');
      expect(result.isDirty.value).toBe(false);
    });
  });

  // ── Warnings ──────────────────────────────────────────────────────────

  describe('warnings', () => {
    it('shows warning when amount changes and debt has linked transaction', () => {
      const { result } = mountComposable(makeDebt({ transaction_id: 'tx-1' }));
      result.updateField('amount', 99999);
      expect(result.warnings.value).toHaveLength(1);
      expect(result.warnings.value[0]).toContain('транзакции');
    });

    it('no warning when amount changes but no linked transaction', () => {
      const { result } = mountComposable(makeDebt({ transaction_id: null }));
      result.updateField('amount', 99999);
      expect(result.warnings.value).toHaveLength(0);
    });

    it('warns that the linked transaction date moves too', () => {
      const { result } = mountComposable(makeDebt({ transaction_id: 'tx-1' }));
      result.updateField('date', '2024-11-03');
      expect(result.warnings.value).toEqual(['Дата связанной транзакции тоже будет обновлена']);
    });

    it('no warning when the date changes but there is no linked transaction', () => {
      const { result } = mountComposable(makeDebt({ transaction_id: null }));
      result.updateField('date', '2024-11-03');
      expect(result.warnings.value).toHaveLength(0);
    });

    it('no warning when amount unchanged', () => {
      const { result } = mountComposable(makeDebt({ transaction_id: 'tx-1' }));
      result.updateField('person_name', 'Другой');
      expect(result.warnings.value).toHaveLength(0);
    });
  });

  // ── Direction guard ───────────────────────────────────────────────────

  describe('direction', () => {
    it('allows flipping while nothing has been repaid', () => {
      const { result } = mountComposable(
        makeDebt({ total_amount: 50000, remaining_amount: 50000 }),
      );
      expect(result.canChangeDirection.value).toBe(true);
    });

    it('locks the flip once a payment landed', () => {
      const { result } = mountComposable(
        makeDebt({ total_amount: 50000, remaining_amount: 30000 }),
      );
      expect(result.canChangeDirection.value).toBe(false);
    });

    it('ignores a flip attempted on a partly repaid debt', async () => {
      const sent = serveEdits();
      const { result } = mountComposable(
        makeDebt({ debt_type: 'given', total_amount: 50000, remaining_amount: 30000 }),
      );
      result.updateField('debt_type', 'taken');
      result.updateField('description', 'Чтобы форма стала грязной');
      await result.submit();

      expect(sent.debts[0]).not.toHaveProperty('debtType');
    });
  });

  // ── Submit ────────────────────────────────────────────────────────────

  describe('submit', () => {
    it('does not submit when not dirty', async () => {
      const sent = serveEdits();
      const { result } = mountComposable();

      expect(await result.submit()).toBe(false);
      expect(sent.debts).toHaveLength(0);
    });

    it('does not submit when invalid', async () => {
      const { result } = mountComposable(makeDebt({ person_name: '' }));
      result.updateField('amount', 999);
      expect(await result.submit()).toBe(false);
    });

    it('sends only changed fields, the name is rebuilt by the server', async () => {
      const sent = serveEdits();
      const { result } = mountComposable();
      result.updateField('person_name', 'Новое имя');
      await result.submit();

      expect(sent.debts).toEqual([{ personName: 'Новое имя' }]);
      expect(invalidateDebtRelated).toHaveBeenCalled();
    });

    it('всё, что долг делит с операцией, едет одним запросом', async () => {
      const sent = serveEdits();
      const debt = makeDebt({ total_amount: 50000, remaining_amount: 50000 });
      const { result } = mountComposable(debt);
      result.updateField('amount', 75000);
      result.updateField('date', '2024-11-03');
      result.updateField('account_id', 'acc-2');
      result.updateField('debt_type', 'taken');

      expect(await result.submit()).toBe(true);

      expect(sent.debts).toEqual([
        {
          totalAmount: 75000,
          createdAt: expect.any(String),
          accountId: 'acc-2',
          debtType: 'taken',
        },
      ]);
      const moment = new Date(sent.debts[0].createdAt as string);
      expect(operationDay(moment)).toBe('2024-11-03');
      expect(moment.getHours()).toBe(new Date(debt.created_at).getHours());
      expect(sent.transactions).toHaveLength(0);
    });

    it.each([
      ['срок', 'due_date', null, { nextPaymentDate: null }],
      ['заметка', 'description', '', { description: null }],
    ] as const)('%s очищается через null', async (_label, field, value, body) => {
      const sent = serveEdits();
      const { result } = mountComposable(
        makeDebt({ next_payment_date: '2026-09-01', description: 'Старое' }),
      );
      result.updateField(field, value);
      await result.submit();

      expect(sent.debts).toEqual([body]);
    });

    it('доля участника меняется через расход: больше расхода она не станет', async () => {
      const sent = serveEdits({ splitError: 'Доли участников больше расхода' });
      const { result } = mountComposable(
        makeDebt({
          transaction_id: null,
          source_transaction_id: 'tx-dinner',
          total_amount: 50000,
          remaining_amount: 50000,
        }),
      );
      result.updateField('amount', 900000);

      expect(await result.submit()).toBe(false);

      expect(sent.splits).toEqual([
        { id: 'tx-dinner', update: [{ debtId: 'debt-1', amount: 900000 }] },
      ]);
      expect(sent.debts).toHaveLength(0);
      expect(toastMock).toHaveBeenCalledWith(
        expect.objectContaining({
          description: 'Доли участников больше расхода',
          variant: 'error',
        }),
      );
    });

    it('доля, по которой уже платили, правится как обычный долг', async () => {
      const sent = serveEdits();
      const { result } = mountComposable(
        makeDebt({ transaction_id: null, source_transaction_id: 'tx-dinner' }),
      );
      result.updateField('amount', 60000);
      await result.submit();

      expect(sent.splits).toHaveLength(0);
      expect(sent.debts).toEqual([{ totalAmount: 60000 }]);
    });

    it('сумму не больше возвращённой сервер не берёт: причина видна, форма цела', async () => {
      const message = 'По долгу уже вернули не меньше: сумма должна быть больше';
      server.use(
        http.patch('*/api/debts/:id', () => HttpResponse.json({ message }, { status: 409 })),
      );
      const { result } = mountComposable(
        makeDebt({ total_amount: 100000, remaining_amount: 50000 }),
      );
      result.updateField('amount', 50000);

      expect(await result.submit()).toBe(false);
      expect(toastMock).toHaveBeenCalledWith(
        expect.objectContaining({ description: message, variant: 'error' }),
      );
      expect(result.formData.value.amount).toBe(50000);
    });

    it('shows success toast and haptic on success', async () => {
      serveEdits();
      const { result } = mountComposable();
      result.updateField('description', 'Новое описание');
      await result.submit();

      expect(hapticMock).toHaveBeenCalledWith('success');
      expect(toastMock).toHaveBeenCalledWith({ title: 'Долг обновлён' });
    });

    it('shows error toast on failure and keeps the form', async () => {
      server.use(http.patch('*/api/debts/:id', () => HttpResponse.json({}, { status: 500 })));
      const { result } = mountComposable();
      result.updateField('description', 'Тест');

      expect(await result.submit()).toBe(false);
      expect(toastMock).toHaveBeenCalledWith(expect.objectContaining({ variant: 'error' }));
      expect(result.isDirty.value).toBe(true);
    });
  });
});
