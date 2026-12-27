/** 넷이 함께 고칠 때: 메모 병합, 고친 칸만 반영, 일행 이름, 지출 초안, 지난 일정 따라잡기 */
import { describe, expect, it } from 'vitest';
import type { Expense, Trip } from '../types';
import { expenseForPass, expenseForReservation, newExpense, passesToday, placesOn, recordedAs } from './expense';
import { merge3 } from './merge';
import { applyMoves } from './moves';
import { isChanged, patchChanged } from './patch';
import { dropFromSplits, renamePeople, strangersOf } from './people';
import { computeDay } from './schedule';
import { settle } from './settle';
import { mergeText } from './text';
import { catchUp, spentToday } from './today';
import { cloneTrip, createTrip, findSame, makePlace, normalizeTrip } from './trip';
import { josa } from './utils';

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
  t.days[0].startTime = '10:00';
  t.days[0].places = ['가', '나', '다'].map((name, i) => makePlace({ id: name, name, lat: 34.68 + i * 0.001, lng: 135.5, category: i === 1 ? 'food' : 'sight' }, 60));
  return t;
};
const exp = (t: Trip, id: string, patch: Partial<Expense> = {}): Expense => ({ ...newExpense(t), id, title: '밥', amount: 3000, currency: 'KRW', paidBy: '민수', ...patch });

describe('메모를 동시에 고쳤을 때 (mergeText)', () => {
  const base = '첫 줄\n둘째 줄\n셋째 줄';
  it('서로 다른 줄을 고치면 둘 다 남는다', () => {
    expect(mergeText(base, '첫 줄!\n둘째 줄\n셋째 줄', '첫 줄\n둘째 줄\n셋째 줄?')).toBe('첫 줄!\n둘째 줄\n셋째 줄?');
    expect(mergeText(base, '첫 줄\n둘째 줄\n셋째 줄?', '첫 줄!\n둘째 줄\n셋째 줄')).toBe('첫 줄!\n둘째 줄\n셋째 줄?');
  });
  it('끝에 각자 덧붙인 줄이 모두 남는다', () => {
    const out = mergeText(base, `${base}\n내 메모`, `${base}\n친구 메모`).split('\n');
    expect(out.slice(0, 3)).toEqual(base.split('\n'));
    expect(out.slice(3).sort()).toEqual(['내 메모', '친구 메모']);
  });
  it('빈 메모에 둘이 처음 적어도 남고, 한쪽만 고쳤으면 그대로 따른다', () => {
    expect(mergeText('', '나', '친구').split('\n').sort()).toEqual(['나', '친구']);
    expect(mergeText(base, base, '새 글')).toBe('새 글');
    expect(mergeText(base, '새 글', base)).toBe('새 글');
    expect(mergeText(base, '같은 글', '같은 글')).toBe('같은 글');
  });
  it('같은 줄을 다르게 고치면 내 글 아래에 상대가 쓴 줄을 붙인다', () => {
    expect(mergeText('숙소 3시', '숙소 4시', '숙소 5시')).toBe('숙소 4시\n숙소 5시');
  });
  it('여행 전체 병합에서도 메모는 둘 다 남는다', () => {
    const b = { ...trip(), notes: '와이파이' };
    const out = merge3(b, { ...b, notes: '와이파이\n환전' }, { ...b, notes: '와이파이\n우산' });
    expect(out.notes.split('\n').sort()).toEqual(['와이파이', '우산', '환전'].sort());
  });
});

describe('대화상자에서 고친 칸만 반영 (patchChanged)', () => {
  it('창을 열어 둔 사이 친구가 고친 다른 칸은 남는다', () => {
    const before = { title: '점심', amount: 100, memo: '라멘' as string | undefined };
    const friend = { ...before, amount: 200 };
    patchChanged(friend, before, { ...before, title: '저녁', memo: undefined });
    expect(friend).toEqual({ title: '저녁', amount: 200 });
    expect('memo' in friend).toBe(false);
  });
  it('고친 게 있는지 안다', () => {
    expect(isChanged({ a: [1] }, { a: [1] })).toBe(false);
    expect(isChanged({ a: [1] }, { a: [2] })).toBe(true);
    expect(isChanged(null, undefined)).toBe(false);
  });
});

