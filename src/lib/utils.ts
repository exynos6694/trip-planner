import type { ExpenseCategory, PlaceCategory, ReservationKind, TravelMode } from '../types';

export const uid = () =>
  (crypto.randomUUID?.() ?? Math.random().toString(36).slice(2) + Date.now().toString(36)).slice(0, 12);

export const clsx = (...xs: (string | false | null | undefined)[]) => xs.filter(Boolean).join(' ');

/* ---------------- 날짜 ---------------- */

export const toISODate = (d: Date) => {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${dd}`;
};

export const parseDate = (s: string) => {
  const [y, m, d] = s.split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1);
};

export const addDays = (s: string, n: number) => {
  const d = parseDate(s);
  d.setDate(d.getDate() + n);
  return toISODate(d);
};

export const diffDays = (a: string, b: string) =>
  Math.round((parseDate(b).getTime() - parseDate(a).getTime()) / 86400000);

export const today = () => toISODate(new Date());

const WD = ['일', '월', '화', '수', '목', '금', '토'];
export const weekdayKo = (s: string) => WD[parseDate(s).getDay()];

export const fmtDate = (s: string, withWeekday = true) => {
  const d = parseDate(s);
  return `${d.getMonth() + 1}.${d.getDate()}${withWeekday ? ` (${WD[d.getDay()]})` : ''}`;
};

export const fmtRange = (a: string, b: string) => {
  const da = parseDate(a);
  const db = parseDate(b);
  const sameYear = da.getFullYear() === db.getFullYear();
  const left = `${da.getFullYear()}.${da.getMonth() + 1}.${da.getDate()}`;
  const right = sameYear ? `${db.getMonth() + 1}.${db.getDate()}` : `${db.getFullYear()}.${db.getMonth() + 1}.${db.getDate()}`;
  return `${left} – ${right}`;
};

export const dDay = (start: string, end: string) => {
  const t = today();
  const toStart = diffDays(t, start);
  const toEnd = diffDays(t, end);
  if (toStart > 0) return { label: `D-${toStart}`, state: 'upcoming' as const };
  if (toEnd >= 0) return { label: `여행 중 · ${-toStart + 1}일차`, state: 'ongoing' as const };
  return { label: '다녀옴', state: 'past' as const };
};

/* ---------------- 시간 ---------------- */

export const toMin = (hhmm?: string) => {
  if (!hhmm) return NaN;
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + (m || 0);
};

export const fmtMin = (min: number) => {
  if (!Number.isFinite(min)) return '--:--';
  const dayOver = Math.floor(min / 1440);
  const m = ((Math.round(min) % 1440) + 1440) % 1440;
  const s = `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
  return dayOver > 0 ? `${s}(+${dayOver})` : s;
};

export const fmtDuration = (min: number) => {
  const m = Math.max(0, Math.round(min));
  if (m < 60) return `${m}분`;
  const h = Math.floor(m / 60);
  const r = m % 60;
  return r ? `${h}시간 ${r}분` : `${h}시간`;
};

export const fmtDistance = (m: number) => (m < 1000 ? `${Math.round(m)}m` : `${(m / 1000).toFixed(m < 10000 ? 1 : 0)}km`);

/* ---------------- 돈 ---------------- */

export const CURRENCIES: { code: string; name: string; symbol: string }[] = [
  { code: 'KRW', name: '대한민국 원', symbol: '₩' },
  { code: 'JPY', name: '일본 엔', symbol: '¥' },
  { code: 'USD', name: '미국 달러', symbol: '$' },
  { code: 'EUR', name: '유로', symbol: '€' },
  { code: 'CNY', name: '중국 위안', symbol: '¥' },
  { code: 'TWD', name: '대만 달러', symbol: 'NT$' },
  { code: 'HKD', name: '홍콩 달러', symbol: 'HK$' },
  { code: 'THB', name: '태국 바트', symbol: '฿' },
  { code: 'VND', name: '베트남 동', symbol: '₫' },
  { code: 'PHP', name: '필리핀 페소', symbol: '₱' },
  { code: 'SGD', name: '싱가포르 달러', symbol: 'S$' },
  { code: 'MYR', name: '말레이시아 링깃', symbol: 'RM' },
  { code: 'IDR', name: '인도네시아 루피아', symbol: 'Rp' },
  { code: 'GBP', name: '영국 파운드', symbol: '£' },
  { code: 'CHF', name: '스위스 프랑', symbol: 'CHF' },
  { code: 'AUD', name: '호주 달러', symbol: 'A$' },
  { code: 'NZD', name: '뉴질랜드 달러', symbol: 'NZ$' },
  { code: 'CAD', name: '캐나다 달러', symbol: 'C$' },
  { code: 'TRY', name: '튀르키예 리라', symbol: '₺' },
  { code: 'CZK', name: '체코 코루나', symbol: 'Kč' },
  { code: 'HUF', name: '헝가리 포린트', symbol: 'Ft' },
  { code: 'MXN', name: '멕시코 페소', symbol: 'MX$' },
  { code: 'AED', name: 'UAE 디르함', symbol: 'AED' },
  { code: 'MNT', name: '몽골 투그릭', symbol: '₮' },
  { code: 'LAK', name: '라오스 킵', symbol: '₭' },
  { code: 'KHR', name: '캄보디아 리엘', symbol: '៛' },
  { code: 'INR', name: '인도 루피', symbol: '₹' },
];

