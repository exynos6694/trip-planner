/**
 * 키 없이 쓰는 무료 지도 서비스 (OpenStreetMap 기반)
 * - Photon: 장소 자동완성·주변 검색 (일본어·영어 이름에 강함)
 * - Nominatim: 한국어 이름 검색, 장소 상세(영업시간·전화·웹사이트) — 초당 1회 제한을 지킨다
 * - OSRM(FOSSGIS): 도보·자전거·자동차 실제 경로
 * - Wikidata/Wikipedia: 명소 사진과 한국어 설명
 */
import type { Leg, OpeningPeriod, Place, PlaceCategory, TravelMode } from '../types';
import { decodePolyline, encodePolyline, estimateLeg, simplify, type LatLng } from './geo';
import { uid } from './utils';

const PHOTON = 'https://photon.komoot.io';
const NOMINATIM = 'https://nominatim.openstreetmap.org';
const OSRM = 'https://routing.openstreetmap.de';

export const hasHangul = (s: string) => /[ㄱ-ㆎ가-힣]/.test(s);

const DEFAULT_DURATION: Record<PlaceCategory, number> = {
  sight: 90,
  food: 70,
  cafe: 45,
  shopping: 90,
  hotel: 30,
  activity: 120,
  transport: 20,
  etc: 60,
};

/* ---------------- 요청 도우미 ---------------- */

const getJSON = async <T>(url: string, signal?: AbortSignal, timeoutMs = 12000): Promise<T> => {
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), timeoutMs);
  signal?.addEventListener('abort', () => ac.abort());
  try {
    const r = await fetch(url, { signal: ac.signal });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    return (await r.json()) as T;
  } finally {
    clearTimeout(timer);
  }
};

// Nominatim 사용 정책: 초당 1회 이하
let nomQueue: Promise<unknown> = Promise.resolve();
let nomLast = 0;
const nominatim = <T>(path: string, params: Record<string, string>): Promise<T> => {
  const qs = new URLSearchParams({ format: 'jsonv2', 'accept-language': 'ko', ...params });
  const run = async () => {
    const wait = nomLast + 1100 - Date.now();
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    nomLast = Date.now();
    return getJSON<T>(`${NOMINATIM}/${path}?${qs}`);
  };
  const p = nomQueue.then(run, run);
  nomQueue = p.catch(() => undefined);
  return p;
};

/** "오사카성;오사카 성" 처럼 여러 값이 들어간 태그에서 첫 값만 */
const first = (v?: string) => v?.split(';')[0]?.trim() || undefined;

/* ---------------- 분류 ---------------- */

export const categoryFromOsm = (key?: string, value?: string): PlaceCategory => {
  const k = key || '';
  const v = value || '';
  if (k === 'tourism') {
    if (/^(hotel|hostel|guest_house|motel|apartment|chalet|camp_site)$/.test(v)) return 'hotel';
    if (/^(zoo|aquarium|theme_park)$/.test(v)) return 'activity';
    return 'sight';
  }
  if (k === 'amenity') {
    if (/^(restaurant|fast_food|food_court|bar|pub|biergarten)$/.test(v)) return 'food';
    if (/^(cafe|ice_cream)$/.test(v)) return 'cafe';
    if (/^(place_of_worship|theatre|arts_centre)$/.test(v)) return 'sight';
    if (/^(cinema|nightclub|casino|karaoke_box|public_bath|spa)$/.test(v)) return 'activity';
    if (/^(marketplace)$/.test(v)) return 'shopping';
    if (/^(bus_station|ferry_terminal|car_rental|bicycle_rental)$/.test(v)) return 'transport';
    return 'etc';
  }
  if (k === 'shop') {
    if (/^(bakery|confectionery|pastry|coffee|tea)$/.test(v)) return 'cafe';
    return 'shopping';
  }
  if (k === 'historic' || k === 'heritage') return 'sight';
  if (k === 'leisure') {
    if (/^(park|garden|nature_reserve)$/.test(v)) return 'sight';
    return 'activity';
  }
  if (k === 'railway' || k === 'public_transport' || k === 'aeroway' || k === 'station') return 'transport';
  if (k === 'natural' || k === 'man_made') return 'sight';
  return 'etc';
};

