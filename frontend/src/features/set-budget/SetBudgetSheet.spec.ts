import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { flushPromises } from '@vue/test-utils';
import { renderWithProviders, mockUser } from '@/test/test-utils';
import { setIsDesktopForTests } from '@/shared/lib/platform';
import SetBudgetSheet from './ui/SetBudgetSheet.vue';
import { AmountKeypad } from '@/shared/ui/keypad';

/**
 * `UOverlay` уводит содержимое в портал, а закрытие vaul-шторки в jsdom роняет
 * прогон — подменяем его сквозной заглушкой, которая, как и шторка, держит
 * содержимое только пока она открыта.
 */
const OverlayStub = {
  name: 'UOverlay',
  props: ['modelValue', 'title', 'desktop', 'maxHeight', 'fill'],
  template: '<div v-if="modelValue"><slot /><slot name="footer" /></div>',
};

const NOW = new Date(2026, 11, 13, 12);

let wrapper: ReturnType<typeof renderWithProviders> | null = null;

/** Шторка монтируется закрытой и открывается, как на странице. */
async function renderAndOpen(props: Record<string, unknown> = {}) {
  wrapper = renderWithProviders(SetBudgetSheet, {
    provideAuth: { user: mockUser },
    attachTo: document.body,
    props: { modelValue: false, isOverride: false, isSaving: false, ...props },
    global: { stubs: { UOverlay: OverlayStub } },
  });
  await wrapper.setProps({ modelValue: true });
  await flushPromises();
  return wrapper;
}

const input = () => wrapper!.get<HTMLInputElement>('[data-testid="keypad-amount-input"]');
const display = () => wrapper!.get('[data-testid="keypad-amount-display"]').text();
const saveBtn = () => wrapper!.get<HTMLButtonElement>('[data-testid="save-btn"]');
const key = (name: string) => wrapper!.get(`[data-testid="keypad-key-${name}"]`);

async function type(value: string) {
  await input().setValue(value);
  await flushPromises();
}

async function press(...keys: string[]) {
  for (const name of keys) await key(name).trigger('click');
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
  setIsDesktopForTests(false);
});

afterEach(async () => {
  wrapper?.unmount();
  wrapper = null;
  vi.useRealTimers();
  setIsDesktopForTests(null);
  await flushPromises();
});

