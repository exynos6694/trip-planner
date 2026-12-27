/**
 * 교통패스 손익 계산.
 * 패스가 유효한 날의 대중교통 구간 요금(1인, 현지 통화)을 모아 패스 가격과 견준다.
 * 구간 요금은 직접 적은 값(trip.fares)이 먼저고, 없으면 AI 이동 안내 글의 "240엔" 같은 요금을 읽는다.
 */
import type { Trip, TransitPass } from '../types';
import { modeOf, noteKey } from './schedule';

const NUM = '(\\d{1,3}(?:,\\d{3})+|\\d+)(\\.\\d+)?';
// 낱말 속에 섞이기 쉬운 단위(원숭이, 동안 …)는 뒤에 글자가 이어지면 요금으로 보지 않는다
const UNIT = '(?:엔|円|元|달러|유로|바트|위안|파운드|페소|링깃|루피아|루피|프랑|(?:원|동|불|JPY|KRW|USD|EUR|THB|TWD|HKD|CNY|VND|SGD|GBP)(?![A-Za-z가-힣]))';
const FARE_RE = new RegExp(`(?:[¥￥$€£₩฿₫]\\s*${NUM})|(?:${NUM}\\s*${UNIT})`);

/** 안내 글에서 처음 나오는 요금을 읽는다 ("🚇 미도스지선 난바→우메다 (4정거장, 240엔)" → 240). 없으면 undefined */
export const parseFare = (text?: string): number | undefined => {
  const m = text?.match(FARE_RE);
  if (!m) return undefined;
  const n = Number(`${m[1] ?? m[3]}${m[2] ?? m[4] ?? ''}`.replace(/,/g, ''));
  return Number.isFinite(n) && n > 0 ? n : undefined;
};

export interface PassLeg {
  /** `${출발장소id}>${도착장소id}` */
  key: string;
  dayIndex: number;
  from: string;
  to: string;
  /** 1인 요금 (현지 통화) */
  fare?: number;
  source?: 'manual' | 'ai';
  /** AI 이동 안내 글 */
  note?: string;
  /** 이 패스로 못 타는 구간 */
  skipped: boolean;
}

export const passList = (t: Trip): TransitPass[] => (Array.isArray(t.passes) ? t.passes : []);

/** 패스가 유효한 일차 범위 [첫날, 마지막 날] (여행 일수 안으로 맞춘다) */
export const passRange = (t: Trip, p: Pick<TransitPass, 'startDay' | 'days'>): [number, number] => {
  const last = Math.max(0, t.days.length - 1);
  const a = Math.min(last, Math.max(0, Math.floor(p.startDay) || 0));
  const b = Math.min(last, a + Math.max(1, Math.floor(p.days) || 1) - 1);
  return [a, b];
};

/** 패스 기간에 있는 대중교통 구간과 요금 */
export const passLegs = (t: Trip, p: TransitPass, fares: Record<string, number | undefined> = t.fares ?? {}): PassLeg[] => {
  const [a, b] = passRange(t, p);
  const out: PassLeg[] = [];
  for (let di = a; di <= b; di++) {
    const places = t.days[di]?.places ?? [];
    places.forEach((from, i) => {
      const to = places[i + 1];
      if (!to || modeOf(t, from) !== 'TRANSIT') return;
      const key = noteKey(from, to);
      const n = t.legNotes?.[key];
      const note = n && n.mode === 'TRANSIT' ? n.text : undefined;
      const manual = fares[key];
      const ai = parseFare(note);
      const fare = manual != null && Number.isFinite(manual) ? manual : ai;
      out.push({ key, dayIndex: di, from: from.name, to: to.name, fare, source: fare == null ? undefined : fare === manual ? 'manual' : 'ai', note, skipped: !!p.skip?.[key] });
    });
  }
  return out;
};

export interface PassResult {
  legs: PassLeg[];
  /** 패스로 타는 횟수 (요금을 아는 것만) */
  rides: number;
  /** 패스로 탈 구간인데 요금을 모르는 수 */
  unknown: number;
  /** 패스 없이 낼 요금 합계 (1인, 현지 통화) */
  fares: number;
  /** 패스 가격 (1인, 현지 통화). 환율을 몰라 바꿀 수 없으면 undefined */
  price?: number;
  /** fares - price. 양수면 패스가 이득 */
  gain?: number;
  /** 본전까지 더 타야 하는 횟수 (지금 평균 요금 기준). 이미 이득이거나 알 수 없으면 undefined */
  ridesToEven?: number;
}

/** 패스 가격을 현지 통화로 */
export const passPriceLocal = (t: Trip, p: Pick<TransitPass, 'price' | 'currency'>): number | undefined => {
  if (!Number.isFinite(p.price)) return undefined;
  if (p.currency === t.localCurrency || t.localCurrency === t.homeCurrency) return p.price;
  return t.rate ? p.price / t.rate : undefined;
};

export const passResult = (t: Trip, p: TransitPass, fares?: Record<string, number | undefined>): PassResult => {
  const legs = passLegs(t, p, fares);
  let sum = 0;
  let rides = 0;
  let unknown = 0;
  for (const l of legs) {
    if (l.skipped) continue;
    if (l.fare == null) unknown++;
    else {
      sum += l.fare;
      rides++;
    }
  }
  for (const r of p.rides ?? []) {
    const c = Math.max(1, Math.floor(r.count ?? 1) || 1);
    if (!(r.fare > 0)) continue;
    sum += r.fare * c;
    rides += c;
  }
  const price = passPriceLocal(t, p);
  const gain = price == null ? undefined : sum - price;
  const avg = rides ? sum / rides : 0;
  const ridesToEven = gain != null && gain < 0 && avg > 0 ? Math.ceil(-gain / avg) : undefined;
  return { legs, rides, unknown, fares: sum, price, gain, ridesToEven };
};
