import { describe, it, expect } from 'vitest';
import { mount } from '@vue/test-utils';
import { formatCurrency, COMPACT_FORMAT } from '@/shared/lib/format/currency';
import AnalyticsSummaryCard from './AnalyticsSummaryCard.vue';

/** 13 декабря: прошло 13 дней из 31, в остатке 19 — сегодняшний тоже. */
function mountCard(props: Record<string, unknown> = {}) {
  return mount(AnalyticsSummaryCard, {
    props: {
      income: 5_000_000,
      expense: 300_000,
      availableBalance: 4_370_000,
      daysInPeriod: 13,
      daysRemaining: 19,
      elapsedShare: 13 / 31,
      currency: 'UZS',
      budgetAmount: 1_000_000,
      ...props,
    },
    global: { stubs: { UIcon: true } },
  });
}

const text = (w: ReturnType<typeof mountCard>, testid: string) =>
  w.get(`[data-testid="${testid}"]`).text().replace(/\s+/g, ' ');

const compact = (value: number) =>
  formatCurrency(value, 'UZS', COMPACT_FORMAT).replace(/\s+/g, ' ');

describe('AnalyticsSummaryCard — маркер плана на полосе бюджета', () => {
  it('стоит на доле всего периода, прошедшей к концу сегодняшнего дня', () => {
    const wrapper = mountCard();
    const left = wrapper.get<HTMLElement>('[data-testid="summary-plan-marker"]').element.style.left;
    expect(parseFloat(left)).toBeCloseTo((13 / 31) * 100, 2);
  });

  it('назван в строке под полосой, плавающей подписи «сегодня» нет', () => {
    const wrapper = mountCard();
    expect(text(wrapper, 'summary-plan-caption')).toBe('план на сегодня 42%');
    expect(wrapper.text().match(/сегодня/g)).toHaveLength(1);
  });

  it('на прошлом периоде маркера нет, вместо него — «период завершён»', () => {
    const wrapper = mountCard({ isPastPeriod: true, elapsedShare: 1 });
    expect(wrapper.find('[data-testid="summary-plan-marker"]').exists()).toBe(false);
    expect(wrapper.text()).toContain('период завершён');
  });

  it.each([
    [300_000, 'bg-success'],
    [400_000, 'bg-warning'],
    [500_000, 'bg-danger'],
  ])('расход %d при плане ≈419 тыс. красит полосу в %s', (expense, fill) => {
    const wrapper = mountCard({ expense });
    expect(wrapper.get('[role="progressbar"] > div').classes()).toContain(fill);
  });
});

describe('AnalyticsSummaryCard — «Можно потратить в день»', () => {
  it('с бюджетом делит его остаток, а не баланс счетов, на оставшиеся дни', () => {
    const wrapper = mountCard();
    expect(text(wrapper, 'summary-safe-daily')).toBe(
      `Можно потратить ${compact(700_000 / 19)}/день ещё 19 дн.`,
    );
  });

  it('при перерасходе говорит, на сколько бюджет превышен', () => {
    const wrapper = mountCard({ expense: 1_200_000 });
    const line = wrapper.get('[data-testid="summary-safe-daily"]');
    expect(line.text().replace(/\s+/g, ' ')).toBe(`Бюджет превышен на ${compact(200_000)}`);
    expect(line.classes()).toContain('text-danger');
  });

  it('потраченный ровно бюджет — «Бюджет исчерпан»', () => {
    const wrapper = mountCard({ expense: 1_000_000 });
    expect(text(wrapper, 'summary-safe-daily')).toBe('Бюджет исчерпан');
  });

  it('без бюджета по-прежнему делит доступный остаток', () => {
    const wrapper = mountCard({ budgetAmount: undefined });
    expect(text(wrapper, 'summary-safe-daily')).toBe(
      `Можно потратить ${compact(4_370_000 / 19)}/день`,
    );
    expect(wrapper.text()).toContain('осталось 19 дн.');
  });
});