describe('SetBudgetSheet', () => {
  describe('шапка', () => {
    it('называется «Бюджет на месяц» и открывается диалогом на компьютере', async () => {
      await renderAndOpen();
      const overlay = wrapper!.findComponent({ name: 'UOverlay' });
      expect(overlay.props('title')).toBe('Бюджет на месяц');
      expect(overlay.props('desktop')).toBe('dialog');
    });

    it('шторка по высоте содержимого, а не на весь экран', async () => {
      await renderAndOpen();
      expect(wrapper!.findComponent({ name: 'UOverlay' }).props('fill')).toBeFalsy();
    });

    it('под заголовком — дни финансового месяца', async () => {
      await renderAndOpen();
      expect(wrapper!.get('[data-testid="budget-period"]').text()).toBe('1–31 декабря');
    });
  });

  describe('телефон: своя клавиатура', () => {
    it('сумма не поле ввода — тап по ней не откроет системную клавиатуру', async () => {
      await renderAndOpen({ currentAmount: 750_000 });
      expect(wrapper!.find('input').exists()).toBe(false);
      expect(display()).toBe('750 000');
      expect(wrapper!.get('[data-testid="keypad-amount-display"]').attributes('aria-live')).toBe(
        'polite',
      );
    });

    it('без бюджета показывает ноль', async () => {
      await renderAndOpen();
      expect(display()).toBe('0');
    });

    it('цифры дописываются справа, «000» умножает на тысячу', async () => {
      await renderAndOpen();
      await press('4', '6');
      expect(display()).toBe('46');

      await press('000');
      expect(display()).toBe('46 000');

      await press('0');
      expect(display()).toBe('460 000');
    });

    it('ведущие нули не набираются', async () => {
      await renderAndOpen();
      await press('0', '000', '5');
      expect(display()).toBe('5');
    });

    it('⌫ стирает одну цифру', async () => {
      await renderAndOpen({ currentAmount: 750_000 });
      await press('backspace');
      expect(display()).toBe('75 000');
    });

    it('у ⌫ есть подпись для скринридера', async () => {
      await renderAndOpen();
      expect(key('backspace').attributes('aria-label')).toBe(
        'Стереть, удерживайте, чтобы очистить',
      );
    });

    it('больше 12 цифр не набирается', async () => {
      await renderAndOpen();
      await press(...Array<string>(13).fill('9'));
      expect(display()).toBe('999 999 999 999');

      await press('backspace', 'backspace', '000');
      expect(display()).toBe('9 999 999 999');
    });

    describe('удержание ⌫', () => {
      beforeEach(() => {
        vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] });
        vi.setSystemTime(NOW);
      });

      it('очищает сумму, а отпускание не стирает ещё цифру', async () => {
        await renderAndOpen({ currentAmount: 750_000 });
        const backspace = key('backspace');

        await backspace.trigger('pointerdown');
        vi.advanceTimersByTime(500);
        await backspace.trigger('pointerup');
        await backspace.trigger('click');

        expect(display()).toBe('0');
        expect(wrapper!.findComponent(AmountKeypad).emitted('press')).toEqual([['clear']]);
      });

      it('короткое нажатие стирает одну цифру', async () => {
        await renderAndOpen({ currentAmount: 750_000 });
        const backspace = key('backspace');

        await backspace.trigger('pointerdown');
        vi.advanceTimersByTime(200);
        await backspace.trigger('pointerup');
        await backspace.trigger('click');
        vi.advanceTimersByTime(500);

        expect(display()).toBe('75 000');
      });

      it('сорванное касание не очищает сумму', async () => {
        await renderAndOpen({ currentAmount: 750_000 });
        const backspace = key('backspace');

        await backspace.trigger('pointerdown');
        await backspace.trigger('pointercancel');
        vi.advanceTimersByTime(500);

        expect(display()).toBe('750 000');
      });
    });

    it('сумму из подсказки можно поправить с клавиатуры', async () => {
      await renderAndOpen({ suggestedAmount: 4_623_456.7 });
      await wrapper!.get('[data-testid="budget-suggestion"]').trigger('click');
      await press('backspace');
      expect(display()).toBe('462 345');
    });

    it('отдаёт набранную сумму числом', async () => {
      await renderAndOpen();
      await press('5', '000', '000');
      await saveBtn().trigger('click');
      expect(wrapper!.emitted('save')).toEqual([[5_000_000]]);
    });
  });

  describe('компьютер: ввод с клавиатуры', () => {
    beforeEach(() => setIsDesktopForTests(true));

    it('получает фокус при открытии, экранной клавиатуры нет', async () => {
      await renderAndOpen();
      expect(input().attributes('inputmode')).toBe('decimal');
      expect(document.activeElement).toBe(input().element);
      expect(wrapper!.find('[data-testid="amount-keypad"]').exists()).toBe(false);
    });

    it('подставляет текущий бюджет с разрядами', async () => {
      await renderAndOpen({ currentAmount: 750_000 });
      expect(input().element.value).toBe('750000');
      expect(display()).toBe('750 000');
    });

    it('без бюджета показывает ноль', async () => {
      await renderAndOpen();
      expect(input().element.value).toBe('');
      expect(display()).toBe('0');
    });

    it('разбивает набираемую сумму на разряды', async () => {
      await renderAndOpen();
      await type('4600000');
      expect(display()).toBe('4 600 000');
    });

    it('отдаёт напечатанную сумму числом', async () => {
      await renderAndOpen();
      await type('500000');
      await saveBtn().trigger('click');
      expect(wrapper!.emitted('save')).toEqual([[500_000]]);
    });
  });

  describe('кнопка «Сохранить»', () => {
    it('заблокирована без суммы', async () => {
      await renderAndOpen();
      expect(saveBtn().element.disabled).toBe(true);
    });

    it('заблокирована на нуле', async () => {
      await renderAndOpen();
      await press('0');
      expect(saveBtn().element.disabled).toBe(true);
    });

    it('заблокирована, пока сумма не изменилась', async () => {
      await renderAndOpen({ currentAmount: 750_000 });
      expect(saveBtn().element.disabled).toBe(true);

      await press('backspace', '0');
      expect(saveBtn().element.disabled).toBe(true);

      await press('backspace', '8');
      expect(saveBtn().element.disabled).toBe(false);
    });

    it('заблокирована во время сохранения', async () => {
      await renderAndOpen({ currentAmount: 500_000, isSaving: true });
      await press('6');
      expect(saveBtn().element.disabled).toBe(true);
    });
  });

  describe('подсказка «как в прошлом месяце»', () => {
    it('показывает расход прошлого месяца и подставляет его по тапу', async () => {
      await renderAndOpen({ suggestedAmount: 4_623_456.7 });
      const chip = wrapper!.get('[data-testid="budget-suggestion"]');
      expect(chip.text().replace(/\s+/g, ' ')).toBe('Как в прошлом месяце — 4,62 млн сўм');

      await chip.trigger('click');
      expect(display()).toBe('4 623 457');
      expect(chip.attributes('aria-pressed')).toBe('true');
      expect(saveBtn().element.disabled).toBe(false);
    });

    it('без расхода прошлого месяца не показывается', async () => {
      await renderAndOpen();
      expect(wrapper!.find('[data-testid="budget-suggestion"]').exists()).toBe(false);
    });
  });

  describe('сумма только на этот месяц', () => {
    it('бюджет по умолчанию — без пометки и без возврата', async () => {
      await renderAndOpen({ currentAmount: 500_000 });
      expect(wrapper!.find('[data-testid="budget-override-note"]').exists()).toBe(false);
      expect(wrapper!.find('[data-testid="reset-btn"]').exists()).toBe(false);
    });

    it('переопределение помечено, возврат к сумме по умолчанию отдаёт reset', async () => {
      await renderAndOpen({ currentAmount: 500_000, isOverride: true });
      expect(wrapper!.get('[data-testid="budget-override-note"]').text()).toContain(
        'только на текущий месяц',
      );

      await wrapper!.get('[data-testid="reset-btn"]').trigger('click');
      expect(wrapper!.emitted('reset')).toHaveLength(1);
    });

    it('возврат заблокирован во время сохранения', async () => {
      await renderAndOpen({ currentAmount: 500_000, isOverride: true, isSaving: true });
      expect(wrapper!.get<HTMLButtonElement>('[data-testid="reset-btn"]').element.disabled).toBe(
        true,
      );
    });
  });

  it('при повторном открытии сумма снова берётся из бюджета', async () => {
    await renderAndOpen({ currentAmount: 500_000 });
    await press('9');

    await wrapper!.setProps({ modelValue: false });
    await wrapper!.setProps({ modelValue: true });
    await flushPromises();

    expect(display()).toBe('500 000');
  });
});
