import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useToast, useToastStack } from './useToast';

const { toast, toasts, dismissAll } = useToast();
const { runAction, setPaused, setAttached, elapsedOf } = useToastStack();

const titles = () => toasts.value.map((t) => t.title);
const action = (onClick: () => unknown = vi.fn(), doneTitle?: string) => ({
  label: 'Отменить',
  onClick,
  doneTitle,
});
const operation = (title: string, onClick?: () => unknown) =>
  toast({ title, variant: 'success', series: true, action: action(onClick, 'Отменили') });

beforeEach(() => {
  vi.useFakeTimers();
  setAttached(true);
});

afterEach(() => {
  dismissAll();
  setPaused(false);
  setAttached(false);
  vi.useRealTimers();
});

describe('useToast: очередь', () => {
  it('тост без кнопки сменяется следующим, а не копится под ним', () => {
    toast({ title: 'Скопировано' });
    toast({ title: 'Контакт добавлен', variant: 'success' });

    expect(titles()).toEqual(['Контакт добавлен']);
  });

  it('тост с отменой переживает следующий и возвращается на экран', () => {
    toast({ title: 'Удалено 3 операции', action: action() });
    toast({ title: 'Скопировано' });
    expect(titles()).toEqual(['Скопировано', 'Удалено 3 операции']);

    vi.advanceTimersByTime(2500);
    expect(titles()).toEqual(['Удалено 3 операции']);
  });

  it('четвёртый тост не вытесняет отмену первого', () => {
    for (const n of [1, 2, 3, 4]) toast({ title: `Удаление ${n}`, action: action() });

    expect(titles()).toHaveLength(4);
  });
});

describe('useToast: плохие новости', () => {
  it('непрочитанную ошибку свежий тост не стирает, прочитанную — сменяет', () => {
    toast({ title: 'Не удалось удалить', variant: 'error' });
    toast({ title: 'Скопировано' });
    expect(titles()).toEqual(['Скопировано', 'Не удалось удалить']);

    vi.advanceTimersByTime(2500 + 1500);
    toast({ title: 'Контакт добавлен', variant: 'success' });
    expect(titles()).toEqual(['Контакт добавлен']);
  });

  it('после выхода из аккаунта ответ на прежний запрос ничего не показывает', () => {
    const handle = toast({ title: '−85 000', variant: 'pending', series: true });
    dismissAll();
    handle.update({ variant: 'error', title: 'Не записали', action: action() });

    expect(titles()).toEqual([]);
  });
});

describe('useToast: срок', () => {
  it('ошибка с повтором ждёт решения, без повтора — уходит', () => {
    toast({ title: 'Не записали', variant: 'error', action: action() });
    toast({ title: 'Не удалось скопировать', variant: 'error' });

    vi.advanceTimersByTime(60_000);
    expect(titles()).toEqual(['Не записали']);
  });

  it('часы стоят, пока тостер не приехал', () => {
    setAttached(false);
    toast({ title: 'Ранний тост' });
    vi.advanceTimersByTime(10_000);
    expect(titles()).toEqual(['Ранний тост']);

    setAttached(true);
    vi.advanceTimersByTime(2500);
    expect(titles()).toEqual([]);
  });

  it('пауза останавливает срок и продолжает с того же места', () => {
    toast({ title: 'Удалено', action: action() });
    vi.advanceTimersByTime(4000);
    setPaused(true);
    vi.advanceTimersByTime(30_000);
    expect(elapsedOf(toasts.value[0]!)).toBe(4000);

    setPaused(false);
    vi.advanceTimersByTime(1999);
    expect(titles()).toEqual(['Удалено']);
    vi.advanceTimersByTime(1);
    expect(titles()).toEqual([]);
  });

  it('срок, который держит вызывающий, пауза не продлевает', () => {
    toast({ title: 'Удалено', action: action(), duration: 6000, fixed: true });
    setPaused(true);

    vi.advanceTimersByTime(6000);
    expect(titles()).toEqual([]);
  });

  it('новая операция продлевает отмену прежних', () => {
    operation('−85 000');
    vi.advanceTimersByTime(5000);
    operation('−27 000');
    vi.advanceTimersByTime(5000);

    expect(titles()).toEqual(['−27 000', '−85 000']);
  });

  it('пока следующая операция записывается, отмена прежней не истекает', () => {
    operation('−85 000');
    const next = toast({ title: '−27 000', variant: 'pending', series: true });
    vi.advanceTimersByTime(60_000);
    expect(titles()).toEqual(['−27 000', '−85 000']);

    next.dismiss();
    vi.advanceTimersByTime(6000);
    expect(titles()).toEqual([]);
  });
});