/** 지도 타일(OpenMapTiles)의 poi class → 앱 분류 */
export const categoryFromTileClass = (cls?: string, sub?: string): PlaceCategory => {
  const c = cls || '';
  if (/^(restaurant|fast_food|bar|beer|food)$/.test(c)) return 'food';
  if (/^(cafe|ice_cream|bakery)$/.test(c)) return 'cafe';
  if (/^(lodging)$/.test(c)) return 'hotel';
  if (/^(railway|bus|airport|aerialway|ferry_terminal|harbor|entrance)$/.test(c)) return 'transport';
  if (/^(shop|grocery|clothing_store|department_store|mall|jewelry|gift|books|music|shoes|alcohol_shop|convenience)$/.test(c)) return 'shopping';
  if (/^(attraction|museum|castle|monument|place_of_worship|art_gallery|park|garden|historic|town_hall|landmark|viewpoint|zoo|aquarium|theatre)$/.test(c))
    return c === 'zoo' || c === 'aquarium' ? 'activity' : 'sight';
  if (/^(cinema|stadium|swimming|golf|pitch|playground|amusement|theme_park|water_park|sports|spa)$/.test(c)) return 'activity';
  return categoryFromOsm('amenity', sub);
};

/* ---------------- 영업시간 (OSM opening_hours) ---------------- */

const DAY_IDX: Record<string, number> = { Su: 0, Mo: 1, Tu: 2, We: 3, Th: 4, Fr: 5, Sa: 6 };
const KO_DAYS = ['일요일', '월요일', '화요일', '수요일', '목요일', '금요일', '토요일'];

/**
 * 흔한 형태만 해석한다: "Mo-Fr 09:00-18:00; Sa,Su 10:00-17:00", "24/7", "Mo off", "18:00-02:00".
 * 해석 못 하면 원문을 그대로 보여주고 영업시간 경고는 하지 않는다.
 */
