/** 여행 중 화면: 지금 시각 기준으로 오늘 무엇을 할 차례인지 */
import type { Expense, Reservation, Trip } from '../types';
import type { DaySchedule, Stop } from './schedule';
import { parseDate } from './utils';

export type NowStatus =
  | { kind: 'empty' }
  | { kind: 'done' }
  /** before: 아직 도착 전, at: 머무는 시간대, late: 떠날 시각이 지남. minutes는 각각 도착까지·떠날 때까지·지난 시간 */
  | { kind: 'before' | 'at' | 'late'; stop: Stop; index: number; minutes: number };

/** 아직 다녀오지 않은 첫 장소를 기준으로 지금 상태를 알려 준다 */
export const nowStatus = (sch: DaySchedule, nowMin: number): NowStatus => {
  if (!sch.stops.length) return { kind: 'empty' };
  const index = sch.stops.findIndex((s) => !s.place.visited);
  if (index < 0) return { kind: 'done' };
  const stop = sch.stops[index];
  if (nowMin < stop.arrive) return { kind: 'before', stop, index, minutes: Math.round(stop.arrive - nowMin) };
  if (nowMin < stop.depart) return { kind: 'at', stop, index, minutes: Math.round(stop.depart - nowMin) };
  return { kind: 'late', stop, index, minutes: Math.round(nowMin - stop.depart) };
};

/**
 * '다녀왔어요'를 누르지 않은 앞 장소들 때문에 지금 할 일이 밀려 있을 때.
 * missed: 이미 지난 앞 장소들, stop: 시각으로 보면 지금 차례인 장소 (오늘 일정이 다 지났으면 없음)
 */
export const catchUp = (sch: DaySchedule, nowMin: number): { missed: Stop[]; stop?: Stop } | null => {
  let due = -1;
  sch.stops.forEach((s, i) => {
    if (s.arrive <= nowMin) due = i;
  });
  const over = due === sch.stops.length - 1 && due >= 0 && nowMin >= sch.stops[due].depart;
  const missed = sch.stops.slice(0, over ? due + 1 : Math.max(0, due)).filter((s) => !s.place.visited);
  // 방금 지난 한 곳뿐이면 평소처럼 '다녀왔어요'를 누르면 된다
  if (!missed.length || (over && missed.length === 1)) return null;
  return { missed, stop: over ? undefined : sch.stops[due] };
};

/** 오늘 쓴 돈. 항공권·숙소처럼 떠나기 전에 미리 적어 둔 지출은 날짜가 오늘이어도 뺀다 */
export const spentToday = (trip: Trip, date: string): Expense[] => {
  const start = parseDate(trip.startDate).getTime();
  return trip.expenses.filter((e) => e.date === date && !(e.createdAt < start));
};

export interface TodayReservation {
  r: Reservation;
  /** 화면에 보여 줄 때 ("15:00", "체크인 15:00", "숙박 중" 등) */
  when: string;
  /** 정렬용 분 (시각 모르면 하루 끝) */
  min: number;
}

const split = (s?: string) => {
  if (!s) return null;
  const [date, time] = s.split('T');
  return { date, time: time?.slice(0, 5) ?? '' };
};
const minOf = (time: string) => (time ? Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5)) : 24 * 60);

/** 그날 걸리는 예약 (시작일~종료일 사이). 숙소는 체크인·체크아웃·숙박 중으로 나눠 보여 준다 */
export const todayReservations = (trip: Trip, date: string): TodayReservation[] => {
  const out: TodayReservation[] = [];
  for (const r of trip.reservations) {
    const s = split(r.start);
    if (!s) continue;
    const e = split(r.end);
    const endDate = e?.date ?? s.date;
    if (date < s.date || date > endDate) continue;
    const multi = endDate > s.date;
    const stay = r.kind === 'hotel' || r.kind === 'car';
    if (date === s.date) out.push({ r, when: multi && stay ? `${r.kind === 'hotel' ? '체크인' : '빌림'} ${s.time}`.trim() : s.time || '오늘', min: minOf(s.time) });
    else if (date === endDate) out.push({ r, when: `${r.kind === 'hotel' ? '체크아웃' : stay ? '반납' : '도착'} ${e?.time ?? ''}`.trim(), min: minOf(e?.time ?? '') });
    else if (stay) out.push({ r, when: r.kind === 'hotel' ? '숙박 중' : '빌리는 중', min: 24 * 60 + 1 });
  }
  return out.sort((a, b) => a.min - b.min);
};
