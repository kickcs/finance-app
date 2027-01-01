import { cardSeries, findDivergence, isHidden, type CardNotification } from './divergence';

const SINCE = new Date('2026-12-01T00:00:00Z');
const at = (time: string) => new Date(`2026-12-10T${time}:00Z`);

const notification = (
  time: string,
  balanceAfter: number | null,
  fields: Partial<CardNotification> = {},
): CardNotification => ({
  cardMask: '*0001',
  type: 'expense',
  amount: 10,
  currency: 'UZS',
  merchant: `SHOP ${time}`,
  balanceAfter,
  status: 'confirmed',
  occurredAt: at(time),
  ...fields,
});

/** Остаток приложения: `steps` — с какого времени какой. */
const app = (steps: Record<string, number>) => {
  const balances = Object.entries(steps).map(([time, balance]) => ({ at: at(time), balance }));
  return {
    at: (moment: Date) => balances.filter((step) => step.at <= moment).at(-1)!.balance,
    after: (moment: Date) =>
      balances
        .map((step, i) => ({ at: step.at, delta: step.balance - (balances[i - 1]?.balance ?? 0) }))
        .filter((step) => step.at > moment),
  };
};

const check = (notifications: CardNotification[], balance: ReturnType<typeof app>) => {
  const series = cardSeries(notifications, SINCE);
  return series && findDivergence(series, balance);
};

describe('findDivergence', () => {
  it('остатки сходятся — расхождения нет', () => {
    expect(
      check(
        [notification('10:00', 100), notification('11:00', 90), notification('12:00', 80)],
        app({ '10:00': 100, '11:00': 90, '12:00': 80 }),
      ),
    ).toBeNull();
  });

  it('два уведомления подряд не сошлись — ещё молчит, третье — расхождение', () => {
    const balance = app({ '10:00': 100, '11:00': 90, '12:00': 80, '13:00': 70 });
    const two = [notification('10:00', 100), notification('11:00', 60), notification('12:00', 50)];
    expect(check(two, balance)).toBeNull();
    expect(check([...two, notification('13:00', 40)], balance)).toEqual({
      cardMask: '*0001',
      currency: 'UZS',
      bankBalance: 40,
      appBalance: 70,
      difference: -30,
      pendingCount: 0,
      checkedAt: at('13:00'),
      lastMatchedAt: at('10:00'),
      divergedAt: at('11:00'),
      divergedMerchant: 'SHOP 11:00',
    });
  });

  it('последнее сошлось — прежнее расхождение не показывается', () => {
    expect(
      check(
        [
          notification('10:00', 1),
          notification('11:00', 2),
          notification('12:00', 3),
          notification('13:00', 70),
        ],
        app({ '10:00': 100, '13:00': 70 }),
      ),
    ).toBeNull();
  });

  it('ни разу не сошлось — последнего совпадения нет', () => {
    expect(
      check(
        [notification('10:00', 1), notification('11:00', 1), notification('12:00', 1)],
        app({ '10:00': 5 }),
      ),
    ).toMatchObject({ difference: -4, lastMatchedAt: null, divergedAt: at('10:00') });
  });

  it('неподтверждённые импорты учтены и тревоги не поднимают', () => {
    const notifications = [
      notification('10:00', 90, { status: 'pending' }),
      notification('11:00', 80, { status: 'pending' }),
      notification('12:00', 130, { status: 'pending', type: 'income', amount: 50 }),
    ];
    expect(check(notifications, app({ '10:00': 100 }))).toBeNull();
    expect(check(notifications, app({ '10:00': 101 }))).toMatchObject({
      difference: -1,
      appBalance: 131,
      pendingCount: 3,
    });
  });

  it('неподтверждённый импорт без остатка и старше срока сверки тоже учтён', () => {
    expect(
      check(
        [
          notification('10:00', null, {
            status: 'pending',
            type: 'income',
            amount: 500,
            occurredAt: new Date('2026-11-01T10:00:00Z'),
          }),
          notification('10:00', 600),
          notification('11:00', 600),
          notification('12:00', 600),
        ],
        app({ '10:00': 100 }),
      ),
    ).toBeNull();
  });

  it('в одной минуте достаточно одного совпавшего, в каком порядке они бы ни пришли', () => {
    const minute = [
      notification('12:00', 70),
      notification('12:00', 90),
      notification('12:00', 80),
    ];
    expect(check(minute, app({ '12:00': 70 }))).toBeNull();
  });

  it('в разошедшейся минуте разница — та же, что и до неё', () => {
    expect(
      check(
        [notification('11:00', 70), notification('12:00', 60), notification('12:00', 50)],
        app({ '11:00': 100, '12:00': 80 }),
      ),
    ).toMatchObject({ difference: -30, bankBalance: 50 });
  });

  describe('недостающее записано датой позже уведомлений', () => {
    const notifications = ['10:00', '11:00', '12:00'].map((time) => notification(time, 70));

    it('расхождения нет, даже если до или после прошли другие операции', () => {
      expect(check(notifications, app({ '10:00': 100, '13:00': 70 }))).toBeNull();
      expect(check(notifications, app({ '10:00': 100, '13:00': 70, '14:00': 120 }))).toBeNull();
      expect(check(notifications, app({ '10:00': 100, '13:00': 150, '14:00': 120 }))).toBeNull();
    });

    it('можно и несколькими операциями подряд', () => {
      expect(
        check(notifications, app({ '10:00': 100, '13:00': 90, '14:00': 70, '15:00': 65 })),
      ).toBeNull();
    });

    it('или импортом без остатка, который ещё не подтверждён', () => {
      const late = notification('13:00', null, { status: 'pending', amount: 30 });
      expect(check([...notifications, late], app({ '10:00': 100 }))).toBeNull();
    });

    it('другая сумма расхождения не закрывает', () => {
      expect(check(notifications, app({ '10:00': 100, '13:00': 80 }))).toMatchObject({
        difference: -30,
      });
    });
  });

  it('тийины расхождением не считает: в приложении их не видно', () => {
    const notifications = ['10:00', '11:00', '12:00'].map((time) => notification(time, 100.99));
    expect(check(notifications, app({ '10:00': 100 }))).toBeNull();
    expect(check(notifications, app({ '10:00': 99.99 }))).toMatchObject({ difference: 1 });
  });

  it('в другой валюте видна и сотая', () => {
    const notifications = ['10:00', '11:00', '12:00'].map((time) =>
      notification(time, 0.3, { currency: 'USD' }),
    );
    expect(check(notifications, app({ '10:00': 0.1 + 0.2 }))).toBeNull();
    expect(check(notifications, app({ '10:00': 0.29 }))).toMatchObject({ difference: 0.01 });
  });
});

