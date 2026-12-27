import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  amountLabel,
  cleanMerchantName,
  importMomentLabel,
  importTimeLabel,
  importTitle,
} from './importLabels';

describe('cleanMerchantName', () => {
  it('обрезает город после >', () => {
    expect(cleanMerchantName('ZOOMRAD P2P UZ2HU>TO')).toBe('ZOOMRAD P2P UZ2HU');
    expect(cleanMerchantName('YANDEX EATS>Toshkent')).toBe('YANDEX EATS');
  });

  it('схлопывает лишние пробелы и триммит', () => {
    expect(cleanMerchantName('  IP  OOO   JETI ASPAN  >TA')).toBe('IP OOO JETI ASPAN');
  });

  it('без разделителя возвращает строку как есть (триммленную)', () => {
    expect(cleanMerchantName(' Кафе Плов ')).toBe('Кафе Плов');
  });

  it('null/undefined/пусто → пустая строка', () => {
    expect(cleanMerchantName(null)).toBe('');
    expect(cleanMerchantName(undefined)).toBe('');
    expect(cleanMerchantName('')).toBe('');
  });
});

describe('importTitle', () => {
  it('без мерчанта называет направление', () => {
    const item = { type: 'expense', is_cash_withdrawal: false } as const;
    expect(importTitle({ ...item, merchant: 'KORZINKA>TOS' })).toBe('KORZINKA');
    expect(importTitle({ ...item, merchant: null })).toBe('Списание');
    expect(importTitle({ ...item, merchant: ' >TOS', type: 'income' })).toBe('Пополнение');
    expect(importTitle({ ...item, merchant: 'ATB OLMAZ', is_cash_withdrawal: true })).toBe(
      'Снятие наличных',
    );
  });
});

describe('importTimeLabel', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 8, 27, 12, 0, 0)); // 27 сентября 2026, полдень
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  const at = (...date: [number, number, number, number, number]) => ({
    occurred_at: new Date(...date).toISOString(),
    created_at: new Date(2026, 8, 27, 11, 0).toISOString(),
  });

  it('сегодня — только время, раньше — с днём', () => {
    expect(importTimeLabel(at(2026, 8, 27, 9, 5))).toBe('09:05');
    expect(importTimeLabel(at(2026, 8, 26, 23, 59))).toBe('вчера, 23:59');
    expect(importTimeLabel(at(2026, 8, 25, 8, 0))).toBe('25 сент., 08:00');
  });

  it('на полном экране день назван всегда, и считается он по календарю', () => {
    const label = (...date: Parameters<typeof at>) => importMomentLabel(at(...date).occurred_at);
    expect(label(2026, 8, 27, 9, 5)).toBe('Сегодня, 09:05');
    expect(label(2026, 8, 26, 23, 59)).toBe('Вчера, 23:59');
    expect(label(2026, 8, 25, 8, 0)).toBe('25 сент., 08:00');
  });

  it('без даты операции берёт время получения', () => {
    expect(importTimeLabel({ ...at(2026, 8, 1, 0, 0), occurred_at: null })).toBe('11:00');
  });
});

describe('amountLabel', () => {
  const plain = (text: string) => text.replace(/\s/g, ' ');

  it('код показывает только у чужой валюты', () => {
    expect(plain(amountLabel(-84500, 'UZS', 'UZS'))).toBe('-84 500');
    expect(plain(amountLabel(-12, 'USD', 'UZS'))).toBe('-$12.00');
    expect(plain(amountLabel(5000, 'UZS', 'UZS', { showSign: true }))).toBe('+5 000');
  });
});
