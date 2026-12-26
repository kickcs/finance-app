import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { flushPromises } from '@vue/test-utils';
import { http, HttpResponse } from 'msw';
import { bodyText, createTestRouter, mockUser, renderWithProviders } from '@/test/test-utils';
import { server } from '@/test/mocks/server';
import { setIsDesktopForTests } from '@/shared/lib/platform';
import { CaptureStage } from '@/features/scan-receipt';
import ScanReceiptPage from './ScanReceiptPage.vue';

vi.mock('vaul-vue', async () => (await import('@/test/stubs/vaul')).vaulStub);

// Без движения суммы ставятся сразу: часы кадров jsdom не совпадают с performance.now()
let reducedMotion = true;
vi.stubGlobal('matchMedia', (media: string) => ({
  media,
  matches: reducedMotion && media.includes('reduced-motion: reduce'),
  addEventListener: () => {},
  removeEventListener: () => {},
}));

const DRAFT_KEY = 'scan-receipt:draft';
const ME = { id: 'me', name: 'Я', color: '#3b82f6', isMe: true, paidById: null };
const ANNA = { id: 'anna', name: 'Анна', color: '#10b981', isMe: false, paidById: null };

function item(id: string, name: string, unitPrice: number, assigned: string[] = []) {
  return { id, name, qty: 1, unitPrice, ocrTotalPrice: null, assignedParticipantIds: assigned };
}

/** Черновик в том виде, в каком его сохраняла прежняя версия экрана: без полей, добавленных позже. */
function saveOldDraft(overrides: Record<string, unknown> = {}) {
  const draft = {
    v: 1,
    savedAt: Date.now() - 60_000,
    step: 2,
    items: [item('plov', 'Плов', 40000, ['me']), item('tea', 'Чай', 10000, ['anna'])],
    currency: 'UZS',
    storeName: 'Кафе',
    ocrTotalAmount: null,
    charges: [],
    totalAmount: 50000,
    participants: [ME, ANNA],
    payerId: null,
    formData: {
      accountId: 'acc-1',
      categoryId: 'cat-groceries',
      description: '',
      date: Date.now(),
      createDebts: true,
      currency: 'UZS',
    },
    manualMode: false,
    ...overrides,
  };
  localStorage.setItem(DRAFT_KEY, JSON.stringify(draft));
}

let wrapper: ReturnType<typeof renderWithProviders> | null = null;

async function renderPage(query = '') {
  const page = { template: '<div />' };
  const router = createTestRouter([
    { path: '/', name: 'dashboard', component: page },
    { path: '/import-inbox', name: 'import-inbox', component: page },
    { path: '/scan-receipt', name: 'scan-receipt', component: ScanReceiptPage },
  ]);
  await router.push('/');
  await router.push(`/scan-receipt${query}`);
  wrapper = renderWithProviders(ScanReceiptPage, {
    router,
    provideAuth: { user: mockUser },
    attachTo: document.body,
  });
  await flushPromises();
  return { router };
}

const buttons = () => [...document.body.querySelectorAll<HTMLButtonElement>('button')];

async function press(label: string) {
  const button = buttons().find(
    (b) => b.getAttribute('aria-label') === label || b.textContent?.trim() === label,
  );
  if (!button) throw new Error(`Нет кнопки «${label}»`);
  button.click();
  await flushPromises();
}

async function openDraft(tab?: 'Позиции' | 'Кто' | 'Оплата', query = '') {
  const page = await renderPage(query);
  await press('Продолжить');
  if (tab) await press(tab);
  return page;
}

