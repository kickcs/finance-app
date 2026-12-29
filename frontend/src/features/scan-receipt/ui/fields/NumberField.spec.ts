import { describe, expect, it } from 'vitest';
import { mount } from '@vue/test-utils';
import NumberField from './NumberField.vue';

function render(props: { modelValue: number; max?: number; maxDecimals?: number }) {
  const wrapper = mount(NumberField, {
    props: {
      ...props,
      'onUpdate:modelValue': (modelValue: number) => wrapper.setProps({ modelValue }),
    },
  });
  const input = wrapper.get('input');
  return { wrapper, input, text: () => input.element.value.replace(/\s/g, ' ') };
}

describe('NumberField', () => {
  it('разделяет разряды и отдаёт число', async () => {
    const { wrapper, input, text } = render({ modelValue: 0 });
    expect(text()).toBe('');
    await input.setValue('120000');
    expect(text()).toBe('120 000');
    expect(wrapper.emitted('update:modelValue')?.at(-1)).toEqual([120000]);
  });

  it('незаконченная дробь не пропадает', async () => {
    const { input, text } = render({ modelValue: 0, maxDecimals: 3 });
    await input.setValue('0,');
    expect(text()).toBe('0,');
    await input.setValue('0,5');
    expect(text()).toBe('0,5');
  });

  it('больше предела не вписать, даже когда значение уже на нём', async () => {
    const { wrapper, input, text } = render({ modelValue: 100, max: 100 });
    await input.setValue('1000');
    expect(text()).toBe('100');
    expect(wrapper.emitted('update:modelValue')?.at(-1)).toEqual([100]);
  });

  it('показывает значение, которое поменяли снаружи', async () => {
    const { wrapper, text } = render({ modelValue: 1 });
    await wrapper.setProps({ modelValue: 2.5 });
    expect(text()).toBe('2,5');
  });
});
