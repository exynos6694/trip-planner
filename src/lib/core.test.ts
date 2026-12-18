import { describe, expect, it } from 'vitest';
import { produce } from 'immer';
import type { Trip } from '../types';
import { merge3, undoMerge } from './merge';
import { createTrip, makePlace, planImport, repairTrip, tripOk } from './trip';
import { computeDay, isOpenAt } from './schedule';
import { applyRateToAll, expenseHome, setTripRate, stampRate } from './money';
import { isChecked, moveMyChecks, progressOf, setChecked } from './checklist';

const trip = (): Trip => {
  const t = createTrip({
    title: '오사카',
    destination: { name: '오사카', lat: 34.69, lng: 135.5 },
    startDate: '2027-01-28',
    endDate: '2027-01-31',
    travelers: ['민수', '지영'],
    localCurrency: 'JPY',
    homeCurrency: 'KRW',
    defaultMode: 'WALK',
  });
  t.rate = 9;
  t.days[0].places = [makePlace({ name: '오사카성', lat: 34.6873, lng: 135.5262 }, 60), makePlace({ name: '도톤보리', lat: 34.6687, lng: 135.5013 }, 90)];
  return t;
};
const names = (t: Trip, day = 0) => t.days[day].places.map((p) => p.name);

describe('merge3', () => {
  it('서로 다른 곳을 고치면 둘 다 남는다', () => {
    const base = trip();
    const mine = produce(base, (t) => void (t.days[0].places[0].memo = '오전에'));
    const theirs = produce(base, (t) => void t.days[0].places.push(makePlace({ name: '쿠로몬 시장', lat: 34.6655, lng: 135.5066 })));
    const m = merge3(base, mine, theirs);
    expect(m.days[0].places[0].memo).toBe('오전에');
    expect(names(m)).toEqual(['오사카성', '도톤보리', '쿠로몬 시장']);
  });

  it('같은 값을 둘 다 바꾸면 내 것을 쓴다', () => {
    const base = trip();
    const m = merge3(base, { ...base, title: '내 제목' }, { ...base, title: '친구 제목' });
    expect(m.title).toBe('내 제목');
  });

  it('한쪽이 지운 항목은 지워진다', () => {
    const base = trip();
    const mine = produce(base, (t) => void t.days[0].places.splice(0, 1));
    const theirs = produce(base, (t) => void (t.days[0].places[1].memo = '저녁'));
    const m = merge3(base, mine, theirs);
    expect(names(m)).toEqual(['도톤보리']);
    expect(m.days[0].places[0].memo).toBe('저녁');
  });

  it('둘이 각자 추가한 항목이 모두 남는다', () => {
    const base = trip();
    const add = (name: string) => produce(base, (t) => void t.wishlist.push(makePlace({ name, lat: 1, lng: 2 })));
    expect(merge3(base, add('A'), add('B')).wishlist.map((p) => p.name).sort()).toEqual(['A', 'B']);
  });

  it('각자 다른 사람 이름으로 한 준비물 체크가 모두 남는다', () => {
    const base = trip();
    const check = (who: string) => produce(base, (t) => setChecked(t.checklist[0], who, true));
    const m = merge3(base, check('민수'), check('지영'));
    expect(isChecked(m.checklist[0], '민수') && isChecked(m.checklist[0], '지영')).toBe(true);
  });
});

