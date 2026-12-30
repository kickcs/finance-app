import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { flushPromises } from '@vue/test-utils';
import { http, HttpResponse } from 'msw';
import { bodyText, createTestRouter, mockUser, renderWithProviders } from '@/test/test-utils';
import { mockAccountResponse } from '@/test/mocks/handlers/accounts';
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

async function fillIn(label: string, value: string) {
  const field = [...document.body.querySelectorAll('label')].find((el) =>
    el.textContent?.trim().startsWith(label),
  );
  const input = field?.querySelector('input');
  if (!input) throw new Error(`Нет поля «${label}»`);
  input.value = value;
  input.dispatchEvent(new Event('input', { bubbles: true }));
  await flushPromises();
}

async function openDraft(tab?: 'Позиции' | 'Кто' | 'Итог', query = '') {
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
  await shoot();
  await vi.waitFor(() => expect(testId('develop-skip')).not.toBeNull());
}

async function shoot() {
  // jsdom не декодирует картинки, поэтому кадр приходит уже готовым
  const photo = new File(['data'], 'r.jpg', { type: 'image/jpeg' });
  wrapper!.findComponent(CaptureStage).vm.$emit('addFile', photo);
  await flushPromises();
  await press('Распознать');
}

/** Кадр, который сервер не распознал; возвращает текст ошибки. */
async function failScan(response: () => Response) {
  server.use(http.post('*/api/receipts/scan', response));
  await renderPage();
  await shoot();
  await vi.waitFor(() => expect(document.body.querySelector('[role="alert"]')).not.toBeNull());
  return plainText(document.body.querySelector<HTMLElement>('[role="alert"]'));
}