describe('cardSeries', () => {
  const three = ['10:00', '11:00', '12:00'].map((time) => notification(time, 1));

  it('уведомлений за срок сверки меньше трёх — сверять нечего', () => {
    expect(cardSeries(three, SINCE)).not.toBeNull();
    expect(cardSeries(three.slice(1), SINCE)).toBeNull();
    expect(cardSeries(three, at('10:30'))).toBeNull();
  });

  it('две действующие карты или две валюты на счёте несравнимы', () => {
    expect(
      cardSeries([...three, notification('09:00', 1, { cardMask: '*0002' })], SINCE),
    ).toBeNull();
    expect(cardSeries([...three, notification('09:00', 1, { currency: 'USD' })], SINCE)).toBeNull();
  });

  it('старая карта, по которой уведомлений больше нет, не мешает новой', () => {
    const old = notification('09:00', 1, {
      cardMask: '*0002',
      occurredAt: new Date('2026-10-01T00:00:00Z'),
    });
    expect(cardSeries([...three, old], SINCE)).toMatchObject({ cardMask: '*0001' });
  });
});

describe('isHidden', () => {
  const divergence = check(
    [
      notification('10:00', 100),
      notification('11:00', 50),
      notification('12:00', 50),
      notification('13:00', 50),
    ],
    app({ '10:00': 100, '11:00': 80 }),
  )!;

  it('скрыто, пока разница та же', () => {
    expect(isHidden(divergence, null)).toBe(false);
    expect(isHidden(divergence, { difference: -30, at: at('13:30') })).toBe(true);
    expect(isHidden(divergence, { difference: -30.4, at: at('13:30') })).toBe(true);
    expect(isHidden(divergence, { difference: -20, at: at('13:30') })).toBe(false);
  });

  it('остатки сходились после скрытия — это уже новое расхождение', () => {
    expect(isHidden(divergence, { difference: -30, at: at('09:00') })).toBe(false);
  });
});