/** Кадр и нажатие «Распознать»: экран остаётся в проявке. */
async function scanPhoto() {
  server.use(
    http.post('*/api/receipts/scan', () =>
      HttpResponse.json({
        items: [{ name: 'Плов', quantity: 1, unitPrice: 40000, totalPrice: 40000 }],
        totalAmount: 40000,
        serviceChargePercent: null,
        serviceChargeAmount: null,
        currency: 'UZS',
        date: '2026-03-20',
        storeName: 'Кафе',
        hashtags: [],
      }),
    ),
  );
  // jsdom не декодирует картинки, поэтому кадр приходит уже готовым
  const photo = new File(['data'], 'r.jpg', { type: 'image/jpeg' });
  wrapper!.findComponent(CaptureStage).vm.$emit('addFile', photo);
  await flushPromises();
  await press('Распознать');
  await vi.waitFor(() => expect(testId('beam-developing')).not.toBeNull());
}

const openDialog = () => document.body.querySelector('[role="dialog"], [data-drawer-root]');
const activeTab = () => document.body.querySelector('[aria-current="step"]')?.textContent?.trim();
const rows = () => [...document.body.querySelectorAll<HTMLElement>('[data-row-id]')];
const testId = (id: string) => document.body.querySelector<HTMLElement>(`[data-testid="${id}"]`);

/** Считает запросы на запись и по желанию роняет отдельные из них. */
function trackWrites(failDebt: (attempt: number) => boolean = () => false) {
  const writes = { transactions: [] as unknown[], debts: [] as Record<string, unknown>[] };
  let attempts = 0;
  server.use(
    http.post('*/api/transactions', async ({ request }) => {
      writes.transactions.push(await request.json());
      return HttpResponse.json({ id: 'tx-1' });
    }),
    http.post('*/api/debts', async ({ request }) => {
      const body = (await request.json()) as Record<string, unknown>;
      if (failDebt(++attempts)) return new HttpResponse(null, { status: 500 });
      writes.debts.push(body);
      return HttpResponse.json({ id: `debt-${attempts}` });
    }),
  );
  return writes;
}