const openDialog = () => document.body.querySelector('[role="dialog"], [data-drawer-root]');
const activeTab = () => document.body.querySelector('[aria-current="step"]')?.textContent?.trim();
const rows = () => [...document.body.querySelectorAll<HTMLElement>('[data-row-id]')];
const splits = () => [
  ...document.body.querySelectorAll<HTMLElement>('[data-testid="split-person"]'),
];
const plainText = (el: HTMLElement | null) => el?.textContent?.replace(/\s+/g, ' ') ?? '';
const splitPeople = () => splits().map(plainText);
const expandedStates = () =>
  splits().map((el) => el.querySelector('button')!.getAttribute('aria-expanded'));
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
  ])('шаг %i открывается в режиме «%s» с позициями и людьми', async (step, tab) => {
    saveOldDraft({ step });
    await openDraft();
    expect(activeTab()).toBe(tab);
    expect(rows().map((row) => row.dataset.rowId)).toEqual(['plov', 'tea']);
    expect(testId('dock-total')?.textContent).toMatch(/50\s000/);
  });

  it('шаг 4 открывается в режиме «Итог» с разбивкой по людям', async () => {
    saveOldDraft({ step: 4 });
    await openDraft();
    expect(activeTab()).toBe('Итог');
    expect(splitPeople()).toHaveLength(2);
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

describe('ScanReceiptPage — чек не распознан', () => {
  it('сервис недоступен: фото не винит и ведёт к ручному вводу', async () => {
    const text = await failScan(() => new HttpResponse(null, { status: 503 }));
    expect(text).toContain('Распознавание временно недоступно');
    expect(text).not.toContain('Снимите ближе');

    await press('Вписать вручную');
    expect(activeTab()).toBe('Позиции');
    expect(openDialog()).not.toBeNull();
  });

  it('снимок не разобрать: просит переснять', async () => {
    const text = await failScan(() => new HttpResponse(null, { status: 422 }));
    expect(text).toContain('Снимите ближе');

    await press('Другое фото');
    expect(document.body.querySelector('[role="alert"]')).toBeNull();
    expect(bodyText()).toContain('Наведите камеру на чек');
  });

  it('без связи предлагает проверить интернет', async () => {
    const text = await failScan(() => HttpResponse.error());
    expect(text).toContain('Проверьте интернет');
  });
});

describe('ScanReceiptPage — шаги чека', () => {
  it('позиция без цены не пускает дальше и открывает редактор', async () => {
    saveOldDraft({ items: [item('plov', 'Плов', 40000), item('tea', 'Чай', 0)] });
    await openDraft('Итог');
    expect(activeTab()).toBe('Позиции');
    expect(document.body.querySelector('[role="alert"]')?.textContent).toContain('Укажите цену');
    expect(openDialog()).not.toBeNull();
  });

  it('добавленная и не заполненная позиция исчезает вместе с окном', async () => {
    saveOldDraft();
    await openDraft();
    await press('Добавить позицию');
    expect(openDialog()).not.toBeNull();
    expect(rows()).toHaveLength(3);

    await press('Назад');
    expect(rows().map((row) => row.dataset.rowId)).toEqual(['plov', 'tea']);
    expect(testId('removed-row')).toBeNull();
    expect(testId('board-announcement')?.textContent).toBe('');
  });

  it('вписанное в новую позицию остаётся, даже если окно закрыли без «Готово»', async () => {
    saveOldDraft();
    await openDraft();
    await press('Добавить позицию');
    await fillIn('Название', 'Салат');
    await fillIn('Цена за единицу', '25000');

    await press('Назад');
    expect(rows()).toHaveLength(3);
    expect(plainText(rows()[2])).toMatch(/Салат.*25 000/);
    expect(testId('dock-total')?.textContent).toMatch(/75\s000/);
  });

  it('правка прежней позиции без «Готово» не сохраняется', async () => {
    saveOldDraft();
    await openDraft();
    await press('Изменить: Плов');
    await fillIn('Цена за единицу', '99000');
    await press('Назад');
    expect(testId('dock-total')?.textContent).toMatch(/50\s000/);
  });

  it('ручной ввод начинается с окна первой позиции', async () => {
    await renderPage();
    await press('Вручную');
    expect(activeTab()).toBe('Позиции');
    expect(openDialog()).not.toBeNull();

    await press('Назад');
    expect(rows()).toHaveLength(0);
    expect(bodyText()).toContain('Позиций пока нет');
  });

  it('без участников «Кто» сразу открывает их выбор', async () => {
    saveOldDraft({ participants: [], items: [item('plov', 'Плов', 40000)] });
    await openDraft('Кто');
    expect(openDialog()).not.toBeNull();
  });

  it('нажатие на строку отмечает её для выбранного человека, суммы видны сразу', async () => {
    saveOldDraft();
    await openDraft('Кто');
    await press('Чай: Анна');
    const action = rows()[1].querySelector('[data-testid="sheet-row-action"]');
    expect(action?.getAttribute('aria-pressed')).toBe('true');
    expect(action?.getAttribute('aria-label')).toBe('Чай: Вы, Анна');
    expect(testId('person-chip')?.textContent).toMatch(/45\s000/);
  });

  it('за кого платит владелец счёта, у того написано «платите вы»', async () => {
    saveOldDraft({ participants: [ME, { ...ANNA, paidById: 'me' }] });
    await openDraft('Кто');
    const chips = [...document.body.querySelectorAll<HTMLElement>('[data-testid="person-chip"]')];
    expect(plainText(chips[1])).toMatch(/Анна.*платите вы/);
  });
});

describe('ScanReceiptPage — подсказки листа', () => {
  it('без единой строки показывает пустое состояние рядом с возвратом удалённой', async () => {
    setIsDesktopForTests(true);
    saveOldDraft({ items: [item('plov', 'Плов', 40000, ['me'])] });
    await openDraft();
    await press('Удалить: Плов');
    expect(bodyText()).toContain('Позиции не найдены');
    expect(testId('board-announcement')?.textContent).toContain('Удалено: Плов');

    await press('Вернуть: Плов');
    expect(bodyText()).not.toContain('Позиции не найдены');
    expect(rows()).toHaveLength(1);
    expect(testId('board-announcement')?.textContent).toBe('Возвращено: Плов');
  });
});

describe('ScanReceiptPage — разбивка в «Итоге»', () => {
  const DIMA = { id: 'dima', name: 'Дима', color: '#f43f5e', isMe: false, paidById: 'anna' };

  it('сразу показывает, кто сколько должен и за какую долю', async () => {
    saveOldDraft({
      step: 4,
      items: [item('plov', 'Плов', 40000, ['me']), item('tea', 'Чай', 10000, ['me', 'anna'])],
    });
    await openDraft();
    const [me, anna] = splitPeople();
    expect(me).toMatch(/Вы.*45 000.*2 позиции.*Плов.*40 000.*Чай.*1\/2.*5 000/);
    expect(anna).toMatch(/Анна.*5 000.*1 позиция.*Чай/);
  });

  it('нажатие на человека показывает, от какой суммы его доля', async () => {
    saveOldDraft({
      step: 4,
      items: [item('plov', 'Плов', 40000, ['me']), item('tea', 'Чай', 10000, ['me', 'anna'])],
    });
    await openDraft();
    expect(splitPeople()[0]).not.toContain('от 10 000');
    document.body.querySelector<HTMLElement>('[data-testid="split-person"] button')!.click();
    await flushPromises();
    expect(expandedStates()).toEqual(['true', 'false']);
    expect(splitPeople()[0]).toMatch(/1\/2 от 10 000/);
  });

  it('общий стол сворачивает в строку «Общее»', async () => {
    const everyone = ['me', 'anna', 'dima'];
    saveOldDraft({
      step: 4,
      participants: [ME, ANNA, { ...DIMA, paidById: null }],
      items: [
        item('plov', 'Плов', 40000, ['me']),
        item('bread', 'Лепёшка', 6000, everyone),
        item('salad', 'Салат', 30000, everyone),
      ],
    });
    await openDraft();
    expect(splitPeople()[0]).toMatch(/Плов.*40 000.*Общее 1\/3.*12 000/);
    expect(plainText(testId('split-common'))).toMatch(
      /Общее на 3.*36 000.*по 12 000.*Лепёшка.*6 000.*Салат.*30 000/,
    );
  });

  it('ставит того, за кого платят, под плательщиком', async () => {
    saveOldDraft({
      step: 4,
      participants: [DIMA, ME, ANNA],
      items: [item('plov', 'Плов', 40000, ['me']), item('tea', 'Чай', 10000, ['dima'])],
    });
    await openDraft();
    const people = splitPeople();
    expect(people).toHaveLength(3);
    expect(people[1]).toMatch(/Анна.*10 000.*Платит за: Дима.*10 000/);
    expect(people[2]).toMatch(/Дима.*10 000.*платит Анна/);
  });

  it('показывает позиции без участника вместе с долей сборов', async () => {
    saveOldDraft({
      step: 4,
      items: [item('plov', 'Плов', 40000, ['me']), item('tea', 'Чай', 10000)],
      charges: [{ id: 'c1', label: 'Обслуживание', type: 'percent', percent: 10, enabled: true }],
    });
    await openDraft();
    expect(plainText(testId('split-unassigned'))).toMatch(/Без участника.*11 000.*Чай/);
    expect(splitPeople()[0]).toMatch(/Вы.*44 000/);
  });

  it('без счёта кнопка ведёт к выбору счёта и ничего не пишет', async () => {
    const writes = trackWrites();
    saveOldDraft({
      step: 4,
      formData: {
        accountId: null,
        categoryId: '',
        description: '',
        date: Date.now(),
        createDebts: true,
        currency: 'UZS',
      },
    });
    await openDraft();
    await press('Выберите счёт');
    const account = document.body.querySelector('[data-field="account"]');
    expect(account?.getAttribute('aria-expanded')).toBe('true');
    expect(writes.transactions).toHaveLength(0);
    expect(buttons().some((b) => b.getAttribute('aria-label') === 'Записать чек')).toBe(false);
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
    await press('Ссылкой');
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
    await press('Изменить: Плов');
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
    const { router } = await openDraft('Итог');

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

  it('двойное нажатие «Дальше» открывает «Итог», но ничего не пишет', async () => {
    const writes = trackWrites();
    saveOldDraft({ step: 3 });
    await openDraft();
    await press('Дальше: итог');
    await press('Записать чек');
    expect(activeTab()).toBe('Итог');
    expect(writes.transactions).toHaveLength(0);

    // Осознанное нажатие после паузы записывает
    await new Promise((resolve) => setTimeout(resolve, 450));
    await press('Записать чек');
    await vi.waitFor(() => expect(writes.transactions).toHaveLength(1));
  });

  it('после ошибки повтор дописывает только недостающее', async () => {
    const writes = trackWrites((attempt) => attempt === 1);
    saveOldDraft();
    await openDraft('Итог');

    await press('Записать чек');
    await vi.waitFor(() => expect(bodyText()).toContain('Попробуйте ещё раз'));
    expect(testId('record-stamp')).toBeNull();

    await press('Кто');
    await press('Итог');
    expect(bodyText()).not.toContain('Попробуйте ещё раз');
    expect(plainText(testId('record-outcome'))).toContain('Запишем трату');

    await press('Записать чек');
    await vi.waitFor(() => expect(testId('record-stamp')).not.toBeNull());
    expect(writes.transactions).toHaveLength(1);
    expect(writes.debts).toHaveLength(1);
  });

  it('без сети говорит об этом по-русски', async () => {
    server.use(http.post('*/api/transactions', () => HttpResponse.error()));
    saveOldDraft({ step: 4 });
    await openDraft();
    await press('Записать чек');
    await vi.waitFor(() =>
      expect(document.body.querySelector('[role="alert"]')?.textContent).toContain(
        'Чек не записан: нет связи. Попробуйте ещё раз.',
      ),
    );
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
    expect(plainText(testId('record-outcome'))).toContain('Запишем трату и 1 долг на 10 000');

    await press('Записать чек');
    await vi.waitFor(() => expect(testId('record-stamp')).not.toBeNull());
    expect(writes.debts).toMatchObject([{ personName: 'Анна', totalAmount: 10000 }]);
  });

  it('«платил не я» создаёт только мой долг', async () => {
    const writes = trackWrites();
    saveOldDraft({ payerId: 'anna', step: 4 });
    await openDraft();
    expect(testId('record-outcome')?.textContent).toContain('Запишем только ваш долг: Анна');

    await press('Записать чек');
    await vi.waitFor(() => expect(testId('record-stamp')).not.toBeNull());
    expect(writes.transactions).toHaveLength(0);
    expect(writes.debts).toMatchObject([
      { personName: 'Анна', debtType: 'taken', totalAmount: 40000 },
    ]);
  });

  it('второй счёт из черновика, которого больше нет, не мешает записать', async () => {
    const writes = trackWrites();
    saveOldDraft({
      step: 4,
      formData: {
        accountId: 'acc-1',
        categoryId: 'cat-groceries',
        description: '',
        date: Date.now(),
        createDebts: false,
        currency: 'UZS',
        secondPart: { accountId: 'closed', amount: 10000 },
      },
    });
    server.use(http.get('*/api/accounts', () => HttpResponse.json([mockAccountResponse])));
    await openDraft();
    await press('Записать чек');
    await vi.waitFor(() => expect(writes.transactions).toHaveLength(1));
    expect(writes.transactions[0]).toMatchObject({ amount: 50000 });
    expect(writes.transactions[0]).not.toHaveProperty('secondPart');
  });

  it('черновик с чужой оплатой, продолженный из импорта: платил владелец счёта', async () => {
    const writes = trackWrites();
    server.use(
      http.post('*/api/telegram-import/inbox/:id/confirm', () =>
        HttpResponse.json({ id: 'imp-1', status: 'confirmed' }),
      ),
    );
    saveOldDraft({ step: 4, payerId: 'anna' });
    await openDraft(undefined, '?importedId=imp-1&expectedAmount=50000');
    expect(plainText(testId('record-outcome'))).toContain('Запишем трату');

    await press('Записать чек');
    await vi.waitFor(() => expect(writes.transactions).toHaveLength(1));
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