const COUNTRY_CURRENCY: Record<string, string> = {
  KR: 'KRW', JP: 'JPY', US: 'USD', CN: 'CNY', TW: 'TWD', HK: 'HKD', MO: 'MOP', TH: 'THB', VN: 'VND',
  PH: 'PHP', SG: 'SGD', MY: 'MYR', ID: 'IDR', GB: 'GBP', CH: 'CHF', AU: 'AUD', NZ: 'NZD', CA: 'CAD',
  TR: 'TRY', CZ: 'CZK', HU: 'HUF', MX: 'MXN', AE: 'AED', MN: 'MNT', LA: 'LAK', KH: 'KHR', IN: 'INR',
  GU: 'USD', MP: 'USD', PR: 'USD',
  FR: 'EUR', DE: 'EUR', IT: 'EUR', ES: 'EUR', PT: 'EUR', NL: 'EUR', BE: 'EUR', AT: 'EUR', GR: 'EUR',
  FI: 'EUR', IE: 'EUR', HR: 'EUR', SI: 'EUR', SK: 'EUR', EE: 'EUR', LV: 'EUR', LT: 'EUR', LU: 'EUR', MT: 'EUR', CY: 'EUR',
};

export const currencyForCountry = (cc?: string) => (cc && COUNTRY_CURRENCY[cc.toUpperCase()]) || 'USD';

const ZERO_DECIMAL = new Set(['KRW', 'JPY', 'VND', 'IDR', 'HUF', 'CLP', 'TWD', 'MNT', 'LAK', 'KHR']);

// 숫자 서식기는 만들 때마다 느려서 미리 하나씩만 만든다 (일정 화면 하나에 수십 번 쓴다)
const wholeFmt = new Intl.NumberFormat('ko-KR', { maximumFractionDigits: 0 });
const centFmt = new Intl.NumberFormat('ko-KR', { minimumFractionDigits: 0, maximumFractionDigits: 2 });

export const fmtMoney = (n: number, currency: string) => {
  if (!Number.isFinite(n)) n = 0;
  const sym = CURRENCIES.find((c) => c.code === currency)?.symbol ?? currency + ' ';
  const v = (ZERO_DECIMAL.has(currency) ? wholeFmt : centFmt).format(Math.abs(n));
  return `${n < 0 ? '-' : ''}${sym}${v}`;
};

/* ---------------- 말 ---------------- */

/** 받침에 맞는 조사: josa('민수', '을/를') → '를'. 한글이나 숫자로 끝나지 않아 알 수 없으면 둘 다 적는다 */
export const josa = (word: string, pair: '을/를' | '이/가' | '으로/로') => {
  const [withBatchim, without] = pair.split('/');
  const ch = word.replace(/[^\p{L}\p{N}]+$/u, '').slice(-1);
  const n = ch.charCodeAt(0) - 0xac00;
  const batchim = n >= 0 && n < 11172 ? n % 28 : /\d/.test(ch) ? [21, 8, 0, 16, 0, 0, 1, 8, 8, 0][+ch] : -1; // 숫자는 읽는 소리로 (3 → 삼)
  if (batchim < 0) return pair === '으로/로' ? '(으)로' : `${withBatchim}(${without})`;
  return batchim === 0 || (pair === '으로/로' && batchim === 8) ? without : withBatchim;
};

/* ---------------- 라벨 ---------------- */

export const CATEGORY_META: Record<PlaceCategory, { label: string; emoji: string; color: string }> = {
  sight: { label: '관광', emoji: '🏛️', color: '#2f5d8a' },
  food: { label: '식당', emoji: '🍽️', color: '#c2461f' },
  cafe: { label: '카페', emoji: '☕', color: '#7c5a3a' },
  shopping: { label: '쇼핑', emoji: '🛍️', color: '#7a4a78' },
  hotel: { label: '숙소', emoji: '🏨', color: '#4b5a9c' },
  activity: { label: '액티비티', emoji: '🎡', color: '#5f7f3a' },
  transport: { label: '교통', emoji: '🚉', color: '#5a544a' },
  etc: { label: '기타', emoji: '📍', color: '#787164' },
};