beforeEach(() => {
  localStorage.clear();
  reducedMotion = true;
  setIsDesktopForTests(false);
  server.use(http.get('*/api/payment-methods', () => HttpResponse.json([])));
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(async () => {
  wrapper?.unmount();
  wrapper = null;
  await flushPromises();
  document.body.innerHTML = '';
  localStorage.clear();
  setIsDesktopForTests(null);
  vi.restoreAllMocks();
});

describe('ScanReceiptPage — черновик прежней версии', () => {
  it.each([
    [2, 'Позиции'],
    [3, 'Кто'],
    [4, 'Оплата'],
  ])('шаг %i открывается в режиме «%s» с позициями и людьми', async (step, tab) => {
    saveOldDraft({ step });
    await openDraft();
    expect(activeTab()).toBe(tab);
    expect(rows().map((row) => row.dataset.rowId)).toEqual(['plov', 'tea']);
    expect(testId('dock-total')?.textContent).toMatch(/50\s000/);
  });

  it('черновик можно удалить', async () => {
    saveOldDraft();
    await renderPage();
    await press('Удалить черновик');
    expect(localStorage.getItem(DRAFT_KEY) ?? 'null').toBe('null');
    expect(buttons().some((b) => b.textContent?.trim() === 'Продолжить')).toBe(false);
  });
});

describe('ScanReceiptPage — один лист на все режимы', () => {
  it('строки остаются теми же узлами при смене режима', async () => {
    saveOldDraft();
    await openDraft();
    const before = rows();
    await press('Кто');
    await press('Оплата');
    const after = rows();
    expect(after).toHaveLength(2);
    after.forEach((row, index) => expect(row).toBe(before[index]));
  });

  it('позиция без цены не пускает дальше и открывает редактор', async () => {
    saveOldDraft({ items: [item('plov', 'Плов', 40000), item('tea', 'Чай', 0)] });
    await openDraft('Оплата');
    expect(activeTab()).toBe('Позиции');
    expect(document.body.querySelector('[role="alert"]')?.textContent).toContain(
      'Цена позиции должна быть больше нуля',
    );
    expect(openDialog()).not.toBeNull();
  });

  it('без участников «Кто» сразу открывает их выбор', async () => {
    saveOldDraft({ participants: [], items: [item('plov', 'Плов', 40000)] });
    await openDraft('Кто');
    expect(openDialog()).not.toBeNull();
  });

  it('нажатие на строку отмечает её для выбранного человека, суммы видны сразу', async () => {
    saveOldDraft();
    await openDraft('Кто');
    await press('Чай: отметить для Я');
    const action = rows()[1].querySelector('[data-testid="sheet-row-action"]');
    expect(action?.getAttribute('aria-pressed')).toBe('true');
    expect(testId('person-chip')?.textContent).toMatch(/45\s000/);
  });
});

describe('ScanReceiptPage — подсказки листа', () => {
  it('без единой строки показывает пустое состояние рядом с возвратом удалённой', async () => {
    setIsDesktopForTests(true);
    saveOldDraft({ items: [item('plov', 'Плов', 40000, ['me'])] });
    await openDraft();
    await press('Удалить позицию 1');
    expect(bodyText()).toContain('Позиции не найдены');
    expect(testId('board-announcement')?.textContent).toContain('Удалено: Плов');

    await press('Вернуть: Плов');
    expect(bodyText()).not.toContain('Позиции не найдены');
    expect(rows()).toHaveLength(1);
  });

  it('в «Оплате» можно раскрыть нескольких людей сразу', async () => {
    saveOldDraft({ step: 4 });
    await openDraft();
    const chips = [...document.body.querySelectorAll<HTMLElement>('[data-testid="person-chip"]')];
    chips.forEach((chip) => chip.click());
    await flushPromises();
    expect(chips.map((chip) => chip.getAttribute('aria-expanded'))).toEqual(['true', 'true']);
    expect(bodyText()).toContain('1 позиция');
  });
});

describe('ScanReceiptPage — «назад»', () => {
  it('во время проявки открывает лист, а не выбрасывает распознанное', async () => {
    reducedMotion = false;
    const { router } = await renderPage();
    await scanPhoto();
    await press('Назад');
    expect(activeTab()).toBe('Позиции');
    expect(rows()).toHaveLength(1);
    expect(router.currentRoute.value.name).toBe('scan-receipt');
  });

  it('после записи сначала закрывает «Ссылку на чек», потом уходит', async () => {
    trackWrites();
    saveOldDraft({ step: 4 });
    const { router } = await openDraft();
    await press('Записать чек');
    await vi.waitFor(() => expect(bodyText()).toContain('На главную'), { timeout: 3000 });
    await press('Поделиться ссылкой');
    expect(openDialog()).not.toBeNull();

    await press('Назад');
    expect(openDialog()).toBeNull();
    expect(router.currentRoute.value.name).toBe('scan-receipt');

    await press('Назад');
    await vi.waitFor(() => expect(router.currentRoute.value.name).toBe('dashboard'));
  });

  it('закрывает окно, потом режим, потом экран', async () => {
    saveOldDraft();
    const { router } = await openDraft('Кто');
    await press('Позиции');
    await press('Изменить позицию 1: Плов');
    expect(openDialog()).not.toBeNull();

    await press('Назад');
    expect(openDialog()).toBeNull();
    expect(activeTab()).toBe('Позиции');

    await press('Назад');
    expect(testId('receipt-board')).toBeNull();
    expect(router.currentRoute.value.name).toBe('scan-receipt');

    await press('Назад');
    await vi.waitFor(() => expect(router.currentRoute.value.name).toBe('dashboard'));
  });
});

describe('ScanReceiptPage — запись', () => {
  it('печать сменяется экраном успеха, двойное нажатие пишет один раз', async () => {
    const writes = trackWrites();
    saveOldDraft();
    const { router } = await openDraft('Оплата');

    const record = buttons().find((b) => b.getAttribute('aria-label') === 'Записать чек')!;
    record.click();
    record.click();
    await vi.waitFor(() => expect(testId('record-stamp')).not.toBeNull());
    expect(writes.transactions).toHaveLength(1);
    expect(writes.debts).toMatchObject([{ personName: 'Анна', debtType: 'given' }]);

    await vi.waitFor(() => expect(bodyText()).toContain('На главную'), { timeout: 3000 });
    await press('На главную');
    await vi.waitFor(() => expect(router.currentRoute.value.name).toBe('dashboard'));
  });

  it('двойное нажатие «Дальше» открывает «Оплату», но ничего не пишет', async () => {
    const writes = trackWrites();
    saveOldDraft({ step: 3 });
    await openDraft();
    await press('Дальше: оплата');
    await press('Записать чек');
    expect(activeTab()).toBe('Оплата');
    expect(writes.transactions).toHaveLength(0);

    // Осознанное нажатие после паузы записывает
    await new Promise((resolve) => setTimeout(resolve, 450));
    await press('Записать чек');
    await vi.waitFor(() => expect(writes.transactions).toHaveLength(1));
  });

  it('после ошибки повтор дописывает только недостающее', async () => {
    const writes = trackWrites((attempt) => attempt === 1);
    saveOldDraft();
    await openDraft('Оплата');

    await press('Записать чек');
    await vi.waitFor(() => expect(bodyText()).toContain('Попробуйте ещё раз'));
    expect(testId('record-stamp')).toBeNull();

    await press('Кто');
    expect(bodyText()).not.toContain('Попробуйте ещё раз');
    await press('Оплата');

    await press('Записать чек');
    await vi.waitFor(() => expect(testId('record-stamp')).not.toBeNull());
    expect(writes.transactions).toHaveLength(1);
    expect(writes.debts).toHaveLength(1);
  });

  it('обещает столько долгов, сколько запишет, когда один платит за другого', async () => {
    const writes = trackWrites();
    const dima = { id: 'dima', name: 'Дима', color: '#f43f5e', isMe: false, paidById: 'anna' };
    saveOldDraft({
      step: 4,
      participants: [ME, ANNA, dima],
      items: [item('plov', 'Плов', 40000, ['me']), item('tea', 'Чай', 10000, ['dima'])],
    });
    await openDraft();
    expect(testId('record-outcome')?.textContent).toContain('1 транзакцию и 1 долг');

    await press('Записать чек');
    await vi.waitFor(() => expect(testId('record-stamp')).not.toBeNull());
    expect(writes.debts).toMatchObject([{ personName: 'Анна', totalAmount: 10000 }]);
  });

  it('«платил не я» создаёт только мой долг', async () => {
    const writes = trackWrites();
    saveOldDraft({ payerId: 'anna', step: 4 });
    await openDraft();
    expect(testId('taken-debt')?.textContent).toContain('Анна');

    await press('Записать чек');
    await vi.waitFor(() => expect(testId('record-stamp')).not.toBeNull());
    expect(writes.transactions).toHaveLength(0);
    expect(writes.debts).toMatchObject([
      { personName: 'Анна', debtType: 'taken', totalAmount: 40000 },
    ]);
  });

  it('чек из импорта: предупреждает о расхождении и подтверждает операцию', async () => {
    const writes = trackWrites();
    const confirmed: unknown[] = [];
    server.use(
      http.post('*/api/telegram-import/inbox/:id/confirm', async ({ request, params }) => {
        confirmed.push({ id: params.id, ...((await request.json()) as object) });
        return HttpResponse.json({ id: params.id, status: 'confirmed' });
      }),
    );
    saveOldDraft({ step: 4 });
    const { router } = await openDraft(undefined, '?importedId=imp-1&expectedAmount=70000');
    expect(bodyText()).toMatch(/70\s000/);

    await press('Записать чек');
    await vi.waitFor(() => expect(bodyText()).toContain('К инбоксу'), { timeout: 3000 });
    expect(writes.transactions).toHaveLength(1);
    expect(confirmed).toEqual([{ id: 'imp-1', transactionId: 'tx-1', accountId: 'acc-1' }]);
    await press('К инбоксу');
    await vi.waitFor(() => expect(router.currentRoute.value.name).toBe('import-inbox'));
  });
});