describe('일행 이름', () => {
  it('이름을 바꾸면 지출과 송금 기록도 함께 바뀐다', () => {
    const t = trip();
    t.expenses = [exp(t, 'a'), exp(t, 'b', { paidBy: '지영', split: ['민수', '지영'] })];
    t.settlements = [{ id: 's', from: '지영', to: '민수', amount: 1000, at: 1 }];
    const bal = settle(t).bal;
    renamePeople(t, { 민수: '김민수' });
    expect(t.travelers).toEqual(['김민수', '지영', '철수']);
    expect(t.expenses.map((e) => [e.paidBy, e.split])).toEqual([
      ['김민수', ['김민수', '지영', '철수']],
      ['지영', ['김민수', '지영']],
    ]);
    expect(t.settlements[0].to).toBe('김민수');
    expect(settle(t).bal).toEqual({ 김민수: bal.민수, 지영: bal.지영, 철수: bal.철수 });
  });
  it('두 이름을 서로 바꿔도 섞이지 않는다', () => {
    const t = trip();
    t.expenses = [exp(t, 'a', { split: ['민수'] })];
    renamePeople(t, { 민수: '지영', 지영: '민수' });
    expect(t.travelers).toEqual(['지영', '민수', '철수']);
    expect(t.expenses[0]).toMatchObject({ paidBy: '지영', split: ['지영'] });
  });
  it('일행에 없는 이름의 돈도 정산에서 사라지지 않는다', () => {
    const t = trip();
    t.expenses = [exp(t, 'a', { paidBy: '옛이름', split: ['민수', '옛이름'], amount: 2000 })];
    expect(strangersOf(t)).toEqual([{ name: '옛이름', count: 1 }]);
    const s = settle(t);
    expect(s.transfers).toEqual([{ from: '민수', to: '옛이름', amount: 1000 }]);
    expect(s.strangers).toHaveLength(1);
  });
  it('못 가게 된 사람을 빼면 나머지가 나눠 낸다', () => {
    const t = trip();
    t.expenses = [exp(t, 'a', { split: ['민수', '철수'] }), exp(t, 'b', { split: ['철수'] })];
    t.travelers = ['민수', '지영'];
    dropFromSplits(t, '철수');
    expect(t.expenses.map((e) => e.split)).toEqual([['민수'], ['민수', '지영']]);
  });
  it('결제한 사람이 없는 지출은 빠졌다고 알려 준다', () => {
    const t = trip();
    t.expenses = [exp(t, 'a', { paidBy: undefined }), exp(t, 'b', { split: [] })];
    expect(settle(t).skipped.map((e) => e.id)).toEqual(['a', 'b']);
  });
});

describe('지출 초안', () => {
  it('비어 있는 칸은 기본값, 여행 전이면 첫날', () => {
    const t = trip();
    expect(newExpense(t, { title: '밥', category: undefined })).toMatchObject({ title: '밥', category: 'food', currency: 'JPY', date: '2027-01-28', paidBy: '민수', split: ['민수', '지영', '철수'] });
  });
  it('그날 갈 곳을 일정 순서로 추천한다', () => {
    const t = trip();
    expect(placesOn(t, '2027-01-28').map((p) => p.name)).toEqual(['가', '나', '다']);
    expect(placesOn(t, '2027-01-28', new Date(), 2)).toHaveLength(2);
    expect(placesOn(t, '2026-12-01')).toEqual([]);
  });
  it('예약과 패스를 지출로 옮기면 어디서 왔는지 남고, 산 패스만 그날 화면에 나온다', () => {
    const t = trip();
    t.passes = [{ id: 'p', name: '1일권', price: 820, currency: 'JPY', startDay: 1, days: 2, rides: [] }];
    expect(passesToday(t, 1)).toEqual([]);
    const e = expenseForPass(t, t.passes[0]);
    expect(e).toMatchObject({ title: '1일권', amount: 820 * 3, category: 'transport', date: '2027-01-29', srcId: 'p' });
    t.expenses.push({ ...e, id: 'e1' });
    expect(recordedAs(t, 'p')?.id).toBe('e1');
    expect(passesToday(t, 0)).toEqual([]);
    expect(passesToday(t, 2)).toEqual([{ pass: t.passes[0], nth: 2, of: 2 }]);
    const r = { id: 'r', kind: 'hotel' as const, title: '호텔', start: '2027-01-29T15:00', cost: 50000, currency: 'KRW' };
    expect(expenseForReservation(t, r)).toMatchObject({ title: '호텔', amount: 50000, currency: 'KRW', category: 'lodging', date: '2027-01-29', srcId: 'r' });
    // 복제한 여행에서도 '샀어요'가 이어진다
    const c = cloneTrip(t);
    expect(passesToday(c, 1)).toHaveLength(1);
  });
});

