import {
  RecurringSubscription,
  type SubscriptionFrequency,
} from './recurring-subscription.aggregate';
import { formatDateUTC, utcDay } from '../../../../../shared/utils/date';

function subscription(
  billingDate: string,
  frequency: SubscriptionFrequency = 'monthly',
  frequencyDays: number | null = null,
  autoCharge = true,
): RecurringSubscription {
  return RecurringSubscription.reconstitute({
    id: 'sub-1',
    userId: 'user-1',
    name: 'Netflix',
    description: null,
    amount: 10,
    currency: 'USD',
    accountId: 'acc-1',
    icon: 'tv',
    color: '#000',
    frequency,
    frequencyDays,
    billingDate: utcDay(billingDate),
    notifyDaysBefore: [2],
    categoryId: 'cat-1',
    autoCharge,
    status: 'active',
    createdAt: utcDay('2026-01-01'),
    updatedAt: utcDay('2026-01-01'),
  });
}

describe('RecurringSubscription: расписание', () => {
  // якорь, частота, дней, сегодня → ближайший срок, несписанный срок
  it.each<[string, SubscriptionFrequency, number | null, string, string, string | null]>([
    ['2026-05-08', 'monthly', null, '2026-05-07', '2026-05-08', null],
    ['2026-05-08', 'monthly', null, '2026-05-08', '2026-05-08', '2026-05-08'],
    ['2026-05-08', 'monthly', null, '2026-05-09', '2026-06-08', '2026-05-08'],
    ['2026-05-08', 'monthly', null, '2026-08-20', '2026-09-08', '2026-08-08'],
    ['2026-01-31', 'monthly', null, '2026-02-10', '2026-02-28', '2026-01-31'],
    ['2026-12-28', 'weekly', null, '2027-01-12', '2027-01-18', '2027-01-11'],
    ['2026-01-15', 'quarterly', null, '2026-08-01', '2026-10-15', '2026-07-15'],
    ['2024-02-29', 'yearly', null, '2026-03-01', '2027-02-28', '2026-02-28'],
    ['2026-05-01', 'custom', 10, '2026-05-25', '2026-05-31', '2026-05-21'],
  ])('якорь %s, %s/%s, сегодня %s → ближайший %s, несписанный %s', (...row) => {
    const [anchor, frequency, days, today, next, outstanding] = row;
    const sub = subscription(anchor, frequency, days);

    expect(formatDateUTC(sub.nextDue(utcDay(today)))).toBe(next);
    const due = sub.outstandingDue(utcDay(today));
    expect(due && formatDateUTC(due)).toBe(outstanding);
    expect(formatDateUTC(sub.billingDate)).toBe(anchor);
  });

  it('списанный срок закрывает и более ранние: следующий впереди', () => {
    const sub = subscription('2026-05-08');
    const today = utcDay('2026-08-20');

    sub.settleDue(sub.outstandingDue(today)!);

    expect(formatDateUTC(sub.billingDate)).toBe('2026-09-08');
    expect(sub.outstandingDue(today)).toBeNull();
  });

  it('срок виден и дальше, чем на период вперёд: напомнить за 10 дней о еженедельной', () => {
    const sub = subscription('2026-05-04', 'weekly');

    expect(sub.isDueOn(utcDay('2026-05-18'))).toBe(true);
    expect(sub.isDueOn(utcDay('2026-05-19'))).toBe(false);
  });

  describe('сроки до включения автосписания', () => {
    beforeEach(() => {
      jest.useFakeTimers().setSystemTime(new Date('2026-08-20T12:00:00Z'));
    });
    afterEach(() => jest.useRealTimers());

    it('включение, сдвиг даты в прошлое и возобновление переносят на ближайший срок', () => {
      const enabled = subscription('2026-05-08', 'monthly', null, false);
      enabled.update({ autoCharge: true });
      const moved = subscription('2026-09-08');
      moved.update({ billingDate: utcDay('2026-08-15') });
      const resumed = subscription('2026-05-08');
      resumed.resume();

      expect(formatDateUTC(enabled.billingDate)).toBe('2026-09-08');
      expect(formatDateUTC(moved.billingDate)).toBe('2026-09-15');
      expect(formatDateUTC(resumed.billingDate)).toBe('2026-09-08');
    });

    it('правка суммы пропущенный срок не прощает, а без автосписания дата не меняется', () => {
      const missed = subscription('2026-08-08');
      missed.update({ amount: 12, autoCharge: true, billingDate: utcDay('2026-08-08') });
      const manual = subscription('2026-08-08', 'monthly', null, false);
      manual.update({ billingDate: utcDay('2026-08-01') });

      expect(formatDateUTC(missed.billingDate)).toBe('2026-08-08');
      expect(formatDateUTC(manual.billingDate)).toBe('2026-08-01');
    });
  });
});
