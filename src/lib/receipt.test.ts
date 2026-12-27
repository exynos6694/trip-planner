import { describe, expect, it } from 'vitest';
import { parseReceipt } from './receipt';
import type { Trip } from '../types';

const trip = { startDate: '2026-12-24', endDate: '2026-12-28', localCurrency: 'JPY', homeCurrency: 'KRW', destination: { name: '도쿄' } } as Trip;

describe('parseReceipt', () => {
  it('가게, 금액, 분류, 날짜를 지출 초안으로 옮긴다', () => {
    const d = parseReceipt({ ok: true, store: '이치란', storeLocal: '一蘭', total: 1980, currency: 'JPY', date: '2026-12-25', category: 'food', items: '라멘 2' }, trip);
    expect(d).toEqual({ title: '이치란 (一蘭)', amount: 1980, currency: 'JPY', category: 'food', date: '2026-12-25', memo: '라멘 2' });
  });
  it('쉼표와 기호가 섞인 금액도 읽는다', () => {
    expect(parseReceipt({ total: '¥12,340', store: '돈키호테' }, trip).amount).toBe(12340);
  });
  it('모르는 통화와 분류는 현지 통화와 기타로 둔다', () => {
    const d = parseReceipt({ total: 500, currency: 'USD', category: 'drinks' }, trip);
    expect(d.currency).toBe('JPY');
    expect(d.category).toBe('etc');
  });
  it('여행과 동떨어진 날짜는 버린다', () => {
    expect(parseReceipt({ total: 500, date: '2008-12-25' }, trip).date).toBeUndefined();
    expect(parseReceipt({ total: 500, date: '12/25' }, trip).date).toBeUndefined();
    expect(parseReceipt({ total: 500, date: '2026-12-01' }, trip).date).toBe('2026-12-01');
  });
  it('영수증이 아니거나 합계가 없으면 오류', () => {
    expect(() => parseReceipt({ ok: false, reason: '영수증이 아니에요' }, trip)).toThrow('영수증이 아니에요');
    expect(() => parseReceipt({ ok: true, total: null }, trip)).toThrow();
    expect(() => parseReceipt('엉뚱한 답', trip)).toThrow();
  });
});