describe('지난 일정 따라잡기 (catchUp)', () => {
  it('앞 장소를 안 눌렀는데 다음 차례가 됐으면 지난 곳을 알려 준다', () => {
    const t = trip();
    const sch = () => computeDay(t, t.days[0], 0);
    const [, b, c] = sch().stops;
    expect(catchUp(sch(), 10 * 60 + 30)).toBeNull();
    const now = catchUp(sch(), b.arrive + 5)!;
    expect(now.missed.map((s) => s.place.name)).toEqual(['가']);
    expect(now.stop?.place.name).toBe('나');
    const over = catchUp(sch(), c.depart + 10)!;
    expect(over.missed).toHaveLength(3);
    expect(over.stop).toBeUndefined();
    t.days[0].places[0].visited = t.days[0].places[1].visited = true;
    expect(catchUp(sch(), c.depart + 10)).toBeNull();
  });
});

describe('오늘 쓴 돈 (spentToday)', () => {
  it('떠나기 전에 적어 둔 항공권·숙소는 빼고, 여행 중에 적은 오늘 지출만 센다', () => {
    const t = trip();
    const at = (iso: string) => new Date(iso).getTime();
    t.expenses = [
      exp(t, '항공권', { date: '2027-01-28', createdAt: at('2026-12-19T20:00:00') }),
      exp(t, '점심', { date: '2027-01-28', createdAt: at('2027-01-28T13:00:00') }),
      exp(t, '어제 저녁', { date: '2027-01-28', createdAt: at('2027-01-29T09:00:00') }),
      exp(t, '커피', { date: '2027-01-29', createdAt: at('2027-01-29T10:00:00') }),
    ];
    expect(spentToday(t, '2027-01-28').map((e) => e.id)).toEqual(['점심', '어제 저녁']);
    expect(spentToday(t, '2027-01-29').map((e) => e.id)).toEqual(['커피']);
  });
});

describe('AI 이동 안내 (applyMoves)', () => {
  it('기다리는 사이 순서가 바뀐 구간에는 붙이지 않는다', () => {
    const t = trip();
    const asked = t.days[0].places.map((p) => p.id);
    const moves = [
      { from: 1, to: 2, mode: 'WALK', min: 5, text: '🚶 가→나' },
      { from: 2, to: 3, mode: 'WALK', min: 6, text: '🚶 나→다' },
    ];
    // 친구가 '가' 앞에 새 장소를 넣었다: 두 구간 모두 그대로 이어져 있다
    t.days[0].places.unshift(makePlace({ id: '새', name: '새', lat: 34.6, lng: 135.4 }));
    expect(applyMoves(t, 0, moves, asked)).toBe(2);
    expect(Object.keys(t.legNotes ?? {})).toEqual(['가>나', '나>다']);
    // '나'가 빠졌다: 이어진 구간이 없다
    const u = trip();
    u.days[0].places.splice(1, 1);
    expect(applyMoves(u, 0, moves, asked)).toBe(0);
  });
});

describe('일정 옮기기와 찾기', () => {
  it('백업에서 불러와도 송금 기록·교통패스·요금·만든 사람이 남는다', () => {
    const t = trip();
    t.settlements = [{ id: 's', from: '지영', to: '민수', amount: 1000, at: 1 }];
    t.passes = [{ id: 'p', name: '1일권', price: 820, currency: 'JPY', startDay: 0, days: 1, rides: [] }];
    t.fares = { '가>나': 240 };
    t.createdBy = '민수';
    const n = normalizeTrip(JSON.parse(JSON.stringify(t)));
    expect(n).toMatchObject({ settlements: t.settlements, passes: t.passes, fares: t.fares, createdBy: '민수' });
  });
  it('이미 있는 같은 곳을 찾는다', () => {
    const t = trip();
    t.days[0].places[1].placeId = 'ChIJ1';
    t.wishlist = [makePlace({ name: '이치란', lat: 34.66, lng: 135.5 })];
    expect(findSame(t, makePlace({ name: '다른 이름', lat: 0, lng: 1, placeId: 'ChIJ1' }))?.dayIndex).toBe(0);
    expect(findSame(t, makePlace({ name: '이치란', lat: 34.6605, lng: 135.5 }))?.dayIndex).toBe(-1);
    // 이름이 같아도 멀면 다른 지점이다
    expect(findSame(t, makePlace({ name: '이치란', lat: 34.7, lng: 135.5 }))).toBeNull();
  });
});

describe('조사 (josa)', () => {
  it('받침에 맞게 고르고, 모르면 둘 다 적는다', () => {
    expect(['민수', '지영', '나라 공원 (사슴공원)', 'KE724', '3'].map((w) => josa(w, '을/를'))).toEqual(['를', '을', '을', '를', '을']);
    expect(['민수', '지영', '서울', '1'].map((w) => josa(w, '으로/로'))).toEqual(['로', '으로', '로', '로']);
    expect(josa('Ichiran', '이/가')).toBe('이(가)');
    expect(josa('一蘭', '으로/로')).toBe('(으)로');
    expect(josa('', '을/를')).toBe('을(를)');
  });
});