export const parseOsmHours = (raw?: string): { hours?: string[]; periods?: OpeningPeriod[] } => {
  if (!raw) return {};
  const src = raw.trim();
  if (src === '24/7') {
    return { hours: [1, 2, 3, 4, 5, 6, 0].map((d) => `${KO_DAYS[d]}: 24시간 영업`), periods: [{ open: { day: 0, hour: 0, minute: 0 } }] };
  }
  const week: ([number, number][] | null)[] = Array(7).fill(null);
  let ok = true;
  for (let rule of src.split(/;|\|\|/)) {
    rule = rule.trim();
    if (!rule) continue;
    // 공휴일 규칙은 무시
    if (/^PH\b/.test(rule)) continue;
    const m = rule.match(/^((?:(?:Mo|Tu|We|Th|Fr|Sa|Su|PH)(?:-(?:Mo|Tu|We|Th|Fr|Sa|Su))?)(?:,(?:Mo|Tu|We|Th|Fr|Sa|Su|PH)(?:-(?:Mo|Tu|We|Th|Fr|Sa|Su))?)*)?\s*(.*)$/);
    if (!m) {
      ok = false;
      break;
    }
    const days = new Set<number>();
    if (m[1]) {
      for (const part of m[1].split(',')) {
        if (part === 'PH') continue;
        const [a, b] = part.split('-');
        const s = DAY_IDX[a];
        const e = b ? DAY_IDX[b] : s;
        for (let d = s, guard = 0; guard < 7; d = (d + 1) % 7, guard++) {
          days.add(d);
          if (d === e) break;
        }
      }
    } else for (let d = 0; d < 7; d++) days.add(d);
    const body = m[2].trim();
    if (/^(off|closed)$/i.test(body)) {
      days.forEach((d) => (week[d] = []));
      continue;
    }
    const ranges: [number, number][] = [];
    for (const t of body.split(',')) {
      const tm = t.trim().match(/^(\d{1,2}):(\d{2})\s*-\s*(\d{1,2}):(\d{2})\+?$/);
      if (!tm) {
        ok = false;
        break;
      }
      const s = +tm[1] * 60 + +tm[2];
      let e = +tm[3] * 60 + +tm[4];
      if (e <= s) e += 1440;
      ranges.push([s, e]);
    }
    if (!ok) break;
    days.forEach((d) => (week[d] = ranges));
  }
  if (!ok) return { hours: [1, 2, 3, 4, 5, 6, 0].map((d) => `${KO_DAYS[d]}: ${src}`) };

  const hhmm = (m: number) => `${String(Math.floor(m / 60) % 24).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
  const hours = [1, 2, 3, 4, 5, 6, 0].map((d) => {
    const r = week[d];
    if (r == null) return `${KO_DAYS[d]}: 정보 없음`;
    if (!r.length) return `${KO_DAYS[d]}: 휴무`;
    return `${KO_DAYS[d]}: ${r.map(([s, e]) => `${hhmm(s)}–${e >= 1440 && e % 1440 === 0 ? '24:00' : hhmm(e)}`).join(', ')}`;
  });
  // 요일 정보가 전혀 없으면 경고에 쓰지 않는다
  if (week.every((w) => w == null)) return { hours };
  const periods: OpeningPeriod[] = [];
  week.forEach((r, d) => {
    // 정보 없는 요일은 '항상 열림'으로 취급해 잘못된 경고를 막는다
    const list = r == null ? [[0, 1440] as [number, number]] : r;
    for (const [s, e] of list) {
      periods.push({
        open: { day: d, hour: Math.floor(s / 60), minute: s % 60 },
        close: { day: (d + Math.floor(e / 1440)) % 7, hour: Math.floor((e % 1440) / 60), minute: e % 60 },
      });
    }
  });
  return { hours, periods };
};

/* ---------------- Photon ---------------- */

interface PhotonProps {
  name?: string;
  osm_type?: 'N' | 'W' | 'R';
  osm_id?: number;
  osm_key?: string;
  osm_value?: string;
  street?: string;
  housenumber?: string;
  district?: string;
  locality?: string;
  city?: string;
  state?: string;
  country?: string;
  countrycode?: string;
  type?: string;
}
interface PhotonFeature {
  geometry: { coordinates: [number, number] };
  properties: PhotonProps;
}

const photonAddress = (p: PhotonProps) =>
  [p.street && `${p.street}${p.housenumber ? ` ${p.housenumber}` : ''}`, p.district || p.locality, p.city, p.country]
    .filter(Boolean)
    .filter((v, i, a) => a.indexOf(v) === i)
    .join(', ');

const fromPhoton = (f: PhotonFeature): Place | null => {
  const p = f.properties;
  if (!p.name) return null;
  const [lng, lat] = f.geometry.coordinates;
  const category = categoryFromOsm(p.osm_key, p.osm_value);
  return {
    id: uid(),
    osmId: p.osm_type && p.osm_id ? `${p.osm_type}${p.osm_id}` : undefined,
    name: p.name,
    address: photonAddress(p) || undefined,
    lat,
    lng,
    category,
    duration: DEFAULT_DURATION[category],
  };
};

export interface FreeSuggestion {
  key: string;
  main: string;
  secondary: string;
  place: Place;
}

/** 입력하는 동안 보여줄 후보 (일본어·영어·로마자 검색) */
export const photonSuggest = async (q: string, bias?: LatLng | null, limit = 7, signal?: AbortSignal): Promise<FreeSuggestion[]> => {
  // Photon의 위치 가중치는 들쭉날쭉해서 넉넉히 받아 가까운 것부터 다시 정렬한다
  const qs = new URLSearchParams({ q, limit: String(bias ? Math.min(20, limit * 3) : limit) });
  if (bias) {
    qs.set('lat', String(bias.lat));
    qs.set('lon', String(bias.lng));
    qs.set('zoom', '14');
    qs.set('location_bias_scale', '0.1');
  }
  const res = await getJSON<{ features: PhotonFeature[] }>(`${PHOTON}/api/?${qs}`, signal);
  if (bias) {
    const near = (f: PhotonFeature) => {
      const [lng, lat] = f.geometry.coordinates;
      return Math.hypot((lat - bias.lat) * 111, (lng - bias.lng) * 111 * Math.cos((bias.lat * Math.PI) / 180)) < 60;
    };
    const close = res.features.filter(near);
    res.features = close.length ? [...close, ...res.features.filter((f) => !near(f))] : res.features;
  }
  const out: FreeSuggestion[] = [];
  const seen = new Set<string>();
  for (const f of res.features) {
    const place = fromPhoton(f);
    if (!place) continue;
    const key = place.osmId || `${place.name}|${place.lat.toFixed(4)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ key, main: place.name, secondary: place.address || '', place });
    if (out.length >= limit) break;
  }
  return out;
};

