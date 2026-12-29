import { describe, expect, it } from 'vitest';
import { mount } from '@vue/test-utils';
import MismatchNotice from './MismatchNotice.vue';

function render(mismatch: { diff: number; itemsTotal: number; coveredByGap: boolean }) {
  const wrapper = mount(MismatchNotice, {
    props: { ocrTotalAmount: 300_490, mismatch, currency: 'UZS' },
    global: { stubs: { UIcon: true } },
  });
  return wrapper.text().replace(/\s+/g, ' ');
}

describe('MismatchNotice', () => {
  it('суммы в тексте дают названную разницу', () => {
    const text = render({ diff: 3_500, itemsTotal: 296_990, coveredByGap: false });
    expect(text).toContain('По позициям 296 990, в чеке 300 490. Не хватает 3 500.');
    expect(text).toContain('Добавить строкой');
  });

  it('разницу уже закрыл сбор — второй раз добавить её не предлагает', () => {
    const text = render({ diff: 3_500, itemsTotal: 296_990, coveredByGap: true });
    expect(text).toContain('Разницу 3 500 записали в сбор.');
    expect(text).not.toContain('Добавить строкой');
  });

  it('лишнее строкой не добавить', () => {
    const text = render({ diff: -3_500, itemsTotal: 303_990, coveredByGap: false });
    expect(text).toContain('Лишние 3 500.');
    expect(text).not.toContain('Добавить строкой');
  });
});
