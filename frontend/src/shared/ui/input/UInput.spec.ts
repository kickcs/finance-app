import { describe, expect, it } from 'vitest';
import { mount } from '@vue/test-utils';
import UInput from './UInput.vue';

function mountCurrency() {
  return mount(UInput, { props: { variant: 'currency', modelValue: '' } });
}

async function enter(wrapper: ReturnType<typeof mountCurrency>, text: string, inputType: string) {
  const input = wrapper.get('input').element as HTMLInputElement;
  input.value = text;
  input.dispatchEvent(new InputEvent('input', { inputType }));
  await wrapper.vm.$nextTick();
}

const lastValue = (wrapper: ReturnType<typeof mountCurrency>) =>
  wrapper.emitted('update:modelValue')?.at(-1)?.[0];

describe('UInput — сумма', () => {
  it('вставленную сумму из уведомления разбирает с разрядами', async () => {
    const wrapper = mountCurrency();
    await enter(wrapper, '1.200.000,00', 'insertFromPaste');
    expect(lastValue(wrapper)).toBe(1_200_000);

    await enter(wrapper, '1.200', 'insertFromPaste');
    expect(lastValue(wrapper)).toBe(1200);
  });

  it('при наборе первый разделитель — дробный', async () => {
    const wrapper = mountCurrency();
    await enter(wrapper, '1.200', 'insertText');
    expect(lastValue(wrapper)).toBe(1.2);
  });
});
