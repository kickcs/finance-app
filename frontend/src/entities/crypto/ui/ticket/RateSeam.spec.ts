import { afterEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount } from '@vue/test-utils';
import type { RateDeviation } from '../../model/amounts';
import RateSeam from './RateSeam.vue';

const MAIN = '1 USDT = 12 048 UZS';
const neutral: RateDeviation = { text: '+0,5% к рынку', short: '+0,5%', tone: 'neutral' };
const warning: RateDeviation = {
  text: 'в 10 раз дороже рынка',
  short: 'в 10 раз дороже',
  tone: 'warning',
};

function mountSeam(props: Record<string, unknown>) {
  return mount(RateSeam, { props: { main: MAIN, deviation: null, state: 'rate', ...props } });
}

type Wrapper = ReturnType<typeof mountSeam>;

const root = (w: Wrapper) => w.find('[data-testid="rate-seam"]');
const main = (w: Wrapper) => w.find('[data-testid="rate-seam-main"]');
const deviation = (w: Wrapper) => w.find('[data-testid="rate-seam-deviation"]');

describe('RateSeam — состояния', () => {
  it('курс без рыночной цены — одна пилюля', () => {
    const wrapper = mountSeam({});
    expect(root(wrapper).attributes('role')).toBe('status');
    expect(main(wrapper).text()).toBe(MAIN);
    expect(deviation(wrapper).exists()).toBe(false);
  });

  it('курс с отклонением — плашка рядом с курсом', () => {
    const wrapper = mountSeam({ deviation: neutral });
    expect(main(wrapper).text()).toBe(MAIN);
    expect(deviation(wrapper).text()).toBe('+0,5% к рынку');
    expect(deviation(wrapper).attributes('data-tone')).toBe('neutral');
  });

  it('предупреждение — плашка в тоне warning', () => {
    const wrapper = mountSeam({ deviation: warning });
    expect(deviation(wrapper).attributes('data-tone')).toBe('warning');
    expect(deviation(wrapper).classes()).toContain('text-warning');
  });

  it('подсказка — серым и без плашки, даже если отклонение передали', () => {
    const wrapper = mountSeam({
      state: 'idle',
      main: 'Впишите, сколько ушло и пришло',
      deviation: neutral,
    });
    expect(main(wrapper).text()).toBe('Впишите, сколько ушло и пришло');
    expect(main(wrapper).classes()).toContain('text-text-tertiary-light');
    expect(deviation(wrapper).exists()).toBe(false);
  });

  it('ошибка — красным', () => {
    const wrapper = mountSeam({ state: 'error', main: 'Больше 1 трлн не записать' });
    expect(root(wrapper).attributes('data-state')).toBe('error');
    expect(main(wrapper).classes()).toContain('text-danger');
  });
});

describe('RateSeam — укорачивание', () => {
  afterEach(() => vi.restoreAllMocks());

  /** Ширина разреза задана, ширина пилюли — 6 px на символ: полный текст влезает не всегда. */
  function stubLayout(seamWidth: number) {
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(function (
      this: HTMLElement,
    ) {
      return this.dataset.testid === 'rate-seam' ? seamWidth : 0;
    });
    vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockImplementation(function (
      this: HTMLElement,
    ) {
      return (this.textContent?.trim().length ?? 0) * 6;
    });
  }

  /** Замер идёт после монтирования — его итог виден со следующего рендера. */
  async function mountMeasured(props: Record<string, unknown>) {
    const wrapper = mountSeam(props);
    await flushPromises();
    return wrapper;
  }

  // Курс 19 символов = 114 px; полная плашка 13 = 78 px, короткая 5 = 30 px; зазор 4 px.
  it('места хватает — всё полностью', async () => {
    stubLayout(196);
    const wrapper = await mountMeasured({ deviation: neutral });
    expect(deviation(wrapper).text()).toBe('+0,5% к рынку');
  });

  it('не хватает — короткая плашка', async () => {
    stubLayout(195);
    const wrapper = await mountMeasured({ deviation: neutral });
    expect(main(wrapper).exists()).toBe(true);
    expect(deviation(wrapper).text()).toBe('+0,5%');
  });

  it('не влезает и короткая: обычная плашка уходит, курс остаётся', async () => {
    stubLayout(100);
    const wrapper = await mountMeasured({ deviation: neutral });
    expect(main(wrapper).text()).toBe(MAIN);
    expect(deviation(wrapper).exists()).toBe(false);
  });

  it('не влезает и короткая: предупреждение остаётся вместо курса, полным текстом', async () => {
    stubLayout(100);
    const wrapper = await mountMeasured({ deviation: warning });
    expect(main(wrapper).exists()).toBe(false);
    expect(deviation(wrapper).text()).toBe('в 10 раз дороже рынка');
  });
});
