/**
 * 오프라인 지도: 무료 지도(OpenFreeMap)의 스타일·글자·아이콘·타일을 브라우저 캐시에 담아 두고,
 * 인터넷이 없을 때는 거기서 꺼내 쓴다. 구글 지도는 저장할 수 없어서 오프라인에서는 무료 지도로 보여 준다.
 *
 * 지도 엔진(MapLibre)의 요청을 `ofm://` 주소로 바꿔 이 파일이 대신 받아 준다.
 */
import { create } from 'zustand';
import type { Trip } from '../types';
import { decodePolyline, haversine, type LatLng } from './geo';

export const OFM_ORIGIN = 'https://tiles.openfreemap.org';
export const OFM_STYLES = { light: `${OFM_ORIGIN}/styles/liberty`, dark: `${OFM_ORIGIN}/styles/dark` };
const PROTO = 'ofm';
/** 직접 저장한 지도 (지우기 전까지 남는다) */
const SAVED = 'offline-map-saved-v1';
/** 지도를 보면서 자연스럽게 쌓인 타일 (많아지면 오래된 것부터 지운다) */
const SEEN = 'offline-map-seen-v1';
const SEEN_MAX = 1500;
const META_KEY = 'trip-planner-offline-map';

export interface TileXYZ {
  z: number;
  x: number;
  y: number;
}

/* ---------------- 받을 타일 고르기 (순수 함수) ---------------- */