export const MODE_META: Record<TravelMode, { label: string; emoji: string; gmaps: string }> = {
  WALK: { label: '도보', emoji: '🚶', gmaps: 'walking' },
  TRANSIT: { label: '대중교통', emoji: '🚇', gmaps: 'transit' },
  DRIVE: { label: '자동차', emoji: '🚗', gmaps: 'driving' },
  BICYCLE: { label: '자전거', emoji: '🚲', gmaps: 'bicycling' },
};

export const EXPENSE_META: Record<ExpenseCategory, { label: string; emoji: string; color: string }> = {
  food: { label: '식비', emoji: '🍜', color: '#c2461f' },
  transport: { label: '교통', emoji: '🚕', color: '#2f5d8a' },
  lodging: { label: '숙박', emoji: '🛏️', color: '#4b5a9c' },
  sight: { label: '관광·입장', emoji: '🎟️', color: '#5f7f3a' },
  shopping: { label: '쇼핑', emoji: '🛍️', color: '#7a4a78' },
  etc: { label: '기타', emoji: '💸', color: '#a19a8c' },
};

export const RESERVATION_META: Record<ReservationKind, { label: string; emoji: string }> = {
  flight: { label: '항공', emoji: '✈️' },
  hotel: { label: '숙소', emoji: '🏨' },
  train: { label: '기차', emoji: '🚄' },
  bus: { label: '버스', emoji: '🚌' },
  car: { label: '렌터카', emoji: '🚙' },
  tour: { label: '투어·티켓', emoji: '🎫' },
  restaurant: { label: '식당', emoji: '🍣' },
  etc: { label: '기타', emoji: '📌' },
};

/** 날짜별 색 — 지도 경로와 일정 번호에 같이 쓴다 (인쇄 잉크 느낌의 차분한 색) */
export const DAY_COLORS = [
  '#c2461f', '#2f5d8a', '#5f7f3a', '#a87a1c', '#7a4a78', '#2f7a74', '#9a3434', '#4b5a9c', '#7c6a4a', '#3f6f4f',
  '#b0582f', '#5a5f6e',
];
export const dayColor = (i: number) => DAY_COLORS[((i % DAY_COLORS.length) + DAY_COLORS.length) % DAY_COLORS.length];

/* ---------------- 기타 ---------------- */

export const download = (filename: string, content: string | Blob, type = 'application/json') => {
  const blob = typeof content === 'string' ? new Blob([content], { type }) : content;
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
};

export const copyText = async (text: string) => {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const ta = document.createElement('textarea');
    ta.value = text;
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    ta.remove();
    return ok;
  }
};

/** 구글 지도에서 이 장소 열기. 장소 ID를 모르면 이름이 엉뚱한 곳을 찾지 않게 그 좌표 둘레에서 찾는다 */
export const gmapsPlaceUrl = (p: { name: string; lat: number; lng: number; placeId?: string; mapsUrl?: string }) =>
  p.mapsUrl ||
  (p.placeId
    ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(p.name)}&query_place_id=${p.placeId}`
    : `https://www.google.com/maps/search/${encodeURIComponent(p.name)}/@${p.lat},${p.lng},17z`);

/** 일본에 있는 장소인지 (여행 목적지 국가 또는 주소로) */
export const isJapan = (countryCode?: string, address?: string) => countryCode === 'JP' || /일본|Japan|日本/.test(address || '');

export const gmapsDirUrl = (
  points: { lat: number; lng: number; name?: string; placeId?: string }[],
  mode: TravelMode,
) => {
  if (points.length === 0) return '';
  const enc = (p: { lat: number; lng: number }) => `${p.lat},${p.lng}`;
  if (points.length === 1) return `https://www.google.com/maps/dir/?api=1&destination=${enc(points[0])}&travelmode=${MODE_META[mode].gmaps}`;
  const origin = points[0];
  const dest = points[points.length - 1];
  const mids = points.slice(1, -1).slice(0, 9);
  const params = new URLSearchParams({
    api: '1',
    origin: enc(origin),
    destination: enc(dest),
    travelmode: MODE_META[mode].gmaps,
  });
  if (origin.placeId) params.set('origin_place_id', origin.placeId);
  if (dest.placeId) params.set('destination_place_id', dest.placeId);
  if (mids.length) params.set('waypoints', mids.map(enc).join('|'));
  return `https://www.google.com/maps/dir/?${params.toString()}`;
};

export const debounce = <A extends unknown[]>(fn: (...a: A) => void, ms: number) => {
  let t: ReturnType<typeof setTimeout> | undefined;
  return (...a: A) => {
    clearTimeout(t);
    t = setTimeout(() => fn(...a), ms);
  };
};