export const photonSearch = async (q: string, bias?: LatLng | null, limit = 15) =>
  (await photonSuggest(q, bias, limit)).map((s) => s.place);

/** 주변 검색: 가까운 순 */
export const photonNearby = async (center: LatLng, osmTags: string[], radiusKm = 1, limit = 20): Promise<Place[]> => {
  const qs = new URLSearchParams({ lat: String(center.lat), lon: String(center.lng), limit: String(limit), radius: String(radiusKm) });
  osmTags.forEach((t) => qs.append('osm_tag', t));
  const res = await getJSON<{ features: PhotonFeature[] }>(`${PHOTON}/reverse?${qs}`);
  return res.features.map(fromPhoton).filter((p): p is Place => !!p);
};

/* ---------------- Nominatim ---------------- */

interface NomItem {
  osm_type: 'node' | 'way' | 'relation';
  osm_id: number;
  lat: string;
  lon: string;
  name?: string;
  display_name?: string;
  category?: string;
  type?: string;
  namedetails?: Record<string, string>;
  extratags?: Record<string, string>;
}

const shortAddress = (display?: string) => {
  if (!display) return undefined;
  const parts = display.split(',').map((s) => s.trim());
  // 첫 부분(이름)과 우편번호·국가는 뺀다
  return parts
    .slice(1)
    .filter((s) => !/^\d{3}-?\d{3,4}$/.test(s) && !/^\d{5,}$/.test(s))
    .slice(0, -1)
    .reverse()
    .slice(0, 4)
    .reverse()
    .join(', ') || undefined;
};

const nomId = (i: NomItem) => `${i.osm_type[0].toUpperCase()}${i.osm_id}`;

/** 상세 정보 덮어쓰기용 */
const detailsFromNom = (i: NomItem): Partial<Place> => {
  const tags = i.extratags || {};
  const names = i.namedetails || {};
  const name = first(names['name:ko']) || first(i.name) || first(names.name);
  const { hours, periods } = parseOsmHours(tags.opening_hours);
  const website = first(tags.website || tags['contact:website'] || tags.url);
  const phone = first(tags.phone || tags['contact:phone']);
  const en = first(names['name:en']);
  const local = first(names.name);
  const sub = [local && local !== name ? local : null, en && en !== name && en !== local ? en : null].filter(Boolean).join(' · ');
  return {
    ...(name ? { name } : {}),
    address: shortAddress(i.display_name),
    ...(hours ? { hours, periods } : {}),
    ...(website ? { website } : {}),
    ...(phone ? { phone } : {}),
    ...(sub ? { summary: sub } : {}),
  };
};

/** 한국어 이름 검색 (예: "오사카성") — 엔터를 눌렀을 때만 */
export const nominatimSearch = async (q: string, bias?: LatLng | null, limit = 10): Promise<Place[]> => {
  const params: Record<string, string> = { q, limit: String(limit), extratags: '1', namedetails: '1' };
  if (bias) {
    const d = 0.35;
    params.viewbox = `${bias.lng - d},${bias.lat + d},${bias.lng + d},${bias.lat - d}`;
  }
  const res = await nominatim<NomItem[]>('search', params);
  return res.map((i) => {
    const category = categoryFromOsm(i.category, i.type);
    return {
      id: uid(),
      osmId: nomId(i),
      name: first(i.name) || q,
      lat: +i.lat,
      lng: +i.lon,
      category,
      duration: DEFAULT_DURATION[category],
      ...detailsFromNom(i),
      _wikidata: i.extratags?.wikidata,
    } as Place & { _wikidata?: string };
  });
};

