import { describe, it, expect, afterEach, vi } from 'vitest';
import { flushPromises } from '@vue/test-utils';
import { http, HttpResponse } from 'msw';
import { server } from '@/test/mocks/server';
import { mountComposable, mockUser } from '@/test/test-utils';
import { mockBudgetResponse } from '@/test/mocks/handlers/budgets';
import { mockProfileResponse } from '@/test/mocks/handlers/profiles';
import { useBudget, type BudgetCurrentResponse } from '@/entities/budget';
import { useBudgetSheet } from './useBudgetSheet';

const overrideBudget: BudgetCurrentResponse = {
  ...mockBudgetResponse,
  budget: { ...mockBudgetResponse.budget, year: 2026, month: 9, isDefault: false },
};

interface BudgetWrite {
  url: string;
  body: unknown;
}

let currentWrapper: ReturnType<typeof mountComposable>['wrapper'] | null = null;

afterEach(async () => {
  currentWrapper?.unmount();
  currentWrapper = null;
  vi.useRealTimers();
  await flushPromises();
});

/**
 * 10 октября при начале месяца 15-го — это ещё сентябрьский финансовый месяц:
 * календарный месяц дал бы другой год/месяц переопределения.
 */
async function setup(current: BudgetCurrentResponse | null) {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(2026, 9, 10, 12));

  const writes: BudgetWrite[] = [];
  const record = async ({ request }: { request: Request }) => {
    const body = request.method === 'DELETE' ? null : await request.json();
    writes.push({ url: `${request.method} ${new URL(request.url).pathname}`, body });
  };
  server.use(
    http.post('*/api/profiles/get-or-create', () =>
      HttpResponse.json({ ...mockProfileResponse, financialMonthStartDay: 15 }),
    ),
    http.get('*/api/budgets/current', () => HttpResponse.json(current)),
    http.put('*/api/budgets/:kind', async (info) => {
      await record(info);
      return HttpResponse.json({ budget: mockBudgetResponse.budget });
    }),
    http.delete('*/api/budgets/override/:year/:month', async (info) => {
      await record(info);
      return new HttpResponse(null, { status: 204 });
    }),
  );

  const { result, wrapper } = mountComposable(
    () => {
      const budget = useBudget(mockUser.id);
      return { budget, sheet: useBudgetSheet(budget) };
    },
    { provideAuth: { user: mockUser } },
  );
  currentWrapper = wrapper;
  await flushPromises();
  return { ...result, writes };
}

describe('useBudgetSheet', () => {
  it('без бюджета сохраняет сумму по умолчанию и закрывает шторку', async () => {
    const { sheet, writes } = await setup(null);
    sheet.open();

    await sheet.save(2_000_000);

    expect(sheet.isOpen.value).toBe(false);
    expect(writes).toEqual([{ url: 'PUT /api/budgets/default', body: { amount: 2_000_000 } }]);
  });

  it('бюджет по умолчанию правится как бюджет по умолчанию', async () => {
    const { sheet, writes } = await setup(mockBudgetResponse);

    expect(sheet.isOverride.value).toBe(false);
    await sheet.save(1_500_000);

    expect(writes.map((w) => w.url)).toEqual(['PUT /api/budgets/default']);
  });

  it('переопределение месяца пишется в текущий финансовый месяц', async () => {
    const { sheet, writes } = await setup(overrideBudget);

    expect(sheet.isOverride.value).toBe(true);
    await sheet.save(1_500_000);

    expect(writes).toEqual([
      {
        url: 'PUT /api/budgets/override',
        body: { year: 2026, month: 9, amount: 1_500_000 },
      },
    ]);
  });

  it('сброс удаляет переопределение текущего финансового месяца', async () => {
    const { sheet, writes } = await setup(overrideBudget);
    sheet.open();

    await sheet.reset();

    expect(sheet.isOpen.value).toBe(false);
    expect(writes.map((w) => w.url)).toEqual(['DELETE /api/budgets/override/2026/9']);
  });
});
