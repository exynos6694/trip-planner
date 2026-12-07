/**
 * 함께 쓰는 구글 지도 키(서버 보관)의 무료 한도 지키기.
 * 구글 유료 기능을 부르기 전에 서버에 한 건씩 기록하고, 서버가 이번 달 한도에 닿았다고 하면 무료 지도·검색으로 바꾼다.
 * 각자 넣은 개인 키를 쓸 때는 세지 않는다.
 */
import { create } from 'zustand';

export type GSku = 'map' | 'autocomplete' | 'details' | 'text' | 'nearby' | 'routes' | 'directions';

export const G_SKU_LABEL: Record<GSku, string> = {
  map: '지도 열기',
  autocomplete: '검색 자동완성',
  text: '장소 검색',
  details: '장소 상세',
  nearby: '주변 찾기',
  routes: '이동 경로',
  directions: '이동 경로(예비)',
};

interface GServer {
  /** 서버가 나눠 준 키 ('' = 없음) */
  key: string;
  /** 구글 결제 달 (YYYY-MM, 미국 태평양 시간) */
  month: string;
  used: Partial<Record<GSku, number>>;
  caps: Partial<Record<GSku, number>>;
}

export const useGServer = create<GServer>(() => ({ key: '', month: '', used: {}, caps: {} }));
const G = () => useGServer.getState();

let headers: () => Record<string, string> = () => ({});
// 지금 쓰는 키가 서버 키인지 (store에서 알려 준다 — 서로 불러오지 않게)
let activeFn: () => boolean = () => false;
export const setGoogleActiveCheck = (fn: () => boolean) => {
  activeFn = fn;
};
/** 서버 키로 구글을 쓰는 중이라 건수를 세야 하는지 */
export const gActive = () => !!G().key && activeFn();

/** 서버에서 키와 이번 달 사용량을 받아 온다 (입장한 뒤) */
export const loadGoogleServer = async (h?: () => Record<string, string>) => {
  if (h) headers = h;
  try {
    const r = await fetch('/api/google', { headers: headers(), cache: 'no-store' });
    if (!r.ok) return false;
    const j = (await r.json()) as Partial<GServer>;
    if (typeof j.key !== 'string' || !j.key) return false;
    useGServer.setState({ key: j.key, month: j.month || '', used: j.used || {}, caps: j.caps || {} });
    return true;
  } catch {
    return false;
  }
};

/** 이번 달 무료 한도에 닿았는지 (서버 키일 때만 의미 있음) */
export const gCapped = (sku: GSku) => {
  const s = G();
  if (!s.key) return false;
  const cap = s.caps[sku];
  return cap != null && (s.used[sku] ?? 0) >= cap;
};

/** 구글 유료 기능을 부르기 전에 한 건 기록한다. false면 무료 경로로 */
export const gAllow = async (sku: GSku, n = 1): Promise<boolean> => {
  if (!gActive()) return true;
  if (gCapped(sku)) return false;
  try {
    const r = await fetch('/api/google/use', {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...headers() },
      body: JSON.stringify({ sku, n }),
    });
    if (!r.ok) return false;
    const j = (await r.json()) as { ok: boolean; used: number; cap: number };
    useGServer.setState((s) => ({ used: { ...s.used, [sku]: j.ok ? j.used : Math.max(j.used, j.cap) }, caps: { ...s.caps, [sku]: j.cap } }));
    return !!j.ok;
  } catch {
    return false; // 기록을 못 하면 쓰지 않는다 (과금 쪽으로 틀리지 않게)
  }
};
