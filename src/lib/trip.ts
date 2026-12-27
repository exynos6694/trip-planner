import type { ChecklistItem, Day, Destination, Place, PlaceCategory, Trip, TravelMode } from '../types';
import { haversine } from './geo';
import { addDays, diffDays, today, uid } from './utils';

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

/** 여행에 이미 있는 같은 장소 (구글·OSM 번호가 같거나, 이름이 같고 150m 안) */
export const findSame = (t: Trip, p: Place) => {
  const same = (x: Place) =>
    (!!p.placeId && x.placeId === p.placeId) || (!!p.osmId && x.osmId === p.osmId) || (x.name.trim() === p.name.trim() && haversine(x, p) < 150);
  const hit = allPlaces(t).find(same);
  return hit ? findPlace(t, hit.id) : null;
};

export const allPlaces = (t: Trip) => [...t.days.flatMap((d) => d.places), ...t.wishlist];

export const cloneTrip = (t: Trip): Trip => {
  const c: Trip = JSON.parse(JSON.stringify(t));
  c.id = uid();
  c.title = `${t.title} (복사본)`;
  c.createdAt = c.updatedAt = Date.now();
  const ids = new Map<string, string>();
  const renew = (p: Place) => {
    const id = uid();
    ids.set(p.id, id);
    p.id = id;
  };
  c.days.forEach((d) => {
    d.id = uid();
    d.places.forEach(renew);
  });
  c.wishlist.forEach(renew);
  // 장소 id로 묶인 구간 정보(이동 안내, 요금, 패스 제외 구간)가 복사본에서도 이어지게
  const rekey = <V,>(m?: Record<string, V>) =>
    m && Object.fromEntries(Object.entries(m).map(([k, v]) => [k.split('>').map((x) => ids.get(x) ?? x).join('>'), v]));
  if (c.legNotes) c.legNotes = rekey(c.legNotes);
  if (c.fares) c.fares = rekey(c.fares);
  c.passes?.forEach((p) => {
    const id = uid();
    for (const e of c.expenses) if (e.srcId === p.id) e.srcId = id; // 이 패스를 적어 둔 지출
    p.id = id;
    if (p.skip) p.skip = rekey(p.skip);
  });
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
    startDate: raw.startDate || addDays(today(), 7),
    endDate: raw.endDate || raw.startDate || addDays(today(), 9),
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
    expenses: (raw.expenses || []).map((e) => ({ ...e, id: e.id || uid(), split: e.split || [] })),
    settlements: raw.settlements,
    checklist: raw.checklist || defaultChecklist(),
    reservations: raw.reservations || [],
    notes: raw.notes || '',
    legs: raw.legs || {},
    legNotes: raw.legNotes || {},
    passes: raw.passes,
    fares: raw.fares,
    chat: raw.chat || [],
    coverUrl: raw.coverUrl,
    createdBy: raw.createdBy,
    createdAt: raw.createdAt || now,
    updatedAt: raw.updatedAt || now,
  };
  syncDays(t);
  return t;
};

/* ---------- 서버·다른 기기에서 받은 일정 확인 ---------- */

const isObj = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v);
const idList = (a: unknown): a is { id: string }[] => Array.isArray(a) && a.every((x) => isObj(x) && typeof x.id === 'string' && x.id !== '');
const placeList = (a: unknown) =>
  idList(a) && (a as unknown as Record<string, unknown>[]).every((p) => typeof p.name === 'string' && Number.isFinite(p.lat) && Number.isFinite(p.lng));

/** 화면이 꼭 필요로 하는 뼈대가 다 있는지 (서버 server/index.mjs의 tripProblem과 같은 기준) */
export const tripOk = (raw: unknown): raw is Trip => {
  if (!isObj(raw)) return false;
  const t = raw as Record<string, unknown>;
  const dest = t.destination;
  return (
    typeof t.id === 'string' &&
    typeof t.title === 'string' &&
    /^\d{4}-\d{2}-\d{2}$/.test(String(t.startDate)) &&
    /^\d{4}-\d{2}-\d{2}$/.test(String(t.endDate)) &&
    isObj(dest) &&
    Number.isFinite(dest.lat) &&
    Number.isFinite(dest.lng) &&
    Array.isArray(t.travelers) &&
    t.travelers.every((n) => typeof n === 'string') &&
    idList(t.days) &&
    t.days.length > 0 &&
    (t.days as unknown as Record<string, unknown>[]).every((d) => placeList(d.places)) &&
    placeList(t.wishlist) &&
    idList(t.expenses) &&
    (t.expenses as unknown as Record<string, unknown>[]).every((e) => Array.isArray(e.split)) &&
    idList(t.checklist) &&
    idList(t.reservations) &&
    idList(t.chat) &&
    isObj(t.legs) &&
    (t.legNotes == null || isObj(t.legNotes)) &&
    typeof t.notes === 'string'
  );
};

