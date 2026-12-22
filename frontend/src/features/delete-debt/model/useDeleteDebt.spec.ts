import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { defineComponent, h } from 'vue';
import { flushPromises } from '@vue/test-utils';
import { renderWithProviders } from '@/test/test-utils';
import { server } from '@/test/mocks/server';
import { http, HttpResponse } from 'msw';
import { useDeleteDebt } from './useDeleteDebt';
import { mockGivenDebtResponse } from '@/test/mocks/handlers/debts';
import type { Debt } from '@/shared/api/database.types';

// ── Mocks ──────────────────────────────────────────────────────────────────

const { toastMock } = vi.hoisted(() => ({ toastMock: vi.fn() }));

vi.mock('@/shared/ui', async (importOriginal) => {
  const orig = await importOriginal<Record<string, unknown>>();
  return { ...orig, useToast: () => ({ toast: toastMock }) };
});

vi.mock('@/shared/api/invalidation', () => ({
  invalidateDebtRelated: vi.fn().mockResolvedValue(undefined),
  invalidateTransactionRelated: vi.fn().mockResolvedValue(undefined),
  invalidateAccountRelated: vi.fn().mockResolvedValue(undefined),
}));

import { invalidateDebtRelated } from '@/shared/api/invalidation';

// ── Helpers ────────────────────────────────────────────────────────────────

const USER_ID = 'test-user-1';

// Transform camelCase mock response to snake_case Debt type
const givenDebt: Debt = {
  id: mockGivenDebtResponse.id,
  user_id: mockGivenDebtResponse.userId,
  name: mockGivenDebtResponse.name,
  total_amount: mockGivenDebtResponse.totalAmount,
  remaining_amount: mockGivenDebtResponse.remainingAmount,
  monthly_payment: mockGivenDebtResponse.monthlyPayment,
  next_payment_date: mockGivenDebtResponse.nextPaymentDate,
  created_at: mockGivenDebtResponse.createdAt,
  debt_type: mockGivenDebtResponse.debtType as 'given',
  person_name: mockGivenDebtResponse.personName,
  account_id: mockGivenDebtResponse.accountId,
  transaction_id: mockGivenDebtResponse.transactionId,
  close_transaction_id: mockGivenDebtResponse.closeTransactionId,
  is_closed: mockGivenDebtResponse.isClosed,
  currency: mockGivenDebtResponse.currency,
  source_transaction_id: mockGivenDebtResponse.sourceTransactionId,
  description: mockGivenDebtResponse.description,
  closed_at: mockGivenDebtResponse.closedAt,
  forgiven_amount: mockGivenDebtResponse.forgivenAmount,
  is_private: mockGivenDebtResponse.isPrivate,
  fee_amount: 0,
  fee_transaction_id: null,
};

let currentWrapper: ReturnType<typeof renderWithProviders> | null = null;

function mountComposable() {
  let result!: ReturnType<typeof useDeleteDebt>;
  const Stub = defineComponent({
    setup() {
      result = useDeleteDebt();
      return () => h('div');
    },
  });
  currentWrapper = renderWithProviders(Stub);
  return result;
}

// ── Tests ──────────────────────────────────────────────────────────────────

describe('useDeleteDebt', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(async () => {
    server.resetHandlers();
    currentWrapper?.unmount();
    currentWrapper = null;
    await flushPromises();
  });

  // ── Initial state ──────────────────────────────────────────────────────

  // ── Successful delete ──────────────────────────────────────────────────

  describe('deleteDebt — success', () => {
    it('calls DELETE /api/debts/:id and returns true', async () => {
      const deleteSpy = vi.fn();
      server.use(
        http.delete('*/api/debts/:id', ({ params }) => {
          deleteSpy(params.id);
          return new HttpResponse(null, { status: 204 });
        }),
      );

      const c = mountComposable();
      const result = await c.deleteDebt(givenDebt, USER_ID);

      expect(result).toBe(true);
      expect(deleteSpy).toHaveBeenCalledWith(givenDebt.id);
    });

    it('invalidates debt-related cache on success', async () => {
      server.use(http.delete('*/api/debts/:id', () => new HttpResponse(null, { status: 204 })));

      const c = mountComposable();
      await c.deleteDebt(givenDebt, USER_ID);
      await flushPromises();

      expect(invalidateDebtRelated).toHaveBeenCalledWith(expect.anything(), USER_ID);
    });

    it('shows success toast on delete', async () => {
      server.use(http.delete('*/api/debts/:id', () => new HttpResponse(null, { status: 204 })));

      const c = mountComposable();
      await c.deleteDebt(givenDebt, USER_ID);
      await flushPromises();

      expect(toastMock).toHaveBeenCalledWith(expect.objectContaining({ variant: 'success' }));
    });

    it('sets isDeleting to false after successful delete', async () => {
      server.use(http.delete('*/api/debts/:id', () => new HttpResponse(null, { status: 204 })));

      const c = mountComposable();
      const promise = c.deleteDebt(givenDebt, USER_ID);
      expect(c.isDeleting.value).toBe(true);

      await promise;
      expect(c.isDeleting.value).toBe(false);
    });
  });

  // ── Error handling ─────────────────────────────────────────────────────

  describe('deleteDebt — error handling', () => {
    it('returns false and sets error when API fails', async () => {
      server.use(
        http.delete('*/api/debts/:id', () =>
          HttpResponse.json({ message: 'Internal Server Error' }, { status: 500 }),
        ),
      );

      const c = mountComposable();
      const result = await c.deleteDebt(givenDebt, USER_ID);

      expect(result).toBe(false);
      expect(c.error.value).toBeTruthy();
    });

    it('shows the Russian reason of a 409 refusal as the toast description', async () => {
      const reason = 'Сначала отмените более поздний расчёт по долгу «Тимур»';
      server.use(
        http.delete('*/api/debts/:id', () =>
          HttpResponse.json({ message: reason }, { status: 409 }),
        ),
      );

      const c = mountComposable();
      const result = await c.deleteDebt(givenDebt, USER_ID);
      await flushPromises();

      expect(result).toBe(false);
      expect(toastMock).toHaveBeenCalledWith({
        title: 'Не удалось удалить долг',
        description: reason,
        variant: 'error',
      });
    });

    it('leaves the description empty when the server gives no Russian reason', async () => {
      server.use(
        http.delete('*/api/debts/:id', () =>
          HttpResponse.json({ message: 'Internal Server Error' }, { status: 500 }),
        ),
      );

      const c = mountComposable();
      await c.deleteDebt(givenDebt, USER_ID);
      await flushPromises();

      expect(toastMock).toHaveBeenCalledWith({
        title: 'Не удалось удалить долг',
        description: undefined,
        variant: 'error',
      });
    });

    it('sets isDeleting to false after failure', async () => {
      server.use(
        http.delete('*/api/debts/:id', () =>
          HttpResponse.json({ message: 'Error' }, { status: 500 }),
        ),
      );

      const c = mountComposable();
      await c.deleteDebt(givenDebt, USER_ID);

      expect(c.isDeleting.value).toBe(false);
    });

    it('does not call invalidateDebtRelated when API fails', async () => {
      server.use(
        http.delete('*/api/debts/:id', () =>
          HttpResponse.json({ message: 'Error' }, { status: 500 }),
        ),
      );

      const c = mountComposable();
      await c.deleteDebt(givenDebt, USER_ID);
      await flushPromises();

      expect(invalidateDebtRelated).not.toHaveBeenCalled();
    });
  });
});
