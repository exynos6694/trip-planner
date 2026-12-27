import { describe, expect, it } from 'vitest';
import { produce } from 'immer';
import type { Expense, Trip } from '../types';
import { merge3 } from './merge';
import { createTrip } from './trip';
import { markPaid, settle, settleText, unmarkPaid } from './settle';

const trip = (): Trip => {
  const t = createTrip({
    title: '오사카',
    destination: { name: '오사카', lat: 34.69, lng: 135.5 },
    startDate: '2027-01-28',
    endDate: '2027-01-31',
    travelers: ['민수', '지영', '철수'],
    localCurrency: 'JPY',
    homeCurrency: 'KRW',
    defaultMode: 'WALK',
  });
  t.rate = 9;
  return t;
};
let n = 0;
const exp = (t: Trip, amount: number, paidBy: string, split = t.travelers): Expense => ({
  id: `e${++n}`,
  title: '밥',
  amount,
  currency: 'KRW',
  category: 'food',
  paidBy,
  split: [...split],
  date: t.startDate,
  createdAt: 0,
});

describe('정산', () => {
  it('보낼 돈을 계산한다', () => {
    const t = trip();
    t.expenses.push(exp(t, 30000, '민수'));
    const s = settle(t);
    expect(s.transfers).toEqual([
      { from: '지영', to: '민수', amount: 10000 },
      { from: '철수', to: '민수', amount: 10000 },
    ]);
    expect(s.people.find((p) => p.name === '민수')).toEqual({ name: '민수', paid: 30000, share: 10000 });
  });

  it('송금 완료로 적으면 보낼 돈에서 빠지고, 취소하면 돌아온다', () => {
    const t = trip();
    t.expenses.push(exp(t, 30000, '민수'));
    markPaid(t, settle(t).transfers[0], { id: 's1', by: '지영', at: 1 });
    let s = settle(t);
    expect(s.transfers).toEqual([{ from: '철수', to: '민수', amount: 10000 }]);
    expect(s.done).toEqual([{ id: 's1', from: '지영', to: '민수', amount: 10000, at: 1, by: '지영' }]);
    expect(s.bal).toEqual({ 민수: 10000, 지영: 0, 철수: -10000 });
    unmarkPaid(t, 's1');
    s = settle(t);
    expect(s.transfers).toHaveLength(2);
    expect(s.done).toHaveLength(0);
  });

  it('송금 뒤에 지출이 생기면 차액만 다시 나온다', () => {
    const t = trip();
    t.expenses.push(exp(t, 30000, '민수'));
    for (const tr of settle(t).transfers) markPaid(t, tr, { id: `s-${tr.from}` });
    expect(settle(t).transfers).toEqual([]);
    t.expenses.push(exp(t, 6000, '지영', ['지영', '철수']));
    expect(settle(t).transfers).toEqual([{ from: '철수', to: '지영', amount: 3000 }]);
  });

  it('나눗셈 끝수는 송금을 마치면 남지 않는다', () => {
    const t = trip();
    t.expenses.push(exp(t, 10000, '민수'));
    for (const tr of settle(t).transfers) markPaid(t, tr, { id: `s-${tr.from}` });
    const s = settle(t);
    expect(s.transfers).toEqual([]);
    expect(Object.values(s.bal)).toEqual([0, 0, 0]);
  });

  it('두 사람이 동시에 송금 완료를 눌러도 둘 다 남는다', () => {
    const base = trip();
    base.expenses.push(exp(base, 30000, '민수'));
    const [a, b] = settle(base).transfers;
    const mine = produce(base, (t) => markPaid(t, a, { id: 'sa' }));
    const theirs = produce(base, (t) => markPaid(t, b, { id: 'sb' }));
    const m = merge3(base, mine, theirs);
    expect(settle(m).done.map((s) => s.id).sort()).toEqual(['sa', 'sb']);
    expect(settle(m).transfers).toEqual([]);
  });

  it('모양이 깨진 송금 기록은 무시한다', () => {
    const t = { ...trip(), settlements: [null, { id: 'x' }, { id: 'y', from: '없는 사람', to: '민수', amount: 500, at: 0 }] } as unknown as Trip;
    t.expenses.push(exp(t, 30000, '민수'));
    expect(settle(t).transfers).toHaveLength(2);
  });

  it('정산 문구를 만든다', () => {
    const t = trip();
    t.expenses.push(exp(t, 30000, '민수'));
    markPaid(t, settle(t).transfers[0], { id: 's1' });
    expect(settleText(t)).toBe(
      ['[오사카 정산]', '2027.1.28 – 1.31 · 3명', '총 지출 ₩30,000', '', '사람별 (결제한 돈 / 내 몫)', '· 민수: ₩30,000 / ₩10,000', '· 지영: ₩0 / ₩10,000', '· 철수: ₩0 / ₩10,000', '', '보낼 돈', '· 철수 → 민수 ₩10,000', '', '송금 완료', '· 지영 → 민수 ₩10,000'].join('\n'),
    );
  });
});