/**
 * 모양이 깨진 일정을 화면이 죽지 않게 고친다. 멀쩡하면 받은 그대로(같은 객체) 돌려준다.
 * 고칠 수 없는 항목(좌표 없는 장소, id 없는 항목)은 버린다.
 */
export const repairTrip = (raw: Trip): Trip => {
  if (tripOk(raw)) return raw;
  const r = (isObj(raw) ? raw : {}) as Partial<Trip>;
  const objs = <T>(v: unknown): T[] => (Array.isArray(v) ? (v.filter(isObj) as T[]) : []);
  const withId = <T extends { id: string }>(v: unknown): T[] => objs<T>(v).map((x) => (typeof x.id === 'string' && x.id ? x : { ...x, id: uid() }));
  const places = (v: unknown): Place[] =>
    withId<Place>(v)
      .filter((p) => Number.isFinite(p.lat) && Number.isFinite(p.lng))
      .map((p) => ({ ...p, name: typeof p.name === 'string' ? p.name : '이름 없는 장소', duration: Number.isFinite(p.duration) ? p.duration : 60, category: p.category || 'etc' }));
  const date = (v: unknown, fallback: string) => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : fallback);
  const startDate = date(r.startDate, today());
  const dest = isObj(r.destination) && Number.isFinite(r.destination.lat) && Number.isFinite(r.destination.lng) ? (r.destination as Destination) : { name: '', lat: 37.5665, lng: 126.978 };
  const t: Trip = {
    ...(r as Trip),
    id: typeof r.id === 'string' && r.id ? r.id : uid(),
    title: typeof r.title === 'string' ? r.title : '새 여행',
    destination: { ...dest, name: typeof dest.name === 'string' ? dest.name : '' },
    startDate,
    endDate: date(r.endDate, startDate),
    travelers: Array.isArray(r.travelers) ? r.travelers.filter((n) => typeof n === 'string') : [],
    localCurrency: r.localCurrency || 'KRW',
    homeCurrency: r.homeCurrency || 'KRW',
    defaultMode: r.defaultMode || 'TRANSIT',
    days: withId<Day>(r.days).map((d) => ({ ...d, startTime: typeof d.startTime === 'string' ? d.startTime : '09:00', places: places(d.places) })),
    wishlist: places(r.wishlist),
    expenses: withId<Trip['expenses'][number]>(r.expenses).map((e) => ({ ...e, split: Array.isArray(e.split) ? e.split : [] })),
    checklist: withId(r.checklist),
    reservations: withId(r.reservations),
    chat: withId(r.chat),
    notes: typeof r.notes === 'string' ? r.notes : '',
    legs: isObj(r.legs) ? (r.legs as Trip['legs']) : {},
    legNotes: isObj(r.legNotes) ? (r.legNotes as Trip['legNotes']) : {},
    createdAt: r.createdAt || Date.now(),
    updatedAt: r.updatedAt || Date.now(),
  };
  if (!t.days.length) t.days.push(newDay());
  return t;
};

/* ---------- 백업 불러오기 ---------- */

/**
 * 백업 파일의 여행을 지금 목록에 합칠 계획을 세운다.
 * - 처음 보는 여행은 그대로 추가한다.
 * - 이미 있는 여행: 혼자 쓸 때는 백업 내용으로 바꾸고(overwrite), 함께 쓸 때는 모두의 최신 일정을 덮지 않게 복사본으로 추가한다.
 */
export const planImport = (current: Trip[], incoming: Trip[], shared: boolean) => {
  const ids = new Set(current.map((t) => t.id));
  const fresh = incoming.filter((t) => !ids.has(t.id));
  const same = incoming.filter((t) => ids.has(t.id));
  if (shared) {
    const copies = same.map((t) => ({ ...cloneTrip(t), title: `${t.title} (백업)` }));
    return { trips: [...copies, ...fresh, ...current], added: fresh.length, replaced: 0, copied: copies.length };
  }
  const byId = new Map(same.map((t) => [t.id, t]));
  return { trips: [...fresh, ...current.map((t) => byId.get(t.id) ?? t)], added: fresh.length, replaced: same.length, copied: 0 };
};