export const tileOf = (p: LatLng, z: number): TileXYZ => {
  const n = 2 ** z;
  const lat = Math.max(-85.0511, Math.min(85.0511, p.lat));
  const rad = (lat * Math.PI) / 180;
  const x = Math.floor(((((p.lng + 180) / 360) % 1) + 1) % 1 * n);
  const y = Math.floor(((1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2) * n);
  return { z, x: Math.min(n - 1, Math.max(0, x)), y: Math.min(n - 1, Math.max(0, y)) };
};

const MAX_Z = 14;
/** 이보다 먼 구간(신칸센·비행기 등)은 길을 따라 받지 않는다 */
const LEG_MAX_M = 40_000;
const LEG_STEP_M = 700;

/** 구간 경로를 따라 일정 간격으로 찍은 점 */
const alongLegs = (trip: Trip): LatLng[] => {
  const out: LatLng[] = [];
  for (const d of trip.days) {
    for (let i = 0; i + 1 < d.places.length; i++) {
      const a = d.places[i];
      const b = d.places[i + 1];
      if (haversine(a, b) > LEG_MAX_M) continue;
      const cached = Object.entries(trip.legs).find(([k, l]) => l.path && k.startsWith(`${a.lat.toFixed(5)},${a.lng.toFixed(5)}>${b.lat.toFixed(5)},${b.lng.toFixed(5)}|`));
      const path = cached?.[1].path ? decodePolyline(cached[1].path) : [a, b];
      for (let k = 0; k + 1 < path.length; k++) {
        const p = path[k];
        const q = path[k + 1];
        const steps = Math.max(1, Math.ceil(haversine(p, q) / LEG_STEP_M));
        for (let s = 0; s < steps; s++) out.push({ lat: p.lat + ((q.lat - p.lat) * s) / steps, lng: p.lng + ((q.lng - p.lng) * s) / steps });
      }
    }
  }
  return out;
};

/**
 * 이 여행에 필요한 타일 목록.
 * 일정·찜한 장소마다 그 둘레(가장 자세한 단계에서 사방 약 3km)를, 장소 사이 길은 지나는 칸만 담는다.
 * 넓은 단계(나라·도시 전체)는 장수가 적어 함께 담는다.
 */
export const tripTiles = (trip: Trip, opts: { legs?: boolean } = {}): TileXYZ[] => {
  const places: LatLng[] = [...trip.days.flatMap((d) => d.places), ...trip.wishlist];
  const pts = places.length ? places : [trip.destination];
  const seen = new Set<string>();
  const out: TileXYZ[] = [];
  const add = (z: number, x: number, y: number) => {
    const n = 2 ** z;
    if (y < 0 || y >= n) return;
    const xx = ((x % n) + n) % n;
    const k = `${z}/${xx}/${y}`;
    if (seen.has(k)) return;
    seen.add(k);
    out.push({ z, x: xx, y });
  };
  for (let z = 0; z <= MAX_Z; z++) {
    const ring = z >= 8 ? 1 : 0;
    for (const p of pts) {
      const t = tileOf(p, z);
      for (let dx = -ring; dx <= ring; dx++) for (let dy = -ring; dy <= ring; dy++) add(z, t.x + dx, t.y + dy);
    }
  }
  if (opts.legs !== false) {
    const line = alongLegs(trip);
    for (let z = 11; z <= MAX_Z; z++) for (const p of line) {
      const t = tileOf(p, z);
      add(z, t.x, t.y);
    }
  }
  return out;
};

/** 실제로 받을 목록: 너무 많으면 장소 사이 길은 빼고 장소 둘레만 */
export const planTiles = (trip: Trip) => {
  const all = tripTiles(trip);
  return all.length > 6000 ? tripTiles(trip, { legs: false }) : all;
};

/** 받을 지역이 달라졌는지 비교하는 짧은 표식 (가장 자세한 단계 기준) */
export const tilesSignature = (tiles: TileXYZ[]) => {
  let h = 5381;
  let n = 0;
  for (const k of tiles.filter((t) => t.z === MAX_Z).map((t) => t.x * 65536 + t.y).sort((a, b) => a - b)) {
    h = ((h << 5) + h + k) | 0;
    n++;
  }
  return `${n}:${(h >>> 0).toString(36)}`;
};

/** 타일 주소에는 매주 바뀌는 판 번호가 들어 있다 → 판이 바뀌어도 저장한 것을 찾을 수 있게 뺀다 */
export const cacheKeyOf = (url: string) => {
  const u = url.split('?')[0];
  const m = u.match(/^(https:\/\/[^/]+\/[^/]+)\/[^/]+\/(\d+\/\d+\/\d+\.pbf)$/);
  return m ? `${m[1]}/_/${m[2]}` : u;
};

/** 스타일·타일 정보처럼 자주 바뀌는 문서인지 (인터넷이 되면 새로 받고, 안 되면 저장본) */
const isDoc = (url: string) => !/\.(pbf|png|jpg|jpeg|webp|json)$/.test(url.split('?')[0]);

/* ---------------- 캐시에서 꺼내고 담기 ---------------- */

const hasCaches = () => typeof caches !== 'undefined';
let seenPuts = 0;

const trimSeen = async () => {
  const c = await caches.open(SEEN);
  const keys = await c.keys();
  if (keys.length <= SEEN_MAX) return;
  await Promise.all(keys.slice(0, keys.length - SEEN_MAX + 300).map((k) => c.delete(k)));
};

const fromCache = async (key: string) => {
  const saved = await (await caches.open(SAVED)).match(key);
  return saved ?? (await (await caches.open(SEEN)).match(key));
};

/** 지도 자원 하나를 받는다. 타일·글자·아이콘은 저장본 먼저, 문서는 인터넷 먼저 */
export const cachedFetch = async (url: string, signal?: AbortSignal, into: typeof SAVED | typeof SEEN = SEEN): Promise<Response> => {
  if (!hasCaches()) return fetch(url, { signal });
  const key = cacheKeyOf(url);
  const doc = isDoc(url);
  if (!doc) {
    const hit = await fromCache(key);
    if (hit) return hit;
  }
  let res: Response;
  try {
    res = await fetch(url, { signal });
  } catch (e) {
    const hit = doc && !signal?.aborted ? await fromCache(key) : undefined;
    if (hit) return hit;
    throw e;
  }
  if (!res.ok) {
    const hit = doc ? await fromCache(key) : undefined;
    if (hit) return hit;
    throw new Error(`지도 자원을 받지 못했어요 (${res.status})`);
  }
  try {
    await (await caches.open(doc ? SAVED : into)).put(key, res.clone());
    if (!doc && into === SEEN && ++seenPuts % 200 === 0) void trimSeen();
  } catch {
    /* 저장 공간이 없으면 보여 주기만 한다 */
  }
  return res;
};

/** 지도 엔진에 넘길 요청 바꾸기: 무료 지도 서버로 가는 요청을 이 파일이 받게 한다 */
export const offlineTransform = (url: string) => (url.startsWith(`${OFM_ORIGIN}/`) ? { url: `${PROTO}://${url.slice('https://'.length)}` } : undefined);

/** 지도 엔진의 `addProtocol`에 등록할 함수 */
export const offlineProtocol = async (params: { url: string; type?: string }, abort: AbortController) => {
  const res = await cachedFetch(`https://${params.url.slice(PROTO.length + 3)}`, abort.signal);
  if (params.type === 'json') return { data: await res.json() };
  if (params.type === 'string') return { data: await res.text() };
  return { data: await res.arrayBuffer() };
};
export const OFFLINE_PROTOCOL = PROTO;

/* ---------------- 저장 기록 ---------------- */

export interface OfflineMeta {
  at: number;
  tiles: number;
  bytes: number;
  failed: number;
  sig: string;
}

const readMeta = (): Record<string, OfflineMeta> => {
  try {
    return JSON.parse(localStorage.getItem(META_KEY) || '{}') as Record<string, OfflineMeta>;
  } catch {
    return {};
  }
};

interface OfflineState {
  open: boolean;
  meta: Record<string, OfflineMeta>;
  /** 저장 진행 상황 (저장 중이 아니면 null) */
  job: { tripId: string; done: number; total: number; bytes: number } | null;
}

export const useOfflineMap = create<OfflineState>(() => ({ open: false, meta: typeof localStorage === 'undefined' ? {} : readMeta(), job: null }));

const setMeta = (meta: Record<string, OfflineMeta>) => {
  try {
    localStorage.setItem(META_KEY, JSON.stringify(meta));
  } catch {
    /* 무시 */
  }
  useOfflineMap.setState({ meta });
};

export const offlineSupported = () => hasCaches();

/* ---------------- 저장하기 ---------------- */

interface StyleDoc {
  sprite?: string | { url: string }[];
  glyphs?: string;
  sources?: Record<string, { type?: string; url?: string; tiles?: string[]; maxzoom?: number }>;
  layers?: { layout?: { 'text-font'?: unknown } }[];
}

/** 한글·한자·가나는 기기 글꼴로 그리므로 받지 않는다 */
const GLYPH_RANGES = ['0-255', '256-511', '8192-8447', '12288-12543', '65280-65535'];

const fontStacks = (style: StyleDoc) => {
  const set = new Set<string>();
  const walk = (v: unknown) => {
    if (!Array.isArray(v)) return;
    if (v.length && v.every((x) => typeof x === 'string') && v[0] !== 'literal') set.add((v as string[]).join(','));
    else v.forEach(walk);
  };
  for (const l of style.layers ?? []) walk(l.layout?.['text-font']);
  return [...set];
};

let aborter: AbortController | null = null;
export const cancelOfflineSave = () => aborter?.abort();

/** 여행 지역의 지도를 기기에 담는다. 이미 담긴 타일은 건너뛴다 */
export const saveOfflineMap = async (trip: Trip): Promise<OfflineMeta | null> => {
  if (!hasCaches() || useOfflineMap.getState().job) return null;
  aborter = new AbortController();
  const { signal } = aborter;
  const tiles = planTiles(trip);
  const sig = tilesSignature(tiles);
  useOfflineMap.setState({ job: { tripId: trip.id, done: 0, total: tiles.length, bytes: 0 } });
  // 브라우저가 공간이 모자랄 때 마음대로 지우지 않게 부탁해 둔다
  void navigator.storage?.persist?.().catch(() => false);

  const urls = new Set<string>();
  try {
    for (const styleUrl of Object.values(OFM_STYLES)) {
      const style = (await (await cachedFetch(styleUrl, signal, SAVED)).json()) as StyleDoc;
      const sprites = typeof style.sprite === 'string' ? [style.sprite] : (style.sprite ?? []).map((s) => s.url);
      for (const s of sprites) for (const r of ['', '@2x']) for (const ext of ['json', 'png']) urls.add(`${s}${r}.${ext}`);
      if (style.glyphs) for (const f of fontStacks(style)) for (const r of GLYPH_RANGES) urls.add(style.glyphs.replace('{fontstack}', f).replace('{range}', r));
      for (const src of Object.values(style.sources ?? {})) {
        let tpl = src.tiles?.[0];
        let maxzoom = src.maxzoom;
        if (!tpl && src.url) {
          const tj = (await (await cachedFetch(src.url, signal, SAVED)).json()) as { tiles?: string[]; maxzoom?: number };
          tpl = tj.tiles?.[0];
          maxzoom = tj.maxzoom ?? maxzoom;
        }
        if (!tpl) continue;
        for (const t of tiles) if (t.z <= (maxzoom ?? MAX_Z)) urls.add(tpl.replace('{z}', String(t.z)).replace('{x}', String(t.x)).replace('{y}', String(t.y)));
      }
    }
  } catch (e) {
    useOfflineMap.setState({ job: null });
    if (signal.aborted) return null;
    throw e;
  }

  const list = [...urls];
  let done = 0;
  let bytes = 0;
  let failed = 0;
  let next = 0;
  const report = () => useOfflineMap.setState({ job: { tripId: trip.id, done, total: list.length, bytes } });
  report();
  const worker = async () => {
    while (next < list.length && !signal.aborted) {
      const url = list[next++];
      try {
        const res = await cachedFetch(url, signal, SAVED);
        // 보면서 쌓인 타일이면 지워지지 않는 쪽으로 옮겨 둔다
        const key = cacheKeyOf(url);
        const saved = await caches.open(SAVED);
        if (!(await saved.match(key))) await saved.put(key, res.clone());
        bytes += (await res.arrayBuffer()).byteLength;
      } catch {
        if (!signal.aborted) failed++;
      }
      done++;
      if (done % 8 === 0 || done === list.length) report();
    }
  };
  await Promise.all(Array.from({ length: 6 }, worker));
  useOfflineMap.setState({ job: null });
  if (signal.aborted) return null;
  // 글자 묶음 일부는 서버에 없을 수 있다 → 타일이 대부분 받아졌으면 성공으로 본다
  if (failed > list.length * 0.5) throw new Error('지도를 거의 받지 못했어요. 인터넷 연결을 확인해 주세요.');
  const meta: OfflineMeta = { at: Date.now(), tiles: list.length - failed, bytes, failed, sig };
  setMeta({ ...readMeta(), [trip.id]: meta });
  return meta;
};

export const deleteOfflineMap = async () => {
  if (hasCaches()) await Promise.all([caches.delete(SAVED), caches.delete(SEEN)]);
  setMeta({});
};

/** 저장한 뒤 일정이 바뀌어 새로 받을 지역이 생겼는지 */
export const offlineStale = (trip: Trip, meta?: OfflineMeta) => !!meta && meta.sig !== tilesSignature(planTiles(trip));
