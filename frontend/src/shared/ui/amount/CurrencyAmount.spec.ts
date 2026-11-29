import { describe, it, expect } from 'vitest';
import { mount } from '@vue/test-utils';
import { registerCurrencySymbols } from '@/shared/lib/format/currency';
import CurrencyAmount from './CurrencyAmount.vue';

describe('CurrencyAmount', () => {
  it('криптовалюта: 8 знаков, хвостовые нули приглушены, тикер вместо ключа', () => {
    registerCurrencySymbols([['CG:BITCOIN', 'BTC']]);
    const wrapper = mount(CurrencyAmount, { props: { amount: 0.5, currency: 'CG:BITCOIN' } });

    expect(wrapper.text().replace(/\s/g, ' ')).toBe('0,50000000 BTC');
    expect(wrapper.find('[data-testid="trailing-zeros"]').text()).toBe('0000000');
  });

  it('без тикера, когда он уже стоит рядом', () => {
    registerCurrencySymbols([['CG:BITCOIN', 'BTC']]);
    const wrapper = mount(CurrencyAmount, {
      props: { amount: 0.5, currency: 'CG:BITCOIN', hideSymbol: true },
    });

    expect(wrapper.text()).toBe('0,50000000');
  });

  it('фиат — обычная сумма без приглушённой части', () => {
    const wrapper = mount(CurrencyAmount, { props: { amount: 1234.5, currency: 'USD' } });

    expect(wrapper.text()).toBe('$1,234.50');
    expect(wrapper.find('[data-testid="trailing-zeros"]').exists()).toBe(false);
  });
});