describe('실행취소 (undoMerge)', () => {
  it('내 변경만 되돌리고 그 뒤 친구가 추가한 장소는 남긴다', () => {
    const snapshot = trip();
    const after = produce(snapshot, (t) => void t.days[0].places.push(makePlace({ name: '내가 추가', lat: 1, lng: 2 })));
    const current = produce(after, (t) => {
      t.days[1].places.push(makePlace({ name: '친구가 추가', lat: 3, lng: 4 }));
      t.days[0].places[0].memo = '친구 메모';
    });
    const undone = undoMerge(snapshot, after, current);
    expect(names(undone)).toEqual(['오사카성', '도톤보리']);
    expect(names(undone, 1)).toEqual(['친구가 추가']);
    expect(undone.days[0].places[0].memo).toBe('친구 메모');
  });

  it('내가 지운 장소를 되살리고 친구의 변경도 남긴다', () => {
    const snapshot = trip();
    const after = produce(snapshot, (t) => void t.days[0].places.splice(1, 1));
    const current = produce(after, (t) => void (t.title = '친구가 바꾼 제목'));
    const undone = undoMerge(snapshot, after, current);
    expect(names(undone)).toEqual(['오사카성', '도톤보리']);
    expect(undone.title).toBe('친구가 바꾼 제목');
  });

  it('경로 캐시와 대화는 지금 것을 유지한다', () => {
    const snapshot = trip();
    const after = produce(snapshot, (t) => void (t.notes = '메모'));
    const current = produce(after, (t) => {
      t.legs.k = { durationSec: 60, distanceM: 100, source: 'osrm', at: 1 };
      t.chat.push({ id: 'c1', role: 'user', content: '안녕', at: 1 });
    });
    const undone = undoMerge(snapshot, after, current);
    expect(undone.notes).toBe('');
    expect(undone.legs.k.durationSec).toBe(60);
    expect(undone.chat).toHaveLength(1);
  });
});

describe('일정 확인과 복구 (tripOk, repairTrip)', () => {
  it('멀쩡한 일정은 같은 객체를 그대로 돌려준다', () => {
    const t = trip();
    expect(tripOk(t)).toBe(true);
    expect(repairTrip(t)).toBe(t);
  });

  it('빠진 목록을 채우고 좌표 없는 장소를 버린다', () => {
    const broken = { ...trip(), wishlist: undefined, expenses: null, chat: 'x', createdBy: '민수' } as unknown as Trip;
    (broken.days[0].places as unknown[]).push({ id: 'bad', name: '좌표 없음' });
    expect(tripOk(broken)).toBe(false);
    const fixed = repairTrip(broken);
    expect(tripOk(fixed)).toBe(true);
    expect(fixed.wishlist).toEqual([]);
    expect(names(fixed)).toEqual(['오사카성', '도톤보리']);
    expect(fixed.createdBy).toBe('민수');
    expect(fixed.id).toBe(broken.id);
  });

  it('일차가 하나도 없으면 하나를 만든다', () => {
    const fixed = repairTrip({ ...trip(), days: [] });
    expect(fixed.days).toHaveLength(1);
  });
});

describe('백업 불러오기 (planImport)', () => {
  it('함께 쓸 때는 같은 여행을 덮지 않고 복사본으로 추가한다', () => {
    const cur = trip();
    const old = { ...cur, title: '옛 백업' };
    const plan = planImport([cur], [old], true);
    expect(plan.copied).toBe(1);
    expect(plan.trips).toHaveLength(2);
    expect(plan.trips.find((t) => t.id === cur.id)).toBe(cur);
    expect(plan.trips.some((t) => t.title === '옛 백업 (백업)' && t.id !== cur.id)).toBe(true);
  });

  it('혼자 쓸 때는 같은 여행을 백업 내용으로 바꾼다', () => {
    const cur = trip();
    const plan = planImport([cur], [{ ...cur, title: '옛 백업' }, { ...trip(), title: '새 여행' }], false);
    expect(plan).toMatchObject({ replaced: 1, added: 1, copied: 0 });
    expect(plan.trips.map((t) => t.title)).toEqual(['새 여행', '옛 백업']);
  });
});