/** 여러 장소의 상세(한국어 이름·영업시간 등)를 한 번에 */
export const lookupDetails = async (osmIds: string[]): Promise<Map<string, Partial<Place> & { wikidata?: string }>> => {
  const out = new Map<string, Partial<Place> & { wikidata?: string }>();
  const ids = [...new Set(osmIds.filter(Boolean))];
  for (let i = 0; i < ids.length; i += 50) {
    const res = await nominatim<NomItem[]>('lookup', { osm_ids: ids.slice(i, i + 50).join(','), extratags: '1', namedetails: '1' });
    for (const it of res) out.set(nomId(it), { ...detailsFromNom(it), wikidata: it.extratags?.wikidata });
  }
  return out;
};

/** OpenStreetMap에 등록된 현지 이름 (일본이면 일본어 상호) */
export const osmLocalName = async (osmId: string): Promise<string | null> => {
  const res = await nominatim<NomItem[]>('lookup', { osm_ids: osmId, namedetails: '1' });
  const n = res[0]?.namedetails || {};
  return first(n['name:ja']) || first(n.name) || null;
};

/* ---------------- 위키 (사진·설명) ---------------- */

const wikiCache = new Map<string, Promise<{ photoUrl?: string; summary?: string }>>();

export const wikiInfo = (qid: string) => {
  if (!wikiCache.has(qid)) {
    wikiCache.set(
      qid,
      (async () => {
        const d = await getJSON<{ entities: Record<string, { sitelinks?: Record<string, { title: string }>; claims?: Record<string, { mainsnak?: { datavalue?: { value?: unknown } } }[]> }> }>(
          `https://www.wikidata.org/w/api.php?action=wbgetentities&ids=${qid}&props=sitelinks|claims&sitefilter=kowiki&format=json&origin=*`,
        );
        const e = d.entities[qid];
        const file = e?.claims?.P18?.[0]?.mainsnak?.datavalue?.value;
        let photoUrl = typeof file === 'string' ? `https://commons.wikimedia.org/wiki/Special:FilePath/${encodeURIComponent(file)}?width=480` : undefined;
        let summary: string | undefined;
        const ko = e?.sitelinks?.kowiki?.title;
        if (ko) {
          try {
            const s = await getJSON<{ extract?: string; thumbnail?: { source: string } }>(
              `https://ko.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(ko)}`,
            );
            if (s.extract) summary = s.extract.length > 180 ? `${s.extract.slice(0, 180)}…` : s.extract;
            photoUrl ??= s.thumbnail?.source;
          } catch {
            /* 설명 없어도 됨 */
          }
        }
        return { photoUrl, summary };
      })().catch(() => {
        wikiCache.delete(qid);
        return {};
      }),
    );
  }
  return wikiCache.get(qid)!;
};

/** 도시 대표 사진 (여행 카드 표지용) */
export const cityPhoto = async (name: string): Promise<string | undefined> => {
  try {
    const d = await getJSON<{ query?: { pages?: Record<string, { thumbnail?: { source: string } }> } }>(
      `https://ko.wikipedia.org/w/api.php?action=query&generator=search&gsrsearch=${encodeURIComponent(name)}&gsrlimit=1&prop=pageimages&piprop=thumbnail&pithumbsize=1200&format=json&origin=*`,
    );
    const page = Object.values(d.query?.pages ?? {})[0];
    return page?.thumbnail?.source;
  } catch {
    return undefined;
  }
};

const detailJobs = new Map<string, Promise<(Partial<Place> & { wikidata?: string }) | undefined>>();
/** 장소 하나의 상세. 같은 장소는 한 번만 물어보고, 실패했으면 다음에 다시 물어본다 */
const detailOf = (osmId: string) => {
  let job = detailJobs.get(osmId);
  if (!job) {
    job = lookupDetails([osmId]).then((m) => m.get(osmId));
    job.catch(() => detailJobs.delete(osmId));
    detailJobs.set(osmId, job);
  }
  return job;
};

