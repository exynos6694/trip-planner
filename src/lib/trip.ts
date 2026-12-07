import type { ChecklistItem, Day, Destination, Place, PlaceCategory, Trip, TravelMode } from '../types';
import { addDays, diffDays, uid } from './utils';

export const DEFAULT_CHECKLIST: Record<string, string[]> = {
  '필수 서류': ['여권 (유효기간 6개월 이상)', '항공권 / e-티켓', '숙소 예약 확인서', '여행자 보험', '신용카드 · 체크카드', '현지 현금'],
  전자기기: ['휴대폰 충전기', '보조배터리', '멀티 어댑터', '유심 / eSIM / 포켓와이파이', '이어폰'],
  의류: ['속옷 · 양말', '잠옷', '겉옷', '편한 신발', '모자 · 선글라스'],
  세면용품: ['칫솔 · 치약', '스킨케어', '선크림', '면도기', '여행용 티슈'],
  상비약: ['소화제', '진통제', '감기약', '밴드', '멀미약'],
  기타: ['우산', '지퍼백 · 비닐봉투', '볼펜 (입국신고서용)', '목베개'],
};

export const defaultChecklist = (): ChecklistItem[] =>
  Object.entries(DEFAULT_CHECKLIST).flatMap(([group, items]) =>
    items.map((text) => ({ id: uid(), text, done: false, group })),
  );

export const newDay = (startTime = '09:00'): Day => ({ id: uid(), startTime, places: [] });

export interface NewTripInput {
  title: string;
  destination: Destination;
  startDate: string;
  endDate: string;
  travelers: string[];
  localCurrency: string;
  homeCurrency: string;
  budget?: number;
  defaultMode: TravelMode;
  emoji?: string;
}

export const createTrip = (input: NewTripInput): Trip => {
  const n = Math.max(1, diffDays(input.startDate, input.endDate) + 1);
  const now = Date.now();
  return {
    id: uid(),
    title: input.title,
    emoji: input.emoji,
    destination: input.destination,
    startDate: input.startDate,
    endDate: input.endDate,
    travelers: input.travelers.length ? input.travelers : ['나'],
    localCurrency: input.localCurrency,
    homeCurrency: input.homeCurrency,
    budget: input.budget,
    defaultMode: input.defaultMode,
    days: Array.from({ length: n }, () => newDay()),
    wishlist: [],
    expenses: [],
    checklist: defaultChecklist(),
    reservations: [],
    notes: '',
    legs: {},
    chat: [],
    createdAt: now,
    updatedAt: now,
  };
};

/** 날짜 변경 시 일차 수를 맞춘다. 사라지는 날의 장소는 위시리스트로 이동 */
export const syncDays = (t: Trip) => {
  const n = Math.max(1, diffDays(t.startDate, t.endDate) + 1);
  while (t.days.length < n) t.days.push(newDay());
  if (t.days.length > n) {
    const removed = t.days.splice(n);
    for (const d of removed) t.wishlist.push(...d.places);
  }
};

export const dayDate = (t: Trip, i: number) => addDays(t.startDate, i);

export const makePlace = (p: Partial<Place> & { name: string; lat: number; lng: number }, duration = 60): Place => ({
  id: uid(),
  category: 'etc' as PlaceCategory,
  duration,
  ...p,
});

export const findPlace = (t: Trip, placeId: string) => {
  for (let di = 0; di < t.days.length; di++) {
    const idx = t.days[di].places.findIndex((p) => p.id === placeId);
    if (idx >= 0) return { container: t.days[di].places, dayIndex: di, index: idx, place: t.days[di].places[idx] };
  }
  const wi = t.wishlist.findIndex((p) => p.id === placeId);
  if (wi >= 0) return { container: t.wishlist, dayIndex: -1, index: wi, place: t.wishlist[wi] };
  return null;
};

export const allPlaces = (t: Trip) => [...t.days.flatMap((d) => d.places), ...t.wishlist];

export const cloneTrip = (t: Trip): Trip => {
  const c: Trip = JSON.parse(JSON.stringify(t));
  c.id = uid();
  c.title = `${t.title} (복사본)`;
  c.createdAt = c.updatedAt = Date.now();
  c.days.forEach((d) => {
    d.id = uid();
    d.places.forEach((p) => (p.id = uid()));
  });
  c.wishlist.forEach((p) => (p.id = uid()));
  return c;
};

/** 외부에서 들어온 데이터를 안전하게 Trip 형태로 보정 */
export const normalizeTrip = (raw: Partial<Trip>): Trip => {
  const now = Date.now();
  const t: Trip = {
    id: raw.id || uid(),
    title: raw.title || '새 여행',
    emoji: raw.emoji,
    destination: raw.destination || { name: '', lat: 37.5665, lng: 126.978 },
    startDate: raw.startDate || addDays(new Date().toISOString().slice(0, 10), 7),
    endDate: raw.endDate || raw.startDate || addDays(new Date().toISOString().slice(0, 10), 9),
    travelers: raw.travelers?.length ? raw.travelers : ['나'],
    localCurrency: raw.localCurrency || 'KRW',
    homeCurrency: raw.homeCurrency || 'KRW',
    rate: raw.rate,
    rateUpdatedAt: raw.rateUpdatedAt,
    manualRate: raw.manualRate,
    budget: raw.budget,
    defaultMode: raw.defaultMode || 'TRANSIT',
    days: (raw.days || []).map((d) => ({
      id: d.id || uid(),
      title: d.title,
      startTime: d.startTime || '09:00',
      note: d.note,
      places: (d.places || []).map((p) => ({ ...p, id: p.id || uid(), duration: p.duration || 60, category: p.category || 'etc' })),
    })),
    wishlist: (raw.wishlist || []).map((p) => ({ ...p, id: p.id || uid(), duration: p.duration || 60, category: p.category || 'etc' })),
    expenses: raw.expenses || [],
    checklist: raw.checklist || defaultChecklist(),
    reservations: raw.reservations || [],
    notes: raw.notes || '',
    legs: raw.legs || {},
    legNotes: raw.legNotes || {},
    liveChecks: raw.liveChecks,
    chat: raw.chat || [],
    coverUrl: raw.coverUrl,
    createdAt: raw.createdAt || now,
    updatedAt: raw.updatedAt || now,
  };
  syncDays(t);
  return t;
};
