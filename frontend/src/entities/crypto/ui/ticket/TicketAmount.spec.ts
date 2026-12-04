import { afterEach, describe, expect, it, vi } from 'vitest';
import { mount } from '@vue/test-utils';
import TicketAmount from './TicketAmount.vue';

const BTC = 'CG:BITCOIN';

function mountAmount(props: Record<string, unknown> = {}, slots: Record<string, string> = {}) {
  return mount(TicketAmount, {
    props: { amount: 0, currency: 'UZS', label: 'Списано', ...props },
    slots,
  });
}

type Wrapper = ReturnType<typeof mountAmount>;

const input = (w: Wrapper) => w.find<HTMLInputElement>('[data-testid="ticket-amount-input"]');
const value = (w: Wrapper) => w.find('[data-testid="ticket-amount-value"]');
const lastEmitted = (w: Wrapper) => w.emitted('update:amount')?.at(-1)?.[0];

/** jsdom не знает `InputEvent.inputType` — дописываем его событию сами. */
async function paste(w: Wrapper, text: string) {
  const el = input(w).element;
  el.value = text;
  const event = new Event('input', { bubbles: true });
  Object.defineProperty(event, 'inputType', { value: 'insertFromPaste' });
  el.dispatchEvent(event);
  await w.vm.$nextTick();
}

describe('TicketAmount — ввод', () => {
  it('при наборе первая запятая — дробный разделитель', async () => {
    const wrapper = mountAmount();
    await input(wrapper).setValue('1,5');
    expect(lastEmitted(wrapper)).toBe(1.5);
  });

  it('при наборе «1.200» — это дробь, а не тысяча двести', async () => {
    const wrapper = mountAmount();
    await input(wrapper).setValue('1.200');
    expect(lastEmitted(wrapper)).toBe(1.2);
  });

  it('сумма из уведомления вставляется как есть', async () => {
    const wrapper = mountAmount();
    await paste(wrapper, '1.200.000,00');
    expect(lastEmitted(wrapper)).toBe(1_200_000);
    expect(value(wrapper).text()).toBe('1 200 000');
  });

  it('вставка в поле криптовалюты сохраняет все 8 знаков', async () => {
    const wrapper = mountAmount({ currency: BTC, label: 'Количество' });
    await paste(wrapper, '0.17712345');
    expect(lastEmitted(wrapper)).toBe(0.17712345);
  });

  it('лишняя цифра не остаётся в скрытом поле', async () => {
    const wrapper = mountAmount();
    await input(wrapper).setValue('12345678901234');
    expect(lastEmitted(wrapper)).toBe(1_234_567_890_123);
    expect(input(wrapper).element.value).toBe('1234567890123');
  });

  it('пустое поле показывает плейсхолдер «0»', () => {
    const wrapper = mountAmount();
    expect(value(wrapper).text()).toBe('0');
  });

  it('подхватывает сумму, пришедшую снаружи', async () => {
    const wrapper = mountAmount();
    await wrapper.setProps({ amount: 250_000 });
    expect(value(wrapper).text()).toBe('250 000');
  });
});

describe('TicketAmount — только чтение', () => {
  it('показывает сумму без поля ввода', () => {
    const wrapper = mountAmount({ amount: 1_200_000, readonly: true });
    expect(input(wrapper).exists()).toBe(false);
    expect(value(wrapper).text()).toBe('1 200 000');
    expect(wrapper.text()).toContain('Списано');
  });
});

describe('TicketAmount — единица и слот', () => {
  it('рисует единицу и содержимое слота справа', () => {
    const wrapper = mountAmount(
      { unit: 'UZS' },
      { suffix: '<button data-testid="coin">BTC</button>' },
    );
    expect(wrapper.text()).toContain('UZS');
    expect(wrapper.find('[data-testid="coin"]').exists()).toBe(true);
  });
});

describe('TicketAmount — кегль по ширине', () => {
  afterEach(() => vi.restoreAllMocks());

  /** Ширина строки 200 px; текст на максимальном кегле — 15 px на символ, остальное нулевое. */
  function stubLayout() {
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(function (
      this: HTMLElement,
    ) {
      return this.dataset.testid === 'ticket-amount' ? 200 : 0;
    });
    vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockImplementation(function (
      this: HTMLElement,
    ) {
      return this.classList.contains('whitespace-pre') ? (this.textContent?.length ?? 0) * 15 : 0;
    });
  }

  const fontSize = (w: Wrapper) => (value(w).element as HTMLElement).style.fontSize;

  it('короткое число — максимальный кегль', () => {
    stubLayout();
    const wrapper = mountAmount({ amount: 1000 });
    expect(fontSize(wrapper)).toBe('30px');
  });

  it('длинное число мельчает, чтобы влезть целиком', async () => {
    stubLayout();
    const wrapper = mountAmount({ amount: 1000 });
    await wrapper.setProps({ amount: 1_200_000_000 });
    // «1 200 000 000» — 13 символов, 195 px на 30 px; места 200 − 2 запаса − каретка 0.
    expect(fontSize(wrapper)).toBe('30px');
    await wrapper.setProps({ amount: 1_200_000_000_000 });
    // 17 символов: 255 px → 30 × 198 / 255 = 23,3 → 23 px.
    expect(fontSize(wrapper)).toBe('23px');
  });
});