/** 장소에 상세 정보(영업시간·한국어 이름)와 사진·설명을 채운다. 실패해도 원래 장소를 돌려준다 */
export const enrichPlace = async (p: Place, opts: { wiki?: boolean } = {}): Promise<Place> => {
  if (!p.osmId) return p;
  const { _wikidata, ...plain } = p as Place & { _wikidata?: string };
  let out: Place = plain;
  let qid = _wikidata;
  try {
    const d = await detailOf(p.osmId);
    if (d) {
      const { wikidata, name, address, summary, ...rest } = d;
      qid = wikidata || qid;
      // 한국어 이름을 외국어 이름으로 바꾸지 않는다. 구글 링크로 넣은 장소는 구글에서 보던 이름(지점명까지 있음)과 주소를 지킨다
      const better = !!name && (p.placeId ? hasHangul(name) && !hasHangul(p.name) : hasHangul(name) || !hasHangul(p.name));
      const local = !better && name !== p.name ? name : undefined;
      out = {
        ...out,
        ...rest,
        name: better ? name : p.name,
        address: (p.placeId && p.address) || address || p.address,
        summary: [local, summary].filter(Boolean).join(' · ') || out.summary,
      };
    }
  } catch {
    /* 상세 실패는 무시 */
  }
  if (opts.wiki !== false && qid) {
    const w = await wikiInfo(qid);
    out = { ...out, photoUrl: out.photoUrl || w.photoUrl, summary: w.summary || out.summary };
  }
  return out;
};

/* ---------------- 지도 위 POI 클릭 ---------------- */

/** 지도 타일의 POI(이름·좌표)를 실제 OSM 장소로 연결 (상세는 장소 카드에서 따로 불러옴) */
export const placeFromTilePoi = async (name: string, at: LatLng, category: PlaceCategory): Promise<Place> => {
  const base: Place = { id: uid(), name, lat: at.lat, lng: at.lng, category, duration: DEFAULT_DURATION[category] };
  try {
    const near = await photonSuggest(name, at, 5);
    const hit = near.map((s) => s.place).find((p) => Math.abs(p.lat - at.lat) < 0.002 && Math.abs(p.lng - at.lng) < 0.002);
    if (!hit) return base;
    return { ...hit, lat: at.lat, lng: at.lng, category: hit.category === 'etc' ? category : hit.category };
  } catch {
    return base;
  }
};

/** 좌표 → 이름·주소 (지도에서 직접 고른 위치용) */
export const reverseName = async (at: LatLng): Promise<{ name?: string; address?: string } | null> => {
  try {
    const r = await nominatim<NomItem & { error?: string }>('reverse', { lat: String(at.lat), lon: String(at.lng), zoom: '18', namedetails: '1' });
    if (r.error) return null;
    const name = first(r.namedetails?.['name:ko']) || first(r.name);
    return { name: name || undefined, address: shortAddress(r.display_name) };
  } catch {
    return null;
  }
};

/* ---------------- 경로 (OSRM) ---------------- */

const OSRM_PROFILE: Partial<Record<TravelMode, string>> = { WALK: 'routed-foot', BICYCLE: 'routed-bike', DRIVE: 'routed-car' };
let osrmFails = 0;

/** 도보·자전거·자동차는 실제 길로, 대중교통은 직선거리 추정 */
export const freeLeg = async (a: LatLng, b: LatLng, mode: TravelMode): Promise<Leg> => {
  const profile = OSRM_PROFILE[mode];
  if (!profile || osrmFails >= 5) return estimateLeg(a, b, mode);
  try {
    const url = `${OSRM}/${profile}/route/v1/driving/${a.lng},${a.lat};${b.lng},${b.lat}?overview=full&geometries=polyline`;
    const d = await getJSON<{ code: string; routes?: { duration: number; distance: number; geometry: string }[] }>(url, undefined, 10000);
    const r = d.routes?.[0];
    if (d.code !== 'Ok' || !r) return estimateLeg(a, b, mode);
    osrmFails = 0;
    // 공개 서버의 도보 속도는 조금 빠르게 잡혀 있어 여행자 기준으로 보정
    const dur = mode === 'WALK' ? Math.max(r.duration, (r.distance / 1000 / 4.3) * 3600) : r.duration;
    return {
      durationSec: Math.round(dur + (mode === 'DRIVE' ? 180 : 0)),
      distanceM: Math.round(r.distance),
      path: encodePolyline(simplify(decodePolyline(r.geometry))),
      source: 'osrm',
      at: Date.now(),
    };
  } catch {
    osrmFails++;
    return estimateLeg(a, b, mode);
  }
};