describe('useToast: одна плашка на операцию', () => {
  it('«записываем» не истекает и сменяется итогом в той же записи', () => {
    const handle = toast({ title: '−85 000', variant: 'pending', series: true });
    vi.advanceTimersByTime(60_000);
    expect(toasts.value[0]).toMatchObject({ id: handle.id, variant: 'pending' });

    handle.update({ variant: 'success', action: action() });
    expect(toasts.value).toHaveLength(1);
    expect(toasts.value[0]).toMatchObject({ id: handle.id, variant: 'success', duration: 6000 });
  });

  it('смахнули «записываем» — провал всё равно показываем, успех уже нет', () => {
    const failed = toast({ title: '−85 000', variant: 'pending' });
    failed.dismiss();
    failed.update({ variant: 'error', title: 'Не записали' });
    expect(titles()).toEqual(['Не записали']);
    dismissAll();

    const saved = toast({ title: '−27 000', variant: 'pending' });
    saved.dismiss();
    saved.update({ variant: 'success' });
    expect(titles()).toEqual([]);
  });

  it('ошибка поднимается поверх более свежих тостов', () => {
    const first = toast({ title: '−85 000', variant: 'pending', series: true });
    operation('−27 000');

    first.update({ variant: 'error', title: 'Не записали' });
    expect(titles()).toEqual(['Не записали', '−27 000']);
  });
});

describe('useToast: под другим тостом', () => {
  it('отмена не истекает, пока её не видно', () => {
    toast({ title: 'Долг закрыт', variant: 'undo', action: action() });
    vi.advanceTimersByTime(3000);
    operation('−85 000');
    vi.advanceTimersByTime(6000);
    expect(titles()).toEqual(['Долг закрыт']);

    vi.advanceTimersByTime(2999);
    expect(titles()).toEqual(['Долг закрыт']);
    vi.advanceTimersByTime(1);
    expect(titles()).toEqual([]);
  });

  it('срок, который держит вызывающий, идёт и под другим тостом', () => {
    toast({ title: 'Удалено', action: action(), duration: 6000, fixed: true });
    toast({ title: 'Не записали', variant: 'error', action: action() });

    vi.advanceTimersByTime(6000);
    expect(titles()).toEqual(['Не записали']);
  });

  it('провал записи, за которой следили, не уходит сам и без «Повторить»', () => {
    const handle = toast({ title: '−85 000', variant: 'pending', series: true });
    handle.update({ variant: 'error', title: 'Не записали' });

    vi.advanceTimersByTime(60_000);
    expect(titles()).toEqual(['Не записали']);
  });
});

describe('useToast: действие', () => {
  it('две отмены подряд: вторая не зависает после ответа на первую', async () => {
    const finish: (() => void)[] = [];
    const slow = () => new Promise<void>((resolve) => finish.push(resolve));
    const balance = { account: 'Основной', before: '100', after: '85' };
    toast({
      title: '−15',
      variant: 'success',
      series: true,
      balance,
      action: action(slow, 'Отменили'),
    });
    operation('−27', slow);

    const [second, first] = toasts.value.map((t) => runAction(t.id));
    finish[0]!();
    await second;
    finish[1]!();
    await first;
    expect(titles()).toEqual(['Отменили']);
  });

  it('«Отменили» показываем и тогда, когда под операцией лежит чужая ошибка', async () => {
    toast({ title: 'Не записали', variant: 'error', series: true, action: action() });
    operation('−85 000');

    await runAction(toasts.value[0]!.id);
    expect(titles()[0]).toBe('Отменили');
  });

  it('«Отменили» появляется только после ответа сервера', async () => {
    let finish!: () => void;
    operation('−85 000', () => new Promise<void>((resolve) => (finish = resolve)));

    const done = runAction(toasts.value[0]!.id);
    expect(toasts.value[0]).toMatchObject({ title: '−85 000', busy: true });

    // Срок на время ожидания стоит: иначе плашка ушла бы, не дождавшись ответа.
    vi.advanceTimersByTime(60_000);
    expect(titles()).toEqual(['−85 000']);

    finish();
    await done;
    expect(titles()).toEqual(['Отменили']);
  });

  it('второй тап, пока ждём ответа, ничего не отправляет', async () => {
    const onClick = vi.fn().mockResolvedValue(true);
    operation('−85 000', onClick);
    const { id } = toasts.value[0]!;

    await Promise.all([runAction(id), runAction(id)]);
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it('неудачную отмену не выдаёт за удачную', async () => {
    operation('−85 000', () => {
      toast({ title: 'Не удалось отменить', variant: 'error' });
      return Promise.resolve(false);
    });

    await runAction(toasts.value[0]!.id);
    expect(titles()).toEqual(['Не удалось отменить']);
  });

  it('в серии отменённая операция просто уходит, открывая предыдущую', async () => {
    operation('−85 000');
    operation('−27 000');

    await runAction(toasts.value[0]!.id);
    expect(titles()).toEqual(['−85 000']);
  });

  it('после отмены соседней операции остаток «до и после» больше не показываем', async () => {
    const balance = { account: 'Основной', before: '85', after: '58' };
    operation('−15');
    const second = toast({ title: '−27', variant: 'pending', series: true, balance });

    await runAction(toasts.value[1]!.id);
    second.update({ variant: 'success', action: action() });
    expect(toasts.value).toHaveLength(1);
    expect(toasts.value[0]!.balance).toBeUndefined();
  });

  it('«Повторить» возвращает плашку к записи, а не закрывает её', async () => {
    const handle = toast({
      title: 'Не записали',
      variant: 'error',
      action: {
        label: 'Повторить',
        onClick: () => handle.update({ variant: 'pending', title: '−85 000', action: undefined }),
      },
    });

    await runAction(handle.id);
    expect(toasts.value).toHaveLength(1);
    expect(toasts.value[0]).toMatchObject({ id: handle.id, variant: 'pending', busy: false });
  });
});
