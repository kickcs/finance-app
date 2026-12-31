import { afterEach, describe, expect, it, vi } from 'vitest';
import { defineComponent, h, nextTick } from 'vue';
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import { useToast } from '@/shared/lib/composables/useToast';
import ToastProvider from './ToastProvider.vue';
import Toaster from './Toaster.vue';

const { toast, toasts, dismissAll } = useToast();

const Host = defineComponent({
  setup: () => () => h(ToastProvider, null, { default: () => h(Toaster) }),
});

let wrapper: VueWrapper;

async function mountToaster() {
  wrapper = mount(Host, { attachTo: document.body });
  await nextTick();
}

const pill = () => wrapper.find('[data-testid="toast"]');
const ring = () => pill().find('[data-ring]').attributes('data-ring');
const buttons = (text: string) => wrapper.findAll('button').filter((b) => b.text() === text);

function operation(title: string, description: string, onClick: () => unknown = vi.fn()) {
  return toast({
    title,
    description,
    variant: 'success',
    series: true,
    mark: { label: description.charAt(0), color: '#ea580c' },
    balance: { account: 'Humo', before: '8 140 000', after: '8 055 000' },
    action: { label: 'Отменить', doneTitle: 'Отменили', onClick },
  });
}

// Стор — модульный синглтон: хвост одного теста оказался бы первым в следующем.
afterEach(() => {
  dismissAll();
  wrapper.unmount();
  vi.useRealTimers();
});

describe('Toaster', () => {
  it('закрывает тост тапом в любое место плашки', async () => {
    await mountToaster();
    toast({ title: 'Платёж проведён', variant: 'success' });
    await nextTick();

    await pill().trigger('click');
    expect(toasts.value).toHaveLength(0);
  });

  it('не закрывает тапом тост с кнопкой — промах не должен её стоить', async () => {
    await mountToaster();
    toast({ title: 'Новая версия', action: { label: 'Обновить', onClick: vi.fn() } });
    await nextTick();

    await pill().trigger('click');
    expect(toasts.value).toHaveLength(1);
  });

  it('тост, который сам не уйдёт, можно закрыть кнопкой', async () => {
    await mountToaster();
    toast({
      title: 'Не записали',
      variant: 'error',
      action: { label: 'Повторить', onClick: vi.fn() },
    });
    await nextTick();
    expect(ring()).toBe('broken');

    await wrapper.find('[aria-label="Закрыть"]').trigger('click');
    expect(toasts.value).toHaveLength(0);
  });

  it('пока ответ быстрый, показывает одно кольцо; подпись — когда ждать пришлось', async () => {
    vi.useFakeTimers();
    await mountToaster();
    toast({ title: '−85 000', description: 'Записываем', variant: 'pending' });
    await nextTick();
    expect(ring()).toBe('spin');
    expect(pill().text()).not.toContain('−85 000');

    vi.advanceTimersByTime(2500);
    await nextTick();
    expect(pill().text()).toContain('−85 000');
    expect(pill().text()).toContain('Записываем');
  });

  it('тап по операции раскрывает остаток счёта до и после', async () => {
    await mountToaster();
    operation('−85 000', 'Обед, Humo');
    await nextTick();
    expect(ring()).toBe('drain');

    await pill().trigger('click');
    expect(wrapper.find('[data-testid="toast-balance"]').text()).toContain('8 055 000');

    await pill().trigger('click');
    expect(wrapper.find('[data-testid="toast-balance"]').exists()).toBe(false);
    expect(toasts.value).toHaveLength(1);
  });

  it('серия считает операции в кольце, а раскрытая отменяет любую из них', async () => {
    await mountToaster();
    const undoFirst = vi.fn();
    const undoSecond = vi.fn();
    operation('−85 000', 'Обед, Humo', undoFirst);
    operation('−27 000', 'Такси, Uzcard', undoSecond);
    await nextTick();
    expect(wrapper.find('[data-testid="toast-count"]').text()).toBe('2');

    await pill().trigger('click');
    expect(pill().text()).toContain('2 операции');
    await buttons('Отменить')[1]!.trigger('click');
    await flushPromises();

    expect(undoFirst).toHaveBeenCalledTimes(1);
    expect(undoSecond).not.toHaveBeenCalled();
    expect(toasts.value.map((t) => t.title)).toEqual(['−27 000']);
  });

  it('в длинной серии отменить можно и самую старую операцию', async () => {
    await mountToaster();
    const undoOldest = vi.fn();
    operation('−1 000', 'Чай, Humo', undoOldest);
    for (let n = 2; n <= 8; n++) operation(`−${n} 000`, 'Обед, Humo', vi.fn());
    await nextTick();

    await pill().trigger('click');
    await buttons('Отменить').at(-1)!.trigger('click');
    await flushPromises();
    expect(undoOldest).toHaveBeenCalledTimes(1);
  });

  it('пока отмена не подтверждена, кольцо крутится и кнопка не нажимается', async () => {
    await mountToaster();
    let finish!: () => void;
    operation('−85 000', 'Обед, Humo', () => new Promise<void>((r) => (finish = r)));
    await nextTick();

    await buttons('Отменить')[0]!.trigger('click');
    expect(ring()).toBe('spin');
    expect(buttons('Отменить')[0]!.attributes('disabled')).toBeDefined();

    finish();
    await flushPromises();
    expect(pill().text()).toContain('Отменили');
  });

  it('произносит каждый новый текст, хотя плашка одна', async () => {
    await mountToaster();
    toast({ title: 'Контакт добавлен', variant: 'success' });
    await nextTick();
    expect(wrapper.find('[role="status"].sr-only').text()).toBe('Контакт добавлен');

    toast({ title: 'Не удалось сохранить', variant: 'error' });
    await nextTick();
    expect(wrapper.find('[role="alert"].sr-only').text()).toBe('Не удалось сохранить');
  });
});
