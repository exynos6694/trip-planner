/** 새 지출 초안: 장소·교통패스·예약에서 시작해도 같은 규칙으로 채운다 */
import type { Expense, ExpenseCategory, Place, PlaceCategory, Reservation, ReservationKind, TransitPass, Trip } from '../types';
import { getMe } from './me';
import { passList, passRange } from './pass';
import { computeDay } from './schedule';
import { addDays, diffDays, today } from './utils';

/** 결제한 사람 기본값: 이 기기를 쓰는 사람이 일행이면 그 사람, 아니면 첫 번째 일행 */
export const defaultPayer = (t: Trip, me = getMe().name) => (me && t.travelers.includes(me) ? me : t.travelers[0]);

/** 여행 중이면 오늘, 아니면 여행 첫날 */
const defaultDate = (t: Trip) => {
  const d = today();
  return d >= t.startDate && d <= t.endDate ? d : t.startDate;
};

/** patch에서 비어 있는(undefined) 칸은 기본값을 쓴다 */
export const newExpense = (t: Trip, patch: Partial<Expense> = {}): Expense => ({
  id: '',
  title: '',
  amount: 0,
  currency: t.localCurrency,
  category: 'food',
  paidBy: defaultPayer(t),
  split: [...t.travelers],
  date: defaultDate(t),
  createdAt: Date.now(),
  ...(Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined)) as Partial<Expense>),
});

const FROM_PLACE: Record<PlaceCategory, ExpenseCategory> = {
  sight: 'sight',
  food: 'food',
  cafe: 'food',
  shopping: 'shopping',
  hotel: 'lodging',
  activity: 'sight',
  transport: 'transport',
  etc: 'etc',
};

/** 장소에서 쓴 돈: 이름과 분류를 채운다 */
export const fromPlace = (p: Place): Pick<Expense, 'title' | 'category'> => ({ title: p.name, category: FROM_PLACE[p.category] ?? 'etc' });

/** 그 날짜에 돈을 썼을 만한 장소. 오늘이면 지금 시각에 가까운 순서로, 아니면 일정 순서로 */
export const placesOn = (t: Trip, date: string, now = new Date(), max = 6): Place[] => {
  const i = diffDays(t.startDate, date);
  const day = t.days[i];
  if (!day) return [];
  const { stops } = computeDay(t, day, i);
  if (date === today()) {
    const m = now.getHours() * 60 + now.getMinutes();
    const gap = (s: (typeof stops)[number]) => (m < s.arrive ? s.arrive - m : m > s.depart ? m - s.depart : 0);
    stops.sort((a, b) => gap(a) - gap(b));
  }
  return stops.slice(0, max).map((s) => s.place);
};

export const expenseForPass = (t: Trip, p: TransitPass) =>
  newExpense(t, {
    title: p.name || '교통패스',
    amount: p.price * Math.max(1, t.travelers.length),
    currency: p.currency,
    category: 'transport',
    date: addDays(t.startDate, passRange(t, p)[0]),
    srcId: p.id,
  });

const FROM_RESERVATION: Record<ReservationKind, ExpenseCategory> = {
  flight: 'transport',
  hotel: 'lodging',
  train: 'transport',
  bus: 'transport',
  car: 'transport',
  tour: 'sight',
  restaurant: 'food',
  etc: 'etc',
};

export const expenseForReservation = (t: Trip, r: Reservation) =>
  newExpense(t, {
    title: r.title,
    amount: r.cost ?? 0,
    currency: r.currency || t.localCurrency,
    category: FROM_RESERVATION[r.kind] ?? 'etc',
    date: r.start?.slice(0, 10),
    srcId: r.id,
  });

/** 이 패스·예약을 적어 둔 지출 (네 명이 저마다 적어 겹치지 않게) */
export const recordedAs = (t: Trip, srcId: string) => t.expenses.find((e) => e.srcId === srcId);

/** 그날 쓸 수 있는, 이미 산(지출로 적은) 교통패스. nth는 며칠째인지 (1부터) */
export const passesToday = (t: Trip, dayIndex: number): { pass: TransitPass; nth: number; of: number }[] =>
  passList(t).flatMap((pass) => {
    const [a, b] = passRange(t, pass);
    return dayIndex >= a && dayIndex <= b && recordedAs(t, pass.id) ? [{ pass, nth: dayIndex - a + 1, of: b - a + 1 }] : [];
  });
