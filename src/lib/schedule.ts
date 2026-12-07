import type { Day, Leg, LegNote, OpeningPeriod, Place, Trip, TravelMode } from '../types';
import { estimateLeg, legKey } from './geo';
import { addDays, fmtMin, parseDate, toMin } from './utils';

export interface Stop {
  place: Place;
  arrive: number;
  depart: number;
  warnings: string[];
  leg?: Leg & { mode: TravelMode; key: string; note?: LegNote };
}

export interface DaySchedule {
  stops: Stop[];
  end: number;
  travelMin: number;
  distanceM: number;
  cost: number;
}

export const modeOf = (t: Trip, p: Place) => p.modeToNext ?? t.defaultMode;

export const noteKey = (a: Place, b: Place) => `${a.id}>${b.id}`;

/**
 * 구간 이동 정보. 우선순위: 실제 경로(구글·OSRM) > AI 안내 시간 > 직선거리 추정
 * note 는 지금 이동수단과 같을 때만 돌려준다 (수단을 바꾸면 예전 안내는 숨김)
 */
export const getLeg = (t: Trip, a: Place, b: Place) => {
  const mode = modeOf(t, a);
  const key = legKey(a, b, mode);
  const cachedLeg = t.legs[key];
  const n = t.legNotes?.[noteKey(a, b)];
  const note = n && n.mode === mode ? n : undefined;
  if (cachedLeg && cachedLeg.source !== 'estimate') return { key, mode, leg: cachedLeg, cached: true, note };
  if (note?.min) {
    const est = estimateLeg(a, b, mode);
    return { key, mode, leg: { ...est, durationSec: note.min * 60, source: 'ai' as const }, cached: false, note };
  }
  return { key, mode, leg: cachedLeg ?? estimateLeg(a, b, mode), cached: !!cachedLeg, note };
};

/** 특정 요일·시각(분)에 영업 중인지. 정보 없으면 null */
export const isOpenAt = (periods: OpeningPeriod[] | undefined, weekday: number, minute: number): boolean | null => {
  if (!periods || periods.length === 0) return null;
  if (periods.length === 1 && !periods[0].close && periods[0].open.day === 0 && periods[0].open.hour === 0) return true;
  const WEEK = 7 * 1440;
  const t = weekday * 1440 + (minute % 1440) + Math.floor(minute / 1440) * 1440;
  for (const p of periods) {
    if (!p.close) return true;
    const o = p.open.day * 1440 + p.open.hour * 60 + p.open.minute;
    let c = p.close.day * 1440 + p.close.hour * 60 + p.close.minute;
    if (c <= o) c += WEEK;
    for (const tt of [t, t + WEEK, t - WEEK]) if (tt >= o && tt < c) return true;
  }
  return false;
};

export const computeDay = (t: Trip, day: Day, dayIndex: number): DaySchedule => {
  const date = addDays(t.startDate, dayIndex);
  const weekday = parseDate(date).getDay();
  let cursor = toMin(day.startTime) || 9 * 60;
  let travelMin = 0;
  let distanceM = 0;
  let cost = 0;
  const stops: Stop[] = [];
  day.places.forEach((p, i) => {
    const warnings: string[] = [];
    let arrive = cursor;
    const fixed = toMin(p.fixedTime);
    if (Number.isFinite(fixed)) {
      if (fixed < cursor - 5 && i > 0) warnings.push(`지정 시각 ${p.fixedTime}보다 ${Math.round(cursor - fixed)}분 늦게 도착해요`);
      arrive = Math.max(cursor, fixed);
    }
    const depart = arrive + (p.duration || 0);
    const openAtArrive = isOpenAt(p.periods, weekday, arrive);
    if (openAtArrive === false) warnings.push('도착 시각에 영업하지 않을 수 있어요');
    else if (openAtArrive && isOpenAt(p.periods, weekday, depart - 1) === false) warnings.push('머무는 중 영업이 끝날 수 있어요');
    cost += p.cost || 0;
    const stop: Stop = { place: p, arrive, depart, warnings };
    cursor = depart;
    const next = day.places[i + 1];
    if (next) {
      const { key, mode, leg, note } = getLeg(t, p, next);
      stop.leg = { ...leg, mode, key, note };
      const min = leg.durationSec / 60;
      travelMin += min;
      distanceM += leg.distanceM;
      cursor += min;
    }
    stops.push(stop);
  });
  const end = cursor;
  if (stops.length && end > 24 * 60) stops[stops.length - 1].warnings.push(`일정이 ${fmtMin(end)}에 끝나요`);
  return { stops, end, travelMin, distanceM, cost };
};