describe('시간표 (computeDay)', () => {
  it('머무는 시간과 이동 시간을 더해 도착 시각을 계산한다', () => {
    const t = trip();
    t.days[0].startTime = '10:00';
    const [a, b] = t.days[0].places;
    t.legs[`${a.id}>${b.id}`] = { durationSec: 1800, distanceM: 2000, source: 'osrm', at: 1 };
    const sch = computeDay(t, t.days[0], 0);
    expect(sch.stops[0]).toMatchObject({ arrive: 600, depart: 660 });
    // 캐시 키 모양이 달라도(추정 경로) 두 번째 장소는 첫 장소를 떠난 뒤에 도착한다
    expect(sch.stops[1].arrive).toBeGreaterThan(660);
    expect(sch.end).toBe(sch.stops[1].arrive + 90);
  });

  it('지정 시각이 있으면 그때까지 기다리고, 늦으면 경고한다', () => {
    const t = trip();
    t.days[0].startTime = '10:00';
    t.days[0].places[1].fixedTime = '15:00';
    expect(computeDay(t, t.days[0], 0).stops[1].arrive).toBe(900);
    t.days[0].places[1].fixedTime = '10:10';
    expect(computeDay(t, t.days[0], 0).stops[1].warnings.join()).toContain('늦게 도착');
  });

  it('영업시간을 요일과 자정 넘김까지 따진다', () => {
    const periods = [{ open: { day: 5, hour: 18, minute: 0 }, close: { day: 6, hour: 2, minute: 0 } }];
    expect(isOpenAt(periods, 5, 19 * 60)).toBe(true);
    expect(isOpenAt(periods, 6, 60)).toBe(true);
    expect(isOpenAt(periods, 6, 12 * 60)).toBe(false);
    expect(isOpenAt(undefined, 1, 600)).toBe(null);
  });
});

describe('지출 환율 (money)', () => {
  const exp = (t: Trip, amount: number, currency = 'JPY') =>
    stampRate(t, { id: `e${amount}`, title: '', amount, currency, category: 'food', paidBy: '민수', split: ['민수', '지영'], date: '2027-01-28', createdAt: 1 });

  it('적은 때의 환율로 고정돼 환율이 바뀌어도 금액이 그대로다', () => {
    const t = trip();
    t.expenses.push(exp(t, 1000));
    expect(expenseHome(t, t.expenses[0])).toBe(9000);
    setTripRate(t, 10);
    expect(expenseHome(t, t.expenses[0])).toBe(9000);
    t.expenses.push(exp(t, 1000));
    expect(expenseHome(t, t.expenses[1])).toBe(10000);
  });

  it('환율 없이 적어 둔 예전 지출은 환율이 바뀌기 직전 값으로 고정된다', () => {
    const t = trip();
    t.expenses.push({ ...exp(t, 500), rate: undefined });
    setTripRate(t, 12);
    expect(t.expenses[0].rate).toBe(9);
    expect(expenseHome(t, t.expenses[0])).toBe(4500);
  });

  it('홈 통화 지출은 환율을 붙이지 않고, 고칠 때는 처음 환율을 지킨다', () => {
    const t = trip();
    expect(exp(t, 3000, 'KRW').rate).toBeUndefined();
    const first = exp(t, 1000);
    t.rate = 11;
    expect(stampRate(t, { ...first, amount: 2000 }, first).rate).toBe(9);
    expect(stampRate(t, { ...first, currency: 'KRW' }, first).rate).toBeUndefined();
  });

  it('모든 지출을 지금 환율로 다시 맞출 수 있다', () => {
    const t = trip();
    t.expenses.push(exp(t, 1000));
    setTripRate(t, 10);
    applyRateToAll(t);
    expect(expenseHome(t, t.expenses[0])).toBe(10000);
  });
});

describe('이름 바꾸기 (moveMyChecks)', () => {
  it('내 체크와 나만 챙길 항목을 새 이름으로 옮긴다', () => {
    const t = trip();
    setChecked(t.checklist[0], '민수', true);
    setChecked(t.checklist[0], '지영', true);
    t.checklist[1].owner = '민수';
    const before = progressOf(t, '민수').done;
    expect(moveMyChecks(t, '민수', '김민수')).toBe(true);
    expect(isChecked(t.checklist[0], '김민수')).toBe(true);
    expect(isChecked(t.checklist[0], '민수')).toBe(false);
    expect(isChecked(t.checklist[0], '지영')).toBe(true);
    expect(t.checklist[1].owner).toBe('김민수');
    expect(progressOf(t, '김민수').done).toBe(before);
  });
});
