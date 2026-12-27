import { describe, expect, it } from 'vitest';
import { mount } from '@vue/test-utils';
import ItemsPanel from './ItemsPanel.vue';

function render(coveredByGap: boolean) {
  const wrapper = mount(ItemsPanel, {
    props: {
      ocrTotalAmount: 300_490,
      totalMismatch: { diff: 3_500, itemsTotal: 296_990, coveredByGap },
      currency: 'UZS',
    },
  });
  return wrapper.text().replace(/\s+/g, ' ');
}

describe('ItemsPanel: позиции не сошлись с чеком', () => {
  it('суммы в тексте дают названную разницу', () => {
    const text = render(false);
    expect(text).toContain(
      'Позиции дают 296 990 UZS, а в чеке итог 300 490 UZS. Разница 3 500 UZS.',
    );
    expect(text).toContain('Добавить разницу строкой');
  });

  it('разницу уже закрыл сбор — второй раз добавить её не предлагает', () => {
    const text = render(true);
    expect(text).toContain('Разница 3 500 UZS уже в строке «Сбор по операции».');
    expect(text).not.toContain('Добавить разницу строкой');
  });
});
